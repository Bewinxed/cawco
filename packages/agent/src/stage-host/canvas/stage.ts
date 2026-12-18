/**
 * The stage (the design graph's, Projects spec §5.10): what a person's
 * panel frames for a component artifact (`by=panel`) and what the stage's
 * own render draws (`by=stage`). The page holds the project's component
 * and its one live instance, standing in the state the panel keeps, at
 * 1:1: laid out at the width he picked, else its own (a story's viewport,
 * the width its frames in the report are read at), else the desk's up to
 * the page's room; never narrowed to the room: a form asked at 1440 laid
 * out at a 1412px room drew its 1440 content cut at its right edge. A
 * drawing wider than the page scrolls sideways. It stands on the page it
 * lives on, the page's gutter round it where the window has room for it,
 * and none where it hasn't: a 1440 drawing in a 1440 window stands as that
 * window, edge to edge. It shows its own width where it stands narrower
 * than the width it was laid out at, so no paper stands beside a form held
 * to its measure.
 *
 * The panel draws the design graph round the frame that holds this page
 * and says what to stand at by messages alone (core stage-graph.ts):
 * `cawco:stage-reach` brings the live instance to a state, which the page
 * answers `cawco:stage-reached` once it has settled; `cawco:stage-laid`
 * tells the panel the width the drawing needs, which its split gives the
 * stage; `cawco:stage-fault` says the component threw as it mounted, the
 * error formula drawn in the drawing's place with its own Try again.
 *
 * Compare is read here too, where both drawings stand: `cawco:stage-compare`
 * names a state to compare the kept one with, which the page draws hidden
 * under the drawing at the drawing's width, reads what differs between the
 * two (diff.ts) as either lays out, rings each difference in a layer of its
 * own and answers `cawco:stage-differences`; where its room holds both
 * side by side it stands them so, each named, and the flip (`show:
 * "compared"`) shows the compared one in the kept one's place.
 * `cawco:stage-reveal` brings a difference's ring into view.
 *
 * The instance mounts once for as long as the panel stays with it (again
 * only for another states file, a reach from nothing, Try again after a
 * fault, or an edit of its states file), and a reach sets the next state's
 * args on it in place, its own motion running and read as it runs. Once
 * the person has pressed or typed in the drawing, the next reach mounts its
 * state afresh instead: the component's own handlers may have taken it
 * where no args say (a press outside an open column closed it).
 *
 * A reach to a state its states file plays a move into (`play`, from the
 * story's `from`) plays that move on the drawing from its from state; the
 * reach answers every animation it set off as a clip, and the drawing rests
 * on the state reached. The panel's Animation face plays, scrubs and
 * tunes that move by messages (`cawco:stage-play`, `-pause`, `-seek`,
 * `-let-go`, `-retime`), each on the page's own replays (replays.ts), the
 * page its clock (`cawco:stage-time`); a row rested on rings its thing
 * (`cawco:stage-ring`). The agent's dials are the panel's too: the page
 * says each one's value as written off the drawing once it first mounts
 * (`cawco:stage-dials-written`) and sets every value the panel turns
 * (`cawco:stage-dials`) on it.
 *
 * Every story the canvas page draws, it draws here, as a drawing (a body
 * of its own in a frame its width, marked with its story): the stage's one
 * live instance, and each story a decision page's Preview (`by=embed`) or
 * a map's card (`by=map`) names, one under another in a column at its own
 * width ({@link bootColumn}). A Preview tells the page holding it its
 * column's shape (embed.ts).
 *
 * The render report is no drawing's: the stage's own page reads it in its
 * rig (rig.ts, `Page.reader`), which no page a person uses holds.
 */

import { readWithin } from "@cawco/core/bounded";
import { isRecord } from "@cawco/core/is-record";
import type { LayoutRead } from "@cawco/core/layout-guides";
import type { PageBody } from "@cawco/core/page-wire";
import { isA, SizeWatch, styleOf, viewOf } from "@cawco/core/realm";
import {
  type AnimationRead,
  argDirectionsOf,
  directionKey,
  FORMS,
  type FramePictureRead,
  holdersOf,
  type Interaction,
  interactionOf,
  type PageError,
  type PropMeta,
  type Story,
  screenHeight,
  storyRefOf,
} from "@cawco/core/stage";
import { EMBED_ARGS_PARAM } from "@cawco/core/stage-build";
import {
  type ClipRead,
  type ComparedStill,
  clipEnd,
  clipKindOf,
  cutRecords,
  type DifferenceRead,
  type DrawingBox,
  dialsWritten,
  type PartRead,
  STAGE_COMPARE,
  STAGE_DIALS,
  STAGE_DIALS_WRITTEN,
  STAGE_DIFFERENCES,
  STAGE_FAULT,
  STAGE_GUIDES,
  STAGE_LAID,
  STAGE_LOAD,
  STAGE_REACH,
  STAGE_REACHED,
  STAGE_REVEAL,
  STAGE_ROOM,
  STAGE_SCROLLED,
  STAGE_TIME,
  type StageCompare,
  type StageLaid,
  type StageReach,
  type StageReached,
  type StageReveal,
  type StateRef,
  shownName,
  stageCompareOf,
  stageDialsOf,
  stageGuidesOf,
  stageLoadOf,
  stageReachOf,
  stageRevealOf,
  stageRoomOf,
  storyOf,
} from "@cawco/core/stage-graph";
import {
  MEASURE_MARKS,
  type MeasureMove,
  type MeasureOn,
  type MeasurePress,
  type MeasureRepeatAsk,
  type MeasureRun,
} from "@cawco/core/stage-measure";
import {
  type CanvasQueries,
  elementSaid,
  queriesIn,
  userEventIn,
} from "@cawco/core/stage-play";
import { graphWords as words } from "@cawco/core/words/graph";
import { measureWords } from "@cawco/core/words/stage-measure";
import { stageRenderWords } from "@cawco/core/words/stage-render";
import { inTop, rectOf } from "@cawco/preview/overlay/frames";
import { firstNames } from "@cawco/providers/names";
import { quote } from "@cawco/providers/quote";
import { differences, partsRead } from "./diff";
import { tellHolder } from "./embed";
import { forcedPlace } from "./forced";
import { paintedBy } from "./ground";
import { type Covers, drawGuides, readLayout } from "./guides";
import { harnessMarked, harnessWork } from "./harness";
import { focusOfPage } from "./held-focus";
import { stageScroll, stillPage } from "./held-scroll";
import { cropHeld, holdCrop, drawnWidth as inkDrawnWidth } from "./ink";
import {
  floatsOf,
  grownBy,
  holdLayers,
  type LayersHeld,
  layersOf,
  layersOnPage,
  paintedBox,
  standsOver,
  windowOf,
} from "./layers";
import {
  describe,
  drew,
  keyframeEffectOf,
  pageError,
  readAnimation,
  sourceOf,
} from "./measure";
import { nameOf, thingOf } from "./names";
import {
  arriving,
  type Column,
  canvasOf,
  detailsOf,
  differInArgsAlone,
  fixingLine,
  frameTick,
  heldPaused,
  land,
  type Mounted,
  moduleOf,
  type Page,
  type PlayFn,
  type Reader,
  type Ready,
  type Section,
  type SectionFailure,
  settledIn,
  statesOwn,
  untilSettled,
  type View,
} from "./page";
import { personScroll } from "./person-scroll";
import { type RealUser, realUserEvent } from "./real-input";
import {
  answerMoves,
  frameCurveOf,
  framedOf,
  type Held,
  interpolated,
  legsOf,
  Replays,
  valuesOf,
} from "./replays";
import type { StageAnswer } from "./window-events";

/** The page's own window across inside its scroller's gutters: what the stage stands its drawing in. */
const windowRoom = (): number => document.documentElement.clientWidth;
/** The page's own window, as tall and as wide as it stands. */
const windowHeight = (): number => innerHeight;
const windowWidth = (): number => innerWidth;

/** How long a reach's play may run, then its motion (design-graph moves.md). */
const PLAY_MS = 6000;
const MOTION_MS = 3000;
/** A measured move's play that ran past {@link PLAY_MS}. */
class PlayTooLong extends Error {}
/** The quiet that ends a move: no new animation and none running for this long. */
const QUIET_MS = 250;
/** The rest a drawing comes to as it mounts: its own arrivals (a read-back the hub answered) have played. */
const REST_MS = 600;
/** The longest a sweep of the canvas's other states files waits for the page to go idle, ms: a page never idle still sweeps them. */
const IDLE_MOST_MS = 2000;
/** The page's gutter round the drawing (the panel's stage head's inset). */
const GUTTER = "--spacing-groups";
/** The gutter the page keeps beside the drawing now (page-style.ts): {@link GUTTER}'s, or less where the window lacks the room. */
const STAGE_GUTTER_VAR = "--stage-gutter";
/** The drawing's ground, which the page paints round it (page-style.ts). */
const STAGE_GROUND_VAR = "--stage-ground";
/**
 * The room the stage's floating head takes over the page's top (page-style.ts), px as the panel said it, set on the page's
 * root. A drawing reads it, inherited from its width's document's root ({@link roomInDrawing}), as its top inset, the way a
 * page reads a safe area's: a whole screen at the page's own window (Adapt, {@link SCREEN_CLASS}) stands from the window's
 * top under the head, so its scrollers pad their top by it and its bars stand below it, while its content scrolls beneath
 * the head. Any other drawing stands clear of the head under the column's padding, and reads 0px.
 */
const STAGE_ROOM_VAR = "--stage-room";
/** The view transition name the drawing's frame takes while another states file cross-fades into it (page-style.ts). */
const DRAWING_TRANSITION = "cawco-stage-drawing";
/** On the drawing's frame from a press on another states file to that file's drawing mounted (page-style.ts): the old drawing stands as the wait's stand-in. */
const ARRIVING = "data-arriving";
/** On the page's root while the drawing is a whole screen at the page's own window (`screenKey`): page-style.ts stands it from the window's top. */
const SCREEN_CLASS = "cawco-stage-screen";
/** How long the drawing holds still before the guides read it again. Ours: past a frame's burst of records, short of a person's notice. */
const GUIDES_QUIET_MS = 120;
/** The gap between the kept drawing and the compared one where the two stand side by side. */
const BESIDE_GAP = "--spacing-groups";
/**
 * How long after Compare turns on (or turns to another state) each read of
 * the differences brings the first ring into view: the first read stands
 * on drawings still settling, and shown once it was brought to where the
 * ring stood, not where it stands (the design graph's branch, Stage.svelte).
 */
const SETTLE_MS = 1200;
/** What a reader sees of a drawing besides its words: its controls and its pictures (stage.ts `inkOf`). */
const INKED =
  "button, input, select, textarea, img, svg, canvas, video, [role=switch], [role=checkbox], [role=button]";
/** Solar's close glyph (bold duotone), the error formula's mark (DESIGN.md, Icons): the dashboard's `IconError`. */
const ERROR_GLYPH =
  '<g fill="currentColor"><path d="M5.53717 19.5302C5.24427 19.8231 4.7694 19.8231 4.47651 19.5302C4.18361 19.2373 4.18361 18.7624 4.47651 18.4696L18.4764 4.46967C18.7693 4.17678 19.2442 4.17678 19.5371 4.46967C19.8299 4.76256 19.8299 5.23744 19.5371 5.53033L5.53717 19.5302Z" opacity=".5"/><path d="M4.46978 5.53033C4.17689 5.23744 4.17689 4.76256 4.46978 4.46967C4.76268 4.17678 5.23755 4.17678 5.53044 4.46967L19.5303 18.4696C19.8232 18.7624 19.8232 19.2373 19.5303 19.5302C19.2374 19.8231 18.7626 19.8231 18.4697 19.5302L4.46978 5.53033Z"/></g>';

/** A measured move: `run` makes it, between the trace's marks; `ready` (a one-off press's) brings the hand to it before they open. */
interface Pressing {
  ready: (() => Promise<void>) | null;
  run: () => Promise<void>;
}

/** A state resolved on the page: its section, the story drawn (a variant's own), and the args it is drawn with. */
interface Target {
  args: Record<string, unknown>;
  ref: StateRef;
  section: Section;
  story: Story;
}

/** The live instance: what it stands at, how it was mounted, and what its mount said of itself. */
interface Live extends Target {
  into: { error?: PageError };
  mounted: Mounted | undefined;
  /** The story it was mounted as, whose modules, decorators and parameters it keeps: a state set in place or played into changes its args and its `story`, never this. */
  mountedAs: string;
}

/** The state Compare compares the drawing with, as the hub drew it (core `ComparedStill`): its picture on the page, its parts, and the state it is. */
interface Still {
  el: HTMLImageElement;
  h: number;
  parts: PartRead[];
  ref: StateRef;
  w: number;
}

/** An animation a reach set off, as first seen: its element, its frames and its timing. */
interface Taken {
  animation: Animation;
  /** Which way each of its runs goes. */
  direction: PlaybackDirection;
  /** Ms after the press it was first seen at. */
  first: number;
  /** How many times it runs; 0 for a loop. */
  iterations: number;
  keyframes: Keyframe[];
  /** What it animates, read as it was first seen (`propertyOf`). */
  property: string;
  read: AnimationRead;
  target: Element | null;
}

/** Whether two state names name one state. */
const sameRef = (a: StateRef | null, b: StateRef | null): boolean =>
  !!a && !!b && JSON.stringify(a) === JSON.stringify(b);

/**
 * An animation a reach set off, as first seen: its frames and timing as the
 * engine has them then (a transition's engine drops its effect once it
 * ends); null for one that runs no time.
 */
function takenOf(
  animation: Animation,
  first: number,
  t0: number
): Taken | null {
  const effect = keyframeEffectOf(animation);
  if (!((Number(effect?.getComputedTiming().duration) || 0) > 0)) {
    return null;
  }
  const timing = effect?.getComputedTiming();
  const iterations = Number(timing?.iterations ?? 1);
  return {
    animation,
    direction: timing?.direction ?? "normal",
    first,
    target: effect?.target ?? null,
    keyframes: effect?.getKeyframes() ?? [],
    iterations: Number.isFinite(iterations) ? iterations : 0,
    property: propertyOf(animation),
    read: readAnimation(animation, t0),
  };
}

/** A picture's key: a state of a story in an interaction, in a direction set by its args where it names one (its key, written so no bar in it splits the key). */
const pictureKey = (
  file: string,
  story: string,
  interaction: Interaction,
  direction: string | undefined
) => `${file}|${story}|${interaction}|${encodeURIComponent(direction ?? "")}`;

const MOTION_KEYS = new Set([
  "offset",
  "computedOffset",
  "easing",
  "composite",
]);
const UPPER = /[A-Z]/gu;

/** What an animation animates: a transition's property, a keyframes' name, a Web Animation's keyframes' properties. */
function propertyOf(animation: Animation): string {
  if (typeof CSSTransition !== "undefined" && isA(animation, "CSSTransition")) {
    return animation.transitionProperty;
  }
  if (typeof CSSAnimation !== "undefined" && isA(animation, "CSSAnimation")) {
    return animation.animationName;
  }
  const effect = keyframeEffectOf(animation);
  const keys = new Set<string>();
  for (const frame of effect?.getKeyframes() ?? []) {
    for (const key of Object.keys(frame)) {
      if (!MOTION_KEYS.has(key)) {
        keys.add(key.replace(UPPER, (c) => `-${c.toLowerCase()}`));
      }
    }
  }
  return [...keys].join(", ");
}

/**
 * Each token's length on the page's own tokens, px, as first read: a
 * token is the page's sheet's, the same until that sheet is updated or the
 * stage writes one on the root ({@link tokensMoved}). Read afresh each time,
 * a read in the middle of the drawing's mount or a scroll computed the
 * whole page's style to answer a value that had not changed.
 */
const tokens = new Map<string, number>();
/** A token's length on the page's own tokens, px. */
const tokenPx = (name: string): number => {
  let px = tokens.get(name);
  if (px === undefined) {
    const said = getComputedStyle(document.documentElement)
      .getPropertyValue(name)
      .trim();
    // Resolved to px by the engine, as a length a probe stands at: a token is written as an expression (`calc(0.25rem * 4)`).
    const probe = document.createElement("span");
    probe.style.cssText = `position: absolute; visibility: hidden; padding-left: var(${name});`;
    document.body.append(probe);
    px = Number.parseFloat(getComputedStyle(probe).paddingLeft) || 0;
    probe.remove();
    // A token the page's sheet doesn't say yet (its tokens still loading) is read again.
    if (said !== "") {
      tokens.set(name, px);
    }
  }
  return px;
};
/** The page's tokens as read let go: its sheet was updated, a dial set, or the stage wrote one on the root. */
const tokensMoved = () => tokens.clear();
addEventListener("cawco:after-update", tokensMoved);

/* --- A drawing: what every page of the stage draws a story as ----------- */

/**
 * A drawing: one story mounted live in a body of its own (its scheme, its
 * width, the container its rules answer: runtime `dressBody`), in a frame
 * its width, marked with its story for the overlay's pins
 * (`data-cawco-story`, page.ts `sheetChain`) and the probe kit. The stage
 * draws the one state the panel keeps as a drawing; a Preview and a map's
 * card draw each story they name as one, in a column ({@link bootColumn}).
 */
interface Drawing {
  /** The story's body: the element it mounts into. */
  body: HTMLElement;
  /** What stands round it: its width, its rings. */
  frame: HTMLElement;
}

/** A frame and the body a story mounts into. */
function newDrawing(): Drawing {
  const frame = document.createElement("div");
  frame.className = "cawco-stage-frame";
  frame.hidden = true;
  const body = document.createElement("div");
  body.className = "cawco-frame-body cawco-stage-drawing";
  body.toggleAttribute("data-stage-drawing", true);
  frame.append(body);
  return { frame, body };
}

/** A state named by the panel or the page's address, resolved to its section, the story drawn and its args; or why it can't be, in words. */
function resolveState(page: Page, ref: StateRef): Target | { refused: string } {
  const section = page.sectionOf(ref.file);
  const sheet = section?.mod?.SHEET;
  if (!(section && sheet)) {
    return { refused: `${ref.file} is no states file of this canvas.` };
  }
  const drawn = storyOf(ref);
  const story = sheet.stories.find((one) => one.name === drawn);
  if (!story) {
    return { refused: `${ref.file} has no story ${drawn}.` };
  }
  // A direction set by its args draws every story with them over its own.
  let args = { ...page.argsOf(section, drawn), ...ref.args };
  if (ref.variant && "records" in ref.variant) {
    const arg = sheet.stories.find((one) => one.name === ref.story)?.records;
    const list = arg ? args[arg] : undefined;
    if (arg && Array.isArray(list)) {
      args = { ...args, [arg]: cutRecords(list, ref.variant.records) };
    }
  }
  return { section, story, args, ref };
}

/** A drawing's marks, read by the overlay's pins (page.ts `sheetChain`) and the probe kit: its story, its file and place, its state; its width where it has one. */
function markDrawing(
  body: HTMLElement,
  target: Target,
  scheme: Column["scheme"],
  width: number | null,
  interaction: Interaction = "rest"
): void {
  const { section, story } = target;
  body.dataset.cawcoStory = story.name;
  body.dataset.cawcoFile = section.file;
  body.dataset.cawcoSource = `${section.file}:${story.line}:${story.column}`;
  body.dataset.cawcoInteraction = interaction;
  body.dataset.cawcoScheme = scheme;
  if (width === null) {
    delete body.dataset.cawcoWidth;
  } else {
    body.dataset.cawcoWidth = String(width);
  }
  if (target.ref.variant) {
    body.dataset.cawcoVariant = JSON.stringify(target.ref.variant);
  } else {
    delete body.dataset.cawcoVariant;
  }
  // A design's direction drawn by its args: a pin made on it names that direction.
  if (target.ref.args) {
    body.dataset.cawcoDirection = directionKey({
      file: section.file,
      args: target.ref.args,
    });
  } else {
    delete body.dataset.cawcoDirection;
  }
}

/** `target` made ready to mount in place of `was` (page.ts `Page.readyStory`), and as it then is: its args read off its modules made anew. */
async function readyTarget(
  page: Page,
  target: Target,
  was: Live | null
): Promise<{ ready: Ready; target: Target }> {
  const ready = await page.readyStory(
    target.section,
    target.story.name,
    () => {
      const now = resolveState(page, target.ref);
      return "refused" in now ? target.args : now.args;
    },
    was?.mounted
  );
  return { ready, target: { ...target, args: ready.spec.args } };
}

/**
 * `target`, made `ready`, mounted afresh in `drawing`'s body, whatever
 * stood there taken down first and the body then dressed for it (`dress`:
 * its scheme, its width, its marks); what its mount said of itself is on
 * its `into`.
 */
function mountDrawing(
  page: Page,
  drawing: Drawing,
  { ready, target }: { ready: Ready; target: Target },
  was: Live | null,
  dress: () => void
): Live {
  was?.mounted?.unmount();
  uncrops.get(drawing.body)?.();
  uncrops.delete(drawing.body);
  layerHolds.get(drawing.body)?.release();
  layerHolds.delete(drawing.body);
  drawing.body.replaceChildren();
  dress();
  drawing.frame.hidden = false;
  const into: { error?: PageError } = {};
  const mounted = page.mountInto(drawing.body, ready, into);
  // Its frame cut to the element its story names (ink.ts `holdCrop`).
  const { crop } = target.story;
  if (crop && !into.error) {
    uncrops.set(drawing.body, holdCrop(drawing.frame, drawing.body, crop));
  }
  // Its frame grown round the layers its story opens (layers.ts `holdLayers`).
  if (!into.error) {
    layerHolds.set(drawing.body, holdLayers(drawing.frame, drawing.body));
  }
  return { ...target, mounted, into, mountedAs: target.story.name };
}

/** Each drawing body's crop held, by its body: let go as the body mounts anew. */
const uncrops = new WeakMap<HTMLElement, () => void>();
/** Each drawing's frame held round its layers, by its body: let go as the body mounts anew or is taken down. */
const layerHolds = new WeakMap<HTMLElement, LayersHeld>();

/** Drawing `drawing`'s frame grown round its layers as they stand now, for a reading that wants it whole. */
const layersNow = (drawing: Drawing) => layerHolds.get(drawing.body)?.now();

/** The component threw as it mounted: the error formula's card, its own Try again (`again`), the error and where it threw under Show details. */
function faultCard(
  page: Page,
  target: Target,
  error: PageError,
  again: () => void
): HTMLElement {
  const card = document.createElement("div");
  card.className = "cawco-stage-failed cawco-ui";
  card.setAttribute("role", "alert");
  const head = document.createElement("p");
  head.className = "cawco-stage-failed-head";
  const glyph = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  glyph.setAttribute("viewBox", "0 0 24 24");
  glyph.setAttribute("aria-hidden", "true");
  glyph.innerHTML = ERROR_GLYPH;
  const line = document.createElement("span");
  line.textContent = words.mountFailed(target.section.name);
  head.append(glyph, line);
  const message = document.createElement("p");
  message.className = "cawco-stage-failed-message";
  message.textContent = error.message.split("\n")[0] ?? error.message;
  const button = document.createElement("button");
  button.type = "button";
  button.textContent = words.tryAgain;
  button.addEventListener("click", again);
  const details = detailsOf(
    error.file
      ? `${error.message}\n${error.file}:${error.line ?? 1}:${error.column ?? 1}`
      : error.message
  );
  const actions = document.createElement("div");
  actions.append(button);
  card.append(
    head,
    message,
    ...fixingLine(page.by, words.agentTold),
    actions,
    details
  );
  return card;
}

/**
 * A story's own outermost element in its drawing's body: past every box-less
 * wrapper a decorator mounts it in (the Svelte adapter mounts a decorated
 * story in a `display: contents` child, host.ts `mountSvelte`, and the
 * project's preview file decorates every story). Read as the wrapper, the
 * drawing measured 0 wide and the design graph's stage stood a sliver.
 */
function ownRoot(body: HTMLElement): Element | null {
  let el = body.firstElementChild;
  while (el?.firstElementChild && styleOf(el).display === "contents") {
    el = el.firstElementChild;
  }
  return el;
}

/** What stands for the drawings until the first mounts, seen only past the wait's grace (DESIGN.md's Real Wait Rule). */
function waitingFor(name: string): HTMLElement {
  const waiting = document.createElement("div");
  waiting.className = "cawco-stage-waiting cawco-waiting";
  waiting.setAttribute("role", "status");
  waiting.setAttribute("aria-busy", "true");
  const said = document.createElement("span");
  said.className = "cawco-sr";
  said.textContent = words.mounting(name);
  const block = document.createElement("div");
  block.className = "cawco-stand-in-body";
  waiting.append(said, block);
  return waiting;
}

/** Every element `queries` find that `on` names, by the query a play would make (core stage-play.ts). */
function hitsIn(queries: CanvasQueries, on: MeasureOn): Element[] {
  if ("role" in on) {
    return queries.queryAllByRole(
      on.role,
      on.name === undefined ? undefined : { name: on.name }
    );
  }
  if ("text" in on) {
    return queries.queryAllByText(on.text);
  }
  return "testId" in on
    ? queries.queryAllByTestId(on.testId)
    : queries.querySelectorAll(on.selector);
}

/**
 * The stage: the one drawing, in a width's document of its own opened in
 * its frame (`open`, frame-doc.ts), resized as the width it stands at
 * changes. On the stage's own page its stories' reads are the rig's
 * (`reads`, rig.ts): a picture names a state by what the rig read of it.
 */
export function bootStage(
  openPage: (holder: Element, title: string) => Page,
  reads: Page | null,
  measuredBy: ((page: Page) => Reader) | null
): void {
  /**
   * A panel frames the page and says what it stands at; a page on its own
   * (the canvas opened in its own tab) stands at its first states file's
   * first story. The stage's own page stands where its pictures pose it.
   */
  const framed = window.top !== window;
  document.documentElement.classList.add("cawco-stage-page");
  // The stage's scroll is its own: a drawing opened afresh stands at its
  // top (`open`), a mark is brought into view when asked. Left to the
  // browser, a reload put the page back where the last load stood, and
  // the board laid out tall while it loaded let it land at its foot.
  history.scrollRestoration = "manual";
  const canvas = canvasOf();
  canvas.classList.add("cawco-stage");
  /** The one drawing: the live instance of the state the panel keeps. */
  const stage = newDrawing();
  const { frame, body: drawing } = stage;
  canvas.append(frame);
  const page = openPage(frame, words.drawingFrame);
  const { sections, state, view } = page;
  // The drawing's body stands in its width's document once it opens; every story mounts there.
  page.ready.then(
    (opened) => {
      opened.holder.append(opened.doc.adoptNode(drawing));
      roomInDrawing();
      // Watched from its own document's window now (core realm.ts `SizeWatch`).
      layoutSoon();
    },
    () => undefined
  );
  /** The floating layers its width's document holds (a popover portalled to its body), the document's own parts left out (layers.ts): searched with the drawing by a play's `canvas` and for a press's element. */
  const layersOut = () => layersOnPage(drawing.ownerDocument);
  /** A measuring page's plays and presses: real input the daemon sends (real-input.ts). */
  const realUser = page.measuring
    ? realUserEvent((el) =>
        stageScroll(() =>
          el.scrollIntoView({
            block: "center",
            inline: "center",
            behavior: "instant",
          })
        )
      )
    : null;
  /** A story's play runs on the live instance ({@link runPlay}). */
  let inPlay = false;
  /**
   * The person, or a play, has pressed or typed in the drawing, or in a
   * layer it opened, since it was last mounted: the component's own
   * handlers may have taken it somewhere no state's args say (a press
   * outside an open column closed it). The next reach mounts its state
   * afresh rather than setting it in place (`standFor`).
   */
  let handled = false;
  const heardHandled = (event: Event) => {
    if (event.isTrusted || inPlay) {
      handled = true;
    }
  };
  page.ready.then(
    ({ doc }) => {
      for (const input of ["pointerdown", "keydown", "input"] as const) {
        doc.addEventListener(input, heardHandled, {
          capture: true,
          passive: true,
        });
      }
    },
    () => undefined
  );
  /** Compare's rings: outside each element's box on its own shape, in a layer of the stage's own over both drawings, taking no press. */
  const rings = document.createElement("div");
  rings.className = "cawco-stage-rings";
  rings.setAttribute("aria-hidden", "true");
  /** The ring on the thing a row of the move names, in the rings' layer. */
  const litRing = document.createElement("span");
  litRing.className = "cawco-lit-ring";
  litRing.hidden = true;
  /** The alignment guides (guides.ts): the drawing's edges, near-misses and spacing, in a layer of the stage's own over it, taking no press. */
  const guides = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  guides.setAttribute("class", "cawco-guides");
  guides.setAttribute("aria-hidden", "true");
  guides.toggleAttribute("hidden", true);
  frame.append(rings, litRing, guides);
  /** Compare side by side: each drawing named over its own column. */
  const names = document.createElement("div");
  names.className = "cawco-stage-names";
  names.hidden = true;
  const keptName = document.createElement("span");
  const againstName = document.createElement("span");
  names.append(keptName, againstName);
  /** What stands for the drawing until it first mounts, seen only past the wait's grace. */
  const waiting = waitingFor(sections[0]?.name ?? "the component");
  frame.before(waiting, names);

  let live: Live | null = null;
  /** The move the last reach read, replayed as the Animation face plays, scrubs and tunes it; the page its clock. */
  const replays = new Replays(
    (time) => tell(STAGE_TIME, time),
    () => ringLit(),
    (el) => rootOf(el)
  );
  /** The thing the face's row rests on, by the clips' id for it; null while none. */
  let lit: string | null = null;
  /** The panel's last Compare ask, while it compares; null while it doesn't. */
  let comparing: StageCompare | null = null;
  /** The state compared with, as the hub drew it; null until its picture comes. */
  let compared: Still | null = null;
  /** What differs, as last read: what came in or changed on the drawing, what went on the compared one. */
  let found: DifferenceRead[] = [];
  /** The two stand side by side: the page's room holds both at their width, the gap between. */
  let beside = false;
  /** Each read brings the first ring into view until then (performance.now()). */
  let firstUntil = 0;
  /** The drawing's width as the frame stands it, px (`laid`). */
  let drawnWidth = 0;
  let fault: HTMLElement | null = null;
  /** Each section's card saying it didn't load, by its file. */
  const failedCards = new Map<string, HTMLElement>();
  /** How many reaches the panel has asked for, in the order they came; the last one's place: one still waiting its turn behind it is passed over. */
  let arrivals = 0;
  let latest = 0;
  /** The reach whose turn it is: a later one (`latest`) ends its drawing's wait for rest. */
  let serving = 0;
  /** The reach under way: each waits for the one before it, so no two act on the instance at once. */
  let reaching: Promise<unknown> = Promise.resolve();
  /** The things the last reach moved, by the ids its clips name them by. */
  let moved = new Map<string, Element>();
  /**
   * The drawing's own width where it stood narrower than the width it was
   * laid out at (`at`), by states file and width picked (`fitKey`): it
   * stands for every width up to `at`, and is only ever widened there; a
   * wider width is laid out whole and read afresh.
   */
  const fitOf = new Map<string, { at: number; fit: number }>();
  let laidSaid = "";
  /** The state a picture stands the drawing at, and its forced interaction. */
  let posed: { interaction: Interaction; key: string } | null = null;

  /** Whether `el` is the drawing's root: its body, or the story's own outermost element. */
  const rootOf = (el: Element) => el === drawing || el === ownRoot(drawing);

  /** Tells the panel, through the overlay (preview overlay/page.ts relays each to the pane). */
  const tell = <Type extends StageAnswer>(type: Type, body: PageBody<Type>) =>
    dispatchEvent(new CustomEvent(type, { detail: body }));

  /**
   * Whether each of the drawing's scrollers has its top under the head,
   * read the first time it scrolls and kept until the page is laid out
   * anew for a reason of its own (a resize, the head's room, another
   * drawing). Read on every scroll, each one laid the page out and
   * computed its style ahead of the frame, the scroll's own frame included.
   */
  let underHeadOf = new WeakMap<Element, boolean>();
  /** The room the panel's head takes over the page's top, px, as the panel last said it (`--stage-room`, {@link STAGE_ROOM}); none before it says one. */
  let headRoom = 0;
  const underHead = (scroller: Element): boolean => {
    let under = underHeadOf.get(scroller);
    if (under === undefined) {
      under = rectOf(scroller).top < headRoom;
      underHeadOf.set(scroller, under);
    }
    return under;
  };
  const relaidUnderHead = () => {
    underHeadOf = new WeakMap();
  };
  addEventListener("resize", relaidUnderHead, { passive: true });

  // The stage's scroll: the page's own, or a scroller of the drawing's
  // whose top stands under the head (a whole screen's, which scrolls
  // inside itself beneath it, page-style.ts). The scroll edge effect under
  // the panel's floating head shows once either has left its top, clear at
  // rest; and which way the person scrolled it is said once it turns past
  // a dead zone (person-scroll.ts): the panel's tools over the drawing's
  // foot leave on the way down and come back on the way up. Heard in the capture phase, where an
  // element's scroll, which never bubbles, passes the document too.
  {
    const person = personScroll((down) => tell(STAGE_SCROLLED, { down }));
    /** The drawing's scrollers under the head that stand scrolled from their top. */
    const awayUnder = new Set<Element>();
    const root = document.documentElement;
    const heardScroll = (event: Event) => {
      const whole = document.scrollingElement ?? root;
      const at = event.target === document ? whole : event.target;
      // A page no panel frames has no head to draw an edge under, nor tools to step aside: nothing reads its scroll.
      if (!(framed && isA(at, "Element"))) {
        return;
      }
      if (at !== whole) {
        if (!(drawing.contains(at) && underHead(at))) {
          return;
        }
        if (at.scrollTop > 0) {
          awayUnder.add(at);
        } else {
          awayUnder.delete(at);
        }
      }
      for (const one of awayUnder) {
        if (!one.isConnected) {
          awayUnder.delete(one);
        }
      }
      root.classList.toggle(
        "cawco-stage-scrolled",
        whole.scrollTop > 0 || awayUnder.size > 0
      );
      person.scrolled(at.scrollTop);
    };
    // The page's own scroll, and a scroller's of the drawing's in its width's document.
    const hear = (doc: Document) => {
      person.hear(doc);
      doc.addEventListener("scroll", heardScroll, {
        capture: true,
        passive: true,
      });
    };
    hear(document);
    page.ready.then(
      ({ doc }) => hear(doc),
      () => undefined
    );
  }

  const scheme = (): Column["scheme"] =>
    view.scheme === "both" ? "light" : view.scheme;
  /**
   * The window's room ({@link windowRoom}) as the browser last laid the
   * page out for it: the root's box in the last delivery of
   * {@link layoutRead}, which comes after the layout every frame already
   * does. Read off the root itself only before that first delivery (a
   * measuring page, which reads no layout of its own). Read off the root on
   * demand, the board's mount laid out all its 10,000 elements to answer,
   * before its first paint, and a resize's write laid it out twice.
   */
  let roomSeen: number | null = null;
  const roomNow = (): number => roomSeen ?? windowRoom();
  /** The page's room for the drawing: its own width inside its scroller's gutters, less its gutters. */
  const room = () => roomNow() - 2 * tokenPx(GUTTER);
  /** The view draws at the page's own window: the design graph's Adapt, and a design folder's content (core `ViewScreen`, no width picked). */
  const adapting = () => view.widths === null && view.screen === "window";
  /**
   * The width a story is laid out at: his pick; under Adapt the page's own
   * window (`window`), which CSS lays the drawing out at in the layout that
   * resizes the window (runtime.ts `sizeBody`, {@link laid}), so it moves
   * in the frame the panel does and nothing here reads the window for it;
   * else its own, else the desk's up to the page's room.
   */
  const slotOf = (story: Story): number | "window" => {
    const [picked] = view.widths ?? [];
    if (picked !== undefined) {
      return picked;
    }
    if (adapting()) {
      return "window";
    }
    if (story.form) {
      return story.form.width;
    }
    // @limit measured: the desk form's width on screen, FORMS.desk; a window wider than it draws the form, not the window
    return Math.min(FORMS.desk, room() > 0 ? room() : FORMS.desk);
  };
  /**
   * The page's own window across inside its scroller's gutters, as the
   * last delivery of {@link layoutRead} found it laid out (the page's
   * body's content box, which `100cqi` answers): what a drawing at the
   * window stands at, read off a layout the browser did for its resize.
   */
  let windowAcross = 0;
  /** The width in px a measured move of `story` is laid out at: at the page's own window, the window's, read once for the measure (a measuring page reads no layout of its own, {@link layoutRead}). */
  const measuredAt = (story: Story): number => {
    const slot = slotOf(story);
    return slot === "window" ? windowRoom() : slot;
  };
  /** The page's gutter beside a drawing standing `across` px wide: the token's where the window has room for it, else what room it has. */
  const gutterBeside = (across: number): number =>
    Math.max(0, Math.min(tokenPx(GUTTER), (roomNow() - across) / 2));
  /** The interaction the drawing stands in: the one a picture posed it at, else rest. */
  const interactionNow = (): Interaction => posed?.interaction ?? "rest";
  const columnOf = (story: Story): Column => ({
    interaction: interactionNow(),
    scheme: scheme(),
    width: slotOf(story),
  });

  /** A state named by the panel, resolved; or why it can't be, in words. */
  const resolved = (ref: StateRef) => resolveState(page, ref);

  /** A body dressed and sized for `target` as the drawing stands: its scheme, its width. */
  const dress = (body: HTMLElement, target: Target) =>
    page.dressBody(
      body,
      columnOf(target.story),
      target.story,
      page.fills(target.section, target.story.name)
    );

  /**
   * The page round the drawing in the drawing's own ground and scheme: the
   * page the component lives on, the gutter, the room under the head and
   * its scroll edge's fade its own (page-style.ts `--stage-ground`). The
   * ground is the drawing's body's colour as computed in its scheme, so a
   * token it names answers the drawing's scheme, not the page's; one that
   * paints none leaves the page's own.
   */
  const ground = () => {
    const rootStyle = document.documentElement.style;
    rootStyle.colorScheme = drawing.style.colorScheme;
    const painted = paintedBy(drawing);
    if (painted) {
      rootStyle.setProperty(STAGE_GROUND_VAR, painted);
    } else {
      rootStyle.removeProperty(STAGE_GROUND_VAR);
    }
  };

  /** The drawing's own marks, at the width it is laid out at; none at the page's own window, which its box says as it stands (overlay made-view.ts `frameWidth`). */
  const mark = (target: Target) => {
    const slot = slotOf(target.story);
    markDrawing(
      drawing,
      target,
      scheme(),
      slot === "window" ? null : slot,
      interactionNow()
    );
  };

  /* --- Coming to rest --------------------------------------------------- */

  /**
   * A drawing as it mounts comes to rest by the canvas's one rule
   * (page.ts `untilSettled`): every animation it starts of its own (a
   * read-back the hub answered unfolding) is landed at once, until it is
   * settled and nothing in it has changed for {@link REST_MS}. The stage
   * shows a state at rest, so a press changes what it shows and nothing
   * slides in. A loop is the state's own and runs.
   */
  async function restOf(holder: HTMLElement): Promise<void> {
    // A measured mount needs only to start at rest: no read-back unfolds for a person there.
    await untilSettled(
      holder,
      page.measuring ? QUIET_MS : REST_MS,
      // A newer reach replaces this drawing: its rest is no one's to wait for.
      () => holder === drawing && latest !== serving
    );
  }

  /** Waits until no animation it saw has run for {@link QUIET_MS}, at most {@link MOTION_MS}. */
  async function quietOf(seen: Map<Animation, number>): Promise<void> {
    const end = performance.now() + MOTION_MS;
    let quiet = performance.now();
    while (performance.now() < end) {
      await frameTick();
      if (
        [...seen.keys()].some(
          (one) => one.playState === "running" && !statesOwn(one)
        )
      ) {
        quiet = performance.now();
      } else if (performance.now() - quiet > QUIET_MS) {
        return;
      }
    }
  }

  /* --- The fault, and the drawing's place while it mounts ---------------- */

  function clearFault(): void {
    fault?.remove();
    fault = null;
  }

  /** The component threw as it mounted: the error formula in the drawing's place, its own Try again, the stack under Show details. */
  function faulted(target: Target, error: PageError): void {
    clearFault();
    frame.hidden = true;
    const card = faultCard(page, target, error, () => {
      queue(() => open(target));
    });
    canvas.append(card);
    fault = card;
    tell(STAGE_FAULT, { on: target.ref, message: error.message });
    reread();
  }

  /* --- Mounting, and the one way the instance moves ---------------------- */

  /** Holds the drawing's height while the next mounts, so the page's scroll stays where it stood. */
  const holdHeight = (on: boolean) =>
    frame.style.setProperty(
      "--held-h",
      on && !frame.hidden ? `${drawing.offsetHeight}px` : ""
    );

  /**
   * The component mounted afresh at `target`, at rest: its own arrivals
   * landed. A drawing opened afresh stands at its top (`top`), scrolled
   * there once as it opens; one mounted anew in place of the state it was
   * (a state set in place that differed, its states file edited) leaves
   * the page's scroll to the person. While it mounts, the component's own
   * attempts to scroll the page are stopped (held-scroll.ts): one that
   * focuses a field or brings a row into view as it mounts would scroll
   * the page under the stage.
   */
  async function open(target: Target, top = true): Promise<void> {
    if (top) {
      stageScroll(() =>
        (document.scrollingElement ?? document.documentElement).scrollTo({
          top: 0,
          behavior: "instant",
        })
      );
    }
    await stillPage(() => mount(target));
    inkInView();
  }

  /** `target` mounted in the drawing, at rest. */
  async function mount(asked: Target): Promise<void> {
    replays.load([]);
    // What stands stays drawn while the next is made ready, so a loader's wait leaves no gap.
    const made = await readyTarget(page, asked, live);
    const { target } = made;
    handled = false;
    holdHeight(true);
    posed = null;
    moved = new Map();
    const swap = () => {
      live = mountDrawing(page, stage, made, live, () => {
        frame.toggleAttribute(ARRIVING, false);
        clearFault();
        dress(drawing, target);
        ground();
        mark(target);
        const slot = slotOf(target.story);
        frame.style.setProperty(
          "--frame-w",
          slot === "window" ? "100cqi" : `${slot}px`
        );
        // A story mounted anew stands in a viewport as tall as its screen, so one drawn as tall as its screen is read so.
        drawnTall = 0;
        if (slot === "window") {
          page.sizeFrame("window", "window");
        } else {
          page.sizeFrame(slot, screenHeight(slot));
        }
        waiting.remove();
      });
      return live;
    };
    // Another states file in the drawing's place (a design's directions):
    // the two cross-fade as one change.
    const crossing = !!live && live.section !== target.section && moving();
    const { into } = crossing ? await crossFade(swap) : swap();
    await frameTick();
    if (into.error) {
      holdHeight(false);
      faulted(target, into.error);
      return;
    }
    // Whether it fills its screen is read on the layout the next delivery reports ({@link readLaid}).
    fillDue = target;
    layoutSoon();
    await restOf(drawing);
    holdHeight(false);
    laid();
    tellDials(target);
  }

  /** `next` set on the live instance, replacing its args whole: a key the next state lacks falls to the component's default. */
  async function setArgs(next: Record<string, unknown>): Promise<void> {
    if (!live?.mounted) {
      return;
    }
    const gone = Object.fromEntries(
      Object.keys(live.args)
        .filter((key) => !(key in next))
        .map((key) => [key, undefined])
    );
    live.mounted.update({ ...gone, ...next });
    live.args = { ...next };
    await frameTick();
  }

  /** The play pressed inside the drawing: the person's focus goes back where it was, or off the drawing. */
  function giveBack(had: Element | null): void {
    const doc = drawing.ownerDocument;
    if (!drawing.contains(focusOfPage(doc))) {
      return;
    }
    if (isA(had, "HTMLElement") && had !== doc.body && had.isConnected) {
      had.focus({ preventScroll: true });
    } else {
      const active = focusOfPage(doc);
      if (isA(active, "HTMLElement") || isA(active, "SVGElement")) {
        active.blur();
      }
    }
  }

  /** `run` done on the live instance, every animation it starts read as a clip; with `still`, each landed as it is read. */
  async function act(
    run: () => Promise<void>,
    still: boolean
  ): Promise<{ clips: ClipRead[]; cut: number; held: Held[] }> {
    const had = focusOfPage(drawing.ownerDocument);
    /** The animations still running when the wait for them ended, landed. */
    let cut = 0;
    // The drawing's own clock: its animations' times are its document's timeline's.
    const clock = viewOf(drawing).performance;
    const t0 = clock.now();
    const seen = new Map<Animation, number>();
    const taken: Taken[] = [];
    const t0Timeline = Number(drawing.ownerDocument.timeline.currentTime) || t0;
    /**
     * Where a clip was set off, ms after the press: its animation's own
     * start time on the document's timeline, so animations set off in one
     * frame share one moment; the frame it was first seen in only while
     * the engine has not yet started it.
     */
    const startOf = (animation: Animation, first: number) =>
      typeof animation.startTime === "number"
        ? animation.startTime - t0
        : first;
    const take = (animation: Animation, first: number) => {
      if (statesOwn(animation)) {
        return;
      }
      const one = takenOf(animation, first, t0Timeline);
      if (one) {
        // An authored clip's custom property on the drawing's root interpolates as it runs, so a mockup binds to its live value.
        if (one.target && rootOf(one.target)) {
          interpolated(one.keyframes);
        }
        taken.push(one);
      }
      if (still) {
        land(animation);
      }
    };
    let watching = true;
    const scan = () => {
      for (const animation of drawing.getAnimations({ subtree: true })) {
        // Landed as it is read, one held paused is read once it runs.
        if (!(seen.has(animation) || (still && heldPaused(animation)))) {
          const first = clock.now() - t0;
          seen.set(animation, first);
          take(animation, first);
        }
      }
    };
    const watch = () => {
      if (watching) {
        scan();
        requestAnimationFrame(watch);
      }
    };
    // What already runs is the state's own, not this press's.
    for (const animation of drawing.getAnimations({ subtree: true })) {
      seen.set(animation, -1);
    }
    requestAnimationFrame(watch);
    const starts = new Map<Animation, number>();
    // A play's press focuses a control, which would scroll it into view: the component's own scrolls of the page are stopped while it plays (held-scroll.ts).
    const play = async () => {
      const ran = await readWithin(PLAY_MS, run);
      if (ran.kind === "unanswered") {
        throw new Error(`The play ran past ${PLAY_MS / 1000} s.`);
      }
      // The press's own frame: what it set has started its animations.
      await frameTick();
      scan();
      for (const one of taken) {
        starts.set(one.animation, startOf(one.animation, one.first));
      }
      await quietOf(seen);
      // A move longer than its read (a 30-minute fill, cut at MOTION_MS) is whole in its clips: nothing of it is left running.
      for (const [animation, since] of seen) {
        if (
          since >= 0 &&
          animation.playState === "running" &&
          !statesOwn(animation)
        ) {
          cut += 1;
          land(animation);
        }
      }
    };
    try {
      await stillPage(play);
    } finally {
      watching = false;
      giveBack(had);
    }
    const clips = clipsOf(taken, starts);
    return {
      clips,
      cut,
      held: clips.map((read, at) => ({
        read,
        keyframes: taken[at]?.keyframes ?? [],
        target: taken[at]?.target ?? null,
      })),
    };
  }

  /** The clips a reach read, each placed from where the move's first animation was set off, its thing named as it stands now. */
  function clipsOf(taken: Taken[], starts: Map<Animation, number>): ClipRead[] {
    moved = new Map();
    const ids = new Map<Element, string>();
    const origin = Math.min(
      ...taken.map((one) => starts.get(one.animation) ?? one.first)
    );
    // Each read as it was first seen: an animation's engine may drop its effect once it ends (a transition's), or cancel it (a Svelte outro).
    const targets = new Map<Element, string>();
    return taken.map((one, at) => {
      const { easing } = one.read;
      const { property } = one;
      const thing = one.target ? thingOf(one.target) : null;
      let id: string | null = null;
      if (thing?.isConnected) {
        id = ids.get(thing) ?? `t${ids.size}`;
        ids.set(thing, id);
        moved.set(id, thing);
      }
      let targetId = `e${at}`;
      if (one.target) {
        targetId = targets.get(one.target) ?? `e${targets.size}`;
        targets.set(one.target, targetId);
      }
      const inFrames = framedOf(easing, one.keyframes);
      return {
        id: String(at),
        element: thing?.isConnected ? nameOf(thing) : words.element,
        property,
        start: Math.round((starts.get(one.animation) ?? one.first) - origin),
        delay: Math.round(one.read.delay),
        direction: one.direction,
        duration: Math.round(one.read.duration),
        easing,
        framed: inFrames,
        frameCurve: inFrames ? frameCurveOf(one.keyframes) : null,
        group:
          one.target?.closest<HTMLElement>("[data-cawco-group]")?.dataset
            .cawcoGroup || null,
        iterations: one.iterations,
        legs: legsOf(one.keyframes, inFrames),
        target: targetId,
        thing: id,
        kind: clipKindOf(property.split(",")),
        values: valuesOf(one.keyframes),
      };
    });
  }

  /** Runs `turn` after every reach before it: no two act on the instance at once. */
  function queue<T>(turn: () => Promise<T>): Promise<T> {
    const next = reaching.then(turn);
    reaching = next.catch(page.heard);
    return next;
  }

  /**
   * The panel's reach (core `STAGE_REACH`): the first, one on another
   * states file, or one from nothing mounts the component at `to`, at
   * rest; with `play`, the move into `to` plays on the drawing from `from`
   * (stood there first unless it stands there now), its timeline docked
   * over it; else `to`'s args are set on it in place, or, once he has
   * pressed or typed in it, `to` is mounted afresh. A later reach passes
   * over one still waiting. One that mounts afresh (another states file,
   * a design's direction that differs in code; any once he has pressed in
   * the drawing) says so on the drawing at once: it stands as the wait's
   * stand-in until the next one mounts, so the old drawing never stands
   * as the one pressed.
   */
  function reach(asking: StageReach): void {
    arrivals += 1;
    latest = arrivals;
    const mine = arrivals;
    if (
      live &&
      (live.section.file !== asking.to.file || (handled && !asking.play))
    ) {
      frame.toggleAttribute(ARRIVING, true);
    }
    page.quietly(
      queue(() => reachTurn(asking, mine)).finally(() => {
        if (mine === latest) {
          frame.toggleAttribute(ARRIVING, false);
        }
      })
    );
  }

  /** A reach's turn, once every reach before it is done. */
  async function reachTurn(asking: StageReach, mine: number): Promise<void> {
    const answer = (rest: Omit<StageReached, "ask" | "on">) =>
      tell(STAGE_REACHED, {
        ask: asking.ask,
        on: asking.to,
        ...rest,
      });
    if (mine !== latest) {
      answer({ move: null, superseded: true });
      return;
    }
    serving = mine;
    const target = await targetOf(asking.to);
    if ("refused" in target) {
      answer(refusal(target.refused));
      return;
    }
    // Whatever replays stood were the last move's.
    replays.load([]);
    const play = playOf(asking, target);
    const stood = await standFor(asking, target, play);
    if (stood === "opened") {
      answer({ move: null });
    } else if (stood !== "acts") {
      answer(refusal(stood.refused));
    } else if (fault) {
      answer(refusal(fault.textContent ?? ""));
    } else {
      answer(await actOn(asking, target, play));
    }
    if (!asking.alone) {
      loadRest();
    }
  }

  /** The canvas's other states files loaded once its first reach is answered. */
  let restLoaded = false;
  /**
   * The canvas's other states files, once the first state a panel's page
   * reached stands at rest (a reach that shows its direction `alone`, the
   * composer's well, loads none): each loaded in turn as the page goes idle, so a
   * flip to another direction finds it loaded and draws at once, where it
   * waited on its load and its sheet. Loaded to draw, never read: the page
   * reads nothing for the report. The first paint waits on the front one
   * alone (runtime.ts `sweepsOf`).
   */
  function loadRest(): void {
    if (restLoaded || page.by !== "panel") {
      return;
    }
    restLoaded = true;
    page.quietly(
      (async () => {
        for (const file of page.files) {
          const section = page.sectionOf(file);
          if (section && !section.loaded) {
            await idleTurn();
            await page.loadSection(section);
          }
        }
      })()
    );
  }

  /** A refusal as a reach's answer. */
  const refusal = (said: string): Omit<StageReached, "ask" | "on"> => ({
    move: null,
    failed: { message: said, stack: said },
  });

  /** A state the panel names, resolved once its states file has loaded. */
  async function targetOf(
    ref: StateRef
  ): Promise<Target | { refused: string }> {
    const section = page.sectionOf(ref.file);
    if (section && !section.loaded) {
      await page.loadSection(section);
    }
    return resolved(ref);
  }

  /** The play that moves the drawing into `target`, when the panel asked for the move and its story has one. */
  function playOf(asking: StageReach, target: Target): PlayFn | null {
    const csf = page.csfOf(
      moduleOf(target.section, target.ref.story),
      target.ref.story
    );
    return asking.play && asking.from !== null ? (csf?.play ?? null) : null;
  }

  /** Whether the live instance stands at `ref` of `section`, mounted and unfaulted. */
  const standsAt = (section: Section, ref: StateRef): boolean =>
    !!live && !fault && live.section === section && sameRef(live.ref, ref);

  /**
   * Whether an instance mounted as story `as` of `section` can be set to
   * `target` in place: the two differ in their args alone (page.ts
   * `differInArgsAlone`). Any other state is another drawing: args set on
   * the live instance left it on the store the first story's `beforeEach`
   * wrote, and painted a story of another component or width with the old
   * ones before its own drawing replaced it.
   */
  const settableTo = (section: Section, as: string, target: Target): boolean =>
    section === target.section &&
    differInArgsAlone(section, as, target.story.name);

  /**
   * The drawing stood at `from`, where a reach to `target` acts from there:
   * a played move always, mounted afresh unless it stands there untouched;
   * a move he chose by name from a state it doesn't stand at, where
   * `target` can be set in place from it. Null where `from` is no start:
   * the reach goes on from the drawing as it stands.
   */
  async function standAtStart(
    from: StateRef,
    target: Target,
    play: PlayFn | null
  ): Promise<"acts" | { refused: string } | null> {
    const stands = standsAt(target.section, from);
    if (play && stands && !handled) {
      return "acts";
    }
    if (!play && (stands || fault || live?.section !== target.section)) {
      return null;
    }
    const start = resolved(from);
    if ("refused" in start) {
      return start;
    }
    if (!(play || settableTo(start.section, start.story.name, target))) {
      return null;
    }
    await open(start);
    return "acts";
  }

  /**
   * Where the drawing stands before a reach acts: its from state, mounted
   * afresh where it doesn't stand there (a played move, a move he chose by
   * name) and `to` is played or set in place from it; for a first
   * reach, one on another states file, one from nothing, one after a
   * fault, or one the instance can't be set to in place ({@link settableTo}),
   * `to` itself, mounted afresh, and nothing more is done (`opened`).
   */
  async function standFor(
    asking: StageReach,
    target: Target,
    play: PlayFn | null
  ): Promise<"opened" | "acts" | { refused: string }> {
    const started = asking.from
      ? await standAtStart(asking.from, target, play)
      : null;
    if (started) {
      return started;
    }
    if (
      !live ||
      live.section !== target.section ||
      asking.from === null ||
      fault ||
      !settableTo(live.section, live.mountedAs, target)
    ) {
      await open(target);
      return "opened";
    }
    if (handled) {
      await open(target, false);
      return "opened";
    }
    return "acts";
  }

  /** The reach done on the live instance: `to`'s play run on it, or its args set in place; what it set off, read. */
  async function actOn(
    asking: StageReach,
    target: Target,
    play: PlayFn | null
  ): Promise<Omit<StageReached, "ask" | "on">> {
    const from = live?.ref ?? null;
    try {
      const read = await act(
        () => (play ? runPlay(play, target) : setArgs(target.args)),
        asking.still
      );
      if (live) {
        live = { ...live, ...target };
      }
      mark(target);
      laid();
      // The move the face plays and scrubs: each clip on its own element as
      // the reach read it. No replay is made yet, so the drawing rests on
      // the state reached, never at its move's first frame.
      replays.load(read.held);
      return {
        move: {
          from: from?.story ?? "",
          to: target.ref.story,
          clips: read.clips,
          length: Math.max(0, ...read.clips.map(clipEnd)),
        },
      };
    } catch (error) {
      const said = isA(error, "Error") ? error : new Error(String(error));
      return {
        move: null,
        failed: { message: said.message, stack: said.stack ?? said.message },
      };
    }
  }

  /** `to`'s story's `play` on the live instance: its args and `update` the instance's own. */
  async function runPlay(play: PlayFn, target: Target): Promise<void> {
    let current = { ...(live?.args ?? {}) };
    inPlay = true;
    try {
      await play({
        args: current,
        canvasElement: drawing,
        canvas: queriesIn(drawing, layersOut, harnessWork),
        loaded: live?.mounted?.loaded ?? {},
        userEvent: realUser ?? userEventIn(drawing),
        step: async (_name: string, run: () => Promise<void>) => await run(),
        update: async (next: Record<string, unknown>) => {
          current = { ...current, ...next };
          live?.mounted?.update(next);
          if (live) {
            live.args = current;
          }
          await frameTick();
        },
      });
    } finally {
      inPlay = false;
    }
    if (live) {
      live.args = { ...target.args, ...current };
    }
  }

  /* --- What the panel's split sizes the stage by --------------------------- */

  /**
   * The drawing's own width as kept for `width` (`fitOf`): one read at
   * that width or a wider one; null where none was, and the drawing is
   * laid out at the whole width.
   */
  const fitFor = (key: string, width: number): number | null => {
    const known = fitOf.get(key);
    return known !== undefined && width <= known.at ? known.fit : null;
  };

  /**
   * The drawing's own width where it stands narrower than `width`, kept
   * by `key` (`fitKey`); null where it fills the width. Laid out narrowed
   * to a fit kept, the fit is only ever widened: read at its own narrowed
   * width, a drawing as wide as half its room halved again each read.
   * Laid out whole, a narrower read is kept for this width and those
   * under it: a panel widened lays the drawing out whole again, so a
   * component that answers its room never stays at a narrow width's fit.
   * Read inside a delivery of {@link layoutRead}, on the layout that frame
   * has just done.
   */
  function fitAt(key: string, width: number): number | null {
    const own = ownRoot(drawing);
    // Read at 1:1: a box on screen stands at the frame's zoom.
    const zoomed = Number(frame.style.zoom) || 1;
    if (own) {
      const read = Math.ceil(
        Math.max(rectOf(own).width / zoomed, own.scrollWidth)
      );
      const known = fitOf.get(key);
      if (known !== undefined && width <= known.at) {
        if (read > known.fit) {
          fitOf.set(key, { at: known.at, fit: Math.min(known.at, read) });
        }
      } else if (read < width - 1) {
        fitOf.set(key, { at: width, fit: read });
      }
    }
    return fitFor(key, width);
  }

  /** The key a drawing's own width is kept by: its states file and the width picked, the page's window under Adapt. */
  const fitKey = (on: Live) =>
    `${on.section.file}@${view.widths?.[0] ?? (adapting() ? "window" : "own")}`;

  /** How tall the drawing stood as last read ({@link readLaid}): the frame shows it so; 0 until it is read, as a story mounts anew. */
  let drawnTall = 0;
  /** A frame callback is asked for that reads the drawing's height and writes the frame's. */
  let tallFrame = 0;

  /** The drawing's own narrower width {@link laid} wrote at the page's own window (`min(100cqi, fit)`); null: it stands the window's whole width. */
  let laidFit: number | null = null;

  /**
   * The drawing laid out at the width the panel's room or his pick gives
   * it, narrowed to its own width where that is known (`fitOf`), and
   * scaled to stand whole; then measured in the next delivery of
   * {@link layoutRead}. Writes only: measured here, after its writes, each
   * call laid the page out twice (its own width read before them, its
   * height after), with every frame of the drawing in it.
   */
  function laid(): void {
    if (!live || frame.hidden) {
      return;
    }
    const slot = slotOf(live.story);
    if (slot === "window") {
      laidAtWindow(live);
      return;
    }
    const fit = fitFor(fitKey(live), slot);
    const drawn = fit === null ? slot : Math.min(slot, fit);
    drawnWidth = drawn;
    // Its width's document as wide as the width it is laid out at, and as tall as that width's screen or the drawing, whichever is the taller.
    page.sizeFrame(slot, Math.max(screenHeight(slot), drawnTall));
    frame.style.setProperty("--frame-w", `${drawn}px`);
    layersNow(stage);
    const scale = scaleOf(drawn);
    frame.style.zoom = scale < 1 ? String(scale) : "";
    canvas.style.setProperty(
      STAGE_GUTTER_VAR,
      `${gutterBeside(drawn * scale)}px`
    );
    layoutSoon();
  }

  /**
   * The drawing at the page's own window, laid out by CSS: its frame as
   * wide as the window (`100cqi` of the page's body), or its own narrower
   * width kept where that is the less, and the gutter beside it what the
   * window has left of the token's, so the browser lays all of it out
   * again in the layout that resizes the window and a split's drag runs
   * none of this. Its width is read in the next delivery of
   * {@link layoutRead}, which writes again only where its own width kept
   * changed.
   */
  function laidAtWindow(on: Live): void {
    const fit = fitFor(fitKey(on), windowAcross);
    laidFit = fit;
    drawnWidth = fit === null ? windowAcross : Math.min(windowAcross, fit);
    // Its width's document as wide as the window and as tall as the room the window gives it.
    page.sizeFrame("window", "window");
    frame.style.setProperty(
      "--frame-w",
      fit === null ? "100cqi" : `min(100cqi, ${fit}px)`
    );
    frame.style.zoom = "";
    canvas.style.setProperty(
      STAGE_GUTTER_VAR,
      fit === null
        ? "0px"
        : `clamp(0px, (100cqi - ${fit}px) / 2, var(${GUTTER}))`
    );
    layoutSoon();
  }

  /** The drawing's words and controls brought into view in the next delivery of {@link layoutRead} (`inkInView`). */
  let inkDue = false;
  /**
   * The state just mounted, whose drawing is read for a height of its own
   * (runtime `fillsScreen`) on the layout the next delivery of
   * {@link layoutRead} reports, never in the middle of its mount: read
   * there, it laid the whole new drawing out before its first paint.
   */
  let fillDue: Target | null = null;
  /** Whether the state just mounted ({@link fillDue}) stands as tall as its screen from now: dressed so, and read on the layout that makes. */
  function filledNow(on: Live): boolean {
    const filling = fillDue;
    fillDue = null;
    if (!(
      filling?.section === on.section &&
      filling.story === on.story &&
      page.fillsScreen(filling.section, filling.story, drawing)
    )) {
      return false;
    }
    dress(drawing, filling);
    layoutSoon();
    return true;
  }

  /**
   * The drawing's height as it stands now: the frame shows it so, and its
   * width's document is as tall as its screen, or as the drawing where
   * that is taller (at the page's own window, as tall as the window's room).
   */
  function readTall(slot: number | "window"): void {
    const tall = drawing.offsetHeight;
    if (tall === drawnTall) {
      return;
    }
    drawnTall = tall;
    frame.style.setProperty("--frame-h", `${tall}px`);
    if (slot !== "window") {
      page.sizeFrame(slot, Math.max(screenHeight(slot), tall));
    }
    layersNow(stage);
  }

  /** A frame callback is asked for that lays the drawing out again at the own width a read found. */
  let relayFrame = 0;

  /** The drawing's layout read in the next delivery of {@link layoutRead}, whatever resized: the page's body with it, whose width the window's is. */
  function layoutSoon(): void {
    for (const el of [document.body, drawing]) {
      layoutRead.unobserve(el);
      layoutRead.observe(el);
    }
  }

  /**
   * What {@link laid} wrote, read on the layout the delivery reports: the
   * drawing's own width (laid out again in the next frame where it is
   * narrower than the width written), its height, told the panel when it
   * changed, and its words brought into view where asked. At the page's
   * own window the width is the window's as the delivery found it
   * (`windowAcross`), and only the own width kept is written again: CSS
   * follows the window.
   */
  function readLaid(): void {
    if (!live || frame.hidden) {
      inkDue = false;
      return;
    }
    if (filledNow(live)) {
      return;
    }
    const slot = slotOf(live.story);
    const atWindow = slot === "window";
    const width = atWindow ? windowAcross : slot;
    const fit = fitAt(fitKey(live), width);
    const drawn = fit === null ? width : Math.min(width, fit);
    if (atWindow ? fit !== laidFit : drawn !== drawnWidth) {
      // Written in the next frame's callbacks, which that frame lays out and
      // delivers again: written here, inside the delivery, the drawing's
      // resize would be held back to the frame after.
      cancelAnimationFrame(relayFrame);
      relayFrame = requestAnimationFrame(() => laid());
      return;
    }
    drawnWidth = drawn;
    // Its height, and whether it stands as a screen (the page's own padding), written in the next frame's callbacks: written inside the delivery, what they resize would be held back ("ResizeObserver loop completed with undelivered notifications").
    const screen = atWindow ? fitKey(live) : null;
    cancelAnimationFrame(tallFrame);
    tallFrame = requestAnimationFrame(() => {
      readTall(slot);
      standsAsScreen(screen);
    });
    const scale = scaleOf(drawn);
    const grown = grownBy(frame);
    const laidOut: StageLaid = {
      // Its layers with it: the frame stands grown round them (layers.ts).
      tall: Math.ceil((drawing.offsetHeight + grown.bottom) * scale),
      scale,
      whole: wholeOf(drawn),
      width: drawn,
    };
    const said = JSON.stringify(laidOut);
    if (said !== laidSaid) {
      laidSaid = said;
      tell(STAGE_LAID, laidOut);
    }
    if (inkDue) {
      inkDue = false;
      scrollInkIntoView();
    }
    reread();
    guidesSoon();
  }

  /**
   * The drawing at the page's own window that stands as a whole screen,
   * by {@link fitKey}: null while none does. A drawing as tall as its
   * screen (an `h-dvh` app, one drawn to fill it) is a screen and stands
   * from the window's top under the head, reading the head's room as its
   * top inset ({@link STAGE_ROOM_VAR}); one shorter or taller is content
   * the page holds clear of the head and scrolls beneath it. Once a screen,
   * it stays one as it grows past its screen (its own inset added to a
   * `min-h-dvh` root's content), until it stands shorter than it or
   * another drawing takes its place.
   */
  let screenKey: string | null = null;

  /** Whether the drawing laid out at the page's own window under `key` (null: at a width) is a whole screen, read on the delivery's layout, and the page's root marked so. */
  function standsAsScreen(key: string | null): void {
    let screen = false;
    if (key !== null) {
      const tall = drawing.offsetHeight;
      // Its screen: the window less what the page keeps below it (page-style.ts WINDOW_INSET, the column's padding there).
      const down =
        windowHeight() -
        Number.parseFloat(getComputedStyle(canvas).paddingBlockEnd);
      screen =
        key === screenKey ? tall >= down - 1 : Math.abs(tall - down) <= 1;
    }
    screenKey = screen ? key : null;
    document.documentElement.classList.toggle(SCREEN_CLASS, screen);
    roomInDrawing();
  }

  /**
   * The head's room ({@link STAGE_ROOM_VAR}) on the root of the drawing's
   * width's document, where the drawing reads it: the page's root is
   * another document, whose custom properties the drawing never inherits.
   * A whole screen reads the room; any other drawing, already clear of the
   * head, reads 0px. Nothing before the drawing stands in that document.
   */
  function roomInDrawing(): void {
    const doc = drawing.ownerDocument;
    if (doc === document) {
      return;
    }
    doc.documentElement.style.setProperty(
      STAGE_ROOM_VAR,
      `${screenKey === null ? 0 : headRoom}px`
    );
  }

  /**
   * How much the drawing would be scaled down to stand whole on the stage:
   * a width he picked wider than the page's room, its room over that
   * width; 1 at its own width or one that fits.
   */
  function wholeOf(drawn: number): number {
    if (view.widths?.[0] === undefined) {
      return 1;
    }
    const across = roomNow();
    return across > 0 && drawn > across ? across / drawn : 1;
  }

  /**
   * How much the drawing stands scaled down: drawn 1:1, a width wider than
   * the room scrolling across the page, until he turns Fit on (his view's
   * `fit`), which scales it to stand whole ({@link wholeOf}; CSS `zoom`, so
   * the frame takes the scaled room). His pick on 2026-12-06: scaled by
   * default, a 1440 frame in a 1300px panel drew a 14px word at 12.6px.
   */
  const scaleOf = (drawn: number): number => (view.fit ? wholeOf(drawn) : 1);

  /**
   * The drawing laid out again at the width the page's room or his pick now
   * gives it, in the scheme he picked: nothing remounts. Its words are
   * brought into view by what changed what it shows ({@link open}, his
   * view), never by the window's resize: a split's drag resizes it on every
   * step, and each read the drawing's whole ink.
   */
  function relay(): void {
    if (!live) {
      return;
    }
    dress(drawing, live);
    ground();
    mark(live);
    laid();
  }

  /**
   * What the drawing shows a reader, its words and its controls (a text
   * run, a field, a button, a picture), as one box on the page; null when
   * it shows none. A box the component draws round them (a full-width
   * backdrop, a frame the width of the screen) is no part of it.
   */
  function inkOf(drawn: HTMLElement): { left: number; right: number } | null {
    let left = Number.POSITIVE_INFINITY;
    let right = Number.NEGATIVE_INFINITY;
    // A box of a pixel or less is no ink: a reader-only label (`sr-only`'s 1px box at its parent's start) pulled the
    // box to the frame's far edge.
    const take = (box: DOMRect) => {
      if (box.width > 1 && box.height > 1) {
        left = Math.min(left, box.left);
        right = Math.max(right, box.right);
      }
    };
    const seen = (el: Element | null) =>
      !!el?.checkVisibility({
        opacityProperty: true,
        visibilityProperty: true,
      });
    const range = drawn.ownerDocument.createRange();
    for (const el of [drawn, ...drawn.querySelectorAll("*")]) {
      if (!seen(el)) {
        continue;
      }
      if (el.matches(INKED)) {
        take(rectOf(el));
      }
      for (const child of el.childNodes) {
        if (child.nodeType === Node.TEXT_NODE && child.textContent?.trim()) {
          range.selectNodeContents(child);
          take(inTop(child, range.getBoundingClientRect()));
        }
      }
    }
    return left <= right ? { left, right } : null;
  }

  /**
   * The drawing's words and controls brought into the page's view across:
   * a component laid out wider than the stage (picked at 1440 in a 700px
   * stage) whose popover stands at the frame's far edge opened on a blank
   * stage, the page scrolled to the frame's start. Where they stand in view
   * already, his scroll is kept; where they fit, they stand in the middle
   * of the view, else from its start. Under Adapt none is asked: the
   * drawing is laid out at the window's width, never wider than the stage.
   */
  function inkInView(): void {
    if (adapting()) {
      return;
    }
    inkDue = true;
    layoutSoon();
  }

  /**
   * {@link inkInView}'s read and scroll, inside a delivery of
   * {@link layoutRead}. Under Adapt nothing is read: the drawing is laid
   * out at the window's own width, so its words stand in it, and a section
   * overflowing it by a few px (a board's table) made the page scroll
   * across. Nor where nothing stands past the window across, as the page
   * can't scroll that way. {@link inkOf} lays out every element and text
   * run of the drawing, what a `content-visibility: auto` section skips off
   * screen included, and on every frame of a split's drag it laid out a
   * whole board to move nothing.
   */
  function scrollInkIntoView(): void {
    if (!live || frame.hidden || adapting()) {
      return;
    }
    const scroller = document.scrollingElement ?? document.documentElement;
    // The page's own window across, beside the drawing's.
    const across = roomNow();
    if (scroller.scrollWidth <= across) {
      return;
    }
    const ink = inkOf(drawing);
    if (!ink || (ink.left >= 0 && ink.right <= across)) {
      return;
    }
    const width = ink.right - ink.left;
    const margin = Math.max(tokenPx(GUTTER), (across - width) / 2);
    stageScroll(() =>
      scroller.scrollTo({
        left: Math.max(0, scroller.scrollLeft + ink.left - margin),
        top: scroller.scrollTop,
        behavior: "instant",
      })
    );
  }

  /** Motion plays: the panel's Reduce motion is off and the person's system asks for none less. */
  const moving = (): boolean =>
    view.motion !== "reduce" &&
    matchMedia("(prefers-reduced-motion: no-preference)").matches;

  /**
   * Another states file swapped into the drawing's place under a view
   * transition: the browser takes a picture of the drawing's frame as it
   * stands, the next is mounted in it, and the two cross-fade over one
   * --duration-base on --ease-in-out (page-style.ts `cawco-stage-drawing`).
   * The picture is the browser's own, never an element of the page: a copy
   * of the old drawing laid over the new one doubled the page, every
   * element and animation of it, for the length of the fade. Only the frame
   * is named for the transition, the page's root left out, so nothing else
   * of the page is captured.
   */
  async function crossFade(swap: () => Live): Promise<Live> {
    if (!document.startViewTransition) {
      return swap();
    }
    let swapped: Live | undefined;
    const root = document.documentElement;
    frame.style.viewTransitionName = DRAWING_TRANSITION;
    root.style.viewTransitionName = "none";
    const transition = document.startViewTransition(() => {
      swapped = swap();
    });
    await transition.updateCallbackDone.catch(() => undefined);
    transition.finished.finally(() => {
      frame.style.viewTransitionName = "";
      root.style.viewTransitionName = "";
    });
    return swapped ?? swap();
  }

  /** How the page scrolls to what it brings into view: at once where motion is reduced. */
  const scrolling = (): ScrollBehavior => (moving() ? "smooth" : "instant");

  /** How far a change ring stands outside the box it rings, px: its offset and its 2px width. */
  const ringOut = () => tokenPx("--spacing-inside") + 2;

  /** How far to scroll to stand `start`–`end` whole in a view `size` long by the least it takes; from its start where it can't stand whole. */
  const leastTo = (start: number, end: number, size: number): number => {
    if (start >= 0 && end <= size) {
      return 0;
    }
    return start < 0 || end - start > size ? start : end - size;
  };

  /**
   * A box of the frame (in its own px) brought into the page's view by the
   * least it takes, room kept for a ring round it and the page's gutter
   * (DESIGN.md, The One Ring Rule: a scroller brings a mark into view with
   * room for its ring); across too where `across`, in the one scroll: the
   * house's `bringIntoView` moves up and down only, and a second smooth
   * scroll of the page's one scroller cuts the first short.
   */
  function showBox(box: DrawingBox, across: boolean): void {
    // A drawing scaled to fit stands at its zoom.
    const zoomed = Number(frame.style.zoom) || 1;
    const at = frame.getBoundingClientRect();
    const margin = ringOut() + tokenPx(GUTTER);
    const top = leastTo(
      at.top + box.y * zoomed - margin,
      at.top + (box.y + box.h) * zoomed + margin,
      windowHeight()
    );
    const left = across
      ? leastTo(
          at.left + box.x * zoomed - margin,
          at.left + (box.x + box.w) * zoomed + margin,
          windowRoom()
        )
      : 0;
    if (Math.abs(top) >= 1 || Math.abs(left) >= 1) {
      stageScroll(() =>
        (document.scrollingElement ?? document.documentElement).scrollBy({
          top,
          left,
          behavior: scrolling(),
        })
      );
    }
  }

  /** The region the last reach changed, in the frame's own px; null when nothing it moved still stands. */
  function movedBox(): DrawingBox | null {
    return boxOf(
      ...[...moved.values()].filter(
        (el) => el.isConnected && drawing.contains(el)
      )
    );
  }

  /** The box round `els` in the frame's own px; null for none. */
  function boxOf(...els: Element[]): DrawingBox | null {
    if (els.length === 0) {
      return null;
    }
    const zoomed = Number(frame.style.zoom) || 1;
    const at = frame.getBoundingClientRect();
    const boxes = els.map(rectOf);
    const top = Math.min(...boxes.map((box) => box.top));
    const left = Math.min(...boxes.map((box) => box.left));
    return {
      x: (left - at.left) / zoomed,
      y: (top - at.top) / zoomed,
      w: (Math.max(...boxes.map((box) => box.right)) - left) / zoomed,
      h: (Math.max(...boxes.map((box) => box.bottom)) - top) / zoomed,
    };
  }

  /**
   * The panel's reveal (core `STAGE_REVEAL`). The move's: the region the
   * last reach changed, where none of it stands in view (brought whole into
   * view, a change taller than the stage, the Long list's rows, scrolled the
   * component's head off); while comparing, the first difference's ring
   * stands for it. A difference's: its ring, the compared drawing shown in
   * the kept one's place for one that went where the two don't stand side
   * by side, as its line's press asks (DesignGraph `showDifference`).
   */
  /** One thing the last reach moved brought into view, with room for its ring. */
  function revealThing(id: string): void {
    const thing = moved.get(id);
    const box = thing?.isConnected ? boxOf(thing) : null;
    if (box) {
      showBox(box, true);
    }
  }

  function reveal({ what }: StageReveal): void {
    if ("difference" in what) {
      const one = found[what.difference];
      if (!(one && comparing)) {
        return;
      }
      // His press wins over the first ring a settling read would bring back.
      firstUntil = 0;
      comparing = {
        ...comparing,
        show: !beside && one.kind === "went" ? "compared" : "kept",
      };
      arrange();
      showBox(ringBox(one), true);
      return;
    }
    if ("thing" in what) {
      revealThing(what.thing);
      return;
    }
    const [first] = ringed();
    if (first) {
      showBox(ringBox(first), true);
      return;
    }
    const box = movedBox();
    if (!box) {
      return;
    }
    const at = frame.getBoundingClientRect();
    const zoomed = Number(frame.style.zoom) || 1;
    if (
      at.top + (box.y + box.h) * zoomed > 0 &&
      at.top + box.y * zoomed < windowHeight()
    ) {
      return;
    }
    showBox(box, false);
  }

  /* --- The move's replays, as the Animation face asks ------------------- */

  /**
   * The ring on the thing a rested row names, its box as it stands now:
   * the replays hold it at the playhead's moment, so it is read again on
   * each frame of a play or a scrub.
   */
  function ringLit(): void {
    const thing = lit ? moved.get(lit) : undefined;
    const box =
      thing?.isConnected && drawing.contains(thing) && !frame.hidden
        ? boxOf(thing)
        : null;
    litRing.hidden = !box;
    if (box) {
      litRing.style.setProperty("--ring-x", `${box.x}px`);
      litRing.style.setProperty("--ring-y", `${box.y}px`);
      litRing.style.setProperty("--ring-w", `${box.w}px`);
      litRing.style.setProperty("--ring-h", `${box.h}px`);
    }
  }

  /** Reduced motion's Play: the end state fades in where it stands (DESIGN.md, The Reduced Motion Rule). */
  function fadeIn(): void {
    frame.animate([{ opacity: 0 }, { opacity: 1 }], {
      duration: page.style.duration("--duration-base", 200),
      easing: "linear",
    });
  }

  answerMoves(replays, {
    fadeIn,
    light: (thing) => {
      lit = thing;
      ringLit();
    },
    said: (time) => tell(STAGE_TIME, time),
  });

  /* --- The agent's dials, turned in the panel --------------------------- */

  /** The dials' values as written, as last told the panel: each said once it changes. */
  let writtenSaid = "";
  /**
   * The props of the component story `target` mounts, as docgen read them:
   * from its section's sheet the page told the pane (runtime.ts `said`),
   * none until it has.
   */
  const propsOfTarget = (target: Target): PropMeta[] => {
    const sheet = window.__cawcoSheetsOnPage?.[target.section.file];
    const story = sheet?.stories.find((one) => one.name === target.story.name);
    const component = story?.component ?? sheet?.meta.component;
    return sheet?.components.find((one) => one.file === component)?.props ?? [];
  };

  /**
   * Each of the agent's dials as written, read off the drawing as it
   * mounts and told the panel, which draws the dials once it has them:
   * each as the story's own args hold its arg, else as its prop's default
   * (core `dialsWritten`). Told again once the section's
   * props come, a default the first telling could not read.
   */
  function tellDials(target: Target): void {
    const dials = page.dials();
    if (dials.length === 0) {
      return;
    }
    const values = dialsWritten(
      dials,
      page.ownArgsOf(target.section, target.story.name),
      propsOfTarget(target)
    );
    const said = JSON.stringify(values);
    if (said !== writtenSaid) {
      writtenSaid = said;
      tell(STAGE_DIALS_WRITTEN, { values });
    }
  }

  // The stage's floating head (the design graph's StagePane): the room it
  // takes over the page's top, which the column pads its top by.
  window.addEventListener(STAGE_ROOM, (event) => {
    const said = stageRoomOf(event.detail);
    if (said) {
      document.documentElement.style.setProperty(
        STAGE_ROOM_VAR,
        `${said.px}px`
      );
      headRoom = said.px;
      relaidUnderHead();
      roomInDrawing();
    }
  });

  // The section's props came (runtime.ts `said`): an `arg` dial its story
  // leaves unset reads its prop's default.
  window.addEventListener("cawco:sheet", () => {
    if (live) {
      tellDials(live);
    }
  });

  window.addEventListener(STAGE_DIALS, (event) => {
    const asking = stageDialsOf(event.detail);
    if (asking) {
      page.applyDials(asking);
      tokensMoved();
      // A dial the page's first set didn't hold (a revision since) is told
      // the panel as written too.
      if (live) {
        tellDials(live);
      }
    }
  });

  /* --- Compare: the state compared with, as the hub drew it ------------- */

  /** What came in or changed: ringed on the kept drawing. What went stands on the compared one. */
  const ringed = () =>
    comparing?.against ? found.filter((one) => one.kind !== "went") : [];

  /** Where a difference's ring stands in the frame: one that went on the compared picture, beside the kept drawing where the two stand side by side. */
  const ringBox = (one: DifferenceRead): DrawingBox =>
    beside && one.kind === "went"
      ? { ...one.box, x: one.box.x + drawnWidth + tokenPx(BESIDE_GAP) }
      : one.box;

  /** A state's name as the states list says it: its own story's, whichever variant or width is drawn. */
  const stateName = (target: Target): string => {
    const stories = target.section.mod?.SHEET.stories ?? [];
    const own =
      stories.find((one) => one.name === target.ref.story) ?? target.story;
    return shownName(own, stories);
  };

  /** The compared state's picture taken off the page. */
  function dropStill(): void {
    compared?.el.remove();
    compared = null;
  }

  /**
   * The compared state's picture, as the hub drew it at the drawing's width
   * and scheme, laid in the frame under the drawing: seen only side by side
   * or flipped, never pressed. Each read after it comes, for a moment,
   * brings the first ring into view.
   */
  function standStill(ref: StateRef, drawn: ComparedStill): void {
    const el = compared?.el ?? document.createElement("img");
    el.className = "cawco-stage-against";
    el.alt = "";
    el.decoding = "async";
    el.width = drawn.w;
    el.height = drawn.h;
    el.src = `data:image/png;base64,${drawn.png}`;
    if (!el.isConnected) {
      frame.insertBefore(el, rings);
    }
    compared = { el, h: drawn.h, parts: drawn.parts, ref, w: drawn.w };
    firstUntil = performance.now() + SETTLE_MS;
    reread();
  }

  /**
   * The panel's Compare (core `STAGE_COMPARE`): the state compared with, as
   * the hub drew it, laid beside the one live drawing and read against it;
   * the same state, the flip set and what differs told again for this ask;
   * or Compare ended. Nothing mounts a second instance of the component.
   */
  function compare(asking: StageCompare): void {
    comparing = asking.against ? asking : null;
    const ref = asking.against;
    if (!(ref && asking.still)) {
      // Ended, or the hub's picture of it still to come.
      dropStill();
      found = [];
      beside = false;
      arrange();
      tell(STAGE_DIFFERENCES, {
        ask: asking.ask,
        found,
        beside,
        same: false,
      });
      return;
    }
    if (
      compared &&
      sameRef(compared.ref, ref) &&
      compared.el.src.endsWith(asking.still.png)
    ) {
      arrange();
      tellDifferences();
      return;
    }
    standStill(ref, asking.still);
  }

  /** Each read waits two frames after the layout it heard: the drawing laid out. */
  let readFrame = 0;
  function reread(): void {
    if (!comparing) {
      return;
    }
    cancelAnimationFrame(readFrame);
    readFrame = requestAnimationFrame(() => {
      readFrame = requestAnimationFrame(readDifferences);
    });
  }

  /** The drawing stands at rest, mounted without a fault, and the compared state's picture has come. */
  const bothDrawn = (): boolean =>
    !!(compared && live && !live.into.error && !fault && !frame.hidden);

  /** What differs, read; the two arranged and ringed, and told the panel. */
  function readDifferences(): void {
    if (!(
      comparing?.against &&
      compared &&
      sameRef(compared.ref, comparing.against)
    )) {
      // Another state is on its way: its own read tells.
      return;
    }
    const drawn = bothDrawn();
    found = drawn
      ? differences(
          compared.parts,
          partsRead(drawing, frame, Number(frame.style.zoom) || 1)
        )
      : [];
    beside = drawn && room() >= 2 * drawnWidth + tokenPx(BESIDE_GAP);
    arrange();
    tellDifferences();
    const [first] = ringed();
    if (first && performance.now() < firstUntil) {
      showBox(ringBox(first), true);
    }
  }

  /** The differences as last read, told the panel for its last Compare ask. */
  function tellDifferences(): void {
    if (comparing) {
      tell(STAGE_DIFFERENCES, {
        ask: comparing.ask,
        found,
        beside,
        same: bothDrawn() && found.length === 0,
      });
    }
  }

  /**
   * The drawing and the compared state's picture arranged as Compare
   * stands: side by side, each named, where the page's room holds both;
   * else the kept drawing, or (flipped) the picture in its place; and the
   * rings drawn on what shows. The frame stands at least as tall as the
   * picture, so a ring where something went stands whole inside it.
   */
  function arrange(): void {
    const on = !!(comparing && compared);
    const flipped = on && !beside && comparing?.show === "compared";
    frame.classList.toggle("cawco-stage-beside", on && beside);
    frame.classList.toggle("cawco-stage-flipped", flipped);
    frame.style.setProperty(
      "--against-h",
      on && compared ? `${compared.h}px` : ""
    );
    names.hidden = !(on && beside && live && compared);
    if (!names.hidden && live && compared) {
      names.style.setProperty("--frame-w", `${drawnWidth}px`);
      keptName.textContent = stateName(live);
      const target = resolved(compared.ref);
      againstName.textContent =
        "refused" in target ? compared.ref.story : stateName(target);
    }
    // Side by side, both drawings' rings; flipped, what went where it
    // stood; else what came in or changed. What went, ringed on the kept
    // drawing, stood over whatever stands there now.
    const shown = on
      ? found.filter((one) => beside || (one.kind === "went") === flipped)
      : [];
    rings.replaceChildren(
      ...shown.map((one) => {
        const box = ringBox(one);
        const ring = document.createElement("span");
        ring.className = "cawco-change-ring";
        ring.dataset.kind = one.kind;
        // Its place among the differences told, as a reveal names it.
        ring.dataset.at = String(found.indexOf(one));
        ring.style.setProperty("--ring-x", `${box.x}px`);
        ring.style.setProperty("--ring-y", `${box.y}px`);
        ring.style.setProperty("--ring-w", `${box.w}px`);
        ring.style.setProperty("--ring-h", `${box.h}px`);
        ring.style.setProperty("--ring-r", one.radius);
        return ring;
      })
    );
  }

  /** The guides are on: the panel's head turned them on, or a picture's read asked for them (`layout`). */
  let guidesOn = false;
  /** They draw every edge, baseline and spacing besides what is wrong (the head's Every guide). */
  let guidesAll = false;
  /** A read of the guides waiting its turn, after the drawing last changed. */
  let guidesDue: ReturnType<typeof setTimeout> | null = null;
  /** The drawing's every change read again while the guides are on: its args, a reach, a dial, its own motion. */
  const guidesWatch = new MutationObserver(() => guidesSoon());

  /** The guides drawn over the drawing as it stands now, and what they read; none while they are off or no drawing stands. */
  function guidesNow(): LayoutRead | null {
    if (guidesDue !== null) {
      clearTimeout(guidesDue);
      guidesDue = null;
    }
    if (!(guidesOn && live && !frame.hidden)) {
      guides.toggleAttribute("hidden", true);
      return null;
    }
    // Drawn in the drawing's own scheme: the colours' light-dark() reads it.
    guides.style.colorScheme = styleOf(drawing).colorScheme;
    const floats = floatsOf(drawing);
    // Its tokens are the project's, read in the drawing's own document beside it.
    const { read, owners, texts } = readLayout(
      frame,
      drawing,
      floats.filter((one) => !drawing.contains(one)),
      drawing,
      null,
      page.root
    );
    drawGuides(guides, {
      read,
      owners,
      covers: coversOf(floats),
      texts,
      all: guidesAll,
      zoom: Number(frame.style.zoom) || 1,
    });
    // The read's own probes came and went in the drawing: no change of the drawing's to read again.
    guidesWatch.takeRecords();
    guides.toggleAttribute("hidden", false);
    return read;
  }

  /**
   * What stands over each element among `floats` (every float the story
   * opened, a popover in its width's document's top layer and a menu opened
   * from it): the guides stand in the page over that document, so each is
   * drawn as far as the floats over its element let it show, as the person
   * sees it. Over the drawing's own elements, every float; over a float's,
   * each float standing over the one it stands in, none it stands in.
   */
  function coversOf(floats: readonly HTMLElement[]): Covers {
    const at = frame.getBoundingClientRect();
    const zoomed = Number(frame.style.zoom) || 1;
    const shownIn = windowOf(drawing);
    const painted = floats.map((one) => {
      const box = paintedBox(one, shownIn);
      return box
        ? {
            x: (box.left - at.left) / zoomed,
            y: (box.top - at.top) / zoomed,
            w: (box.right - box.left) / zoomed,
            h: (box.bottom - box.top) / zoomed,
          }
        : null;
    });
    return (el) => {
      // Its own float: the innermost holding it, an inner one after its outer.
      const own = floats.findLast((one) => one.contains(el)) ?? null;
      return floats.flatMap((one, index) => {
        const box = painted[index];
        return box &&
          !one.contains(el) &&
          (own === null || standsOver(one, own))
          ? [box]
          : [];
      });
    };
  }

  /** The guides read again once the drawing has held still a moment: a change comes as many records at once. */
  function guidesSoon(): void {
    if (!guidesOn || guidesDue !== null) {
      return;
    }
    guidesDue = setTimeout(() => {
      guidesDue = null;
      guidesNow();
    }, GUIDES_QUIET_MS);
  }

  /** The guides turned on or off, every one or what is wrong (core `STAGE_GUIDES`). */
  function showGuides(on: boolean, all: boolean): void {
    guidesOn = on;
    guidesAll = all;
    guidesWatch.disconnect();
    const doc = drawing.ownerDocument;
    for (const ended of ["animationend", "transitionend"] as const) {
      doc.removeEventListener(ended, guidesSoon, true);
    }
    if (on) {
      // Its document's body: the drawing, and the layers it portals beside it.
      guidesWatch.observe(doc.body, {
        subtree: true,
        childList: true,
        attributes: true,
        characterData: true,
      });
      // A float that opens in motion is read again where its motion ends.
      for (const ended of ["animationend", "transitionend"] as const) {
        doc.addEventListener(ended, guidesSoon, true);
      }
    }
    guidesNow();
  }

  /**
   * The drawing's layout read in the delivery of the frame that lays it
   * out (`readLaid`): its own width, its height, and where its words stand.
   * Observed anew (`layoutSoon`) so a delivery comes whatever resized; at
   * rest the drawing's own resizes deliver too, except on a measuring page,
   * which lays out for no panel: there the drawing's resizes are its
   * component's work alone.
   */
  const layoutRead = new SizeWatch((entries) => {
    if (page.measuring) {
      layoutRead.disconnect();
    }
    let roomMoved = false;
    for (const entry of entries) {
      const [box] = entry.contentBoxSize;
      if (entry.target === document.body && box) {
        windowAcross = box.inlineSize;
      } else if (entry.target === document.documentElement && box) {
        // The window laid out anew: where each scroller's top stands is read again as it scrolls.
        relaidUnderHead();
        roomMoved = roomSeen !== null && roomSeen !== box.inlineSize;
        roomSeen = box.inlineSize;
      }
    }
    if (roomMoved && live && !adapting()) {
      roomFollowed(live);
      return;
    }
    readLaid();
  });
  /**
   * The window's room moved (a resize): at a width of his pick or the
   * story's own, only the scale and the gutter follow it ({@link laid});
   * the drawing is dressed at its width again only where that width is the
   * room's own (no pick, no form: the desk's up to the room). Written in the
   * delivery of the layout that resized it, which lays out again in the
   * same frame and delivers what it wrote to the next read. At the page's
   * own window CSS lays the drawing out in that layout already.
   */
  function roomFollowed(on: Live): void {
    if (view.widths?.[0] === undefined && !on.story.form) {
      relay();
    } else {
      laid();
    }
  }
  if (!page.measuring) {
    layoutRead.observe(document.documentElement);
    layoutRead.observe(document.body);
    layoutRead.observe(drawing);
  }

  window.addEventListener(STAGE_REACH, (event) => {
    const asking = stageReachOf(event.detail);
    if (asking) {
      reach(asking);
    }
  });
  window.addEventListener(STAGE_REVEAL, (event) => {
    const asking = stageRevealOf(event.detail);
    if (asking) {
      reveal(asking);
    }
  });
  // The design graph's direction in front, its states not named yet: loaded as a reach would.
  window.addEventListener(STAGE_LOAD, (event) => {
    const asking = stageLoadOf(event.detail);
    const section = asking && page.sectionOf(asking.file);
    if (section) {
      page.quietly(page.loadSection(section));
    }
  });
  window.addEventListener(STAGE_COMPARE, (event) => {
    const asking = stageCompareOf(event.detail);
    if (asking) {
      compare(asking);
    }
  });
  window.addEventListener(STAGE_GUIDES, (event) => {
    const asking = stageGuidesOf(event.detail);
    if (asking) {
      showGuides(asking.on, asking.all);
    }
  });

  /* --- Pictures: the stage at a state, posed and read for the daemon ------- */

  /** The section and story a picture names (`Story`, or `file:Story`), or why there is none. */
  async function stateNamed(
    name: string,
    interaction: Interaction = "rest",
    direction?: string
  ): Promise<{ key: string } | { refused: string }> {
    const { story: storyName } = storyRefOf(name);
    // Found by the plans the stage wrote into the page: no other section is loaded, so none is drawn for it.
    const holders = holdersOf(page.files, page.plans, name);
    const [only] = holders;
    // What the rig read of it, on the stage's own page (rig.ts); the stage's own read where it reads alone.
    const read = reads ?? page;
    const section =
      holders.length === 1 && only !== undefined
        ? read.sectionOf(only)
        : undefined;
    if (holders.length === 0) {
      return {
        refused: `No states file of this canvas has a story ${name}: ${page.files.map((file) => `${file} has ${page.plans[file]?.stories.map((each) => each.name).join(", ") || "none"}`).join("; ")}.`,
      };
    }
    if (!section) {
      return {
        refused: stageRenderWords.storyInSeveral(storyName, holders),
      };
    }
    const directions = argDirectionsOf(page.spec, section.file);
    if (
      direction !== undefined &&
      !directions.some((one) => directionKey(one) === direction)
    ) {
      return {
        refused: `${section.file} has no direction ${direction}: its directions are ${directions.map(directionKey).join(", ") || "none"}.`,
      };
    }
    // Its read done first: it says which interactions the story reaches.
    await read.loadSection(section);
    await section.settling;
    const reached = section.interactions.get(storyName) ?? ["rest"];
    return reached.includes(interaction)
      ? { key: pictureKey(section.file, storyName, interaction, direction) }
      : {
          refused: `${name} has no ${interaction} state: its states are ${reached.join(", ")}.`,
        };
  }

  /** The room the window lacks to hold the drawing whole at 1:1, posed at `key`, with the layers its story opened (the frame grown round them, layers.ts); null when it isn't. */
  function lacks(key: string): { h: number; w: number } | null {
    if (posed?.key !== key) {
      return null;
    }
    // Read as it stands now, never as the last layout's delivery left it.
    if (live) {
      readTall(slotOf(live.story));
    }
    layersNow(stage);
    return {
      w: Math.max(0, Math.ceil(frame.offsetWidth - windowRoom())),
      h: Math.max(
        0,
        Math.ceil(
          frame.offsetHeight +
            (screenKey === null
              ? 2 * tokenPx(GUTTER) + headRoom
              : tokenPx(GUTTER)) -
            windowHeight()
        )
      ),
    };
  }

  /** The state a picture names, loaded into the drawing's own width's document first (on the stage's own page the rig read it in its own); null where it names none. */
  async function posedTarget(
    file: string,
    story: string,
    way: string | undefined
  ): Promise<Target | null> {
    const section = page.sectionOf(file);
    if (!section) {
      return null;
    }
    await page.loadSection(section);
    const direction = way ? decodeURIComponent(way) : undefined;
    const args = argDirectionsOf(page.spec, file).find(
      (one) => directionKey(one) === direction
    )?.args;
    const target = resolved({ file, story, ...(args ? { args } : {}) });
    return "refused" in target ? null : target;
  }

  /** The stage posed at `key` for its picture: mounted afresh at its story, at rest, its interaction forced on the drawing. */
  async function pose(key: string): Promise<{ h: number; w: number } | null> {
    const [file, story, picked, way] = key.split("|");
    const interaction = interactionOf(picked);
    if (file === undefined || story === undefined || !interaction) {
      return null;
    }
    if (posed?.key !== key) {
      const target = await posedTarget(file, story, way);
      if (!target) {
        return null;
      }
      await queue(() => open(target));
      posed = { key, interaction };
    }
    // Dressed in its interaction (`columnOf`), and laid out at the window as
    // it stands now: one just grown for the picture answers its resize a
    // frame later, and a drawing still scaled to the old window's room was
    // refused as scaled.
    relay();
    stageScroll(() => scrollTo({ top: 0, left: 0, behavior: "instant" }));
    return lacks(key);
  }

  /** Whether the drawing posed at `key` is settled (page.ts `settledIn`): fonts loaded, and no finite animation running in it or a layer it opened (their open shadow roots too). */
  function settled(key: string): boolean {
    return (
      posed?.key === key &&
      settledIn(drawing) &&
      layersOf(drawing).every(settledIn)
    );
  }

  /** The drawing as it stands on the page, for its picture: its rect, its own CSS size, the device's scale, whether it stands whole in the window. */
  function picture(key: string): FramePictureRead | null {
    if (posed?.key !== key) {
      return null;
    }
    if (live) {
      readTall(slotOf(live.story));
    }
    layersNow(stage);
    const rect = frame.getBoundingClientRect();
    const style = getComputedStyle(frame);
    // As wide as what the story and its layers draw (ink.ts `drawnWidth`), from the frame's start; as tall as the frame, which stands grown round its layers (layers.ts).
    const ownWidth = Number.parseFloat(style.width) || 0;
    const width = Math.min(ownWidth, inkDrawnWidth(drawing, layersOf(drawing)));
    return {
      rect: {
        x: rect.x,
        y: rect.y,
        w: rect.width - (ownWidth - width),
        h: rect.height,
      },
      own: {
        w: width,
        h: Number.parseFloat(style.height) || 0,
      },
      scale: devicePixelRatio,
      whole:
        rect.left >= -0.5 &&
        rect.top >= -0.5 &&
        rect.right <= windowWidth() + 0.5 &&
        rect.bottom <= windowHeight() + 0.5,
      view: `the stage's drawing at 1:1 in a ${windowWidth()}×${windowHeight()} window`,
    };
  }

  /** The parts of the drawing posed at `key` as Compare matches them (diff.ts), for the hub's picture of a state compared with; null when it isn't posed there. */
  function parts(key: string): PartRead[] | null {
    return posed?.key === key
      ? partsRead(drawing, frame, Number(frame.style.zoom) || 1)
      : null;
  }

  /** The guides on over the drawing posed at `key`, for its picture, and what they read; null when it isn't posed there. */
  function layout(key: string): LayoutRead | null {
    if (posed?.key !== key) {
      return null;
    }
    showGuides(true, guidesAll);
    return guidesNow();
  }

  /* --- Measuring: one move repeated for the daemon's trace (core stage-measure.ts) --- */

  /** How many times a save loaded the measured section again, swapped or broke a file it draws from. */
  let edits = 0;
  /** The sections a measuring page has loaded once: a load past the first is a save. */
  const shownOnce = new Set<Section>();

  /** The one element `on` names in the drawing or its layers; or why there is not exactly one. */
  function measuredOn(on: MeasureOn): { el: Element } | { refused: string } {
    const matched = new Set(hitsIn(queriesIn(drawing, layersOut), on));
    const [only] = matched;
    if (matched.size === 1 && only) {
      return { el: only };
    }
    if (matched.size === 0) {
      return { refused: measureWords.nothingMatches(on) };
    }
    const { shown: listed } = firstNames([...matched].map(elementSaid));
    return {
      refused: measureWords.severalMatch(
        on,
        listed,
        matched.size - listed.length
      ),
    };
  }

  /**
   * One press on `el` by `user`: `run`, the `userEvent` call a play would
   * make, and `ready`, the hand brought to it before the move's window
   * opens, as a person's comes before they press: onto it for a click with
   * a mouse, its focus in it for words or a key. What getting ready sets
   * off is the start's, not the press's.
   */
  function pressOf(
    user: RealUser,
    move: Exclude<MeasureMove, { by: "play" }>,
    el: Element
  ): Pressing {
    const focusIn = () => {
      if (isA(el, "HTMLElement") || isA(el, "SVGElement")) {
        el.focus({ preventScroll: true });
      }
      return Promise.resolve();
    };
    const presses: Record<MeasurePress, Pressing> = {
      click: { ready: () => user.approach(el), run: () => user.click(el) },
      hover: { ready: null, run: () => user.hover(el) },
      type: { ready: focusIn, run: () => user.type(el, move.text ?? "") },
      key: { ready: focusIn, run: () => user.keyboard(move.key ?? "") },
    };
    return presses[move.by];
  }

  /**
   * The move's motion read as it runs, for the passes that follow: every
   * animation it sets off as a clip (`act`), and the drawing's own changes,
   * which a spring written from script makes where no animation runs; its
   * length is from the press to the later of the two ends. Unsettled when
   * motion still ran as the wait for it ended.
   */
  async function scanned(
    run: () => Promise<void>
  ): Promise<{ length: number; unsettled: boolean }> {
    let last = performance.now();
    const changes = new MutationObserver(() => {
      last = performance.now();
    });
    for (const root of [drawing, ...layersOut()]) {
      changes.observe(root, {
        subtree: true,
        childList: true,
        attributes: true,
        characterData: true,
      });
    }
    const t0 = performance.now();
    try {
      const read = await act(run, false);
      const end = performance.now() + MOTION_MS;
      while (performance.now() - last < QUIET_MS && performance.now() < end) {
        await frameTick();
      }
      return {
        length: Math.round(Math.max(0, ...read.clips.map(clipEnd), last - t0)),
        unsettled: read.cut > 0 || performance.now() - last < QUIET_MS,
      };
    } finally {
      changes.disconnect();
    }
  }

  /**
   * One repeat of a measured move from state `ask.key` (core
   * `MeasureRepeatAsk`): the pointer off the page, the move's start
   * mounted afresh and come to rest, a one-off press's hand brought to its
   * element and come to rest again, then the move made on it in real input
   * (real-input.ts). A `scan` reads its clips and length; every
   * other pass touches no animation, so the trace charges the component
   * alone, and waits `ask.wait` ms and two frames once it has pressed. A
   * `traced` pass stands between the marks the trace is read in.
   */
  function measure(ask: MeasureRepeatAsk): Promise<MeasureRun> {
    return queue(() => measureTurn(ask));
  }

  async function measureTurn(ask: MeasureRepeatAsk): Promise<MeasureRun> {
    if (!realUser) {
      return { refused: measureWords.noInput };
    }
    const [file, story] = ask.key.split("|");
    if (file === undefined || story === undefined) {
      return { refused: `No state ${ask.key} on this page.` };
    }
    const target = resolved({ file, story });
    if ("refused" in target) {
      return target;
    }
    const played =
      ask.move.by === "play" ? movePlay(target) : { start: target, run: null };
    if ("refused" in played) {
      return played;
    }
    // The pointer off the page, so the start mounts unhovered and a hover moves onto it.
    await realUser.away();
    await open(played.start);
    if (fault) {
      return { refused: fault.textContent ?? "" };
    }
    const ready = played.run
      ? { run: played.run, ready: null, on: null }
      : pressReady(realUser, ask.move);
    if ("refused" in ready) {
      return ready;
    }
    return await measuredRun(ready, ask, {
      edits,
      from: played.start.ref.story,
      to: ask.move.by === "play" ? story : null,
      on: ready.on,
      width: measuredAt(played.start.story),
    });
  }

  /** The story `target`'s own play, and the state it starts from: its `from`. */
  function movePlay(
    target: Target
  ): { run: () => Promise<void>; start: Target } | { refused: string } {
    const { story } = target.ref;
    const csf = page.csfOf(moduleOf(target.section, story), story);
    const from = String(
      csf?.from ??
        target.section.mod?.SHEET.stories.find((one) => one.name === story)
          ?.from ??
        ""
    );
    const play = csf?.play;
    if (!(from && play)) {
      return { refused: measureWords.noPlay(story) };
    }
    const start = resolved({ file: target.section.file, story: from });
    return "refused" in start
      ? start
      : { start, run: () => runPlay(play, target) };
  }

  /** A one-off press made ready on the drawing as it stands: its element found, exactly one. */
  function pressReady(
    user: RealUser,
    move: MeasureMove
  ): (Pressing & { on: string }) | { refused: string } {
    if (move.by === "play") {
      return { refused: measureWords.noMove };
    }
    let pressed: ReturnType<typeof measuredOn>;
    try {
      pressed = measuredOn(move.on);
    } catch (error) {
      // A selector the browser can't parse: its own words.
      return { refused: measureWords.threw(String(error), null) };
    }
    if ("refused" in pressed) {
      return pressed;
    }
    const { el } = pressed;
    return { on: elementSaid(el), ...pressOf(user, move, el) };
  }

  /** The move made for `ask`'s pass once it is ready and at rest, answered with `said`; a throw or a play past its limit refused in words. */
  async function measuredRun(
    { ready, run }: Pressing,
    ask: MeasureRepeatAsk,
    said: Omit<Exclude<MeasureRun, { refused: string }>, "length" | "unsettled">
  ): Promise<MeasureRun> {
    try {
      if (ready) {
        await stillPage(ready);
        await restOf(drawing);
      }
      if (ask.pass === "scan") {
        return { ...said, ...(await scanned(run)) };
      }
      await unwatched(run, ask);
      return { ...said, length: 0, unsettled: false };
    } catch (error) {
      if (error instanceof PlayTooLong) {
        return { refused: measureWords.playTooLong(PLAY_MS / 1000) };
      }
      const thrown = pageError(error, page.root, page.base);
      return {
        refused: measureWords.threw(
          thrown.message,
          thrown.file === null
            ? null
            : `${thrown.file}:${thrown.line}:${thrown.column}`
        ),
      };
    }
  }

  /** The move made with nothing of the stage's watching it: between the trace's marks on a traced pass, its wait after. */
  async function unwatched(
    run: () => Promise<void>,
    ask: MeasureRepeatAsk
  ): Promise<void> {
    const had = focusOfPage(drawing.ownerDocument);
    if (ask.pass === "traced") {
      performance.mark(MEASURE_MARKS.start);
    }
    try {
      const play = async () => {
        const ran = await readWithin(PLAY_MS, run);
        if (ran.kind === "unanswered") {
          throw new PlayTooLong();
        }
      };
      await stillPage(() =>
        ask.pass === "traced" ? harnessMarked(play) : play()
      );
      await new Promise((done) => setTimeout(done, ask.wait));
      await frameTick();
      await frameTick();
    } finally {
      if (ask.pass === "traced") {
        performance.mark(MEASURE_MARKS.end);
        // The trace holds them; the page's timeline lets them go.
        performance.clearMarks(MEASURE_MARKS.start);
        performance.clearMarks(MEASURE_MARKS.end);
      }
      giveBack(had);
    }
  }

  /** An element a trace named: as the report names an animation's element, and where it is written. */
  const named = (el: Element) => ({
    element: describe(el),
    source: sourceOf(el, page.root),
  });

  /** Where script forced layout, by its stack (forced.ts). */
  const forcedAt = (stack: Parameters<typeof forcedPlace>[0]) =>
    forcedPlace(stack, page.root, page.base);

  Object.assign(state, {
    stateNamed,
    pose,
    lacks,
    picture,
    settled,
    layout,
    parts,
    measure,
    named,
    forcedAt,
  });

  /* --- The first drawing --------------------------------------------------- */

  /** A page on its own stands at its first states file's first story once that has loaded; a panel's page waits for the panel's reach. */
  function standFirst(section: Section): void {
    const [first] = section.mod?.SHEET.stories ?? [];
    if (framed || reads || live || arrivals > 0 || !first) {
      return;
    }
    const target = resolved({ file: section.file, story: first.name });
    if (!("refused" in target)) {
      page.quietly(queue(() => open(target)));
    }
  }

  // The stage's own page sweeps its files for the report in the rig's page (runtime.ts, rig.ts); a page opened to measure a move sweeps them into the drawing's own page, where the move plays, reading nothing (`shown`); a page a person uses loads them to draw.
  const measuring = measuredBy?.(page) ?? null;
  if (measuring) {
    page.quietly(measuring.sweep());
  } else if (!reads) {
    page.quietly(
      (async () => {
        for (const file of state.sweeps) {
          const section = page.sectionOf(file);
          if (section) {
            await page.loadSection(section);
          }
        }
      })()
    );
  }

  page.serve({
    bodies: () =>
      live
        ? [
            {
              body: drawing,
              mounted: live.mounted,
              written: page.ownArgsOf(live.section, live.story.name),
            },
          ]
        : [],
    overridden: (section, story) => {
      const now = live;
      if (now && now.section === section && now.story.name === story) {
        page.quietly(
          queue(async () => {
            const target = resolved(now.ref);
            if (!("refused" in target) && live) {
              await act(() => setArgs(target.args), view.motion === "reduce");
              live = { ...live, ...target };
              laid();
            }
          })
        );
      }
    },
    shown: (section) => {
      failedCards.get(section.file)?.remove();
      failedCards.delete(section.file);
      // A measuring page reads nothing for the report and stands nowhere of its own: each load past the first is a save that landed while it measured.
      if (page.measuring) {
        if (shownOnce.has(section)) {
          edits += 1;
        }
        shownOnce.add(section);
        return;
      }
      const now = live;
      if (now?.section === section) {
        // Its states file edited: the drawing stands at its state, from the module as it reads now.
        const target = resolved(now.ref);
        if (!("refused" in target)) {
          page.quietly(queue(() => open(target, false)));
        }
      }
      standFirst(section);
    },
    // Swapped in place by its framework: the drawing stays mounted; the stage's own page reads it again for the report in the rig's page.
    swapped: () => {
      if (page.measuring) {
        edits += 1;
      }
    },
    failed: (section, failure: SectionFailure) => {
      if (page.measuring) {
        edits += 1;
      }
      failedCards.get(section.file)?.remove();
      const card = page.failedCard(section, failure);
      failedCards.set(section.file, card);
      canvas.prepend(card);
      if (!live) {
        waiting.remove();
      }
      // A save broke the section drawn: the card in its place, never what it drew before the save. Its next draw (`shown`) shows the drawing again.
      if (live?.section === section) {
        clearFault();
        frame.hidden = true;
      }
    },
    threw: (body) => {
      const now = live;
      if (now && body === drawing && now.into.error) {
        faulted(now, now.into.error);
      }
    },
    restyled: () => laid(),
    // An update reads nothing again: Vite sends every page each update the
    // stage's graph takes, whatever page holds its modules (its client
    // fires `vite:afterUpdate` though it applied none), so an edit to any
    // file of the project read every open canvas again. A save of a file a
    // section's frames are drawn from is read again as the section is shown
    // (`cawco:section`) or swapped (host.ts `hotUpdate`, SECTION_SWAPPED).
    // A drawing whose story threw is mounted again: the save that broke it
    // may be fixed by this one, which its framework could not apply to a
    // story its boundary had taken down. One that throws again says so again.
    updated: () => {
      laid();
      const now = live;
      if (fault && now && !failedCards.has(now.section.file)) {
        page.quietly(queue(() => open(now, false)));
      }
    },
    // His view changed (a width, Fit, the scheme): what the drawing shows
    // may stand past the stage now.
    redressed: () => {
      relay();
      inkInView();
    },
    selected: () => undefined,
  });
}

/* --- A Preview's column, and a map card's ------------------------------- */

/** A drawing in a column: its frame and body in its run's width's document, the state it stands at, its live instance, why it threw, and the observer that hears it lay out. */
interface InColumn extends Drawing {
  fault: HTMLElement | null;
  heard: SizeWatch | null;
  /** Its observer has heard it lay out since it last mounted: a frame has laid it out, its own observers' first answers in. */
  laid: boolean;
  live: Live | null;
  target: Target;
}

/**
 * A run of a column's stories drawn at one width, one after another, in
 * one width's document (frame-doc.ts): the stories it draws, in order, by
 * `file|story`, its drawings by the same key, and the cards saying why a
 * states file of it didn't load.
 */
interface ColumnRun {
  /** Its drawings made ready and mounted one at a time: each is mounted on what its own `beforeEach` left. */
  drawing: Promise<void>;
  drawings: Map<string, InColumn>;
  /** What holds its width's document in the column, shown as tall and as wide as its drawings stand. */
  el: HTMLElement;
  failedCards: Map<string, HTMLElement>;
  page: Page;
  stories: { file: string; story: string }[];
  /** The width its stories are drawn at; null: each at its content's, in a desk's viewport. */
  width: number | null;
}

/** What a column is set up from: the page's address and plan. */
export interface ColumnSetup {
  by: "embed" | "map";
  files: readonly string[];
  /** The canvas's name, as its spec names it. */
  name: string | null;
  plans: Record<string, { stories: { name: string; width: number | null }[] }>;
  view: View;
}

/** The args a page's query sets (core stage-build.ts `EMBED_ARGS_PARAM`, JSON of an object); none where it sets none or they don't read. */
function argsAsked(said: string | null): Record<string, unknown> | undefined {
  if (!said) {
    return;
  }
  try {
    const read: unknown = JSON.parse(said);
    return isRecord(read) ? read : undefined;
  } catch {
    // Args that don't read set none.
  }
}

/** Where a map card's column stands from the card's corner. */
const CARD_INSET = { x: 24, y: 16 };
/** A map card's least zoom. */
const CARD_ZOOM_MIN = 0.1;

/**
 * A decision page's Preview (`by=embed`) and a map's card (`by=map`): each
 * story the page names (a Preview's `story`s, in the order it names them;
 * a card's every one) drawn as the stage draws its one state, a drawing,
 * one under another in a column, each at its own width (or the one the
 * view names), at rest, 1 CSS px per px. Each run of stories at one width
 * draws in one width's document (`open`, frame-doc.ts), its stories one
 * under another in it, its viewport as wide as that width and as tall as
 * its screen or its drawings, whichever is taller. A Preview's column
 * stands in the page's own flow and tells the page holding it its shape
 * (embed.ts); a card's is fitted to the card by one transform. Neither
 * reads anything for the report: that is the stage's own page's (rig.ts).
 */
export function bootColumn(
  open: (holder: Element, title: string) => Page,
  setup: ColumnSetup
): void {
  const { view } = setup;
  const embed = setup.by === "embed";
  const query = new URLSearchParams(location.search);
  const named = [...new Set(query.getAll("story"))];
  /** The args a direction sets over every story it draws (core stage-build.ts `EMBED_ARGS_PARAM`), as the graph draws a direction; none where it sets none. */
  const args = argsAsked(query.get(EMBED_ARGS_PARAM));
  document.documentElement.classList.add(
    "cawco-column-page",
    embed ? "cawco-embed" : "cawco-map"
  );
  const canvas = canvasOf();
  const column = document.createElement("div");
  column.className = "cawco-column";
  const firstName = setup.files[0] ?? "the component";
  const waiting = waitingFor(firstName);
  column.append(waiting);
  canvas.append(column);

  /** Whether name `name` (`Story`, or `file:Story` naming its states file) names `story` of states file `file`. */
  const names = (name: string, file: string, story: string): boolean => {
    const ref = storyRefOf(name);
    return ref.story === story && (ref.file === undefined || ref.file === file);
  };

  /** The stories of states file `file` (`all`) the page draws: a Preview's the ones it names, in its order; a card's every one, in its file's. */
  const toDraw = <One extends { name: string }>(
    file: string,
    all: readonly One[]
  ): One[] =>
    named.length === 0
      ? [...all]
      : named.flatMap((name) =>
          all.filter((one) => names(name, file, one.name))
        );

  /** The width a story of the plan is drawn at: the one the view names, else its own; null for none. */
  const widthAt = (own: number | null): number | null =>
    view.widths?.[0] ?? own;

  /** The column's runs: its stories in order, each run of one width drawing in a width's document of its own. */
  const runs: ColumnRun[] = [];
  for (const file of setup.files) {
    for (const story of toDraw(file, setup.plans[file]?.stories ?? [])) {
      const width = widthAt(story.width);
      const last = runs.at(-1);
      if (last && last.width === width) {
        last.stories.push({ file, story: story.name });
        continue;
      }
      const el = document.createElement("div");
      el.className = "cawco-column-run";
      column.append(el);
      runs.push({
        el,
        page: open(el, words.drawingFrame),
        width,
        stories: [{ file, story: story.name }],
        drawing: Promise.resolve(),
        drawings: new Map(),
        failedCards: new Map(),
      });
    }
  }
  const drawn = () => runs.flatMap((run) => [...run.drawings.values()]);
  /** Every section a run draws from, as each run's page holds it. */
  const sectionsOf = (run: ColumnRun): Section[] =>
    run.page.sections.filter((section) =>
      run.stories.some((one) => one.file === section.file)
    );

  const scheme = (): Column["scheme"] =>
    view.scheme === "both" ? "light" : view.scheme;
  const columnOf = (run: ColumnRun): Column => ({
    interaction: "rest",
    scheme: scheme(),
    width: run.width ?? "own",
  });

  /** A drawing dressed as it stands: its scheme, its width, its marks. */
  function dress(run: ColumnRun, one: InColumn): void {
    run.page.dressBody(
      one.body,
      columnOf(run),
      one.target.story,
      run.page.fills(one.target.section, one.target.story.name)
    );
    markDrawing(one.body, one.target, scheme(), run.width);
  }

  /** A run's width's document as wide as its width and as tall as its screen or its drawings; its holder in the column as tall and as wide as its drawings stand. */
  function sized(run: ColumnRun): void {
    const holder = run.page.frame?.holder;
    if (!holder) {
      return;
    }
    const across = run.width ?? FORMS.desk;
    const tall = holder.offsetHeight;
    run.page.sizeFrame(across, Math.max(screenHeight(across), tall));
    run.el.style.blockSize = `${tall}px`;
    run.el.style.inlineSize = `${holder.offsetWidth}px`;
  }

  /** Each run's frame callback asked for that sizes it ({@link sized}). */
  const sizing = new WeakMap<ColumnRun, number>();
  /** A run sized in the next frame's callbacks: an observer's delivery that resized its frame held the frame's own back ("ResizeObserver loop completed with undelivered notifications"). */
  const sizeSoon = (run: ColumnRun) => {
    cancelAnimationFrame(sizing.get(run) ?? 0);
    sizing.set(
      run,
      requestAnimationFrame(() => sized(run))
    );
  };

  /** A drawing's story mounted afresh, heard as it lays out once its own effects have run. */
  function draw(run: ColumnRun, one: InColumn): void {
    one.heard?.disconnect();
    one.heard = null;
    one.laid = false;
    one.fault?.remove();
    one.fault = null;
    run.drawing = run.drawing
      .then(() => drawNow(run, one))
      .catch(run.page.heard);
  }

  /** {@link draw}, in its turn; nothing for a drawing taken down since. */
  async function drawNow(run: ColumnRun, one: InColumn): Promise<void> {
    const stands = () => [...run.drawings.values()].includes(one);
    if (!stands()) {
      return;
    }
    const asked = one.target;
    const made = await readyTarget(run.page, asked, one.live);
    if (!stands()) {
      await made.ready.cleanup();
      await made.ready.release();
      return;
    }
    // A target set since has a draw of its own waiting.
    if (one.target === asked) {
      one.target = made.target;
    }
    one.live = mountDrawing(run.page, one, made, one.live, () =>
      dress(run, one)
    );
    const { live } = one;
    if (live.into.error) {
      faulted(run, one, live.into.error);
      return;
    }
    // A story with a width and no height of its own drawn as tall as its screen, as it fills a window.
    if (run.page.fillsScreen(one.target.section, one.target.story, one.body)) {
      dress(run, one);
    }
    sized(run);
    changed();
    // The component's own observers are made in its effects, which its framework runs in a microtask after the mount: this one is made after them, so it hears what their answers lay out.
    queueMicrotask(() => {
      if (one.live === live && !one.fault) {
        one.heard = new SizeWatch(() => laidOut(run, one));
        one.heard.observe(one.body);
        // Its frame too: a crop that finds its element (ink.ts `holdCrop`) cuts the frame, never the body.
        one.heard.observe(one.frame);
      }
    });
  }

  /** A drawing taken down. */
  function undraw(one: InColumn): void {
    one.heard?.disconnect();
    layerHolds.get(one.body)?.release();
    layerHolds.delete(one.body);
    one.live?.mounted?.unmount();
    one.fault?.remove();
    one.frame.remove();
  }

  /** The story threw as it mounted: the error formula in its drawing's place, its own Try again. */
  function faulted(run: ColumnRun, one: InColumn, error: PageError): void {
    one.heard?.disconnect();
    one.heard = null;
    one.frame.hidden = true;
    one.body.dataset.cawcoState = "failed";
    const card = faultCard(run.page, one.target, error, () => {
      const target = resolveState(run.page, one.target.ref);
      if (!("refused" in target)) {
        one.target = target;
        draw(run, one);
        changed();
      }
    });
    // In the page beside its run: the page's own style draws it.
    run.el.before(card);
    one.fault = card;
    changed();
  }

  /** A drawing laid out anew: whether it drew, its error if its framework said one since, and the column's shape read again. */
  function laidOut(run: ColumnRun, one: InColumn): void {
    const error = one.live?.into.error;
    if (error) {
      faulted(run, one, error);
      return;
    }
    one.body.dataset.cawcoState = drew(one.body) ? "drawn" : "empty";
    one.laid = true;
    sizeSoon(run);
    changed();
  }

  /**
   * Each picture's address as its load or error was heard: a picture has
   * arrived once its event has run, never when it says it is `complete` (a
   * broken one is complete before its error's handler runs, and what that
   * handler draws, ReportOutputs' failed thumbnail, laid out a frame after
   * the shape was said).
   */
  const pictured = new WeakMap<HTMLImageElement, string>();
  const heardPicture = (event: Event) => {
    if (isA(event.target, "HTMLImageElement")) {
      pictured.set(event.target, event.target.src);
    }
  };
  /** The width's documents the column draws in, each once it is open. */
  const docs = () =>
    runs.flatMap((run) => (run.page.frame ? [run.page.frame.doc] : []));

  /** A Preview's shape, told the page holding it; a card's column, fitted. */
  const teller = embed
    ? tellHolder({
        el: column,
        docs,
        ready: () =>
          runs.every((run) =>
            sectionsOf(run).every((one) => one.loaded || one.failure)
          ) && drawn().every((one) => one.laid || one.fault),
        failure: embedFailure,
        arriving: () => [
          ...docs()
            .flatMap((doc) => doc.getAnimations())
            .filter(
              (one) =>
                arriving(one) &&
                isA(one.effect, "KeyframeEffect") &&
                !!one.effect.target &&
                drawn().some((each) =>
                  each.body.contains((one.effect as KeyframeEffect).target)
                )
            )
            .map((one) => one.finished),
          // A lazy picture loads only once its frame is laid out at its height, which waits on this: never waited for.
          ...drawn()
            .flatMap((one) => [...one.body.querySelectorAll("img")])
            .filter(
              (img) =>
                img.loading !== "lazy" &&
                !!img.getAttribute("src") &&
                pictured.get(img) !== img.src
            )
            .map(
              (img) =>
                new Promise((done) => {
                  img.addEventListener("load", done, { once: true });
                  img.addEventListener("error", done, { once: true });
                })
            ),
        ],
        stories: () => [
          ...new Set(drawn().map((one) => one.target.story.name)),
        ],
        uncut: () =>
          drawn().flatMap((one) => {
            const { crop, name } = one.target.story;
            return crop && !one.fault && !cropHeld(one.body)
              ? [{ selector: crop.selector, story: name }]
              : [];
          }),
        // Each drawing as wide as what it draws (ink.ts `drawnWidth`), up to its width.
        width: () => {
          const widths = runs.flatMap((run) =>
            run.width === null
              ? []
              : [...run.drawings.values()].map((one) =>
                  inkDrawnWidth(one.body, layersOf(one.body))
                )
          );
          return widths.length > 0 ? Math.max(...widths) : null;
        },
      })
    : null;
  const changed = () => (teller ? teller.changed() : fit());

  /** How much a map card's column is scaled to fit the card; 1 for a Preview. */
  let zoom = 1;
  /** A map card's column zoomed to the card's width, never past 1. */
  function fit(): void {
    const box = canvas.getBoundingClientRect();
    const width = column.scrollWidth || box.width;
    zoom = Math.max(
      CARD_ZOOM_MIN,
      Math.min(1, (box.width - 2 * CARD_INSET.x) / width)
    );
    column.style.transform = `translate(${CARD_INSET.x}px, ${CARD_INSET.y}px) scale(${zoom})`;
  }

  /**
   * Why a Preview can't draw what it names, in plain words; null while it
   * draws: a story of it that threw as it mounted, or, with no story of it
   * drawn, a states file that didn't load (its card's line).
   */
  function embedFailure(): string | null {
    const all = drawn();
    const threw = all.find((one) => one.live?.into.error);
    const error = threw?.live?.into.error;
    if (threw && error) {
      const first = error.message.split("\n")[0]?.trim() ?? "";
      const said = quote(first);
      return `its story ${threw.target.story.name} threw as it mounted${said ? `: ${said}` : "."}`;
    }
    const failedOne = runs.flatMap(sectionsOf).find((one) => one.failure);
    if (all.length === 0 && failedOne?.failure) {
      return words.sectionFailed[failedOne.failure.kind](failedOne.name);
    }
    if (all.length === 0 && runs.length === 0 && named.length > 0) {
      return words.storiesMissing(setup.name ?? "This canvas", named);
    }
    return null;
  }

  /**
   * A Preview's named stories that no states file holds, said once in the
   * column's own place: a story is the canvas's, from whichever states
   * file holds it, as the stage's plan of each file names them.
   */
  if (embed) {
    const missing = named.filter(
      (name) =>
        !setup.files.some((file) =>
          (setup.plans[file]?.stories ?? []).some((story) =>
            names(name, file, story.name)
          )
        )
    );
    if (missing.length > 0) {
      const line = document.createElement("p");
      line.className = "cawco-section-failed-line cawco-ui";
      line.setAttribute("role", "alert");
      line.textContent = words.storiesMissing(
        setup.name ?? "This canvas",
        missing
      );
      column.prepend(line);
    }
  }

  /** Story `story` of `section` drawn afresh in `run`, in place of what stood for it; none where its module holds no such story. */
  function redraw(run: ColumnRun, section: Section, story: string): void {
    const opened = run.page.frame;
    const key = `${section.file}|${story}`;
    const was = run.drawings.get(key);
    if (was) {
      undraw(was);
      run.drawings.delete(key);
    }
    if (!(
      opened && section.mod?.SHEET.stories.some((each) => each.name === story)
    )) {
      return;
    }
    const target = resolveState(run.page, {
      file: section.file,
      story,
      ...(args ? { args } : {}),
    });
    if ("refused" in target) {
      return;
    }
    const cut = opened.doc.createElement("div");
    cut.className = "cawco-column-frame";
    const body = opened.doc.createElement("div");
    body.className = "cawco-frame-body cawco-stage-drawing";
    body.toggleAttribute("data-stage-drawing", true);
    cut.append(body);
    const drawing: InColumn = {
      frame: cut,
      body,
      target,
      live: null,
      fault: null,
      heard: null,
      laid: false,
    };
    run.drawings.set(key, drawing);
    draw(run, drawing);
  }

  /** A run's states file's stories drawn from its module, whatever stood of the last one taken down. */
  function shown(run: ColumnRun, section: Section): void {
    const opened = run.page.frame;
    if (!opened) {
      return;
    }
    run.failedCards.get(section.file)?.remove();
    run.failedCards.delete(section.file);
    waiting.remove();
    teller?.mounted();
    // Its drawings stand one under another as the column's do.
    opened.holder.style.rowGap = getComputedStyle(column).rowGap;
    for (const { file, story } of run.stories) {
      if (file === section.file) {
        redraw(run, section, story);
      }
    }
    // In the column's order: each drawing of the run where its story stands in it.
    for (const { file, story } of run.stories) {
      const drawing = run.drawings.get(`${file}|${story}`);
      if (drawing) {
        opened.holder.append(drawing.frame);
      }
    }
    sized(run);
    changed();
  }

  /** A run's states file whose module didn't load says so in its own place, its error and where it threw under Show details. */
  function failed(
    run: ColumnRun,
    section: Section,
    failure: SectionFailure
  ): void {
    for (const [key, one] of run.drawings) {
      if (one.target.section === section) {
        undraw(one);
        run.drawings.delete(key);
      }
    }
    run.failedCards.get(section.file)?.remove();
    const card = run.page.failedCard(section, failure);
    run.failedCards.set(section.file, card);
    run.el.before(card);
    waiting.remove();
    changed();
  }

  if (!embed) {
    new ResizeObserver(() => fit()).observe(canvas);
  }

  for (const run of runs) {
    const { page } = run;
    page.ready.then(
      ({ doc, holder }) => {
        for (const type of ["load", "error"] as const) {
          doc.addEventListener(type, heardPicture, true);
        }
        teller?.watch(doc);
        // Its drawings laid out anew: the run's room follows them.
        new SizeWatch(() => sizeSoon(run)).observe(holder);
      },
      () => undefined
    );
    page.serve({
      bodies: () =>
        [...run.drawings.values()].flatMap((one) =>
          one.live
            ? [
                {
                  body: one.body,
                  mounted: one.live.mounted,
                  written: page.ownArgsOf(
                    one.target.section,
                    one.target.story.name
                  ),
                },
              ]
            : []
        ),
      overridden: (section, story) => {
        const one = run.drawings.get(`${section.file}|${story}`);
        const target = one ? resolveState(page, one.target.ref) : null;
        if (one && target && !("refused" in target)) {
          one.target = target;
          draw(run, one);
        }
      },
      shown: (section) => shown(run, section),
      // Each drawing is swapped in place by its framework, and its frames are read off the drawings as they stand.
      swapped: () => undefined,
      failed: (section, failure) => failed(run, section, failure),
      threw: (body) => {
        const one = [...run.drawings.values()].find(
          (each) => each.body === body
        );
        if (one && !one.fault) {
          laidOut(run, one);
        }
      },
      restyled: () => undefined,
      // A drawing whose story threw is mounted again, as the stage's own is.
      updated: () => {
        for (const one of run.drawings.values()) {
          if (one.fault) {
            const target = resolveState(page, one.target.ref);
            if (!("refused" in target)) {
              one.target = target;
              draw(run, one);
            }
          }
        }
      },
      redressed: () => {
        for (const one of run.drawings.values()) {
          dress(run, one);
        }
      },
      selected: () => undefined,
    });
  }

  // Every run's states files in order.
  const loads = (async () => {
    for (const run of runs) {
      for (const section of sectionsOf(run)) {
        await run.page.loadSection(section);
      }
    }
  })();
  loads.catch((error: unknown) => runs[0]?.page.heard(error));
  if (runs.length === 0) {
    waiting.remove();
    changed();
  }
}

/** The page's next idle period: what waits on it runs when nothing the person does is waiting, or after {@link IDLE_MOST_MS}. */
const idleTurn = (): Promise<void> =>
  new Promise((resolve) => {
    requestIdleCallback(() => resolve(), { timeout: IDLE_MOST_MS });
  });
