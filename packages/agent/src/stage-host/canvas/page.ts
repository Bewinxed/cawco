/**
 * What the canvas page shares between its parts: the page itself (`Page`),
 * what a mode answers it with (`Mode`), and the shapes both stand on
 * (sections, columns, views, mounted stories). The runtime (runtime.ts)
 * makes the page and hands it to the mode (stage.ts); both read these
 * shapes from here, so neither imports the other.
 */

import type { CanvasDial } from "@cawco/core/canvas-dial";
import { isRecord } from "@cawco/core/is-record";
import type { LayoutRead } from "@cawco/core/layout-guides";
import type { ViewScreen } from "@cawco/core/page-wire";
import { isA, MutationWatch } from "@cawco/core/realm";
import type { SectionPlan } from "@cawco/core/section-plan";
import {
  type AnimationRead,
  type CanvasSpec,
  type FramePictureRead,
  type Interaction,
  type PageBy,
  type PageError,
  type Scheme,
  SECTION_BEHIND,
  SECTION_BROKEN,
  SECTION_MENDED,
  SECTION_SWAPPED,
  SECTION_WRITTEN,
  type SectionSaved,
  type SectionSheet,
  type SheetOnPage,
  type StageError,
  type StageErrorKind,
  type Story,
  type StoryThrew,
  type SweepAt,
} from "@cawco/core/stage";
import type { PartRead, StageDials } from "@cawco/core/stage-graph";
import type { StageMeasuring } from "@cawco/core/stage-measure";
import { onPaneAway, paneAway } from "./away";
import type { StoryBody } from "./body";
import type { DrawnEdition } from "./edition";
import { stageScroll } from "./held-scroll";
import { type deltaOf, keyframeEffectOf } from "./measure";
import type { OwnModules, RunnerModule } from "./own";
import type { PageStyle } from "./page-style";
import type { Rewrite } from "./pseudo";
import type { PseudoState } from "./state-class";

/** What the adapter is handed for one story (Storybook's `decorateStory` inputs). */
export interface MountSpec {
  args: Record<string, unknown>;
  component: unknown;
  context: Record<string, unknown>;
  decorators: unknown[];
  render: unknown;
}

/** What an adapter mounted: taken down, or its props changed in place. */
interface Drawn {
  /** Answers once the drawing is in the page, has thrown or is taken down, where the framework may mount it after `mountStory` returns (Svelte's `await` in a component); absent, it stands there as that returns. */
  arrived?: Promise<void>;
  unmount: () => void;
  update: (next: Record<string, unknown>) => void;
}

/** A mounted story: `unmount` takes it down, runs what its `beforeEach` gave to clean up, unless `cleanup` has, and lets go of the modules it held of its own. */
export interface Mounted extends Drawn {
  /** What its `beforeEach` gave to clean up, run once: before the next story in its place is made ready, as Storybook does. */
  cleanup: () => Promise<void>;
  /** What its loaders brought, for its `play`. */
  loaded: Record<string, unknown>;
}

/** A story made ready to mount ({@link Page.readyStory}): its loaders and `beforeEach` run on modules no mount has touched. */
export interface Ready {
  cleanup: () => Promise<void>;
  /** Why it can't mount: its seed can't reach its component, or a loader or a `beforeEach` threw. */
  error?: PageError;
  /** The width's document opened for it (a build's seeded story): `take`, the page's from here on, ahead of its mount; `shown`, seen in the last one's place once it is mounted. */
  frame?: { shown: () => void; take: () => void } | undefined;
  /** What its loaders brought. */
  loaded: Record<string, unknown>;
  name: string;
  /** Lets go of the modules it holds of its own, once it is down. */
  release: () => Promise<void>;
  section: Section;
  spec: MountSpec;
}

/** What the project's preview file (Storybook's `.storybook/preview.*`) gives every story to stand in. */
export interface StoryStands {
  decorators?: unknown;
  parameters?: unknown;
}

/** How a page mounts one story, by its own framework (host.ts `ADAPTER`). */
export interface Adapter {
  mountStory: (
    target: HTMLElement,
    spec: MountSpec,
    failed: (error: unknown) => void
  ) => Drawn;
}

/** A story's play function, called with the page's context for it. */
export type PlayFn = (context: object) => Promise<void> | void;

/** A function of the project's called with a story's context: a `beforeEach`, a loader. */
type ContextFn = (context: object) => unknown;

/** A story's or a meta's CSF object as the page reads it (Storybook's CSF 3): each field kept as the page can use it, any other dropped. */
export interface Csf {
  args?: object;
  /** Run before each mount of the story (Storybook's one function or a list): what it writes into the modules it imports is that mount's own (own.ts, a runner of its own), and a function it gives back is run as the mount goes. */
  beforeEach?: ContextFn[];
  component?: unknown;
  decorators?: unknown[];
  from?: unknown;
  /** Run before each mount, ahead of its `beforeEach`: what each brings is in the context's `loaded`. */
  loaders?: ContextFn[];
  name?: string;
  parameters?: object;
  play?: PlayFn;
  render?: unknown;
  title?: string;
}

/** `value` as an object, or undefined where it is none. */
export const objectOf = (value: unknown): object | undefined =>
  typeof value === "object" && value !== null ? value : undefined;

/** The functions a CSF field holds, one or a list, each called on `on`, the export it is written on. */
const functionsOf = (field: unknown, on: object): ContextFn[] =>
  (Array.isArray(field) ? field : [field])
    .filter((one) => typeof one === "function")
    .map((one) => (context) => Reflect.apply(one, on, [context]));

/**
 * What a states file exports for a story or its meta, read as CSF: an
 * object, or a function story (its `render`, beside any field written on
 * it); null for any other export. A field of the wrong kind is left out.
 */
export function readCsf(value: unknown): Csf | null {
  if (!value || (typeof value !== "object" && typeof value !== "function")) {
    return null;
  }
  const fields: Record<string, unknown> = {
    ...(typeof value === "function" ? { render: value } : {}),
    ...Object.fromEntries(Object.entries(value)),
  };
  const { beforeEach, decorators, loaders, name, play, title } = fields;
  return {
    args: objectOf(fields.args),
    beforeEach: functionsOf(beforeEach, value),
    component: fields.component,
    decorators: Array.isArray(decorators) ? decorators : undefined,
    from: fields.from,
    loaders: functionsOf(loaders, value),
    name: typeof name === "string" ? name : undefined,
    parameters: objectOf(fields.parameters),
    // The project's function, called on the export it is written on.
    play:
      typeof play === "function"
        ? (context) => Reflect.apply(play, value, [context])
        : undefined,
    render: fields.render,
    title: typeof title === "string" ? title : undefined,
  };
}

/** The page's one element the canvas draws in (the stage's page carries it). */
export function canvasOf(): HTMLElement {
  const canvas = document.getElementById("cawco-canvas");
  if (!canvas) {
    throw new Error("[cawco] the page has no #cawco-canvas");
  }
  return canvas;
}

/** A states file's module as the stage serves it (`cawco:sheet/<file>.js`). */
export interface SectionModule {
  module: Record<string, unknown>;
  SHEET: SectionSheet;
}

/** The states file story `name` of `section` mounts from: its runner's while it stands on modules of its own (own.ts), else the page's. */
export const moduleOf = (
  section: Section,
  name: string
): Record<string, unknown> =>
  section.own?.modules.get(name) ?? section.mod?.module ?? {};

/** What a story says that its mount takes nothing from: its args, set in place, its label, and the move played into it. */
const APART_FROM_MOUNT = new Set(["args", "from", "name", "play"]);

/** Everything else a story's export says, by field: what it is mounted with. */
const mountFieldsOf = (value: unknown): Map<string, unknown> =>
  new Map(
    [
      ...(typeof value === "function" ? [["render", value] as const] : []),
      ...Object.entries(value ?? {}),
    ].filter(([field]) => !APART_FROM_MOUNT.has(field))
  );

/** Whether two stories' `parameters` say the same: plain values by what they hold, anything else by identity. */
const sameSaid = (a: unknown, b: unknown): boolean => {
  if (!(isRecord(a) && isRecord(b))) {
    return Object.is(a, b);
  }
  const keys = Object.keys(a);
  return (
    keys.length === Object.keys(b).length &&
    keys.every((key) => key in b && sameSaid(a[key], b[key]))
  );
};

/** Whether a CSF export, a story's or its meta's, runs anything before a mount. */
const prepares = (value: unknown): boolean => {
  const csf = readCsf(value);
  return !!(csf?.beforeEach?.length || csf?.loaders?.length);
};

/**
 * Whether stories `one` and `other` of `section` differ in their args alone,
 * so an instance mounted as one is the other once its args are set on it.
 * Any other field of theirs that differs (a decorator, a render, a
 * component, a parameter, and any field this page reads nothing of) takes a
 * mount of its own, as does a story that a `beforeEach` or a loader, its own
 * or its meta's, makes ready: they run with its context before each mount.
 */
export function differInArgsAlone(
  section: Section,
  one: string,
  other: string
): boolean {
  if (one === other) {
    return true;
  }
  const mod = section.mod?.module ?? {};
  if ([mod.default, mod[one], mod[other]].some(prepares)) {
    return false;
  }
  const a = mountFieldsOf(mod[one]);
  const b = mountFieldsOf(mod[other]);
  return [...new Set([...a.keys(), ...b.keys()])].every((field) =>
    field === "parameters"
      ? sameSaid(a.get(field) ?? {}, b.get(field) ?? {})
      : Object.is(a.get(field), b.get(field))
  );
}

/**
 * Why a section didn't load: its states file isn't there (`missing`), the
 * stage couldn't compile a module it imports (`compile`, with Vite's code
 * frame when it sent one), or its code threw in the page (`page`).
 */
export interface SectionFailure {
  error: PageError;
  frame: string | null;
  kind: StageErrorKind;
}

/** What a live stage's width document hands the canvas page besides: its Vite's updates and its modules, each its page's own. */
interface LiveEntry {
  /** Which edition of the files it draws; none on a machine whose agent is from before 0.1.24. */
  edition?: DrawnEdition;
  /** The module at `url` (its `import.meta.url`) that the update now applying failed to run: its address on the stage, and an ask of what it threw, answered off the browser's own record of that import; null for one that runs now. */
  failed: (url: string) => {
    module: string;
    thrown: () => Promise<{ error: unknown } | null>;
  };
  /** The section of states file `file` held by this document on its stage, which hears of each save that reaches it (host.ts `SECTION_HELD`). */
  hold: (file: string) => void;
  /** Vite's module runner, from the Vite serving the page. */
  moduleRunner: () => Promise<RunnerModule>;
  /** The page's one instance of the module at `address` on the stage: out of the document's packs (host link.ts), else imported at its address. */
  pageModule: (address: string) => Promise<unknown>;
}

/** What a width's document hands the canvas page as its entry runs (host.ts `entryModule`; a build's, `frameModule`, by core stage-build.ts `CANVAS_CONTRACT`): its adapter, and its loads. */
export interface FrameEntry {
  adapter: Adapter;
  /** A live stage's; none in a build, which nothing updates. */
  live?: LiveEntry;
  /** A section's module in this document; `fresh`, past whatever the browser kept of an import of it that failed. */
  load: (file: string, fresh?: boolean) => Promise<SectionModule>;
  /** The app's global styles and the project's preview file, loaded once into this document. */
  shared: () => Promise<StoryStands>;
}

/** A width's document, open and its entry run (frame-doc.ts `openFrame`): one load of its iframe, which may load another. */
export interface WidthFrame {
  /** Its iframe loaded again; answers the document that comes. */
  readonly again: () => Promise<WidthFrame>;
  /** A load of it anew was asked for: Vite's, for what happened on the stage, or one behind the person's own hand in it. */
  readonly asked: boolean;
  readonly doc: Document;
  /** What `work`, code of the document's, answers; rejected with frame-doc.ts `DocumentWent` once the document goes, since it never answers then. */
  readonly during: <T>(work: Promise<T>) => Promise<T>;
  /** The edition the stage served it at (core `EDITION_META`); null for a build's. */
  readonly edition: number | null;
  readonly el: HTMLIFrameElement;
  readonly entry: FrameEntry;
  /** It went: its iframe loads another ({@link WidthFrame.next}), or was taken out. */
  readonly gone: boolean;
  /** Where its drawings stand, one under another from its top. */
  readonly holder: HTMLElement;
  /** The document that comes to stand in its iframe after it; rejected where that ran no entry. */
  readonly next: Promise<WidthFrame>;
  readonly win: Window & typeof globalThis;
}

/** What the canvas page's entry hands its runtime (host.ts `entryModule`); a story's own loads are each width's document's (frame-doc.ts `FrameEntry`). */
export interface BootOptions {
  /** The page is drawn from a design's build, with no stage behind it (built.ts): where each states file's sheet is, by its file. None on a live stage's page. */
  built?: {
    /** Its build's key, which a throw is told to its agent with (fault.ts). */
    key: string;
    sheets: Readonly<Record<string, string>>;
    /** The stories that may follow one another in one document (core stage-build.ts `StageBuilt.steady`), each as `file:Story`. */
    steady: readonly string[];
  };
  /** The house faces' `@font-face` rules (the house set's, Source Sans 3 and Source Code Pro, and Nunito's), their files served beside the canvas. */
  faces: string;
  /** The toolchain root, absolute: dev paths are made relative to it. */
  root: string;
  /** On the stage's own page: `files`' sections held by the page while it stands, and each save of them heard (core `SECTION_SAVED`). */
  saves?: ReaderHost["saves"];
  /** CawCo's tokens (DESIGN.md), `:root` scoped by the page's style to its own (page-style.ts). */
  tokens: string;
}

/** The pseudo-classes each forced interaction puts on a body. */
export const FORCED: Record<Exclude<Interaction, "rest">, PseudoState[]> = {
  hover: ["hover"],
  focus: ["focus", "focus-visible", "focus-within"],
  pressed: ["active", "hover"],
};

/** The class a probe's body carries while its values are read: nothing in it moves (page-style.ts PAGE_CSS). */
export const HELD = "cawco-held";

/** Where a body's width comes from: px, the story's own form, or the page's own window (the design graph's Adapt), which CSS lays it out at as the window resizes. */
export type WidthSlot = number | "own" | "window";

/** A body's width as it is sized (runtime.ts `sizeBody`): px, or the page's own window. */
export type BodyWidth = number | "window";

export interface View {
  /** The stage: a width picked wider than the page's room is scaled to fit it; off, it is drawn 1:1 and the page scrolls across it. */
  fit: boolean;
  motion: "on" | "reduce";
  /** `page`: drawn in the page's own scheme. */
  scheme: Scheme | "both" | "page";
  /** What its viewport lengths answer: the screen each width names, or the page's own window (core page-wire.ts `ViewScreen`). */
  screen: ViewScreen;
  /** Null: each story at its own window (core `storyWindow`). */
  widths: number[] | null;
}

/** Where a story is drawn: its forced interaction, its scheme and its width. */
export interface Column {
  interaction: Interaction;
  scheme: Scheme | "page";
  width: WidthSlot;
}

/** A story's interaction reading, from its off-screen probe. */
export interface Probe {
  delta: Map<
    Interaction,
    { animations: AnimationRead[] } & ReturnType<typeof deltaOf>
  >;
}

/** One states file's section of the page, whatever the page draws of it. */
export interface Section {
  /** Why its module didn't load; null while it hasn't failed. */
  failure: SectionFailure | null;
  file: string;
  loaded: boolean;
  loading?: Promise<void>;
  mod?: SectionModule;
  /** Its name in plain words: its states file's title, else its component's, else its file's. */
  name: string;
  /** Its stories that hold modules of their own, each in its own runner; none while none does. */
  own?: OwnModules;
}

/** The callbacks waiting for {@link nextTask}'s message, in order. */
const tasksDue: (() => void)[] = [];
const tasks = new MessageChannel();
tasks.port1.onmessage = () => tasksDue.shift()?.();
/**
 * The next task: the page draws and answers between two. A message's task,
 * never a timer's: a hidden tab wakes its timers once a second (Chromium's
 * background throttling), a chain of them once a minute after five
 * (intensive throttling), and a read takes several tasks for each story,
 * so a canvas in a tab out of sight read its sheet for minutes, or never.
 */
export const nextTask = () =>
  new Promise<void>((done) => {
    tasksDue.push(done);
    tasks.port2.postMessage(null);
  });

/** Whether no frame comes now: the tab is out of sight (the browser draws none), or the pane is away (its frames held). */
const frameless = () => document.visibilityState === "hidden" || paneAway();
/** Each {@link frameTick} waiting on a frame, ended once frames stop coming. */
const framesAwaited = new Set<() => void>();
/** Frames stopped coming: whoever waits on one goes on without it. */
const framesStopped = () => {
  if (frameless()) {
    for (const go of framesAwaited) {
      go();
    }
  }
};
addEventListener("visibilitychange", framesStopped);
// The pane said it is away, or back: a pane gone away ends every wait on a frame.
onPaneAway(framesStopped);

/**
 * Two frames on: what was mounted has drawn and its first frames' work is
 * done. Where no frame comes (a tab out of sight, a pane away) nothing is
 * drawn to wait for, so it is the next task: a read waiting on a frame
 * there never ended, and the report a session reads waited with it.
 */
export const frameTick = () =>
  new Promise<void>((done) => {
    let ended = false;
    const go = () => {
      if (!ended) {
        ended = true;
        framesAwaited.delete(go);
        done();
      }
    };
    if (frameless()) {
      nextTask().then(go);
      return;
    }
    framesAwaited.add(go);
    requestAnimationFrame(() => requestAnimationFrame(go));
  });

/* --- Settling: the one rule every read of a drawing waits on ------------- */

/** The longest a drawing is waited on to settle, ms: one whose motion never ends (a script writing it every frame, a chain of arrivals) is read as it stands then. */
export const SETTLE_MOST_MS = 3000;

/** The quiet a drawing comes to as it mounts, ms: its own arrivals (a read-back the hub answered) have played, so what is done to it next is done to it at rest. */
export const REST_MS = 600;

/** An animation the state runs as its own: a loop, or one on a scroller's timeline. It never ends, so nothing waits on it and nothing lands it. */
export const statesOwn = (animation: Animation) =>
  // A width's document's timeline is its own window's class (frame-doc.ts): read by name.
  animation.timeline?.constructor.name !== "DocumentTimeline" ||
  animation.effect?.getComputedTiming().iterations === Number.POSITIVE_INFINITY;

/**
 * An animation the page holds paused: an open sheet carries its exit so, at
 * its start, until it closes (dashboard ui/sheet `data-stood`), and its
 * entrance until a frame has drawn it. Where it is held is what the page
 * shows, so nothing lands it: it lands once the page lets it run.
 */
export const heldPaused = (animation: Animation): boolean =>
  animation.playState === "paused";

/** An animation at its end at once; one that can't be (paused at no rate) is left as it stands. */
export function land(animation: Animation): void {
  try {
    animation.finish();
  } catch {
    // InvalidStateError: a rate of 0 or an endless effect has no end to land on.
  }
}

/** What a keyframe says beside the values it holds. */
const KEYFRAME_TIMING = new Set([
  "composite",
  "computedOffset",
  "easing",
  "offset",
]);

/**
 * `run` stood at its end until the answer is called, which puts it back
 * where it stood. A CSS transition is never moved itself: WebKit takes one
 * read at its end for done and starts it again as it is put back, for ever
 * (51 `transitionend`s of one opened menu, WebKit 27.2). What it ends at is
 * held over it instead, by an animation of ours that goes before anything
 * is drawn.
 */
function heldAtEnd(run: Animation): () => void {
  const { effect } = run;
  if (
    run.constructor.name === "CSSTransition" &&
    isA(effect, "KeyframeEffect") &&
    effect.target
  ) {
    const values = Object.fromEntries(
      Object.entries(effect.getKeyframes().at(-1) ?? {}).filter(
        ([name]) => !KEYFRAME_TIMING.has(name)
      )
    );
    const over = effect.target.animate([values, values], {
      duration: 1,
      fill: "both",
      ...(effect.pseudoElement ? { pseudoElement: effect.pseudoElement } : {}),
    });
    return () => over.cancel();
  }
  const stood = run.currentTime;
  run.currentTime =
    run.playbackRate < 0 ? 0 : (effect?.getComputedTiming().endTime ?? stood);
  return () => {
    run.currentTime = stood;
  };
}

/** Each element of `root` that is scrolled, in its open shadow roots too, and how far. */
function scrolledIn(
  root: Document | ShadowRoot
): { el: Element; left: number; top: number }[] {
  return [...root.querySelectorAll("*")].flatMap((el) => {
    const { scrollLeft: left, scrollTop: top } = el;
    return [
      ...(left === 0 && top === 0 ? [] : [{ el, left, top }]),
      ...(el.shadowRoot ? scrolledIn(el.shadowRoot) : []),
    ];
  });
}

/**
 * What `read` answers with each of `runs` at its end, read in this task and
 * put back where it stood before the browser draws or says anything of it:
 * where a motion takes what it moves, known from its first frame. Every
 * scroller stands where it stood too: laid out at the end of a motion that
 * shortens what it holds, or that gives it more room, the browser moves it
 * up to the end of what is left, and leaves it there.
 */
export function atEnd<Read>(
  runs: readonly Animation[],
  read: () => Read
): Read {
  if (runs.length === 0) {
    return read();
  }
  const docs = new Set(
    runs.flatMap((run) => keyframeEffectOf(run)?.target?.ownerDocument ?? [])
  );
  const scrolled = [...docs].flatMap(scrolledIn);
  const back = runs.map(heldAtEnd);
  let moved: typeof scrolled = [];
  try {
    const answer = read();
    moved = scrolled.filter(
      ({ el, left, top }) => el.scrollTop !== top || el.scrollLeft !== left
    );
    return answer;
  } finally {
    for (const put of back) {
      put();
    }
    // Once the motion is back, so each has the length it stood in.
    stageScroll(() => {
      for (const { el, left, top } of moved) {
        el.scrollTo({ behavior: "instant", left, top });
      }
    });
  }
}

/** A finite animation that runs: one a story's arrival set off (a Svelte `in:`, a fold), never a loop or a scroller's. */
export const arriving = (run: Animation): boolean =>
  run.playState === "running" &&
  !statesOwn(run) &&
  Number.isFinite(Number(run.effect?.getComputedTiming().endTime));

/** Every animation in `root`, its open shadow roots' too. */
function animationsIn(root: Element): Animation[] {
  const all: Animation[] = [...root.getAnimations({ subtree: true })];
  const trees: (Element | ShadowRoot)[] = [root];
  for (let tree = trees.pop(); tree; tree = trees.pop()) {
    for (const one of tree.querySelectorAll("*")) {
      if (one.shadowRoot) {
        all.push(...one.shadowRoot.getAnimations());
        trees.push(one.shadowRoot);
      }
    }
  }
  return all;
}

/** Whether the drawing in `root` is settled: the page's fonts loaded, and no finite animation running in it (its open shadow roots too). */
export const settledIn = (root: Element): boolean =>
  root.ownerDocument.fonts.status === "loaded" &&
  !animationsIn(root).some(arriving);

/**
 * The drawing in `root` come to rest before it is read: each finite
 * animation it runs landed at once (a read says where its motion ends,
 * never a frame on its way; one the page holds paused stands as held,
 * {@link heldPaused}), frame after frame, until it is
 * {@link settledIn} and nothing in it changed (a node, an attribute below
 * `root`, its text, a new animation) for `quietMs`; with 0, for one frame.
 * At most {@link SETTLE_MOST_MS}, or until `stop` says no one waits on it:
 * past that it is read as it stands. The stage's drawing (stage.ts) and the
 * rig's reads (rig.ts) both come to rest by it.
 */
export async function untilSettled(
  root: HTMLElement,
  quietMs: number,
  stop: () => boolean = () => false
): Promise<void> {
  const end = performance.now() + SETTLE_MOST_MS;
  let changed = false;
  const changes = new MutationWatch((records) => {
    // The root's own attributes are its dressing (its width, its scheme), never the drawing's.
    if (
      records.some((one) => !(one.type === "attributes" && one.target === root))
    ) {
      changed = true;
    }
  });
  changes.observe(root, {
    subtree: true,
    childList: true,
    attributes: true,
    characterData: true,
  });
  const known = new Set<Animation>();
  const held = new Set<Animation>();
  let still = performance.now();
  try {
    while (performance.now() < end && !stop()) {
      await frameTick();
      // Asked once a turn: the engine's list costs as many animations as the page holds (rig.ts `probe`).
      const all = animationsIn(root);
      for (const animation of all) {
        if (known.has(animation) || statesOwn(animation)) {
          continue;
        }
        if (heldPaused(animation)) {
          // New to the drawing, so a change; looked at again each turn, for when it runs.
          changed ||= !held.has(animation);
          held.add(animation);
        } else {
          known.add(animation);
          land(animation);
          changed = true;
        }
      }
      if (
        changed ||
        root.ownerDocument.fonts.status !== "loaded" ||
        all.some(arriving)
      ) {
        changed = false;
        still = performance.now();
      } else if (performance.now() - still >= quietMs) {
        break;
      }
    }
  } finally {
    changes.disconnect();
  }
}

/** The longest a drawing is waited on to come into the page, ms: one that awaits what never answers. Ours: well past a cold module's load on a busy machine. */
export const ARRIVE_MOST_MS = 10_000;

/**
 * The frame after `mounted`'s drawing came into the page ({@link Drawn}
 * `arrived`): what every read of a new mount waits on before it asks what
 * was drawn or how tall it is. Read sooner, a story whose component awaits
 * its module read as empty, and as having no height of its own. At most
 * {@link ARRIVE_MOST_MS}, or until `stop` says no one waits on it; answers
 * whether it came.
 */
export async function untilArrived(
  mounted: Pick<Drawn, "arrived"> | undefined,
  stop: () => boolean = () => false
): Promise<boolean> {
  const end = performance.now() + ARRIVE_MOST_MS;
  let here = !mounted?.arrived;
  mounted?.arrived?.then(() => {
    here = true;
  });
  do {
    await frameTick();
  } while (!(here || stop()) && performance.now() < end);
  return here;
}

/** The canvas's state, for the stage's daemon render and the probe kit. */
export interface CanvasState extends Partial<StageMeasuring> {
  /** Each of `files` the page isn't drawing drawn for the report, on the stage's own page (rig.ts); none on any other page. */
  draw?: (files: readonly string[]) => void;
  /** The states files the stage's own page is drawing now, until the stage has answered its post of them (rig.ts); none on any other page. */
  drawing?: () => string[];
  /** The sections the stage's sweep has read and posted, in order (a render answers the others as undrawn). */
  drawn: string[];
  files: string[]; /**
   * The stage's room the window lacks to hold state `key`'s drawing whole
   * at 1:1, {0, 0} when it does; null when the stage doesn't stand at it.
   */
  lacks?: (key: string) => { h: number; w: number } | null;
  /**
   * The alignment guides turned on over state `key`'s drawing, for its
   * picture, and what they read (core layout-guides.ts); null when the
   * stage doesn't stand at it.
   */
  layout?: (key: string) => Promise<LayoutRead | null>;
  loaded: () => string[];
  /** The parts of state `key`'s drawing as Compare matches them (diff.ts), for the hub's picture of a state compared with; null when the stage doesn't stand at it. */
  parts?: (key: string) => PartRead[] | null;
  /** State `key`'s drawing as it stands, for its picture; null when the stage doesn't stand at it. */
  picture?: (key: string) => FramePictureRead | null;
  /**
   * The stage brought to state `key` for its picture: mounted afresh at
   * rest, its interaction forced on the drawing; answers the room the
   * window still lacks for it (`lacks`), or why its play did not bring it.
   */
  pose?: (
    key: string
  ) => Promise<{ h: number; w: number } | { refused: string } | null>;
  reports: number;
  /** Whether state `key`'s drawing is settled: fonts loaded, no finite animation running in it. */
  settled?: (key: string) => boolean;
  setView: (next: Partial<View>) => void;
  /**
   * The state of story `name` (`Story`, or `file:Story` where two states
   * files name one story alike) in interaction `interaction`, for its
   * picture: its key once its section has drawn; or why there is none, in
   * words.
   */
  stateNamed?: (
    name: string,
    interaction?: Interaction,
    direction?: string
  ) => Promise<{ key: string } | { refused: string }>;
  /** The section the stage's sweep is on, and its step; null before it starts and once it has swept. */
  sweepAt: SweepAt | null;
  /** The sections the sweep takes, in order: a stage's render asked for one state, that state's alone (core `sweptFiles`); else every one. */
  sweeps: string[];
  /** Every section the sweep takes drawn once: a stage's render reads the stage's report then. */
  swept: boolean;
  view: View;
}

declare global {
  interface Window {
    __cawcoCanvas?: CanvasState;
    __cawcoErrors?: { at: number; error: unknown }[];
    __cawcoSheetChosen?: string | null;
    /** Each section's sheet as last told the pane, by its file: the overlay tells a pane that says hello late every one. */
    __cawcoSheetsOnPage?: Record<string, SheetOnPage>;
    /** The overlay's bridge into the artifact's doc, when a panel shows the page. */
    cawco?: Bridge;
  }
  /** The window events of the stage's HMR: its client module (host.ts) dispatches each as Vite's `import.meta.hot` hears it. */
  interface WindowEventMap {
    "cawco:after-update": CustomEvent<null>;
    /** An update passed the document by ({@link LiveEntry} `edition`). */
    "cawco:behind": CustomEvent<null>;
    /** Vite loads the document again for what happened on the stage: a file it serves moved, or its server went (host.ts `entryModule`). */
    "cawco:reloading": CustomEvent<null>;
    "cawco:section": CustomEvent<SectionModule>;
    /** A module an update names didn't run: its own address in the document, as it stood. */
    "cawco:update-failed": CustomEvent<string>;
    "cawco:updates": CustomEvent<string[]>;
    [SECTION_BEHIND]: CustomEvent<string>;
    [SECTION_WRITTEN]: CustomEvent<string>;
    [SECTION_BROKEN]: CustomEvent<{ error: StageError; files: string[] }>;
    [SECTION_MENDED]: CustomEvent<string[]>;
    [SECTION_SWAPPED]: CustomEvent<string[]>;
  }
}

/** The overlay's bridge into the artifact's doc (preview overlay/page.ts `cawco`), when a panel shows the page. */
export interface Bridge {
  on: (
    event: "picks",
    listener: (picks: Record<string, { value?: unknown }>) => void
  ) => () => void;
  set: (key: string, value: unknown) => Promise<void>;
}

/**
 * What a mode (the stage's one drawing, or its column of drawings)
 * answers the page's shared work with: what it does as a section is shown,
 * fails, is restyled or overridden, and what it holds mounted.
 */
export interface Mode {
  /** The bodies mounted where the person sees them, each with its story: that story's dials reach it. */
  bodies: () => Iterable<{
    body: HTMLElement;
    /** The args the direction it is drawn in sets, over any dial's. */
    directed: Record<string, unknown>;
    /** Its story's states file. */
    file: string;
    mounted: Mounted | undefined;
    story: string;
    /** The args its story is written with, no dial's in them: what an `arg` dial goes back to. */
    written: Record<string, unknown>;
  }>;
  /** A section's module didn't load, or a save broke one it is drawn from: it says why in its own place, in place of its drawings. */
  failed: (section: Section, failure: SectionFailure) => void;
  /** The inspector set or let go story `story`'s args in `section`. */
  overridden: (section: Section, story: string) => void;
  /** The page's scheme turned, or the view did: what draws in it is dressed again. */
  redressed: () => void;
  /** The project's sheets changed: what reads them reads again. */
  restyled: () => void;
  /** The inspector's story, or none. */
  selected: (story: string | null) => void;
  /** A section's module loaded (or loaded again as it was edited): its stories are to be drawn. */
  shown: (section: Section) => void;
  /** What the page draws from moved ({@link Page.sourced}): the state on show is mounted again from it, in its new document. */
  sourced: () => Promise<void>;
  /** A file a section is drawn from was swapped in place by its framework's HMR: what it draws stays mounted. */
  swapped: (section: Section) => void;
  /** A story drawn in `body` threw after it mounted (an edit its framework applied in place, an effect): it says why in its own place until it is drawn again. */
  threw: (body: HTMLElement) => void;
  /** Vite sent an update (any page's, this page's or not): what the mode lays out is laid out again. */
  updated: () => void;
}

/** What the stage's own page boots its reader with. */
export interface ReaderHost {
  /** An error of no document it reads in, kept among the page's own. */
  heard: (error: unknown) => void;
  /** A page on a width's document of its own, the files as they stand, for `files`' sections; read by the reader alone, which closes it. */
  open: (files: string[]) => Page;
  /** `files`' sections held while the page stands, and `heard` told each save of them. */
  saves: (files: string[], heard: (saved: SectionSaved) => void) => void;
  state: CanvasState;
}

/**
 * The stage's own page's reader of the render report (rig.ts, which only
 * the `by=stage` entry imports): what the page's shared work and its
 * pictures ask of it. None on a page a person uses: such a page draws and
 * reads nothing for the report.
 */
export interface Reader {
  /** The interactions story `story` of states file `file` reaches, once read. */
  interactions: (file: string, story: string) => Promise<Interaction[]>;
  /** A report soon, once the page has been quiet a moment. */
  later: () => void;
  /** The page's sweep: each states file its address takes, loaded, read and posted in turn. */
  sweep: () => void;
}

/** What the page shares with its mode and its reader: its sections, mounting, dressing. */
export interface Page {
  /** The agent's dials as the panel shows them, with their values by story (core `StageDials`): each on the bodies that draw its story. */
  applyDials: (said: StageDials) => void;
  /** The args a story mounts with: the meta's, its own, the pane's live ones, then its own dials'. */
  argsOf: (section: Section, name: string) => Record<string, unknown>;
  readonly base: string;
  readonly by: PageBy;
  /** Its width's document taken out, and what its stories hold of their own let go. */
  close: () => void;
  /** A story's CSF object (a function story is its `render`). */
  csfOf: (mod: Record<string, unknown>, name: string) => Csf | null;
  /** The agent's dials the page sets: the address's spec's until the panel says its own. */
  dials: () => readonly CanvasDial[];
  /** A body dressed as a story drawn in `column` is: its scheme, width, forced state and the dials' variables. */
  dressBody: (
    body: HTMLElement,
    column: Column,
    story: Story,
    fills: boolean
  ) => void;
  /** Story `story` of `section` stands drawn, with nothing thrown: a live stage lets go of what this page met of it. */
  drew: (section: Section, story: string) => void;
  /** The canvas page's errors and those of this page's own document, the newest 20 of each, and a line saying how many more there were. */
  errorsNow: () => PageError[];
  /** What stands where a section that didn't load would, or its story `story` that threw (fault.ts): its Try again runs `again`. */
  failedCard: (
    section: Section,
    failure: SectionFailure,
    over?: { again: () => void; story: string; title: string }
  ) => HTMLElement;
  readonly files: string[];
  /** Whether story `story` of `section` is drawn as tall as its screen. */
  fills: (section: Section, story: string) => boolean;
  /** Story `rest` drawn in `body` has a width and no height of its own: from now on it is drawn as tall as its screen. */
  fillsScreen: (section: Section, story: Story, body: HTMLElement) => boolean;
  /** The width's document its stories draw in, once open (frame-doc.ts); null before. */
  readonly frame: WidthFrame | null;
  heard: (error: unknown) => void;
  /** A report soon, on the stage's own page (its {@link Reader}); nothing on any other. */
  later: () => void;
  loadSection: (section: Section) => Promise<void>;
  /** The stage's render opened the page to measure one move (core `MEASURE_PARAM`): it loads the state's section alone, reads nothing for the report and lays out nothing for a panel. */
  readonly measuring: boolean;
  /** Mounts a story made ready into `body`; what its mount said of itself is on `into`. */
  mountInto: (
    body: StoryBody,
    ready: Ready,
    into: { error?: PageError }
  ) => Mounted | undefined;
  /** Hears each width's document its stories come to mount in: the first as it opens, one that comes as that loads itself anew, and in a build one opened anew for a seeded story. */
  onFrame: (heard: (opened: WidthFrame) => void) => void;
  /** Its width's document opened, if it isn't yet: a section's load opens it otherwise. */
  open: () => void;
  /** The args a story is written with: as `argsOf`, no dial's in them. */
  ownArgsOf: (section: Section, name: string) => Record<string, unknown>;
  readonly plans: Record<string, SectionPlan>;
  quietly: (promise: Promise<unknown>) => void;
  /** Its width's document stands, which `frame` is from then on; pending while the first opens, and while one that went is followed by the next. Never handed out here, as a promise keeps what it answered. */
  readonly ready: Promise<void>;
  /**
   * Story `name` of `section` made ready to mount, as Storybook does before
   * every mount: what stood in its place (`was`) cleaned up after, its
   * modules made anew, its loaders run, then its `beforeEach`, the meta's
   * first. `args` is read once its modules are: they may hold its args.
   */
  readyStory: (
    section: Section,
    name: string,
    args: () => Record<string, unknown>,
    was?: Mounted
  ) => Promise<Ready>;
  readonly rewrite: Rewrite;
  rewriteAll: () => void;
  readonly root: string;
  /** The section's sheet told to the pane's inspector. */
  said: (section: Section) => Promise<void>;
  schemeOf: (column: Column) => Scheme;
  sectionOf: (file: string) => Section | undefined;
  readonly sections: Section[];
  /** The mode that draws this page's stories: what its sections' loads and the pane's words reach. */
  serve: (mode: Mode) => void;
  sizeBody: (body: HTMLElement, width: BodyWidth, fills?: boolean) => void;
  /** Its width's document's viewport set: `width` px or the canvas page's own window across, `height` px or its window's room down. */
  sizeFrame: (width: number | "window", height: number | "window") => void;
  /** The page draws from its design's live stage or its newest build from here on (core `STAGE_SOURCE`), what stands standing until that is up; rejected where it doesn't come. One its stage draws already is brought level with its files, and `behind` hears that it isn't (edition.ts). */
  sourced: (from: "build" | "live", behind: () => void) => Promise<void>;
  readonly spec: CanvasSpec;
  readonly state: CanvasState;
  /** The page's own sheet: a mode's rules, its duration tokens. */
  readonly style: PageStyle;
  /** Each story whose drawing threw, until it mounts again. */
  threwNow: () => StoryThrew[];
  /** The person, or a play, has acted in the drawing: what its app holds is no longer what its stories set, so the next seeded one is given a document of its own. */
  touched: () => void;
  readonly view: View;
  widthOf: (story: Story, slot: WidthSlot) => BodyWidth;
}
