import { beforeAll, beforeEach, expect, test, vi } from "vitest";
import {
  EngineId,
  type EngineInfo,
  NoteId,
  SpeakerId,
  StyleId,
  TrackId,
} from "@/type/preload";
import { getEngineManifestMock } from "@/mock/engineMock/manifestMock";
import type { Note } from "@/domain/project/type";

type Message = { type: string; revision: number; edit: number } & Record<
  string,
  unknown
>;
type Link = {
  open: (text: string, next: number, selected: string) => void;
  retime: (asked: object) => void;
  transport: (seconds: number, playing: boolean) => void;
  stage: (frame: object | null) => void;
};

const { sent } = vi.hoisted(() => {
  const sent: Message[] = [];
  Object.assign(globalThis, {
    __JUCE__: {
      backend: {
        emitEvent: (_: string, data: Message) => sent.push(data),
      },
      initialisationData: { voicevox: [{ port: "1", names: {} }] },
    },
    window: Object.assign(globalThis, {
      backend: { logError: (error: unknown) => console.error(error) },
    }),
  });
  return { sent };
});

const { store, storeKey } = await import("@/store");
const { connect } = await import("@/svcoverLink");
const { createDefaultTrack } = await import("@/song/domain");
const { toProjectFileTrack } =
  await import("@/infrastructures/projectFile/conversion");

const track = TrackId("00000000-0000-4000-8000-000000000001");
const note: Note = {
  id: NoteId("00000000-0000-4000-8000-000000000002"),
  position: 0,
  duration: 480,
  noteNumber: 60,
  phonemeSeedSource: 42,
  lyric: "か",
};
const project = (bpm = 120, second?: TrackId) =>
  JSON.stringify({
    appVersion: "0.26.3",
    talk: { audioKeys: [], audioItems: {} },
    song: {
      tpqn: 480,
      tempos: [{ position: 0, bpm }],
      timeSignatures: [{ measureNumber: 1, beats: 4, beatType: 4 }],
      tracks: {
        [track]: toProjectFileTrack({
          ...createDefaultTrack(),
          notes: [note],
        }),
        ...(second && { [second]: toProjectFileTrack(createDefaultTrack()) }),
      },
      trackOrder: second ? [track, second] : [track],
    },
  });

const link = () => (globalThis as unknown as { svcover: Link }).svcover;
const last = (type: string) => sent.filter((each) => each.type === type).at(-1);
const settled = (edit: number) =>
  vi.waitFor(() =>
    expect(last("phrases")).toMatchObject({ edit, busy: false }),
  );
const open = async (revision: number, bpm?: number) => {
  link().open(project(bpm), revision, track);
  await vi.waitFor(() => expect(last("opened")?.revision).toBe(revision));
};
const lyric = (text: string) =>
  store.actions.COMMAND_UPDATE_NOTES({
    notes: [{ ...note, lyric: text }],
    trackId: track,
  });

beforeAll(() => {
  const engineId = EngineId("00000000-0000-4000-8000-000000000003");
  store.mutations.SET_ENGINE_INFOS({
    engineIds: [engineId],
    engineInfos: [
      {
        uuid: engineId,
        name: "",
        protocol: "http:",
        hostname: "127.0.0.1",
        defaultPort: "1",
        pathname: "",
        type: "path",
        isDefault: true,
      } as EngineInfo,
    ],
  });
  store.mutations.SET_ENGINE_MANIFESTS({
    engineManifests: { [engineId]: getEngineManifestMock() },
  });
  store.mutations.SET_CHARACTER_INFOS({
    engineId,
    characterInfos: [
      {
        portraitPath: "",
        metas: {
          policy: "",
          speakerName: "",
          speakerUuid: SpeakerId("00000000-0000-4000-8000-000000000004"),
          styles: [
            {
              styleType: "talk",
              styleName: "",
              engineId,
              styleId: StyleId(0),
              iconPath: "",
              portraitPath: "",
              voiceSamplePaths: [],
            },
          ],
        },
      },
    ],
  });
  connect(store);
});
beforeEach(() => {
  sent.length = 0;
});

test("every edit is numbered, and the phrases after it carry its number", async () => {
  await open(1);
  await settled(1);
  expect(last("project")).toMatchObject({ revision: 1, edit: 1 });
  await lyric("き");
  await settled(2);
  expect(last("project")).toMatchObject({ revision: 1, edit: 2 });
});

test("sending and reopening a tension edit preserves the curve and note seed", async () => {
  await open(51);
  await settled(1);
  await store.actions.SET_TENSION_EDIT_DATA({
    trackId: track,
    startFrame: 1,
    tensionArray: [0.4, null, -0.25],
  });
  await settled(2);
  const sent = last("project");
  expect(sent).toMatchObject({
    tracks: {
      [track]: {
        notes: [{ phonemeSeedSource: 42 }],
        tensionEditData: [null, 0.4, null, -0.25],
      },
    },
  });
  link().open(
    JSON.stringify({
      appVersion: "0.27.0",
      talk: { audioKeys: [], audioItems: {} },
      song: { ...(sent?.song as object), tracks: sent?.tracks },
    }),
    52,
    track,
  );
  await vi.waitFor(() => expect(last("opened")?.revision).toBe(52));
  await settled(1);
  const reopened = store.state.tracks.get(track);
  expect(reopened?.notes[0].phonemeSeedSource).toBe(42);
  expect(reopened?.tensionEditData).toEqual([null, 0.4, null, -0.25]);
});

test("phoneme timing is placed in the open song, and only if nothing changed since", async () => {
  await open(2);
  await settled(1);
  const tracks = {
    [track]: { [note.id]: [{ phonemeIndexInNote: 0, offsetSeconds: -0.1 }] },
  };
  await lyric("き");
  await settled(2);
  link().retime({ revision: 2, edit: 1, tracks });
  expect(last("retimed")).toMatchObject({ edit: 1, applied: false });
  expect(store.state.tracks.get(track)?.phonemeTimingEditData.size).toBe(0);
  link().retime({ revision: 2, edit: 2, tracks });
  expect(last("retimed")).toMatchObject({ edit: 2, applied: true });
  await settled(3);
  const kept = store.state.tracks.get(track);
  expect(kept?.notes[0].lyric).toBe("き");
  expect(kept?.phonemeTimingEditData.get(note.id)?.[0].offsetSeconds).toBe(
    -0.1,
  );
});

test("opening a song doesn't stop the app's playback, and the user's stop does", async () => {
  await open(3);
  link().transport(1, true);
  await open(4);
  expect(last("stop")).toBeUndefined();
  await store.actions.SING_STOP_AUDIO();
  expect(last("stop")).toBeDefined();
  link().transport(1, false);
});

test("a song as slow as the app allows opens, and one that can't says so", async () => {
  await open(5, 20);
  expect(last("opened")).toMatchObject({ opened: true });
  await open(6, 5);
  expect(last("opened")).toMatchObject({ opened: false });
});

test("Showcase frames read the current song without editing or rendering it", async () => {
  await open(42);
  await settled(1);
  const { stage } = link();
  const { stage: view } = await import("@/svcover");
  const request = {
    revision: 42,
    edit: 1,
    rolls: [{ track: 1, left: 0, right: 4, high: 72, low: 48, head: 1 }],
  };
  sent.length = 0;
  link().transport(1, false);
  const editingPosition = store.getters.PLAYHEAD_POSITION;
  stage(request);
  link().transport(4, true);
  expect(store.getters.PLAYHEAD_POSITION).toBe(editingPosition);
  expect(view.value).toEqual(request);
  stage({ ...request, revision: 41, rolls: [] });
  expect(view.value).toEqual(request);
  stage(null);
  expect(view.value).toBeUndefined();
  link().transport(1, false);
  expect(store.getters.PLAYHEAD_POSITION).toBe(editingPosition);
  link().transport(2, false);
  expect(store.getters.PLAYHEAD_POSITION).toBe(2 * editingPosition);
  await Promise.resolve();
  expect(
    sent.filter((message) =>
      ["project", "phrases", "voice", "selected", "play"].includes(
        message.type,
      ),
    ),
  ).toEqual([]);
});

test("the toolbar follows each staged singer and beat without moving the editing head", async () => {
  const { mount } = await import("@vue/test-utils");
  const { nextTick } = await import("vue");
  const { hotkeyPlugin } = await import("@/plugins/hotkeyPlugin");
  const { default: Toolbar } =
    await import("@/components/Song/SongHeader/SongHeader.vue");
  const { default: SingerRow } =
    await import("@/components/Song/TrackCard/SingerRow.vue");
  const second = TrackId("00000000-0000-4000-8000-000000000006");
  link().open(project(120, second), 44, track);
  await vi.waitFor(() => expect(last("opened")?.revision).toBe(44));
  await settled(1);
  link().transport(1, false);
  const head = store.getters.PLAYHEAD_POSITION;
  const toolbar = mount(Toolbar, {
    props: { isSingerLoading: false },
    global: {
      provide: { [storeKey]: store },
      plugins: [hotkeyPlugin],
      stubs: {
        SongIconButton: {
          props: ["label"],
          template: '<button :aria-label="label" />',
        },
        SongIcon: true,
        ContextMenu: true,
        SingerRow: true,
      },
    },
  });
  const singers = () =>
    toolbar
      .findAllComponents(SingerRow)
      .map((row) => String(row.props("trackId")));
  const roll = {
    track: 2,
    left: 0,
    right: 8,
    high: 72,
    low: 48,
    head: 5.5,
    y: 0,
    height: 200,
    width: 800,
  };
  const frame = { revision: 44, edit: 1, sequence: 1, crop: false };
  try {
    expect(toolbar.find('[aria-label="Tracks"]').exists()).toBe(true);
    expect(toolbar.find('[aria-label="Parameters"]').exists()).toBe(true);
    link().stage({ ...frame, rolls: [roll] });
    link().transport(2.75, true);
    await nextTick();
    expect(singers()).toEqual([second]);
    expect(toolbar.get(".playhead-position").text()).toBe("00:02.750");
    link().stage({
      ...frame,
      sequence: 2,
      rolls: [{ ...roll, track: 1 }, roll],
    });
    await nextTick();
    expect(singers()).toEqual([track, second]);
    for (const row of toolbar.findAllComponents(SingerRow)) {
      expect(row.props("compact")).toBe(true);
    }
    expect(store.getters.PLAYHEAD_POSITION).toBe(head);
    link().stage(null);
    link().transport(1, false);
    await nextTick();
    expect(singers()).toEqual([track]);
    expect(toolbar.getComponent(SingerRow).props("compact")).toBe(false);
    expect(toolbar.get(".playhead-position").text()).toBe("00:01.000");
  } finally {
    link().stage(null);
    toolbar.unmount();
  }
});

test("a rejected second roll and a completed show preserve the edit and undo", async () => {
  const second = TrackId("00000000-0000-4000-8000-000000000006");
  link().open(project(120, second), 43, second);
  await vi.waitFor(() => expect(last("opened")?.revision).toBe(43));
  await settled(1);
  await lyric("き");
  await settled(2);
  await store.actions.SELECT_TRACK({ trackId: second });
  const { stage } = await import("@/svcover");
  link().transport(1, false);
  const head = store.getters.PLAYHEAD_POSITION;
  const roll = { track: 1, left: 0, right: 4, high: 72, low: 48, head: 1 };
  for (const track of [3, 2]) {
    link().stage({ revision: 43, edit: 2, rolls: [roll, { ...roll, track }] });
    expect(Boolean(stage.value)).toBe(track === 2);
    if (stage.value) link().transport(4, true);
    link().stage(null);
    link().transport(1, false);
    expect(store.getters.PLAYHEAD_POSITION).toBe(head);
    expect(store.getters.SELECTED_TRACK_ID).toBe(second);
    expect(store.state.tracks.get(second)?.notes).toEqual([]);
    expect(store.getters.CAN_UNDO("song")).toBe(true);
  }
  await store.actions.UNDO({ editor: "song" });
  expect(store.state.tracks.get(track)?.notes[0].lyric).toBe(note.lyric);
});

test("the host gets 24 kHz phrases even when the engine defaults to 48 kHz", async () => {
  const engineId = store.state.engineIds[0];
  store.mutations.SET_ENGINE_STATE({ engineId, engineState: "READY" });
  const request = vi
    .spyOn(globalThis, "fetch")
    .mockResolvedValue(
      new Response(new Blob(), { headers: { "Content-Type": "audio/wav" } }),
    );
  try {
    await store.actions.FRAME_SYNTHESIS({
      engineId,
      styleId: StyleId(3003),
      query: {
        frameRate: 93.75,
        outputSamplingRate: 48000,
        outputStereo: false,
        volumeScale: 1,
        f0: [440],
        volume: [1],
        phonemes: [{ phoneme: "a", frameLength: 1 }],
      },
    });
    const body = request.mock.calls.at(-1)?.[1]?.body;
    if (typeof body !== "string") throw new Error("Missing synthesis request");
    expect(JSON.parse(body)).toMatchObject({
      outputSamplingRate: 24000,
      f0: [440],
    });
  } finally {
    request.mockRestore();
  }
});
