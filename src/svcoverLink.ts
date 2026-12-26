/**
 * The messages between this editor and SVCoverEditor, which shows it in a web view.
 *
 * The app listens for the "voicevox" event and calls the functions on `window.svcover`.
 *
 * Events to the app, each an object with a `type`:
 * - `ready`: the engine answers and `window.svcover` takes calls.
 * - `failed` {reason}: the editor can't start.
 * - `opened` {revision, opened, reason}: the answer to `open`.
 * - `project` {revision, edit, song, tracks}: the song changed. `song` has the tempos, time signatures and track
 *   order, and `tracks` holds only those that changed. `revision` is that of the last `open`, and `edit` counts
 *   these messages since then.
 * - `query` {key, phonemes}: a phrase's phonemes as [note ID or "", symbol, start frame, end frame], before
 *   and after the timing edits.
 * - `voice` {key, wav}: a phrase's singing, as a base64 WAV file.
 * - `phrases` {revision, edit, busy, phrases}: every phrase of that edit, in no order, with the times of its
 *   first note's start and last note's end. `busy` stays true until the edit is sung or has failed. One follows
 *   every `project`. A key left out of this list can come again later, with its voice and query.
 * - `stageView`, `stagePitch`: canvas bounds or voiced pitch runs for the revision, edit, sequence and track.
 * - `retimed` {revision, edit, applied}: the answer to `retime`.
 * - `selected` {revision, track}, `play`, `stop`, and `seek` {seconds}.
 */
import { nextTick, toRaw, watch } from "vue";
import { playheadPosition, singingVoiceOf } from "@/store/song";
import type { Store } from "@/store";
import type { Phrase } from "@/store/type";
import type { PhonemeTimingEdit } from "@/domain/project/type";
import { applySongProjectToStore } from "@/store/project";
import { replacing, send, stage, type StageFrame } from "@/svcover";
import { toProjectFileTrack } from "@/infrastructures/projectFile/conversion";
import {
  adjustPhonemeTimings,
  applyPhonemeTimingEdit,
  toPhonemeTimings,
  type PhonemeTiming,
} from "@/song/domain";
import { showAlertDialog } from "@/components/Dialog/Dialog";
import { NoteId, TrackId } from "@/type/preload";

const base64 = (voice: Blob) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const url = reader.result as string;
      resolve(url.slice(url.indexOf(",") + 1));
    };
    reader.onerror = () => reject(reader.error ?? new Error("unread voice"));
    reader.readAsDataURL(voice);
  });

const compact = (timings: PhonemeTiming[]) =>
  timings.map((timing) => [
    timing.noteId ?? "",
    timing.phoneme,
    timing.startFrame,
    timing.endFrame,
  ]);

/** Sends the song, its phrases and their singing to the app, and takes the app's calls. */
export const connect = (store: Store) => {
  let revision = 0;
  let edit = 0;
  let singingFirst = false;
  const sentVoices = new Set<string>();
  const sentQueries = new Map<string, string>();
  let sentTracks = new Map<TrackId, string>();

  const seconds = (ticks: number) => store.getters.TICK_TO_SECOND(ticks);

  const song = () => {
    const { tpqn, tempos, timeSignatures, trackOrder } = store.state;
    return { tpqn, tempos, timeSignatures, trackOrder };
  };

  const sendProject = () => {
    const tracks: Record<string, unknown> = {};
    const next = new Map<TrackId, string>();
    for (const [id, track] of store.state.tracks) {
      const saved = toProjectFileTrack(toRaw(track));
      const text = JSON.stringify(saved);
      if (sentTracks.get(id) !== text) tracks[id] = saved;
      next.set(id, text);
    }
    sentTracks = next;
    edit++;
    send("project", { revision, edit, song: song(), tracks });
    queuePhrases();
  };

  const phonemesOf = (phrase: Phrase) => {
    const query =
      phrase.queryKey == undefined
        ? undefined
        : store.state.phraseQueries.get(phrase.queryKey);
    const track = store.state.tracks.get(phrase.trackId);
    if (query == undefined || track == undefined) return undefined;
    const own = toPhonemeTimings(query.phonemes);
    const edited = toPhonemeTimings(query.phonemes);
    applyPhonemeTimingEdit(
      edited,
      track.phonemeTimingEditData,
      query.frameRate,
    );
    adjustPhonemeTimings(
      edited,
      phrase.minNonPauseStartFrame,
      phrase.maxNonPauseEndFrame,
    );
    return {
      frameRate: query.frameRate,
      own: compact(own),
      edited: compact(edited),
    };
  };

  let sending = Promise.resolve();
  const sendPhrases = async () => {
    const sent = { revision, edit };
    const busy =
      singingFirst ||
      store.state.nowRendering ||
      store.state.startRenderingRequested;
    const phrases = [...store.state.phrases.entries()];
    const keys = new Set(phrases.map(([key]) => String(key)));
    for (const [key, phrase] of phrases) {
      const phonemes = phonemesOf(phrase);
      if (phonemes == undefined) continue;
      const text = JSON.stringify(phonemes);
      if (sentQueries.get(key) === text) continue;
      sentQueries.set(key, text);
      send("query", { key, phonemes });
    }
    const voices = new Set<string>();
    const list = [];
    for (const [key, phrase] of phrases) {
      let voice = "";
      if (phrase.state === "RENDERED" && phrase.singingVoiceKey != undefined) {
        const blob = singingVoiceOf(phrase.singingVoiceKey);
        if (blob != undefined) {
          voice = phrase.singingVoiceKey;
          voices.add(voice);
          if (!sentVoices.has(voice)) {
            sentVoices.add(voice);
            send("voice", { key: voice, wav: await base64(blob) });
          }
        }
      }
      list.push({
        key,
        track: phrase.trackId,
        start: phrase.startTime,
        from: seconds(phrase.notes[0].position),
        to: seconds(
          Math.max(
            ...phrase.notes.map((note) => note.position + note.duration),
          ),
        ),
        state: phrase.state,
        voice,
      });
    }
    if (sent.revision !== revision) return;
    for (const key of sentVoices) if (!voices.has(key)) sentVoices.delete(key);
    for (const key of sentQueries.keys())
      if (!keys.has(key)) sentQueries.delete(key);
    send("phrases", { ...sent, busy, phrases: list });
  };

  let queued = false;
  const queuePhrases = () => {
    if (queued) return;
    queued = true;
    sending = sending
      .then(() => {
        queued = false;
        return sendPhrases();
      })
      .catch((error: unknown) => window.backend.logError(error));
  };

  let opening = false;
  watch(
    () => [
      store.getters.LAST_COMMAND_IDS.song,
      store.state.tempos,
      store.state.timeSignatures,
      store.state.trackOrder,
      [...store.state.tracks.values()].map(toProjectFileTrack),
    ],
    () => {
      if (!opening) sendProject();
    },
  );
  watch(
    () => [
      [...store.state.phrases.values()].map((phrase) => [
        phrase.state,
        phrase.queryKey,
        phrase.singingVoiceKey,
      ]),
      store.state.nowRendering,
      store.state.startRenderingRequested,
    ],
    queuePhrases,
  );
  watch(
    () => store.getters.SELECTED_TRACK_ID,
    (track) => {
      if (!opening) send("selected", { revision, track });
    },
  );

  /** Until the opened song's first round of singing ends, `phrases` may be empty or the last song's. */
  const singFirst = (opened: number) => {
    singingFirst = true;
    const sung = () => {
      if (opened !== revision) return;
      singingFirst = false;
      queuePhrases();
    };
    void store.actions.RENDER().then(sung, sung);
  };

  const open = async (text: string, next: number, selected: string) => {
    stage.value = undefined;
    opening = true;
    replacing.song = true;
    let reason = "";
    try {
      const project = await store.actions.PARSE_PROJECT_FILE({
        projectJson: text,
      });
      if (project == undefined) reason = "newer";
      else {
        await applySongProjectToStore(store.actions, project.song);
        await store.actions.CLEAR_UNDO_HISTORY();
        if (store.state.tracks.has(TrackId(selected)))
          await store.actions.SELECT_TRACK({ trackId: TrackId(selected) });
      }
    } catch (error) {
      window.backend.logError(error);
      reason = error instanceof Error ? error.message : String(error);
    }
    await nextTick();
    if (reason === "") {
      revision = next;
      edit = 0;
      sentTracks = new Map();
      sentVoices.clear();
      sentQueries.clear();
      singFirst(next);
    }
    opening = false;
    replacing.song = false;
    send("opened", { revision: next, opened: reason === "", reason });
    if (reason === "") {
      sendProject();
      send("selected", {
        revision,
        track: store.getters.SELECTED_TRACK_ID,
      });
    }
  };

  let opens = Promise.resolve();
  Object.assign(window, {
    svcover: {
      stage: (frame: StageFrame | null) => {
        if (!frame) stage.value = undefined;
        else if (
          frame.revision === revision &&
          frame.edit === edit &&
          frame.rolls.length > 0 &&
          frame.rolls.length <= 2 &&
          frame.rolls.every(
            (roll) =>
              store.state.trackOrder[roll.track - 1] != undefined &&
              roll.left < roll.right &&
              roll.high > roll.low,
          )
        )
          stage.value = frame;
      },
      /** Replaces the song, and Undo's history with it. `selected` names the track to show. */
      open: (text: string, next: number, selected: string) => {
        opens = opens.then(() => open(text, next, selected));
      },
      /** Sets phoneme timing, unless the song has changed since the edit the app worked it out from. */
      retime: (asked: {
        revision: number;
        edit: number;
        tracks: Record<string, Record<string, PhonemeTimingEdit[]>>;
      }) => {
        const applied = asked.revision === revision && asked.edit === edit;
        if (applied)
          for (const [track, edits] of Object.entries(asked.tracks))
            store.mutations.SET_PHONEME_TIMING_EDIT_DATA({
              trackId: TrackId(track),
              phonemeTimingEditData: new Map(
                Object.entries(edits).map(([note, own]) => [NoteId(note), own]),
              ),
            });
        send("retimed", {
          revision: asked.revision,
          edit: asked.edit,
          applied,
        });
      },
      transport: (seconds: number, playing: boolean) => {
        // Stage rolls draw their own heads. Moving the hidden editor's head would scroll it on return.
        if (!stage.value)
          playheadPosition.value = store.getters.SECOND_TO_TICK(
            Math.max(0, seconds),
          );
        if (store.state.nowPlaying !== playing)
          store.mutations.SET_PLAYBACK_STATE({ nowPlaying: playing });
      },
      select: (track: string) => {
        if (store.state.tracks.has(TrackId(track)))
          void store.actions.SELECT_TRACK({ trackId: TrackId(track) });
      },
    },
  });
};

/** Says why the editor can't start, in the app and here. */
export const startFailed = (error: unknown) => {
  const reason = error instanceof Error ? error.message : String(error);
  send("failed", { reason });
  void showAlertDialog({ title: "VOICEVOX didn't start", message: reason });
};
