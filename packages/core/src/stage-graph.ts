/**
 * The design graph's seam (Projects spec §5.10, tsk-18): the messages the
 * artifact panel and a component artifact's stage page speak across the one
 * frame that holds the component. The component lives in the project's
 * toolchain, on the stage's origin, inside that frame; the panel draws the
 * graph's chrome round it. So the two talk by messages alone, on the path
 * the inspector's `cawco:story-args` already takes: the panel's `post`, the
 * preview overlay's `fromHost` relay to a window event of the same name on
 * the page, and back through the overlay's `post` to the panel's `receive`.
 *
 * Every ask from the panel carries `ask`, a counter the panel owns; every
 * answer echoes it. A later ask of one kind supersedes one still in flight:
 * the page answers the one passed over `superseded: true` and does nothing
 * more for it.
 *
 * What never crosses: args, DOM, keyframes, elements. The panel names a
 * state ({@link StateRef}); the page resolves it to args from its states
 * file's module, which only the page holds (an arg may be a fixture import
 * the panel sees only as code).
 */

import { derivedName } from "@cawco/providers/derived-name";
import { type CanvasDial, canvasDialsOf } from "./canvas-dial";
import { nameWords } from "./name-words";
import { answerShare } from "./prompt-budget";
import { DAY_MS } from "./time";
import { graphWords as words } from "./words/graph";

/** One state of one states file, as the panel names it; the page resolves it to args. */
export interface StateRef {
  /** The direction it is drawn in, where the design's directions are arg values (core stage.ts `CanvasDirection`): those args, set over the story's. */
  args?: Record<string, unknown>;
  /** The states file, from the toolchain root (core `SheetOnPage.file`). */
  file: string;
  /** The story's export. */
  story: string;
  /** A variant of it: a story grouped under it at its width. */
  variant?: { story: string };
}

/** The story a state is drawn from: a variant's own, else its own. */
export const storyOf = (ref: StateRef): string =>
  ref.variant?.story ?? ref.story;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** What a record's name is written under, the likeliest first. */
const NAME_KEYS = [
  "name",
  "title",
  "label",
  "heading",
  "headline",
  "subject",
  "text",
] as const;

/** A list record's name, for the longest names: under the first of {@link NAME_KEYS} it has, else that of a record it holds (`{ task: { title } }`); a word's, itself. */
const recordName = (record: unknown): string => {
  if (typeof record === "string") {
    return record;
  }
  if (!isRecord(record)) {
    return "";
  }
  const named = NAME_KEYS.map((key) => record[key]).find(
    (one) => typeof one === "string"
  );
  if (named !== undefined) {
    return named;
  }
  return (
    Object.values(record).filter(isRecord).map(recordName).find(Boolean) ?? ""
  );
};

/** `list` cut: its first `count` records, or, with `longest`, the `count` with the longest names, the longest first. */
const cutRecords = (
  list: readonly unknown[],
  { count, longest }: { count: number; longest: boolean }
): unknown[] =>
  (longest
    ? list.toSorted((a, b) => recordName(b).length - recordName(a).length)
    : list
  ).slice(0, count);

/** What a clip animates, as the panel colours its bar (the `c-clip-*` tokens). */
export type ClipKind = "size" | "move" | "fade" | "tint" | "effect" | "other";

/** The properties of each kind, as the panel colours a clip by what it animates. */
const PROPERTIES_OF: Record<Exclude<ClipKind, "other">, readonly string[]> = {
  size: ["height", "block-size", "width", "inline-size", "clip-path"],
  move: ["transform", "translate", "scale", "rotate"],
  fade: ["opacity"],
  tint: ["background-color", "color", "border-color"],
  effect: ["filter", "box-shadow"],
};
/** Each property's kind, from `PROPERTIES_OF`. */
const KINDS = new Map<string, ClipKind>(
  Object.entries(PROPERTIES_OF).flatMap(([kind, properties]) =>
    properties.map((property): [string, ClipKind] => [
      property,
      kind as ClipKind,
    ])
  )
);

/**
 * The kind of what `properties` animate: the family of the most telling of
 * them, in the order the words name how a thing moves (`words.how`), so
 * "height, opacity" is a size, and only custom properties alone are "other".
 */
export const clipKindOf = (properties: Iterable<string>): ClipKind => {
  const said = new Set([...properties].map((one) => one.trim()));
  const telling = Object.keys(words.how).find((one) => said.has(one));
  return (telling && KINDS.get(telling)) || "other";
};

/** What one property of a clip animates between, as its first and last frames say it (a value the engine computed, in CSS). */
export interface ClipValue {
  from: string;
  property: string;
  to: string;
}

/** One animation a reach set off, as the page read it: the element and its frames stay on the page. */
export interface ClipRead {
  delay: number;
  /** Which way each of its runs goes, as the page wrote it: `alternate` turns back on each run after the first. */
  direction: ClipDirection;
  duration: number;
  easing: string;
  /** What moves, in words (the page's `nameOf`). */
  element: string;
  /**
   * A curve kept in its frames, as its progress: each frame's offset and
   * its share of the way from the first frame's value to the last's, for
   * its first property that moves as one plain number; null where none does.
   */
  frameCurve: [number, number][] | null;
  /** Its curve lives in its frames (a Svelte transition): a run of three or more frames on a linear timing. */
  framed: boolean;
  /** The agent's name for the group its thing stands in (`data-cawco-group` on it or round it); null in none. */
  group: string | null;
  /** Stable for the move's life: the order the engine started it in. */
  id: string;
  /** How many times it runs (`Infinity` reads as 0: it never ends); 1 for once. */
  iterations: number;
  kind: ClipKind;
  /**
   * Its legs: the offsets between its first frame and its last where a
   * frame stands (an A → B → C clip is one leg at 0.5); none for a clip of
   * two frames or one whose curve lives in its frames.
   */
  legs: number[];
  /** `opacity`, `transform, opacity`, a keyframes' name. */
  property: string;
  /** Ms since the move began, from its own start time on the page's document timeline. */
  start: number;
  /** The page's id for the element it animates: two clips of one element share it. */
  target: string;
  /** The page's id for the thing a row names; null once it is gone. */
  thing: string | null;
  /** What it animates between, per property: its first frame's value and its last's. */
  values: ClipValue[];
}

/** What one reach did to the drawing: every animation it set off, from the state that stood to the one reached. */
interface MoveRead {
  clips: ClipRead[];
  /** The story it moved from. */
  from: string;
  /** Its last clip's end, ms. */
  length: number;
  /** The story it moved to. */
  to: string;
}

/**
 * Pane → page. The page stands at `to`: the first reach, one on another
 * states file, or one from nothing (`from` null) mounts it afresh as its story leaves it, its own `play`
 * played unseen;
 * any other sets `to`'s args on the live instance, its own motion read as
 * it runs, then holds it to a fresh drawing of `to` and mounts it anew where
 * they differ. `play`: the move into `to` runs its story's `play` on the
 * instance standing at `from`. `still`: each animation read, then landed.
 * `alone`: the host shows `to`'s direction alone (the composer's well), so
 * the page loads no other states file; the graph's panel flips between them
 * and has the rest loaded once its first reach is answered.
 */
export const STAGE_REACH = "cawco:stage-reach";
export interface StageReach {
  alone: boolean;
  ask: number;
  from: StateRef | null;
  play: boolean;
  still: boolean;
  to: StateRef;
}

/**
 * The dials a story's list props have of their own, no agent declaring
 * them: how many of its records it draws, and whether the ones with the
 * longest names stand first. Named by the prop (`rows.count`,
 * `rows.longNames`), as no agent's dial can be.
 */
const LIST_DIALS = ["count", "longNames"] as const;
export interface ListDial {
  arg: string;
  sets: (typeof LIST_DIALS)[number];
}

const listDialName = ({ arg, sets }: ListDial): string => `${arg}.${sets}`;

/** The list dial `name` names; null for an agent's. */
export const listDialOf = (name: string): ListDial | null => {
  const sets = LIST_DIALS.find((one) => name.endsWith(`.${one}`));
  const arg = sets ? name.slice(0, -sets.length - 1) : "";
  return sets && arg ? { arg, sets } : null;
};

/** One story's dial values, by dial name. */
export type DialSets = Record<string, DialSet>;

/** The person's dial values, each under the story it was turned on ({@link storyKey}): a story not named draws its own args. */
export type StoryDials = Record<string, DialSets>;

/** A story as its dial values are kept under it: its states file and its export, as the tools write one (`src/lib/Row.stories.ts:Live`). */
export const storyKey = (file: string, story: string): string =>
  `${file}:${story}`;

/**
 * Pane → page: the agent's dials as the panel shows them (the canvas spec
 * of the revision it stands at, which may be newer than the one the page
 * loaded with) and the person's values of them, each under its story, set
 * through the live instance's update of its arg. The whole set each time:
 * a dial missing from its story goes back to as written.
 */
export const STAGE_DIALS = "cawco:stage-dials";
export interface StageDials {
  /**
   * The dials the panel shows. Absent from a panel older than this field
   * (a machine's build may run ahead of its hub's): its values are for the
   * set the page holds.
   */
  dials?: CanvasDial[];
  stories: StoryDials;
}

/**
 * Pane → page: the room the stage's floating head takes over the page's
 * top, px (the design graph's StagePane: its name, its glass, and while
 * comparing what differs). The page pads its column's top by it, so the
 * drawing at rest stands clear of the head and scrolls beneath it, and
 * draws the scroll edge effect under it; a ring brought into view stands
 * clear of it too (`scroll-padding-top`).
 */
export const STAGE_ROOM = "cawco:stage-room";
export interface StageRoom {
  px: number;
}
/**
 * Pane → page: one states file brought in, its stories loaded, read for
 * the report and its sheet said, before any state of it is reached: the
 * design graph's direction in front, whose states it can't name until its
 * sheet comes. The panel's page loads no states file until one is asked
 * for, by this or by a reach or a Compare naming it.
 */
export const STAGE_LOAD = "cawco:stage-load";
/**
 * On a page's `window`: the promise that it hears what the pane says to it.
 * A page whose code runs whole as its document is parsed listens by then and
 * sets none; one that listens from a module it loads after sets it as its
 * entry runs, and the overlay's `cawco:ready` waits for it, since the pane
 * sends its first words ({@link STAGE_LOAD}) on that ready and never again.
 */
export const LISTENING = "__cawcoListening";

/** On the window of a canvas page that follows its width's document through a load of its own (stage-host runtime.ts `documentWent`): one opened before CawCo 0.1.24 sets none. */
export const FOLLOWS = "__cawcoFollows";
export interface StageLoad {
  /** The states file, from the toolchain root. */
  file: string;
}

/** One dial's value as set on the drawing: a number, a colour or an option's words, a toggle. */
export type DialSet = number | string | boolean;

/**
 * Page → pane: each of the agent's dials as written, read off the drawing
 * once it first mounts (as the kept story's args hold its arg, else as its
 * prop's default), by name ({@link dialsWritten}); and each of the kept
 * story's list dials, a count's the records it holds ({@link listsWritten}).
 */
export const STAGE_DIALS_WRITTEN = "cawco:stage-dials-written";
export interface StageDialsWritten {
  values: DialSets;
}

/**
 * Where a clip ends in its move, ms: its start, its delay and each of its
 * runs, `iterations` of them (a play's two runs there and back end at
 * twice its duration); one that runs on (`iterations` 0) counts its first,
 * the move's other clips ending it.
 */
export const clipEnd = (
  clip: Pick<ClipRead, "delay" | "duration" | "iterations" | "start">
): number =>
  clip.start +
  clip.delay +
  clip.duration *
    (clip.iterations > 0 && Number.isFinite(clip.iterations)
      ? clip.iterations
      : 1);

/** Which way a clip's runs go: the Web Animations API's `PlaybackDirection`. */
type ClipDirection = "normal" | "reverse" | "alternate" | "alternate-reverse";

/** How a clip runs after its first time through: once, round again, or back and forth. */
export type ClipRepeat = "once" | "repeat" | "mirror";

/**
 * One clip's timing as the person tuned it, by its id in the move the page
 * last read: the page plays and holds its own replay of that clip on it.
 * `shaped`: a curve was chosen for a clip whose curve lived in its frames,
 * so it runs from its first frame to its last on `easing`. `values`: a
 * property's first or last frame he typed anew, by property; `legs`: where
 * its legs meet, dragged; `repeat`: how it runs on past its first time.
 */
export interface Tuning {
  delay: number;
  duration: number;
  easing: string;
  id: string;
  /** Its legs' boundaries, as offsets between its first frame and its last, where he dragged them; null as read. */
  legs: number[] | null;
  repeat: ClipRepeat;
  shaped: boolean;
  values: ClipValue[];
}

/**
 * Pane → page: the move the page last read played from `from` ms on its
 * own replays, timed as `tuning` says (the clips it names; the rest as
 * read). `repeat`:
 * round again from `loopFrom` ms each time it ends. `still`: stood at its
 * end at once, the drawing fading in. The page is the clock, and says the
 * time as it starts, at each wrap and at its end ({@link STAGE_TIME}).
 */
export const STAGE_PLAY = "cawco:stage-play";
export interface StagePlay {
  ask: number;
  from: number;
  loopFrom: number;
  repeat: boolean;
  still: boolean;
  tuning: Tuning[];
}

/** Pane → page: every replay paused where it stands; answered with the time. */
export const STAGE_PAUSE = "cawco:stage-pause";
export interface StagePause {
  ask: number;
}

/** Pane → page: every clip stood at `t` ms into the move and held there, as `tuning` times it (a scrub's frame). */
export const STAGE_SEEK = "cawco:stage-seek";
export interface StageSeek {
  ask: number;
  t: number;
  tuning: Tuning[];
}

/** Pane → page: a scrub let go at `t`: on the move's end the replays let the drawing go, the kept state as it stands; elsewhere the hold stays. */
export const STAGE_LET_GO = "cawco:stage-let-go";
export interface StageLetGo {
  ask: number;
  t: number;
}

/**
 * Pane → page: the move's timing changed. A replay held is drawn again on
 * the new timing where it stands; `replayFrom` not null plays the move
 * from there once, as he let go of the edit.
 */
export const STAGE_RETIME = "cawco:stage-retime";
export interface StageRetime {
  ask: number;
  replayFrom: number | null;
  tuning: Tuning[];
}

/** Pane → page: the ring on the thing a row names (`thing`, the clips' own id), its box as it stands at `at` ms into the move; null clears it. */
export const STAGE_RING = "cawco:stage-ring";
export interface StageRing {
  at: number;
  thing: string | null;
}

/**
 * Page → pane: the move's clock. `t` ms into the move held at the page's
 * `performance.now()` `at`, `length` the move's length as played; said as
 * a play starts, at each wrap of a repeat, at its end and at a pause. The
 * panel runs its own readout from `t` between two words and snaps to each.
 */
export const STAGE_TIME = "cawco:stage-time";
export interface StageTime {
  at: number;
  length: number;
  playing: boolean;
  t: number;
}

/**
 * Pane → page: a region of the drawing brought into the page's view with
 * room for a ring round it: what the last reach changed (`move`; while
 * comparing, the first difference's ring stands for it), one thing the
 * last reach moved by its clips' id for it (`thing`, a row of the move
 * focused), or the n-th difference the page last told (`difference`), the
 * compared drawing shown
 * in the kept one's place for one that went where the two don't stand side
 * by side.
 */
export const STAGE_REVEAL = "cawco:stage-reveal";
export interface StageReveal {
  what: { move: true } | { difference: number } | { thing: string };
}

/**
 * One part of a drawing a person reads (agent canvas diff.ts `partsRead`):
 * a form control, an element with words of its own, an image or a glyph
 * with a name, or a house part (`data-slot`), as Compare matches it.
 * `box` in the drawing's own px at 1:1; `holders`: the places in its list
 * of the parts that hold it.
 */
export interface PartRead {
  box: DrawingBox;
  disabled: boolean;
  holders: number[];
  /** What a person calls it and its element (diff.ts): what it is matched by first. */
  ident: string;
  /** Its part's name and its place in the drawing. */
  key: string;
  /** What a person calls it (names.ts `nameOf`). */
  name: string;
  /** What a person calls the house part it stands in (its nearest `data-slot`), else it. */
  partName: string;
  /** Its corner radius as drawn. */
  radius: string;
  text: string;
  value: string;
}

/**
 * The state compared with, as the hub drew it (artifacts `comparedStill`,
 * the stage's own render): its picture at the kept drawing's width and
 * scheme, base64 PNG, its size in CSS px, and its parts as that drawing
 * read them. The person's browser draws it from this alone: no second
 * instance of the component mounts there.
 */
export interface ComparedStill {
  h: number;
  parts: PartRead[];
  png: string;
  /** Where the drawing's own corner stands in the picture, px; unsaid: at the picture's. */
  start?: { x: number; y: number };
  w: number;
}

/**
 * Pane → page: Compare. `against` set, with `still` (the hub's picture of
 * that state and its parts, {@link ComparedStill}), the page reads what
 * differs between it and the kept drawing as the kept one lays out, rings
 * each difference, and stands the picture beside the drawing where its
 * room holds both; `show: "compared"` shows the picture in the kept one's
 * place (the flip). `still` null while the hub draws it or when it can't.
 * `against` null ends it.
 */
export const STAGE_COMPARE = "cawco:stage-compare";
export interface StageCompare {
  against: StateRef | null;
  ask: number;
  show: "kept" | "compared";
  still: ComparedStill | null;
}

/**
 * Pane → page: the alignment guides (core layout-guides.ts) laid over the
 * drawing, or taken off. The page measures the drawing as it stands and
 * again as it lays out anew, at whatever width and scheme it is drawn. On,
 * they draw what the read finds wrong, numbered as its words number it
 * (core `findingsOf`); `all`, every edge, baseline and spacing besides.
 */
export const STAGE_GUIDES = "cawco:stage-guides";
export interface StageGuides {
  all: boolean;
  on: boolean;
}

/** A {@link StageGuides} as it crossed the frame; null when it is none. */
export function stageGuidesOf(value: unknown): StageGuides | null {
  return isRecord(value) &&
    typeof value.on === "boolean" &&
    typeof value.all === "boolean"
    ? { on: value.on, all: value.all }
    : null;
}

/**
 * What a design graph drawn from its build draws from, from here on: its
 * live stage (Tune, or an edit made while its panel is open), or the newest
 * build the hub holds. The page opens the drawing's document from there
 * behind the one that stands, brings the state on show up in it and puts it
 * in its place, then says {@link STAGE_SOURCED}: nothing leaves the screen
 * for it, and a stage asleep starts meanwhile. A page its live stage draws
 * already answers once it is level with that stage's files.
 */
export const STAGE_SOURCE = "cawco:stage-source";
export interface StageSource {
  /** How the design's files stand, as the panel knows it (core doc-meta.ts `graph.files`): said back with the answer, so it knows which of its asks that is. */
  files?: string;
  from: "build" | "live";
}

/** A {@link StageSource} as it crossed the frame; null when it is none. */
export const stageSourceOf = (value: unknown): StageSource | null =>
  isRecord(value) && (value.from === "build" || value.from === "live")
    ? {
        from: value.from,
        ...(typeof value.files === "string" ? { files: value.files } : {}),
      }
    : null;

/** The drawing stands from what {@link STAGE_SOURCE} asked; `failed`: it doesn't, and what stood stands on. */
export const STAGE_SOURCED = "cawco:stage-sourced";
export interface StageSourced extends StageSource {
  /** Not there yet: the page knows that what it draws is behind its files, and is on its way to them. Said before the answer, once; never while its stage is only away. */
  behind?: true;
  failed?: true;
}

/** A {@link StageSourced} as it crossed the frame; null when it is none. */
export const stageSourcedOf = (value: unknown): StageSourced | null => {
  const source = stageSourceOf(value);
  return (
    source && {
      ...source,
      ...(isRecord(value) && value.behind === true ? { behind: true } : {}),
      ...(isRecord(value) && value.failed === true ? { failed: true } : {}),
    }
  );
};

/** A box of a drawing, in its own px: unscaled, from its top-left corner. */
export interface DrawingBox {
  h: number;
  w: number;
  x: number;
  y: number;
}

/**
 * One difference, as the page read it: what came in or changed stands on
 * the kept drawing, what went on the compared one, each box in its own
 * drawing's px.
 */
export interface DifferenceRead {
  box: DrawingBox;
  kind: "came" | "changed" | "went";
  /** One line of words (core words/graph.ts, read on the page where the parts stand). */
  line: string;
  /** Its corner radius as drawn, so its ring stands on its own shape. */
  radius: string;
}

/**
 * Page → pane: what differs, on each read (both drawings laid out, and
 * again as either lays out anew), for the Compare ask it answers.
 * `beside`: the two stand side by side, each named; `same`: both drew and
 * nothing differs.
 */
export const STAGE_DIFFERENCES = "cawco:stage-differences";
export interface StageDifferences {
  ask: number;
  beside: boolean;
  found: DifferenceRead[];
  same: boolean;
}

/** Page → pane: a reach landed, was passed over by a later one, or its play threw. */
export const STAGE_REACHED = "cawco:stage-reached";
export interface StageReached {
  ask: number;
  failed?: { message: string; stack: string };
  /** What the reach did; null for a mount, which moves nothing. */
  move: MoveRead | null;
  on: StateRef;
  superseded?: true;
}

/**
 * Page → pane: how the drawing is laid out, after it mounts and whenever
 * it changes: `tall`, the drawing's height, and `scale`, how much it is
 * scaled down (both as they stand), and `whole`, how much it would be
 * scaled to stand whole in the stage's room. The panel's split
 * never waits on it: the stage takes the width the split gives it, and the
 * drawing follows that width in the same layout.
 */
export const STAGE_LAID = "cawco:stage-laid";
/** A pane narrower than this is a phone's, px: DESIGN.md's phone breakpoint. */
export const PHONE_PANE = 640;
export interface StageLaid {
  /** The width the drawing keeps in a phone's pane, CSS px, where it is laid out wider than a phone whatever its window; null where it follows the pane. */
  keeps: number | null;
  /** How much the drawing stands scaled down: `whole` while the view's `fit` is on, else 1 (drawn 1:1, the page scrolling across it). */
  scale: number;
  tall: number;
  /** How much Fit scales the drawing down: to stand whole in the stage's room (a width picked wider than it), or in a phone's pane to stand on its subject; 1 where it fits at 1:1. */
  whole: number;
  /** The width the drawing is laid out at, CSS px at 1:1: what the state compared with is drawn at. */
  width: number;
}

/**
 * Page → pane: the drawing's page scrolled, and which way it went last (a
 * scroll past the dead zone, not every pixel): the tools over the drawing's
 * foot get out of the way on the way down and come back on the way up, as an
 * iOS bottom toolbar does.
 */
export const STAGE_SCROLLED = "cawco:stage-scrolled";
export interface StageScrolled {
  down: boolean;
}

/** A {@link StageScrolled} as it crossed the frame; null when it is none. */
export function stageScrolledOf(value: unknown): StageScrolled | null {
  const said = isRecord(value) ? value : null;
  return said && typeof said.down === "boolean" ? { down: said.down } : null;
}

/** Page → pane: the component threw as it mounted; the page draws the error formula in the drawing's place, with its own Try again. */
export const STAGE_FAULT = "cawco:stage-fault";
export interface StageFault {
  message: string;
  on: StateRef;
}

/*
 * Reading back what crossed the frame, without a schema library: the
 * overlay, the stage page and the panel all load this module, and a page
 * carries no validator of its own. Each keeps what is that shape.
 */
const finite = (value: unknown): number | null =>
  typeof value === "number" && Number.isFinite(value) ? value : null;
/** The longest name a state is read with: a path, an export. Ours. */
const NAME_MAX = answerShare(1000);
const nameOf = (value: unknown): string | null =>
  typeof value === "string" && value.length > 0 && value.length <= NAME_MAX
    ? value
    : null;

/** A {@link StateRef} as it crossed the frame; null when it is none. */
function stateRefOf(value: unknown): StateRef | null {
  if (!isRecord(value)) {
    return null;
  }
  const file = nameOf(value.file);
  const story = nameOf(value.story);
  if (!(file && story)) {
    return null;
  }
  const variant = isRecord(value.variant) ? value.variant : null;
  const variantStory = nameOf(variant?.story);
  const args = isRecord(value.args) ? { args: value.args } : {};
  if (variantStory) {
    return { file, story, variant: { story: variantStory }, ...args };
  }
  return { file, story, ...args };
}

/** A {@link StageReach} as it crossed the frame; null when it is none. */
export function stageReachOf(value: unknown): StageReach | null {
  const said = isRecord(value) ? value : null;
  const ask = finite(said?.ask);
  const to = stateRefOf(said?.to);
  if (!(said && ask !== null && to)) {
    return null;
  }
  return {
    ask,
    to,
    from: stateRefOf(said.from),
    alone: said.alone === true,
    play: said.play === true,
    still: said.still === true,
  };
}

/** The longest value a frame says, in CSS. Ours. */
const VALUE_MAX = answerShare(400);

const textOf = (value: unknown): string | null =>
  typeof value === "string" ? value : null;

const wordsOf = (value: unknown, most = NAME_MAX): string | null =>
  typeof value === "string" && value.length <= most ? value : null;

/** `value` as one of `set`'s members, when it is one. */
const memberOf = <T extends string>(
  set: ReadonlySet<T>,
  value: unknown
): T | undefined => [...set].find((one) => one === value);

const KINDS_SAID = new Set<ClipKind>([
  "size",
  "move",
  "fade",
  "tint",
  "effect",
  "other",
]);

/** Offsets between a clip's first frame and its last, each inside them; null when none were said. */
const offsetsOf = (value: unknown): number[] | null =>
  Array.isArray(value)
    ? value.flatMap((one) => {
        const offset = finite(one);
        return offset !== null && offset > 0 && offset < 1 ? [offset] : [];
      })
    : null;

/** A {@link ClipValue} as it crossed the frame; null when it is none. */
function clipValueOf(value: unknown): ClipValue | null {
  const said = isRecord(value) ? value : null;
  const property = nameOf(said?.property);
  const from = wordsOf(said?.from, VALUE_MAX);
  const to = wordsOf(said?.to, VALUE_MAX);
  return property && from !== null && to !== null
    ? { property, from, to }
    : null;
}

const valuesOf = (value: unknown): ClipValue[] =>
  Array.isArray(value)
    ? value.map(clipValueOf).filter((one): one is ClipValue => one !== null)
    : [];

/** A {@link ClipRead} as it crossed the frame; null when it is none. */
function clipReadOf(value: unknown): ClipRead | null {
  const said = isRecord(value) ? value : null;
  const id = nameOf(said?.id);
  const start = finite(said?.start);
  const delay = finite(said?.delay);
  const duration = finite(said?.duration);
  const easing = textOf(said?.easing);
  const element = wordsOf(said?.element);
  const property = wordsOf(said?.property);
  if (!(
    said &&
    id &&
    start !== null &&
    delay !== null &&
    duration !== null &&
    easing &&
    element !== null &&
    property !== null
  )) {
    return null;
  }
  const curve = Array.isArray(said.frameCurve)
    ? said.frameCurve.filter(
        (one): one is [number, number] =>
          Array.isArray(one) &&
          one.length === 2 &&
          finite(one[0]) !== null &&
          finite(one[1]) !== null
      )
    : [];
  const iterations = finite(said.iterations);
  return {
    id,
    start,
    delay,
    direction: memberOf(DIRECTIONS, said.direction) ?? "normal",
    duration,
    easing,
    element,
    property,
    framed: said.framed === true,
    frameCurve: curve.length > 1 ? curve : null,
    group: wordsOf(said.group) || null,
    iterations: iterations !== null && iterations >= 0 ? iterations : 1,
    kind: memberOf(KINDS_SAID, said.kind) ?? "other",
    legs: offsetsOf(said.legs) ?? [],
    target: nameOf(said.target) ?? id,
    thing: nameOf(said.thing),
    values: valuesOf(said.values),
  };
}

/** A {@link MoveRead} as it crossed the frame; null when it is none. */
function moveReadOf(value: unknown): MoveRead | null {
  const said = isRecord(value) ? value : null;
  const length = finite(said?.length);
  if (!(
    said &&
    length !== null &&
    typeof said.from === "string" &&
    typeof said.to === "string" &&
    Array.isArray(said.clips)
  )) {
    return null;
  }
  return {
    from: said.from,
    to: said.to,
    length: Math.max(0, length),
    clips: said.clips
      .map(clipReadOf)
      .filter((one): one is ClipRead => one !== null),
  };
}

/** A {@link StageReached} as it crossed the frame; null when it is none. */
export function stageReachedOf(value: unknown): StageReached | null {
  const said = isRecord(value) ? value : null;
  const ask = finite(said?.ask);
  const on = stateRefOf(said?.on);
  if (!(said && ask !== null && on)) {
    return null;
  }
  const failed = isRecord(said.failed) ? said.failed : null;
  return {
    ask,
    on,
    move: moveReadOf(said.move),
    ...(said.superseded === true ? { superseded: true as const } : {}),
    ...(failed && typeof failed.message === "string"
      ? {
          failed: {
            message: failed.message,
            stack: typeof failed.stack === "string" ? failed.stack : "",
          },
        }
      : {}),
  };
}

/** A {@link StageLaid} as it crossed the frame; null when it is none. */
export function stageLaidOf(value: unknown): StageLaid | null {
  const said = isRecord(value) ? value : null;
  const tall = finite(said?.tall);
  const scale = finite(said?.scale);
  const width = finite(said?.width);
  const whole = finite(said?.whole);
  const keeps = finite(said?.keeps);
  const ratio = (read: number | null) =>
    read !== null && read > 0 && read <= 1 ? read : 1;
  return said && tall !== null && width !== null && width > 0
    ? {
        keeps: keeps !== null && keeps > 0 ? keeps : null,
        tall,
        width,
        scale: ratio(scale),
        whole: ratio(whole),
      }
    : null;
}

/** A {@link StageCompare} as it crossed the frame; null when it is none. */
export function stageCompareOf(value: unknown): StageCompare | null {
  const said = isRecord(value) ? value : null;
  const ask = finite(said?.ask);
  if (!(said && ask !== null)) {
    return null;
  }
  return {
    ask,
    against: stateRefOf(said.against),
    show: said.show === "compared" ? "compared" : "kept",
    still: comparedStillOf(said.still),
  };
}

/** A {@link DrawingBox} as it crossed the frame; null when it is none. */
const drawingBoxOf = (value: unknown): DrawingBox | null => {
  const box = isRecord(value) ? value : null;
  const x = finite(box?.x);
  const y = finite(box?.y);
  const w = finite(box?.w);
  const h = finite(box?.h);
  return x !== null && y !== null && w !== null && h !== null
    ? { x, y, w, h }
    : null;
};

/** A {@link PartRead} as it crossed the frame or came from the hub; null when it is none. */
function partReadOf(value: unknown): PartRead | null {
  const part = isRecord(value) ? value : null;
  const box = drawingBoxOf(part?.box);
  const texts = [
    "ident",
    "key",
    "name",
    "partName",
    "radius",
    "text",
    "value",
  ] as const;
  if (
    !(part && box && texts.every((key) => typeof part[key] === "string")) ||
    typeof part.disabled !== "boolean" ||
    !(
      Array.isArray(part.holders) &&
      part.holders.every((one) => Number.isInteger(one) && one >= 0)
    )
  ) {
    return null;
  }
  return {
    box,
    disabled: part.disabled,
    holders: part.holders as number[],
    ident: part.ident as string,
    key: part.key as string,
    name: part.name as string,
    partName: part.partName as string,
    radius: part.radius as string,
    text: part.text as string,
    value: part.value as string,
  };
}

/** A {@link ComparedStill} as it crossed the frame; null when it is none or any part of it isn't one. */
export function comparedStillOf(value: unknown): ComparedStill | null {
  const still = isRecord(value) ? value : null;
  const w = finite(still?.w);
  const h = finite(still?.h);
  if (!(
    still &&
    typeof still.png === "string" &&
    w &&
    h &&
    Array.isArray(still.parts)
  )) {
    return null;
  }
  const parts = still.parts.map(partReadOf);
  const at = isRecord(still.start) ? still.start : null;
  const start = { x: finite(at?.x) ?? 0, y: finite(at?.y) ?? 0 };
  return parts.every((one) => one !== null)
    ? { png: still.png, w, h, start, parts: parts as PartRead[] }
    : null;
}

/** A {@link StageReveal} as it crossed the frame; null when it is none. */
export function stageRevealOf(value: unknown): StageReveal | null {
  const what = isRecord(value) && isRecord(value.what) ? value.what : null;
  const difference = finite(what?.difference);
  if (difference !== null && difference >= 0) {
    return { what: { difference: Math.floor(difference) } };
  }
  const thing = nameOf(what?.thing);
  if (thing) {
    return { what: { thing } };
  }
  return what?.move === true ? { what: { move: true } } : null;
}

/** One thing a reader leaves out of what crossed the frame for being past its bound. */
export interface LeftOutOne {
  /** Its start, cut short: enough to know which one. */
  head: string;
  /** A name or id past {@link NAME_MAX}; a CSS value or a dial's string past {@link VALUE_MAX}; a difference's line past {@link LINE_MAX}. */
  kind: "line" | "name" | "value";
}

const recordsOf = (of: unknown): Record<string, unknown>[] =>
  Array.isArray(of) ? of.filter(isRecord) : [];

/** Collects what is past `most` as `kind`. */
const collect = (
  left: LeftOutOne[],
  kind: LeftOutOne["kind"],
  most: number,
  ...values: unknown[]
): void => {
  for (const one of values) {
    if (typeof one === "string" && one.length > most) {
      left.push({ kind, head: derivedName(one) });
    }
  }
};

/** A state's file, story and variant story: names ({@link stateRefOf}). */
const refLeftOut = (left: LeftOutOne[], ref: unknown): void => {
  const one = isRecord(ref) ? ref : null;
  const variant = isRecord(one?.variant) ? one.variant : null;
  collect(left, "name", NAME_MAX, one?.file, one?.story, variant?.story);
};

/** A clip's or a tuning's CSS values: each property a name, each end a value ({@link clipValueOf}). */
const valuesLeftOut = (left: LeftOutOne[], values: unknown): void => {
  for (const one of recordsOf(values)) {
    collect(left, "name", NAME_MAX, one.property);
    collect(left, "value", VALUE_MAX, one.from, one.to);
  }
};

/** A tuning's id and values ({@link tuningOneOf}). */
const tuningLeftOut = (left: LeftOutOne[], tuning: unknown): void => {
  for (const one of recordsOf(tuning)) {
    collect(left, "name", NAME_MAX, one.id);
    valuesLeftOut(left, one.values);
  }
};

/** A reach's answer: its state, and its move's clips ({@link clipReadOf}). */
const reachedLeftOut = (left: LeftOutOne[], said: Record<string, unknown>) => {
  refLeftOut(left, said.on);
  const move = isRecord(said.move) ? said.move : null;
  for (const clip of recordsOf(move?.clips)) {
    collect(
      left,
      "name",
      NAME_MAX,
      clip.id,
      clip.element,
      clip.property,
      clip.group,
      clip.target,
      clip.thing
    );
    valuesLeftOut(left, clip.values);
  }
};

/** Dial values: each name, and each string value ({@link dialValuesOf}). */
const dialsLeftOut = (left: LeftOutOne[], values: unknown) => {
  for (const [name, one] of Object.entries(isRecord(values) ? values : {})) {
    collect(left, "name", NAME_MAX, name);
    collect(left, "value", VALUE_MAX, one);
  }
};

/**
 * What the readers above drop from `value`, a message of `type`, for being
 * past {@link NAME_MAX}, {@link VALUE_MAX} or {@link LINE_MAX}: each one, with
 * its head, so the pane can say which (a long gradient or a data URL would
 * else lose its frame, and a long state name its state, without a word).
 * Null when none is dropped.
 */
export function stageLeftOut(
  type: string,
  value: unknown
): LeftOutOne[] | null {
  const said = isRecord(value) ? value : null;
  const left: LeftOutOne[] = [];
  if (!said) {
    return null;
  }
  switch (type) {
    case STAGE_REACH:
      refLeftOut(left, said.to);
      refLeftOut(left, said.from);
      break;
    case STAGE_COMPARE:
      refLeftOut(left, said.against);
      break;
    case STAGE_FAULT:
      refLeftOut(left, said.on);
      break;
    case STAGE_REACHED:
      reachedLeftOut(left, said);
      break;
    case STAGE_REVEAL: {
      const what = isRecord(said.what) ? said.what : null;
      collect(left, "name", NAME_MAX, what?.thing);
      break;
    }
    case STAGE_RING:
      collect(left, "name", NAME_MAX, said.thing);
      break;
    case STAGE_PLAY:
    case STAGE_SEEK:
    case STAGE_RETIME:
      tuningLeftOut(left, said.tuning);
      break;
    case STAGE_DIALS:
      for (const values of Object.values(
        isRecord(said.stories) ? said.stories : {}
      )) {
        dialsLeftOut(left, values);
      }
      break;
    case STAGE_DIALS_WRITTEN:
      dialsLeftOut(left, said.values);
      break;
    case STAGE_DIFFERENCES:
      for (const one of recordsOf(said.found)) {
        collect(left, "line", LINE_MAX, one.line);
        collect(left, "name", NAME_MAX, one.radius);
      }
      break;
    default:
      break;
  }
  return left.length > 0 ? left : null;
}

/** The longest line a difference is said in. Ours: core words/graph.ts quotes 40 characters of each value. */
const LINE_MAX = answerShare(400);

/** A {@link DifferenceRead} as it crossed the frame; null when it is none. */
function differenceOf(value: unknown): DifferenceRead | null {
  const said = isRecord(value) ? value : null;
  const box = isRecord(said?.box) ? said.box : null;
  const x = finite(box?.x);
  const y = finite(box?.y);
  const w = finite(box?.w);
  const h = finite(box?.h);
  const kind = said?.kind;
  if (
    !(
      said &&
      x !== null &&
      y !== null &&
      w !== null &&
      h !== null &&
      (kind === "came" || kind === "changed" || kind === "went")
    ) ||
    typeof said.line !== "string" ||
    said.line.length > LINE_MAX
  ) {
    return null;
  }
  return {
    kind,
    line: said.line,
    box: { x, y, w: Math.max(0, w), h: Math.max(0, h) },
    radius:
      typeof said.radius === "string" && said.radius.length <= NAME_MAX
        ? said.radius
        : "0px",
  };
}

/** A {@link StageDifferences} as it crossed the frame; null when it is none. */
export function stageDifferencesOf(value: unknown): StageDifferences | null {
  const said = isRecord(value) ? value : null;
  const ask = finite(said?.ask);
  if (!(said && ask !== null && Array.isArray(said.found))) {
    return null;
  }
  const found = said.found
    .map(differenceOf)
    .filter((one): one is DifferenceRead => one !== null);
  return {
    ask,
    found,
    beside: said.beside === true,
    same: said.same === true && found.length === 0,
  };
}

/** The longest move a person plays, ms: a day. Ours: past the 30-minute move the face is drawn for. */
const MOVE_MS_MAX = DAY_MS;
const msOf = (value: unknown): number | null => {
  const ms = finite(value);
  return ms === null ? null : Math.min(MOVE_MS_MAX, Math.max(0, ms));
};
const REPEATS = new Set<ClipRepeat>(["once", "repeat", "mirror"]);
const DIRECTIONS = new Set<ClipDirection>([
  "normal",
  "reverse",
  "alternate",
  "alternate-reverse",
]);

/** A {@link Tuning} as it crossed the frame; null when it is none. */
function tuningOneOf(value: unknown): Tuning | null {
  const said = isRecord(value) ? value : null;
  const id = nameOf(said?.id);
  const delay = msOf(said?.delay);
  const duration = msOf(said?.duration);
  const easing = textOf(said?.easing);
  if (!(said && id && delay !== null && duration !== null && easing)) {
    return null;
  }
  return {
    id,
    delay,
    duration: Math.max(1, duration),
    easing,
    shaped: said.shaped === true,
    legs: offsetsOf(said.legs),
    repeat: memberOf(REPEATS, said.repeat) ?? "once",
    values: valuesOf(said.values),
  };
}

const tuningOf = (value: unknown): Tuning[] =>
  Array.isArray(value)
    ? value.map(tuningOneOf).filter((one): one is Tuning => one !== null)
    : [];

/** A {@link StagePlay} as it crossed the frame; null when it is none. */
export function stagePlayOf(value: unknown): StagePlay | null {
  const said = isRecord(value) ? value : null;
  const ask = finite(said?.ask);
  const from = msOf(said?.from);
  if (!(said && ask !== null && from !== null)) {
    return null;
  }
  return {
    ask,
    from,
    loopFrom: msOf(said.loopFrom) ?? 0,
    repeat: said.repeat === true,
    still: said.still === true,
    tuning: tuningOf(said.tuning),
  };
}

/** A {@link StagePause} as it crossed the frame; null when it is none. */
export function stagePauseOf(value: unknown): StagePause | null {
  const ask = isRecord(value) ? finite(value.ask) : null;
  return ask === null ? null : { ask };
}

/** A {@link StageLetGo} as it crossed the frame; null when it is none. */
export function stageLetGoOf(value: unknown): StageLetGo | null {
  const said = isRecord(value) ? value : null;
  const ask = finite(said?.ask);
  const t = msOf(said?.t);
  return said && ask !== null && t !== null ? { ask, t } : null;
}

/** A {@link StageSeek} as it crossed the frame; null when it is none. */
export function stageSeekOf(value: unknown): StageSeek | null {
  const at = stageLetGoOf(value);
  return at && isRecord(value)
    ? { ...at, tuning: tuningOf(value.tuning) }
    : null;
}

/** A {@link StageRetime} as it crossed the frame; null when it is none. */
export function stageRetimeOf(value: unknown): StageRetime | null {
  const said = isRecord(value) ? value : null;
  const ask = finite(said?.ask);
  return said && ask !== null
    ? {
        ask,
        tuning: tuningOf(said.tuning),
        replayFrom: msOf(said.replayFrom),
      }
    : null;
}

/** A {@link StageRing} as it crossed the frame; null when it is none. */
export function stageRingOf(value: unknown): StageRing | null {
  const said = isRecord(value) ? value : null;
  if (!said) {
    return null;
  }
  return { thing: nameOf(said.thing), at: msOf(said.at) ?? 0 };
}

/** A {@link StageTime} as it crossed the frame; null when it is none. */
export function stageTimeOf(value: unknown): StageTime | null {
  const said = isRecord(value) ? value : null;
  const t = msOf(said?.t);
  const length = msOf(said?.length);
  const at = finite(said?.at);
  return said && t !== null && length !== null && at !== null
    ? { t, length, at, playing: said.playing === true }
    : null;
}

/** Dial values by name as they crossed the frame: each a number, a string or a boolean. */
function dialValuesOf(value: unknown): DialSets | null {
  if (!isRecord(value)) {
    return null;
  }
  const kept: DialSets = {};
  for (const [name, one] of Object.entries(value)) {
    const set =
      finite(one) ?? (typeof one === "boolean" ? one : wordsOf(one, VALUE_MAX));
    if (nameOf(name) && set !== null) {
      kept[name] = set;
    }
  }
  return kept;
}

/** Each story's dial values in `value`; one with none left out. */
const storiesOf = (value: Record<string, unknown>): StoryDials =>
  Object.fromEntries(
    Object.entries(value).flatMap(([story, one]) => {
      const values = dialValuesOf(one);
      return values && Object.keys(values).length > 0 ? [[story, values]] : [];
    })
  );

/**
 * The person's dial values as an artifact keeps them (its doc's `dials`),
 * read, saved and answered alike: those of `dials`, the artifact's own, and
 * of its stories' lists ({@link listDialOf}), and no other. A record from before values were kept by story names a value
 * and no story, so it says nothing of any and is let go.
 */
export const keptDialsOf = (
  value: unknown,
  dials: readonly { name: string }[]
): StoryDials => {
  const names = new Set(dials.map((dial) => dial.name));
  return storiesOf(
    Object.fromEntries(
      Object.entries(isRecord(value) ? value : {}).map(([story, values]) => [
        story,
        isRecord(values)
          ? Object.fromEntries(
              Object.entries(values).filter(
                ([name]) => names.has(name) || listDialOf(name) !== null
              )
            )
          : null,
      ])
    )
  );
};

/** A {@link StageDials} as it crossed the frame; null when it is none. */
export function stageDialsOf(value: unknown): StageDials | null {
  const said = isRecord(value) ? value : null;
  const dials = canvasDialsOf(said?.dials);
  return isRecord(said?.stories)
    ? { stories: storiesOf(said.stories), ...(dials ? { dials } : {}) }
    : null;
}

/** A {@link StageRoom} as it crossed the frame; null when it is none. */
export function stageRoomOf(value: unknown): StageRoom | null {
  const px = isRecord(value) ? value.px : null;
  return typeof px === "number" && Number.isFinite(px) && px >= 0
    ? { px }
    : null;
}

/** A {@link StageLoad} as it crossed the frame; null when it is none. */
export function stageLoadOf(value: unknown): StageLoad | null {
  const file = isRecord(value) ? value.file : null;
  return typeof file === "string" && file.length > 0 ? { file } : null;
}

/** A {@link StageDialsWritten} as it crossed the frame; null when it is none. */
export function stageDialsWrittenOf(value: unknown): StageDialsWritten | null {
  const values = isRecord(value) ? dialValuesOf(value.values) : null;
  return values ? { values } : null;
}

/** A {@link StageFault} as it crossed the frame; null when it is none. */
export function stageFaultOf(value: unknown): StageFault | null {
  const said = isRecord(value) ? value : null;
  const on = stateRefOf(said?.on);
  return said && on && typeof said.message === "string"
    ? { on, message: said.message }
    : null;
}

/** A phone twin's export: its state's export and `Phone` (`FailedSavePhone`). */
const PHONE_TWIN = /^(.+)Phone$/u;

/** A story by what names it: its export, and its CSF `name` where it writes one. */
export interface NamedStory {
  display: string | null;
  name: string;
}

/**
 * The story `story` is the phone twin of: an export ending in `Phone`
 * beside an export of its stem in `stories` (`FailedSavePhone` beside
 * `FailedSave`), the same state drawn at a phone's width; null for any
 * other. The one rule a twin is told by: its name (`shownName`) and the
 * design graph's model (a twin is its state at another width, never a
 * state before or after it) both read it.
 */
export const twinOf = <Named extends NamedStory>(
  story: NamedStory,
  stories: readonly Named[]
): Named | null => {
  const stem = PHONE_TWIN.exec(story.name)?.[1];
  return (stem && stories.find((one) => one.name === stem)) || null;
};

/**
 * The name a story is shown by, the one the states list, the inspector and
 * the stage page all say: its CSF `name`; else, for a phone twin
 * (`twinOf`), its state's name ", on a phone" ("Hub didn't answer, on a
 * phone"), so no states file names its twins by hand; else its export in
 * plain words.
 */
export const shownName = (
  story: NamedStory,
  stories: readonly NamedStory[]
): string => {
  if (story.display) {
    return story.display;
  }
  const sibling = twinOf(story, stories);
  return sibling
    ? words.onAPhone(shownName(sibling, stories))
    : nameWords(story.name);
};

/* --- Dials and scroll, as every stage's page reads them ------------------- */

/** A dial as these read it (core canvas-dial.ts `CanvasDial`): its name, kind, unit and what it sets. */
interface DialTarget {
  kind: string;
  name: string;
  target: { arg: string };
  unit?: string | undefined;
}

/**
 * A dial's value as written, from what the drawing holds for it: a
 * number's figure (a plain number, or one in the dial's own unit), a
 * toggle's state, a colour's or an option's words; null where it holds
 * none the dial can show.
 */
function dialValueOf(
  kind: string,
  raw: unknown,
  unit: string | undefined
): DialSet | null {
  if (typeof raw === "boolean") {
    return kind === "toggle" || kind === "action" ? raw : String(raw);
  }
  if (typeof raw === "number") {
    return Number.isFinite(raw) ? raw : null;
  }
  if (typeof raw !== "string" || raw === "") {
    return kind === "action" ? 0 : null;
  }
  if (kind === "number" || kind === "action") {
    return figureOf(raw, unit);
  }
  return kind === "toggle" ? raw === "true" || raw === "1" : raw;
}

/** A plain number, or one in `unit`, read from its words; null for any other. */
function figureOf(raw: string, unit: string | undefined): number | null {
  const said = (
    unit && raw.endsWith(unit) ? raw.slice(0, -unit.length) : raw
  ).trim();
  const figure = Number(said);
  return said !== "" && Number.isFinite(figure) ? figure : null;
}

/** A prop as its default is read off it (core stage.ts `PropMeta`): its name and its default as written. */
interface PropDefault {
  defaultValue: string | null;
  name: string;
}

/** A JS literal a prop's default is written as (`"neutral"`, `'md'`, `4`, `true`). */
const QUOTED = /^(["'`])(.*)\1$/su;

/**
 * Prop `name`'s default as its source writes it (core stage.ts
 * `PropMeta.defaultValue`), read as the value it is: a quoted string's
 * words, a boolean, a number; undefined where it has none or it is code
 * (an expression, a call), which no dial can show.
 */
function propDefault(props: readonly PropDefault[], name: string): unknown {
  const written = props.find((one) => one.name === name)?.defaultValue?.trim();
  if (!written) {
    return;
  }
  const quoted = QUOTED.exec(written);
  if (quoted) {
    return quoted[2];
  }
  if (written === "true" || written === "false") {
    return written === "true";
  }
  const figure = Number(written);
  return Number.isFinite(figure) ? figure : undefined;
}

/**
 * Where an `arg` dial starts when neither the story's args nor its prop's
 * default give a value it can show: a number at its `min` (else 0), a
 * toggle off, a select at its first option, empty words, black.
 */
function dialStart(dial: DialTarget & StartBounds): DialSet {
  switch (dial.kind) {
    case "toggle":
      return false;
    case "select":
      return dial.options?.[0] ?? "";
    case "text":
      return "";
    case "color":
      return "#000000";
    default:
      return dial.min ?? 0;
  }
}

/** What a dial's start is read from ({@link dialStart}): its least figure and its options. */
interface StartBounds {
  min?: number | undefined;
  options?: string[] | undefined;
}

/**
 * Each dial's value as written: its arg's as `own`, the story's args,
 * hold it; where they leave it unset, its prop's default in `props` (the
 * story's component's, as docgen reads them); else where it starts
 * ({@link dialStart}). The hub took the dial only once the component takes
 * its arg (hub artifacts/component.ts `argDialsProblem`), so every dial
 * has a value and draws.
 */
export function dialsWritten(
  dials: readonly (DialTarget & StartBounds)[],
  own: Record<string, unknown>,
  props: readonly PropDefault[] = []
): Record<string, DialSet> {
  const values: Record<string, DialSet> = {};
  for (const dial of dials) {
    const { arg } = dial.target;
    const raw = arg in own ? own[arg] : propDefault(props, arg);
    values[dial.name] =
      dialValueOf(dial.kind, raw, dial.unit) ?? dialStart(dial);
  }
  return values;
}

/** Whether `value` is a list of records a count can cut: two or more, each a record, or each a word. */
const isRecords = (value: unknown): value is unknown[] =>
  Array.isArray(value) &&
  value.length > 1 &&
  (value.every(isRecord) || value.every((one) => typeof one === "string"));

/**
 * The list dials of a story, as written: for each of `own`, the args it is
 * mounted with, that holds records and is one of the component's `props`,
 * how many it holds, and that they stand in the story's order, where some
 * name is longer than another. None for an arg in `taken`, which an agent's
 * dial or the direction sets.
 */
export function listsWritten(
  own: Record<string, unknown>,
  props: readonly { name: string }[],
  taken: readonly string[]
): DialSets {
  const values: DialSets = {};
  for (const { name: arg } of props) {
    const list = own[arg];
    if (taken.includes(arg) || !isRecords(list)) {
      continue;
    }
    values[listDialName({ arg, sets: "count" })] = list.length;
    if (new Set(list.map((one) => recordName(one).length)).size > 1) {
      values[listDialName({ arg, sets: "longNames" })] = false;
    }
  }
  return values;
}

/** The lists of `own` cut as `values`' list dials say, by arg: records the story holds, each once. */
export function listsCut(
  own: Record<string, unknown>,
  values: Record<string, unknown>
): Record<string, unknown[]> {
  const cut: Record<string, unknown[]> = {};
  for (const name of Object.keys(values)) {
    const arg = listDialOf(name)?.arg;
    const list = arg === undefined ? undefined : own[arg];
    if (arg !== undefined && isRecords(list)) {
      const count = values[listDialName({ arg, sets: "count" })];
      cut[arg] = cutRecords(list, {
        count: typeof count === "number" ? Math.max(1, count) : list.length,
        longest: values[listDialName({ arg, sets: "longNames" })] === true,
      });
    }
  }
  return cut;
}

/** What a dial takes beyond its kind ({@link dialTakes}): its options. */
interface DialBounds {
  options?: readonly string[] | undefined;
}

/**
 * Whether `dial`, as it stands now, takes `value`: a number any
 * finite figure (its min and max are how far a drag or a step goes, and a
 * figure typed past them is drawn as typed), an action its count or its state, a toggle a boolean, a select one
 * of its options, a colour or text words. A value kept from a dial of the
 * same name that has since changed (a px slider turned into a select of
 * tokens) is one it does not take.
 */
function dialTakes(dial: DialTarget & DialBounds, value: unknown): boolean {
  switch (dial.kind) {
    case "action":
      return typeof value === "number" || typeof value === "boolean";
    case "number":
      return typeof value === "number" && Number.isFinite(value);
    case "toggle":
      return typeof value === "boolean";
    case "select":
      return (
        typeof value === "string" &&
        (dial.options === undefined || dial.options.includes(value))
      );
    case "color":
    case "text":
      return typeof value === "string";
    default:
      return true;
  }
}

/**
 * The dials' values as they set the page: each dial's arg. A dial with no
 * value, or with one it no longer takes ({@link dialTakes}), sets nothing,
 * so its story draws its arg as written.
 */
export function dialSetOf(
  dials: readonly (DialTarget & DialBounds)[],
  values: Record<string, unknown>
): Record<string, unknown> {
  const args: Record<string, unknown> = {};
  for (const dial of dials) {
    const value = values[dial.name];
    if (value !== undefined && dialTakes(dial, value)) {
      args[dial.target.arg] = value;
    }
  }
  return args;
}

/** How far a page scrolls before the tools over the stage's foot step aside, px. */
const SCROLL_DEAD = 12;

/**
 * Which way a page scrolled, said once it turns past a dead zone
 * ({@link SCROLL_DEAD}): `scrolled` is fed each scroll's top, and whether
 * the person made it, and calls `turned` with `down` when the way changes,
 * so the panel's tools over the drawing's foot leave on the way down and
 * come back on the way up, or at a tap (`back`). A drawing that scrolls
 * itself down turns nothing: the person's next scroll is read from there.
 * Each scroller (`of`) is read from where it stood itself; one not heard
 * before, from where it is first heard.
 */
export function scrollTurns(turned: (down: boolean) => void): {
  back: () => void;
  scrolled: (top: number, person: boolean, of: object) => void;
} {
  const from = new WeakMap<object, number>();
  let down = false;
  const turn = (now: boolean) => {
    if (now !== down) {
      down = now;
      turned(now);
    }
  };
  return {
    back: () => turn(false),
    scrolled: (top, person, of) => {
      const was = from.get(of);
      if (was === undefined || (!person && top > was)) {
        from.set(of, top);
        return;
      }
      if (Math.abs(top - was) < SCROLL_DEAD) {
        return;
      }
      from.set(of, top);
      turn(top > was && top > 0);
    },
  };
}
