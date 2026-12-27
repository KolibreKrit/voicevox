import { shallowRef } from "vue";
/**
 * What changes when SVCoverEditor shows this editor in its web view.
 *
 * The app gives its settings as JUCE initialisation data. Outside the app `hosted` is false, and the editor
 * works as VOICEVOX's own. svcoverLink.ts has the messages between the two.
 */
type Settings = { port: string; names: Record<string, string> };
type Juce = {
  backend?: { emitEvent: (id: string, data: unknown) => void };
  initialisationData?: { voicevox?: Settings[] };
};

const juce = (globalThis as { __JUCE__?: Juce }).__JUCE__;
const settings = juce?.initialisationData?.voicevox?.[0];

/** Whether SVCoverEditor shows this editor. */
export const hosted = juce?.backend != undefined && settings != undefined;

/** The port of the engine the app started. */
export const enginePort = settings?.port;

/** An output pair is kept for each track, and the app has this many. */
export const maxTracks = 16;

/** The shortcuts the editor keeps. The app's menus answer the others, such as Save. */
export const hostedShortcuts = new Set<string>([
  "再生/停止",
  "元に戻す",
  "やり直す",
  "コピー",
  "切り取り",
  "貼り付け",
  "すべて選択",
  "選択解除",
]);

/** Standalone VOICEVOX keeps its Japanese labels. The host uses English. */
export const getEditorText = (japanese: string, english: string) =>
  hosted ? english : japanese;

/** The English name the app gives a singer or a style. */
export const getEnglishName = (name: string) => settings?.names[name] ?? name;

/** True while the app's song replaces the editor's, when the store's own stops aren't the user's. */
export const replacing = { song: false };

export const send = (type: string, data: object = {}) =>
  juce?.backend?.emitEvent("voicevox", { type, ...data });

let copied = "";

/** The notes' clipboard. A web view asks before a page reads the system's, so the app's editor keeps its own. */
export const clipboard = {
  write: async (text: string) => {
    if (hosted) copied = text;
    else await navigator.clipboard.writeText(text);
  },
  read: async () => (hosted ? copied : await navigator.clipboard.readText()),
};

const isTextInputEvent = (event: Event) =>
  event.target instanceof HTMLElement &&
  (event.target.closest("input, textarea, [contenteditable]") != null ||
    ["INPUT", "TEXTAREA"].includes(document.activeElement?.tagName ?? ""));

/**
 * The app's web view turns Cmd+C, Cmd+X, Cmd+V and Cmd+A into the system's edit commands, so no key reaches
 * the page. Outside a text field those commands act on the notes.
 */
export const takeEditCommands = (actions: {
  copy: () => void;
  cut: () => void;
  paste: () => void;
  selectAll: () => void;
}) => {
  if (!hosted) return () => {};
  const stop = new AbortController();
  for (const name of ["copy", "cut", "paste"] as const) {
    document.addEventListener(
      `before${name}`,
      (event) => {
        if (!isTextInputEvent(event)) event.preventDefault();
      },
      { signal: stop.signal },
    );
    document.addEventListener(
      name,
      (event) => {
        if (isTextInputEvent(event)) return;
        event.preventDefault();
        actions[name]();
      },
      { signal: stop.signal },
    );
  }
  document.addEventListener(
    "selectstart",
    (event) => {
      if (isTextInputEvent(event)) return;
      event.preventDefault();
      if (event.target === document.body || event.target === document)
        actions.selectAll();
    },
    { signal: stop.signal },
  );
  return () => stop.abort();
};

export type StagePitchRun = { on: number; step: number; values: number[] };
export type StageRoll = {
  track: number;
  left: number;
  right: number;
  high: number;
  low: number;
  head: number;
  y: number;
  height: number;
  width: number;
};
export type StageFrame = {
  revision: number;
  edit: number;
  sequence: number;
  crop: boolean;
  rolls: StageRoll[];
};
export const stage = shallowRef<StageFrame>();

export const getStageToolbar = <T>(order: readonly T[], tpqn: number) => {
  const rolls = stage.value?.rolls;
  if (!rolls?.length) return undefined;
  return {
    singers: rolls.map((roll) => order[roll.track - 1]),
    ticks: rolls[0].head * tpqn,
  };
};
