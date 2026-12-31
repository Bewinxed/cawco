/**
 * Tune in the page (core stage-tune.ts; plan v3 §3.1, 3.2, 3.5a, 7): on a
 * design graph's stage and on a preview of a running app alike.
 *
 * A pick is cut into tasks, each its own, the newest pick cancelling an
 * older one between any two:
 * 0. the press: the element chosen, its outline and handles drawn from its
 *    box, before any style read and before the host is asked;
 * 1. the read: the browser's own cascade asked through the probe sheet
 *    (tune-cascade.ts, tune-cascade-read.ts), with no stylesheet changed;
 * 2. the width flag: which values another width sets;
 * 3. the ask: the stage host traces the winners through the hub on this
 *    page's origin;
 * 4. the offers: each scope's sources proven to win (tune-proofs.ts) and
 *    to move the element (tune-outside.ts), what a removal falls back
 *    to, and who each moves, said to the panel.
 * A host's late or failed answer changes the offers; the marks stay.
 *
 * A step is drawn as its declarations set inline with `!important` on each
 * element it moves (tune-draw.ts). After the probe sheet is installed, Tune
 * inserts, edits and deletes no rule and adds or removes no sheet.
 */

import { varOf } from "@cawco/core/css-compare";
import { FLOWS, type Flow, flowOf, isLogicalName } from "@cawco/core/flow";
import {
  isA,
  isShown,
  MutationWatch,
  styleOf,
  viewOf,
  whenGone,
} from "@cawco/core/realm";
import {
  drawnBeside,
  emptyGripStates,
  isRemoveStep,
  longhandOf,
  manualValueOf,
  pageSteps,
  placesIn,
  plannedText,
  planOf,
  planWritesCssValue,
  removedSides,
  removePlanOf,
  sidesInOrder,
  spanAfter,
  spanKeyOf,
  spanLeft,
  stampKey,
  TUNE_CHECKED,
  TUNE_CHECKING,
  TUNE_FIELDS,
  TUNE_GRIP,
  TUNE_PREVIEWED,
  TUNE_PROPERTIES,
  TUNE_READING,
  TUNE_SCOPES,
  TUNE_SELECTED,
  TUNE_SIDES,
  type TuneAsk,
  type TuneBeaten,
  type TuneCall,
  type TuneChange,
  type TuneChecked,
  type TuneChecking,
  type TuneClear,
  type TuneCovers,
  type TuneDeclared,
  type TuneFallback,
  type TuneGives,
  type TuneGripped,
  type TuneHeld,
  type TuneHolder,
  type TuneKeptMessage,
  type TuneLink,
  type TuneMark,
  type TuneMoved,
  type TuneMoves,
  type TuneOffer,
  type TuneOffers,
  type TunePart,
  type TunePreview,
  type TunePreviewed,
  type TuneProperty,
  type TuneReached,
  type TuneReachRule,
  type TuneRead,
  type TuneRefusal,
  type TuneRemoval,
  type TuneRemoveReached,
  type TuneRemoveSpan,
  type TuneRunnerUp,
  type TuneScope,
  type TuneSelect,
  type TuneSelected,
  type TuneSelection,
  type TuneSide,
  type TuneSideFallback,
  type TuneSideValue,
  type TuneSinceAsk,
  type TuneSource,
  type TuneStamp,
  type TuneStep,
  type TuneStepName,
  type TuneTakesAsk,
  type TuneTraced,
  type TuneTracedWinner,
  type TuneUnread,
  type TuneWinner,
  type TuneWriteSaid,
  type TuneWrittenMessage,
  typedPut,
  writesAgain,
} from "@cawco/core/stage-tune";
import {
  type SvelteFrame,
  svelteClasses,
  svelteDue,
  svelteLoc,
  svelteParent,
} from "@cawco/core/svelte-meta";
import { baseOf } from "@cawco/core/tailwind-class";
import {
  type TuneStamperEngine,
  tuneFaceWords,
  tuneWords as words,
} from "@cawco/core/words/tune";
import { deepElementAt, frameWindows } from "./frames";
import { pageHit } from "./own-nodes";
import { TraceRefused, traceTuned } from "./page-hub";
import { reactClasses, reactDrew, reactUntold } from "./react-place";
import {
  givenEither,
  readsStand,
  replacesModule,
  ruled,
  ServerUpdates,
  textStands,
} from "./tune-arrived";
import {
  type Built,
  Cascade,
  type Declaration,
  type Entry,
  flatParent,
  glideRule,
  type Root,
  readsIn,
} from "./tune-cascade";
import {
  GLIDE,
  inheritsLonghand,
  logicalNamesOf,
  physicalOf,
  shorthandsOf,
  shownOf,
} from "./tune-cascade-names";
import {
  type Answer,
  chainOf,
  holdMarks,
  type Link,
  type MarkHold,
  newHold,
  ownSteps,
  payDebts,
  proofSteps,
  type Reached,
  type Read,
  readHeldSteps,
  readImportant,
  readMany,
  readSteps,
  releaseHold,
  rootOf,
  type Setter,
  stands,
  unmarkedSteps,
} from "./tune-cascade-read";
import {
  ancestorClassesOf,
  safeMatch,
  selectorHasClass,
  withoutClass,
} from "./tune-cascade-selectors";
import {
  callsOf,
  callsPast,
  callsWith,
  drawnByOf,
  givenOf,
  ladderOf,
  lineFollowed,
  linesLetGo,
  linesPut,
  lineUntold,
  meantRung,
  nameOf,
  pickRung,
  placesAsked,
  placesDrawn,
  placesDue,
  placesOf,
  placesRead,
  placeWords,
  runtimePlaces,
  STAMP_ATTRIBUTE,
  sameComponent,
  snippetPlaces,
  stampOf,
  unlinedAskedOf,
  usesTold,
  vueRootOf,
  wrapsOf,
  wrapsUntold,
  writerOf,
} from "./tune-choose";
import { type ClassTest, turnedTests } from "./tune-class-text";
import { sameOn } from "./tune-color";
import { declarationsLeaving, longhandsOfName } from "./tune-declared";
import {
  Drawings,
  type DrawnState,
  easesOf,
  type Gliding,
  type NamesRead,
} from "./tune-draw";
import { RulesRead, type ServedNames, servedNow } from "./tune-followed";
import { nextFrame, PageFrames } from "./tune-frames";
import {
  changeJob,
  Given,
  type GivenJob,
  jobMeasures,
  type Measure,
  stepGives,
  throughOf,
} from "./tune-given";
import { Holds } from "./tune-holds";
import { computedWith, roundsOf, type Tried, withInline } from "./tune-inline";
import {
  type AddedClass,
  type ClassPlaces,
  classWins,
  type Doubt,
  isBorne,
  isDoubt,
  UNTOLD,
  type Wins,
} from "./tune-lands";
import { madeSources } from "./tune-made";
import { tuneMarks } from "./tune-marks";
import {
  boxLike,
  computedApart,
  HANDED,
  isAlike,
  MEASURE_STYLE,
  sheetSets,
} from "./tune-outside";
import {
  type KeptChange,
  type KeptCheck,
  type KeptOn,
  keepOwed,
  loadedThrough,
  type Owed,
  partChecks,
  takeOwed,
  type WriteSpan,
  type Written,
  whenLoaded,
} from "./tune-owed";
import {
  type Fallback,
  fallbackOf,
  itWins,
  printedRule,
  selectorClasses,
  setByClass,
  shownSetter,
} from "./tune-proofs";
import {
  drawnAtRest,
  type Handed,
  handedAtRestSteps,
  handedTo,
  measuredAt,
  type RestAsk,
  type RestOf,
  readAtRestSteps,
  type Untracked,
  valuesAtRestSteps,
} from "./tune-rest";
import { unservedSteps } from "./tune-served";
import { type SetBy, setAnew, setBySteps } from "./tune-set-by";
import { atTheirEnd, transitionsOf, untilAtRest } from "./tune-settled";
import {
  CUT,
  finished,
  inTurn,
  nextTask,
  type Steps,
  sizedSteps,
  sliced,
  stepSpent,
} from "./tune-slices";
import {
  aroundOf,
  atPath,
  framePaths,
  itsDocument,
  keepLeft,
  type Left,
  pathOf,
  placesAlone,
  type Stood,
  stoodAt,
  takeLeft,
  wordsOf,
} from "./tune-stood";
import { type Bodies, type Body, bodiesOf } from "./tune-taken";
import { turnedLonghand, turnedSide } from "./tune-turned";

/** What the tuner reaches of the overlay: its word to the panel, whether a node is the overlay's own, and the shadow root its marks are drawn in. */
export interface TuneDeps {
  /** Nothing updates the page for a write (core `TUNE_AS_WRITTEN_DATA`: its server sends a file of the project's as it stands, or renders its templates with no build's dev server), so a keep loads it again. */
  asWritten: boolean;
  own: (node: Node) => boolean;
  post: (type: string, payload: object) => void;
  shadow: ShadowRoot;
  /** A Django, Rails or Laravel page PortBay's stamper placed nothing of (core `TUNE_STAMPER_DATA`): its engine, whose stamper every brief names; null for any other. */
  stamper: TuneStamperEngine | null;
  /** Why the page's dev server runs with no stamp (core `TUNE_UNSTAMPED_DATA`); null where it stamps. */
  unstamped: string | null;
}

const GLIDE_MS = 380;
const GLIDE_PROPS = [
  "padding",
  "margin",
  "gap",
  "border-radius",
  "font-size",
  "line-height",
  "color",
  "background-color",
  "border-width",
  "border-color",
  "outline-width",
  "outline-color",
  "box-shadow",
];
/** The glide's transition: adopted with the probe sheet (tune-cascade.ts), so a drawing adds no sheet. */
const GLIDE_CSS = `[${GLIDE}]{transition:${GLIDE_PROPS.map((prop) => `${prop} var(--duration-slow,320ms) var(--ease-out,cubic-bezier(0.23,1,0.32,1))`).join(",")}!important}@media (prefers-reduced-motion:reduce){[${GLIDE}]{transition:none!important}}`;
/** How long the page waits for word of an update before it reads a kept change all the same (a dev server whose updates it can't hear), and at least before a miss. Ours: a Vite update lands in about a second, a long stylesheet's on a busy machine in several. */
const KEPT_WAIT_MS = 8000;
/** How long the page waits for the agent's edit of a change handed to it before it answers that the element didn't reach the value. Ours: an agent's edit of one class takes a minute or two. */
const AGENT_WAIT_MS = 10 * 60 * 1000;
/** How long after the last update a kept change's elements are read again until each carries the step. Ours: a component's hot update lands within a few frames of its stylesheet's. */
const KEPT_SETTLE_MS = 3000;
/** How often they are read meanwhile. Ours: a few frames. */
const KEPT_READ_MS = 100;
/** How long the page is given to draw an update whose modules have run, ms, where the element looked for doesn't show as it did. Ours: React's refresh draws within a frame or two on a calm machine. */
const REDRAWN_MS = 1000;
/** The longest a written change's check goes unanswered, ms: an update begun and landed ({@link KEPT_WAIT_MS}), an old drawing its update takes out gone (as long again), and the settle after the last update ({@link KEPT_SETTLE_MS}). Past it, the check answers from what it has: a sweep's keeps went unanswered past 25 s on a machine loaded to 250. A change the page hasn't the write of by then is unchecked (`late`). */
const KEPT_ANSWER_MS = 2 * KEPT_WAIT_MS + KEPT_SETTLE_MS;
/** How long after a page's load a check the one before it left reads the elements. Ours: past the stage's first draw. */
const KEPT_RELOAD_MS = 500;
/** How long a document that has loaded is given to draw an element chosen in the one before it, ms. Ours: an app draws its route once its code and its data are in, seconds on a busy machine. */
const RETURN_MS = 10_000;
/** How often it is looked for meanwhile where the document puts nothing in, ms. Ours: a second. */
const RETURN_LOOK_MS = 1000;
/** Every longhand Tune draws, each property's sides': what a write's class is read for where its name moves more than its declarations ({@link startTune}'s `classTextOn`). */
const DRAWN_LONGHANDS = [
  ...new Set(
    TUNE_PROPERTIES.flatMap((property) =>
      (TUNE_SIDES[property] as readonly TuneSide[]).map((side) =>
        longhandOf(property, side)
      )
    )
  ),
];
/** A class attribute a written text opens (`class="`), whose words are its classes. */
const CLASS_ATTRIBUTE = /\b(?:class|className)\s*=/gu;
/** What parts the words of a written class text: space, quotes and braces. */
const CLASS_BREAKS = /[\s"'`{}]+/u;
const SPACES = /\s+/u;

/** A `class:` directive's class, by its place among a tag's attributes. */
const DIRECTIVE_CLASS = /(?:^|\s)class:([^\s=]+)/gu;

/** The class names a write's text puts in a class attribute: each word of a literal it writes in, or of a `class="…"` it adds; or those of its `class:` directives, whose values are code. */
const classesIn = (text: string): string[] =>
  text.startsWith("class:")
    ? [...text.matchAll(DIRECTIVE_CLASS)].map(([, name = ""]) => name)
    : text
        .replace(CLASS_ATTRIBUTE, " ")
        .split(CLASS_BREAKS)
        .filter((name) => name !== "" && !name.includes("="));

/** The classes one change puts on (`added`) and takes off (`removed`) each element it lands on (`carries`). */
interface Classes {
  added: string[];
  carries: readonly Element[];
  removed: string[];
}
/** The classes a write puts on and takes off each element it lands on, and the changes, by their place, that do. */
type Classed = Map<
  Element,
  {
    added: Set<string>;
    by: Set<number>;
    /** The classes a merge drops for those added, each with the properties it sets. */
    dropped: Map<string, readonly string[]>;
    removed: Set<string>;
  }
>;
/** What a write's classes move by their names on each element read: the longhands that differ, with what they compute, and the changes, by their place, whose classes stand on it or on one holding it. */
type Named = Map<
  Element,
  { by: ReadonlySet<number>; declarations: [string, string][] }
>;
/** What a merger of the project's drops for a class written: the classes each list it lands on loses, by the list's text and the step's token (the empty one for a value typed by hand), and the properties each of them sets. */
interface Drops {
  by: ReadonlyMap<string, Readonly<Record<string, readonly string[]>>>;
  /** The class each list keeps in place of the one written, by the same. */
  over: ReadonlyMap<string, Readonly<Record<string, string>>>;
  sets: Readonly<Record<string, readonly string[]>>;
}
const NO_DROPS: Drops = { by: new Map(), over: new Map(), sets: {} };
/** What a rule tests by another name than an attribute's (`:disabled`, `:open`, `:dir()`), with an element's class and id. */
const STATE_ATTRIBUTES = [
  "class",
  "id",
  "checked",
  "contenteditable",
  "dir",
  "disabled",
  "hidden",
  "href",
  "lang",
  "open",
  "readonly",
  "required",
];
/** What the page's rules whose class tests a write turns may move ({@link movesOf}). */
interface TestsMove {
  longhands: readonly string[];
  /** Matches every element one of those rules, or one reading a variable they set, gives a longhand. */
  selector: string;
  /** Whether what they give is passed on: every element inside one of those may move too. */
  wide: boolean;
}
/** An element whose class attribute's text a write changes past a test of the page's: the text before and after, the changes that change it, and what the rules that turn may move. */
interface Turned {
  after: string;
  before: string | null;
  by: ReadonlySet<number>;
  el: Element;
  moves: TestsMove;
}

/** A class attribute's text once `added` stand in it and `removed` don't. */
const classTextAfter = (
  before: string,
  added: readonly string[],
  removed: readonly string[]
): string => {
  const kept = before
    .split(SPACES)
    .filter((name) => name !== "" && !removed.includes(name));
  return [...kept, ...added.filter((name) => !kept.includes(name))].join(" ");
};
/** Elements that hold a page's code, not its content: a rule for every element reaches them, and none of them is a box a count names. */
const CODE_ELEMENTS: ReadonlySet<string> = new Set(["script", "style"]);
/** A declared margin or padding the browser resolves from the layout: `auto`, or a percentage of its box. */
const LAYOUT_RESOLVED = /\bauto\b|%/u;
/** The fallbacks an anchored layer tries for its place, each a `@position-try` that may give it other margins ({@link Gate.around}). */
const TRIES = "position-try-fallbacks";
/** A layer with no fallbacks to try. */
const NO_TRIES = /^\s*(?:none)?\s*$/u;
/** Whether the browser places `el` by one of several fallbacks. */
const triesPlaces = (el: Element): boolean =>
  !NO_TRIES.test(styleOf(el).getPropertyValue(TRIES));
/** A value that is its parent's. */
const INHERITS = /^\s*inherit\b/u;
/** Whether a declared `value` is another element's to say: its parent's, or, for one the layout resolves (`laidOut`), a box's round it. */
const followsAnother = (value: string, laidOut: boolean): boolean =>
  INHERITS.test(value) || (laidOut && LAYOUT_RESOLVED.test(value));
/** How far a pointer may move between going down and up and still press, px. Ours: a finger's wobble on a tap, under a drag's start. */
const PRESS_SLOP = 10;
/** How soon a press in the same place counts as the previous one's second, ms. Ours: the platforms' double-click interval. */
const PRESS_AGAIN_MS = 500;
/** How long the page's sheets stand still after a change before their probe sheet is built again, ms. Ours: a Vite update lands its sheets within a frame or two. */
const SETTLE_MS = 120;
/** How long a pick or a step waits for the page's sheets to stand still before it says they don't, ms. Ours: a dev page takes its sheets in for seconds as it loads or an update lands, longer on a loaded machine; one that writes a sheet on every frame never stops. */
const READY_MS = 30_000;
/**
 * How many elements of a gate's reach and their chains are marked, or let
 * go, a turn (3.5a.1), restyled in one frame of the page's: WebKit's
 * restyle of a mark is about 0.5 ms (the dashboard's context menu at every
 * use, 79 to 89 elements marked and read in 41 to 47 ms), so a frame of
 * them takes about 12.
 */
const GATE_MARKS = 24;
/** How many elements of a gate's reach are read together (3.5a.1): what each round of their read puts on them is restyled in one frame of the page's, about 1 ms an element in WebKit. */
const GATE_ELEMENTS = 16;
/** How many times a gate reads the chosen element for what a Remove leaves, where the page moves it as it is read, before the Remove is the agent's. Ours: each waits out what runs on it. */
const CHOSEN_READS = 3;
/** How many elements inside the ones a change is drawn on are read at rest a step. */
const INSIDE_ELEMENTS = 200;
/** Values read on measure nodes between two places to cut a task: each batch one recalculation. Ours: an unstamped page of this dashboard names 400 steps, and a batch of 16 after the box's own step made a 12.7 ms task in WebKit with 400 rows more. */
const MEASURE_BATCH = 8;

const KEBAB = /-([a-z])/gu;
const IMPORTANT = /!\s*important/u;
const LEADING_SLASHES = /^\/+/u;

/** An element as a holder of a value it hands down (core stage-tune `TuneHolder`); null where it carries no stamp. */
const holderOf = (el: Element): TuneHolder | null => {
  const stamp = stampOf(el);
  return stamp
    ? {
        stamp,
        calls: callsOf(el),
        given: givenOf(el),
        wraps: wrapsOf(el),
        classes: [...el.classList],
        name: nameOf(el),
      }
    : null;
};

/**
 * Every document the tuner reaches: this one, and each same-origin frame's
 * in it at any depth (frames.ts). On a design graph each width's stories
 * draw in a document of their own (the stage host's canvas frame-doc.ts),
 * while this overlay runs in the canvas page above them.
 */
let documentsKept: Document[] | null = null;
const documents = (): Document[] => {
  if (!documentsKept) {
    documentsKept = [
      document,
      ...frameWindows(document).map((view) => view.document),
    ];
    // Kept for the task that asked: a frame added after it is met by the next.
    queueMicrotask(() => {
      documentsKept = null;
    });
  }
  return documentsKept;
};

/** The drawing an element stands in on a design graph (its story's body), else its document's root. */
const frameOf = (el: Element): Element =>
  el.closest("[data-cawco-story]") ?? el.ownerDocument.documentElement;

/** Every document's elements `selector` matches; throws for one this browser won't query. */
const matching = (selector: string): Element[] => {
  const had = reachPass?.matched.get(selector);
  if (had) {
    return had;
  }
  const found = documents().flatMap((doc) => [
    ...doc.querySelectorAll(selector),
  ]);
  reachPass?.matched.set(selector, found);
  return found;
};

/** The elements of `frame` a page rule's selector matches; none for one this browser won't query. */
const matchesIn = (frame: Element, selector: string): Element[] => {
  try {
    return [...frame.querySelectorAll(selector)];
  } catch {
    return [];
  }
};

/** The width an element is drawn at: its own window's, which its media queries answer. */
const widthOf = (el: Element): number => viewOf(el).innerWidth;

/** A refusal the page itself makes. */
const refusalOf = (code: string, said: string): TuneRefusal => ({
  code,
  words: said,
  offers: ["pin"],
  pin: "",
});

/** A setter's value as declared. */
const valueOfSetter = (setter: Setter): string =>
  setter.kind === "rule" ? setter.declaration.value : setter.value;

/**
 * Where a link's rule is set by a class an ancestor carries: its selector
 * names the class before a child or descendant combinator, and the element
 * the rule styles carries none of the selector's classes
 * (`:where(.space-y-4 > :not(:last-child))` on a child of the
 * `space-y-4`). The nearest ancestor that carries one of them; null
 * otherwise.
 */
function bearerOf(link: Link): Element | null {
  const { setter, holder } = link;
  if (!(setter?.kind === "rule" && holder)) {
    return null;
  }
  const { whole } = setter.declaration.entry;
  if ([...holder.classList].some((one) => selectorHasClass(whole, one))) {
    return null;
  }
  const names = ancestorClassesOf(whole);
  for (
    let at = holder.parentElement;
    at && names.length > 0;
    at = at.parentElement
  ) {
    if (names.some((name) => at?.classList.contains(name))) {
      return at;
    }
  }
  return null;
}

/**
 * Why the element whose class sets a part ({@link bearerOf}) can't be
 * named: no place names it (React's fiber of it kept from code hot-updated
 * since). Asked without it, the host would read the class at the element's
 * own line, where it isn't. Null where no ancestor's class sets it, or a
 * place names the one that does.
 */
const unplacedBearer = (part: ChosenPart): string | null => {
  for (const link of part.answer.links) {
    const bearer = bearerOf(link);
    if (bearer && !stampOf(bearer)) {
      return reactUntold(bearer) === "changed"
        ? words.bearerOld(bearer.localName)
        : words.bearerUnplaced(bearer.localName);
    }
  }
  return null;
};

/** A link as the host reads a declaration (core stage-tune `TuneDeclared`). */
function declaredOf(link: Link): TuneDeclared {
  const { setter } = link;
  // The classes the selector names on the element whose class sets it: the ancestor that carries them, else the one it styles.
  const holder = bearerOf(link) ?? link.holder;
  if (!setter) {
    return { kind: "default" };
  }
  if (setter.kind === "inline") {
    return { kind: "inline", property: setter.declared, text: setter.value };
  }
  const { declaration } = setter;
  const { entry } = declaration;
  const top = entry.nested[0] ?? entry.selector;
  return {
    kind: "rule",
    sheet: entry.sheet,
    selector: entry.selector,
    nested: entry.nested,
    conditions: entry.conditions,
    property: declaration.declared,
    text: declaration.value,
    important: declaration.important,
    classes: holder
      ? [...holder.classList].filter(
          (one) =>
            selectorHasClass(top, one) || selectorHasClass(entry.selector, one)
        )
      : [],
  };
}

/** A setter's identity: its rule's number and the name it is written under, the inline style's, or none. */
const setterKey = (setter: Setter | null): string => {
  if (!setter) {
    return "none";
  }
  return setter.kind === "inline"
    ? `inline:${setter.declared}`
    : `${setter.declaration.entry.number}:${setter.declaration.declared}`;
};

/** An element's identity, for grouping the sides one declaration sets. */
const identities = new WeakMap<object, number>();
let identity = 0;
const idOf = (one: object): number => {
  let id = identities.get(one);
  if (id === undefined) {
    identity += 1;
    id = identity;
    identities.set(one, id);
  }
  return id;
};

/** What sets a part, as one key: the first link's holder and setter, or why it can't be read. */
const answerKey = (answer: Answer): string => {
  if (answer.kind === "unseen") {
    return `unseen:${answer.reason}`;
  }
  const [first] = answer.links;
  return first
    ? `${first.holder ? idOf(first.holder) : 0}:${setterKey(first.setter)}`
    : "none";
};

/** Which longhands an animation or a transition holds on `el` now: their values are the animation's until it ends. */
function animatedOn(el: Element): Set<string> {
  const out = new Set<string>();
  for (const one of el.getAnimations()) {
    if (one.playState !== "running") {
      continue;
    }
    if (isA(one, "CSSTransition")) {
      out.add(one.transitionProperty);
      continue;
    }
    const effect = one.effect as KeyframeEffect | null;
    for (const frame of effect?.getKeyframes() ?? []) {
      for (const key of Object.keys(frame)) {
        out.add(key.replace(/[A-Z]/gu, (c) => `-${c.toLowerCase()}`));
      }
    }
  }
  return out;
}

const heldBy = (animated: ReadonlySet<string>, longhand: string): boolean =>
  [...animated].some(
    (one) =>
      one === longhand ||
      one === "all" ||
      longhand.startsWith(`${one}-`) ||
      shorthandsOf(longhand).includes(one) ||
      one.replace(KEBAB, (_, c: string) => c.toUpperCase()) === longhand
  );

/** What each `[el, longhand]` settles at, as the element computes it (tune-settled.ts): where a running transition of it ends (the glide eases a drawing in, so the computed value starts at the old one), else what it computes now. */
const settledMany = (asks: readonly (readonly [Element, string])[]): string[] =>
  atTheirEnd(
    asks.flatMap(([el, longhand]) => transitionsOf(el, new Set([longhand]))),
    () => asks.map(([el, longhand]) => shownOf(styleOf(el), longhand))
  );

/** Where a running transition of `longhand` on `el` ends, as the element computes it ({@link settledMany}); null where none runs. */
const transitionEnd = (el: Element, longhand: string): string | null =>
  transitionsOf(el, new Set([longhand])).length > 0
    ? (settledMany([[el, longhand]])[0] ?? null)
    : null;

/**
 * The value the chosen element settles at for `part`: where a transition
 * on what gives it ends, else what that computes now. What gives an
 * inherited part is the nearest element up that the change is `drawn` on,
 * else the part's holder: the element follows it frame by frame, and one
 * that eases the value itself (a button's words with `transition-colors`)
 * starts over at each, so its own transition ends at a value passed
 * through, never at the one arrived at.
 */
function settledPart(
  el: Element,
  part: ChosenPart,
  drawn: (at: Element) => boolean
): string {
  const holder = part.answer.links[0]?.holder ?? null;
  const gives =
    holder && holder !== el ? (walkedOf(el, part).find(drawn) ?? holder) : el;
  return (
    transitionEnd(gives, part.longhand) ??
    shownOf(styleOf(gives), part.longhand)
  );
}

/* --- Steps where the element resolves them ---------------------------- */

/** The longhand a step of a property is measured on. */
const MEASURED: Partial<Record<TuneProperty, string>> = {
  radius: "border-top-left-radius",
  gap: "column-gap",
  "background-color": "background-color",
  "border-width": "border-top-width",
  "border-color": "border-top-color",
  "outline-width": "outline-width",
  "outline-color": "outline-color",
  "box-shadow": "box-shadow",
};

/** A sentinel no token's value is: a child that computes it read the token as invalid. */
const SENTINEL = { "font-size": "1.234px", color: "rgb(1, 2, 3)" } as const;

/** A shadow's text on its measure node: a token that says `none` computes what one that is no shadow does. */
const SHADOW_TEXT = "--cawco-shadow";

type MeasureKind = "color" | "font" | "length" | "shadow";

interface ProbeNode {
  child: HTMLElement;
  fallback?: HTMLElement;
  kind: MeasureKind;
  longhand: string;
}

const measureKindOf = (property: TuneProperty): MeasureKind => {
  if (
    property === "color" ||
    property === "background-color" ||
    property === "border-color" ||
    property === "outline-color"
  ) {
    return "color";
  }
  if (property === "font-size") {
    return "font";
  }
  return property === "box-shadow" ? "shadow" : "length";
};

const measureLonghandOf = (
  property: TuneProperty,
  kind: MeasureKind
): string => {
  if (kind === "color") {
    return "color";
  }
  if (kind === "font") {
    return "font-size";
  }
  return MEASURED[property] ?? `${property}-left`;
};

/** What a step's node declares: the value the step carries (a token the page can't resolve, a colour at its class's alpha), else its token's `var()`. */
const measuredText = ({ token, value }: TuneStepName): string =>
  value ?? `var(${token})`;

/** A measure's key: what it declares, for what. One token may carry a value of its own for each property (`red-50` whole as text, at half its alpha as an outline), each a measure of its own. */
const measureKeyOf = (
  kind: MeasureKind,
  longhand: string,
  step: TuneStepName
): string =>
  `${kind}:${kind === "length" ? longhand : ""}:${measuredText(step)}`;

/** A step's measure node ({@link measuredText}). */
function createMeasureProbe(
  wrap: HTMLElement,
  property: TuneProperty,
  kind: MeasureKind,
  longhand: string,
  step: TuneStepName
): ProbeNode {
  const value = measuredText(step);
  const doc = wrap.ownerDocument;
  const child = doc.createElement("cawco-tune-measure");
  child.style.cssText = MEASURE_STYLE;
  if (kind === "color") {
    const holder = doc.createElement("cawco-tune-measure");
    holder.style.setProperty("color", SENTINEL.color, "important");
    child.style.setProperty("color", value);
    holder.append(child);
    wrap.append(holder);
    return { child, kind, longhand };
  }
  if (kind === "font") {
    const holder = doc.createElement("cawco-tune-measure");
    holder.style.setProperty("font-size", SENTINEL["font-size"], "important");
    child.style.setProperty("font", value);
    const fallback = doc.createElement("cawco-tune-measure");
    fallback.style.cssText = MEASURE_STYLE;
    fallback.style.setProperty("font-size", value);
    holder.append(child, fallback);
    wrap.append(holder);
    return { child, fallback, kind, longhand };
  }
  if (property === "border-width") {
    child.style.setProperty("border-top-style", "solid", "important");
  } else if (property === "outline-width") {
    child.style.setProperty("outline-style", "solid", "important");
  } else if (property === "gap") {
    child.style.setProperty("display", "flex", "important");
  }
  child.style.setProperty(longhand, value);
  if (kind === "shadow") {
    child.style.setProperty(SHADOW_TEXT, value);
  }
  wrap.append(child);
  return { child, kind, longhand };
}

/** What a step's node computes; empty where its token is no value of the property. */
function readMeasureProbe(probe: ProbeNode): string {
  if (probe.kind === "color") {
    const got = styleOf(probe.child).getPropertyValue("color");
    return got === SENTINEL.color ? "" : got;
  }
  if (probe.kind === "font") {
    const byFont = styleOf(probe.child).getPropertyValue("font-size");
    if (byFont !== SENTINEL["font-size"]) {
      return byFont;
    }
    const bySize = probe.fallback
      ? styleOf(probe.fallback).getPropertyValue("font-size")
      : SENTINEL["font-size"];
    return bySize === SENTINEL["font-size"] ? "" : bySize;
  }
  const style = styleOf(probe.child);
  const got = style.getPropertyValue(probe.longhand);
  return probe.kind === "shadow" &&
    got === "none" &&
    style.getPropertyValue(SHADOW_TEXT).trim() !== "none"
    ? ""
    : got;
}

/** One measure per distinct step of every scale. */
function stepMeasures(
  scales: Partial<Record<TuneProperty, TuneStepName[]>>
): Measure[] {
  const measures = new Map<string, Measure>();
  for (const property of TUNE_PROPERTIES) {
    const kind = measureKindOf(property);
    const longhand = measureLonghandOf(property, kind);
    for (const step of scales[property] ?? []) {
      const key = measureKeyOf(kind, longhand, step);
      if (!measures.has(key)) {
        measures.set(key, {
          key,
          longhand,
          values: [measuredText(step)],
          place: (wrap) => {
            const probe = createMeasureProbe(
              wrap,
              property,
              kind,
              longhand,
              step
            );
            return () => readMeasureProbe(probe);
          },
        });
      }
    }
  }
  return [...measures.values()];
}

/**
 * A property's steps with the values the element resolves them to; a
 * length's or a size's in order of size. A token the element resolves to no
 * value of the property is no step of it (a type role's weight and tracking
 * stand in its size's namespace).
 */
function resolvedSteps(
  property: TuneProperty,
  scale: TuneStepName[],
  values: Map<string, string>
): TuneStep[] {
  const kind = measureKindOf(property);
  const longhand = measureLonghandOf(property, kind);
  const resolved = scale.flatMap((step): TuneStep[] => {
    const value = values.get(measureKeyOf(kind, longhand, step));
    return value ? [{ ...step, value }] : [];
  });
  const size = (step: TuneStep) => {
    const length = Number.parseFloat(step.value);
    return Number.isNaN(length) ? Number.POSITIVE_INFINITY : length;
  };
  return kind === "length" || kind === "font"
    ? resolved.sort((a, b) => size(a) - size(b))
    : resolved;
}

/* --- Finding elements by their line, with no walk of the page ----------- */

/** A place as a person reads it: `file:line`, or the file alone for a place with no line (a library component's, tune-choose.ts `vueLibraryPlace`). */
const placeSaid = (place: TuneStamp): string =>
  place.line > 0 ? `${place.file}:${place.line}` : place.file;

/** A file's own name, without its extension. */
const FILE_BASE = /([^/\\]+?)(?:\.\w+)?$/u;
/** A component's use as a person reads it: its name and its place, or, of a Vue one no tag is told for (tune-choose.ts `vueCallOf`), the file it is in. */
const useSaid = (call: TuneCall, root: string): string =>
  call.line > 0
    ? `${call.component} at ${placeSaid(call)}`
    : `${call.component.match(FILE_BASE)?.[1] ?? call.component} in ${fileFrom(call.file, root)}`;

/** A stamp's key with its file from the toolchain root, as the host names it. */
const keyOf = (stamp: TuneStamp, root: string): string =>
  stampKey({ ...stamp, file: fileFrom(stamp.file, root) });
const fileFrom = (file: string, root: string): string =>
  root && file.startsWith(`${root}/`)
    ? file.slice(root.length + 1)
    : file.replace(LEADING_SLASHES, "");

/**
 * A use site as the page compares it: its place's key, or, for a Vue use
 * site the page names by its file alone (line 0, tune-choose.ts
 * `vueCalls`), its file and its component's.
 */
const callKey = (call: TuneCall, root: string): string =>
  call.line === 0
    ? `${fileFrom(call.file, root)}:0:0:${fileFrom(call.component, root)}`
    : keyOf(call, root);

/** A place a reach names as the page compares it: its file from `root`, and its key ({@link keyOf}). */
interface PlaceKey {
  file: string;
  key: string;
  root: string;
}
/**
 * Each place's key, made once: a reach asks for its own of every element it
 * tests. Made for each, with the rest a test needs of the reach alone or of
 * the element alone, they were 100 MB of strings and lists a pick in dev
 * with 400 rows more, some 60 sources over 9,600 elements: enough to take
 * WebKit's page past the memory at which it throws away all of the page's
 * style (MemoryRelease.cpp `releaseCriticalMemory`, asked every 30 s), 1.1 s
 * for whoever asks for a style next.
 */
const placeKeys = new WeakMap<TuneStamp, PlaceKey>();
const placeKeyOf = (place: TuneStamp, root: string): PlaceKey => {
  let kept = placeKeys.get(place);
  if (kept?.root !== root) {
    const file = fileFrom(place.file, root);
    kept = { file, key: stampKey({ ...place, file }), root };
    placeKeys.set(place, kept);
  }
  return kept;
};

/** An element's places as the page compares them: its own line's key, every place it may be written at besides (its template writes it alike there, or a snippet drew it), and its use sites'. */
class LineKeys {
  readonly own: string | null;
  readonly root: string;
  private readonly at: Element;
  private besides: readonly string[] | null = null;
  /** Whether the components round it are told. */
  private wrapped: boolean | null = null;
  private wraps: ReadonlySet<string> | null = null;
  private used: {
    all: readonly string[];
    unsaid: ReturnType<typeof callsPast>["unsaid"];
  } | null = null;

  constructor(at: Element, root: string) {
    const stamp = stampOf(at);
    this.at = at;
    this.own = stamp ? keyOf(stamp, root) : null;
    this.root = root;
  }

  /** The places it may be written at besides its own line, read as first asked. */
  private get places(): readonly string[] {
    this.besides ??= [...placesOf(this.at), ...snippetPlaces(this.at)].map(
      (place) => keyOf(place, this.root)
    );
    return this.besides;
  }

  /** Its use sites, read as first asked: a line's reach needs none, and they are its chain of components up to the page's. */
  private uses() {
    if (!this.used) {
      const all = [...(this.own === null ? [] : [this.own]), ...this.places];
      const { calls, unsaid } = callsPast(this.at);
      for (const call of [...callsOf(this.at), ...calls]) {
        all.push(callKey(call, this.root));
      }
      this.used = { all, unsaid };
    }
    return this.used;
  }

  /** Whether it is written at `key`. An element written alike at several places stands at each of them. */
  writtenAt(key: string): boolean {
    return this.own === key || this.places.includes(key);
  }

  /** The keys of the lines it is written at, then its use sites', innermost first. */
  get all(): readonly string[] {
    return this.uses().all;
  }

  /** Whether one of its use sites is `key`'s. */
  usedAt(key: string): boolean {
    const written = (this.own === null ? 0 : 1) + this.places.length;
    return this.uses().all.includes(key, written);
  }

  /** Whether the component used at `key`, or one drawn from there, is round it (core `TuneWrap`). */
  wrappedAt(key: string): boolean {
    this.wraps ??= new Set(
      (wrapsOf(this.at) ?? []).flatMap(({ calls, stamp }) => [
        keyOf(stamp, this.root),
        ...calls.map((call) => callKey(call, this.root)),
      ])
    );
    return this.wraps.has(key);
  }

  /** Whether one may be, as far as the page says: which stand round it may not be told ({@link wrapsUntold}). */
  mayBeWrappedAt(key: string): boolean {
    this.wrapped ??= !wrapsUntold(this.at);
    return !this.wrapped || this.wrappedAt(key);
  }

  /** The components it stands in whose use sites nothing says ({@link callsPast}). */
  get unsaid(): ReturnType<typeof callsPast>["unsaid"] {
    return this.uses().unsaid;
  }
}
/** A selector's elements by the line Svelte says each is written on, and those it says nothing of (a page another framework drew, an element a script made). */
interface Lined {
  at: Map<number, Element[]>;
  /** Each line's candidates with those a literal names, by both ({@link candidatesSteps}). */
  told: Map<string, readonly Element[]>;
  unlined: Element[];
}
/** What one pass over a chosen element's reaches has found of the page: each element's keys, and each selector's elements, as they are and by line. Every source asks them of the same hundreds of elements. */
interface ReachPass {
  /** Each document's probe build, as it stood when first asked in the pass: asked again for every element a rule's reach tests, it read the version of every sheet of the page each time (280 ms of a pick in Chromium at 4x with 400 rows more). A sheet changed meanwhile draws every reach again. */
  built: Map<Document, Built | undefined>;
  /** The classes of each use site's literal the chosen element carries ({@link literalCarried}). */
  carried: Map<TuneReachRule, readonly string[]>;
  keys: WeakMap<Element, LineKeys>;
  lined: Map<string, Lined>;
  matched: Map<string, Element[]>;
}
/** How many elements a reach tests a step: each test is a few property reads, and a step for each paid more in the slicer's turns than in the tests (640 ms of a rail pick in Chromium at 4x with 400 rows more, every element of the page tested for each of thirty sources). */
const REACH_BATCH = 32;
/** The pass under way; null outside one. */
let reachPass: ReachPass | null = null;
const lineKeysAt = (at: Element, root: string): LineKeys => {
  const had = reachPass?.keys.get(at);
  if (had?.root === root) {
    return had;
  }
  const keys = new LineKeys(at, root);
  reachPass?.keys.set(at, keys);
  return keys;
};

/** Whether `keys` (an element's place and use sites, {@link callKey}) hold a reach's place. */
const holdsPlace = (
  keys: readonly string[],
  { root }: { root: string },
  place: TuneStamp
): boolean => keys.includes(placeKeyOf(place, root).key);

/** The use site of the chosen element's at `place`, with the component used there and the one that uses it (`by`); undefined for a place that is none of its own. */
const useAt = (
  one: { el: Element; root: string },
  place: TuneStamp
): { by: string | undefined; call: TuneCall } | undefined => {
  const { key } = placeKeyOf(place, one.root);
  const call = callsOf(one.el).find((each) => callKey(each, one.root) === key);
  return call && { by: writerOf(one.el, call), call };
};

/** The places a reach names its elements by; a rule names none. */
const placesNamed = (reach: TuneReachRule): readonly TuneStamp[] => {
  switch (reach.kind) {
    case "stamp":
      return [reach.stamp];
    case "call":
      return [reach.call];
    case "stamps":
      return reach.stamps;
    case "rule":
      return [];
  }
};

/** Whether a component used at one of a reach's places is round `at` ({@link LineKeys.wrappedAt}). */
const wrappedIn = (
  at: Element,
  { root }: { root: string },
  reach: TuneReachRule
): boolean =>
  placesNamed(reach).some((place) =>
    lineKeysAt(at, root).wrappedAt(placeKeyOf(place, root).key)
  );

/** Whether one may be, and may put the class given there on it: the host says ({@link TuneTakesAsk}). */
const mayBeWrappedIn = (
  at: Element,
  { root }: { root: string },
  reach: TuneReachRule
): boolean =>
  placesNamed(reach).some((place) =>
    lineKeysAt(at, root).mayBeWrappedAt(placeKeyOf(place, root).key)
  );

/** Whether `at` stands drawn from the use site at `place`: one of its own use sites'. Null where it stands in the component used there, by the one that uses it there, and nothing says at which of that one's places. */
const drawnAtUse = (
  at: Element,
  one: { el: Element; root: string },
  place: TuneStamp
): boolean | null => {
  const keys = lineKeysAt(at, one.root);
  if (keys.usedAt(placeKeyOf(place, one.root).key)) {
    return true;
  }
  const { unsaid } = keys;
  const used = unsaid.length > 0 ? useAt(one, place) : undefined;
  return used &&
    unsaid.some(
      ({ among, by, component }) =>
        component === used.call.component &&
        by === used.by &&
        (!among ||
          among.some(
            (each) =>
              placeKeyOf(each, one.root).key === placeKeyOf(place, one.root).key
          ))
    )
    ? null
    : false;
};

/** Whether `at`, an element of a literal's place, has the literal, by the classes of it the chosen one carries (none where it is on every element there); null for one without them, where the write adds a class of its own, which a merge keeps. */
const carriesLiteral = (
  at: Element,
  { added, signature }: Extract<TuneReachRule, { signature: string[] }>
): boolean | null =>
  signature.every((name) => at.classList.contains(name)) ||
  (added ? null : false);

/**
 * Whether `at` may stand at one of `stamps`, by its line or a use site's:
 * false only where Svelte writes it, and neither its own line nor any
 * component's use above it is one of theirs. Told before any key is made
 * of it, which a reach over every element of the page would make for each.
 */
function mayBeAt(at: Element, stamps: readonly TuneStamp[]): boolean {
  const loc = svelteLoc(at);
  if (!loc) {
    return true;
  }
  const lined = (line: number) => stamps.some((one) => one.line === line);
  if (lined(loc.line)) {
    return true;
  }
  for (
    let frame: SvelteFrame | null | undefined = svelteParent(at);
    frame;
    frame = frame.parent
  ) {
    if (frame.type === "component" && lined(frame.line)) {
      return true;
    }
  }
  return false;
}

/** Whether `at`, its keys made only once its classes leave it a candidate, has the literal a binding shares among the reach's lines: by its class; or, where the write adds a class of its own, by every other class of a literal that stands on every element there, whose merge dropped the one (null where it lacks another: the host says, {@link TuneTakesAsk}). */
function atStamps(
  one: { el: Element; root: string },
  reach: Extract<TuneReachRule, { kind: "stamps" }>,
  at: Element
): boolean | null {
  const { added, except, signature, stamps, token } = reach;
  // A literal in a branch or a variant moves only the elements drawn while its condition holds: those that carry its other classes too.
  const carries =
    at.classList.contains(token) &&
    signature.every((name) => at.classList.contains(name));
  if (!((carries || added) && mayBeAt(at, stamps))) {
    return false;
  }
  const { all: keys, unsaid } = lineKeysAt(at, one.root);
  if (!stamps.some((each) => holdsPlace(keys, one, each))) {
    // One that shows the literal may be given it at a use site nothing says; one a component used there is round, by that one.
    return (carries && unsaid.length > 0) || mayBeWrappedIn(at, one, reach)
      ? null
      : false;
  }
  const excepted = except.some(
    ({ any, stamp }) =>
      holdsPlace(keys, one, stamp) &&
      (any.length === 0 || any.some((name) => at.classList.contains(name)))
  );
  if (excepted || carries) {
    return !excepted;
  }
  const others = added?.literal.filter((name) => name !== token) ?? [];
  return added?.always &&
    others.length > 0 &&
    others.every((name) => at.classList.contains(name))
    ? true
    : null;
}

/** Whether a reach's literal stands in for a prop its element's use leaves out (core `UNPASSED`). */
const standsIn = (reach: TuneReachRule): boolean =>
  reach.kind !== "rule" && reach.unpassed === true;

/** The places of a shared literal's reach `at` stands at, by its line or a use site's. */
const heldAt = (
  at: Element,
  one: { el: Element; root: string },
  { stamps }: Extract<TuneReachRule, { kind: "stamps" }>
): TuneStamp[] => {
  const keys = lineKeysAt(at, one.root).all;
  return stamps.filter((each) => holdsPlace(keys, one, each));
};

/** The Svelte `{@render}` frames `el` stands in, innermost first: each frame is the one object every element its render drew shares. */
const renderFrames = (el: Element): SvelteFrame[] => {
  const out: SvelteFrame[] = [];
  for (
    let frame: SvelteFrame | null | undefined = svelteParent(el);
    frame;
    frame = frame.parent
  ) {
    if (frame.type === "render") {
      out.push(frame);
    }
  }
  return out;
};

/** Of a shared binding's places, those `el` stands drawn from by a snippet: a component hands what reads the binding to one a use site passes it (`{@render child({ props: buttonProps })}`). */
const rendersAt = (
  el: Element,
  one: { el: Element; root: string },
  { stamps }: Extract<TuneReachRule, { kind: "stamps" }>
): SvelteFrame[] =>
  renderFrames(el).filter((frame) =>
    stamps.some(
      (stamp) =>
        stamp.line === frame.line &&
        holdsPlace(
          [
            callKey(
              { ...frame, column: frame.column + 1, component: "render" },
              one.root
            ),
          ],
          one,
          stamp
        )
    )
  );

/**
 * Whether `at` takes a shared binding's class through a snippet
 * ({@link rendersAt}): of the elements that render drew, the outermost that
 * carries it (the reach's class and signature) takes it there; one inside
 * it carrying it too has it of its own literal. Where the write adds a
 * class of its own, null for one that carries it not, nor stands inside one
 * that does: a merge may have dropped it, and the host says.
 */
const takesRendered = (
  one: { el: Element; root: string },
  reach: Extract<TuneReachRule, { kind: "stamps" }>,
  at: Element
): boolean | null => {
  const carries = ({ classList }: Element) =>
    [reach.token, ...reach.signature].every((name) => classList.contains(name));
  const takes = carries(at);
  if (!(takes || reach.added)) {
    return false;
  }
  const frames = rendersAt(at, one, reach);
  if (frames.length === 0) {
    return false;
  }
  for (
    let up = at.parentElement;
    up && renderFrames(up).some((frame) => frames.includes(frame));
    up = up.parentElement
  ) {
    if (carries(up)) {
      return false;
    }
  }
  return takes || null;
};

/** Whether `at`, which another file writes, takes a shared binding's class as what a component used at one of its places draws as its own root ({@link isRootAt}). Null where that is so and it carries it not, though the write adds a class of its own: the literal may not be on it, or a merge have dropped it. */
const takesAtRoot = (
  one: { el: Element; root: string },
  reach: Extract<TuneReachRule, { kind: "stamps" }>,
  at: Element
): boolean | null => {
  const carries = [reach.token, ...reach.signature].every((name) =>
    at.classList.contains(name)
  );
  return (carries || reach.added !== undefined) &&
    reach.stamps.some((place) => isRootAt(at, one, place))
    ? carries || null
    : false;
};

/** Whether `at` takes a shared binding's class: standing at one of its places, by a snippet or as its component's root there. One its classes can't tell (null) stays so: the host is asked of it. */
const takesShared = (
  one: { el: Element; root: string },
  reach: Extract<TuneReachRule, { kind: "stamps" }>,
  at: Element
): boolean | null => {
  for (const takes of [atStamps, takesRendered, takesAtRoot]) {
    const told = takes(one, reach, at);
    if (told !== false) {
      return told;
    }
  }
  return false;
};

/** Whether `at` stands inside one of `on`, those that have the literal, drawn from a place it is drawn from: a place's use, or its snippet, gives its literal to one element, so what that one holds has none of its own. Never so of one whose own line reads the literal. */
function insideTaker(
  at: Element,
  one: { el: Element; root: string },
  reach: TuneReachRule,
  on: ReadonlySet<Element>
): boolean {
  if (reach.kind !== "stamps") {
    return false;
  }
  const held = heldAt(at, one, reach);
  const own = lineKeysAt(at, one.root);
  if (held.some((each) => own.writtenAt(placeKeyOf(each, one.root).key))) {
    return false;
  }
  const frames = rendersAt(at, one, reach);
  for (let up = at.parentElement; up; up = up.parentElement) {
    if (
      on.has(up) &&
      (heldAt(up, one, reach).some((each) => held.includes(each)) ||
        rendersAt(up, one, reach).some((each) => frames.includes(each)))
    ) {
      return true;
    }
  }
  return false;
}

/** Whether `at`, which another file writes, is what the component used at `place` draws as its own root ({@link vueRootOf}): the class that use is given falls on it. */
const isRootAt = (
  at: Element,
  { root }: { root: string },
  place: TuneStamp
): boolean => {
  const { key } = placeKeyOf(place, root);
  return vueRootOf(at).some((call) => callKey(call, root) === key);
};

/** Whether `at` is drawn at a call reach's line, from its use site; null where the use site it is drawn from isn't known ({@link drawnAtUse}). */
const drawnFrom = (
  at: Element,
  one: { el: Element; root: string },
  reach: Extract<TuneReachRule, { kind: "call" }>
): boolean | null =>
  lineKeysAt(at, one.root).writtenAt(placeKeyOf(reach.stamp, one.root).key) &&
  drawnAtUse(at, one, reach.call);

/** Whether `at` has the literal a call reach's use site gives; null where it can't be told: by its classes ({@link carriesLiteral}), by its use site ({@link drawnFrom}), or of one drawn there at another line, of which the host is asked ({@link mayTakeLiteral}). */
function atCall(
  one: { el: Element; root: string },
  reach: Extract<TuneReachRule, { kind: "call" }>,
  at: Element
): boolean | null {
  const drawn = drawnFrom(at, one, reach);
  if (drawn === false) {
    return mayTakeLiteral(at, one, reach) ? null : false;
  }
  const carries = carriesLiteral(at, reach);
  return carries && drawn === null ? null : carries;
}

/** Whether nothing says if `at` stands at a reach's place: its line isn't known, or the use site it is drawn from isn't ({@link LineKeys.unsaid}). */
function unplacedIn(
  one: { el: Element; root: string },
  reach: TuneReachRule,
  at: Element
): boolean {
  switch (reach.kind) {
    case "stamp":
      return lineUntold(at) !== null;
    case "call":
      return drawnAtUse(at, one, reach.call) === null;
    case "stamps": {
      const { unsaid } = lineKeysAt(at, one.root);
      return unsaid.length > 0 && heldAt(at, one, reach).length === 0;
    }
    case "rule":
      return false;
  }
}

/** The classes of a call reach's literal the chosen element carries: what every element the use site's literal lands on carries ({@link showsLiteral}); none where the host gave no literal. */
const literalCarried = (
  el: Element,
  reach: Extract<TuneReachRule, { kind: "call" }>
): readonly string[] => {
  let carried = reachPass?.carried.get(reach);
  if (!carried) {
    carried = (reach.literal ?? []).filter((name) =>
      el.classList.contains(name)
    );
    reachPass?.carried.set(reach, carried);
  }
  return carried;
};

/** The native selector of the elements that show a call reach's literal ({@link literalCarried}); empty where the chosen one carries none of it. */
const literalSelector = (
  el: Element,
  reach: Extract<TuneReachRule, { kind: "call" }>
): string =>
  literalCarried(el, reach)
    .map((name) => `.${CSS.escape(name)}`)
    .join("");

/**
 * The elements a reach's selector names to tell. A line's are those Svelte
 * writes on it, and those it says nothing of, whose place only their keys
 * tell; a use site's literal, each element that carries it as the chosen one
 * does too ({@link mayTakeLiteral}). Found once a pass for each line and
 * literal: many sources ask for the same.
 */
function* candidatesSteps(
  el: Element,
  reach: TuneReachRule,
  selector: string
): Steps<readonly Element[]> {
  if (!(reach.kind === "stamp" || reach.kind === "call")) {
    return matching(selector);
  }
  const { at, told, unlined } = yield* linedSteps(selector);
  const literal = reach.kind === "call" ? literalSelector(el, reach) : "";
  const { line } = reach.stamp;
  const asked = `${line} ${literal}`;
  let els = told.get(asked);
  if (!els) {
    const written = at.get(line) ?? [];
    els = [
      ...new Set([
        ...written,
        ...unlined,
        ...(literal ? matching(literal) : []),
      ]),
    ];
    told.set(asked, els);
  }
  return els;
}

/** Whether `at` carries every class of the use site's literal the chosen element carries: what an element that takes a write there shows of it. */
const showsLiteral = (
  at: Element,
  one: { el: Element },
  reach: Extract<TuneReachRule, { kind: "call" }>
): boolean => {
  const carried = literalCarried(one.el, reach);
  return (
    carried.length > 0 &&
    carried.every((name) => at.classList.contains(name)) &&
    carriesLiteral(at, reach) !== false
  );
};

/**
 * Whether `at`, drawn at another line than the chosen element's, may take
 * the use site's literal all the same: it shows it ({@link showsLiteral}),
 * and stands drawn from that use site, or with its component round it
 * ({@link mayBeWrappedIn}). A component the use site may draw
 * any of (`<Mark class="…">`, each harness's logo its own component) gives
 * the literal to its own element, and a component may hand it to several of
 * its own; but one of them may carry the same classes of its own literal.
 * The page can't tell the two apart: the host does, from each one's source
 * ({@link TuneTakesAsk}).
 */
const mayTakeLiteral = (
  at: Element,
  one: { el: Element; root: string },
  reach: Extract<TuneReachRule, { kind: "call" }>
): boolean =>
  showsLiteral(at, one, reach) &&
  (drawnAtUse(at, one, reach.call) !== false || mayBeWrappedIn(at, one, reach));

/**
 * `selector`'s elements by the line each is written on ({@link Lined}),
 * found once a pass: a line's reach where no stamp attribute names its
 * elements is every element of the page by its selector (`*`), and only
 * those of its line can stand at it.
 */
function* linedSteps(selector: string): Steps<Lined> {
  const had = reachPass?.lined.get(selector);
  if (had) {
    return had;
  }
  const lined: Lined = { at: new Map(), told: new Map(), unlined: [] };
  for (const [index, el] of matching(selector).entries()) {
    const line = svelteLoc(el)?.line;
    if (line === undefined) {
      lined.unlined.push(el);
    } else {
      const list = lined.at.get(line);
      if (list) {
        list.push(el);
      } else {
        lined.at.set(line, [el]);
      }
    }
    if (index % REACH_BATCH === REACH_BATCH - 1) {
      yield;
    }
  }
  reachPass?.lined.set(selector, lined);
  return lined;
}

/** Every element drawn at `key`, found by a native selector (its tag, the classes it must carry) and then its stamp. */
function* stampedSteps(
  key: string,
  root: string,
  selector: string
): Steps<Element[]> {
  const found: Element[] = [];
  for (const el of matching(selector)) {
    if (lineKeyOf(el, root) === key) {
      found.push(el);
    }
    yield;
  }
  return found;
}

/** Each line's elements of a tag, found once in a read that asks for many of the same ({@link drawnBySteps}). */
type Lines = Map<string, Element[]>;
/** The elements of `tag` that line `key` draws, in page order, kept in `lines`. */
function* drawnBySteps(
  lines: Lines,
  key: string,
  root: string,
  tag: string
): Steps<Element[]> {
  const name = `${tag} ${key}`;
  let drawn = lines.get(name);
  if (!drawn) {
    drawn = yield* stampedSteps(key, root, CSS.escape(tag));
    lines.set(name, drawn);
  }
  return drawn;
}

/** `el`'s place among the elements its line draws in its document: where it is found again once the page draws it anew. */
function* placeSteps(el: Element): Steps<NonNullable<Stood["place"]>> {
  const own = lineKeyOf(el, "");
  const drawn = own ? yield* lineIn(el.ownerDocument, own, el.localName) : [];
  return { among: drawn.length, at: Math.max(0, drawn.indexOf(el)) };
}

/** Each property's steps as the page names them, where the host gives none (core `pageSteps`). */
function* pageScaleSteps(declared: readonly string[]): Steps<Chosen["scales"]> {
  const scales: Chosen["scales"] = {};
  for (const property of TUNE_PROPERTIES) {
    scales[property] = pageSteps(property, declared);
    yield;
  }
  return scales;
}

/** Whether `el` stands inside one of `els`. */
function isInside(el: Element, els: ReadonlySet<Element>): boolean {
  let up = el.parentElement;
  while (up && !els.has(up)) {
    up = up.parentElement;
  }
  return up !== null;
}

/** A place in a package's file: every element the package draws stands there. */
const inPackage = (file: string): boolean => file.includes("node_modules/");

/** What a line's key begins with where it is a use site's, for an element a library draws there. */
const USE = "use:";
const USE_SITE = /^use:/u;
/** A line's key: its use site's or its own, its file, its line and its column. */
const LINE_KEY = /^(use:)?(.+):(\d+):(\d+)$/u;
/** The key of a line an edit took away: no element's. */
const GONE_LINE = "-";

/**
 * An element's line as a key, by which it is found again after its page
 * redraws it: its own place where the project writes it; else, for an
 * element a library draws, its nearest project use site's (`use:` before
 * it), which is its line; null where it has neither, or where which line
 * draws it isn't told ({@link lineUntold}): the use React still names it by
 * is its component's, and no library drew it.
 */
function lineKeyOf(el: Element, root: string): string | null {
  // An element written alike at several places is found again by the first.
  const own = stampOf(el) ?? placesOf(el)[0] ?? null;
  if (own && !inPackage(own.file)) {
    return keyOf(own, root);
  }
  if (!own && lineUntold(el)) {
    return null;
  }
  const use = callsOf(el).find((call) => !inPackage(call.file));
  if (use) {
    return `${USE}${keyOf(use, root)}`;
  }
  return own ? keyOf(own, root) : null;
}

/* --- The chosen elements ---------------------------------------------- */

/** One group of a field's sides that one declaration sets on the chosen element. */
interface ChosenPart {
  answer: Answer;
  /** Why the page can't see through it (an unseen value, an animation's): its writes are the agent's; null where it can. */
  blind: string | null;
  /** Its sides grouped by the value each computes: one declaration may give them several (`border-radius: 6px 6px 0 0`). */
  each: TuneSideValue[];
  field: string;
  /** The first side's longhand. */
  longhand: string;
  property: TuneProperty;
  sides: TuneSide[];
  traced: TuneTracedWinner | null;
  value: string;
  /** What the host is asked of it; null for a part it isn't asked (blind). */
  winner: TuneWinner | null;
}

/** Who a change may move, past its reach, which the page can't tell: the elements of the literal's places without its classes, where the write adds one of its own, and those of its use site at another line with them; the host is asked of each ({@link TuneTakesAsk}). `unsure` where there is none to read. */
interface MayReach {
  els: Element[];
  /** Those of `els` that nothing says the line or the use site of ({@link unplacedIn}): what they show doesn't tell that they don't take it. */
  unplaced: ReadonlySet<Element>;
  unsure: boolean;
}
const noOthers = (): MayReach => ({
  els: [],
  unplaced: new Set(),
  unsure: false,
});
const NO_OTHERS = noOthers();
const NO_BODIES: Bodies = { all: [], unsure: false };

/** What an element a change may move is told by: a native selector it matches, and the classes that say whether it does. */
interface Candidates {
  classes: ReadonlySet<string>;
  selectors: string[];
}

/** How many times the page has mounted elements of its own (CawCo's aside) in a document Tune hears: a reach found at one count may leave out an element mounted after it. */
interface Mounts {
  count: number;
}

/** A change with its gate, as a count of what it moves reads it. */
interface Gated {
  change: TuneChange;
  gate: Gate;
}

/** A first use's gate (3.5a.1): who a source or a removal is drawn on, and for a removal each one's fallback. */
interface Gate {
  /** What each element of the frame whose own value follows another's computes for the part's longhands with nothing drawn, so a change moves it though no change is drawn on it: one the browser resolves from the layout (an `auto` margin, a percentage), which a moved box moves; one that takes its parent's (`table { border-color: inherit }`). */
  around: Map<Element, Map<string, string>>;
  /** For a class written: what sets the value on the chosen element where the class, printed where Tailwind does, loses to it; absent where it wins. */
  beaten?: string;
  /** For a change: the longhands its step isn't drawn on, on an element, which the written change doesn't win there: a side of the part another rule sets (a cell's `pr-0`), one past its sides (a parent's `space-y` sets a child's top margin that its own `mt-3` keeps). */
  beside: Map<Element, Set<string>>;
  /** What stands beside the write on each drawn element with nothing drawn ({@link besidesSteps}), as a keep's check compares it. */
  besides: Map<Element, [string, string][]>;
  /** For a change: every element of its reach the written class stands on once kept, drawn on or not (its declarations may lose there, its name doesn't). */
  carries: Element[];
  /** For a change: each element it lands on where whether it wins can't be told, with why. */
  doubts: Map<Element, Doubt>;
  drawn: Element[];
  /** What the project's merger drops for the class written, beside the one it replaces, by each class list it lands on (core `TuneMerged`). */
  drops: Drops;
  /** For a deletion: each drawn element's declarations, its own fallback for each side it takes. */
  fallbacks: Map<Element, [string, string][]>;
  /** Whether its class's own variables move others inside, which nothing it is written over names ({@link feedsBelow}). */
  feeds: boolean;
  /** Each element it may move that the host can't tell of ({@link MayReach}), with its reading. Of a change's, those with the part set there by a class, as a merge would leave it. */
  may: Map<Element, Reached>;
  /** For a class written under a width: each element it would win on where the class it stands beside sets nothing, with what it would override there ({@link overriddenOn}). */
  overrides: Map<Element, string>;
  /** What each element it may move computes for its part's longhands with nothing drawn on it: what a change has to differ from to move it. */
  rest: Map<Element, Map<string, string>>;
  /** For a change said by logical names: each element of its reach whose text runs another way than the chosen one's, with which way (tune-turned.ts). */
  turned: Map<Element, Flow>;
  /** Whether an element it may move couldn't be told: `drawn` is then not every one it moves. */
  unsure: boolean;
  /** For a deletion: how many elements it moves whose fallback can't be told, none of them drawn. */
  untold: number;
  /** For a deletion: whether the chosen element is one of them, whose winner its pick proved. */
  untoldChosen: boolean;
  /** For a change: on each element its class stands on where none of its sides win, the custom properties it declares that stand there all the same (nothing on the element sets them, or the class wins them): drawn alone, as the keep gives them. */
  variables: Map<Element, Set<string>>;
  /** For a deletion: the other Removes it was read with, which may take away what it falls back to ({@link besideKey}). */
  with: string;
}

/** What a pick answers: the ask it is of, the element held already it reads anew (`again`), where the one pressed stood, and by when it answers whatever the page does (epoch ms): as long again as its sheets are waited for ({@link READY_MS}), each read of it seconds long on a starved machine. */
interface Picked {
  again: Chosen | null;
  ask: number;
  by: number;
  /** When it was pressed, epoch ms. */
  from: number;
  stood: Stood;
}

interface Chosen {
  /** The element whose stamp the host is asked with: the chosen one, else its nearest stamped ancestor; null for none. */
  anchor: Element | null;
  ask: TuneAsk | null;
  /** The id of the reading it took the place of, of the same element ({@link handDrawing}); null for a pick's own. */
  before: string | null;
  /** Whether an edit has moved its line since it was read, so the panel names it by the old one: it is read again. */
  behind: boolean;
  /** What tells the elements each gate asked for may move, by the gate's key: where the page mounts one, or gives or takes a class of theirs, the gate is read again ({@link reachChanged}). */
  candidates: Map<string, Candidates>;
  /** Writes whose first drawing didn't move the element (proof 4), by part and scope (`2:line`): the agent's now, with why. */
  demoted: Map<string, string>;
  /** Whether someone wrote in a file it is written, used or styled in since it was read. */
  edited: boolean;
  /** Its waiting changes whose own declaration was edited since they were set: the agent's, each with why. */
  edits: EditedChange[];
  el: Element;
  /** Settled once the host has said which of its writes under a width would win over a class another use of theirs sets, on this page or not ({@link askElsewhere}): those are demoted by then. */
  elsewhere: Promise<void>;
  /** What each removable part's sides fall back to, by its place. */
  fallbacks: Map<number, TuneSideFallback[]>;
  /** Each source's gate, by its key. */
  gates: Map<string, Gate>;
  /** The build of the page's sheets it was read by, by its generation; null where none stood as the read began. */
  generation: number | null;
  /** What each step of each source gives the element's side (tune-given.ts): measured once a pick, with the steps. */
  given: Given;
  /** Where each declaration a write gives counts on an element (tune-holds.ts), judged once a pick. */
  holds: Holds;
  id: string;
  /** What each element inside one a gate draws on computes with nothing drawn for a longhand it takes from it (a type size, a colour): what a count tells the ones that move from. */
  inside: Map<Element, Map<string, string>>;
  /** The elements from where the click landed out to its frame, innermost first. */
  ladder: Element[];
  /** By the same keys, the elements a write may move, which the page's classes can't tell ({@link MayReach}). */
  mayReach: Map<string, MayReach>;
  /** The changes whose write moves an `@utility` in Tailwind's order that the host was asked of already, as they stood together. */
  ordered: Set<string>;
  parts: ChosenPart[];
  /** When the reaches were found, by the page's count of mounts ({@link Mounts}): a reach found before the page mounted an element may leave it out. */
  reachedAt: number;
  /** Each source's reach, by its key. */
  reaches: Map<string, Element[]>;
  read: Read;
  /** The elements its gates were read on: a class the page gives one of them, or takes, may have the change win there no more, or now. */
  readOn: WeakSet<Element>;
  /** What the host said a keep of its changes would refuse, by the changes as a keep sends them ({@link keepRefuses}). */
  refuses: Map<string, Promise<TuneTraced | TuneRefusal>>;
  /** The toolchain root the host names files from. */
  root: string;
  /** The rules its values were read from, followed as the page's sheets change (tune-followed.ts). */
  rules: RulesRead;
  rung: number;
  /** Each property's step names: the host's, else (it refused the trace) the page's own (core `pageSteps`). */
  scales: Partial<Record<TuneProperty, TuneStepName[]>>;
  /** What the page gave it its values by as it was read ({@link SetBy}). */
  setBy: SetBy;
  /** Sources whose first step moved the element. */
  shown: Set<string>;
  /** The stage's stamp each line it knows carries, by its key: every element of that line, whatever tag, carries it alike. */
  stamped: Map<string, string>;
  /** The parts a Remove leaves showing as they do now, every side of them: nothing to take away. */
  stays: Set<number>;
  steps: Map<TuneProperty, TuneStep[]>;
  /** Where it stood as it was read: where it is found again once the page draws it anew. */
  stood: Stood;
  /** Why a change of its that was drawn can't be any more, its rule gone from the page's sheets or not to be told from another, by the change's key. */
  strayed: Map<string, string>;
  traced: TuneTraced | null;
  /** Why the host gave no offers (unreachable, refused); null where it answered. */
  unanswered: TuneRefusal | null;
  /** Each write's proof (null: proven; else why it is the agent's), by its source's key. */
  verdicts: Map<string, string | null>;
}

/** A waiting change whose own declaration was edited in its file since the person set it. */
interface EditedChange extends Pick<
  TuneChange,
  "property" | "scope" | "sides" | "step"
> {
  why: string;
}

/** A keep's changes on another of its elements ({@link TuneKeptMessage.beside}), that element as the page holds it. */
interface KeptBeside {
  changes: TuneChange[];
  one: Chosen;
}

/** An element as kept for its check: itself, and where it stands (its tag, and its child index at each level up to its document, whose frame is found as a chosen one's is). */
interface KeptEl extends Pick<Stood, "frames"> {
  el: Element;
  path: number[];
  tag: string;
}

/**
 * Each kept change's elements as the check was made on them, aligned with
 * its `each`: kept in memory beside the check, which is
 * stored for a reload that leaves them gone.
 */
const keptEls = new WeakMap<KeptChange, KeptEl[]>();

/** `place` where `at` stands, by the file its page names it by; as it is for none. */
const placedAs = <T extends TuneStamp>(place: T, at: TuneStamp | undefined) =>
  at ? { ...place, column: at.column, line: at.line } : place;

/** Whether `place` stands at `at`'s line and column. */
const isAt = (place: TuneStamp, at: TuneStamp | undefined): boolean =>
  place.line === at?.line && place.column === at.column;

/** `place` at where an edit moved it. */
const movedTo = (
  place: TuneStamp,
  { column, line }: Pick<TuneStamp, "column" | "line">
): void => {
  place.line = line;
  place.column = column;
  placeKeys.delete(place);
};

/** The key of the line an element `ask` names stands on ({@link lineKeyOf}), told as `was` was: by its own place, or its use site's. */
const lineOfAsk = (
  was: string | null,
  ask: Pick<TuneAsk, "calls" | "stamp">
): string | null => {
  if (was === null) {
    return null;
  }
  const use = USE_SITE.test(was)
    ? ask.calls.find((call) => !inPackage(call.file))
    : undefined;
  return use ? `${USE}${keyOf(use, "")}` : keyOf(ask.stamp, "");
};

/** The keys of the uses `el` is drawn through, innermost first. */
const usesOf = (el: Element): string[] =>
  callsOf(el).map((call) => callKey(call, ""));

/** Where `el` stands, but for its place among its line's, which is read in steps ({@link placeSteps}). */
const stoodOf = (el: Element): Stood =>
  stoodAt(el, { key: lineKeyOf(el, ""), uses: usesOf(el) });

/** Whether `el` shows as the chosen one did where it stood: its id, its classes and its words. */
const showsAsStood = (el: Element, { classes, id, text }: Stood): boolean =>
  el.id === id && el.getAttribute("class") === classes && wordsOf(el) === text;

/** Whether `el` is drawn through `uses`, as far as the page says what it is drawn through ({@link usesTold}). */
const drawnThrough = (el: Element, uses: readonly string[]): boolean =>
  !usesTold(el) || usesOf(el).join() === uses.join();

/** The elements of `tag` that line `key` draws in `doc`; in every document for null. */
function* lineIn(
  doc: Document | null,
  key: string,
  tag: string
): Steps<Element[]> {
  const drawn = yield* stampedSteps(key, "", CSS.escape(tag));
  return doc ? drawn.filter((one) => one.ownerDocument === doc) : drawn;
}

/** Which of `drawn`, what a line draws, stands for the element that `stood` there ({@link standsForSteps}), `at` the one at its path now. */
function whichOf(
  drawn: readonly Element[],
  at: Element | null,
  stood: Stood
): Element | null {
  const { frames, place } = stood;
  const alike = drawn.filter((one) => showsAsStood(one, stood));
  if (alike.length === 1) {
    return alike[0] ?? null;
  }
  // The first of several that a document still loading draws may be another than this one.
  if (drawn.length === 1 && (frames === null || (place?.among ?? 1) <= 1)) {
    return drawn[0] ?? null;
  }
  if (at && drawn.includes(at)) {
    return at;
  }
  return place?.among === drawn.length ? (drawn[place.at] ?? null) : null;
}

/**
 * The element that stands for `el`, at the line it stood on as the files
 * stand now: itself while that line draws it and no edit has landed since
 * ({@link Stood.sure}). A node that stays on the page may be another
 * element's since: Vue and React write a new line's text and attributes, or
 * another use's of the same component, into the node that stood at its
 * index. Else, of those the line draws through its uses in its document, the
 * only one, the one that shows as it did, the one at its path, or the one at
 * its place where the line draws as many. Its document is the one its frame
 * shows, whichever that is by now ({@link Stood.frames}): another frame of
 * the same app draws the same line, and is another element. Where that frame
 * is gone from the page, every document's is looked at. Where none of those is
 * told by its line, a node the page kept is itself, drawn through the same
 * uses, where nothing says which line draws it now. One that
 * no line drew, or whose line isn't told, and that was put in anew is known by
 * its path, its tag, and how it shows or what stands round it
 * ({@link knownAt}). Null where none
 * stands for it, or which does can't be told.
 */
function* standsForSteps(el: Element, stood: Stood): Steps<Element | null> {
  const { key, path } = stood;
  const doc = itsDocument(el, stood);
  const at = path && doc && atPath(doc, path, el.localName);
  if (key === null) {
    if (isShown(el)) {
      return el;
    }
    return at && knownAt(at, stood) ? at : null;
  }
  const now = isShown(el) ? lineKeyOf(el, "") : null;
  // A React element's place goes with code hot-updated since: it is known by how it shows.
  if (
    stood.sure
      ? now === key || (isShown(el) && !now && showsAsStood(el, stood))
      : false
  ) {
    return el;
  }
  const drawn = (yield* lineIn(doc, key, el.localName)).filter((one) =>
    drawnThrough(one, stood.uses)
  );
  return (
    whichOf(drawn, at ?? null, stood) ??
    [isShown(el) ? el : at].find(
      (one) =>
        one &&
        lineKeyOf(one, "") === null &&
        !placesDue(one) &&
        drawnThrough(one, stood.uses) &&
        (one === el || knownAt(one, stood))
    ) ??
    null
  );
}

/** Whether `at`, standing where the element that `stood` did, is told to be it: by its classes, which a write changes, by its id or its words, or, for one with neither, by what stands round it, the same as before. */
const knownAt = (at: Element, stood: Stood): boolean =>
  at.getAttribute("class") === stood.classes ||
  SHOWN.some((shows) => shows(at, stood)) ||
  (stood.around !== null && aroundOf(at) === stood.around);

/** What tells an element that drew anew from every other of its file, the surest first: all it shows, its id, its words. */
const SHOWN: ((el: Element, stood: Stood) => boolean)[] = [
  showsAsStood,
  (el, { id }) => id !== "" && el.id === id,
  (el, { text }) => Boolean(text.trim()) && wordsOf(el) === text,
];

/**
 * The element that stands for `el`, pressed while an edit of its file was
 * on its way to the page: the line it stood on is the old text's, which no
 * one read, so it is known by what it shows. Itself, or the one of its file
 * that shows the same ({@link SHOWN}); null where that is none, or several.
 */
function* showsForSteps(el: Element, stood: Stood): Steps<Element | null> {
  if (isShown(el) && showsAsStood(el, stood)) {
    return el;
  }
  const file = stampOf(el)?.file;
  const others: Element[] = [];
  for (const one of matching(CSS.escape(el.localName))) {
    if (stampOf(one)?.file === file) {
      others.push(one);
    }
    yield;
  }
  for (const shows of SHOWN) {
    const [one, more] = others.filter((each) => shows(each, stood));
    if (one) {
      return more ? null : one;
    }
  }
  return null;
}

/**
 * What the page put in since a keep's check began, by the roots of each
 * insertion: a hot update draws a component's elements anew beside the old
 * ones, and takes the old ones out only after (Svelte left an old row
 * standing about 0.4 s beside its new one, longer on a loaded machine).
 * Heard from the check's start ({@link holdDrawn}) to its answer.
 */
const drawnRoots = new WeakSet<Node>();
const drawnHeard = new Map<Document, MutationWatch>();
let drawnHolds = 0;
const hearDrawn = (records: MutationRecord[]) => {
  for (const record of records) {
    for (const node of record.addedNodes) {
      drawnRoots.add(node);
    }
  }
};
/** Hears what the page puts in from now until the returned release (every check's). */
const holdDrawn = (docs: readonly Document[]): (() => void) => {
  drawnHolds += 1;
  for (const doc of docs) {
    if (!drawnHeard.has(doc)) {
      const heard = new MutationWatch(hearDrawn);
      heard.observe(doc, { childList: true, subtree: true });
      drawnHeard.set(doc, heard);
    }
  }
  let released = false;
  return () => {
    if (released) {
      return;
    }
    released = true;
    drawnHolds -= 1;
    if (drawnHolds === 0) {
      for (const heard of drawnHeard.values()) {
        heard.disconnect();
      }
      drawnHeard.clear();
    }
  };
};
/** Whether the page put `el` in since the check began: it, or an ancestor, an insertion's root. */
const drawnAnew = (el: Element): boolean => {
  for (const heard of drawnHeard.values()) {
    hearDrawn(heard.takeRecords());
  }
  for (let at: Node | null = el; at; at = at.parentNode) {
    if (drawnRoots.has(at)) {
      return true;
    }
  }
  return false;
};
/** The nearest ancestor of `el` the page didn't put in since the check began: where an insertion went. */
const keptAround = (el: Element): Element | null => {
  let at = el.parentElement;
  while (at && drawnAnew(at)) {
    at = at.parentElement;
  }
  return at;
};

/**
 * Whether `el`, standing, is a node an update is about to drop: the update
 * drew its line (`key`) anew where it stands (an element at the key put in
 * since the check began, into an ancestor that holds `el`), and `el` is the
 * old drawing. Where the page put nothing in since, none is.
 */
function* replacedSteps(
  el: Element,
  key: string,
  root: string,
  lines: Lines
): Steps<boolean> {
  if (key === "" || drawnHeard.size === 0 || drawnAnew(el)) {
    return false;
  }
  return (yield* drawnBySteps(lines, key, root, el.localName)).some(
    (one) => one !== el && drawnAnew(one) && keptAround(one)?.contains(el)
  );
}

/** Whether nothing says line `key` doesn't draw `el`: a node that stays on the page may draw another line's element since. */
const mayBeOf = (el: Element, key: string, root: string): boolean => {
  const line = key === "" ? null : lineKeyOf(el, root);
  return line === null || line === key;
};

/**
 * A kept change's elements now: those the check was made on while they
 * stand for their line and nothing has drawn it anew, else the ones standing in
 * their places once the update that drew them anew has taken the old ones
 * out (a hot update remounts a component, and a React element it drew may
 * keep no place of its own to be found again by until a reload), where
 * nothing says they are another line's (a closed menu's place taken by
 * another element); null for one of those gone. `settling` where an element
 * read stands only as a node the update is about to drop: nothing of it is
 * read until the update has settled.
 */
function* keptNowSteps(
  kept: KeptChange,
  root: string,
  settled: boolean,
  lines: Lines
): Steps<(Element | null)[] | "settling"> {
  const els = keptEls.get(kept) ?? [];
  for (const [at, { el }] of settled ? [] : els.entries()) {
    yield;
    if (
      isShown(el) &&
      (yield* replacedSteps(el, kept.each[at]?.key ?? "", root, lines))
    ) {
      return "settling";
    }
  }
  const now: (Element | null)[] = [];
  for (const [at, { el, frames, path, tag }] of els.entries()) {
    yield;
    const doc = itsDocument(el, { frames });
    const placed = isShown(el) ? el : doc && atPath(doc, path, tag);
    now.push(
      placed && mayBeOf(placed, kept.each[at]?.key ?? "", root) ? placed : null
    );
  }
  return now;
}

/** The element `up` steps out from `el`, across shadow roots; null past the document's root. */
const outFrom = (el: Element, up: number): Element | null => {
  let at: Element | null = el;
  for (let step = 0; step < up && at; step += 1) {
    at = at.parentElement ?? ((at.getRootNode() as ShadowRoot).host || null);
  }
  return at;
};

/** Whether the element a check was made on still stands where the write reaches it: in the state the step counts in ({@link KeptOn.state}); given the class the write takes the place of, or the one it puts there, neither of which a state of its own (another variant's literal) gives it; and in the rule it wrote, on itself or the ancestor it takes the value from ({@link KeptOn.stands}). */
const standsStill = (
  el: Element,
  one: KeptOn,
  written: Written | undefined
): boolean => {
  if (one.state && !safeMatch(el, one.state)) {
    return false;
  }
  const bearer = one.bears === undefined ? null : outFrom(el, one.bears);
  if (written?.classes && bearer && !givenEither(written.classes, bearer)) {
    return false;
  }
  if (!one.stands) {
    return true;
  }
  const holder = outFrom(el, one.stands.up);
  return holder !== null && safeMatch(holder, one.stands.rule);
};

/**
 * Why a check read none of a change's elements: none counted where the
 * keep was made, at its width ({@link reachedAt}: the check was made on
 * none; `made` counts those the page took out meanwhile too); none of those
 * found on the page; none of those found at a width the change counts at
 * now; else none in its rule's state ({@link standsStill}).
 */
const unreadOf = (made: number, found: number, reached: number): TuneUnread => {
  if (made === 0) {
    return "width";
  }
  if (found === 0) {
    return "left";
  }
  return reached === 0 ? "width" : "state";
};

const waited = (ms: number): Promise<void> =>
  new Promise((done) => {
    setTimeout(done, ms);
  });

/** A kept change the page hasn't the write of yet: read, it proves the write neither way. */
const lateRead = (change: TuneChange): KeptRead => ({
  change,
  held: null,
  missed: 0,
  unread: "late",
});

/** A kept change as its check read it: what the panel is told, and `settling` where an element read stands only as an old drawing its update is about to take out ({@link keptNowSteps}). */
type KeptRead = TuneHeld & { settling?: true };

/**
 * How a check reads the page: `settled` once the wait for an update to take
 * an old drawing out is over, which reads one still standing as the page's
 * own; `whole` for an answer, which says how many elements miss: a read
 * that only asks whether every one shows the keep yet ends at the first
 * that doesn't.
 */
interface KeptReading {
  settled: boolean;
  whole: boolean;
}

/** An element of a page served as written found again by what its stamp found it by ({@link KeptOn.named}): the one element of its tag with that `id`, or with that `class` text. */
const foundAgain = ({ named, tag }: KeptOn): Element | undefined => {
  if (!named) {
    return undefined;
  }
  const same = documents()
    .flatMap((doc) => [...doc.getElementsByTagName(tag)])
    .filter(
      (el) =>
        (named.by === "id" ? el.id : (el.getAttribute("class") ?? "")) ===
        named.text
    );
  return same.length === 1 ? same[0] : undefined;
};

/** What a page served as written stamps `el` by (agent served-stamp.ts): its `id`, else its `class` text. */
const stampedBy = (el: Element): NonNullable<KeptOn["named"]> =>
  el.id
    ? { by: "id", text: el.id }
    : { by: "class", text: el.getAttribute("class") ?? "" };

/** Whether a change reaches `el` as drawn ({@link widthOf}): at a width it covers, and not where a wider class `el` carries wins over it. */
const reachedAt = (
  el: Element,
  covers: TuneCovers,
  beaten: TuneBeaten | null
): boolean => {
  const at = widthOf(el);
  return (
    (covers.from === null || at >= covers.from) &&
    (covers.to === null || at < covers.to) &&
    !(beaten && at >= beaten.from && el.classList.contains(beaten.by))
  );
};

/** Whether a longhand beside a step is a line height beside a type size, read as its pixels and its ratio to the size ({@link besideValue}). */
const heightBesideSize = (name: string, change: TuneChange): boolean =>
  change.property === "font-size" && name === "line-height";

/** Between a line height's pixels and its ratio, as a check saves them. */
const PIXELS_AND_RATIO = " / ";

/**
 * A longhand beside a kept step, as its check reads it on `style`: its
 * computed value; a line height beside a type size as its pixels and its
 * ratio to the size, since a length line height keeps its pixels and a
 * unitless or `em` one its ratio while the size moves.
 */
const besideValue = (
  style: CSSStyleDeclaration,
  name: string,
  change: TuneChange
): string => {
  const value = shownOf(style, name);
  if (!heightBesideSize(name, change)) {
    return value;
  }
  const size = Number.parseFloat(style.getPropertyValue("font-size"));
  const height = Number.parseFloat(value);
  const ratio =
    Number.isFinite(size) && Number.isFinite(height) && size > 0
      ? `${(height / size).toFixed(3)}em`
      : value;
  return `${value}${PIXELS_AND_RATIO}${ratio}`;
};

/** Whether a longhand beside a kept step moved from `was` to `now` ({@link besideValue}): a line height beside a type size only where both its pixels and its ratio did. */
const besideMoved = (
  name: string,
  was: string,
  now: string,
  change: TuneChange
): boolean => {
  if (!heightBesideSize(name, change)) {
    return was !== now;
  }
  const [wasPixels, wasRatio] = was.split(PIXELS_AND_RATIO);
  const [nowPixels, nowRatio] = now.split(PIXELS_AND_RATIO);
  return wasPixels !== nowPixels && wasRatio !== nowRatio;
};

/** One field's sides grouped by the declaration that sets each (one part per group). */
function sidesBySetter(
  said: Read,
  property: TuneProperty,
  sides: readonly TuneSide[]
): { answer: Answer; sides: TuneSide[] }[] {
  const groups = new Map<string, { answer: Answer; sides: TuneSide[] }>();
  for (const side of sides) {
    const answer = said.answers.get(longhandOf(property, side));
    if (answer) {
      const key = answerKey(answer);
      const had = groups.get(key);
      if (had) {
        had.sides.push(side);
      } else {
        groups.set(key, { answer, sides: [side] });
      }
    }
  }
  return [...groups.values()];
}

/** A part's sides grouped by the value each computes, in their order. */
function sideValuesOf(
  said: Read,
  property: TuneProperty,
  sides: readonly TuneSide[]
): TuneSideValue[] {
  const groups = new Map<string, TuneSide[]>();
  for (const side of sides) {
    const value = said.values.get(longhandOf(property, side)) ?? "";
    groups.set(value, [...(groups.get(value) ?? []), side]);
  }
  return [...groups].map(([value, grouped]) => ({ sides: grouped, value }));
}

/** What a part's sides compute, as one value: theirs where they have the same, else each side's in order, as CSS says a box's (`6px 6px 0px 0px`). */
const partValueOf = (part: ChosenPart): string =>
  part.each.length > 1
    ? part.sides
        .map(
          (side) =>
            part.each.find((one) => one.sides.includes(side))?.value ?? ""
        )
        .join(" ")
    : part.value;

/** Why the page can't see through a part: a running animation's value, or a value the read can't name the setter of; null for neither. */
function blindOf(
  animated: ReadonlySet<string>,
  answer: Answer,
  property: TuneProperty,
  longhand: string
): string | null {
  if (heldBy(animated, longhand)) {
    return words.animated(property);
  }
  if (answer.kind !== "unseen") {
    return null;
  }
  return answer.reason === "cross-origin"
    ? words.crossOrigin("a sheet")
    : words.unseen;
}

/** A part's runner-up as the host reads it (core stage-tune `TuneWinner.runnerUp`): the next rule's declared value, the parent's, or the browser's; null where none was read. */
function runnerUpOf(el: Element, next: Link | undefined): TuneRunnerUp | null {
  if (!next) {
    return null;
  }
  const { setter, holder } = next;
  if (setter && holder === el) {
    const declared = declaredOf(next);
    return {
      kind: "rule",
      value: setter.kind === "rule" ? setter.declaration.value : setter.value,
      classes: declared.kind === "rule" ? declared.classes : [],
    };
  }
  return setter
    ? { kind: "inherited", value: "" }
    : { kind: "default", value: "" };
}

/** The widths a line style can hide. */
const LINE_WIDTHS: ReadonlySet<TuneProperty> = new Set([
  "border-width",
  "outline-width",
]);

/** The line style that hides a border's or an outline's width on every one of `sides` of `el`; null where one of them draws its line. */
function lineHiddenOn(
  el: Element,
  property: TuneProperty,
  sides: readonly TuneSide[]
): string | null {
  const style = styleOf(el);
  const [first, ...others] =
    property === "outline-width"
      ? [style.getPropertyValue("outline-style")]
      : sides.map((side) => style.getPropertyValue(`border-${side}-style`));
  return (first === "none" || first === "hidden") &&
    others.every((one) => one === "none" || one === "hidden")
    ? first
    : null;
}

/** A link of the read as the host reads it (core stage-tune `TuneLink`). */
const tuneLinkOf = (el: Element, link: Link, at: number): TuneLink => ({
  variable: at === 0 ? null : link.name,
  set: declaredOf(link),
  token: link.setter ? varOf(valueOfSetter(link.setter)) : null,
  holder: link.holder && link.holder !== el ? holderOf(link.holder) : null,
  bearer: ((bearer) => (bearer ? holderOf(bearer) : null))(bearerOf(link)),
});

/** The elements that hand `el` the values it reads: each one it inherits from, and each that carries the class that styles it. */
const handersOf = (el: Element, said: Read): Element[] => [
  ...new Set(
    [...said.answers.values()].flatMap((answer) =>
      answer.links.flatMap((link) =>
        [link.holder, bearerOf(link)].filter(
          (one): one is Element => one !== null && one !== el
        )
      )
    )
  ),
];

/** The elements a part's walk passed: the element, and where it inherits, by the longhand's nature or by name (`border-radius: inherit`), each ancestor up to its holder. */
function walkedOf(el: Element, part: ChosenPart): Element[] {
  const holder = part.answer.links[0]?.holder ?? null;
  const out = [el];
  if (inheritsLonghand(part.longhand) || (holder && holder !== el)) {
    for (
      let at = flatParent(el);
      at && out.at(-1) !== holder;
      at = flatParent(at)
    ) {
      out.push(at);
    }
  }
  return out;
}

/** The displays whose boxes lay their children out with a gap between them: flex and grid, block or inline. */
const GAP_DISPLAYS = /\b(?:flex|grid)\b/u;

/** Whether `el` lays its children out with a gap between them: a flex or grid container, or a multi-column box; a gap anywhere else moves nothing. */
function laysOutGap(el: Element): boolean {
  const style = styleOf(el);
  return (
    GAP_DISPLAYS.test(style.getPropertyValue("display")) ||
    style.getPropertyValue("column-count") !== "auto" ||
    style.getPropertyValue("column-width") !== "auto"
  );
}

/** What the parts read of the element: whether it lays its children out with a gap, and whether its lines are drawn. */
const PART_NAMES = [
  "column-count",
  "column-width",
  "display",
  "outline-style",
  ...["top", "right", "bottom", "left"].map((side) => `border-${side}-style`),
];

/** The read's answers grouped into parts, a property a step: each field's sides by the declaration that sets them; a gap only where the element lays its children out with one ({@link laysOutGap}). The first pick after Tune comes on paid 12 to 13 ms for them in one task in WebKit with 400 rows more. */
function* partsSteps(el: Element, said: Read): Steps<ChosenPart[]> {
  const animated = animatedOn(el);
  const gap = laysOutGap(el);
  const out: ChosenPart[] = [];
  for (const property of TUNE_PROPERTIES) {
    yield;
    out.push(...propertyParts(el, said, property, animated, gap));
  }
  return out;
}

/** One property's parts ({@link partsSteps}). */
function propertyParts(
  el: Element,
  said: Read,
  property: TuneProperty,
  animated: ReturnType<typeof animatedOn>,
  gap: boolean
): ChosenPart[] {
  return (property === "gap" && !gap ? [] : TUNE_FIELDS[property]).flatMap(
    ({ field, sides }) =>
      sidesBySetter(said, property, sides as readonly TuneSide[]).map((one) =>
        chosenPart(el, said, animated, { ...one, field, property })
      )
  );
}

/** The part of a field whose `sides` `answer` sets. */
function chosenPart(
  el: Element,
  said: Read,
  animated: ReturnType<typeof animatedOn>,
  of: Pick<ChosenPart, "answer" | "field" | "property" | "sides">
): ChosenPart {
  const { answer, field, property, sides } = of;
  const longhand = longhandOf(property, sides[0] ?? "all");
  const value = said.values.get(longhand) ?? "";
  const blind = blindOf(animated, answer, property, longhand);
  return {
    answer,
    blind,
    each: sideValuesOf(said, property, sides),
    field,
    longhand,
    property,
    sides,
    traced: null,
    value,
    winner: blind
      ? null
      : {
          property,
          sides,
          value,
          chain: answer.links.map((link, at) => tuneLinkOf(el, link, at)),
          widths: false,
          runnerUp: runnerUpOf(el, said.runnersUp.get(longhand)),
          classGone: runnerUpOf(el, said.classGone.get(longhand)),
          ...(LINE_WIDTHS.has(property)
            ? { hidden: lineHiddenOn(el, property, sides) }
            : {}),
        },
  };
}

/** `parts` with each the host says several declarations set in source (`apart`) as one part for each: a browser lists sides written one by one under the shorthand they make up, so the read has them as one's. */
function partsApart(
  el: Element,
  said: Read,
  parts: readonly ChosenPart[],
  apart: NonNullable<TuneTraced["apart"]>
): ChosenPart[] {
  const animated = animatedOn(el);
  const asked = parts.filter(({ winner }) => winner);
  const split = new Map(
    apart.map(({ sides, winner }) => [asked[winner], sides])
  );
  return parts.flatMap(
    (part) =>
      split
        .get(part)
        ?.map((sides) => chosenPart(el, said, animated, { ...part, sides })) ??
      part
  );
}

/** A source the host offered for a part at a scope, with its key and its offer's outcome. */
interface OfferedSource {
  key: string;
  kind: TuneOffer<TuneSource>["kind"];
  /** Which link of the part's chain it writes over: a change's as the host placed it, a Remove's the winning declaration. */
  link: number;
  p: number;
  part: ChosenPart;
  s: number;
  scope: TuneScope;
  source: TuneSource;
  traced: TuneTracedWinner;
}

/** Every source the host offered, of every part the page can see through: each change's, and each Remove's that adds a class, which is proven as a change is. */
function offeredSources(one: { parts: ChosenPart[] }): OfferedSource[] {
  return one.parts.flatMap((part, p) => {
    const { traced } = part;
    if (!traced || part.blind) {
      return [];
    }
    return (["line", "every"] as const).flatMap((scope) => {
      const offer = traced.offers.change[scope];
      const remove = traced.offers.remove[scope];
      const added = addedOf(remove?.sources[0]);
      const said = { p, part, scope, traced };
      return [
        ...offer.sources.map((source, s) => ({
          ...said,
          key: sourceKey(p, scope, s),
          kind: offer.kind,
          link: traced.link,
          s,
          source,
        })),
        ...(remove && added
          ? [
              {
                ...said,
                key: removalKey(p, scope),
                kind: remove.kind,
                link: 0,
                s: 0,
                source: added.source,
              },
            ]
          : []),
      ];
    });
  });
}

/**
 * Writes whose files reached the page and didn't show, by element, part
 * and scope ({@link failedKey}), with why: the panel puts each back (plan
 * 3.5), and the page offers it to the agent from then on, across reads.
 */
const failedWrites = new Map<string, string>();

/** A part's write at a scope as the failed writes name it: the line the element is asked with, its property, sides and scope. */
const failedKey = (
  one: { anchor: Element | null; root: string },
  change: Pick<TuneChange, "property" | "scope" | "sides">,
  action: "change" | "remove" = "change"
): string | null => {
  const stamp = one.anchor ? stampOf(one.anchor) : null;
  return stamp
    ? `${keyOf(stamp, one.root)}|${change.property}|${[...change.sides].sort().join(",")}|${change.scope}|${action}`
    : null;
};

/** How many of the element's use sites a brief names, innermost first: past them the chain is the app's shell. */
const USES_SAID = 4;

/** What the page says of the chosen element and a part when it writes the agent's brief itself (the host was asked nothing, or didn't answer). */
function pageBrief(
  one: Chosen,
  part: ChosenPart,
  scope: TuneScope,
  action: "change" | "remove"
): string {
  const anchor = one.anchor ? stampOf(one.anchor) : null;
  const [link] = part.answer.links;
  const declared = link ? declaredOf(link) : null;
  let said = "the browser's default";
  if (declared?.kind === "rule") {
    said = `\`${declared.selector} { ${declared.property}: ${declared.text} }\`${declared.sheet ? ` in ${declared.sheet}` : ""}`;
  } else if (declared?.kind === "inline") {
    said = `its style attribute (\`${declared.property}: ${declared.text}\`)`;
  }
  return words.brief({
    action,
    at: `${anchor && one.anchor ? placeWords(anchor, callsOf(one.anchor)) : "an element with no source line"} (<${one.el.localName}>)`,
    uses: one.anchor
      ? callsOf(one.anchor)
          .filter((call) => !call.file.includes("/node_modules/"))
          .slice(0, USES_SAID)
          .map((call) => useSaid(call, one.root))
      : [],
    property: part.property,
    value: part.value,
    scope,
    declared: said,
    candidates: [],
  });
}

/** The ask of a drawing whose answer is none's: a panel's own count from 1. */
const NO_ASK = 0;
/** An ask of the host's of no element: of places, or of a CSS Module's names. */
const NO_ELEMENT: TuneAsk = {
  attributeClasses: null,
  calls: [],
  classes: [],
  declared: [],
  flow: "lt",
  stamp: { column: 0, file: "", line: 0 },
  tag: "",
  utilities: null,
  width: 0,
  winners: [],
};
/** The files, from the toolchain root, of the rules a part's writes at every use stand in. */
const ruleFiles = (traced: TuneTracedWinner | null): string[] =>
  Object.values(traced?.offers.change ?? {}).flatMap(({ sources }) =>
    sources.flatMap(({ files, reach }) => (reach.kind === "rule" ? files : []))
  );
/** The rules a check names, renamed as the CSS Modules among them serve their classes `now`. */
const renameChecked = (check: KeptCheck, now: ServedNames): void => {
  const was = check.modules ?? {};
  for (const { each, written } of check.changes) {
    if (written?.rule) {
      written.rule = servedNow(written.rule, was, now);
    }
    for (const { stands: held } of each) {
      if (held) {
        held.rule = servedNow(held.rule, was, now);
      }
    }
  }
  check.modules = { ...was, ...now };
};

/** Each part's own source as the page last wrote it, with the steps it is of: what is read of a source (its still steps) is kept by it. */
const pageSources = new WeakMap<
  ChosenPart,
  { source: TuneSource; steps: TuneStep[] | undefined }
>();

/** A source only drawn, on the element alone: an `agent` offer the page makes itself. */
const pageSource = (one: Chosen, part: ChosenPart): TuneSource => {
  const steps = one.steps.get(part.property);
  const kept = pageSources.get(part);
  if (kept && kept.steps === steps) {
    return kept.source;
  }
  // The value a step carries where the page can't resolve its token (core `STEP_NAME`).
  const carried = new Map(
    one.scales[part.property]?.map(({ token, value }) => [token, value])
  );
  const source: TuneSource = {
    at: "",
    set: shownSetter(part.answer.links[0]?.setter ?? null),
    covers: { from: null, to: null },
    beaten: null,
    reach: { kind: "rule" },
    files: [],
    note: null,
    preview: {
      kind: "inline",
      replaces: null,
      steps: Object.fromEntries(
        (steps ?? []).map((step) => [
          step.token,
          part.sides.map((side): [string, string] => [
            longhandOf(part.property, side),
            carried.get(step.token) ?? `var(${step.token})`,
          ]),
        ])
      ),
      css: {},
      band: null,
      typed: drawnBeside(
        part.property,
        part.sides,
        LINE_WIDTHS.has(part.property)
          ? (part.winner?.hidden ??
              lineHiddenOn(one.el, part.property, part.sides))
          : null
      ),
    },
    plan: "",
  };
  pageSources.set(part, { source, steps });
  return source;
};

/** Why the page stands behind none of a part's writes: it can't see through the value, or the host gave no answer; null where it can. */
const blindOn = (one: Chosen, part: ChosenPart): string | null =>
  part.blind ?? (part.traced ? null : (one.unanswered?.words ?? words.unseen));

/**
 * A part's change offer at a scope, as the page stands behind it (plan
 * section 2): the host's; a write the page can't prove (it can't see
 * through the value, "it wins" or "it moves" fails, its first drawing
 * didn't move the element), the agent's with the page's words; places of
 * which one isn't proven to win on the element likewise, each place being
 * a write he picks; the page's own agent offer where the host was asked
 * nothing or didn't answer. The one place the page decides what a control
 * does.
 */
function changeOfferOf(
  one: Chosen,
  p: number,
  scope: TuneScope
): TuneOffer<TuneSource> | null {
  const part = one.parts[p];
  if (!part) {
    return null;
  }
  const host = part.traced?.offers.change[scope] ?? null;
  const unplaced = unplacedBearer(part);
  if (unplaced) {
    return {
      kind: "agent",
      sources: [pageSource(one, part)],
      why: unplaced,
      brief: pageBrief(one, part, scope, "change"),
    };
  }
  const failed = failedKey(one, {
    property: part.property,
    sides: part.sides,
    scope,
  });
  const why =
    blindOn(one, part) ??
    (failed ? failedWrites.get(failed) : undefined) ??
    editedWhy(one, p, scope, false) ??
    one.demoted.get(`${p}:${scope}`) ??
    (host && host.kind !== "agent"
      ? (host.sources
          .map((_, s) => one.verdicts.get(sourceKey(p, scope, s)) ?? null)
          .find((verdict) => verdict !== null) ?? null)
      : null);
  if (host && (host.kind === "agent" || why === null)) {
    return host;
  }
  // What the host's source can't do isn't drawn by it either: what is asked of the agent is, on the element alone.
  return {
    kind: "agent",
    sources: [pageSource(one, part)],
    why: why ?? words.unseen,
    brief: host?.brief ?? pageBrief(one, part, scope, "change"),
  };
}

/** Why a Remove the host writes isn't proven on the page: the class it adds doesn't win, or the read can't see what a deletion leaves; null where it is. */
function removeVerdict(
  one: Chosen,
  p: number,
  scope: TuneScope,
  removal: TuneRemoval | undefined
): string | null {
  if (addedOf(removal)) {
    return one.verdicts.get(removalKey(p, scope)) ?? null;
  }
  const part = one.parts[p];
  // A value the element inherits (from `<body>`, which no place names) is taken off what holds it, read once the Remove is first drawn.
  const own = part?.answer.links[0]?.holder === one.el;
  return !own ||
    part.sides.every((side) =>
      fallsTo(one.el, longhandOf(part.property, side), removal, one.read)
    )
    ? null
    : words.unseen;
}

/** Whether a Remove of a part would take something away: the element shows otherwise without it ({@link Chosen.stays}), and, where the host was asked nothing (`host` undefined), a value of its own is set there. */
function removable(
  one: Chosen,
  p: number,
  host: TuneOffer<TuneRemoval> | undefined
): boolean {
  const [first] = one.parts[p]?.answer.links ?? [];
  return (
    !one.stays.has(p) &&
    (host !== undefined || Boolean(first?.setter && first.holder === one.el))
  );
}

/** A part's Remove offer at a scope, as the page stands behind it ({@link changeOfferOf}); null where nothing on the element sets the value, or the element shows as it does now without it ({@link Chosen.stays}). A write whose keep would refuse a place it deletes ({@link apartWhy}) is the agent's. */
function removeOfferOf(
  one: Chosen,
  p: number,
  scope: TuneScope
): TuneOffer<TuneRemoval> | null {
  const offered = ownRemoveOffer(one, p, scope);
  const why = offered?.kind === "write" ? apartWhy(one, p, scope) : null;
  return offered && why !== null
    ? { kind: "agent", sources: offered.sources, why, brief: offered.brief }
    : offered;
}

/** The places a removal deletes, read off its host plan once; none for one that adds a class (the runner-up's). */
const spansRead = new WeakMap<TuneRemoval, TuneRemoveSpan[]>();
const spansOf = (removal: TuneRemoval | undefined): TuneRemoveSpan[] => {
  if (!removal || addedOf(removal)) {
    return [];
  }
  const read = spansRead.get(removal) ?? removePlanOf(removal.plan)?.spans;
  spansRead.set(removal, read ?? []);
  return read ?? [];
};

/**
 * Why a part's Remove written at a scope can't be kept: a place it deletes
 * that can't take off every side the field's Remove takes there, the sides
 * of each of the field's parts whose Remove is written there too, which a
 * keep deletes as one (core `spanAfter`, the writer's own rule); null where
 * each place can.
 */
function apartWhy(one: Chosen, p: number, scope: TuneScope): string | null {
  const part = one.parts[p];
  const mine = spansOf(ownRemoveOffer(one, p, scope)?.sources[0]);
  if (!part || mine.length === 0) {
    return null;
  }
  const goes = new Map<string, TuneSide[]>();
  for (const [q, other] of one.parts.entries()) {
    if (other.property !== part.property || other.field !== part.field) {
      continue;
    }
    const theirs = ownRemoveOffer(one, q, scope);
    if (theirs?.kind !== "write") {
      continue;
    }
    for (const span of spansOf(theirs.sources[0])) {
      const key = spanKeyOf(span);
      goes.set(key, [...(goes.get(key) ?? []), ...other.sides]);
    }
  }
  for (const span of mine) {
    const taken = goes.get(spanKeyOf(span)) ?? part.sides;
    if (spanAfter(span, part.property, taken) === null) {
      return words.removeApart(
        span.text,
        sidesInOrder(
          part.property,
          span.sides.filter((side) => taken.includes(side))
        ).join(", ")
      );
    }
  }
  return null;
}

/** A part's Remove offer at a scope before the places it deletes are weighed together ({@link removeOfferOf}). */
function ownRemoveOffer(
  one: Chosen,
  p: number,
  scope: TuneScope
): TuneOffer<TuneRemoval> | null {
  const part = one.parts[p];
  if (!part) {
    return null;
  }
  const host = part.traced ? part.traced.offers.remove[scope] : undefined;
  const [first] = part.answer.links;
  const own: TuneRemoval = {
    at: "",
    set: shownSetter(first?.setter ?? null),
    note: null,
    alone: part.sides,
    covers: { from: null, to: null },
    reach: [{ kind: "rule" }],
    files: [],
    plan: "",
  };
  // Without the class's own declarations the read can't tell what taking it away leaves: what a Remove falls back to, and whether it moves anything.
  const unplaced = unplacedBearer(part);
  if (unplaced) {
    return {
      kind: "agent",
      sources: [own],
      why: unplaced,
      brief: pageBrief(one, part, scope, "remove"),
    };
  }
  if (host === null || !removable(one, p, host)) {
    return null;
  }
  const [removal] = host?.sources ?? [];
  const failed = failedKey(
    one,
    { property: part.property, sides: part.sides, scope },
    "remove"
  );
  const why =
    blindOn(one, part) ??
    (failed ? failedWrites.get(failed) : undefined) ??
    editedWhy(one, p, scope, true) ??
    one.demoted.get(removalKey(p, scope)) ??
    (host?.kind === "write" &&
    removal &&
    !(removal.reach.every((rule) => rule.kind === "rule") || stampOf(one.el))
      ? words.noLine
      : null) ??
    (host?.kind === "write" ? removeVerdict(one, p, scope, removal) : null);
  if (host && (host.kind !== "write" || why === null)) {
    return host;
  }
  return {
    kind: "agent",
    sources: host?.sources ?? [own],
    why: why ?? words.unseen,
    brief: host?.brief ?? pageBrief(one, part, scope, "remove"),
  };
}

/** Why a change loses to what sets the value there, by its name (`by`); where none is known, only that it isn't proven. */
const beatenBy = (by: string): string =>
  by ? words.beaten(by) : words.unproven;

/** Why a change of `part` that nothing is known to win over moves nothing on `el`: the line it sizes isn't drawn, or it gives the value no other. */
const unmovedWords = (
  el: Element,
  { property, sides }: Pick<ChosenPart, "property" | "sides">
): string =>
  LINE_WIDTHS.has(property) && lineHiddenOn(el, property, sides) !== null
    ? words.noLineStyle(
        property === "outline-width" ? "outline-style" : "border-style"
      )
    : words.unmoved(property);

/** A source the proofs refuse, in the panel's words. */
const refusalWords = (
  won: Exclude<ReturnType<typeof itWins>, { wins: true }>,
  set: string
): string => {
  if (won.code === "beaten") {
    return beatenBy(won.by || set);
  }
  if (won.code === "untold") {
    return words.mayBeBeaten([won.by], 0);
  }
  return won.code === "band" ? words.outOfBand : words.unproven;
};

/** A Remove that adds a class (plan 3.6), as the change it is drawn, proven and kept as: its source, and the step it writes; null for a deletion. */
function addedOf(
  removal: TuneRemoval | undefined
): { source: TuneSource; step: string } | null {
  if (!(removal?.adds && removal.step)) {
    return null;
  }
  const [reach] = removal.reach;
  return {
    source: {
      at: removal.at,
      set: removal.set,
      covers: removal.covers,
      beaten: null,
      reach: reach ?? { kind: "rule" },
      files: removal.files,
      note: removal.note,
      preview: removal.adds,
      plan: removal.plan,
    },
    step: removal.step,
  };
}

/** The runner-ups a read gave an element, its winners' declarations gone or their whole class. */
type RunnersUp = Pick<Read, "classGone" | "runnersUp">;

/**
 * What `el` falls back to for `longhand` once `removal` is made: the class a
 * merge had dropped for the one deleted, else its runner-up, read with that
 * class gone where a class is what goes.
 */
function fallsTo(
  el: Element,
  longhand: string,
  removal: TuneRemoval | undefined,
  runners: RunnersUp
): Fallback | null {
  const back = removal?.back?.gives[longhand];
  if (removal?.back && back) {
    return { kind: "rule", from: removal.back.class, declaration: back };
  }
  const next =
    (removal?.gone ? runners.classGone.get(longhand) : undefined) ??
    runners.runnersUp.get(longhand);
  return fallbackOf(el, longhand, next, inheritsLonghand(longhand));
}

/** A side of a removable part set on the chosen element itself, with what it falls back to. */
interface FallbackAsk {
  fallback: Fallback;
  longhand: string;
  p: number;
  /** The deletion that gives it; undefined where each scope adds a class that gives the same. */
  removal: TuneRemoval | undefined;
  side: TuneSide;
}

/** An ask with what it falls back to. */
interface Fallen {
  ask: FallbackAsk;
  back: TuneFallback;
}

/** Every side of each removable part set on the element itself, with its fallback from the read's runner-up (3.2 d): sides set as one may fall to different rules (`m-0` over `mb-4`). */
function fallbackAsks(one: Chosen): FallbackAsk[] {
  return one.parts.flatMap((part, p) => {
    const [first] = part.answer.links;
    const offers = (["every", "line"] as const).flatMap(
      (scope) => removeOfferOf(one, p, scope) ?? []
    );
    if (
      part.blind ||
      offers.length === 0 ||
      first?.holder !== one.el ||
      !first.setter
    ) {
      return [];
    }
    // What deleting it gives, where a scope deletes it: the other adds the class that gives the same.
    const deletes = offers.find(
      (offer) => offer.kind === "write" && !addedOf(offer.sources[0])
    );
    const removal = deletes?.sources[0];
    return part.sides.flatMap((side) => {
      const longhand = longhandOf(part.property, side);
      const fallback = fallsTo(one.el, longhand, removal, one.read);
      return fallback ? [{ fallback, longhand, p, removal, side }] : [];
    });
  });
}

/** Fallbacks by how each is read: off the parent (inherited), on a measure node (an inherited longhand's other declaration), or inline on the element. */
function fallbackKinds(asks: FallbackAsk[]): {
  inherited: FallbackAsk[];
  inMeasure: FallbackAsk[];
  onEl: FallbackAsk[];
} {
  return {
    inherited: asks.filter((ask) => ask.fallback.kind === "inherited"),
    inMeasure: asks.filter(
      (ask) =>
        ask.fallback.kind !== "inherited" && inheritsLonghand(ask.longhand)
    ),
    onEl: asks.filter(
      (ask) =>
        ask.fallback.kind !== "inherited" && !inheritsLonghand(ask.longhand)
    ),
  };
}

/** The distinct class lists of some elements: each with which way the text of those that have it runs, and how many they are. */
type ClassLists = {
  classes: string[];
  count: number;
  flow: Flow;
}[];

/** A change's key among the parts' sources, or its removal's. */
const changeKeyOf = (p: number, change: TuneChange): string =>
  isRemoveStep(change.step)
    ? removalKey(p, change.scope)
    : sourceKey(p, change.scope, change.source);

/** The longhands a gate reads for a change: every side of its part for a Remove (one gate answers for each side he takes), else the part's first. */
const movedLonghands = (change: TuneChange, part: ChosenPart): string[] =>
  isRemoveStep(change.step)
    ? part.sides.map((side) => longhandOf(change.property, side))
    : [part.longhand];

/** The longhands a change sets once written: the sides a Remove takes, or the change's own. */
const setLonghands = (change: TuneChange): string[] =>
  (isRemoveStep(change.step)
    ? (removedSides(change.step, change.sides) ?? [])
    : change.sides
  ).map((side) => longhandOf(change.property, side));

/** Which way the chosen element's text and lines run. */
const flowIn = (one: Chosen): Flow => one.read.flows.get(one.el) ?? "lt";

/** Whether what a change writes (`source`), or takes away of what `won` sets, says its sides by the text's direction. */
const saysLogically = (
  source: TuneSource | null,
  won: Setter | null
): boolean => {
  const names = source
    ? (Object.values(source.preview.steps)[0] ?? []).map(([name]) => name)
    : [won && won.kind === "rule" ? won.declaration.declared : ""];
  return names.some(isLogicalName);
};

/** A plan as an element whose text runs `to` takes it: its sides the ones its logical names are there. */
const turnedPlan = (plan: GatePlan, from: Flow, to: Flow): GatePlan => {
  const turn = (longhand: string) => turnedLonghand(longhand, from, to);
  const { part, removal } = plan;
  const longhands = plan.longhands.map(turn);
  return {
    ...plan,
    longhands,
    names: plan.names === plan.longhands ? longhands : plan.names,
    part: {
      ...part,
      longhand: turn(part.longhand),
      sides: part.sides.map((side) =>
        turnedSide(part.property, side, from, to)
      ),
    },
    removal: removal?.back
      ? {
          ...removal,
          back: {
            ...removal.back,
            gives: Object.fromEntries(
              Object.entries(removal.back.gives).map(([longhand, gives]) => [
                turn(longhand),
                gives,
              ])
            ),
          },
        }
      : removal,
  };
};

/** Of what a gate's element falls back to on every side, those a Remove takes there (`longhands`); and what goes with the class, where the class goes whole. */
const takenOf = (
  change: TuneChange,
  longhands: readonly string[],
  gives: [string, string][]
): [string, string][] => {
  const whole = longhands.length === change.sides.length;
  return gives.filter(([name]) =>
    name.startsWith("--") ? whole : longhands.includes(name)
  );
};

/** Declarations added to what a drawing sets on `el`. */
const addDrawn = (
  drawing: Drawing,
  el: Element,
  declarations: [string, string][]
): void => {
  drawing.drawn.set(el, [...(drawing.drawn.get(el) ?? []), ...declarations]);
};

/** A fallback as the panel reads it (core stage-tune `TuneFallback`). */
const fallbackRead = (ask: FallbackAsk, value: string): TuneFallback =>
  ask.fallback.kind === "rule"
    ? { kind: "rule", from: ask.fallback.from, value }
    : { kind: "default", from: null, value };

/** Each part's fallbacks, the sides that fall to the same value from the same place as one. */
function fallbacksBySide(
  said: readonly Fallen[]
): Map<number, TuneSideFallback[]> {
  const out = new Map<number, TuneSideFallback[]>();
  for (const { ask, back } of said) {
    const had = out.get(ask.p) ?? [];
    const alike = had.find(
      (one) =>
        one.from === back.from &&
        one.kind === back.kind &&
        one.value === back.value
    );
    if (alike) {
      alike.sides.push(ask.side);
    } else {
      out.set(ask.p, [...had, { ...back, sides: [ask.side] }]);
    }
  }
  return out;
}

/** What a gate reads for one change ({@link Gate}). */
interface GatePlan {
  /** The class it adds to elements that keep their own; null for a change that adds none, or one whose rule isn't told. */
  adds: AddedClass | null;
  /** The Removes that go with a deletion, as {@link Gate.with} says them. */
  beside: string;
  /** Every declaration the change writes over: the winner's, first, and each that has its body ({@link bodiesOf}); none where no rule sets it. */
  bodies: readonly Body[];
  /** Whether what it writes over is a class an ancestor carries (`space-y`), which moves what stands under that one. */
  borne: boolean;
  /** What a merge drops for it ({@link Gate.drops}). */
  drops: Drops;
  key: string;
  /** Whether what it writes or takes away says its sides by the text's direction: each element takes it on its own side. */
  logical: boolean;
  longhands: string[];
  may: MayReach;
  names: string[];
  part: ChosenPart;
  reach: Element[];
  /** What a deletion takes away; undefined for a change, or a Remove that adds a class. */
  removal: TuneRemoval | undefined;
  source: TuneSource | null;
  /** The custom properties that go with a deleted class and that some rule's value for the part reads: each falls back with it. */
  takes: string[];
  /** Whether a rule with the body may be on the page unseen ({@link Bodies}). */
  unsure: boolean;
  /** For a step, the custom properties its class declares: read on each element it lands on, where they stand whether or not its sides do. */
  variables: string[];
  /** For a deletion, the other Removes of the property that go with it. */
  with: readonly Beside[];
  won: Setter | null;
}

/** Another Remove of the same property made with one, which may delete what that one would fall back to (`px-4 pr-0`, both sides removed: `pr-0`'s is not `px-4`'s 16px). */
interface Beside {
  /** The rules whose declaration it deletes. */
  entries: readonly Entry[];
  /** The class it takes off, where it deletes one. */
  gone: string | null;
  key: string;
  /** Whether its sides are said by logical names ({@link GatePlan.logical}). */
  logical: boolean;
  property: TuneProperty;
  /** The elements it takes a class off; null where it deletes a rule's declaration, wherever that stands. */
  reach: ReadonlySet<Element> | null;
  /** The sides it writes again where it stands. */
  stays: readonly TuneSide[];
}

/** The Removes of `changes` that go with `change`, itself a Remove, of the same property. */
const removedBeside = (
  change: TuneChange,
  changes: readonly TuneChange[]
): TuneChange[] =>
  isRemoveStep(change.step)
    ? changes.filter(
        (other) =>
          other !== change &&
          other.property === change.property &&
          other.sides.join() !== change.sides.join() &&
          isRemoveStep(other.step)
      )
    : [];

/** A Remove as another's gate is known by it. */
const besideKey = (p: number, change: TuneChange): string =>
  `${removalKey(p, change.scope)}:${(removedSides(change.step, change.sides) ?? []).join()}`;

/** Whether `by` deletes what `link` says gives `el` its `longhand`; `from` is the chosen element's flow, whose sides its plan names. */
const deletesOn = (
  by: Beside,
  el: Element,
  longhand: string,
  link: Link | undefined,
  from: Flow
): boolean => {
  const setter = link?.holder === el ? link.setter : null;
  if (setter?.kind !== "rule" || by.reach?.has(el) === false) {
    return false;
  }
  const { entry } = setter.declaration;
  if (
    !(by.gone
      ? selectorHasClass(entry.whole, by.gone)
      : by.entries.some(
          ({ number, whole }) =>
            number === entry.number && whole === entry.whole
        ))
  ) {
    return false;
  }
  const { direction, writingMode } = styleOf(el);
  const at = by.logical
    ? turnedLonghand(longhand, flowOf(writingMode, direction), from)
    : longhand;
  return !by.stays.some((side) => longhandOf(by.property, side) === at);
};

/** What a deletion's read leaves out: the rules of what it deletes and of what `by` does, and the classes that go with them; nothing for a change. */
const goneWith = (
  { bodies, removal, source }: GatePlan,
  by: readonly Beside[]
): { gone: string[]; off: Entry[] | null } => ({
  off:
    source === null && bodies.length > 0
      ? [
          ...bodies.map(({ declaration }) => declaration.entry),
          ...by.flatMap(({ entries }) => entries),
        ]
      : null,
  gone: [removal?.gone, ...by.map(({ gone }) => gone)].filter(
    (name) => typeof name === "string"
  ),
});

/** The elements of `readings` that would fall back to what one of `besides` deletes, by the Removes met there so far (`past`), each with the longhands it is so for. */
function metBesides(
  besides: readonly Beside[],
  longhands: readonly string[],
  readings: ReadonlyMap<Element, Reached>,
  from: Flow,
  past: Map<Element, Set<Beside>>
): Iterable<{ by: readonly Beside[]; els: Map<Element, string[]> }> {
  const met = new Map<
    string,
    { by: readonly Beside[]; els: Map<Element, string[]> }
  >();
  for (const [el, { runnersUp }] of readings) {
    const by = new Set(past.get(el));
    const sides = longhands.filter((longhand) => {
      const more = besides.filter((one) =>
        deletesOn(one, el, longhand, runnersUp.get(longhand), from)
      );
      for (const one of more) {
        by.add(one);
      }
      return more.length > 0;
    });
    if (sides.length > 0) {
      past.set(el, by);
      const key = [...by].map((one) => one.key).join(" ");
      const group = met.get(key) ?? { by: [...by], els: new Map() };
      group.els.set(el, sides);
      met.set(key, group);
    }
  }
  return met.values();
}

/** `read`'s runner-up of each of `longhands` in place of `reading`'s. */
function takeRunnersUp(
  reading: Reached | undefined,
  read: Reached | undefined,
  longhands: readonly string[]
): void {
  for (const longhand of longhands) {
    const next = read?.runnersUp.get(longhand);
    if (next) {
      reading?.runnersUp.set(longhand, next);
    } else {
      reading?.runnersUp.delete(longhand);
    }
  }
}

/** The custom properties that come or go with what a gate's change writes on `els`: its class's own that count there, or those of the class a deletion takes (a corner class says its radius to the corners inside it). */
const customsWith = (
  plan: GatePlan,
  holds: Holds,
  els: readonly Element[]
): string[] => {
  const { bodies, removal, source } = plan;
  const gives = Object.values(source?.preview.steps ?? {})[0] ?? [];
  const declared = source
    ? els.flatMap((el) => holds.on(el, gives).map(([name]) => name))
    : [...((removal?.gone && bodies[0]?.declaration.entry.rule?.style) || [])];
  return [...new Set(declared)].filter((name) => name.startsWith("--"));
};

/** The trees `reach` stands in: each element's document, and each shadow root on its way up. */
function rootsOfReach(reach: Element[]): Root[] {
  const roots = new Set<Root>();
  for (const el of reach) {
    for (let at: Node | null = el; at;) {
      const root = at.getRootNode();
      if (
        !(isA(root, "Document") || isA(root, "ShadowRoot")) ||
        roots.has(root)
      ) {
        break;
      }
      roots.add(root);
      at = isA(root, "ShadowRoot") ? root.host : null;
    }
  }
  return [...roots];
}

/** The body ({@link bodiesOf}) that is what sets a value, as `setter` names it; undefined where none of them is. */
const bodyOn = (plan: GatePlan, setter: Setter | null): Body | undefined =>
  plan.bodies.find(
    ({ declaration }) =>
      setterKey(setter) === setterKey({ declaration, kind: "rule" })
  );

/** What a declaration gives a longhand as written, a shorthand's part of it; null for one the browser can't take apart (a shorthand with a `var()`). */
function givenBy(
  [property, value]: readonly [string, string],
  longhand: string
): string | null {
  const { style } = document.createElement("div");
  style.setProperty(property, value);
  return style.getPropertyValue(longhand) || null;
}

/** Whether `el`'s own winner for `name` is the declaration `plan` writes over (or, writing over a style, its style). */
const ownIs = (
  plan: GatePlan,
  el: Element,
  reading: Reached,
  name: string
): boolean => {
  const first = reading.answers.get(name)?.links[0] ?? null;
  if (first?.holder !== el) {
    return false;
  }
  // As parts are told apart ({@link setterKey}): a shorthand's sides are one declaration, each a longhand of its own to the CSSOM.
  return plan.won
    ? setterKey(first.setter) === setterKey(plan.won) ||
        bodyOn(plan, first.setter) !== undefined
    : first.setter?.kind === "inline";
};

/** Whether a write puts a class of its own in an element's literal, under a width, beside the one it edits (core `ADDED`). */
const standsBeside = ({ reach }: TuneSource): boolean =>
  reach.kind !== "rule" && Boolean(reach.added);
/** Whether that class is drawn in the place of the one it edits. */
const addsClass = (source: TuneSource): boolean =>
  source.preview.kind === "after" && standsBeside(source);

/** Whether a source adds a class to elements that keep their own: it wins on each by where Tailwind prints it (tune-lands.ts). */
const landsClass = (source: TuneSource): boolean =>
  source.preview.kind === "utilities" || addsClass(source);

/** The class `source` adds, by the rule it is printed as: its own CSS, or, drawn in the place of the class it stands beside, the rule of that one (`won`); null where neither says. */
function classAdded(
  source: TuneSource,
  names: readonly string[],
  won: Setter | null,
  places: ClassPlaces,
  doc: Document
): AddedClass | null {
  const { css, kind, replaces } = source.preview;
  if (kind === "utilities") {
    const rule = printedRule(Object.values(css)[0] ?? "", doc);
    const name = rule?.path
      .flatMap(selectorClasses)
      .find((one) => names.includes(one));
    return rule && name !== undefined
      ? { frames: rule.path, important: rule.important, name, places }
      : null;
  }
  if (!(replaces !== null && won?.kind === "rule")) {
    return null;
  }
  const { entry, important } = won.declaration;
  return {
    frames:
      entry.kind === "style" ? [...entry.path, entry.selector] : entry.path,
    important,
    name: replaces,
    places,
  };
}

/** The custom property a change writes over where it writes at a variable (a later link of the chain: `--card-spacing` that the padding reads); null where it writes the longhand's own declaration. */
const variableOf = (won: Setter | null): string | null => {
  const name = won?.kind === "rule" ? won.declaration.name : null;
  return name?.startsWith("--") ? name : null;
};

/**
 * Whether the written change wins longhand `longhand` on the element
 * `reading` read, past the change's own sides (a class that sets more than
 * the part: `space-y` its children's top margin beside their bottom):
 * where the rule it is written over sets the longhand, only where that
 * rule is what sets it there; else as the source's kind wins anything (a
 * class where it is printed, a style); null where that isn't told here.
 */
function winsBeside(
  plan: GatePlan,
  el: Element,
  reading: Reached,
  longhand: string,
  flow: Flow
): Wins | null {
  const { bodies, source, won } = plan;
  const own = reading.owns.get(longhand) ?? null;
  const entries = new Set([
    ...(won?.kind === "rule" ? [won.declaration.entry.number] : []),
    ...bodies.map(({ declaration }) => declaration.entry.number),
  ]);
  if (own?.kind === "rule" && entries.has(own.declaration.entry.number)) {
    return true;
  }
  const style = won?.kind === "rule" ? won.declaration.entry.rule?.style : null;
  const names = [
    longhand,
    ...logicalNamesOf(longhand, flow),
    ...shorthandsOf(longhand),
  ];
  if (style && names.some((name) => style.getPropertyValue(name) !== "")) {
    // The rule it takes the place of sets it, and something else wins it here: so does over the written one.
    return false;
  }
  if (source?.preview.kind === "utilities") {
    return addedWins(plan, el, reading, longhand);
  }
  if (source?.preview.kind === "inline") {
    return !(own?.kind === "rule" && own.declaration.important);
  }
  // A rule in the winner's place, or its own edited: which wins a longhand it doesn't set isn't told here.
  return null;
}

/**
 * The longhands a change's step declarations are not drawn on, on the
 * element `reading` read ({@link Gate.beside}), as the write leaves them
 * there: each of the part's sides another rule wins over the written change
 * (a table cell's `pr-0`, a button's `rounded-r-none`), and each longhand
 * past the change's sides (`space-y`'s top margin beside the bottom) the
 * written change doesn't win; and why one of them can't be told.
 */
function sidesLeft(
  plan: GatePlan,
  holds: Holds,
  el: Element,
  as: Element,
  reading: Reached,
  flow: Flow
): { doubt: Doubt | null; left: Set<string> } {
  const left = new Set<string>();
  const { part, source } = plan;
  if (!source) {
    return { doubt: null, left };
  }
  const own = new Set(
    part.sides.map((side) => longhandOf(part.property, side))
  );
  const wins = new Map<string, Wins | null>(
    el === as
      ? []
      : [...own].map((longhand) => [
          longhand,
          stepWinsOn(plan, el, reading, longhand),
        ])
  );
  for (const [name, value] of stepDeclared(source, holds, el)) {
    for (const longhand of longhandsOfName(name, value, flow)) {
      if (!own.has(longhand)) {
        wins.set(longhand, winsBeside(plan, el, reading, longhand, flow));
      }
    }
  }
  let doubt: Doubt | null = null;
  for (const [longhand, won] of wins) {
    if (won === false) {
      left.add(longhand);
    } else if (won !== null && isDoubt(won)) {
      doubt ??= won;
    }
  }
  return { doubt, left };
}

/** What a source's step declares on `el`, its typed value's `{value}` as a length: the names and longhands it sets there. */
const stepDeclared = (
  source: TuneSource,
  holds: Holds,
  el: Element
): [string, string][] =>
  holds
    .on(el, [
      ...(Object.values(source.preview.steps)[0] ?? []),
      ...source.preview.typed,
    ])
    .map(([name, value]) => [name, typedPut(value, "0px")]);

/** Of the variables a step's class declares ({@link GatePlan.variables}), those that stand on `el`, which its class lands on, where its sides don't: one nothing on the element itself sets (it comes down from an ancestor, or from nothing), or one the class wins there; or why one can't be told. */
function variablesStanding(
  plan: GatePlan,
  el: Element,
  reading: Reached
): Doubt | Set<string> {
  const out = new Set<string>();
  for (const name of plan.variables) {
    const wins = addedWins(plan, el, reading, name);
    if (isDoubt(wins)) {
      return wins;
    }
    if (wins) {
      out.add(name);
    }
  }
  return out;
}

/** Whether the written change wins any of the part's sides on a reach element: it is drawn there, and those it doesn't win are left as they stand ({@link sidesLeft}); why it can't be told where none is won and one can't be. */
function anySideWins(plan: GatePlan, el: Element, reading: Reached): Wins {
  const sides = plan.part.sides.map((side) =>
    stepWinsOn(plan, el, reading, longhandOf(plan.part.property, side))
  );
  return sides.includes(true) || (sides.find(isDoubt) ?? false);
}

/** Whether the rule the change was proven over on the chosen element, or one with its body, is what sets `longhand` on `el` too: for a variable, what sets the variable on the element itself (those that read it below move with it). */
function setAlike(
  plan: GatePlan,
  el: Element,
  reading: Reached,
  longhand: string
): boolean {
  const variable = variableOf(plan.won);
  if (variable) {
    return ownIs(plan, el, reading, variable);
  }
  const own = reading.owns.get(longhand);
  return (
    own?.kind === "rule" &&
    plan.bodies.some(
      (one) => own.declaration.entry.number === one.declaration.entry.number
    )
  );
}

/**
 * What sets a side of the part on `el` that a class written under a width
 * ({@link standsBeside}) would win there, where that isn't the class it
 * stands beside: a merge dropped that one for a class the element's use or
 * variant gives it (a list row's `py-0` over its recipe's `py-2`), and keeps
 * the one under a width. The old class moved nothing there, so its step may
 * not either. Undefined where there is none; null where nothing sets it.
 */
function overriddenOn(
  plan: GatePlan,
  el: Element,
  reading: Reached
): Setter | null | undefined {
  const { part, source } = plan;
  if (!(source && standsBeside(source))) {
    return undefined;
  }
  const side = part.sides
    .map((each) => longhandOf(part.property, each))
    .find(
      (longhand) =>
        !setAlike(plan, el, reading, longhand) &&
        stepWinsOn(plan, el, reading, longhand) === true
    );
  return side === undefined ? undefined : (reading.owns.get(side) ?? null);
}

/** Whether the written change wins side `longhand` on a reach element too (3.5a.1), as it does on the chosen one: its rule in the winner's place, its class where that is printed, or its style. An element may override one side of a part (a table cell's `pr-0`): each is judged on its own. */
function stepWinsOn(
  plan: GatePlan,
  el: Element,
  reading: Reached,
  longhand: string
): Wins {
  const { source } = plan;
  const own = reading.owns.get(longhand);
  if (!source) {
    return false;
  }
  const alike = setAlike(plan, el, reading, longhand);
  switch (source.preview.kind) {
    case "in-place":
      // By what gives the side there, never by the name it is declared under: the rule's `padding-inline` gives a left.
      return alike;
    case "utilities":
      // One whose rule styles what stands under the element that carries it (`space-y`) moves those the class it takes the place of does.
      return plan.adds && isBorne(plan.adds)
        ? alike || UNTOLD
        : addedWins(plan, el, reading, variableOf(plan.won) ?? longhand);
    case "inline":
      return !(own?.kind === "rule" && own.declaration.important);
    case "after":
      // In the winner's place: drawn where the winner's rule wins too, and a class of its own where a merge kept it past the winner's.
      return (
        alike ||
        (addsClass(source) &&
          addedWins(plan, el, reading, variableOf(plan.won) ?? longhand))
      );
  }
}

/** Whether the class a change adds is what sets `name` on `el` once it is there (tune-lands.ts). */
const addedWins = (
  { adds }: GatePlan,
  el: Element,
  reading: Reached,
  name: string
): Wins =>
  adds && !isBorne(adds) ? classWins(adds, el, reading, name) : UNTOLD;

/** Why a declaration a source gives, a step's or its typed value's, can't be told to count on `target`: a container condition the judge can't decide there, which no proof takes for told; null where every one is decided. */
const undecidedOn = (
  holds: Holds,
  source: TuneSource,
  target: Element
): string | null =>
  holds.undecided(target, [
    ...Object.values(source.preview.steps).flat(),
    ...source.preview.typed,
  ]);

/** Where the first of `els` that has a line in the project is used, or, used by no component, written; null for none. */
function usedAt(els: readonly Element[], root: string): string | null {
  for (const el of els) {
    const use = callsOf(el).find(({ file }) => !inPackage(file));
    const own = stampOf(el);
    if (use) {
      return useSaid(use, root);
    }
    if (own) {
      return `<${el.localName}> at ${placeSaid(own)}`;
    }
  }
  return null;
}

/** Why whether a change wins on every element it lands on can't be told: on the chosen one (`own`) first, else on the others, over what sets the value there. */
function doubtWords(
  doubts: ReadonlyMap<Element, Doubt>,
  { el: own, root }: Pick<Chosen, "el" | "root">
): string {
  const chosen = doubts.get(own);
  const said = chosen ? [chosen] : [...doubts.values()];
  const others = chosen ? 0 : said.length;
  const over = [
    ...new Set(said.flatMap(({ by }) => (by ? [shownSetter(by)] : []))),
  ];
  if (over.length === 0) {
    return chosen
      ? words.unproven
      : words.takesUntold(others, usedAt([...doubts.keys()], root));
  }
  return said.every(({ steps }) => steps)
    ? words.losesAtSteps(over, others)
    : words.mayBeBeaten(over, others);
}

/** Whether two elements carry the same ones of the classes a removal's class hides, or that stand with one it hides (core `hides`): what comes back on one once it is gone comes back on the other. */
const hidesAlike = (
  a: Element,
  b: Element,
  hides: TuneRemoval["hides"]
): boolean =>
  (hides ?? [])
    .flat()
    .every((one) => a.classList.contains(one) === b.classList.contains(one));

/** Whether what sets one of the read longhands on the element couldn't be told. */
const untold = (reading: Reached): boolean =>
  [...reading.answers.values()].some((answer) => answer.kind === "unseen");

/** Every name a custom property's value reaches in the page's rules: itself, each custom property that reads it, and the longhands they set. */
function reachedFrom(built: Built, name: string): Set<string> {
  const met = new Set([name]);
  // A set's walk reaches what is added on the way.
  for (const one of met) {
    for (const by of built.reads.get(one) ?? []) {
      met.add(by);
    }
  }
  return met;
}

const BOX_SIDE = /^(?:margin|padding)-/u;
/** The longhands whose value another is made of, on the element or on those inside it: lengths of the font, `currentcolor`, a box's percentages of the one round it. */
const PASSED_ON = new Set([
  "color",
  "font-size",
  "line-height",
  ...DRAWN_LONGHANDS.filter((name) => BOX_SIDE.test(name)),
]);
/** Whether one of `names`, as rules declare them, sets `longhand`: itself, a shorthand of it, or a logical name that is it in some flow. */
const setsOneOf = (names: ReadonlySet<string>, longhand: string): boolean => {
  const set = (name: string) =>
    names.has(name) || shorthandsOf(name).some((one) => names.has(one));
  return (
    set(longhand) ||
    FLOWS.some((flow) => logicalNamesOf(longhand, flow).some(set))
  );
};
/** By build and by the tests that turn, what they may move: every step of a scale turns the same. */
const movesKept = new WeakMap<Built, Map<string, TestsMove | null>>();
/** What the rules that make `tests` may move of the longhands Tune draws, and on whom ({@link TestsMove}): what they declare, and what a custom property they declare is read for; null for none. */
function movesOf(built: Built, tests: readonly ClassTest[]): TestsMove | null {
  const kept = movesKept.get(built) ?? new Map<string, TestsMove | null>();
  movesKept.set(built, kept);
  const key = tests.map(({ op, value }) => `${op}=${value}`).join(" ");
  const had = kept.get(key);
  if (had !== undefined) {
    return had;
  }
  const rules = tests.flatMap((test) => test.rules);
  const names = new Set(
    rules.flatMap((rule) =>
      rule.names.flatMap((name) =>
        name.startsWith("--") ? [...reachedFrom(built, name)] : [name]
      )
    )
  );
  const wide =
    names.has("all") || [...PASSED_ON].some((name) => names.has(name));
  const own = DRAWN_LONGHANDS.filter((longhand) => setsOneOf(names, longhand));
  const longhands = wide ? DRAWN_LONGHANDS : own;
  const selectors = new Set([
    ...rules
      .filter((rule) => rule.names.some((name) => !name.startsWith("--")))
      .map((rule) => rule.selector),
    // Those whose rule reads a variable, and those whose own style names it.
    ...[...names]
      .filter((name) => name.startsWith("--"))
      .flatMap((name) => [
        ...(built.readBy.get(name) ?? []),
        `[style*="${CSS.escape(name)}"]`,
      ]),
  ]);
  const moves =
    longhands.length > 0
      ? { longhands, selector: `:is(${[...selectors].join(",")})`, wide }
      : null;
  kept.set(key, moves);
  return moves;
}

/** What a class text turns of the page's class tests once `added` stand in it and `removed` don't, with the text then; null where it turns none that moves a thing. */
function turnOf(
  built: Built,
  before: string,
  added: readonly string[],
  removed: readonly string[],
  dropped: ReadonlyMap<string, readonly string[]>
): Pick<Turned, "after" | "moves"> | null {
  const after = classTextAfter(before, added, [...removed, ...dropped.keys()]);
  const tests = turnedTests(built.classTests, before, after);
  const all = [
    ...(tests.length > 0 ? [movesOf(built, tests)] : []),
    droppedMoves(dropped),
  ].filter((one) => one !== null);
  return all.length > 0
    ? {
        after,
        moves: {
          longhands: [...new Set(all.flatMap(({ longhands }) => longhands))],
          selector: `:is(${all.map(({ selector }) => selector).join(",")})`,
          wide: all.some(({ wide }) => wide),
        },
      }
    : null;
}

/** What classes that go from an element may move there: each property they set, every one Tune draws where one sets a variable another reads. */
const droppedMoves = (
  dropped: ReadonlyMap<string, readonly string[]>
): TestsMove | null => {
  const sets = [...dropped.values()].flat();
  return dropped.size > 0
    ? {
        longhands: [
          ...new Set([
            ...sets.filter((name) => !name.startsWith("--")),
            ...(sets.some((name) => name.startsWith("--"))
              ? DRAWN_LONGHANDS
              : []),
          ]),
        ],
        selector: `:is(${[...dropped.keys()].map((name) => `.${CSS.escape(name)}`).join(",")})`,
        wide: false,
      }
    : null;
};

/** What each of `names`, custom properties a deleted class declared, falls back to on `el` with the class gone. */
const besideOn = (
  el: Element,
  names: readonly string[],
  runnersUp: ReadonlyMap<string, Link>,
  built: Built | undefined
): [string, string][] =>
  names.flatMap((name): [string, string][] => {
    const fallback = fallbackOf(
      el,
      name,
      runnersUp.get(name),
      !built?.nonInheriting.has(name)
    );
    return fallback ? [[name, fallback.declaration[1]]] : [];
  });

/** Whether another Remove deletes what the chosen element's own style falls back to, read at the pick: what stands past both isn't read. */
const ownPast = (
  { el, read }: { el: Element; read: Read },
  plan: GatePlan
): boolean =>
  plan.longhands.some((longhand) =>
    plan.with.some((by) =>
      deletesOn(
        by,
        el,
        longhand,
        read.runnersUp.get(longhand),
        read.flows.get(el) ?? "lt"
      )
    )
  );

/** What a deletion gives a reach element, each removed side's own fallback: none where the removed declaration doesn't win on it; null where it does, and what it falls back to can't be told. */
function removalOn(
  one: { el: Element; read: Read },
  plan: GatePlan,
  el: Element,
  reading: Reached,
  built: Built | undefined
): Tried[] | null {
  const { removal, won } = plan;
  // The chosen element's pick proved the declaration wins on it: a reading that couldn't say so says nothing of what it falls back to.
  if (
    el === one.el &&
    plan.longhands.some(
      (longhand) => reading.answers.get(longhand)?.kind === "unseen"
    )
  ) {
    return null;
  }
  const longhands = plan.longhands.filter(
    (longhand) => el === one.el || ownIs(plan, el, reading, longhand)
  );
  if (longhands.length === 0) {
    return [];
  }
  if (!hidesAlike(el, one.el, removal?.hides)) {
    return null;
  }
  if (el === one.el && won?.kind === "inline" && ownPast(one, plan)) {
    return null;
  }
  // An inline style's runner-up is read on the chosen element alone: the one that has the style. Every other's is read with what goes gone.
  const { runnersUp } = reading;
  const runners =
    el === one.el && won?.kind === "inline"
      ? one.read
      : { classGone: runnersUp, runnersUp };
  const beside = besideOn(el, plan.takes, runnersUp, built);
  const tries: Tried[] = [];
  for (const longhand of longhands) {
    // What its own block declares beside the body stands before any other rule's.
    const own = bodyOn(plan, reading.owns.get(longhand) ?? null)?.beneath;
    // Another class its block applies gives it too, and which can't be told (core `TuneTakenAt.beneath`).
    if (own === null) {
      return null;
    }
    const value = own ? givenBy(own, longhand) : null;
    const declaration =
      value === null
        ? fallsTo(el, longhand, removal, runners)?.declaration
        : ([longhand, value] as const);
    if (!declaration || (own && value === null)) {
      return null;
    }
    tries.push({ beside, declaration, el, longhand });
  }
  return tries;
}

/**
 * Each fallback as a declaration of its own longhand, so drawing it moves no
 * side but its own: one written under a shorthand (`padding: 0`) taken apart
 * as the browser parses it ({@link givenBy}), and one it can't take apart (a
 * `var()`, a logical name) computed on its element. Computing every one on
 * its element was 3 ms each in WebKit and 1.7 in Chromium, the dashboard's
 * 78 `mark-box` elements falling back to one `padding: 0`.
 */
function asLonghands(tries: readonly Tried[]): [string, string][] {
  const written = tries.map(({ declaration, longhand }) =>
    declaration[0] === longhand
      ? declaration[1]
      : givenBy(declaration, longhand)
  );
  const values = computedWith(tries.filter((_, at) => written[at] === null));
  return tries.map((one, at) => [
    one.longhand,
    written[at] ?? values.shift() ?? one.declaration[1],
  ]);
}

/** One drawing's parts as {@link startTune}'s `draw` gathers them. */
interface Drawing {
  drawn: Map<Element, [string, string][]>;
  /** Each change not drawn, by its place among them, and why. */
  failed: { change: number; words: string }[];
  proofs: { change: number; key: string; part: ChosenPart; step: string }[];
  /** Of what is drawn on each element, what counts only in a state of the page (tune-draw.ts `DrawnState`). */
  states: Map<Element, DrawnState[]>;
}

/** The parts' key for a source of a scope, or a removal at a scope. */
const sourceKey = (part: number, scope: TuneScope, source: number): string =>
  `${part}:${scope}:${source}`;
const removalKey = (part: number, scope: TuneScope): string =>
  `${part}:remove:${scope}`;

/** Whether a change of `of`'s sides is one of `part`'s, or of some of them. */
const isOfPart = (
  of: Pick<TuneChange, "property" | "sides">,
  part: Pick<ChosenPart, "property" | "sides">
): boolean =>
  part.property === of.property &&
  part.sides.some((side) => of.sides.includes(side));

/** Whether `change` is the one that was told edited: of the same sides at the same scope, whatever its step. */
const isSameChange = (each: EditedChange, change: TuneChange): boolean =>
  each.scope === change.scope &&
  isRemoveStep(each.step) === isRemoveStep(change.step) &&
  isOfPart(each, change);

/** Why a waiting change of part `p` isn't written, where what it is of was edited in its file since it was set ({@link Chosen.edits}); undefined for none. */
const editedWhy = (
  { edits, parts }: Chosen,
  p: number,
  scope: TuneScope,
  isRemove: boolean
): string | undefined => {
  const part = parts[p];
  return (
    part &&
    edits.find(
      (each) =>
        each.scope === scope &&
        isRemoveStep(each.step) === isRemove &&
        isOfPart(each, part)
    )?.why
  );
};

/** What sets a part, as it is declared: each declaration on the way to its value, by its rule's selector, what that stands in, its name and its value. An edit that leaves it be leaves this. */
const declaredAs = ({ answer }: ChosenPart): string =>
  JSON.stringify(
    answer.links.map(({ name, setter }) =>
      setter?.kind === "rule"
        ? [
            name,
            setter.declaration.entry.path,
            setter.declaration.entry.selector,
            setter.declaration.declared,
            setter.declaration.value,
          ]
        : [name, setter?.declared ?? null, setter?.value ?? null]
    )
  );

/**
 * The page's own linked stylesheets fetched again, each new one in before
 * its old one goes: a sheet rebuilt after the page loaded reaches it.
 * Settles once every new one has loaded or failed.
 */
const sheetsAgain = async (): Promise<void> => {
  const links = [
    ...document.querySelectorAll<HTMLLinkElement>(
      'link[rel="stylesheet"][href]'
    ),
  ].filter((link) => new URL(link.href).origin === location.origin);
  await Promise.all(
    links.map(
      (link) =>
        new Promise<void>((done) => {
          const fresh = link.cloneNode() as HTMLLinkElement;
          const address = new URL(link.href);
          address.searchParams.set("cawco-sheet", String(Date.now()));
          fresh.href = address.href;
          fresh.addEventListener(
            "load",
            () => {
              link.remove();
              done();
            },
            { once: true }
          );
          fresh.addEventListener(
            "error",
            () => {
              fresh.remove();
              done();
            },
            { once: true }
          );
          link.after(fresh);
        })
    )
  );
};

/** The tuner: what the overlay calls on the panel's words. */
export function startTune(deps: TuneDeps) {
  const chosen = new Map<string, Chosen>();
  /** The changes each chosen element draws now. */
  const held = new Map<
    string,
    {
      ask: number;
      changes: TuneChange[];
      drawn: Map<Element, [string, string][]>;
      states: Map<Element, DrawnState[]>;
    }
  >();
  let picking = false;

  glideRule(GLIDE_CSS);
  const frames = new PageFrames(deps.shadow);
  const cascade = new Cascade({
    adopted: frames.stir,
    readFor: "pick",
    referenceIn: (doc) =>
      doc === document ? deps.shadow : doc.documentElement,
    settled: frames.settled,
  });
  // The root values are measured in and the layer order asked in stands from the start, as the settle's node does: its host's layer comes with a walk of every layer of the page in WebKit, which the first frame pays (the first settle lets one pass). Put in by the first layer order's ask, that walk was 12 to 12.5 ms of the ask's task with 400 rows more in dev.
  cascade.outside(document);
  /** The elements whose glide's attribute came off, till none of its transitions runs: WebKit goes on with one it began late, on a busy page, after the attribute that asked for it is gone. */
  const easing = new Set<Element>();
  const gliding: Gliding = {
    among: (els) => {
      const eases = easesOf(
        els.filter((el) => el.hasAttribute(GLIDE) || easing.has(el))
      );
      for (const el of els) {
        if (!(el.hasAttribute(GLIDE) || eases.has(el))) {
          easing.delete(el);
        }
      }
      return eases;
    },
    has: (el) =>
      el.hasAttribute(GLIDE) || (easing.has(el) && gliding.among([el]).has(el)),
  };
  const drawings = new Drawings(gliding);
  /**
   * `take`'s answer with nothing of Tune's on `els` or on what they inherit
   * from: what they compute is the page's own, where a change drawn on them
   * waits, or is pressed while they are read. Where `take` reads `names`
   * alone, only what moves those comes off ({@link Drawings.atRest}): a box
   * like the element takes what the element hands it (tune-outside.ts
   * `HANDED`), and custom properties, which one drawn always comes off for.
   */
  const asPage = <T>(
    els: readonly Element[],
    take: () => T,
    names: NamesRead = null
  ): T => drawings.atRest([...new Set(els.flatMap(chainOf))], take, [], names);
  /** How many times a task has asked for a root's probe sheet where none stood, the page's sheets changed since it was built: what it was to ask of it is left out of what it read. */
  let sheetless = 0;
  /**
   * What a read reads with: the probe sheets standing fresh for the roots
   * it may meet, checked once as the read's task begins (a freshness check
   * walks the root's sheet list), and the page's own inline styles.
   */
  const envFor = () => {
    const installs = new Map<Root, ReturnType<Cascade["fresh"]>>();
    return {
      installedOf: (root: Root) => {
        if (!installs.has(root)) {
          const installed = cascade.fresh(root);
          installs.set(root, installed);
          sheetless += installed ? 0 : 1;
        }
        return installs.get(root) ?? null;
      },
      inlineOf: (one: Element) => drawings.pageStyle(one),
      drawn: (one: Element, name: string) => drawings.drawn(one, name),
      drawnOn: (one: Element) => drawings.has(one),
      asPage,
    };
  };

  /** The deepest element at the viewport's `x`, `y`: inside every same-origin frame it lands on (frames.ts). */
  const elementAt = (x: number, y: number): Element | null =>
    deepElementAt(pageHit(x, y, deps.own), x, y);

  /**
   * How far the page's clock is ahead of the one files are written by, ms, at
   * the least: each answer of the host's was made after the page asked for
   * it. Told by when an answer came, a page that loaded for a write 30 ms
   * before it, over a road 40 ms long, was one that loaded before it: its
   * next pick waited 8 s for an update no server owed it.
   */
  let ahead = Number.NEGATIVE_INFINITY;
  /** An element's trace by the stage host, through the hub on this page's origin; why there is none where it fails. */
  const traceOf = async (ask: TuneAsk): Promise<TuneTraced | TuneRefusal> => {
    const at = stampKey(ask.stamp);
    const asked = Date.now();
    try {
      const answer = await traceTuned(ask);
      if (answer?.written) {
        ahead = Math.max(ahead, asked - answer.written.now);
      }
      return (
        answer ??
        refusalOf(
          "unreadable",
          words.unreadable(at, "this page joined no artifact")
        )
      );
    } catch (error) {
      // The stage's own reason names its place already; only an answer that never came is a file not read.
      return error instanceof TraceRefused
        ? refusalOf("refused", error.message)
        : refusalOf(
            "unreadable",
            words.unreadable(
              at,
              error instanceof Error ? error.message : String(error)
            )
          );
    }
  };

  // Answered from the files as they stand: one written a moment ago is waited for till the page draws it, which asks for its places anew.
  unlinedAskedOf(async (unlined) => {
    const since = Date.now();
    const answer = await traceOf({ ...NO_ELEMENT, unlined: [...unlined] });
    if ("code" in answer) {
      return [];
    }
    await updated(
      answer.written,
      { by: since + KEPT_SETTLE_MS, since },
      () => true
    );
    return answer.unlined ?? [];
  });

  /** The newest pick: an older one still between tasks answers nothing. */
  let reads = 0;
  /** The element chosen last: a double-click inside it steps in. */
  let last: Chosen | null = null;

  /** The trees whose probe sheets a read of `el` reads: each of its chain's, and its document's. */
  const rootsFor = (el: Element): Root[] => [
    ...new Set<Root>(
      [el.ownerDocument, ...chainOf(el).map(rootOf)].filter(
        (root) => isA(root, "Document") || isA(root, "ShadowRoot")
      )
    ),
  ];

  /** The builds that stand for the page's sheets now, of the trees `el`'s values come from. */
  const buildsFor = (el: Element): Map<Root, Built> =>
    new Map(
      rootsFor(el).flatMap((root) => {
        const built = cascade.fresh(root)?.built;
        return built ? [[root, built] as const] : [];
      })
    );

  /**
   * Each probe sheet `el`'s read needs, built and installed where it isn't
   * fresh, in tasks of their own, and the size and named containers of its
   * chain pinned; false once a newer pick began. After an install or a pin
   * the read waits for the next frame, so what they restyle (the sheet's
   * rule sets, a pinned container) is the browser's own step, never paid
   * inside the read's task, and goes on with what is still due settled:
   * asked in a task the page has settled, it answers in one.
   */
  const ready = (el: Element, live: () => boolean): Promise<boolean> =>
    readyIn(rootsFor(el), chainOf(el), live);

  /**
   * {@link ready} for the trees `roots`, with the size and named containers
   * of `chain` pinned: false only once `live` says no. While the page's
   * sheets go on changing (a dev page taking them in, an update landing) it
   * waits for them to stand still and builds again, for {@link READY_MS} at
   * most, then throws, which whoever asked says. Given up on after three
   * builds, a pick made while a sheet changed for 3 s was never answered.
   */
  const readyIn = async (
    roots: Root[],
    chain: Element[],
    live: () => boolean
  ): Promise<boolean> => {
    const latestBy = performance.now() + READY_MS;
    for (let round = 0; performance.now() < latestBy; round += 1) {
      // Changed under two builds already: the next one waits for the sheets to stand still.
      if (round > 1 && !(await between(live, sheetsStill))) {
        return false;
      }
      const missing = roots.filter((root) => !cascade.fresh(root));
      if (missing.length === 0 && !cascade.pin(chain)) {
        return true;
      }
      if (!(await builtIn(missing, live))) {
        return false;
      }
    }
    throw new Error(words.stylesMove);
  };

  /** As long as the page's sheets stand still once a change of theirs is over ({@link SETTLE_MS}). */
  const sheetsStill = (): Promise<void> =>
    new Promise((done) => {
      setTimeout(done, SETTLE_MS);
    });

  /** The probe sheets of `roots` built, then what they and the containers just pinned leave the browser, its next frame's, with what is still due settled. False once `live` says no. */
  const builtIn = async (
    roots: readonly Root[],
    live: () => boolean
  ): Promise<boolean> => {
    for (const root of roots) {
      await cascade.ensure(root);
      if (!live()) {
        return false;
      }
    }
    await nextFrame();
    return between(live, frames.settled);
  };

  /**
   * When Tune arms, away from any pick: every open shadow root of `doc` but
   * the overlay's own given its probe sheet, so a pick that crosses one
   * reads at once; a pick pins its containers as it crosses them
   * (tune-cascade.ts `pin`). Settles once every one is installed.
   */
  const armShadows = async (doc: Document): Promise<void> => {
    const installs: Promise<unknown>[] = [];
    const walk = function* (): Steps<void> {
      for (const el of doc.querySelectorAll("*")) {
        const root = el.shadowRoot;
        if (root && !deps.own(el)) {
          installs.push(cascade.ensure(root).catch(() => undefined));
        }
        yield;
      }
    };
    await sliced(walk(), () => picking);
    await Promise.all(installs);
  };

  /** The page's mounts heard ({@link Mounts}). */
  const mounts: Mounts = { count: 0 };

  /** Tune armed in `doc`: its probe sheet built and installed, then its shadow roots'. */
  const armIn = (doc: Document): Promise<void> =>
    cascade
      .ensure(doc)
      .then(() => armShadows(doc))
      .catch(() => undefined);

  /** The width flag (task 2): whether a rule under a width condition could set each part at another width, on any element its walk passed. */
  const widthSteps = function* (
    el: Element,
    parts: ChosenPart[],
    said: Read
  ): Steps<void> {
    const { installedOf } = envFor();
    /** Whether a width-conditioned rule declaring `longhand` (or a name that reaches it there) matches `at`. */
    const widthAt = (at: Element, longhand: string): boolean => {
      const widths = installedOf(rootOf(at))?.built.widths;
      const names = [
        longhand,
        ...logicalNamesOf(longhand, said.flows.get(at) ?? "lt"),
      ];
      return names.some((name) =>
        (widths?.get(name) ?? []).some((entry) => stands(at, entry))
      );
    };
    for (const part of parts) {
      for (const at of part.winner ? walkedOf(el, part) : []) {
        if (part.winner && widthAt(at, part.longhand)) {
          part.winner.widths = true;
          break;
        }
        yield;
      }
    }
  };

  /** Why `el` couldn't be read, in the product's words. */
  const unreadable = (el: Element, error: unknown): string =>
    words.unreadable(
      nameOf(el),
      error instanceof Error ? error.message : String(error)
    );

  /** Press → offers: rung `rung` of `ladder` chosen, its marks drawn now, then read, asked and offered in tasks of their own. `again`: the one held already that is read again on the page's own account, its marks left to the panel's word. */
  const choose = (
    ladder: Element[],
    rung: number,
    ask: number,
    again: Chosen | null = null,
    /** When it is answered by whatever the page does meanwhile, epoch ms. */
    by = Date.now() + 2 * READY_MS
  ): void => {
    const el = ladder[rung] ?? null;
    if (!el) {
      deps.post(TUNE_SELECTED, {
        ask,
        refusal: refusalOf("no-element", words.noElement("the page")),
      });
      return;
    }
    clearGlide();
    reads += 1;
    const mine = reads;
    if (!again) {
      const name = nameOf(el);
      // Task 0: the outline and handles asked of the element's box, painted once the page is laid out (no layout read in the press's task), before any style work and before the host is asked.
      markedId = null;
      marks.mark({
        el,
        name,
        tag: "",
        scope: "line",
        grips: emptyGripStates(),
        reach: [],
      });
      deps.post(TUNE_READING, { ask, name });
    }
    openRead = mine;
    const picked: Picked = {
      again,
      ask,
      by,
      from: Date.now(),
      stood: stoodOf(el),
    };
    const newest = () => mine === reads;
    // One the page takes out is read no further: every style of it is empty, and nothing it says is true.
    readAndOffer(ladder, rung, el, picked, () => newest() && isShown(el))
      .catch((error: unknown) => {
        if (isShown(el) && !again) {
          // A defect in a later task: said, the marks left standing. Of one read again by itself, what was said of it stands.
          deps.post(TUNE_SELECTED, {
            ask,
            refusal: refusalOf("unreadable", unreadable(el, error)),
          });
        }
        return !isShown(el);
      })
      .then((anew) =>
        anew && newest() ? chooseAnew(ladder, rung, picked, newest) : undefined
      )
      .finally(() => {
        if (openRead === mine) {
          openRead = null;
        }
        if (again && mine !== reads) {
          // A press came first.
          rewritten.add(again);
          readRewritten();
        }
      });
  };

  /**
   * A pick made again where an update landed while it was read, of the
   * element that stands for the one pressed: where the page took that one
   * out, waited for as long as an update takes to draw another, and refused
   * where none stands, or where none has stood long enough to be read.
   */
  const chooseAnew = async (
    ladder: Element[],
    rung: number,
    picked: Picked,
    newest: () => boolean
  ): Promise<void> => {
    const { again, ask, by, stood } = picked;
    const el = ladder[rung];
    const until = Date.now() + KEPT_SETTLE_MS;
    let now: Element | null = null;
    while (el && !now && newest() && Date.now() < until) {
      now = await standingAnew(el, picked, newest);
      if (!now) {
        await waited(KEPT_READ_MS);
      }
    }
    if (!newest()) {
      return;
    }
    if (now && Date.now() < by) {
      const anew = ladderAt(now, ladder, rung);
      choose(anew.ladder, anew.rung, ask, again, by);
    } else if (!again) {
      deps.post(TUNE_SELECTED, {
        ask,
        refusal: now
          ? refusalOf(
              "unreadable",
              words.unreadable(nameOf(now), words.drawnAgain)
            )
          : refusalOf(
              "no-element",
              words.noElement((stood.key ?? "").replace(USE_SITE, ""))
            ),
      });
    }
  };

  /** The element that stands for `el`, drawn anew as it was read: of one read before, the one at its place, followed; of one pressed just now, the one at its line, or, once an update landed under the press, the one that shows as it did. */
  const standingAnew = async (
    el: Element,
    { again, from, stood }: Picked,
    live: () => boolean
  ): Promise<Element | null> => {
    if (!again) {
      const landed = updates.landedAt >= from;
      return sliced(
        landed ? showsForSteps(el, stood) : standsForSteps(el, stood),
        live
      );
    }
    if ((await follow(again)) === "lost") {
      lose(again);
      return null;
    }
    return sliced(standsForSteps(el, again.stood), live);
  };

  /** The ladder of `el`, which stands for rung `rung` of `ladder`, as the page draws it now: the rungs under it, where they stand in it still, then its own out. */
  const ladderAt = (
    el: Element,
    ladder: readonly Element[],
    rung: number
  ): { ladder: Element[]; rung: number } => {
    const inner = ladder.slice(0, rung).filter((each) => el.contains(each));
    return { ladder: [...inner, ...ladderOf(el)], rung: inner.length };
  };

  /** The read under way, by its number; null while none is. */
  let openRead: number | null = null;

  /** Whether what was read of `one` is still offered: it is marked, or its changes are held. */
  const inUse = ({ id }: Chosen): boolean => markedId === id || held.has(id);

  /** How the page gives `one` its values as `now` says, against as it was read (tune-set-by.ts `setAnew`); one read with no line of its own, by the line it has now (a page that hydrates names an element's as its component takes it over). */
  const anewIn = (
    { ask, el, setBy }: Chosen,
    now: SetBy | null
  ): ReturnType<typeof setAnew> => {
    if (ask === null && stampOf(el)) {
      return "turned";
    }
    return now && setAnew(now, setBy);
  };

  /** The chosen elements the page has set anew since they were read ({@link anewIn}), each to be read again. */
  const rewritten = new Set<Chosen>();
  /** Whether what was set anew is being read again, or waited to settle. */
  let rewriting = false;
  /**
   * What the page has set anew read again, one element at a time,
   * {@link SETTLE_MS} on, so writes that come together are read together:
   * an offer made before them would write what the page's own style now
   * wins over. Not while another is read, nor while a keep's write waits on
   * its check, whose answer has the element read again; the agent's edit
   * takes minutes, and holds nothing back.
   */
  const readRewritten = () => {
    if (rewritten.size === 0 || rewriting) {
      return;
    }
    rewriting = true;
    waited(SETTLE_MS)
      .then(nextAnew)
      .catch(() => undefined)
      .finally(() => {
        rewriting = false;
        readRewritten();
      });
  };
  /** Whether an element is being read, or a keep's write waits on its check. */
  const isReading = (): boolean =>
    openRead !== null || [...checking.values()].some(({ by }) => by === "tune");
  /** The first of what the page set anew read again, unless a read or a keep's write is under way ({@link readRewritten}). */
  const nextAnew = async (): Promise<void> => {
    const [one] = rewritten;
    if (!one || isReading()) {
      return;
    }
    rewritten.delete(one);
    if (inUse(one)) {
      await readAnew(one);
    }
  };
  /** `one` read again where the page has set it anew ({@link anewIn}), or drawn it anew, or an edit has moved its line: what was read of the one it took out, and what hears that one's writes, says nothing of the one that stands for it now. */
  const readAnew = async (one: Chosen): Promise<void> => {
    const { generation } = one;
    if ((await follow(one)) === "lost") {
      lose(one);
      return;
    }
    const { el } = one;
    const live = () => inUse(one) && openRead === null && one.el === el;
    const now = await sliced(standsForSteps(el, one.stood), live);
    if (!(now && live())) {
      return;
    }
    if (now !== el) {
      standsAs(one, now);
    }
    if (
      now !== el ||
      isAway(one) ||
      one.behind ||
      generationOf(el) !== generation ||
      anewIn(one, await sliced(setBySteps(envFor(), el))) !== null
    ) {
      if (!live()) {
        return;
      }
      const { ladder, rung } = ladderAt(now, one.ladder, one.rung);
      choose(ladder, rung, 0, one);
    }
  };

  /**
   * Where the places of `texts` stand now (core `TuneSinceAsk`), once the
   * page draws the files that `shown` names as they are; null where nothing
   * was written since; `untold` where it can't be told yet: a file someone
   * is typing in, a page its dev server hasn't told, a host that doesn't
   * answer.
   */
  const sinceOf = async (
    since: TuneSinceAsk,
    shown: (file: string) => boolean,
    /** The document that draws them. */
    doc: Document | null = document
  ): Promise<NonNullable<TuneTraced["since"]> | "untold" | null> => {
    const answer = await traceOf({
      ...NO_ELEMENT,
      since,
      stamp: since.places[0] ?? NO_ELEMENT.stamp,
    });
    const now = "code" in answer ? null : answer.since;
    if (!now) {
      return "untold";
    }
    if (now.files.length === 0) {
      return null;
    }
    const due = now.files.filter(({ file }) => shown(file));
    const loaded = (doc?.defaultView ?? window).performance.timeOrigin;
    const has = () =>
      !viteHeard ||
      due.every(
        ({ at, file }) =>
          loaded > at + ahead ||
          updates.brought(file, at, null) ||
          movedSince(file, at)
      );
    const until = Date.now() + KEPT_SETTLE_MS;
    while (!has() && Date.now() < until) {
      await waited(KEPT_READ_MS);
    }
    return has() ? now : "untold";
  };

  /** What the CSS Modules of `was` serve their classes as now (core `TuneAsk.modules`); null where it is of none, or the host doesn't say. */
  const modulesNow = async (
    was: TuneTraced["modules"]
  ): Promise<ServedNames | null> => {
    const modules = Object.keys(was ?? {});
    if (modules.length === 0) {
      return null;
    }
    const answer = await traceOf({ ...NO_ELEMENT, modules });
    return "code" in answer ? null : (answer.modules ?? null);
  };

  /** Once the page draws the element that stood at `el` where `stood` says it does now, as it showed: a framework draws an update after its modules have run (React's refresh a frame on), and until then that line's element is another. An edit of its own tag (`touched`) may have changed its classes; one whose words or classes the page changed meanwhile is taken as it stands after {@link REDRAWN_MS}. With whether the page draws the line at all: an element it is told of none of is another's, one of a part that isn't shown is none's. */
  const redrawn = async (
    el: Element,
    stood: Stood,
    touched: boolean
  ): Promise<{ drawn: boolean; el: Element | null }> => {
    const until = Date.now() + REDRAWN_MS;
    for (;;) {
      // Each one's places read to their end: a render makes React's elements anew.
      const line = stood.key
        ? await sliced(lineIn(itsDocument(el, stood), stood.key, el.localName))
        : [];
      await placesRead([el, ...line]);
      const now = await sliced(standsForSteps(el, stood));
      const classes = touched ? now?.getAttribute("class") : stood.classes;
      const shows =
        now && showsAsStood(now, { ...stood, classes: classes ?? null });
      if (shows || Date.now() > until) {
        return { drawn: now !== null || line.length > 0, el: now };
      }
      await waited(KEPT_READ_MS);
    }
  };

  /** What an edit did with a chosen element's place: nothing, or moved it (`moved`: what is held of it says where it stands now); or took it away, wrote in its tag while a step waits on it, or left which it is untold (`lost`). */
  type Went = "lost" | "moved" | "stays";
  /** Each chosen element's place being followed now. */
  const following = new WeakMap<Chosen, Promise<Went>>();
  /** When each was last followed, by the page's count of updates landed. */
  const followedAt = new WeakMap<Chosen, number>();

  /**
   * A chosen element's place, and every other its trace named, followed to
   * where they stand once a file is written: by the host, from the text the
   * trace read to the text there now, never by a line number, which an edit
   * above it makes a neighbour's.
   */
  const follow = (one: Chosen): Promise<Went> => {
    const under = following.get(one);
    if (under) {
      return under;
    }
    if (viteHeard && followedAt.get(one) === updates.landedAt) {
      return Promise.resolve("stays");
    }
    const run = followNow(one).finally(() => {
      following.delete(one);
    });
    following.set(one, run);
    return run;
  };

  /**
   * Where each chosen element but `one` stands now, by its id (core
   * `TuneSelected.lines`): by the places a trace gave it, where those are
   * followed to the text as the last update brought it, and one the host
   * wasn't asked of by what the page says of it.
   */
  const linesBut = (one: Chosen): Record<string, string> =>
    Object.fromEntries(
      [...chosen.values()].flatMap((each) => {
        if (each === one || isAway(each)) {
          return [];
        }
        if (!each.ask) {
          return isShown(each.el) ? [[each.id, placeOf(each)]] : [];
        }
        return !following.has(each) &&
          (viteHeard || each.traced?.read) &&
          followedAt.get(each) === updates.landedAt
          ? [[each.id, placeWords(each.ask.stamp, each.ask.calls)]]
          : [];
      })
    );

  /** Every chosen element but `one` followed to where an edit put it, and let go where it took it: what is told of one says where they all stand. */
  const followOthers = async (one: Chosen): Promise<void> => {
    await Promise.all(
      [...chosen.values()]
        .filter((each) => each !== one && each.ask && !isAway(each))
        .map(async (each) => {
          if ((await follow(each)) === "lost") {
            lose(each);
          }
        })
    );
  };

  /**
   * `one`, just read, and every chosen element but the one it is read for
   * (`again`) followed to one text, so no two are told on lines of two: a
   * line the panel takes for one of its own is that one's. Whether `one`
   * stands where it was read.
   */
  const placesOfNow = async (
    one: Chosen,
    again: Chosen | null,
    live: () => boolean
  ): Promise<boolean> => {
    let at: number;
    do {
      at = updates.landedAt;
      if (followedAt.get(one) !== at && (await follow(one)) !== "stays") {
        return false;
      }
      await followOthers(again ?? one);
    } while (live() && updates.landedAt !== at);
    return true;
  };

  const followNow = async (one: Chosen): Promise<Went> => {
    const { landedAt } = updates;
    const since = await placesSinceRead(one);
    const modules = await modulesNow(one.traced?.modules);
    if (modules) {
      one.rules.learn(modules);
    }
    if (one.traced?.read) {
      // One the host has no text of is known where it was read till an update lands.
      followedAt.set(one, landedAt);
    }
    if (!since) {
      return "stays";
    }
    const { isOwn, now, read, uses, was } = since;
    const [place, ...others] = now.places;
    if (!place || others.slice(0, uses.length).includes(null)) {
      return "lost";
    }
    // Someone, the agent too, wrote in a file of its: what waits on it is held to what stands there now once it is read again ({@link carryEdits}).
    const isOf = (file: string) =>
      isOwn(file) ||
      one.parts.some((part) =>
        ruleFiles(part.traced).some((each) => file.endsWith(each))
      );
    one.edited ||= now.files.some(({ edited, file }) => edited && isOf(file));
    for (const { file, version } of now.files) {
      read.texts[file] = version;
    }
    // A stylesheet one of its rules is written in: the lines the panel names in it are the old text's.
    one.behind ||= now.files.some(({ file }) =>
      one.parts.some((part) =>
        ruleFiles(part.traced).some((each) => file.endsWith(each))
      )
    );
    const moved =
      place.touched ||
      was.some((each, at) => !isAt(each, now.places[at]?.stamp));
    return moved || now.files.some(({ file }) => isOwn(file))
      ? await placedAnew(one, since, { moved, touched: place.touched })
      : "stays";
  };

  /**
   * The line that drew `el`, which React says nothing of since the update
   * that replaced its code, kept as the host followed it (`at`): it is the
   * line it had, wherever the edit moved it. Not where another element that
   * line draws stands in `el` or round it: the edit wrapped it, and the node
   * is the wrapper's. Nor on a page whose updates can't be heard: a later
   * edit would leave it a neighbour's line.
   */
  const keepLine = (el: Element, at: TuneStamp): void => {
    if (!(viteHeard && lineUntold(el) === "changed")) {
      return;
    }
    const key = keyOf(at, "");
    const drawn = queried(CSS.escape(el.localName)).some(
      (one) =>
        one !== el &&
        (one.contains(el) || el.contains(one)) &&
        lineKeyOf(one, "") === key
    );
    if (!drawn) {
      lineFollowed(el, at);
    }
  };

  /** `one` found again where its places stand `since` an edit of its files, and every place held of it put there. */
  const placedAnew = async (
    one: Chosen,
    {
      ask,
      now,
      uses,
      was,
    }: NonNullable<Awaited<ReturnType<typeof placesSinceRead>>>,
    { moved, touched }: { moved: boolean; touched: boolean }
  ): Promise<Went> => {
    const toOf = (place: TuneStamp) => now.places[was.indexOf(place)]?.stamp;
    const calls = ask.calls.map((call) =>
      uses.includes(call) ? placedAs(call, toOf(call)) : call
    );
    const stamp = placedAs(ask.stamp, now.places[0]?.stamp);
    const stood = {
      ...one.stood,
      key: lineOfAsk(one.stood.key, { calls, stamp }),
      path: moved ? null : one.stood.path,
      sure: false,
      uses: calls.map((call) => callKey(call, "")),
    };
    const { drawn, el } = await redrawn(one.el, stood, touched);
    if (drawn && !el) {
      return "lost";
    }
    movedTo(ask.stamp, stamp);
    for (const each of was) {
      movedTo(each, toOf(each) ?? { column: 0, line: -1 });
    }
    one.stood = { ...stood, sure: el !== null };
    if (el) {
      keepLine(el, stamp);
    }
    const another = el !== null && el !== one.el;
    if (another) {
      standsAs(one, el);
    }
    if (!(another || moved)) {
      return "stays";
    }
    one.stamped = new Map();
    one.behind = true;
    gatesGone(one);
    return "moved";
  };

  /** Where the places held of a chosen element stand now ({@link sinceOf}): its own, its uses', then every other its trace names (`was`, in that order); null where no file of them was written since. */
  const placesSinceRead = async (one: Chosen) => {
    const { ask, traced } = one;
    const read = traced?.read;
    if (!(ask && read)) {
      return null;
    }
    // A Vue use site its page names by its file alone has no line to move.
    const uses = ask.calls.filter(({ line }) => line > 0);
    const was = [
      read.stamp,
      ...uses,
      ...placesIn(one.parts.map((part) => part.traced)),
    ];
    const files = [read.stamp, ...ask.calls].map(({ file }) =>
      fileFrom(file, one.root)
    );
    /** Whether `file` is one the element is written or used in: what the page draws of it is the edit's once that has landed. */
    const isOwn = (file: string) => files.some((each) => file.endsWith(each));
    const places = was.map(({ column, file, line }) => ({
      column,
      file,
      line,
    }));
    const now = await sinceOf(
      { places, texts: read.texts },
      isOwn,
      itsDocument(one.el, one.stood)
    );
    return now === null || now === "untold"
      ? null
      : { ask, isOwn, now, read, uses, was };
  };

  /**
   * The changes waiting on an element read again after someone wrote in a
   * file of its (`again`, as it was read before): each whose part is set by
   * the same declaration still is written as before; one whose own was
   * edited is the agent's, with where, so the edit isn't written over and
   * the person's value isn't lost. Those told so already stay so until the
   * person sets them again ({@link setOver}).
   */
  const carryEdits = (one: Chosen, again: Chosen): void => {
    const asked = latest.get(again.id)?.changes ?? [];
    const told = again.edits.filter((each) =>
      asked.some((change) => isSameChange(each, change))
    );
    const edited = again.edited
      ? asked.flatMap((change) => {
          const was = again.parts[partAtOf(again, change)];
          const now = one.parts.filter((part) => isOfPart(change, part));
          if (
            !was ||
            told.some((each) => isSameChange(each, change)) ||
            now.every((part) => declaredAs(part) === declaredAs(was))
          ) {
            return [];
          }
          const { property, scope, sides, step } = change;
          const at = now
            .map(({ traced }) =>
              isRemoveStep(step)
                ? traced?.offers.remove[scope]?.sources[0]?.at
                : traced?.offers.change[scope].sources[0]?.at
            )
            .find(Boolean);
          const why = words.editedSince(
            at ?? (one.ask ? placeSaid(one.ask.stamp) : one.el.localName)
          );
          return [{ property, scope, sides, step, why }];
        })
      : [];
    one.edits = [...told, ...edited];
  };

  /** Of what `one`'s changes are told edited since ({@link carryEdits}), what the person has set again (`set`, by its place in `changes`) or taken away let go: that is of the element as it stands now, and offered so. */
  const setOver = (
    one: Chosen,
    changes: readonly TuneChange[],
    set: readonly number[] = []
  ): void => {
    const left = one.edits.filter((each) => {
      const at = changes.findIndex((change) => isSameChange(each, change));
      return at !== -1 && !set.includes(at);
    });
    if (left.length === one.edits.length) {
      return;
    }
    one.edits = left;
    gatesGone(one);
    deps.post(TUNE_SELECTED, {
      ask: 0,
      lines: linesBut(one),
      own: one.id,
      selection: finished(selectionSteps(one)),
    } satisfies TuneSelected);
  };

  /** A chosen element whose place an edit took or left untold, or whose document went and drew it no more (`why`, of where it stood and whether steps waited on it): let go, its steps with it, and the panel told why. */
  const lose = (
    one: Chosen,
    why: (at: string, waited: boolean) => string = words.changed
  ): void => {
    const { ask, el, id, root, stood } = one;
    const waiting = held.has(id);
    undraw(id);
    chosen.delete(id);
    rewritten.delete(one);
    if (markedId === id) {
      markedId = null;
      marks.mark(null);
    }
    const at = ask
      ? placeWords(ask.stamp, ask.calls)
      : (lineKeyOf(el, root) ?? stood.key ?? el.localName);
    deps.post(TUNE_SELECTED, {
      ask: 0,
      own: id,
      refusal: refusalOf("changed", why(at, waiting)),
    });
  };

  /* A document that goes ------------------------------------------------ */

  /** Whether `one`'s window has left the document it was chosen in, and it isn't read yet in the one that came: nothing of it but where it stood is known ({@link leftBehind}). */
  const isAway = ({ stood }: Chosen): boolean => stood.frames !== null;

  /** A chosen element whose document went, as it is found again by: chosen still, by its id, with nothing read of it. */
  const leftBehind = ({ ask, id, stood, tag, traced }: Left): Chosen => ({
    ...chosenOf({
      anchor: null,
      el: document.createElement(tag),
      generation: null,
      ladder: [],
      parts: [],
      rung: 0,
      said: {
        answers: new Map(),
        classGone: new Map(),
        flows: new Map(),
        owns: new Map(),
        runnersUp: new Map(),
        trials: new Map(),
        values: new Map(),
        wanted: [],
      },
      scales: {},
      setBy: new Map(),
      stood,
      traced: traced ?? refusalOf("no-stamp", ""),
      tuneAsk: ask,
    }),
    id,
  });

  /** `one` as it is kept past its document ({@link Left}), whose frames stand at `paths`. */
  const leftOf = (one: Chosen, paths: number[][]): Left =>
    placesAlone({
      ...one,
      stood: { ...one.stood, frames: paths },
      tag: one.el.localName,
    });

  /** The chosen elements looked for in the document that came in place of theirs, by their ids. */
  const sought = new Set<string>();
  /**
   * A chosen element whose window left its document, looked for in the one
   * that comes as that draws it, and read there as one the page drew anew is
   * ({@link readAnew}): the panel, told of the one found, has its changes
   * drawn on it again. Let go with them, and the panel told why, where the
   * document has loaded and drawn no such element for {@link RETURN_MS}.
   */
  const seek = async (id: string): Promise<void> => {
    if (sought.has(id)) {
      return;
    }
    sought.add(id);
    let look = { at: 0, mounts: -1 };
    /** How long the document has stood loaded without it, whatever else was read meanwhile. */
    let without = 0;
    for (
      let one = chosen.get(id);
      one && isAway(one) && inUse(one);
      one = chosen.get(id)
    ) {
      const doc = itsDocument(one.el, one.stood);
      const from = Date.now();
      const idle = !(isReading() || (doc && doc.readyState !== "complete"));
      if (idle && without > RETURN_MS) {
        lose(one, words.left);
      } else if (idle && (look.mounts !== mounts.count || from > look.at)) {
        look = { at: from + RETURN_LOOK_MS, mounts: mounts.count };
        rewritten.add(one);
        readRewritten();
      }
      await waited(SETTLE_MS);
      without += idle ? Date.now() - from : 0;
    }
    sought.delete(id);
  };

  /** Each chosen element of `doc` left behind ({@link leftBehind}), its frames standing at `paths`; whom another's changes move may stand there too, and is found again as they are next asked for, or as the document that comes puts it in: what tells those stays. */
  const chosenLeft = (doc: Document, paths: number[][]): void => {
    for (const [id, one] of chosen) {
      readingsGone(one);
      if (one.el.ownerDocument === doc) {
        chosen.set(id, leftBehind(leftOf(one, paths)));
        rewritten.delete(one);
        waiting.delete(id);
        const asked = latest.get(id);
        latest.delete(id);
        if (asked) {
          previewUndrawn(one, asked, words.awayNow);
        }
      }
    }
  };

  /** What is drawn on `doc`'s elements let go: every other's drawing stands, and is made again with those that come in their place ({@link hearReplaced}). */
  const drawnLeft = (doc: Document): void => {
    const rest = <T>(by: ReadonlyMap<Element, T>): Map<Element, T> =>
      new Map([...by].filter(([{ ownerDocument }]) => ownerDocument !== doc));
    for (const [id, one] of held) {
      const { drawn, states } = one;
      // An answer still being read of an element that went is none's.
      const ask = latest.has(id) ? one.ask : NO_ASK;
      held.set(id, { ...one, ask, drawn: rest(drawn), states: rest(states) });
    }
    for (const [ask, one] of landing) {
      const { drawn, states } = one;
      landing.set(ask, { ...one, drawn: rest(drawn), states: rest(states) });
    }
    for (const [id, { again, ask, changes }] of latest) {
      latest.set(id, { again, ask, changes });
    }
    for (const [id, named] of drawnNamed) {
      drawnNamed.set(id, rest(named));
    }
    for (const el of [...glideEnds.keys(), ...easing]) {
      if (el.ownerDocument === doc) {
        glideEnds.delete(el);
        easing.delete(el);
      }
    }
    drawHeld();
    drawings.letGoOf(doc);
  };

  /** Each element of `doc` a check under way reads found from here on where it stood, its frames at `paths`. */
  const checkedLeft = (doc: Document, paths: number[][]): void => {
    const all = [...checking.values()]
      .flatMap(({ check }) => check?.changes ?? [])
      .flatMap((change) => keptEls.get(change) ?? []);
    for (const one of all) {
      if (one.el.ownerDocument === doc) {
        one.el = document.createElement(one.tag);
        one.frames = paths;
      }
    }
    drawnHeard.delete(doc);
  };

  /**
   * All Tune keeps of document `doc` let go as its window leaves it: one
   * node kept keeps the whole document, with every module it ran. An element
   * chosen there stays by where it stood, and is looked for in the document
   * that comes ({@link seek}).
   */
  const letGoOf = (doc: Document): void => {
    const paths = framePaths(doc);
    const stays = (el: Element | undefined) => el?.ownerDocument !== doc;
    chosenLeft(doc, paths);
    drawnLeft(doc);
    checkedLeft(doc, paths);
    cascade.letGoOf(doc);
    marks.letGoOf(doc);
    last = stays(last?.el) ? last : null;
    pressed = stays(pressed?.target) ? pressed : null;
    lastHoverTarget = stays(lastHoverTarget ?? undefined)
      ? lastHoverTarget
      : null;
    for (const [id, one] of chosen) {
      if (isAway(one) && inUse(one)) {
        seek(id).catch(() => undefined);
      }
    }
  };

  /** The build that stands for the sheets `el` is styled by, by its generation; null where they have changed since the last. */
  const generationOf = (el: Element): number | null =>
    cascade.fresh(rootOf(el))?.built.generation ?? null;

  /** The marked element read again once the page has taken it out and drawn one that stands for it: looked for each time what the page holds changes. One a step stands drawn on is found by its drawing ({@link hearReplaced}). */
  const hearTaken = () => {
    const one = markedId === null ? undefined : chosen.get(markedId);
    if (one && !(isAway(one) || isShown(one.el) || held.has(one.id))) {
      rewritten.add(one);
      readRewritten();
    }
  };
  /** The marked element read again once the page's sheets have changed under what was read of it, but one a step stands drawn on, which is drawn again by them ({@link redraw}). */
  const hearSheetsAnew = () => {
    const one = markedId === null ? undefined : chosen.get(markedId);
    if (one && !(isAway(one) || held.has(one.id))) {
      rewritten.add(one);
      readRewritten();
    }
  };
  /** A chosen element with no line of its own as it was read, looked at for one while its page is still to name them, and as long after as a page may take to settle ({@link setAnew}). */
  const hearLine = async (one: Chosen): Promise<void> => {
    let until = Date.now() + READY_MS;
    while (Date.now() < until) {
      await waited(SETTLE_MS);
      await placesRead([one.el]);
      if (!(inUse(one) && isShown(one.el))) {
        return;
      }
      if (stampOf(one.el)) {
        rewritten.add(one);
        readRewritten();
        return;
      }
      if (svelteDue(one.el.ownerDocument)) {
        until = Date.now() + READY_MS;
      }
    }
  };

  /** What hears the page write on each chosen element, on what gives it its values and round it ({@link hearSetBy}). */
  const setByHeard = new WeakMap<Element, MutationWatch[]>();
  /** The elements being looked at for what the page has set anew; true for one it wrote on again meanwhile. */
  const looking = new Map<Element, boolean>();
  /** What was read of `el` and is still offered. */
  const readOf = (el: Element): Chosen[] =>
    [...chosen.values()].filter((one) => one.el === el && inUse(one));

  /** What gives `el` its values now, `before` what the last look found: each read of it that a rule turned since goes to be read again, and one whose style's value alone moved once that stands still. Null while its sheets are changing. */
  const lookOnce = async (
    el: Element,
    before: SetBy | null
  ): Promise<SetBy | null> => {
    const now = await sliced(setBySteps(envFor(), el));
    if (!now) {
      cascade.ensure(rootOf(el)).catch(() => undefined);
    }
    const isStill = !!(now && before) && setAnew(now, before) === null;
    for (const one of readOf(el)) {
      const how = anewIn(one, now);
      if (how === "turned" || (how === "moved" && isStill)) {
        rewritten.add(one);
      } else if (now && how === null) {
        // As it was: held from here on against the custom properties tracked since too.
        one.setBy = now;
      }
    }
    readRewritten();
    return now;
  };

  /**
   * What was read of `el` looked at again where the page wrote on it, on
   * what gives it its values or round it, as often as it writes on but no
   * more than {@link RETURN_LOOK_MS} apart: a script may write a style's
   * value on every frame, which gives nothing to read until it stops.
   */
  const lookAnew = async (el: Element): Promise<void> => {
    if (looking.has(el)) {
      looking.set(el, true);
      return;
    }
    try {
      let before: SetBy | null = null;
      for (let wait = SETTLE_MS; ; wait = Math.min(2 * wait, RETURN_LOOK_MS)) {
        looking.set(el, false);
        const now = await lookOnce(el, before);
        const read = isShown(el) ? readOf(el) : [];
        // Looked at again while its sheets change, while a style's value moves, and where the page wrote on it meanwhile.
        const isDue =
          now === null ||
          looking.get(el) === true ||
          read.some((one) => !rewritten.has(one) && anewIn(one, now) !== null);
        if (read.length === 0 || !isDue) {
          return;
        }
        before = now;
        await waited(wait);
      }
    } finally {
      looking.delete(el);
    }
  };

  /** `el` heard no more, where nothing read of it is offered; whether it is so. */
  const unheardOf = (el: Element): boolean => {
    if (readOf(el).length > 0) {
      return false;
    }
    for (const one of setByHeard.get(el) ?? []) {
      one.disconnect();
    }
    setByHeard.delete(el);
    return true;
  };

  /**
   * The page's writes heard that may give `el` other values, for whatever
   * was read of it: each attribute its rules test and each style, on it and
   * on what it takes a value from, and what comes, goes or turns beside it
   * and inside it (`:has()`, `+`). Heard till nothing read of it is offered.
   */
  const hearSetBy = (el: Element) => {
    for (const one of setByHeard.get(el) ?? []) {
      one.disconnect();
    }
    const heard = () => {
      if (unheardOf(el)) {
        return;
      }
      lookAnew(el).catch(() => undefined);
    };
    const { body, documentElement } = el.ownerDocument;
    const tested = [
      ...new Set([
        ...STATE_ATTRIBUTES,
        ...(cascade.fresh(rootOf(el))?.built.attributes ?? []),
      ]),
    ];
    const above = new MutationWatch(heard);
    for (const at of [...chainOf(el), body, documentElement]) {
      above.observe(at, {
        attributes: true,
        attributeFilter: [...tested, "style"],
      });
    }
    const near = new MutationWatch(heard);
    near.observe(flatParent(el) ?? el, {
      attributes: true,
      attributeFilter: tested,
      childList: true,
      subtree: true,
    });
    setByHeard.set(el, [above, near]);
    heard();
  };

  /**
   * `read`'s answer with each custom property the pointer moves of what it
   * reads told: one no probe reads yet goes in what it is given to say so
   * in, is tracked by the next build, and `read` is made again. Left out, a
   * box like the element took the value it has under the pointer. In the
   * task `read` ends in; null once a newer pick began.
   */
  const tracked = async <T>(
    el: Element,
    live: () => boolean,
    read: (met: Untracked[]) => Promise<T | null>
  ): Promise<T | null> => {
    const asked: Untracked[] = [];
    for (;;) {
      const met: Untracked[] = [];
      const answer = await read(met);
      const due = met.filter(
        ({ name, root }) =>
          !asked.some((one) => one.name === name && one.root === root)
      );
      if (answer === null || due.length === 0) {
        return answer;
      }
      asked.push(...due);
      for (const { name, root } of due) {
        cascade.want(root, name);
      }
      if (!(
        (await between(live)) &&
        (await ready(el, live)) &&
        (await rested(el, live))
      )) {
        return null;
      }
    }
  };

  /** The values the pointer moves read at rest, into `said`, in slices of their own (tune-rest.ts), each read of the cascade and each box measured a step. False once a newer pick began. */
  const restRead = async (
    el: Element,
    said: Read,
    live: () => boolean
  ): Promise<boolean> => {
    const done = await tracked(el, live, (met) =>
      probing(() =>
        sliced(
          stepsAsPage(
            [el],
            readAtRestSteps(
              envFor(),
              el,
              said,
              cascade.outside(el.ownerDocument),
              met
            ),
            HANDED
          ),
          live,
          restTurn(el, live),
          readAtRestSteps
        )
      )
    );
    return done !== null && (await between(live));
  };

  /** Tasks 1 and 2: what sets each of `el`'s values and what would stand behind it, as its parts; null once a newer pick began. */
  const readParts = async (
    el: Element,
    live: () => boolean
  ): Promise<Pick<
    Chosen,
    "generation" | "parts" | "read" | "setBy"
  > | null> => {
    // Task 1: the read, after what gives the element its values, so what the page changes meanwhile is told by that.
    const setBy = await givenAtPress(el, live);
    const said = setBy && (await readIn(el, live));
    // The read's unmarking leaves its restyle due: paid by the settle, before the sheets are looked at again.
    if (!(said && (await rested(el, live)) && (await ready(el, live)))) {
      return null;
    }
    const generation = generationOf(el);
    // Task 1b, in slices of its own: what sets each value on each element of the chain itself. Then, in slices too, the proofs' reads (the slot, the runner-ups), which need nothing of the host, as the parts' winners carry the runner-ups to it; and the values the pointer changes, read at rest. What each marks and takes off restyles the chain, a step at a time.
    const owned = await probing(() =>
      sliced(
        stepsAsPage([el], ownSteps(envFor(), el, said), HANDED),
        live,
        restTurn(el, live),
        ownSteps
      )
    );
    if (owned === null || !(await rested(el, live))) {
      return null;
    }
    const proven = await probing(() =>
      sliced(
        stepsAsPage([el], proofSteps(envFor(), el, said), HANDED),
        live,
        restTurn(el, live),
        proofSteps
      )
    );
    if (proven === null || !(await rested(el, live))) {
      return null;
    }
    if (!(await restRead(el, said, live))) {
      return null;
    }
    // The places of what hands the element a value, read before the parts name them: a React page's are read off its fibers, and one read later would be in the next pick's ask and not in this one's.
    await placesRead(handersOf(el, said));
    if (!(await rested(el, live))) {
      return null;
    }
    const parts = await sliced(
      stepsAsPage([el], partsSteps(el, said), PART_NAMES),
      live,
      restTurn(el, live),
      partsSteps
    );
    // Task 2: the width flag.
    if (parts === null) {
      return null;
    }
    if (!(await between(live))) {
      return null;
    }
    await sliced(widthSteps(el, parts, said), live);
    return (await between(live))
      ? { generation, parts, read: said, setBy }
      : null;
  };

  /** `one` chosen, with what is offered of it: told, and marked till the panel says how. */
  const chosenTold = (
    one: Chosen,
    selection: TuneSelection,
    { again, ask }: { again: Chosen | null; ask: number }
  ): void => {
    chosen.set(one.id, one);
    last = one;
    one.before = again?.id ?? null;
    if (again) {
      carryEdits(one, again);
    }
    if (again && isAway(again)) {
      // Found: nothing was read of the one its document took, and nothing is asked of it any more.
      chosen.delete(again.id);
      rewritten.delete(again);
    }
    deps.post(TUNE_SELECTED, {
      ask,
      lines: linesBut(again ?? one),
      ...(again ? { own: again.id } : {}),
      selection:
        one.edits.length > 0 ? finished(selectionSteps(one)) : selection,
    } satisfies TuneSelected);
    if (!again) {
      marks.mark({
        el: one.el,
        name: selection.name,
        tag: "",
        scope: "line",
        grips: emptyGripStates(),
        reach: [],
      });
    }
    if (!again || markedId === again.id) {
      markedId = one.id;
    }
    hearSetBy(one.el);
    one.elsewhere = askElsewhere(one).catch(() => undefined);
    if (one.ask === null) {
      hearLine(one).catch(() => undefined);
    }
    // Its sheets changed since it was read, and what it was read of may be otherwise by them.
    if (generationOf(one.el) !== one.generation) {
      rewritten.add(one);
      readRewritten();
    }
  };

  /**
   * Whether the page took an update since `since` that a pick's answer is
   * older than. Of a file written a moment ago the host tells what it says
   * now, and the page shows what it said before until its dev server has told
   * it: an update due is waited for, as long as a keep waits on its own, and
   * one on its way until it lands. The server stamps each by the clock the
   * file was written by, so one of an earlier write, landing late, isn't
   * taken for it.
   */
  const updated = async (
    written: TuneTraced["written"],
    { by, since }: { by: number; since: number },
    live: () => boolean
  ): Promise<boolean> => {
    if (!(written && viteHeard)) {
      return false;
    }
    /** When the file was written, by the page's clock. */
    const at = written.at + ahead;
    const behind = () => {
      const arrival = updates.arrival(written.at);
      return (
        arrival === "due" ||
        (arrival === null &&
          performance.timeOrigin < at &&
          Date.now() < at + KEPT_WAIT_MS)
      );
    };
    while (live() && behind() && Date.now() < by) {
      await waited(KEPT_READ_MS);
    }
    return updates.landedAt >= since;
  };

  /** Whether a read since `before` ({@link sheetless}) found the page's sheets changed under it: it left out what it had to ask of them, so the element is read again, and refused once `by` leaves no time to. */
  const readShort = (before: number, by: number): boolean => {
    const short = sheetless > before;
    if (short && Date.now() >= by) {
      throw new Error(words.stylesMove);
    }
    return short;
  };

  /** When each file whose lines moved with no update sent was written, as the host said it ({@link linesMoved}): the page's code is of the text that stands. */
  const movedLines = new Map<string, number>();
  /** Whether the page's lines of `file` were put where its text of `at` or later has them. */
  const movedSince = (file: string, at: number): boolean =>
    [...movedLines].some(
      ([moved, when]) =>
        when >= at && (file === moved || file.endsWith(`/${moved}`))
    );
  /** The page's elements of a file put on the lines they stand on now, and what is held of its other chosen ones followed there. */
  const linesMoved = (moved: TuneMoved): void => {
    linesPut(documents(), moved);
    movedLines.set(moved.file, moved.at);
    for (const one of chosen.values()) {
      followedAt.delete(one);
    }
  };

  /** `el`'s parts as the read has them, asked of the host; one several declarations set in source is split and asked again ({@link partsApart}), and no part splits past its sides. */
  const tracedParts = async (
    el: Element,
    known: Pick<Chosen, "parts" | "read">
  ): Promise<
    Pick<Chosen, "anchor" | "parts"> & {
      traced: TuneTraced | TuneRefusal;
      tuneAsk: TuneAsk | null;
    }
  > => {
    const { parts, read } = known;
    const { anchor, tuneAsk, said } = await askOf(el, parts, read);
    // Where its file's lines stand is this ask's alone: every other is of a place it has put right.
    const drawn = placesDrawn(el);
    const traced = tuneAsk
      ? await traceOf(drawn ? { ...tuneAsk, drawn } : tuneAsk)
      : refusalOf("no-stamp", said);
    if (!("code" in traced) && traced.moved) {
      linesMoved(traced.moved);
      return tracedParts(el, known);
    }
    const apart = "code" in traced ? undefined : traced.apart;
    return apart
      ? tracedParts(el, {
          parts: asPage(
            [el],
            () => partsApart(el, read, parts, apart),
            PART_NAMES
          ),
          read,
        })
      : { anchor, parts, traced, tuneAsk };
  };

  /** A pick's tasks past its press, each answer said while `live` holds; whether it is to be read again, the page having taken the element out, changed a sheet under the read or taken an update before it was told of. */
  const readAndOffer = async (
    ladder: Element[],
    rung: number,
    el: Element,
    picked: Picked,
    live: () => boolean
  ): Promise<boolean> => {
    const { by } = picked;
    const since = Date.now();
    const before = sheetless;
    const known = await readParts(el, live);
    if (!known) {
      return !isShown(el);
    }
    if (readShort(before, by)) {
      return true;
    }
    // Task 3: the ask, with the element's own place (a library's for an element a library draws); a React page's places read off its fibers first.
    const { anchor, parts, traced, tuneAsk } = await tracedParts(el, known);
    if (!live()) {
      return !isShown(el);
    }
    if (
      !("code" in traced) &&
      (await updated(traced.written, { by, since }, live)) &&
      Date.now() < by
    ) {
      return true;
    }
    const { generation, read, setBy } = known;
    const { landedAt } = updates;
    const made = { anchor, el, generation, ladder, parts, rung, setBy };
    return offerRead(
      { ...made, said: read, traced, tuneAsk },
      { ...picked, landedAt },
      live
    );
  };

  /** A pick's tasks 4 on: the steps' names where the host gives none, the element's place among its line's, then the offers; whether it is to be read again ({@link readAndOffer}). */
  const offerRead = async (
    read: Omit<Parameters<typeof chosenOf>[0], "scales" | "stood">,
    {
      again,
      ask,
      by,
      landedAt,
      stood,
    }: Picked & {
      /** The page's last update as the host was asked of it: its places are of that text. */
      landedAt: number;
    },
    live: () => boolean
  ): Promise<boolean> => {
    const { el, traced } = read;
    const before = sheetless;
    const scales =
      "code" in traced
        ? await sliced(
            pageScaleSteps(
              cascade.fresh(el.ownerDocument)?.built?.allCustoms ?? []
            ),
            live
          )
        : traced.scales;
    // Its places read by now, a React page's too: its line is known.
    stood.key = lineKeyOf(el, "");
    stood.uses = usesOf(el);
    stood.place = await sliced(placeSteps(el), live);
    if (!scales || stood.place === null || !(await between(live))) {
      return !isShown(el);
    }
    const one = chosenOf({ ...read, scales, stood });
    const selection = await offer(one, live);
    if (live() && readShort(before, by)) {
      return true;
    }
    followedAt.set(one, landedAt);
    if (!(await placesOfNow(one, again, live))) {
      return true;
    }
    if (selection && live()) {
      chosenTold(one, selection, { again, ask });
      return false;
    }
    return !isShown(el);
  };

  /** A task's end: the page's turn, a frame's where the next one computes styles (tune-frames.ts), and whether this pick is still the newest. */
  const between = async (
    live: () => boolean,
    turn: () => Promise<void> = nextTask
  ): Promise<boolean> => {
    await turn();
    return live();
  };

  /**
   * The page's turn with what is due settled and the chain of `el` at rest
   * ({@link untilAtRest}, a settle before each time it asks): each pass
   * that marks the chain or reads it at rest begins with no transition or
   * animation that ends still running on it. The handles are drawn in the
   * press's task and don't wait.
   */
  const rested = (el: Element, live: () => boolean): Promise<boolean> =>
    untilAtRest(chainOf(el), live, frames.settled);

  /** The turn between the slices of a pass that marks `el`'s chain or reads it: {@link rested}, so a transition the page starts on the chain between two of its tasks (a press let go, a hover left) has ended before the next reads it. */
  const restTurn =
    (el: Element, live: () => boolean) => async (): Promise<void> => {
      await rested(el, live);
    };

  /** The paint the press began (the element's outline and handles) settled and drawn by the browser ({@link marks}' `drawn`); false once a newer pick began. */
  const pressDrawn = async (live: () => boolean): Promise<boolean> => {
    await marks.drawn();
    return live();
  };

  /** What gives `el` its values as its read begins ({@link setBySteps}): once the browser has drawn what the press painted (tune-marks.ts `drawn`), its sheets made ready in a task before the read's, which then only looks again. Null once a newer pick began. */
  const givenAtPress = async (
    el: Element,
    live: () => boolean
  ): Promise<SetBy | null> => {
    if (!((await pressDrawn(live)) && (await between(live, frames.settled)))) {
      return null;
    }
    for (;;) {
      if (!(await ready(el, live))) {
        return null;
      }
      const setBy = await sliced(setBySteps(envFor(), el), live);
      if (setBy || !live()) {
        return setBy;
      }
    }
  };

  /** Task 1, the read; a hop to a custom property the probe sheet doesn't track yet builds it again and reads once more. Null once a newer pick began. */
  const readIn = async (
    el: Element,
    live: () => boolean
  ): Promise<Read | null> => {
    if (!((await rested(el, live)) && (await ready(el, live)))) {
      return null;
    }
    const said = await readSliced(el, live);
    if (!said || said.wanted.length === 0) {
      return said;
    }
    for (const one of said.wanted) {
      cascade.want(one.root, one.name);
    }
    return (await ready(el, live)) && (await rested(el, live))
      ? await readSliced(el, live)
      : null;
  };

  /**
   * The read's steps ({@link readSteps}) in slices, each begun at rest
   * ({@link restTurn}); null once a newer pick began. Of what Tune draws,
   * only what the element hands on is off for every step: with a padding off
   * for each, an element picked again while one stood drawn on it laid the
   * page out and walked its layers a step, 14 to 25 ms each of some 14 in
   * WebKit with 400 rows more.
   */
  const readSliced = (el: Element, live: () => boolean): Promise<Read | null> =>
    probing(() =>
      sliced(
        stepsAsPage([el], readSteps(envFor(), el), HANDED),
        live,
        restTurn(el, live),
        readSteps
      )
    );

  /**
   * The reads of the probe sheets, one at a time: each spread over tasks
   * leaves its attributes on elements between them (a rule left out, a
   * step's slot tried), and another read of an element meanwhile would take
   * them for its own. A pick's waits for the batch of a gate's under way,
   * never for the gate.
   */
  const probing = inTurn();

  /** `steps` each run as the page has `els` (Tune's drawing off for that step alone, {@link asPage}); a run of it is sliced as the kind of the steps it wraps (tune-slices.ts `sliced`). */
  const stepsAsPage = function* <T>(
    els: readonly Element[],
    steps: Steps<T>,
    names: NamesRead = null
  ): Steps<T> {
    try {
      for (;;) {
        const step = asPage(els, () => steps.next(), names);
        if (step.done) {
          return step.value;
        }
        // A cut stays a cut (tune-slices.ts `CUT`).
        yield step.value;
      }
    } finally {
      steps.return(undefined as never);
    }
  };

  /** `el` or its nearest ancestor that carries a place, each one's React places read to their end first; null where none does. */
  const anchorOf = async (el: Element): Promise<Element | null> => {
    let anchor: Element | null = el;
    await placesRead([el]);
    while (anchor && !stampOf(anchor)) {
      anchor = flatParent(anchor);
      if (anchor) {
        await placesRead([anchor]);
      }
    }
    return anchor;
  };

  /**
   * Where `el` is asked at: its anchor ({@link anchorOf}) and its place;
   * or, where it is written alike at several places of a server's
   * templates, itself at each of them, the first its place (core
   * `TUNE_PLACES_ATTRIBUTE`), so the host is asked at each.
   */
  const placedAt = async (
    el: Element
  ): Promise<{
    anchor: Element | null;
    places: TuneStamp[];
    stamp: TuneStamp | null;
  }> => {
    const places = placesOf(el);
    if (places.length > 1) {
      return { anchor: el, places, stamp: places[0] ?? null };
    }
    const anchor = await anchorOf(el);
    return { anchor, places: [], stamp: anchor ? stampOf(anchor) : null };
  };

  /**
   * Why no place names `el`, in words: its page's dev server runs with no
   * stamp (which neither React's fibers nor a Vue library's component
   * needs); else what draws it, and the place it stands in (`around`); else
   * that it has no line.
   */
  const unplacedOf = (
    el: Element,
    around: TuneStamp | null,
    anchor: Element | null
  ): string => {
    const library = drawnByOf(el);
    const lost = lineUntold(el);
    if (lost) {
      return lost === "changed"
        ? words.lineOld(el.localName)
        : words.lineUnkept(el.localName);
    }
    if (deps.unstamped && !library && !reactDrew(el)) {
      return words.unstamped(deps.unstamped);
    }
    if (svelteDue(el.ownerDocument)) {
      return words.lineDue;
    }
    return around
      ? words.drawnBy(
          library,
          placeWords(around, anchor ? callsOf(anchor) : [])
        )
      : words.noLine;
  };

  /**
   * What the host is asked of `el`'s parts, with the element's own place;
   * null, with why, where it has none: its nearest stamped ancestor (its
   * anchor) is another element, which the brief names. A place React's fibers give is read to its end first (each
   * read is bounded), and named as read at run time, with when the page
   * loaded: the host refuses one whose file changed since (plan v3 §3.3).
   */
  const askOf = async (
    el: Element,
    parts: ChosenPart[],
    said: Read
  ): Promise<{
    anchor: Element | null;
    said: string;
    tuneAsk: TuneAsk | null;
  }> => {
    const { anchor, places, stamp } = await placedAt(el);
    if (anchor !== el || !stamp) {
      // No place names the element itself: its ancestor's is another element's, so the host is not asked at it.
      return { anchor, said: unplacedOf(el, stamp, anchor), tuneAsk: null };
    }
    const handers = handersOf(el, said);
    const built = cascade.fresh(el.ownerDocument)?.built;
    const flow = said.flows.get(el) ?? "lt";
    const loaded = el.ownerDocument.defaultView?.performance.timeOrigin;
    const sources = await madeSources([stamp.file], viteClient());
    return {
      anchor,
      said: "",
      tuneAsk: {
        stamp,
        calls: callsOf(el),
        given: givenOf(el),
        wraps: wrapsOf(el),
        tag: el.localName,
        classes: [...el.classList],
        attributeClasses: svelteClasses(el) ?? reactClasses(el),
        width: widthOf(el),
        flow,
        winners: parts.flatMap((part) => part.winner ?? []),
        declared: built?.allCustoms ?? [],
        utilities: built?.utilities ?? null,
        reads: built
          ? Object.fromEntries(
              [...built.reads].map(([name, by]) => [name, [...by]])
            )
          : {},
        runtime: [...new Set([el, ...handers].flatMap(runtimePlaces))],
        sources,
        ...(places.length > 0 ? { places } : {}),
        ...(loaded === undefined ? {} : { loaded: Math.floor(loaded) }),
      },
    };
  };

  /** The chosen element as the offers, drawings and keeps read it, the host's answer laid on its parts. */
  const chosenOf = (made: {
    anchor: Element | null;
    el: Element;
    generation: number | null;
    ladder: Element[];
    parts: ChosenPart[];
    rung: number;
    said: Read;
    scales: Chosen["scales"];
    setBy: SetBy;
    stood: Stood;
    traced: TuneTraced | TuneRefusal;
    tuneAsk: TuneAsk | null;
  }): Chosen => {
    const { el, parts, traced } = made;
    const answered = "code" in traced ? null : traced;
    for (const [at, part] of parts.filter((one) => one.winner).entries()) {
      part.traced = answered?.winners[at] ?? null;
    }
    const root = answered?.root ?? "";
    const stampsBy = new Map<string, string>();
    for (const each of [el, ...made.ladder, ...chainOf(el)]) {
      const stamp = stampOf(each);
      const attribute = each.getAttribute(STAMP_ATTRIBUTE);
      if (stamp && attribute !== null) {
        stampsBy.set(keyOf(stamp, root), attribute);
      }
    }
    const holds = new Holds();
    return {
      behind: false,
      candidates: new Map(),
      demoted: new Map(),
      refuses: new Map(),
      edited: false,
      edits: [],
      elsewhere: Promise.resolve(),
      reachedAt: mounts.count,
      fallbacks: new Map(),
      generation: made.generation,
      rules: new RulesRead(buildsFor(el), answered?.modules),
      stays: new Set(),
      strayed: new Map(),
      verdicts: new Map(),
      anchor: made.anchor,
      ask: made.tuneAsk,
      before: null,
      el,
      gates: new Map(),
      given: new Given(holds),
      holds,
      inside: new Map(),
      id: crypto.randomUUID().slice(0, 8),
      ladder: made.ladder,
      ordered: new Set(),
      parts,
      reaches: new Map(),
      readOn: new WeakSet(),
      mayReach: new Map(),
      read: made.said,
      root,
      rung: made.rung,
      scales: made.scales,
      setBy: made.setBy,
      shown: new Set(),
      steps: new Map(),
      stood: made.stood,
      stamped: stampsBy,
      traced: answered,
      unanswered: "code" in traced ? traced : null,
    };
  };

  /* Offers --------------------------------------------------------------- */

  /** The element `source`'s write stands on for `part`: a class or a style the first of the chain in its reach, a rule's own place the element. */
  const standsOn = (
    one: Chosen,
    part: ChosenPart,
    source: TuneSource,
    link: number
  ): Element =>
    source.preview.kind === "utilities" || source.preview.kind === "inline"
      ? (takerIn(one, part, source.reach, link) ?? one.el)
      : one.el;

  /** The element of the chosen one's chain that takes a write of `reach`: the first the page tells does; else the first a component used there is round, which the host traced the write from. */
  const takerIn = (
    one: Chosen,
    part: ChosenPart,
    reach: TuneReachRule,
    link: number,
    chain: readonly Element[] = chainOf(one.el)
  ): Element | undefined => {
    const takes = (at: Element) => inReach(one, part, reach, link, at);
    return (
      chain.find((at) => takes(at)) ??
      chain.find((at) => wrappedIn(at, one, reach) && takes(at) === null)
    );
  };

  /**
   * Whether `at` is one of the elements a reach rule moves: drawn at its
   * line (with its classes), or from its call site, or carrying its class
   * at one of its lines, or matched by its rule. Null for one the page
   * can't tell: at its line without the literal's classes, where the write
   * adds a class of its own (core `ADDED`: the literal isn't on it, or a
   * merge dropped its class and will keep the added one); drawn from its
   * call site at another line, with the literal's classes
   * ({@link mayTakeLiteral}); or with a component used there round it
   * ({@link mayBeWrappedIn}).
   */
  const inReach = (
    one: Chosen,
    part: ChosenPart,
    reach: TuneReachRule,
    link: number,
    at: Element
  ): boolean | null => {
    const { root } = one;
    switch (reach.kind) {
      case "stamp": {
        const { key } = placeKeyOf(reach.stamp, root);
        if (lineKeysAt(at, root).writtenAt(key)) {
          return carriesLiteral(at, reach);
        }
        if (mayBeWrappedIn(at, one, reach)) {
          return carriesLiteral(at, reach) === false ? false : null;
        }
        // One of the same component whose line React no longer names may be drawn there too.
        return lineUntold(at) && sameComponent(at, one.el) ? null : false;
      }
      case "call":
        return atCall(one, reach, at);
      case "stamps":
        return takesShared(one, reach, at);
      case "rule": {
        return bodiesIn(one, part, reach, link).all.some(({ declaration }) =>
          stands(at, declaration.entry)
        );
      }
    }
  };

  /** The declarations a reach's write moves ({@link bodiesOf}), found once while the probe sheet they are of stands; none where no rule sets the link, or the reach is no rule's. */
  const bodiesKept = new WeakMap<
    TuneReachRule,
    { bodies: Bodies; built: Built }
  >();
  /** One declaration as the only body a write moves, made once for each: asked of every element a rule's reach tests. */
  const aloneKept = new WeakMap<Declaration, Bodies>();
  const aloneOf = (declaration: Declaration): Bodies => {
    let alone = aloneKept.get(declaration);
    if (!alone) {
      alone = { all: [{ declaration }], unsure: false };
      aloneKept.set(declaration, alone);
    }
    return alone;
  };
  /** A document's probe build as it stands, asked once a reach pass. */
  const freshBuilt = (doc: Document): Built | undefined => {
    if (reachPass?.built.has(doc)) {
      return reachPass.built.get(doc);
    }
    const built = cascade.fresh(doc)?.built;
    sheetless += built ? 0 : 1;
    reachPass?.built.set(doc, built);
    return built;
  };
  const bodiesIn = (
    one: Chosen,
    part: ChosenPart,
    reach: TuneReachRule,
    link: number
  ): Bodies => {
    const setter = part.answer.links[link]?.setter;
    const own = setter?.kind === "rule" ? setter.declaration : null;
    const built = freshBuilt(one.el.ownerDocument);
    if (!(own && reach.kind === "rule" && reach.taken && built)) {
      return own ? aloneOf(own) : NO_BODIES;
    }
    let kept = bodiesKept.get(reach);
    if (kept?.built !== built) {
      kept = { bodies: bodiesOf(built, own, reach.taken), built };
      bodiesKept.set(reach, kept);
    }
    return kept.bodies;
  };

  /** A native selector every element a reach rule may move matches: a line's classes, whatever tag it draws, a class, a rule's selector; every element where a write adds a class of its own, which those without the old one take too. Null where no rule of the page is the reach's. */
  const candidatesOf = (
    one: Chosen,
    part: ChosenPart,
    reach: TuneReachRule,
    link: number
  ): string | null => {
    switch (reach.kind) {
      case "stamp":
      case "call": {
        // Any tag: one line may draw several (`<svelte:element>`, a JSX `<Tag>`, Vue's `<component :is>`), and its stamp marks each, by its stamp's attribute where the stage stamps it.
        const classes = reach.added ? [] : reach.signature;
        const attribute = one.stamped.get(
          placeKeyOf(reach.stamp, one.root).key
        );
        return `${attribute === undefined ? "*" : `[${STAMP_ATTRIBUTE}="${CSS.escape(attribute)}"]`}${classes.map((name) => `.${CSS.escape(name)}`).join("")}`;
      }
      case "stamps":
        return reach.added
          ? "*"
          : [...new Set([reach.token, ...reach.signature])]
              .map((name) => `.${CSS.escape(name)}`)
              .join("");
      case "rule": {
        const { all } = bodiesIn(one, part, reach, link);
        return all.length > 0
          ? all.map(({ declaration }) => declaration.entry.whole).join(", ")
          : null;
      }
    }
  };

  /** Each document's candidates ({@link candidatesOf}) told by {@link inReach}: those that move, and those it can't tell; null where the reach's rule isn't on the page, or its selector is one this browser won't query. */
  const toldSteps = function* (
    one: Chosen,
    part: ChosenPart,
    reach: TuneReachRule,
    link: number
  ): Steps<{ found: Element[]; others: Element[] } | null> {
    const selector = candidatesOf(one, part, reach, link);
    yield;
    if (selector === null) {
      return null;
    }
    const found: Element[] = [];
    const others: Element[] = [];
    const taker =
      reach.kind === "rule" ? undefined : takerIn(one, part, reach, link);
    try {
      let tested = 0;
      for (const el of yield* candidatesSteps(one.el, reach, selector)) {
        const moves = el === taker || inReach(one, part, reach, link, el);
        if (moves !== false) {
          (moves ? found : others).push(el);
        }
        tested += 1;
        if (tested % REACH_BATCH === 0) {
          yield;
        }
      }
    } catch {
      return null;
    }
    return { found, others };
  };

  /** The elements a reach rule moves; those the page can't tell go into `may`. */
  const reachBySteps = function* (
    one: Chosen,
    part: ChosenPart,
    reach: TuneReachRule,
    link: number,
    may: MayReach
  ): Steps<Element[]> {
    const told = yield* toldSteps(one, part, reach, link);
    if (!told) {
      return [one.el];
    }
    const { found, others } = told;
    if (reach.kind === "rule") {
      return found;
    }
    const { added } = reach;
    const setter = part.answer.links[link];
    if (setter && bearerOf(setter)) {
      // The class styles what is under the elements that carry it: what is under one without it, its rule doesn't name, nor what is under one that may not take it.
      may.unsure ||=
        others.length > 0 ||
        (added !== undefined &&
          found.some((el) => !el.classList.contains(added.beside)));
    } else {
      const on = new Set(found);
      may.els.push(...others.filter((el) => !insideTaker(el, one, reach, on)));
    }
    return yield* borneSteps(part, link, found);
  };

  /**
   * The elements a class moves where an ancestor carries it for its rule
   * ({@link bearerOf}): those the rule styles under each element that
   * carries the class; `carriers` themselves where the link has no bearer.
   */
  const borneSteps = function* (
    part: ChosenPart,
    link: number,
    carriers: Element[]
  ): Steps<Element[]> {
    const at = part.answer.links[link];
    const setter = at?.setter;
    if (!(at && setter?.kind === "rule" && bearerOf(at))) {
      return carriers;
    }
    const { entry } = setter.declaration;
    const on = new Set(carriers);
    const found: Element[] = [];
    try {
      for (const el of matching(entry.whole)) {
        if (stands(el, entry) && isInside(el, on)) {
          found.push(el);
        }
        yield;
      }
    } catch {
      // A selector this browser won't query: nothing it can draw on.
      return [];
    }
    return found;
  };

  /** A source's reach, found once. */
  const reachSteps = function* (
    one: Chosen,
    partAt: number,
    scope: TuneScope,
    sourceAt: number
  ): Steps<Element[]> {
    const key = sourceKey(partAt, scope, sourceAt);
    let found = one.reaches.get(key);
    if (!found) {
      const part = one.parts[partAt];
      const offer = changeOfferOf(one, partAt, scope);
      const source = offer?.sources[sourceAt];
      // An agent's change is drawn on the element alone: the agent decides what else it moves.
      const may = noOthers();
      if (offer?.kind === "agent") {
        found = [one.el];
      } else {
        found =
          part && source
            ? yield* reachBySteps(
                one,
                part,
                source.reach,
                part.traced?.link ?? 0,
                may
              )
            : [];
      }
      one.reaches.set(key, found);
      one.mayReach.set(key, may);
    }
    return found;
  };

  const reachOf = (
    one: Chosen,
    partAt: number,
    scope: TuneScope,
    sourceAt: number
  ): Element[] => finished(reachSteps(one, partAt, scope, sourceAt));

  /** A removal's reach, found once: every place's it deletes, each once. */
  const removalReachSteps = function* (
    one: Chosen,
    partAt: number,
    scope: TuneScope
  ): Steps<Element[]> {
    const key = removalKey(partAt, scope);
    let found = one.reaches.get(key);
    if (!found) {
      const part = one.parts[partAt];
      const offer = removeOfferOf(one, partAt, scope);
      const [removal] = offer?.sources ?? [];
      const may = noOthers();
      if (offer?.kind === "agent") {
        found = [one.el];
      } else {
        const moved = new Set<Element>();
        for (const reach of removal?.reach ?? []) {
          for (const el of yield* reachBySteps(one, part, reach, 0, may)) {
            moved.add(el);
          }
        }
        found = [...moved];
      }
      one.reaches.set(key, found);
      one.mayReach.set(key, may);
    }
    return found;
  };
  const removalReachOf = (
    one: Chosen,
    partAt: number,
    scope: TuneScope
  ): Element[] => finished(removalReachSteps(one, partAt, scope));

  /**
   * Whether the place a reach rule writes at is known: a rule's always; a
   * class's or a style's only where the chosen element carries its own
   * stamp. An unstamped element is asked with its nearest stamped
   * ancestor's stamp, so the host's class and style places are that
   * ancestor's, never the element's own (plan §2, proof 1).
   */
  const placed = (one: Chosen, rules: TuneReachRule[]): boolean =>
    rules.every((rule) => rule.kind === "rule") ||
    stampOf(one.el) !== null ||
    placesOf(one.el).length > 1;

  /** A brief as the agent gets it: on a page whose templates PortBay's stamper would place, with how it goes in, the person asked first. */
  const briefed = (brief: string): string =>
    deps.stamper ? `${brief}\n${words.stamperSetup(deps.stamper)}` : brief;

  /** Each element's files: its own line's and each call site's, read once a pick. */
  let filesKept = new WeakMap<Element, string[]>();
  const filesOf = (one: Chosen, el: Element): string[] => {
    let files = filesKept.get(el);
    if (!files) {
      const stamp = stampOf(el);
      files = [
        ...(stamp ? [fileFrom(stamp.file, one.root)] : []),
        ...callsOf(el).map((call) => fileFrom(call.file, one.root)),
      ];
      filesKept.set(el, files);
    }
    return files;
  };

  /** Files a source uses that no element it moves is drawn from. */
  const beyondSteps = function* (
    one: Chosen,
    files: string[],
    reach: Element[]
  ): Steps<string[]> {
    const drawn = new Set<string>();
    for (const el of files.length > 0 ? reach : []) {
      for (const file of filesOf(one, el)) {
        drawn.add(file);
      }
      yield;
    }
    return files.filter((file) => !drawn.has(fileFrom(file, one.root)));
  };

  /** The step a source's proofs are made on: the first the element resolves to a value other than its own. */
  const proofStep = function* (
    one: Chosen,
    part: ChosenPart,
    source: TuneSource
  ): Steps<TuneStep | null> {
    for (const each of one.steps.get(part.property) ?? []) {
      if (
        Object.hasOwn(source.preview.steps, each.token) &&
        !sameOn(
          one.el,
          part.longhand,
          one.given.step(source, each.token) ?? each.value,
          part.value
        )
      ) {
        return each;
      }
      yield;
    }
    return null;
  };

  /**
   * Task 4 (3.2 g, proof 4): every write's "it wins" (a place he picks is
   * written as he asks, and an agent's change is the agent's), read from
   * the read; with the measure jobs its "it moves" takes, which
   * {@link movedSteps} reads in a task of its own.
   */
  const verdictSteps = function* (one: Chosen): Steps<GivenJob[]> {
    const chain = chainOf(one.el);
    one.verdicts.clear();
    // A place he picks is a write too: offered only where it wins on the element.
    const writes = offeredSources(one).filter((item) => item.kind !== "agent");
    // A step's class written `!important` is tried against the slot's important rule, read only where one is.
    if (
      writes.some(({ source }) =>
        Object.values(source.preview.css).some((css) => IMPORTANT.test(css))
      )
    ) {
      readImportant(envFor(), one.read);
      yield;
    }
    const jobs: GivenJob[] = [];
    for (const item of writes) {
      const { job, refusal } = yield* verdictOf(one, item, chain);
      one.verdicts.set(item.key, refusal);
      if (job) {
        jobs.push(job);
      }
      yield;
    }
    return jobs;
  };

  /** What `asks` read of the chosen element that the pointer moves, as it is at rest (tune-rest.ts): as steps a slicer cuts apart, each read as the page has the element. */
  const handedOnSteps = (
    one: Pick<Chosen, "el" | "read">,
    asks: readonly RestAsk[],
    { had, met }: Omit<RestOf, "read">
  ): Steps<Handed> =>
    stepsAsPage(
      [one.el],
      handedAtRestSteps(
        envFor(),
        one.el,
        cascade.outside(one.el.ownerDocument),
        asks,
        { had, met, read: one.read }
      ),
      HANDED
    );

  /** What `asks` read of the chosen element that the pointer moves, `had` told before, whole for the task this returns in: the pointer may have come to the element since. Null once a newer pick began. */
  const handedNow = (
    one: Chosen,
    asks: readonly RestAsk[],
    had: Handed,
    live: () => boolean
  ): Promise<Handed | null> =>
    tracked(one.el, live, (met) =>
      probing(() =>
        sliced(handedOnSteps(one, asks, { had, met }), live, frames.settled)
      )
    );

  /** What each of `measures` computes to as it would on the chosen element at rest, by key: read a batch at a time in one box, whose making alone reads the element. */
  const measured = function* (
    one: Pick<Chosen, "el" | "read">,
    measures: readonly Measure[],
    met: Untracked[]
  ): Steps<Map<string, string>> {
    const { el } = one;
    const values = new Map<string, string>();
    if (measures.length === 0) {
      return values;
    }
    const texts = measures.flatMap((each) => each.values);
    const asks = measures.flatMap(({ longhand, values: each }) =>
      each.map((text) => ({ longhand, text }))
    );
    // What the box is handed read first, a read of the cascade or a box measured a step.
    const handed = yield* handedOnSteps(one, asks, { met });
    const box = asPage(
      [el],
      () =>
        boxLike(el, cascade.outside(el.ownerDocument), texts, {
          handed: handedTo(handed, asks),
        }),
      HANDED
    );
    try {
      // Each batch's probes made inside the slice that reads them, so its clock counts their restyle: all of them made at once would restyle hundreds of nodes in the first batch's task.
      for (let at = 0; at < measures.length; at += MEASURE_BATCH) {
        yield;
        const nodes = measures
          .slice(at, at + MEASURE_BATCH)
          .map(({ key, place }) => [key, place(box)] as const);
        for (const [key, value] of nodes) {
          values.set(key, value());
        }
      }
    } finally {
      box.remove();
    }
    return values;
  };

  /** Task 4b: who moves, each proven source's declarations on a measure node (its steps resolved there); a source whose value doesn't move there is refused with why. */
  const movedSteps = function* (
    one: Chosen,
    jobs: GivenJob[],
    met: Untracked[]
  ): Steps<true> {
    const moved = yield* measured(
      one,
      asPage([one.el], () => jobMeasures(one.el, jobs), PART_NAMES),
      met
    );
    for (const job of jobs) {
      const part = one.parts[Number(job.key.split(":")[0])];
      if (part && moved.get(job.key) === part.value) {
        one.verdicts.set(job.key, unmovedWords(one.el, part));
      }
    }
    return true;
  };

  /** What a source's "it moves" measures: what its proof's step declares, on element `on` where it stands on one, through the links before it; null where no step moves it. */
  const moveJob = (
    holds: Holds,
    { key, link, part: { answer, longhand, property }, source }: OfferedSource,
    step: TuneStep | null,
    on: Element | null,
    target: Element
  ): GivenJob | null => {
    const gives = step ? source.preview.steps[step.token] : undefined;
    return gives
      ? {
          declarations: [
            ...throughOf(answer, link, on),
            ...holds.on(target, gives),
          ],
          key,
          longhand,
          property,
        }
      : null;
  };

  /** Why a class or a style written at a place none of the chosen element's chain is told to stand at is the agent's: its use site's component may give it to another element; else the page can't prove it wins there. */
  const unreachedWords = (
    { el, root }: Chosen,
    reach: TuneReachRule
  ): string => {
    const key = reach.kind === "call" ? placeKeyOf(reach.call, root).key : null;
    const use = callsOf(el).find((call) => callKey(call, root) === key);
    return use
      ? words.classStrays(use.component, el.localName, false)
      : words.unproven;
  };

  /**
   * The element a source's proof stands on: a class or a style on an
   * element of the chain; a rule's own place needs none (the winner's).
   * Why none can be: none in its reach, or a declaration it gives under a
   * container condition the judge can't decide there, whether it counts
   * never taken for told.
   */
  const proofTargetOf = (
    one: Chosen,
    { link, part, source }: OfferedSource,
    chain: Element[]
  ): { onElement: boolean; refusal: string | null; target: Element | null } => {
    const onElement =
      source.preview.kind === "utilities" || source.preview.kind === "inline";
    const target = onElement
      ? (takerIn(one, part, source.reach, link, chain) ?? null)
      : one.el;
    if (!target) {
      return { onElement, refusal: unreachedWords(one, source.reach), target };
    }
    return {
      onElement,
      refusal: undecidedOn(one.holds, source, target)
        ? words.containerUndecided
        : null,
      target,
    };
  };

  /** One source's "it wins" (3.2 g), and the measure job its "it moves" takes; its refusal's words where it is not proven. */
  const verdictOf = function* (
    one: Chosen,
    item: OfferedSource,
    chain: Element[]
  ): Steps<{ job: GivenJob | null; refusal: string | null }> {
    const { link, part, source, traced } = item;
    if (!placed(one, [source.reach])) {
      return { job: null, refusal: words.noLine };
    }
    const step = yield* proofStep(one, part, source);
    if (!step && one.given.fixed(source)) {
      // No step and no typed value moves the side from here (`space-y`'s start): what would change it is another setter's, the agent's to write.
      return {
        job: null,
        refusal: words.fixedSide(traced.set, one.given.fixed(source) ?? ""),
      };
    }
    const { onElement, refusal, target } = proofTargetOf(one, item, chain);
    if (refusal !== null || !target) {
      return { job: null, refusal };
    }
    const won = itWins({
      covered: source.preview.band
        ? reachedAt(one.el, source.preview.band, null)
        : true,
      longhand: part.longhand,
      preview: source.preview,
      read: one.read,
      step: step?.token ?? Object.keys(source.preview.steps)[0] ?? "",
      target,
      winner: part.answer.links[link]?.setter ?? null,
    });
    if (!won.wins) {
      return { job: null, refusal: refusalWords(won, traced.set) };
    }
    return {
      job: moveJob(one.holds, item, step, onElement ? target : null, target),
      refusal: null,
    };
  };

  /** Every source's and removal's reach found, kept on `one`. */
  const reachesSteps = function* (one: Chosen): Steps<true> {
    const pass: ReachPass = {
      built: new Map(),
      carried: new Map(),
      keys: new WeakMap(),
      lined: new Map(),
      matched: new Map(),
    };
    reachPass = pass;
    try {
      for (const p of one.parts.keys()) {
        for (const scope of ["line", "every"] as const) {
          for (const s of (
            changeOfferOf(one, p, scope)?.sources ?? []
          ).keys()) {
            yield* reachSteps(one, p, scope, s);
            yield;
          }
          if (removeOfferOf(one, p, scope)) {
            yield* removalReachSteps(one, p, scope);
          }
          yield;
        }
      }
    } finally {
      if (reachPass === pass) {
        reachPass = null;
      }
    }
    return true;
  };

  /**
   * Tasks 4 to 7: the steps; the verdicts, then who each proven source
   * moves; what each removable part falls back to; each source's reach; then
   * the selection. Each begins a task of its own, what is due on the page
   * settled first, and is cut where its cost grows: a batch of steps, a
   * source, a round of fallbacks, an element.
   * Null once a newer pick began.
   */
  const offer = async (
    one: Chosen,
    live: () => boolean
  ): Promise<TuneSelection | null> => {
    filesKept = new WeakMap();
    // The steps resolved where the element resolves them, before the verdicts, which pick a proof's step by its value. All of them: the panel's menus list each with its value, in order of size, and a step pressed is drawn at once.
    // With what each source makes of a step that isn't the step itself, in the same box.
    const values =
      (await between(live, frames.settled)) &&
      (await tracked(one.el, live, (met) =>
        probing(() => sliced(offeredMeasures(one, met), live, frames.settled))
      ));
    if (!values) {
      return null;
    }
    one.steps = new Map(
      TUNE_PROPERTIES.map((property) => [
        property,
        resolvedSteps(property, one.scales[property] ?? [], values),
      ])
    );
    one.given.take(values);
    if (!(await between(live, frames.settled))) {
      return null;
    }
    const jobs = await probing(() =>
      sliced(verdictSteps(one), live, frames.settled)
    );
    if (!(jobs && (await between(live, frames.settled)))) {
      return null;
    }
    if (!(
      (await tracked(one.el, live, (met) =>
        probing(() => sliced(movedSteps(one, jobs, met), live, frames.settled))
      )) && (await between(live, frames.settled))
    )) {
      return null;
    }
    const fallbacks = await fallbacksOf(one, live);
    if (!(fallbacks && (await between(live)))) {
      return null;
    }
    one.fallbacks = fallbacks;
    await fiberPlaces(one);
    const foundAt = mounts.count;
    // The reaches and the selection read the element's styles (whether a line shows, a gap as it is used): each of their tasks begins with what is due on the page settled, as the read's and the measures' do.
    if (!(
      (await between(live, frames.settled)) &&
      (await sliced(reachesSteps(one), live, frames.settled))
    )) {
      return null;
    }
    one.reachedAt = foundAt;
    return (await between(live, frames.settled))
      ? sliced(selectionSteps(one), live, frames.settled)
      : null;
  };

  /** The steps resolved where the element resolves them, with what each source makes of a step that isn't the step itself, in one box: the measures made as a step of their own, the slice's clock running over them too. */
  const offeredMeasures = function* (
    one: Chosen,
    met: Untracked[]
  ): Steps<Map<string, string>> {
    const given = yield* givenMeasures(one);
    const measures = [...stepMeasures(one.scales), ...given];
    yield;
    return yield* measured(one, measures, met);
  };

  /** The measures of what each source the host offers gives its part's side (tune-given.ts), each once: a source a step, each ask reading the conditions it stands under (a WebKit pick's offers asked in one step was 13 to 16 ms). */
  const givenMeasures = function* (one: Chosen): Steps<Measure[]> {
    const flow = flowIn(one);
    const jobs = new Map<string, GivenJob>();
    for (const { link, part, source } of offeredSources(one)) {
      const scale = one.scales[part.property] ?? [];
      const on = standsOn(one, part, source, link);
      for (const job of one.given.ask(part, source, scale, flow, on)) {
        jobs.set(job.key, job);
      }
      yield;
    }
    return jobMeasures(one.el, [...jobs.values()]);
  };

  /** Each reach rule a part's offers name that stands on lines, with its part: a rule's own reach needs no place. */
  const lineReachesOf = (
    one: Chosen
  ): { part: ChosenPart; rule: TuneReachRule }[] =>
    one.parts.flatMap((part, p) =>
      (["line", "every"] as const).flatMap((scope) =>
        [
          ...(changeOfferOf(one, p, scope)?.sources ?? []).map(
            (source) => source.reach
          ),
          ...(removeOfferOf(one, p, scope)?.sources[0]?.reach ?? []),
        ]
          .filter((rule) => rule.kind !== "rule")
          .map((rule) => ({ part, rule }))
      )
    );

  /** The native selectors of the elements the offers' reaches tell by their places: each one's own ({@link candidatesOf}), and those of other lines that show a use site's literal ({@link mayTakeLiteral}). Each with whether they are told by where they are used, as a use site's or a variants call's are, which React's fibers say of a stamped one too. */
  const lineSelectorsOf = (one: Chosen): Map<string, boolean> => {
    const selectors = new Map<string, boolean>();
    for (const { part, rule } of lineReachesOf(one)) {
      const own = candidatesOf(one, part, rule, part.traced?.link ?? 0);
      const literal = rule.kind === "call" ? literalSelector(one.el, rule) : "";
      if (own) {
        // What is drawn by a line no stamp marks (a component's tag) is told by its fibers too.
        const marked =
          rule.kind === "stamp" &&
          one.stamped.has(placeKeyOf(rule.stamp, one.root).key);
        selectors.set(own, selectors.get(own) === true || !marked);
      }
      if (literal) {
        selectors.set(literal, true);
      }
    }
    return selectors;
  };

  /**
   * On a page React drew, the places a reach reads off the fibers of every
   * element it may name, read to their end: an element whose place is still
   * being read is no element of its line, nor drawn from a use site, and a
   * reach found then leaves it out (a card a chart draws among the others,
   * the cells a stamped page's mapped row draws from one use). A stamped
   * element's own place is its stamp's; its use sites are its fibers'.
   */
  const fiberPlaces = async (one: Chosen): Promise<void> => {
    // A page whose own elements keep their places has none to read: the chosen element says which the page is.
    if (!(placesAsked(one.el) || (one.anchor && placesAsked(one.anchor)))) {
      return;
    }
    const els = new Set<Element>();
    for (const [selector, uses] of lineSelectorsOf(one)) {
      for (const el of queried(selector)) {
        if (placesAsked(el) && (uses || stampOf(el) === null)) {
          els.add(el);
        }
      }
    }
    if (els.size > 0) {
      await placesRead([...els]);
    }
  };

  /** Every element of every document a native selector matches; none for one this browser won't query. */
  const queried = (selector: string): Element[] => {
    try {
      return documents().flatMap((doc) => [...doc.querySelectorAll(selector)]);
    } catch {
      return [];
    }
  };

  /** The chosen element's selection as the panel reads it, from its verdicts, fallbacks and reaches as they stand. */
  const selectionSteps = function* (one: Chosen): Steps<TuneSelection> {
    const parts = new Map<TuneProperty, TunePart[]>();
    for (const [p, part] of one.parts.entries()) {
      const said = yield* partSteps(
        one,
        part,
        p,
        unplacedBearer(part) ? [] : (one.fallbacks.get(p) ?? [])
      );
      parts.set(part.property, [...(parts.get(part.property) ?? []), said]);
      yield;
    }
    return {
      id: one.id,
      ladder: { parent: one.rung < one.ladder.length - 1, child: one.rung > 0 },
      name: nameOf(one.el),
      at: placeOf(one),
      properties: TUNE_PROPERTIES.map((property): TuneRead => ({
        property,
        steps: one.steps.get(property) ?? [],
        parts: parts.get(property) ?? [],
      })),
    };
  };

  /** Where the chosen element is written, as the panel keys it: its stamp's line, else its anchor's with its own tag. */
  const placeOf = (one: Chosen): string => {
    const own = stampOf(one.el);
    if (own) {
      return placeWords(own, callsOf(one.el));
    }
    const anchor = one.anchor ? stampOf(one.anchor) : null;
    return anchor
      ? `${placeWords(anchor, one.anchor ? callsOf(one.anchor) : [])} ${one.el.localName}`
      : one.el.localName;
  };

  /**
   * The steps of `steps` that move nothing on this side of the element:
   * those that give it the value it computes now, the step it stands on
   * among them. A step that moves nothing is no change of the
   * part's, and nothing is written for it.
   */
  const stillOf = (
    one: Chosen,
    part: ChosenPart,
    source: TuneSource,
    steps: readonly string[]
  ): string[] => {
    // Read once a pick: what the element shows and what each step gives it stand while it is chosen.
    const kept = stillKept.get(source);
    if (kept?.part === part) {
      return kept.still;
    }
    const still = stillRead(one, part, source, steps);
    stillKept.set(source, { part, still });
    return still;
  };
  const stillKept = new WeakMap<
    TuneSource,
    { part: ChosenPart; still: string[] }
  >();
  const stillRead = (
    one: Chosen,
    part: ChosenPart,
    source: TuneSource,
    steps: readonly string[]
  ): string[] => {
    const resolved = new Map(
      (one.steps.get(part.property) ?? []).map(({ token, value }) => [
        token,
        value,
      ])
    );
    return steps.filter((token) => {
      if (token === part.traced?.step && part.each.length === 1) {
        return true;
      }
      const value = one.given.step(source, token) ?? resolved.get(token);
      // Still only where every side shows it already: one rule may give them several values.
      return (
        Boolean(value) &&
        part.each.every((side) =>
          sameOn(one.el, part.longhand, value ?? "", side.value)
        )
      );
    });
  };

  /** What each of `steps` gives this side once `source` writes it, where that isn't the step's own value. */
  const givesOf = (
    one: Chosen,
    part: ChosenPart,
    source: TuneSource,
    steps: readonly string[]
  ): Record<string, string> => {
    const own = new Map(
      one.steps.get(part.property)?.map(({ token, value }) => [token, value])
    );
    return Object.fromEntries(
      steps.flatMap((token) => {
        const given = one.given.step(source, token);
        return given === undefined || given === own.get(token)
          ? []
          : [[token, given]];
      })
    );
  };

  /** A part as the panel reads it: each control's offered, with the files each source uses that draw nothing here. */
  const partSteps = function* (
    one: Chosen,
    part: ChosenPart,
    p: number,
    fallbacks: TuneSideFallback[]
  ): Steps<TunePart> {
    const { traced } = part;
    const change = function* (
      scope: TuneScope
    ): Steps<TuneOffers["change"]["line"]> {
      const offered = changeOfferOf(one, p, scope) as TuneOffer<TuneSource>;
      const sources: TuneReached[] = [];
      for (const [s, source] of offered.sources.entries()) {
        const reach = yield* reachSteps(one, p, scope, s);
        const steps = Object.keys(source.preview.steps);
        sources.push({
          plan: offered.kind === "agent" ? "" : source.plan,
          steps,
          still: stillOf(one, part, source, steps),
          gives: givesOf(one, part, source, steps),
          rebuild: offered.kind === "agent" ? null : (source.rebuild ?? null),
          at: source.at,
          set: source.set,
          files: source.files,
          beyond: yield* beyondSteps(one, source.files, reach),
          note: source.note,
          covers: source.covers,
          beaten: source.beaten,
        });
      }
      return { ...offered, brief: briefed(offered.brief), sources };
    };
    const remove = function* (
      scope: TuneScope
    ): Steps<TuneOffers["remove"]["line"]> {
      const offered = removeOfferOf(one, p, scope);
      if (!offered) {
        return null;
      }
      const reach = yield* removalReachSteps(one, p, scope);
      const sources: TuneRemoveReached[] = [];
      for (const removal of offered.sources) {
        sources.push({
          step: removal.step ?? null,
          alone: removal.alone,
          at: removal.at,
          set: removal.set,
          note: removal.note,
          covers: removal.covers,
          files: removal.files,
          beyond: yield* beyondSteps(one, removal.files, reach),
          plan: offered.kind === "agent" ? "" : removal.plan,
        });
      }
      return { ...offered, brief: briefed(offered.brief), sources };
    };
    const link = traced ? part.answer.links[traced.link] : part.answer.links[0];
    return {
      field: part.field,
      sides: part.sides,
      each: part.each,
      value: partValueOf(part),
      // A step stands for every side only where they show one value.
      step: part.each.length > 1 ? null : (traced?.step ?? null),
      off: traced?.off ?? null,
      set: traced?.set ?? shownSetter(part.answer.links[0]?.setter ?? null),
      inherited:
        link?.holder && link.holder !== one.el ? nameOf(link.holder) : null,
      offers: {
        change: {
          line: yield* change("line"),
          every: yield* change("every"),
        },
        remove: {
          line: yield* remove("line"),
          every: yield* remove("every"),
        },
      },
      fallbacks,
    };
  };

  /**
   * The custom properties the chosen element's fallbacks read that go with
   * the class deleted for them, as they stand with it gone, by what asks (a
   * ring's shadow composed of `--tw-shadow`, which `shadow-xs` set): read
   * in a task each, and only for a value that reads one. Null once a newer
   * pick began.
   */
  const besideAsked = async (
    one: Chosen,
    asks: readonly FallbackAsk[],
    live: () => boolean
  ): Promise<Map<FallbackAsk, [string, string][]> | null> => {
    const { el } = one;
    const out = new Map<FallbackAsk, [string, string][]>();
    // Sides that fall to one declaration read the same beside it.
    const told = new Map<string, [string, string][]>();
    for (const ask of asks) {
      const { fallback, p, removal } = ask;
      const setter = one.parts[p]?.answer.links[0]?.setter;
      const takes =
        fallback.kind === "rule" && setter?.kind === "rule"
          ? takenWith(el, removal, readsIn(fallback.declaration[1]))
          : [];
      if (takes.length === 0 || setter?.kind !== "rule") {
        continue;
      }
      const key = `${p} ${fallback.declaration.join(":")}`;
      const had = told.get(key);
      if (had) {
        out.set(ask, had);
        continue;
      }
      if (!(
        (await between(live)) &&
        (await ready(el, live)) &&
        (await between(live, frames.settled))
      )) {
        return null;
      }
      const reading = await probing(() =>
        Promise.resolve(
          readMany(envFor(), [el], takes, {
            off: [setter.declaration.entry],
            gone: removal?.gone ? [removal.gone] : [],
          }).get(el)
        )
      );
      const beside = besideOn(
        el,
        takes,
        reading?.runnersUp ?? new Map(),
        cascade.fresh(rootOf(el))?.built
      );
      told.set(key, beside);
      out.set(ask, beside);
    }
    return out;
  };

  /** A fallback asked, past what the element's own rule declares of the value beside the body deleted ({@link Body}): that, which stands before any other rule's; none where it can't be told. */
  const askBeneath = (one: Chosen, ask: FallbackAsk): FallbackAsk[] => {
    const part = one.parts[ask.p];
    const [body] = (ask.removal?.reach ?? []).flatMap((reach) =>
      part && reach.kind === "rule" ? bodiesIn(one, part, reach, 0).all : []
    );
    if (body?.beneath === undefined) {
      return [ask];
    }
    const { beneath, declaration } = body;
    const value = beneath && givenBy(beneath, ask.longhand);
    const from = shownSetter({ declaration, kind: "rule" });
    return value
      ? [
          {
            ...ask,
            fallback: {
              declaration: [ask.longhand, value],
              from,
              kind: "rule",
            },
          },
        ]
      : [];
  };

  /** The parts whose every side computes what it falls back to already: a Remove of one moves nothing. One with a side that can't be told isn't. */
  const staysOf = (one: Chosen, said: readonly Fallen[]): Set<number> => {
    const alike = new Map<number, number>();
    for (const { ask, back } of said) {
      const { longhand, p } = ask;
      const part = one.parts[p];
      const now = one.read.values.get(longhand);
      if (
        part &&
        now &&
        back.value &&
        sameOn(one.el, longhand, back.value, now)
      ) {
        alike.set(p, (alike.get(p) ?? 0) + 1);
      }
    }
    return new Set(
      [...alike].flatMap(([p, sides]) =>
        sides === one.parts[p]?.sides.length ? [p] : []
      )
    );
  };

  /**
   * What each side of each removable part of the element falls back to (3.2 d,
   * extended): its runner-up's declaration computed on a box like the
   * element, or where only the element says it, set inline on it with
   * `!important`, read, and taken back in the same task, those whose names
   * stand apart at once, each such round a task of its own; an inherited
   * value read off the parent; an inherited longhand's other declaration on
   * a measure node inside it. What the pointer moves of what any of them
   * reads is read at rest first, once for all, in slices: read with each
   * round in its task, a chip's under the pointer, whose `:hover` moves its
   * fill, was 192 ms in Chromium at 4x. Null once a newer pick began.
   */
  const fallbacksOf = async (
    one: Chosen,
    live: () => boolean
  ): Promise<Chosen["fallbacks"] | null> => {
    const { el } = one;
    const outside = cascade.outside(el.ownerDocument);
    const { inherited, inMeasure, onEl } = fallbackKinds(
      fallbackAsks(one).flatMap((ask) => askBeneath(one, ask))
    );
    const beside = await besideAsked(one, onEl, live);
    if (!(beside && (await between(live, frames.settled)))) {
      return null;
    }
    // Nothing on it sets the value: where the browser's own sheet sets it, that is what it falls to, computed on it.
    const sheet = asPage(
      [el],
      () =>
        inherited.filter(
          (ask) =>
            ask.fallback.declaration[1] === "revert" &&
            sheetSets(el, outside, ask.longhand)
        ),
      HANDED
    );
    const fromParent = inherited.filter((each) => !sheet.includes(each));
    const read = await tracked(el, live, (met) =>
      probing(() =>
        sliced(
          atRestSteps(
            one,
            fromParent,
            [
              ...restAsksOf(inMeasure),
              ...restAsksOf(onEl, beside),
              ...restAsksOf(sheet),
            ],
            met
          ),
          live,
          frames.settled
        )
      )
    );
    if (!(read && (await between(live, frames.settled)))) {
      return null;
    }
    const { handed, inheritedAt } = read;
    const toBox = await handedNow(one, restAsksOf(inMeasure), handed, live);
    if (!toBox) {
      return null;
    }
    const inBox = measuredFallbacks(one, inMeasure, toBox);
    const tried = await triedFallbacks(one, onEl, { beside, handed }, live);
    if (!tried) {
      return null;
    }
    const parent = flatParent(el);
    const said: Fallen[] = [
      ...fromParent.map((ask) => ({
        ask,
        back: {
          kind: "inherited" as const,
          from: parent ? nameOf(parent) : null,
          value: inheritedAt.get(ask.longhand) ?? "",
        },
      })),
      ...inBox,
      ...tried,
    ];
    if (sheet.length > 0) {
      const toSheet =
        (await between(live, frames.settled)) &&
        (await handedNow(one, restAsksOf(sheet), handed, live));
      if (!toSheet) {
        return null;
      }
      said.push(...sheetFallbacks(one, sheet, toSheet));
    }
    one.stays = staysOf(one, said);
    return fallbacksBySide(said);
  };

  /** What `asks`, each a declaration of its own on a measure node like one the chosen element holds, compute to there. */
  const measuredFallbacks = (
    { el }: Chosen,
    asks: readonly FallbackAsk[],
    handed: Handed
  ): Fallen[] => {
    if (asks.length === 0) {
      return [];
    }
    const measures = asks.map(({ fallback, longhand }) => {
      const [declared, text] = fallback.declaration;
      return { declared, longhand, text };
    });
    const values = asPage(
      [el],
      () =>
        measuredAt(
          el,
          cascade.outside(el.ownerDocument),
          measures,
          handedTo(handed, measures)
        ),
      HANDED
    );
    return asks.map((ask) => ({
      ask,
      back: fallbackRead(ask, values.get(ask.longhand) ?? ""),
    }));
  };

  /** What `asks` compute to on the chosen element, or a box like it, with what stands `beside` each and what it reads `handed` at rest: those whose names stand apart at once, a round a task. Null once a newer pick began. */
  const triedFallbacks = async (
    one: Chosen,
    asks: readonly FallbackAsk[],
    {
      beside,
      handed,
    }: {
      beside: ReadonlyMap<FallbackAsk, [string, string][]>;
      handed: Handed;
    },
    live: () => boolean
  ): Promise<Fallen[] | null> => {
    const { el } = one;
    const outside = cascade.outside(el.ownerDocument);
    const out: Fallen[] = [];
    const tries = asks.map((ask) => ({
      ask,
      beside: beside.get(ask) ?? [],
      declaration: ask.fallback.declaration,
      el,
      longhand: ask.longhand,
    }));
    for (const round of roundsOf(tries)) {
      if (!(await between(live, frames.settled))) {
        return null;
      }
      const texts = restAsksOf(
        round.map(({ ask }) => ask),
        beside
      );
      const now = await handedNow(one, texts, handed, live);
      if (!now) {
        return null;
      }
      // Computed in a box like the element, nothing of its own drawing is read; on the element itself, every side it draws would stand beside what is tried.
      const alike = asPage(
        [el],
        () => round.every((each) => isAlike(each, outside)),
        HANDED
      );
      const values = asPage(
        [el],
        () => computedApart(el, outside, round, handedTo(now, texts)),
        alike ? HANDED : null
      );
      for (const [at, { ask }] of round.entries()) {
        out.push({ ask, back: fallbackRead(ask, values[at] ?? "") });
      }
    }
    return out;
  };

  /** What each of `asks` declares as it falls back, with what stands `beside` it, by the longhand it is asked for. */
  const restAsksOf = (
    asks: readonly FallbackAsk[],
    beside?: ReadonlyMap<FallbackAsk, [string, string][]>
  ): RestAsk[] =>
    asks.flatMap((ask) =>
      [ask.fallback.declaration, ...(beside?.get(ask) ?? [])].map(
        ([, text]) => ({ longhand: ask.longhand, text })
      )
    );

  /** What the chosen element's parent computes at rest for what `inherited` ask, and what `asks` read of the element that the pointer moves. */
  const atRestSteps = function* (
    one: Chosen,
    inherited: readonly FallbackAsk[],
    asks: readonly RestAsk[],
    met: Untracked[]
  ): Steps<{ handed: Handed; inheritedAt: Map<string, string> }> {
    const { el } = one;
    const parent = flatParent(el);
    const inheritedAt = parent
      ? yield* stepsAsPage(
          [el],
          valuesAtRestSteps(
            envFor(),
            parent,
            cascade.outside(el.ownerDocument),
            inherited.map(({ longhand }) => longhand),
            met
          ),
          [...HANDED, ...inherited.map(({ longhand }) => longhand)]
        )
      : new Map<string, string>();
    return { handed: yield* handedOnSteps(one, asks, { met }), inheritedAt };
  };

  /** What `asks`, inheriting values the browser's own sheet sets on the chosen element, fall to, what they read of it `handedAll` at rest: each computed on the element itself, which no box like it stands in, as it computes from its parent. */
  const sheetFallbacks = (
    one: Chosen,
    asks: readonly FallbackAsk[],
    handedAll: Handed
  ): Fallen[] => {
    if (asks.length === 0) {
      return [];
    }
    const { el } = one;
    const handed = [...handedTo(handedAll, restAsksOf(asks))];
    const values = asPage([el], () =>
      computedWith(
        asks.map((ask) => ({
          beside: handed,
          declaration: ask.fallback.declaration,
          el,
          longhand: ask.longhand,
        }))
      )
    );
    return asks.map((ask, at) => ({
      ask,
      back: { kind: "default", from: null, value: values[at] ?? "" },
    }));
  };

  /* Drawing ------------------------------------------------------------- */

  /** When each element's glide ends ({@link GLIDE_MS} after it was last given), ms on the page's clock. */
  const glideEnds = new Map<Element, number>();
  /** The one timer that takes the glide off the elements whose time is up ({@link endGlides}). */
  let glideTimer: ReturnType<typeof setTimeout> | undefined;

  /** The glide's attribute taken off each element whose glide has ended, then the timer set for the next one to end: one timer for every element, where a timer each was a timer's arming and clearing for each element drawn, a hundred and more on an every-use step, in the drawing's own task. */
  const endGlides = () => {
    glideTimer = undefined;
    const now = performance.now();
    let next = Number.POSITIVE_INFINITY;
    for (const [el, ends] of glideEnds) {
      if (ends <= now) {
        el.removeAttribute(GLIDE);
        easing.add(el);
        glideEnds.delete(el);
      } else {
        next = Math.min(next, ends);
      }
    }
    if (next < Number.POSITIVE_INFINITY) {
      glideTimer = setTimeout(endGlides, next - now);
    }
  };

  /**
   * Each element given the glide's attribute for a moment: the rule that
   * eases it stands with the probe sheet. The ones just given it, which the
   * caller lets a frame pass for before it changes them, so the browser
   * computes their transition in its own step and the change eases from
   * the value shown.
   */
  const glide = (els: Iterable<Element>): Element[] => {
    const fresh: Element[] = [];
    for (const el of els) {
      if (!el.hasAttribute(GLIDE)) {
        el.setAttribute(GLIDE, "");
        fresh.push(el);
      }
      glideEnds.set(el, performance.now() + GLIDE_MS);
    }
    if (glideTimer === undefined && glideEnds.size > 0) {
      glideTimer = setTimeout(endGlides, GLIDE_MS);
    }
    return fresh;
  };

  /**
   * Once no element glides (its glide's attribute taken off, and its
   * transitions ended), the page's frame after that
   * drawn and what it left due settled in tasks of their own: a value read
   * then is where it settles. False once `live` says no.
   */
  const glided = async (live: () => boolean): Promise<boolean> => {
    for (let ends = Math.max(0, ...glideEnds.values()); glideEnds.size > 0;) {
      await new Promise((done) => {
        setTimeout(done, Math.max(0, ends - performance.now()));
      });
      if (!live()) {
        return false;
      }
      ends = Math.max(0, ...glideEnds.values());
    }
    await frames.settled();
    const late = [...gliding.among([...easing]).values()].flat();
    await Promise.allSettled(late.map((one) => one.finished));
    await nextFrame();
    await frames.settled();
    return live();
  };

  const clearGlide = () => {
    clearTimeout(glideTimer);
    glideTimer = undefined;
    for (const el of glideEnds.keys()) {
      el.removeAttribute(GLIDE);
      easing.add(el);
    }
    glideEnds.clear();
  };

  /** The part a change names, by its property and sides. */
  const partAtOf = (one: Chosen, change: TuneChange): number =>
    one.parts.findIndex(
      (each) =>
        each.property === change.property &&
        each.sides.length === change.sides.length &&
        each.sides.every((side) => change.sides.includes(side))
    );

  /** The element a token's drawing stands on in place of `<html>` or `<body>`: the smallest box that reads it (a story's frame), else the chain's outermost element below `<body>` (a custom property set on the root restyles every element in Chromium). */
  const boxFor = (one: Chosen, el: Element): Element => {
    const doc = el.ownerDocument;
    if (el !== doc.documentElement && el !== doc.body) {
      return el;
    }
    const frame = frameOf(one.el);
    if (frame !== doc.documentElement && frame !== doc.body) {
      return frame;
    }
    return chainOf(one.el).at(-1) ?? el;
  };

  /** The gates' readings, one at a time: another asked for meanwhile (a keep's, a step drawn again as the element is read anew) finds the gates it waited for standing. */
  const gating = inTurn();

  /**
   * The gates of `changes` read, each where none stands. The elements they
   * mark are held from one to the next and let go after the last: a Remove
   * of four corners reads the same reach for each, and marked and let go of
   * it four times over. Each one's, or why it has none.
   */
  const gatesOf = (
    one: Chosen,
    changes: readonly TuneChange[]
  ): Promise<Map<TuneChange, Gate | string>> =>
    gating(async () => {
      const hold = newHold();
      const out = new Map<TuneChange, Gate | string>();
      // Who each moves is found by queries and matches, which pay whatever the page has left due.
      await frames.settled();
      try {
        for (const change of changes) {
          out.set(change, await gateOf(one, change, changes, hold));
        }
      } finally {
        // What the batches held taken off, the restyle of each turn's paid in a task of its own.
        await releaseHold(hold, GATE_MARKS, frames.settled);
      }
      return out;
    });

  /** The gates of `changes` as they stand; read again where one was let go since they were drawn (an update that landed, a class the page turned on what one reaches), with no word that another drawing comes. */
  const gatesNow = async (
    one: Chosen,
    changes: readonly TuneChange[]
  ): Promise<ReadonlyMap<TuneChange, Gate | string>> => {
    const out = new Map<TuneChange, Gate>();
    for (const change of changes) {
      const gate = gateStanding(one, change, changes);
      if (!gate) {
        return await gatesOf(one, changes);
      }
      out.set(change, gate);
    }
    return out;
  };

  /**
   * A source's or a removal's gate (3.5a.1, 4): its reach read in batches,
   * and drawn only where the written change wins too; for a removal, each
   * element's own fallback once every Remove of `changes` is made. Its
   * marks go in `hold`.
   */
  const gateOf = async (
    one: Chosen,
    change: TuneChange,
    changes: readonly TuneChange[],
    hold: MarkHold
  ): Promise<Gate | string> => {
    const live = () => chosen.get(one.id) === one;
    const asked =
      (await strayedWords(one, change, live)) ??
      gatePlanOf(one, change, changes);
    if (typeof asked === "string" || "drawn" in asked) {
      return asked;
    }
    const { gates } = one;
    /** Whether the page's sheets changed, or it replaced the element, while this was read: what it read stands for neither. */
    const passed = () => one.gates !== gates;
    const { falls, plan: told } = await mayTold(one, asked);
    const read = passed()
      ? null
      : await readTold(
          one,
          change,
          { ...asked, ...told },
          { hold, live, passed }
        );
    if (passed()) {
      return gateOf(one, change, changes, hold);
    }
    if (read === null) {
      return leftWords(one);
    }
    const { gate, plan, unread } = read;
    const taking = untoldTaking(one, plan, gate);
    const why = undrawnWhy({
      beaten: gate.beaten ?? null,
      doubts: gate.doubts,
      falls: gate.untold + falls,
      one,
      overrides: gate.overrides,
      taking,
      unread,
    });
    if (why !== null && undrawnDemotes(one, change, why)) {
      // Not offered as a write whose drawing shows all it moves: the agent's, drawn on the element alone.
      return gateOf(one, change, changes, hold);
    }
    await gateRead(one, change, plan, gate);
    if (passed()) {
      return gateOf(one, change, changes, hold);
    }
    gates.set(plan.key, gate);
    // Who it moves, now each is read: what its outline marks.
    one.reaches.set(plan.key, gate.drawn);
    return gate;
  };

  /** The gate of a change whose reach is told, read ({@link readAsked}) with what comes or goes with it; null where what it is read of left the page, or stands no more (`passed`). */
  const readTold = async (
    one: Chosen,
    change: TuneChange,
    told: Omit<GatePlan, "adds" | "drops" | "takes" | "variables">,
    {
      hold,
      live,
      passed,
    }: { hold: MarkHold; live: () => boolean; passed: () => boolean }
  ): Promise<{ gate: Gate; plan: GatePlan; unread: number } | null> => {
    // CawCo's own elements are never the page's: nothing is drawn on them. One that has left the page since the reach was found has no sheets to read it by.
    const asks = [...told.reach, ...told.may.els].filter(
      (el) => isShown(el) && !deps.own(el)
    );
    for (const el of asks) {
      one.readOn.add(el);
    }
    const roots = rootsOfReach(asks);
    if (!(await readyIn(roots, [], live))) {
      return null;
    }
    // Asked of rules just read; a name they don't track yet is tracked once they are read again.
    const plan: GatePlan = {
      ...told,
      takes: takenWith(one.el, told.removal, told.longhands),
      variables: variablesOf(one.el, told.source),
      adds: await addedClassOf(one, change, told.won, asks),
      drops: await dropsOf(one, change, asks),
    };
    if (
      passed() ||
      (plan.takes.length + plan.variables.length > 0 &&
        !(await readyIn(roots, [], live)))
    ) {
      return null;
    }
    const read = await readAsked(one, plan, asks, { hold, live });
    return read && { ...read, plan };
  };

  /** A gate with its reach read ({@link readReach}), and how many of it stayed unread; read again once the chosen element rests where what a Remove leaves of it couldn't be told (a transition of the page's ran on it). Null once `live` says no. */
  const readAsked = async (
    one: Chosen,
    plan: GatePlan,
    asks: readonly Element[],
    reading: { hold: MarkHold; live: () => boolean }
  ): Promise<{ gate: Gate; unread: number } | null> => {
    for (let times = 1; ; times += 1) {
      const gate: Gate = {
        around: new Map(),
        beside: new Map(),
        besides: new Map(),
        carries: [],
        doubts: new Map(),
        drawn: [],
        drops: plan.drops,
        fallbacks: new Map(),
        may: new Map(),
        overrides: new Map(),
        rest: new Map(),
        turned: new Map(),
        variables: new Map(),
        feeds: false,
        unsure: plan.unsure || plan.may.unsure,
        untold: 0,
        with: plan.beside,
        untoldChosen: false,
      };
      const unread = await readReach(one, plan, gate, asks, reading);
      if (unread === null) {
        return null;
      }
      if (!gate.untoldChosen || times === CHOSEN_READS) {
        return { gate, unread };
      }
      if (!(await rested(one.el, reading.live))) {
        return null;
      }
    }
  };

  /**
   * A gate's reach read (3.5a.1): the page's debts its marking would pay
   * paid, every element's chain marked and held in `hold`
   * ({@link MarkHold}), then the elements read, {@link GATE_ELEMENTS} at a
   * time in slices ({@link gateBatchSteps}): how many elements WebKit's
   * rule leaves unmarked whose read couldn't answer from the selectors
   * alone; null once `live` says no. Each part is done for the
   * whole reach before the next, so a turn is shared by as many elements as
   * fit it: a turn waits for a frame, and WebKit's settles for two or three,
   * and taken an element each they made a Remove at every use of the
   * dashboard's `mark-box` (78 elements) 21 s from press to drawing there,
   * 0.9 s of it reading.
   */
  const readReach = async (
    one: Chosen,
    plan: GatePlan,
    gate: Gate,
    asks: readonly Element[],
    { hold, live }: { hold: MarkHold; live: () => boolean }
  ): Promise<number | null> => {
    // In WebKit, what marking the reach would pay of the page's own style, paid first in tasks that each fit the bound: each batch's reading then marks every element.
    if (!(
      (await payDebts(envFor(), asks, live, frames.settled)) &&
      (await holdMarks(envFor, asks, hold, GATE_MARKS, live, frames.settled))
    )) {
      return null;
    }
    const readings = new Map<Element, Reached>();
    for (let at = 0; at < asks.length; at += GATE_ELEMENTS) {
      const batch = asks.slice(at, at + GATE_ELEMENTS);
      const read = await probing(() =>
        sliced(
          gateBatchSteps(one, plan, batch, gate, hold),
          live,
          frames.settled
        )
      );
      if (!read) {
        return null;
      }
      for (const [el, reading] of read) {
        readings.set(el, reading);
      }
      // What its last round took off again restyled in a task of its own, before anything reads a style again.
      if (!(await between(live, frames.settled))) {
        return null;
      }
    }
    // One WebKit's rule still leaves unmarked whose read couldn't answer from the selectors alone: what the write does there can't be told. In slices of their own, the elements read one a step.
    const unmarked = await sliced(unmarkedSteps(envFor(), asks), live);
    return unmarked === null
      ? null
      : unmarked.filter((el) => {
          const reading = readings.get(el);
          return !reading || untold(reading);
        }).length;
  };

  /** `els` as the host walks each to its class, those alike together, each of `drawn.on` as drawn from the use site at `drawn.call`; without one that has no place to walk from. In slices: a list's rows draw thousands from one use. */
  const alikeSteps = function* (
    els: readonly Element[],
    drawn: { call: TuneCall; on: ReadonlySet<Element> } | null
  ): Steps<{ els: Element[]; walked: TuneTakesAsk["els"][number] }[]> {
    const alike = new Map<
      string,
      { els: Element[]; walked: TuneTakesAsk["els"][number] }
    >();
    for (const [index, el] of els.entries()) {
      if (index % REACH_BATCH === REACH_BATCH - 1) {
        yield;
      }
      const stamp = stampOf(el);
      const calls = drawn?.on.has(el) ? callsWith(el, drawn.call) : callsOf(el);
      if (stamp && calls) {
        const walked = {
          attributeClasses: svelteClasses(el) ?? reactClasses(el),
          calls,
          classes: [...el.classList],
          given: givenOf(el),
          wraps: wrapsOf(el),
          stamp,
        };
        const key = JSON.stringify(walked);
        const had = alike.get(key);
        if (had) {
          had.els.push(el);
        } else {
          alike.set(key, { els: [el], walked });
        }
      }
    }
    return [...alike.values()];
  };

  /** Which of `els` take the write of `plan` ({@link TuneTakesAsk}), asked of the host once for those alike; null for one it can't say of, or with no place to walk from. */
  const takersOf = async (
    one: Chosen,
    plan: string,
    els: readonly Element[],
    drawn: { call: TuneCall; on: ReadonlySet<Element> } | null
  ): Promise<Map<Element, boolean | "hides" | null>> => {
    // A React element's place is read off its fibers first.
    await placesRead(els);
    const alike = await sliced(alikeSteps(els, drawn));
    const asked = alike.map(({ walked }) => walked);
    const sources = await madeSources(
      asked.map(({ stamp }) => stamp.file),
      viteClient()
    );
    const answer =
      one.ask && alike.length > 0
        ? await traceOf({
            ...one.ask,
            sources: { ...one.ask.sources, ...sources },
            takes: { els: asked, plan },
          })
        : null;
    const told = answer && !("code" in answer) ? answer.takes : undefined;
    return new Map(
      alike.flatMap(({ els: same }, at) =>
        same.map((el) => [el, told?.[at] ?? null] as const)
      )
    );
  };

  /**
   * Which of `els` take the write of `plan` ({@link takersOf}), each. One
   * in the component `use` draws whose own use site nothing says
   * ({@link drawnAtUse}) is asked of as drawn there: it takes nothing where
   * that would give it nothing, and may take it else (null). One the
   * component draws as its own root takes it, though its own line has
   * nothing to do with it ({@link isRootAt}).
   */
  const toldTakers = async (
    one: Chosen,
    plan: string,
    els: readonly Element[],
    {
      rules,
      use,
    }: {
      rules: readonly TuneReachRule[];
      use: Extract<TuneReachRule, { kind: "call" }> | null;
    }
  ): Promise<Map<Element, boolean | "hides" | null>> => {
    const shared = rules.filter((rule) => rule.kind === "stamps");
    const call = use ? useAt(one, use.call)?.call : undefined;
    const on = new Set(
      call ? els.filter((el) => drawnAtUse(el, one, call) === null) : []
    );
    const told = await takersOf(one, plan, els, call ? { call, on } : null);
    return new Map(
      els.map((el) => {
        const takes = told.get(el) ?? null;
        if (use && takes === false && isRootAt(el, one, use.call)) {
          return [el, true] as const;
        }
        // Its own line has nothing to do with what falls on it there.
        const isUntold =
          takes === false
            ? shared.some((rule) => takesAtRoot(one, rule, el) === null)
            : on.has(el);
        return [el, isUntold ? null : takes] as const;
      })
    );
  };

  /** Those of `els` the use site at `call` draws, and those it may (`unsaid`, {@link drawnAtUse}). */
  const drawnAtSteps = function* (
    els: readonly Element[],
    one: Chosen,
    call: TuneStamp
  ): Steps<{ drawn: Element[]; unsaid: Element[] }> {
    const drawn: Element[] = [];
    const unsaid: Element[] = [];
    for (const [index, el] of els.entries()) {
      const at =
        isRootAt(el, one, call) ||
        lineKeysAt(el, one.root).mayBeWrappedAt(
          placeKeyOf(call, one.root).key
        ) ||
        drawnAtUse(el, one, call);
      if (at !== false) {
        (at ? drawn : unsaid).push(el);
      }
      if (index % REACH_BATCH === REACH_BATCH - 1) {
        yield;
      }
    }
    return { drawn, unsaid };
  };

  /**
   * Every element the use site a write adds a class at draws, on every line
   * and wherever it is drawn. A prop its component hands to another element
   * too, or the use's other components (`<Mark />`, each logo's own), take
   * the class there with nothing on them to say so, where the use writes no
   * class yet, or a merge drops the ones it writes.
   */
  const drawnByUse = async (
    one: Chosen,
    { call }: Extract<TuneReachRule, { kind: "call" }>
  ): Promise<{ drawn: Element[]; unsaid: Element[] }> => {
    const all = queried("*").filter((el) => mayBeAt(el, [call]));
    // A React element's use sites are read off its fibers first.
    await placesRead(all);
    return await sliced(drawnAtSteps(all, one, call));
  };

  /**
   * A change's reach once the host has told who else it moves of those the
   * page can't tell: what may take it by what it shows ({@link MayReach}),
   * and, of a class added at a use site, everything drawn there
   * ({@link drawnByUse}). Those the host names take it, one it can't say of
   * is still to tell. Of a default's class, and of one taken out, one the
   * host says was passed its own doesn't move. `falls` counts those a deletion
   * brings another class back on that a merge had dropped, which the page
   * can't name.
   */
  const mayTold = async (
    one: Chosen,
    {
      borne,
      may,
      reach,
      removal,
      source,
    }: Pick<GatePlan, "borne" | "may" | "reach" | "removal" | "source">
  ): Promise<{
    falls: number;
    plan: Pick<GatePlan, "may" | "reach">;
  }> => {
    const written = source?.plan ?? removal?.plan;
    const use = source?.reach.kind === "call" ? source.reach : null;
    // A class an ancestor carries for its rule moves what is under that one ({@link borneSteps}).
    const adds = !borne && (use?.adds === true || use?.added !== undefined);
    // Those that carry a default's classes, or one that is taken out, which their own use may have passed them; and those of the use a class is added at, where a merge may drop it for a class of theirs.
    const rules = source ? [source.reach] : (removal?.reach ?? []);
    const doubted =
      !borne &&
      (use?.adds === true ||
        removal?.gone !== undefined ||
        rules.some(standsIn))
        ? reach.filter((el) => el !== one.el)
        : [];
    const had = new Set([...reach, ...may.els]);
    const by =
      use && adds ? await drawnByUse(one, use) : { drawn: [], unsaid: [] };
    /** Those the page can't tell, by their line or by what draws them. */
    const others = [
      ...may.els,
      ...[...by.drawn, ...by.unsaid].filter((el) => !had.has(el)),
    ];
    if (written === undefined || others.length + doubted.length === 0) {
      return { falls: 0, plan: { may, reach } };
    }
    const told = await toldTakers(one, written, [...others, ...doubted], {
      rules,
      use,
    });
    const passed = new Set(doubted.filter((el) => told.get(el) === false));
    const left = others.filter((el) => told.get(el) === null);
    const unplaced = left.filter((el) =>
      rules.some((rule) => unplacedIn(one, rule, el))
    );
    return {
      falls: others.filter((el) => told.get(el) === "hides").length,
      plan: {
        may: { ...may, els: left, unplaced: new Set(unplaced) },
        reach: [
          ...reach.filter((el) => !passed.has(el)),
          ...others.filter((el) => told.get(el) === true),
        ],
      },
    };
  };

  /**
   * The class `change` adds to elements that keep their own, and how it
   * stands, in the sheet Tailwind prints, to each class the elements it
   * lands on (`els`) carry, or what they stand in does (`prose`): asked of
   * the host once for them all. Null for a change that adds none.
   */
  const addedClassOf = async (
    one: Chosen,
    change: TuneChange,
    won: Setter | null,
    els: readonly Element[]
  ): Promise<AddedClass | null> => {
    const written = writtenOf(one, partAtOf(one, change), change);
    if (!(written && landsClass(written.source))) {
      return null;
    }
    const { source, step } = written;
    const [first = step] = Object.keys(source.preview.css);
    const names = writtenClasses(source, first)?.added ?? [];
    const met = new Set<Element>();
    for (const el of els) {
      for (
        let at: Element | null = el;
        at && !met.has(at);
        at = flatParent(at)
      ) {
        met.add(at);
      }
    }
    const classes = [...new Set([...met].flatMap((el) => [...el.classList]))];
    const answer =
      one.ask && source.plan !== ""
        ? await traceOf({
            ...one.ask,
            placed: {
              classes,
              plan: source.plan,
              ...(isRemoveStep(change.step) ? { step } : {}),
            },
          })
        : null;
    const told = answer && !("code" in answer) ? answer.placed : undefined;
    return classAdded(
      source,
      names,
      won,
      new Map(classes.map((name, at) => [name, told?.[at] ?? null])),
      one.el.ownerDocument
    );
  };

  /** What the project's merger drops for the class `change` writes, on each class list of the elements it lands on (`els`), asked of the host once for them all; nothing where the class goes through none. */
  const dropsOf = async (
    one: Chosen,
    change: TuneChange,
    els: readonly Element[]
  ): Promise<Drops> => {
    const source = writtenOf(one, partAtOf(one, change), change)?.source;
    const plan = planOf(source?.plan ?? "");
    if (!(one.ask && source && plan?.mergers?.some(Boolean))) {
      return NO_DROPS;
    }
    // A merger drops only a class of the same states and width: a list with none of those loses nothing (`xl:text-base` beside a plain `leading-none`).
    const [first = ""] = Object.keys(plan.keys);
    const states = new Set(
      (writtenClasses(source, first)?.added ?? []).map(
        (name) => baseOf(name).variants
      )
    );
    const texts = [
      ...new Set(els.map((el) => el.getAttribute("class") ?? "")),
    ].filter((text) =>
      text
        .split(SPACES)
        .some((name) => name !== "" && states.has(baseOf(name).variants))
    );
    if (texts.length === 0) {
      return NO_DROPS;
    }
    const answer = await traceOf({
      ...one.ask,
      merged: {
        lists: texts.map((text) => text.split(SPACES).filter(Boolean)),
        plan: source.plan,
      },
    });
    const said = "code" in answer ? undefined : answer.merged;
    return said
      ? {
          by: new Map(texts.map((text, at) => [text, said.lost[at] ?? {}])),
          over: new Map(texts.map((text, at) => [text, said.over[at] ?? {}])),
          sets: said.sets,
        }
      : NO_DROPS;
  };

  /** The elements neither the page nor the host can tell a change moves ({@link Gate.may}), but those inside one that takes it ({@link insideTaker}). */
  const untoldTaking = (
    one: Chosen,
    { removal, source }: GatePlan,
    gate: Gate
  ): Element[] => {
    const takers = new Set(gate.carries);
    const reaches = source ? [source.reach] : (removal?.reach ?? []);
    return [...gate.may.keys()].filter(
      (el) => !reaches.some((reach) => insideTaker(el, one, reach, takers))
    );
  };

  /** Why a write isn't offered for all it moves: some can't be read (tune-cascade-read.ts `unmarkedSteps`), what they fall back to can't be told ({@link Gate.untold}), whether it wins on them can't be ({@link Gate.doubts}), a class of their own would lose to it ({@link Gate.overrides}), or whether it moves them can't be told ({@link untoldTaking}); null where it draws every one it was told of. */
  const undrawnWhy = (not: {
    beaten: string | null;
    doubts: ReadonlyMap<Element, Doubt>;
    falls: number;
    one: Chosen;
    overrides: ReadonlyMap<Element, string>;
    taking: readonly Element[];
    unread: number;
  }): string | null => {
    if (not.unread > 0) {
      return words.unmarkedHere(not.unread);
    }
    if (not.falls > 0) {
      return words.fallsUntold(not.falls);
    }
    if (not.beaten !== null) {
      return beatenBy(not.beaten);
    }
    if (not.doubts.size > 0) {
      return doubtWords(not.doubts, not.one);
    }
    if (not.overrides.size > 0) {
      return words.overridesOwn(
        [...new Set(not.overrides.values())].filter(Boolean),
        not.overrides.size
      );
    }
    return not.taking.length > 0
      ? words.takesUntold(not.taking.length, usedAt(not.taking, not.one.root))
      : null;
  };

  /** A write that moves elements its drawing can't show ({@link undrawnWhy}) made the agent's, as a proof that fails makes it ({@link proveDrawn}), the panel told its offer anew; whether it was a write. */
  const undrawnDemotes = (
    one: Chosen,
    change: TuneChange,
    why: string
  ): boolean => {
    const p = partAtOf(one, change);
    const removed = isRemoveStep(change.step);
    const offered = removed
      ? removeOfferOf(one, p, change.scope)
      : changeOfferOf(one, p, change.scope);
    if (!offered || offered.kind === "agent") {
      return false;
    }
    demote(one, [[change, why]]);
    return true;
  };

  /** Each of `changes` made the agent's, with why. */
  const demote = (
    one: Chosen,
    changes: readonly (readonly [change: TuneChange, why: string])[]
  ): void =>
    demoteOffers(
      one,
      changes.map(([change, why]) => {
        const p = partAtOf(one, change);
        return [
          isRemoveStep(change.step)
            ? removalKey(p, change.scope)
            : `${p}:${change.scope}`,
          why,
        ];
      })
    );

  /** Each offer of `offers`, by its key ({@link Chosen.demoted}), made the agent's, with why, and the panel told what is offered now; nothing said where it had each said already. */
  const demoteOffers = (
    one: Chosen,
    offers: readonly (readonly [key: string, why: string])[]
  ): void => {
    const said = offers.map(([key, why]) => {
      const had = one.demoted.get(key) === why;
      one.demoted.set(key, why);
      // Who it moves was found while it was a write: the agent's is drawn on the element alone ({@link reachSteps}).
      for (const reached of [...one.reaches.keys()]) {
        if (reached === key || reached.startsWith(`${key}:`)) {
          one.reaches.delete(reached);
          one.mayReach.delete(reached);
        }
      }
      return had;
    });
    if (said.includes(false)) {
      deps.post(TUNE_SELECTED, {
        ask: 0,
        lines: linesBut(one),
        own: one.id,
        selection: finished(selectionSteps(one)),
      } satisfies TuneSelected);
    }
  };

  /** The scopes whose writes go beside a class under a width, asked of the host as the element is chosen: each that would win over a class another use sets the property with, or may, is the agent's from then on ({@link Chosen.elsewhere}). */
  const askElsewhere = async (one: Chosen): Promise<void> => {
    const besides = one.parts.flatMap((_, p) =>
      TUNE_SCOPES.flatMap((scope) => {
        const offered = changeOfferOf(one, p, scope);
        return offered && offered.kind !== "agent"
          ? offered.sources
              .filter(standsBeside)
              .map(({ plan }) => ({ key: `${p}:${scope}`, plan }))
          : [];
      })
    );
    const plans = [...new Set(besides.map(({ plan }) => plan))];
    if (plans.length === 0 || !one.ask) {
      return;
    }
    const answer = await traceOf({ ...one.ask, elsewhere: plans });
    if (chosen.get(one.id) !== one) {
      return;
    }
    const whyOf = (plan: string): string | null => {
      if ("code" in answer) {
        return answer.words;
      }
      return answer.elsewhere
        ? (answer.elsewhere[plans.indexOf(plan)] ?? null)
        : words.unproven;
    };
    demoteOffers(
      one,
      besides.flatMap(({ key, plan }) => {
        const why = whyOf(plan);
        return why === null ? [] : [[key, why] as const];
      })
    );
  };

  // A page that sets a chosen element's style back each time a change is drawn on it: nothing there shows what a write would give.
  drawings.onLost = (el) => {
    for (const [id, { changes }] of held) {
      const one = chosen.get(id);
      if (one?.el === el) {
        demote(
          one,
          changes.map((change) => [change, words.undoneByPage])
        );
      }
    }
  };

  /** A gate's reads past its batches, each in a task of its own: the layout's resolved values a box moves, and whether a variable of the change feeds others below. */
  const gateRead = async (
    one: Chosen,
    change: TuneChange,
    plan: GatePlan,
    gate: Gate
  ): Promise<void> => {
    await frames.settled();
    await sliced(
      inheritsLonghand(plan.part.longhand)
        ? insideAtRest(one, plan, gate)
        : aroundAtRest(one, plan.part, gate)
    );
    const drawn = new Set([one.el, ...gate.drawn]);
    gate.besides = await sliced(besidesSteps(one, change, [...drawn]));
    const customs = customsWith(plan, one.holds, gate.drawn);
    if (customs.length > 0 && !gate.unsure) {
      await nextTask();
      gate.feeds = feedsBelow(one, plan.part, customs, gate.drawn);
    }
  };

  /** Each element inside one the gate draws on, but those it draws on too and code, read at rest for the longhands it inherits from it ({@link Chosen.inside}): as the gate is read, before its first drawing, since taken off again for the read a drawing restyles every one of them twice, 58 ms in Chromium at 4x for the 614 elements of an empty state's figure. */
  const insideAtRest = function* (
    one: Chosen,
    plan: GatePlan,
    gate: Gate
  ): Steps<void> {
    const names = plan.longhands.filter(inheritsLonghand);
    const drawn = new Set(gate.drawn);
    const asks = new Map<Element, string[]>();
    for (const root of gate.drawn) {
      yield;
      for (const el of root.querySelectorAll("*")) {
        if (!(
          drawn.has(el) ||
          CODE_ELEMENTS.has(el.localName) ||
          deps.own(el)
        )) {
          const had = one.inside.get(el);
          asks.set(
            el,
            names.filter((name) => !had?.has(name))
          );
        }
      }
    }
    const els = [...asks].filter(([, asked]) => asked.length > 0);
    for (let at = 0; at < els.length; at += INSIDE_ELEMENTS) {
      yield CUT;
      const batch = els.slice(at, at + INSIDE_ELEMENTS);
      const pairs = batch.flatMap(([el, asked]) =>
        asked.map((name) => [el, name] as const)
      );
      const values = asPage(
        batch.map(([el]) => el),
        () => settledMany(pairs),
        pairs.map(([, name]) => name)
      );
      for (const [n, [el, name]] of pairs.entries()) {
        const had = one.inside.get(el) ?? new Map<string, string>();
        one.inside.set(el, had.set(name, values[n] ?? ""));
      }
    }
  };

  /**
   * Whether one of `customs`, inherited from the elements a change is drawn
   * on, is read by a rule that sets the part's longhand on another inside
   * them: that one moves too, and nothing the change is written over names it.
   */
  const feedsBelow = (
    one: Chosen,
    part: ChosenPart,
    customs: string[],
    drawn: Element[]
  ): boolean => {
    const built = cascade.fresh(one.el.ownerDocument)?.built;
    const fed = new Set(
      customs.flatMap((name) =>
        built && !built.nonInheriting.has(name)
          ? [...reachedFrom(built, name)]
          : []
      )
    );
    if (!built || fed.size === 0) {
      return false;
    }
    const longhands = new Set(
      part.sides.map((side) => longhandOf(part.property, side))
    );
    const readers = new Set(
      built.declarations
        .filter(
          (each) =>
            longhands.has(each.name) &&
            readsIn(each.value).some((name) => fed.has(name))
        )
        .map(({ entry }) => entry.whole)
    );
    const on = new Set(drawn);
    return [...readers].some((whole) =>
      matchesIn(frameOf(one.el), whole).some(
        (el) => !on.has(el) && isInside(el, on)
      )
    );
  };

  /**
   * Of the custom properties a deleted class takes with it, those that
   * reach one of `names` in the page's rules (a longhand set by what reads
   * them, or a custom property a value reads): each tracked from the next
   * read on. None where another class comes back in its place.
   */
  const takenWith = (
    el: Element,
    removal: TuneRemoval | undefined,
    names: readonly string[]
  ): string[] => {
    const root = rootOf(el);
    const built = cascade.fresh(root)?.built;
    if (!(built && removal?.takes) || removal.back) {
      return [];
    }
    const takes = removal.takes.filter((name) => {
      const met = reachedFrom(built, name);
      return names.some((one) => met.has(one));
    });
    for (const name of takes) {
      if (!built.customs.has(name)) {
        cascade.want(root, name);
      }
    }
    return takes;
  };

  /** The custom properties a source's steps declare (Tailwind's own, `--tw-shadow`; a plugin's, `--sc-radius`), each tracked from the next read on: they stand on an element the class lands on wherever nothing else sets them there. */
  const variablesOf = (el: Element, source: TuneSource | null): string[] => {
    const root = rootOf(el);
    const built = cascade.fresh(root)?.built;
    if (!(built && source)) {
      return [];
    }
    const names = [
      ...new Set(
        [...Object.values(source.preview.steps).flat(), ...source.preview.typed]
          .map(([name]) => name)
          .filter((name) => name.startsWith("--"))
      ),
    ];
    for (const name of names) {
      if (!built.customs.has(name)) {
        cascade.want(root, name);
      }
    }
    return names;
  };

  /**
   * The bodies a change is written in: its source's reach's; or, for a
   * deletion, every place's it deletes, each copy too.
   */
  const bodiesMoved = (
    one: Chosen,
    part: ChosenPart,
    link: number,
    reach: TuneReachRule | TuneReachRule[] | undefined
  ): Pick<GatePlan, "bodies" | "unsure"> => {
    const found = [reach ?? []]
      .flat()
      .map((rule) => bodiesIn(one, part, rule, link));
    // A deletion turns every copy of the body off and reads what each element falls to: what its own block declares beside the body where the source tells it, else what the page's cascade gives once they are gone.
    return {
      bodies: [...new Set(found.flatMap((each) => each.all))],
      unsure: found.some(({ unsure }) => unsure),
    };
  };

  /** The rule a change is written over, or one its value is followed through, that the page's sheets no longer hold as it was read, or hold several it could be; null where they do, each followed to where it stands now ({@link RulesRead}). */
  const strayedRule = (one: Chosen, change: TuneChange): Entry | null => {
    one.rules.follow(
      one.parts.flatMap(({ answer }) => answer.links),
      buildsFor(one.el)
    );
    const part = one.parts[partAtOf(one, change)];
    const link = isRemoveStep(change.step) ? 0 : (part?.traced?.link ?? 0);
    const lost = part?.answer.links
      .slice(0, link + 1)
      .map(({ setter }) => setter)
      .find((setter) => one.rules.isLost(setter));
    return lost?.kind === "rule" ? lost.declaration.entry : null;
  };

  /** Why a change can't be drawn on the page's sheets as they stand ({@link strayedRule}); null where it can. A CSS Module's rule may be there under a name the host hasn't told yet: it is asked again, for as long as an update takes to settle. */
  const strayedWords = async (
    one: Chosen,
    change: TuneChange,
    live: () => boolean
  ): Promise<string | null> => {
    const key = changeKeyOf(partAtOf(one, change), change);
    one.strayed.delete(key);
    const roots = rootsFor(one.el);
    if (!(await readyIn(roots, [], live))) {
      return leftWords(one);
    }
    const until = Date.now() + KEPT_SETTLE_MS;
    let lost = strayedRule(one, change);
    while (lost && one.traced?.modules && Date.now() < until) {
      await waited(KEPT_READ_MS);
      one.rules.learn((await modulesNow(one.traced.modules)) ?? {});
      if (!(await readyIn(roots, [], live))) {
        return leftWords(one);
      }
      lost = strayedRule(one, change);
    }
    if (!lost) {
      return null;
    }
    const why = words.ruleStrayed(lost.selector);
    one.strayed.set(key, why);
    return why;
  };

  /** What a gate reads for a change: its reach, the declaration it writes over, the longhands it moves; the gate where one stands; why there is none. */
  const gatePlanOf = (
    one: Chosen,
    change: TuneChange,
    changes: readonly TuneChange[]
  ):
    | Omit<GatePlan, "adds" | "drops" | "takes" | "variables">
    | Gate
    | string => {
    const p = partAtOf(one, change);
    const part = one.parts[p];
    if (!part) {
      return leftWords(one);
    }
    const removed = isRemoveStep(change.step);
    const key = changeKeyOf(p, change);
    const standing = gateStanding(one, change, changes);
    if (standing) {
      return standing;
    }
    reachesFresh(one);
    one.candidates.set(key, candidatesFor(one, change));
    const reach = reachForChange(one, p, change);
    if (reach.length === 0) {
      return leftWords(one);
    }
    const source = writtenOf(one, p, change)?.source ?? null;
    const removal = source
      ? undefined
      : removeOfferOf(one, p, change.scope)?.sources[0];
    const link = removed ? 0 : (part.traced?.link ?? 0);
    const at = part.answer.links[link];
    const won = at?.setter ?? null;
    const longhands = movedLonghands(change, part);
    const variable = variableOf(won);
    return {
      ...bodiesMoved(one, part, link, source?.reach ?? removal?.reach),
      beside: besidesSaid(one, change, changes),
      borne: Boolean(at && bearerOf(at)),
      key,
      logical: saysLogically(source, won),
      longhands,
      may: one.mayReach.get(key) ?? NO_OTHERS,
      names: variable ? [variable] : longhands,
      part,
      reach,
      removal,
      source,
      with: removal ? besidesWith(one, change, changes) : [],
      won,
    };
  };

  /** A change's gate where it stands for the changes made with it: a Remove's is read again where the others that go with it are others. */
  const gateStanding = (
    one: Chosen,
    change: TuneChange,
    changes: readonly TuneChange[]
  ): Gate | undefined => {
    const gate = one.gates.get(changeKeyOf(partAtOf(one, change), change));
    return gate?.with === besidesSaid(one, change, changes) ? gate : undefined;
  };

  /** The Removes of `changes` that go with `change`, as its gate says them. */
  const besidesSaid = (
    one: Chosen,
    change: TuneChange,
    changes: readonly TuneChange[]
  ): string =>
    removedBeside(change, changes)
      .map((other) => besideKey(partAtOf(one, other), other))
      .join(" ");

  /** The other Removes of `changes` that go with `change`, as its gate reads past them. */
  const besidesWith = (
    one: Chosen,
    change: TuneChange,
    changes: readonly TuneChange[]
  ): Beside[] =>
    removedBeside(change, changes).flatMap((other): Beside[] => {
      const p = partAtOf(one, other);
      const part = one.parts[p];
      const removal = removeOfferOf(one, p, other.scope)?.sources[0];
      const plan = removal && !addedOf(removal) && removePlanOf(removal.plan);
      if (!(part && removal && plan)) {
        return [];
      }
      const goes = removedSides(other.step, plan.sides) ?? plan.sides;
      const won = part.answer.links[0]?.setter ?? null;
      const { bodies } = bodiesMoved(one, part, 0, removal.reach);
      return [
        {
          entries: bodies.map(({ declaration }) => declaration.entry),
          gone: removal.gone ?? null,
          key: besideKey(p, other),
          logical: saysLogically(null, won),
          property: other.property,
          reach: removal.gone
            ? new Set(
                one.gates.get(changeKeyOf(p, other))?.carries ??
                  removalReachOf(one, p, other.scope)
              )
            : null,
          stays: plan.spans.flatMap((span) =>
            spanAfter(span, other.property, goes)
              ? span.sides.filter((side) => !goes.includes(side))
              : []
          ),
        },
      ];
    });

  /** The chosen element's reaches let go where the page mounted elements since they were found (a hover's card, a row opened): each is found again as it is first drawn. */
  const reachesFresh = (one: Chosen): void => {
    if (mounts.count !== one.reachedAt) {
      one.reaches.clear();
      one.mayReach.clear();
      one.reachedAt = mounts.count;
    }
  };

  /** The longhands a change sets on `el` once written ({@link setLonghands}): its own sides, where its text runs another way than the chosen one's and the change is said by logical names ({@link Gate.turned}). */
  const setOn = (
    one: Chosen,
    change: TuneChange,
    el: Element,
    gate = one.gates.get(changeKeyOf(partAtOf(one, change), change))
  ): string[] => {
    const longhands = setLonghands(change);
    const to = gate?.turned.get(el);
    return to
      ? longhands.map((longhand) => turnedLonghand(longhand, flowIn(one), to))
      : longhands;
  };

  /** What a change writes over the elements it moves: its source and step, a Remove's that adds a class among them; null for a deletion. */
  const writtenOf = (
    one: Chosen,
    p: number,
    change: TuneChange
  ): { source: TuneSource; step: string } | null => {
    if (isRemoveStep(change.step)) {
      return addedOf(removeOfferOf(one, p, change.scope)?.sources[0]);
    }
    const source = changeOfferOf(one, p, change.scope)?.sources[change.source];
    return source ? { source, step: change.step } : null;
  };

  /** Who a change moves: its removal's reach, or its source's. */
  const reachForChange = (
    one: Chosen,
    p: number,
    change: TuneChange
  ): Element[] =>
    isRemoveStep(change.step)
      ? removalReachOf(one, p, change.scope)
      : reachOf(one, p, change.scope, change.source);

  /**
   * What `els` compute for `longhands` with nothing drawn of them, kept on
   * the gate for each one it has no reading of: an element the page drew
   * anew since the gate read its reach (the chosen one, once its line
   * renders again) is compared with its own value at rest, never with
   * nothing, so one that already shows the step is no element the change
   * moves.
   */
  const readRest = (
    gate: Gate,
    els: readonly Element[],
    longhands: readonly string[]
  ) => {
    const asks = els.flatMap((el) =>
      longhands
        .filter((longhand) => !gate.rest.get(el)?.has(longhand))
        .map((longhand) => [el, longhand] as const)
    );
    if (asks.length === 0) {
      return;
    }
    const values = drawings.atRest(
      [...new Set(asks.map(([el]) => el))],
      () => settledMany(asks),
      [],
      [...new Set(asks.map(([, longhand]) => longhand))]
    );
    for (const [at, [el, longhand]] of asks.entries()) {
      const rest = gate.rest.get(el) ?? new Map<string, string>();
      gate.rest.set(el, rest.set(longhand, values[at] ?? ""));
    }
  };

  /** A change's plan for each way the text of `batch`'s elements runs besides the chosen one's, where the change is said by logical names ({@link turnedPlan}); which of them it runs so on, into the gate. */
  const plansOn = (
    one: Chosen,
    plan: GatePlan,
    batch: readonly Element[],
    gate: Gate
  ): Map<Flow, GatePlan> => {
    const from = flowIn(one);
    for (const el of plan.logical ? batch : []) {
      const { direction, writingMode } = styleOf(el);
      const to = flowOf(writingMode, direction);
      if (to !== from) {
        gate.turned.set(el, to);
      }
    }
    const flows = new Set(batch.flatMap((el) => gate.turned.get(el) ?? []));
    return new Map(
      [...flows].map((to) => [to, turnedPlan(plan, from, to)] as const)
    );
  };

  /** One batch of a gate's reach read (3.5a.1), as steps a slicer cuts apart: each element drawn where the written change wins on it too, a removal's with its own fallback; the readings it took. */
  const gateBatchSteps = function* (
    one: Chosen,
    plan: GatePlan,
    batch: Element[],
    gate: Gate,
    hold: MarkHold
  ): Steps<Map<Element, Reached>> {
    const deletes = plan.source === null;
    const plans = plansOn(one, plan, batch, gate);
    const every = [plan, ...plans.values()];
    const own = [
      ...new Set(
        every.flatMap(({ part: { property, sides } }) =>
          sides.map((side) => longhandOf(property, side))
        )
      ),
    ];
    // One the property is drawn on (the element picked again while its step stands), or eases back from a step, is told from its answers below: taken off or stopped to be read, a padding of each laid the page out and walked its layers, 13 to 29 ms in WebKit with 400 rows more.
    const under = batch.filter((el) =>
      own.some((name) => drawings.drawn(el, name))
    );
    readRest(
      gate,
      batch.filter((el) => !under.includes(el)),
      own
    );
    yield;
    const env = envFor();
    const readings = yield* readHeldSteps(
      env,
      batch,
      [
        ...new Set([
          ...(under.length > 0 ? own : []),
          ...every.flatMap(({ longhands, names }) => [...names, ...longhands]),
          ...plan.takes,
          ...plan.variables,
        ]),
      ],
      goneWith(plan, []),
      hold
    );
    for (const on of every) {
      yield* pastBesidesSteps(one, on, readings, env, hold);
    }
    // A Remove's readings leave its rules out: what stands at rest is read with them in.
    const standing =
      deletes && under.length > 0
        ? yield* readHeldSteps(env, under, own, { off: null }, hold)
        : readings;
    const outside = cascade.outside(one.el.ownerDocument);
    for (const el of under) {
      yield;
      const { answers } = standing.get(el) ?? { answers: new Map() };
      gate.rest.set(el, drawnAtRest(env, el, outside, answers, own));
      readRest(gate, [el], own);
    }
    const built = cascade.fresh(one.el.ownerDocument)?.built;
    for (const [el, reading] of readings) {
      yield;
      const on = plans.get(gate.turned.get(el) ?? flowIn(one)) ?? plan;
      if (deletes) {
        gateDeletion(one, on, el, reading, gate, built);
      } else {
        gateChange(one, on, el, reading, gate);
      }
    }
    return readings;
  };

  /**
   * What each element of a deletion's batch falls back to once the Removes
   * that go with it are made too ({@link Beside}): where one deletes what it
   * would fall back to, read again past that one, and past the next.
   */
  const pastBesidesSteps = function* (
    one: Chosen,
    plan: GatePlan,
    readings: ReadonlyMap<Element, Reached>,
    env: ReturnType<typeof envFor>,
    hold: MarkHold
  ): Steps<void> {
    const { longhands, with: besides } = plan;
    const past = new Map<Element, Set<Beside>>();
    for (const _ of besides) {
      const met = metBesides(besides, longhands, readings, flowIn(one), past);
      for (const { by, els } of met) {
        const read = yield* readHeldSteps(
          env,
          [...els.keys()],
          longhands,
          goneWith(plan, by),
          hold
        );
        for (const [el, sides] of els) {
          takeRunnersUp(readings.get(el), read.get(el), sides);
        }
      }
      yield;
    }
  };

  /** The page's selectors whose rule has a property's value follow another element's ({@link aroundAtRest}), by the property and flow, found once a build. */
  const followingKept = new WeakMap<Built, Map<string, string[]>>();
  /** Those selectors for `property`'s `longhands`: every declaration of the page's looked at, by the clock. */
  const followingSteps = function* (
    built: Built,
    property: TuneProperty,
    longhands: readonly string[],
    flow: Flow
  ): Steps<readonly string[]> {
    const kept = followingKept.get(built) ?? new Map<string, string[]>();
    followingKept.set(built, kept);
    const name = `${property} ${flow}`;
    const had = kept.get(name);
    if (had) {
      return had;
    }
    const ours = new Set(longhands);
    const laidOut = property === "margin" || property === "padding";
    const found = new Set<string>();
    for (const { entry, name: declared, value } of built.declarations) {
      if (stepSpent()) {
        yield;
      }
      if (
        (ours.has(physicalOf(declared, flow) ?? declared) &&
          followsAnother(value, laidOut)) ||
        (property === "margin" && declared === TRIES && !NO_TRIES.test(value))
      ) {
        found.add(entry.whole);
      }
    }
    const selectors = [...found];
    kept.set(name, selectors);
    return selectors;
  };

  /** The page's elements whose value for a property follows another element's ({@link aroundAtRest}): those its selectors name ({@link followingSteps}), and those whose own style says so. */
  const followersSteps = function* (
    one: Chosen,
    property: TuneProperty,
    longhands: readonly string[]
  ): Steps<Set<Element>> {
    const doc = one.el.ownerDocument;
    const built = cascade.fresh(doc)?.built;
    const flow = flowIn(one);
    const laidOut = property === "margin" || property === "padding";
    const selectors = built
      ? yield* followingSteps(built, property, longhands, flow)
      : [];
    const found = new Set<Element>();
    // A selector queried a step: the page's every rule that resolves the part's longhands from the layout, each a walk of the document (14 to 18 ms in one task in WebKit with 400 rows more).
    for (const selector of selectors) {
      yield;
      try {
        for (const el of doc.querySelectorAll(selector)) {
          found.add(el);
        }
      } catch {
        // A selector this browser won't query: none of its elements is read.
      }
    }
    yield;
    const names = longhands.flatMap((longhand) => [
      longhand,
      ...logicalNamesOf(longhand, flow),
    ]);
    for (const el of doc.querySelectorAll("[style]")) {
      const { style } = el as HTMLElement;
      if (
        names.some((name) =>
          followsAnother(style?.getPropertyValue(name) ?? "", laidOut)
        ) ||
        (property === "margin" &&
          !NO_TRIES.test(style?.getPropertyValue(TRIES) ?? ""))
      ) {
        found.add(el);
      }
    }
    return found;
  };

  /**
   * Each element of the chosen one's frame the change isn't drawn on whose value
   * for the part's property follows another element's, with what it computes
   * now: the change moves those too, which the count says. A margin or a
   * padding the browser resolves from the layout (`auto`, a percentage)
   * follows a box the change moves (an `ms-auto` sibling's margin); any
   * property but those that inherit by nature follows its parent's where
   * the page writes `inherit` (Tailwind's `table { border-color: inherit }`).
   * A layer under anchor positioning takes the margins of the
   * `@position-try` the browser picks for its size (the kit's popovers): a
   * box the change grows may change which, so its margins follow too, and
   * where they did none is counted ({@link movesSteps}).
   */
  const aroundAtRest = function* (
    one: Chosen,
    part: ChosenPart,
    gate: Gate
  ): Steps<void> {
    const frame = frameOf(one.el);
    const longhands = TUNE_SIDES[part.property].map((side: TuneSide) =>
      longhandOf(part.property, side)
    );
    const found = yield* followersSteps(one, part.property, longhands);
    // One the gate read and draws nothing on (the rule's selector names it, another's `inherit` wins there) follows its parent as any other does.
    yield;
    const drawn = new Set(gate.drawn);
    const els = [...found].filter((el) => frame.contains(el) && !drawn.has(el));
    // An element a step: a page's every `auto` margin read in one, 13 to 16 ms with what it left due, at each press of a margin's step in WebKit.
    const read = (batch: readonly Element[]) => {
      const values = settledMany(
        batch.flatMap((el) =>
          longhands.map((longhand) => [el, longhand] as const)
        )
      );
      for (const [at, el] of batch.entries()) {
        gate.around.set(
          el,
          new Map(
            longhands.map((longhand, l) => [
              longhand,
              values[at * longhands.length + l] ?? "",
            ])
          )
        );
      }
    };
    for (const el of els) {
      if (!drawings.has(el)) {
        read([el]);
        yield;
      }
    }
    yield* sizedSteps(
      els.filter((el) => drawings.has(el)),
      (batch) => {
        drawings.atRest(batch, () => read(batch), [], longhands);
      }
    );
  };

  /** One element of a change's reach: drawn where the written one wins on it. */
  const gateChange = (
    one: Chosen,
    plan: GatePlan,
    el: Element,
    reading: Reached,
    gate: Gate
  ): void => {
    if (plan.may.els.includes(el)) {
      const wins = anySideWins(plan, el, reading);
      // A merge drops a literal's class only for another that sets the same: with none on the element, the literal isn't on it, where it stands at the literal's place.
      if (
        wins !== false &&
        (plan.may.unplaced.has(el) ||
          setByClass(el, reading.owns.get(plan.part.longhand) ?? null))
      ) {
        gate.may.set(el, reading);
      }
      return;
    }
    gateTaken(one, plan, el, reading, gate);
  };

  /** An element the written class lands on: drawn where it wins there. */
  const gateTaken = (
    one: Chosen,
    plan: GatePlan,
    el: Element,
    reading: Reached,
    gate: Gate
  ): void => {
    const own = el === one.el;
    // The chosen one's proof has the class win from a place it may not be printed at: held to the one it is.
    const wins =
      own && !(plan.source && landsClass(plan.source))
        ? true
        : anySideWins(plan, el, reading);
    if (isDoubt(wins)) {
      gate.doubts.set(el, wins);
    }
    if (own && wins === false) {
      gate.beaten = shownSetter(
        reading.owns.get(plan.part.longhand) ?? plan.won
      );
    }
    const over = own ? undefined : overriddenOn(plan, el, reading);
    if (over !== undefined) {
      gate.overrides.set(el, shownSetter(over));
    }
    gate.carries.push(el);
    if (own || wins === true) {
      gateWon(one, plan, el, reading, gate);
    } else if (wins === false) {
      gateLost(plan, el, reading, gate);
    }
    gate.unsure ||= wins !== true && untold(reading);
  };

  /** An element of a change's batch the written change wins on: drawn, with the longhands it doesn't win there left as they stand ({@link Gate.beside}). */
  const gateWon = (
    one: Chosen,
    plan: GatePlan,
    el: Element,
    reading: Reached,
    gate: Gate
  ): void => {
    const flow = gate.turned.get(el) ?? flowIn(one);
    gate.drawn.push(el);
    // A declaration the class gives there under a container condition the judge can't decide: whether the write moves it isn't told.
    gate.unsure ||=
      plan.source !== null && undecidedOn(one.holds, plan.source, el) !== null;
    const { doubt, left } = sidesLeft(
      plan,
      one.holds,
      el,
      one.el,
      reading,
      flow
    );
    if (doubt) {
      gate.doubts.set(el, doubt);
    }
    if (left.size > 0) {
      gate.beside.set(el, left);
      // A declaration the browser can't split leaves no side alone: drawn whole, it moves one the write doesn't.
      gate.unsure ||=
        plan.source !== null &&
        declarationsLeaving(
          stepDeclared(plan.source, one.holds, el),
          left,
          flow
        ) === null;
    }
  };

  /** An element of a change's batch its class lands on though none of its sides win: each variable it declares that nothing on the element sets stands all the same (a plugin's `--sc-radius`), drawn alone ({@link Gate.variables}). */
  const gateLost = (
    plan: GatePlan,
    el: Element,
    reading: Reached,
    gate: Gate
  ): void => {
    const standing = variablesStanding(plan, el, reading);
    if (!(standing instanceof Set)) {
      gate.doubts.set(el, standing);
    } else if (standing.size > 0) {
      gate.variables.set(el, standing);
    }
  };

  /** One element of a deletion's reach, or one it may move ({@link Gate.may}). */
  const gateDeletion = (
    one: Chosen,
    plan: GatePlan,
    el: Element,
    reading: Reached,
    gate: Gate,
    built: Built | undefined
  ): void => {
    if (plan.may.els.includes(el)) {
      gate.may.set(el, reading);
    } else {
      gateRemoval(one, plan, el, reading, gate, built);
    }
  };

  /** An element a deletion goes from: drawn, where the declaration goes from it, on what it falls back to. */
  const gateRemoval = (
    one: Chosen,
    plan: GatePlan,
    el: Element,
    reading: Reached,
    gate: Gate,
    built: Built | undefined
  ): void => {
    const goes = removalOn(one, plan, el, reading, built);
    gate.unsure ||= goes === null || (goes.length === 0 && untold(reading));
    gate.untold += goes === null ? 1 : 0;
    gate.untoldChosen ||= goes === null && el === one.el;
    if (goes && goes.length > 0) {
      gate.fallbacks.set(el, [
        ...(goes[0]?.beside ?? []),
        ...asLonghands(goes),
      ]);
      gate.drawn.push(el);
    }
    gate.carries.push(el);
  };

  /** One change's declarations on the elements it moves, into `drawing`; why it can't be drawn into its failures. */
  const drawOne = (
    one: Chosen,
    change: TuneChange,
    at: number,
    drawing: Drawing
  ): void => {
    const p = partAtOf(one, change);
    const part = one.parts[p];
    const key = changeKeyOf(p, change);
    const gate = one.gates.get(key);
    const removed = isRemoveStep(change.step);
    const written = writtenOf(one, p, change);
    if (!(part && gate && (removed || written))) {
      drawing.failed.push({
        change: at,
        words: one.strayed.get(key) ?? leftWords(one),
      });
    } else if (!written) {
      for (const [el, gives] of gate.fallbacks) {
        addDrawn(drawing, el, takenOf(change, setOn(one, change, el), gives));
      }
    } else if (
      drawStep(
        one,
        { ...change, step: written.step },
        written.source,
        gate,
        drawing,
        at
      ) &&
      !removed &&
      (changeOfferOf(one, p, change.scope)?.kind ?? "agent") !== "agent" &&
      !one.shown.has(key)
    ) {
      drawing.proofs.push({ change: at, key, part, step: change.step });
    }
  };

  /** A step's declarations on each element its gate draws (a token's on the smallest box that reads it, never the root), each of those that count there; whether the step has declarations to draw (a gate that draws on none moves nothing, which its proof says). */
  const drawStep = (
    one: Chosen,
    change: TuneChange,
    source: TuneSource,
    gate: Gate,
    drawing: Drawing,
    at: number
  ): boolean => {
    const declared = stepDrawn(one, change, source, gate, drawing.states);
    if (!declared) {
      drawing.failed.push({
        change: at,
        words: words.offStep(change.step, change.property),
      });
      return false;
    }
    for (const [el, declarations] of declared) {
      addDrawn(drawing, el, declarations);
    }
    return true;
  };

  /** A step's declarations as drawn on each element its gate draws (a token's on the smallest box that reads it), those that count there; null where the source has none for the step. */
  const stepDrawn = (
    one: Chosen,
    change: TuneChange,
    source: TuneSource,
    gate: Gate,
    states?: Map<Element, DrawnState[]>
  ): Map<Element, [string, string][]> | null => {
    const gives = stepGives(source, change);
    if (!gives) {
      return null;
    }
    const out = new Map<Element, [string, string][]>();
    for (const el of gate.drawn) {
      const own = besideOf(one, gate, el, one.holds.on(el, gives));
      const on = drawnOn(one, el, own);
      out.set(on, [...(out.get(on) ?? []), ...own]);
      // A step that counts on the element only in a state it is in now (a variant's, a group's) is drawn only while it stays in it, as its rule applies.
      const state = on === el ? one.holds.stateOf(el, gives) : null;
      if (states && state !== null && own.length > 0) {
        states.set(el, [
          ...(states.get(el) ?? []),
          { names: own.map(([name]) => name), selector: state },
        ]);
      }
    }
    for (const [el, declarations] of variablesDrawn(one, gate, gives)) {
      out.set(el, [...(out.get(el) ?? []), ...declarations]);
    }
    return out;
  };

  /** The classes a change of a keep of `changes` puts on and takes off each element it lands on that is still on the page ({@link Gate.carries}): a step's ({@link writtenClasses}), a deletion's ({@link goneClasses}). None for an agent's change, or before its gate is read. */
  const classesOf = (
    one: Chosen,
    change: TuneChange,
    changes: readonly TuneChange[]
  ): Classes | null => {
    const p = partAtOf(one, change);
    const gate = one.gates.get(changeKeyOf(p, change));
    if (!gate) {
      return null;
    }
    const written = writtenOf(one, p, change);
    const classes = written
      ? writtenClasses(written.source, written.step)
      : goneClasses(one, p, change, changes);
    return classes
      ? { ...classes, carries: gate.carries.filter((el) => isShown(el)) }
      : null;
  };

  /** A step's written class, and the one it takes the place of, where its write takes that one out (a class for wider widths goes in beside it); none for a write of a CSS value. */
  const writtenClasses = (
    source: TuneSource,
    step: string
  ): Omit<Classes, "carries"> | null => {
    const plan = planOf(source.plan);
    const text =
      plan && !planWritesCssValue(plan) ? plannedText(plan, step) : null;
    const { replaces } = source.preview;
    return plan === null || text === null
      ? null
      : {
          added: classesIn(text),
          removed: classesIn(plan.text).filter((name) => name === replaces),
        };
  };

  /** The sides `change`, one of a keep, takes off the class or declaration at `span`, or writes again right after it (core `writesAgain`). */
  const sidesAt = (
    one: Chosen,
    span: TuneRemoveSpan,
    change: TuneChange
  ): { again: TuneSide[]; goes: TuneSide[] } => {
    const p = partAtOf(one, change);
    if (isRemoveStep(change.step)) {
      const spans = spansOf(removeOfferOf(one, p, change.scope)?.sources[0]);
      const same = spans.some((each) => spanKeyOf(each) === spanKeyOf(span));
      const goes = same ? removedSides(change.step, change.sides) : null;
      return { again: [], goes: goes ?? [] };
    }
    const plan = planOf(writtenOf(one, p, change)?.source.plan ?? "");
    const made = plan && plannedText(plan, change.step);
    const writes =
      plan?.file === span.file &&
      made !== null &&
      writesAgain(span, change.property, { ...plan, made });
    return { again: writes ? plan.sides : [], goes: [] };
  };

  /** A deletion's class, and the classes of the sides that stay put in its place, as a keep of `changes` leaves it (core `spanLeft`): the sides its other Removes take off the same class, and those its steps write again after it, gone too. None for a deletion of a declaration. */
  const goneClasses = (
    one: Chosen,
    p: number,
    change: TuneChange,
    changes: readonly TuneChange[]
  ): Omit<Classes, "carries"> | null => {
    const removal = removeOfferOf(one, p, change.scope)?.sources[0];
    const [span] = spansOf(removal);
    if (!(span && removal?.gone)) {
      return null;
    }
    const { property } = change;
    const at = changes
      .filter((each) => each.property === property)
      .map((each) => sidesAt(one, span, each));
    const left = spanLeft(
      span,
      property,
      at.flatMap(({ goes }) => goes),
      at.flatMap(({ again }) => again)
    );
    return left && { added: classesIn(left.kept), removed: [removal.gone] };
  };

  /** The classes a merge drops from `el` for the one `change` writes there ({@link Gate.drops}), each with the properties it sets. */
  const droppedOn = (
    one: Chosen,
    change: TuneChange,
    el: Element
  ): [string, readonly string[]][] => {
    const p = partAtOf(one, change);
    const drops = one.gates.get(changeKeyOf(p, change))?.drops ?? NO_DROPS;
    const step = writtenOf(one, p, change)?.step ?? "";
    const lost =
      drops.by.get(el.getAttribute("class") ?? "")?.[
        manualValueOf(step) === null ? step : ""
      ] ?? [];
    return lost.map((name) => [name, drops.sets[name] ?? []]);
  };

  /** Why a merge keeps the class `change` writes off an element it lands on, for one of that element's own after it ({@link Drops.over}): the chosen one's first; null where it stays on each. */
  const keptOverWhy = (one: Chosen, change: TuneChange): string | null => {
    const p = partAtOf(one, change);
    const gate = one.gates.get(changeKeyOf(p, change));
    const step = writtenOf(one, p, change)?.step;
    if (!(gate && step !== undefined)) {
      return null;
    }
    const token = manualValueOf(step) === null ? step : "";
    const over = gate.carries.flatMap((el) => {
      const by = gate.drops.over.get(el.getAttribute("class") ?? "")?.[token];
      return by ? [{ by, el }] : [];
    });
    const own = over.find(({ el }) => el === one.el);
    if (own) {
      return words.keptOver(own.by);
    }
    return over.length > 0
      ? words.keptOverOthers(
          [...new Set(over.map(({ by }) => by))],
          over.length
        )
      : null;
  };

  /** The classes a write of `changes` puts on and takes off each element it lands on, those a merge drops for them among these. */
  const classedBy = (one: Chosen, changes: readonly TuneChange[]): Classed => {
    const on: Classed = new Map();
    for (const [at, change] of changes.entries()) {
      const classes = classesOf(one, change, changes);
      for (const el of classes?.carries ?? []) {
        const had = on.get(el);
        on.set(el, {
          added: new Set([...(had?.added ?? []), ...(classes?.added ?? [])]),
          by: new Set([...(had?.by ?? []), at]),
          dropped: new Map([
            ...(had?.dropped ?? []),
            ...droppedOn(one, change, el),
          ]),
          removed: new Set([
            ...(had?.removed ?? []),
            ...(classes?.removed ?? []),
          ]),
        });
      }
    }
    return on;
  };

  /**
   * Each element a write of `changes` puts classes on or takes them off
   * whose class text then turns a test of the page's rules
   * (tune-class-text.ts), so a rule matches there by the class's name alone,
   * whatever the class declares, or loses another class of its to the
   * project's merger ({@link droppedOn}); none before its gates are read. On
   * few pages: a plugin's `[class*="rounded-"]`.
   */
  const turnedBy = (one: Chosen, changes: readonly TuneChange[]): Turned[] => {
    const on = classedBy(one, changes);
    const { installedOf } = envFor();
    // A write lands on hundreds of rows alike: each class text is tested once.
    const told = new Map<string, Pick<Turned, "after" | "moves"> | null>();
    return [...on].flatMap(([el, { added, removed, by, dropped }]) => {
      const built = installedOf(rootOf(el))?.built;
      const before = el.getAttribute("class");
      const key = [
        built?.generation,
        before,
        ...added,
        "",
        ...removed,
        "",
        ...dropped.keys(),
      ].join("\n");
      let turned = told.get(key);
      if (turned === undefined) {
        turned = built
          ? turnOf(built, before ?? "", [...added], [...removed], dropped)
          : null;
        told.set(key, turned);
      }
      return turned ? [{ el, before, by, ...turned }] : [];
    });
  };

  /** The elements the rules that turn on `one` may give a longhand, itself and those inside it: matched as it stands and with the classes put in its attribute, no style asked for; every one inside them too where what they are given is passed on. */
  const turnedOnSteps = function* ({
    after,
    before,
    el,
    moves,
  }: Turned): Steps<Set<Element>> {
    const { selector, wide } = moves;
    const matched = () => [
      ...(el.matches(selector) ? [el] : []),
      ...el.querySelectorAll(selector),
    ];
    const found = new Set(matched());
    yield;
    withClass(el, before, after, () => {
      for (const each of matched()) {
        found.add(each);
      }
    });
    for (const each of wide ? [...found] : []) {
      yield;
      for (const inside of each.querySelectorAll("*")) {
        found.add(inside);
      }
    }
    return found;
  };

  /** `take`'s answer with `after` for `el`'s class attribute, which says `before` again once it returns. Tune's own turn of it is heard as none of the page's ({@link hearClasses}): taken for one, whom the change moves was read again, by turning it again, with no end. */
  const withClass = <T>(
    el: Element,
    before: string | null,
    after: string,
    take: () => T
  ): T => {
    const pages = classesHeard.takeRecords();
    el.setAttribute("class", after);
    try {
      return take();
    } finally {
      if (before === null) {
        el.removeAttribute("class");
      } else {
        el.setAttribute("class", before);
      }
      classesHeard.takeRecords();
      if (pages.length > 0) {
        hearClasses(pages);
      }
    }
  };

  /** Each element a rule that turns on one of `turned` may give a longhand ({@link turnedOnSteps}), with those longhands and the changes that turn it; never CawCo's own. */
  const underSteps = function* (
    turned: readonly Turned[]
  ): Steps<Map<Element, { by: Set<number>; longhands: Set<string> }>> {
    const under = new Map<
      Element,
      { by: Set<number>; longhands: Set<string> }
    >();
    for (const one of turned) {
      yield;
      for (const each of yield* turnedOnSteps(one)) {
        if (!deps.own(each)) {
          const had = under.get(each);
          under.set(each, {
            by: new Set([...(had?.by ?? []), ...one.by]),
            longhands: new Set([
              ...(had?.longhands ?? []),
              ...one.moves.longhands,
            ]),
          });
        }
      }
    }
    return under;
  };

  /**
   * What each element the rules that turn may move ({@link underSteps})
   * computes past `declared` (the write's own declarations, every change's
   * at once) once the classes of `turned` ({@link turnedBy}) stand in the
   * attributes: each longhand they may move, read with the declarations
   * drawn, then, in tasks of their own, with the classes put in too. The
   * longhands that differ, with what they compute so, and the changes whose
   * classes stand on the element or one holding it. Every longhand Tune
   * draws read on every element inside, in the task that drew a step, was
   * 57 ms for an empty state's 614 in Chromium and 58 in WebKit.
   */
  const namedSteps = function* (
    turned: readonly Turned[],
    declared: ReadonlyMap<Element, readonly (readonly [string, string])[]>
  ): Steps<Named> {
    const out: Named = new Map();
    const under = yield* underSteps(turned);
    /** Each element's longhands as they compute with the classes of `classed` in. */
    const readWith = function* (classed: readonly Turned[]) {
      const read = new Map<Element, [string, string][]>();
      yield* sizedSteps([...under], (batch) => {
        const els = batch.map(([el]) => el);
        withClasses(classed, declared, els, () => {
          for (const [el, { longhands }] of batch) {
            const style = styleOf(el);
            read.set(
              el,
              [...longhands].map((name) => [name, shownOf(style, name)])
            );
          }
        });
      });
      return read;
    };
    const was = yield* readWith([]);
    const now = yield* readWith(turned);
    for (const [el, { by }] of under) {
      const before = new Map(was.get(el));
      const moved = (now.get(el) ?? []).filter(
        ([name, value]) => value !== before.get(name)
      );
      if (moved.length > 0) {
        out.set(el, { by, declarations: moved });
      }
    }
    return out;
  };

  /** `take`'s answer for `els` with `declared` drawn on them and on what they stand in, and the classes `turned` say in the attributes, which are as they were once it returns. */
  const withClasses = <T>(
    turned: readonly Turned[],
    declared: ReadonlyMap<Element, readonly (readonly [string, string])[]>,
    els: readonly Element[],
    take: () => T
  ): T => {
    const around = new Set(els.flatMap(chainOf));
    const wanted = new Map(els.map((el) => [el, declared.get(el) ?? []]));
    for (const [el, declarations] of declared) {
      if (around.has(el)) {
        wanted.set(el, declarations);
      }
    }
    const classed = turned.filter(({ el }) => around.has(el));
    const read = classed.reduce(
      (inner, { after, before, el }) =>
        () =>
          withClass(el, before, after, inner),
      take
    );
    return drawings.atRest([...wanted.keys()], () =>
      withInline(wanted, read, classed.length > 0 ? null : undefined)
    );
  };

  /** What the classes `changes` write move by their names past what they draw ({@link namedSteps}), read in slices; nothing where no test turns; null once `live` says no. */
  const namedOf = async (
    one: Chosen,
    changes: TuneChange[],
    live: () => boolean
  ): Promise<Named | null> => {
    const turned = turnedBy(one, changes);
    if (turned.length === 0) {
      return new Map();
    }
    await frames.settled();
    return live()
      ? sliced(
          namedSteps(turned, drawingOf(one, changes, new Map()).drawn),
          live,
          frames.settled
        )
      : null;
  };

  /** A step's declarations as they are drawn on `el`, and written: those of longhands the written change doesn't win there left out ({@link Gate.beside}), a shorthand split to leave them; whole where it can't be, which its gate says. */
  const besideOf = (
    one: Chosen,
    gate: Gate,
    el: Element,
    declarations: [string, string][]
  ): [string, string][] => {
    const left = gate.beside.get(el);
    return left
      ? (declarationsLeaving(
          declarations,
          left,
          gate.turned.get(el) ?? flowIn(one)
        ) ?? declarations)
      : declarations;
  };

  /** Where declarations for `el` are drawn: a variable's on the smallest box that reads it ({@link boxFor}), any other's on the element. */
  const drawnOn = (
    one: Chosen,
    el: Element,
    declarations: [string, string][]
  ): Element =>
    declarations.every(([name]) => name.startsWith("--"))
      ? boxFor(one, el)
      : el;

  /** Every element's drawing put to what the held changes of every chosen element ask of it now. */
  const drawHeld = () => {
    const wanted = new Map<Element, [string, string][]>();
    const stated = new Map<Element, DrawnState[]>();
    // What a keep wrote first: a step pressed since is drawn over it.
    for (const { drawn, states } of [...landing.values(), ...held.values()]) {
      for (const [el, declarations] of drawn) {
        const over = new Set(declarations.map(([name]) => name));
        wanted.set(el, [
          ...(wanted.get(el) ?? []).filter(([name]) => !over.has(name)),
          ...declarations,
        ]);
      }
      for (const [el, each] of states) {
        stated.set(el, [...(stated.get(el) ?? []), ...each]);
      }
    }
    drawings.undraw(drawings.elements().filter((el) => !wanted.has(el)));
    for (const [el, declarations] of wanted) {
      drawings.draw(el, declarations, stated.get(el));
    }
  };

  /** A preview asked of a chosen element; `again` one drawn already, which Tune draws anew where it stands: its elements don't glide to it. */
  interface Asked {
    again: boolean;
    ask: number;
    changes: TuneChange[];
    /** What its classes move by their names ({@link namedOf}), once read. */
    named?: Named;
  }
  /** Each chosen element's newest preview: an older one waiting a frame for its glide draws nothing, and a stylesheet change draws this one again, drawn already or not. */
  const latest = new Map<string, Asked>();

  /** What each chosen element's last drawing moves by its classes' names ({@link namedOf}): what its count reads past each change's own. */
  const drawnNamed = new Map<string, Named>();

  /** The latest preview each chosen element waits to draw while its gates are read. */
  const waiting = new Map<string, Asked>();
  /** The chosen elements whom the page gave another element to move, or took one from, since their gates were read ({@link reachChanged}): a drawing made from them is found again once it stands, so a page that never stops mounting still shows the step, and the next press reads them anew. */
  const reachedLate = new Set<string>();

  /** Of `changes`, those whose write changes what an `@utility` declares (core `TuneSource.sorts`), each as a keep sends it. */
  const sortingOf = (
    one: Chosen,
    changes: readonly TuneChange[]
  ): { change: TuneChange; plan: string; step: string }[] =>
    changes.flatMap((change) => {
      const p = partAtOf(one, change);
      const offered = isRemoveStep(change.step)
        ? removeOfferOf(one, p, change.scope)
        : changeOfferOf(one, p, change.scope);
      const source = offered?.sources[change.source];
      return offered && offered.kind !== "agent" && source?.sorts
        ? [{ change, plan: source.plan, step: change.step }]
        : [];
    });
  const sortingKey = (sorting: ReturnType<typeof sortingOf>): string =>
    JSON.stringify(sorting.map(({ plan, step }) => [plan, step]));

  /** Each distinct class list of the elements `changes` land on, with which way their text runs, and how many have it. */
  const listsUnder = (
    one: Chosen,
    changes: readonly TuneChange[]
  ): ClassLists => {
    const els = new Set(
      changes.flatMap(
        (change) =>
          one.gates.get(changeKeyOf(partAtOf(one, change), change))?.carries ??
          []
      )
    );
    const lists = new Map<string, ClassLists[number]>();
    for (const el of els) {
      const classes = [...el.classList].sort();
      const { direction, writingMode } = styleOf(el);
      const flow = flowOf(writingMode, direction);
      const key = [flow, ...classes].join(" ");
      const had = lists.get(key) ?? { classes, count: 0, flow };
      lists.set(key, { ...had, count: had.count + 1 });
    }
    return [...lists.values()];
  };

  /** Why the host's answer on the order writes leave (`answer`, asked of `lists`) keeps them from being offered; null where they turn nothing. */
  const turnedWhy = (
    answer: TuneTraced | TuneRefusal,
    lists: ClassLists
  ): string | null => {
    if ("code" in answer) {
      return answer.words;
    }
    const { orders } = answer;
    if (!orders) {
      return words.unproven;
    }
    const turned = orders.find((each) => each !== null);
    if (!turned) {
      return null;
    }
    const alike = lists.filter(
      (_, at) =>
        orders[at]?.by === turned.by && orders[at]?.over === turned.over
    );
    return words.turnsOrder(
      turned.by,
      turned.over,
      alike.reduce((sum, { count }) => sum + count, 0)
    );
  };

  /**
   * The writes of `changes` that move an `@utility` in Tailwind's order made
   * the agent's where that turns it past another class of an element they
   * stand on: the element would show the other's value, or the utility's in
   * its place, which no drawing of the step shows. Asked of the host, by the
   * project's own Tailwind, once for the changes as they stand together;
   * whether it made any so.
   */
  const ordersDemote = async (
    one: Chosen,
    changes: readonly TuneChange[]
  ): Promise<boolean> => {
    const sorting = sortingOf(one, changes);
    const key = sortingKey(sorting);
    if (sorting.length === 0 || !one.ask || one.ordered.has(key)) {
      return false;
    }
    const those = sorting.map(({ change }) => change);
    const lists = listsUnder(one, those);
    const answer = await traceOf({
      ...one.ask,
      orders: {
        changes: sorting.map(({ plan, step }) => ({ plan, step })),
        lists: lists.map(({ classes, flow }) => ({ classes, flow })),
      },
    });
    one.ordered.add(key);
    const why = turnedWhy(answer, lists);
    if (why === null) {
      return false;
    }
    for (const change of those) {
      const gate = changeKeyOf(partAtOf(one, change), change);
      one.gates.delete(gate);
      one.reaches.delete(gate);
      one.mayReach.delete(gate);
    }
    demote(
      one,
      those.map((change) => [change, why])
    );
    return true;
  };

  /** The newest preview `one` waits on drawn once its gates are read: a newer one asked while they are read is gated and drawn instead. */
  const gateThenDraw = async (one: Chosen): Promise<void> => {
    for (let next = waiting.get(one.id); next; next = waiting.get(one.id)) {
      const live = () => waiting.get(one.id) === next;
      if (
        next.changes.some((change) => {
          const written = writtenOf(one, partAtOf(one, change), change);
          return written !== null && standsBeside(written.source);
        })
      ) {
        await one.elsewhere;
      }
      await gatesOf(one, next.changes);
      if (await ordersDemote(one, next.changes)) {
        // The agent's now, drawn as it is asked.
        await gatesOf(one, next.changes);
      }
      const named = live() ? await namedOf(one, next.changes, live) : null;
      if (named && live()) {
        waiting.delete(one.id);
        draw(one, { ...next, named });
        return;
      }
    }
  };

  /** Each of `changes` a keep of them wouldn't write, with why: those `said` to be refused, and each that is the agent's as its offer stands now. The panel may hold an earlier one, so it is told of every one: any other is written, and counted. */
  const handedOf = (
    one: Chosen,
    changes: readonly TuneChange[],
    said: TunePreviewed["refused"] = []
  ): TunePreviewed["refused"] =>
    changes.flatMap((change, at) => {
      const had = said.find((each) => each.change === at);
      if (had) {
        return [had];
      }
      const p = partAtOf(one, change);
      const offered = isRemoveStep(change.step)
        ? removeOfferOf(one, p, change.scope)
        : changeOfferOf(one, p, change.scope);
      return offered && offered.kind !== "agent"
        ? []
        : [{ change: at, words: offered?.why ?? words.unseen }];
    });

  /** A preview answered with none of its changes drawn, and why: they can't be read, or the element's document went ({@link isAway}), and nothing of it can be told until it is found and read again. The panel waits on an answer before it keeps, so one is always given. */
  const previewUndrawn = (
    one: Chosen,
    { ask, changes }: Pick<Asked, "ask" | "changes">,
    why: string
  ): void => {
    const refused = handedOf(one, changes);
    deps.post(TUNE_PREVIEWED, {
      ask,
      id: one.id,
      moves:
        refused.length < changes.length
          ? { kind: "uncounted", why: words.uncountedAs(why) }
          : null,
      refused,
      still: [],
    } satisfies TunePreviewed);
  };

  /** A chosen element's changes drawn, replacing what was drawn of them: each on the elements it moves, inline. */
  const preview = (id: string, asked: Asked) => {
    const { changes } = asked;
    const one = chosen.get(id);
    if (!one) {
      // Chosen on a page this one stands in the place of, which kept nothing of it.
      undraw(id);
      deps.post(TUNE_SELECTED, {
        ask: 0,
        own: id,
        refusal: refusalOf("changed", words.leftUnknown),
      });
      return;
    }
    if (isAway(one)) {
      // Drawn by the panel's word once it is found.
      const { drawn = new Map(), states = new Map() } = held.get(id) ?? {};
      held.set(id, { ask: NO_ASK, changes, drawn, states });
      previewUndrawn(one, asked, words.awayNow);
      seek(id).catch(() => undefined);
      return;
    }
    const now = standingOf(one);
    if (now && now !== one.el) {
      // Drawn anew since it was read: drawn on as it stands, and read again by itself ({@link hearTaken}).
      standsAs(one, now);
    }
    latest.set(id, asked);
    const due = changes.some(
      (change) =>
        partAtOf(one, change) >= 0 && !gateStanding(one, change, changes)
    );
    const sorting = sortingOf(one, changes);
    const unordered =
      sorting.length > 0 && !one.ordered.has(sortingKey(sorting));
    if (
      due ||
      unordered ||
      !(asked.named || turnedBy(one, changes).length === 0)
    ) {
      // A first use, or classes that move more by their names: read in tasks of their own; the newest preview asked meanwhile is drawn after.
      const had = waiting.has(id);
      waiting.set(id, asked);
      if (!had) {
        gateThenDraw(one).catch((error: unknown) => {
          if (chosen.get(id) !== one) {
            // Its document went as it was read: answered so ({@link letGoOf}).
            return;
          }
          // The newest one asked meanwhile: none after it is waited on.
          const newest = waiting.get(id) ?? asked;
          waiting.delete(id);
          previewUndrawn(one, newest, unreadable(one.el, error));
        });
      }
      return;
    }
    waiting.delete(id);
    draw(one, asked);
  };

  /**
   * What a keep of `changes`, drawn and settled ({@link answerOnceDrawn}),
   * moves ({@link TuneMoves}): the elements it is checked on that now settle
   * at another value than at rest ({@link movesSteps}). One the agent gets
   * (`refused`) moves nothing; null where every one is. Where one isn't drawn (`failed`),
   * or those aren't every element it moves ({@link uncountedWhy}), why.
   * Also null once `live` says no, when nothing is answered.
   */
  const keepMoves = (
    one: Chosen,
    changes: readonly TuneChange[],
    {
      failed,
      gates,
      refused,
    }: Pick<Drawing, "failed"> &
      Pick<TunePreviewed, "refused"> & {
        gates: ReadonlyMap<TuneChange, Gate | string>;
      },
    live: () => boolean
  ): Promise<TuneMoves | null> | TuneMoves | null => {
    const agents = new Set(refused.map(({ change }) => change));
    const written: Gated[] = [];
    for (const [at, change] of changes.entries()) {
      if (agents.has(at)) {
        continue;
      }
      const gate =
        failed.find((miss) => miss.change === at)?.words ??
        gates.get(change) ??
        leftWords(one);
      if (typeof gate === "string") {
        return { kind: "uncounted", why: words.uncountedAs(gate) };
      }
      const why = uncountedWhy(one, change, gate);
      if (why !== null) {
        return { kind: "uncounted", why };
      }
      written.push({ change, gate });
    }
    return written.length > 0
      ? sliced(movesSteps(one, written), live, frames.settled)
      : null;
  };

  /** How many elements of the chosen one's frame `written` move, each once, as steps a slicer cuts apart: of those a keep of them is checked on, the ones that now settle at another value than at rest, with those that inherit what it sets ({@link inheritorsMovedSteps}) and those the classes' names move ({@link namedMovedSteps}). */
  const movesSteps = function* (
    one: Chosen,
    written: readonly Gated[]
  ): Steps<TuneMoves> {
    const moved = new Set<Element>();
    for (const each of written) {
      for (const el of yield* movedBySteps(one, each)) {
        if (each.gate.around.has(el) && triesPlaces(el)) {
          return { kind: "uncounted", why: words.uncountedPlaced };
        }
        moved.add(el);
      }
    }
    for (const el of yield* namedMovedSteps(one)) {
      moved.add(el);
    }
    for (const el of yield* inheritorsMovedSteps(one, written)) {
      moved.add(el);
    }
    // A rule for every element (`*`) is on the head's too, which show nothing.
    const { head } = one.el.ownerDocument;
    const count = [...moved].filter((el) => !head?.contains(el)).length;
    return { count, kind: "counted" };
  };

  /** Why a written change's gate doesn't name every element it moves; null where it does. */
  const uncountedWhy = (
    one: Chosen,
    change: TuneChange,
    gate: Gate
  ): string | null => {
    const part = one.parts[partAtOf(one, change)];
    const at = isRemoveStep(change.step) ? 0 : (part?.traced?.link ?? 0);
    const link = at > 0 ? part?.answer.links[at] : undefined;
    if (link) {
      return link.name.startsWith("--")
        ? words.uncountedReaders(link.name)
        : words.uncountedInside(link.holder?.localName ?? one.el.localName);
    }
    if (gate.feeds) {
      return words.uncountedFed;
    }
    return gate.unsure ? words.uncountedUntold : null;
  };

  /** What each of `pairs` settles at ({@link settledMany}), an element's a step: once the drawing has settled, a transition of the page's own is all a read may seek. */
  const settledSteps = function* (
    pairs: readonly (readonly [Element, string])[]
  ): Steps<string[]> {
    const out: string[] = [];
    for (let at = 0; at < pairs.length;) {
      const el = pairs[at]?.[0];
      let end = at;
      while (end < pairs.length && pairs[end]?.[0] === el) {
        end += 1;
      }
      out.push(...settledMany(pairs.slice(at, end)));
      at = end;
      yield;
    }
    return out;
  };

  /**
   * The elements of the chosen one's frame that take a longhand of
   * `changes` that inherits (a type size, a colour) from an element the
   * drawing sets it on ({@link inheritedFrom}), and compute otherwise for it
   * than at rest: the inheritors a count of who moves counts too. What
   * they settle at is read an element a step; what they compute at rest was
   * read with the gate ({@link insideAtRest}), or for one mounted since, with
   * the drawing taken off a group of those it is set on, each with every
   * one inside it that it is set on too (one whose drawing is off while
   * another's above it stands would take that one's), transitions held on
   * the group and all under it while it is off.
   */
  const inheritorsMovedSteps = function* (
    one: Chosen,
    written: readonly Gated[]
  ): Steps<Element[]> {
    const roots = inheritedFrom(one, written);
    const moved = new Set<Element>();
    for (const group of rootGroups(roots)) {
      const { pairs, under } = inheritorsOf(group, roots);
      if (pairs.length === 0) {
        continue;
      }
      const now = yield* settledSteps(pairs);
      // One the page mounted since its gate was read is read with the drawing off.
      const unread = pairs.filter(
        ([el, name]) => !one.inside.get(el)?.has(name)
      );
      const late = new Map<Element, Map<string, string>>();
      if (unread.length > 0) {
        drawings.atRest(
          group,
          () => {
            for (const [el, name] of unread) {
              const value = shownOf(styleOf(el), name);
              late.set(el, (late.get(el) ?? new Map()).set(name, value));
            }
          },
          under
        );
      }
      for (const [at, [el, name]] of pairs.entries()) {
        const rest =
          one.inside.get(el)?.get(name) ?? late.get(el)?.get(name) ?? "";
        if (!sameOn(el, name, now[at] ?? "", rest)) {
          moved.add(el);
        }
      }
      yield CUT;
    }
    return [...moved];
  };

  /** `roots` in groups, each the outermost of them with every one of them inside it. */
  const rootGroups = (roots: ReadonlyMap<Element, unknown>): Element[][] => {
    const groups = new Map<Element, Element[]>();
    for (const root of roots.keys()) {
      let top = root;
      for (let at = root.parentElement; at; at = at.parentElement) {
        if (roots.has(at)) {
          top = at;
        }
      }
      groups.set(top, [...(groups.get(top) ?? []), root]);
    }
    return [...groups.values()];
  };

  /** Each element under a group of `roots` (none of them, none of CawCo's, no code element) with each longhand it may take from one: the pairs a count of inheritors reads, and the elements. */
  const inheritorsOf = (
    group: readonly Element[],
    roots: ReadonlyMap<Element, ReadonlySet<string>>
  ): { pairs: (readonly [Element, string])[]; under: Element[] } => {
    const under = new Map<Element, Set<string>>();
    for (const root of group) {
      const names = roots.get(root) ?? new Set<string>();
      for (const el of root.querySelectorAll("*")) {
        if (!(
          roots.has(el) ||
          CODE_ELEMENTS.has(el.localName) ||
          deps.own(el)
        )) {
          under.set(el, new Set([...(under.get(el) ?? []), ...names]));
        }
      }
    }
    return {
      pairs: [...under].flatMap(([el, names]) =>
        [...names].map((name) => [el, name] as const)
      ),
      under: [...under.keys()],
    };
  };

  /** Each element of the chosen one's frame the drawing sets a longhand of `written` on that inherits, with those longhands. */
  const inheritedFrom = (
    one: Chosen,
    written: readonly Gated[]
  ): Map<Element, Set<string>> => {
    const frame = frameOf(one.el);
    const roots = new Map<Element, Set<string>>();
    for (const { change, gate } of written) {
      const inherited = setLonghands(change).filter(inheritsLonghand);
      // Not the chosen one where it takes the value from one of them: it inherits as any other does.
      const drawn = new Set(gate.drawn);
      const els = inherited.length > 0 ? keptOn(one, change, gate) : [];
      for (const el of els.filter(
        (each) => drawn.has(each) && frame.contains(each)
      )) {
        roots.set(el, new Set([...(roots.get(el) ?? []), ...inherited]));
      }
    }
    return roots;
  };

  /** The elements of the chosen one's frame its last drawing's classes move by their names ({@link drawnNamed}) from where they rest, read with the drawing off: each that settles otherwise now for a longhand they move. */
  const namedMovedSteps = function* (one: Chosen): Steps<Element[]> {
    const frame = frameOf(one.el);
    const named = [...(drawnNamed.get(one.id) ?? [])].filter(
      ([el]) => frame.contains(el) && !CODE_ELEMENTS.has(el.localName)
    );
    const pairs = named.flatMap(([el, { declarations }]) =>
      declarations.map(([name]) => [el, name] as const)
    );
    const now = yield* settledSteps(pairs);
    const moved = new Set<Element>();
    for (let at = 0; at < pairs.length; at += GATE_ELEMENTS) {
      yield CUT;
      const batch = pairs.slice(at, at + GATE_ELEMENTS);
      const rest = asPage(
        batch.map(([el]) => el),
        () => batch.map(([el, name]) => shownOf(styleOf(el), name)),
        batch.map(([, name]) => name)
      );
      for (const [b, [el, name]] of batch.entries()) {
        if (!sameOn(el, name, now[at + b] ?? "", rest[b] ?? "")) {
          moved.add(el);
        }
      }
    }
    return [...moved];
  };

  /** The elements of the chosen one's frame a drawn change moves from where they rest: each it is drawn on, by the sides it sets; each whose value follows another's ({@link Gate.around}), by every side; a code element ({@link CODE_ELEMENTS}) never. */
  const movedBySteps = function* (
    one: Chosen,
    { change, gate }: Gated
  ): Steps<Element[]> {
    const frame = frameOf(one.el);
    const asked = new Map<Element, Map<string, string>>();
    const kept = keptOn(one, change, gate).filter((el) => frame.contains(el));
    const own = new Map(kept.map((el) => [el, setOn(one, change, el, gate)]));
    readRest(gate, kept, [...new Set([...own.values()].flat())]);
    yield;
    for (const [el, longhands] of own) {
      const rest = gate.rest.get(el);
      asked.set(
        el,
        new Map(
          longhands.map((longhand) => [longhand, rest?.get(longhand) ?? ""])
        )
      );
    }
    for (const [el, rest] of gate.around) {
      if (!asked.has(el)) {
        asked.set(el, rest);
      }
    }
    const pairs = [...asked]
      .filter(([el]) => !CODE_ELEMENTS.has(el.localName))
      .flatMap(([el, rest]) =>
        [...rest].map(([longhand, was]) => ({ el, longhand, was }))
      );
    const now = yield* settledSteps(
      pairs.map(({ el, longhand }) => [el, longhand] as const)
    );
    return pairs.flatMap(({ el, longhand, was }, at) =>
      sameOn(el, longhand, now[at] ?? "", was) ? [] : [el]
    );
  };

  /** What `changes` draw on each element they move, with what the classes they write move by their names (`named`, {@link namedOf}). */
  const drawingOf = (
    one: Chosen,
    changes: TuneChange[],
    named: Named
  ): Drawing => {
    const drawing: Drawing = {
      drawn: new Map(),
      failed: [],
      proofs: [],
      states: new Map(),
    };
    // What the agent is asked for stands over what a write beside it declares of the same side (`space-y`'s class, which sets a child's top margin to 0 with its bottom's step).
    const asksAgent = (change: TuneChange) =>
      keptOffer(one, partAtOf(one, change), change).kind === "agent";
    for (const [at, change] of [
      ...[...changes.entries()].filter(([, each]) => !asksAgent(each)),
      ...[...changes.entries()].filter(([, each]) => asksAgent(each)),
    ]) {
      drawOne(one, change, at, drawing);
    }
    for (const [el, { declarations }] of named) {
      addDrawn(drawing, el, declarations);
    }
    return drawing;
  };

  /** One task (3.5a.2): every change's declarations set on the elements it moves, the previous step's taken off, the first step of each source proven on the element. */
  const draw = (one: Chosen, asked: Asked) => {
    const { again, ask, changes, named = new Map() } = asked;
    drawnNamed.set(one.id, named);
    const { drawn, failed, proofs, states } = drawingOf(one, changes, named);
    if (!again) {
      const prev = held.get(one.id)?.drawn.keys() ?? [];
      if (glide(new Set([...prev, ...drawn.keys()])).length > 0) {
        // Elements just given the glide: the step lands a frame later, once the browser has computed their transition.
        latest.set(one.id, asked);
        requestAnimationFrame(() =>
          setTimeout(() => {
            if (latest.get(one.id)?.ask === ask) {
              // As asked: its gates may have been let go meanwhile (a stylesheet changed), and are read again first.
              preview(one.id, asked);
            }
          }, 0)
        );
        return;
      }
    }
    held.set(one.id, { ask, changes, drawn, states });
    drawHeld();
    if (reachedLate.has(one.id)) {
      reachAgain(one.id);
    }
    answerOnceDrawn(one, { ask, changes }, { failed, proofs }).catch(
      (error: unknown) => {
        if (held.get(one.id)?.ask === ask) {
          previewUndrawn(one, { ask, changes }, unreadable(one.el, error));
        }
      }
    );
  };

  /** The step a Remove is written as where it isn't its own: the runner-up's class, added on the line (core `TuneRemoval.step`). */
  const writtenStep = (source: TuneSource | TuneRemoval): string | null =>
    ("step" in source && source.step) || null;

  /**
   * Each of `changes` a keep of them all wouldn't write, with why, asked of
   * the host by the keep's own steps ({@link TuneAsk.writes}): the offer was
   * made of the element alone, and a change may be one its file can't take,
   * or can't stand with another that waits, or one that gives a class
   * another element carries its style ({@link scannedWhy}). One whose class a
   * merge drops where it lands ({@link keptOverWhy}) isn't asked of. Asked
   * once of the same changes; none where the host doesn't say, and Keep's
   * own answer tells.
   */
  const keepRefuses = async (
    one: Chosen,
    changes: readonly TuneChange[]
  ): Promise<TunePreviewed["refused"]> => {
    const dropped: TunePreviewed["refused"] = [];
    const written = changes.flatMap((change, at) => {
      const p = partAtOf(one, change);
      const removed = isRemoveStep(change.step);
      const offered = removed
        ? removeOfferOf(one, p, change.scope)
        : changeOfferOf(one, p, change.scope);
      const source = offered?.sources[change.source];
      if (!(offered && offered.kind !== "agent" && source?.plan)) {
        return [];
      }
      const why = keptOverWhy(one, change);
      if (why) {
        dropped.push({ change: at, words: why });
        return [];
      }
      return [
        { at, plan: source.plan, step: writtenStep(source) ?? change.step },
      ];
    });
    if (written.length === 0 || !one.ask) {
      return dropped;
    }
    const asked = written.map(({ plan, step }) => ({ plan, step }));
    const key = JSON.stringify(asked);
    const answer =
      one.refuses.get(key) ?? traceOf({ ...one.ask, writes: asked });
    one.refuses.set(key, answer);
    const said = await answer;
    if ("code" in said) {
      one.refuses.delete(key);
      return dropped;
    }
    const writes = said.writes ?? [];
    const scanned = await scannedWhy(one, writes);
    return [
      ...dropped,
      ...written.flatMap(({ at }, n) => {
        const why = writes[n]?.refused ?? scanned[n];
        return why ? [{ change: at, words: why }] : [];
      }),
    ];
  };

  /**
   * For each of `writes`, why a class it makes Tailwind read, or puts where
   * Tailwind reads none, keeps it from moving what was drawn and nothing
   * else; null for one that does. A class the page serves a rule for is in
   * effect already. One it serves none for, on an element or in the source
   * where Tailwind passed over it, gets its style only by the write: on
   * elements the change isn't for, and on the chosen at widths it isn't.
   */
  const scannedWhy = async (
    one: Chosen,
    writes: readonly TuneWriteSaid[]
  ): Promise<(string | null)[]> => {
    const own = rootOf(one.el);
    const asked = new Map<Root, Set<string>>();
    const ask = (root: Root, name: string) =>
      asked.set(root, (asked.get(root) ?? new Set()).add(name));
    const carriers = new Map<string, Element[]>();
    for (const { unread, wakes } of writes) {
      for (const name of unread) {
        ask(own, name);
      }
      for (const { at, name } of wakes) {
        const els = carriers.get(name) ?? queried(`.${CSS.escape(name)}`);
        carriers.set(name, els);
        for (const root of new Set(els.map(rootOf))) {
          ask(root, name);
        }
        if (at !== null) {
          ask(own, name);
        }
      }
    }
    const unserved = new Map<Root, ReadonlySet<string>>();
    for (const [root, names] of asked) {
      unserved.set(root, await sliced(unservedSteps(root, names)));
    }
    const lacks = (root: Root, name: string): boolean =>
      unserved.get(root)?.has(name) === true;
    return writes.map(({ unread, wakes }) => {
      for (const { at, name } of wakes) {
        const count = (carriers.get(name) ?? []).filter((el) =>
          lacks(rootOf(el), name)
        ).length;
        if (count > 0) {
          return words.wakes(name, count);
        }
        if (at !== null && lacks(own, name)) {
          return words.wakesAt(name, at);
        }
      }
      const lost = unread.find((name) => lacks(own, name));
      return lost === undefined ? null : words.unread(lost);
    });
  };

  /**
   * The page's answer to a drawing, read once it has settled: the glide
   * that eases it in has ended, and the page has drawn the frame after it,
   * so each value read is where the drawing settles with no transition of
   * Tune's to seek (seeking one makes WebKit restyle the page each time: a
   * count of 109 elements, 218 transitions, took 537 ms in one task). The
   * first step of each source on the chosen one (proof 4, "it moves"),
   * then how many elements they move, in tasks a slicer cuts, then what
   * the element shows already. Nothing once a newer drawing is asked.
   */
  const answerOnceDrawn = async (
    one: Chosen,
    { ask, changes }: Pick<Asked, "ask" | "changes">,
    { failed, proofs }: Pick<Drawing, "failed" | "proofs">
  ): Promise<void> => {
    const live = () => held.get(one.id)?.ask === ask;
    // Asked as the step is drawn: the answer is on its way while the drawing settles.
    const refusing = keepRefuses(one, changes);
    if (!(await glided(live))) {
      return;
    }
    if (proofs.length > 0) {
      proveDrawn(one, changes, ask, proofs);
    }
    const refused = await refusing;
    if (live() && (await handedMoved(one, changes, refused))) {
      redrawOne(one.id).catch(() => undefined);
      return;
    }
    // A gate read again may find that a change is the agent's after all: who gets each is said as it stands then.
    const gates = await gatesNow(one, changes);
    const handed = handedOf(one, changes, refused);
    const moves = await keepMoves(
      one,
      changes,
      { failed, gates, refused: handed },
      live
    );
    if (!live()) {
      return;
    }
    deps.post(TUNE_PREVIEWED, {
      ask,
      id: one.id,
      moves,
      refused: handed,
      still: stillNow(one, changes),
    } satisfies TunePreviewed);
  };

  /** Whether the lines of a file whose place the agent is handed with one of `changes` had moved with no update sent, now put right ({@link linesMoved}): its brief names the line. */
  const handedMoved = async (
    one: Chosen,
    changes: readonly TuneChange[],
    refused: TunePreviewed["refused"]
  ): Promise<boolean> => {
    const handed =
      refused.length > 0 ||
      changes.some(
        (change) =>
          keptOffer(one, partAtOf(one, change), change).kind === "agent"
      );
    const stamp = handed ? stampOf(one.el) : null;
    const drawn = stamp && placesDrawn(one.el);
    if (!(stamp && drawn)) {
      return false;
    }
    const answer = await traceOf({ ...NO_ELEMENT, drawn, stamp });
    if ("code" in answer || !answer.moved) {
      return false;
    }
    linesMoved(answer.moved);
    return true;
  };

  /** Each of `changes`, by its place, that gives the chosen element the value it computes now on every side of its part (tune-color.ts `sameOn`): `1rem` typed on a margin of 16px, a colour in another notation. No change, so the panel lets it go. One it computes otherwise is a change though it looks the same: a corner past half the box, a colour on a line that isn't drawn. A part whose sides show values of their own (a side another rule overrides) moves wherever one differs. */
  const stillNow = (one: Chosen, changes: TuneChange[]): number[] =>
    changes.flatMap((change, at) => {
      const p = partAtOf(one, change);
      const part = one.parts[p];
      if (!part || isRemoveStep(change.step)) {
        return [];
      }
      const target = targetOf(one, p, change);
      return target !== undefined &&
        part.each.every((side) =>
          sameOn(one.el, part.longhand, target, side.value)
        )
        ? [at]
        : [];
    });

  /** What a step or a value typed by hand gives the side of part `p` the panel reads, once its source writes it (tune-given.ts); undefined where the page can't resolve it. */
  const targetOf = (
    one: Chosen,
    p: number,
    change: TuneChange
  ): string | undefined => {
    const part = one.parts[p];
    const source = changeOfferOf(one, p, change.scope)?.sources[change.source];
    const step = one.steps
      .get(change.property)
      ?.find((each) => each.token === change.step);
    if (step) {
      return one.given.step(source, step.token) ?? step.value;
    }
    const gives = source ? stepGives(source, change) : null;
    if (!(part && source && gives)) {
      return undefined;
    }
    const on = standsOn(one, part, source, part.traced?.link ?? 0);
    const job = changeJob(part, one.holds.on(on, gives));
    return (
      finished(measured(one, jobMeasures(one.el, [job]), [])).get(job.key) ||
      undefined
    );
  };

  /**
   * What a change's first drawing says of its source: `moved`, the element
   * shows otherwise (or what the step gives can't be told); `same`, the
   * step gives what the element shows now, which says nothing of the source
   * (a drawing of any other value might move it); else why it didn't move
   * it: what wins over it.
   */
  const drawingSays = (
    one: Chosen,
    proof: { key: string; part: ChosenPart },
    change: TuneChange
  ): "moved" | "same" | { why: string } => {
    const { part } = proof;
    if (!isShown(one.el)) {
      // Taken out as it was drawn on: what it computes says nothing of the source.
      return "same";
    }
    const alike = (a: string, b: string) => sameOn(one.el, part.longhand, a, b);
    const now = settledPart(one.el, part, (at) => drawings.has(at));
    const target = targetOf(one, partAtOf(one, change), change);
    if (target === undefined || !alike(now, part.value)) {
      return "moved";
    }
    return alike(target, now) ? "same" : { why: unmovedWords(one.el, part) };
  };

  /**
   * The first step drawn of each source (a value typed by hand too), read
   * on the element as it shows it: a source whose step should have moved it
   * and didn't is taken back, its offer the agent's, with what wins over
   * it. One that gives what the element shows already proves nothing: the
   * source's next step is its proof.
   */
  const proveDrawn = (
    one: Chosen,
    changes: TuneChange[],
    ask: number,
    proofs: { change: number; key: string; part: ChosenPart; step: string }[]
  ) => {
    const beaten: [change: TuneChange, why: string][] = [];
    for (const proof of proofs) {
      const change = changes[proof.change];
      const said = change ? drawingSays(one, proof, change) : "same";
      if (said === "moved") {
        one.shown.add(proof.key);
      } else if (change && said !== "same") {
        // The agent's now: drawn as it is asked, on the element alone.
        one.gates.delete(proof.key);
        one.reaches.delete(proof.key);
        one.mayReach.delete(proof.key);
        beaten.push([change, said.why]);
      }
    }
    if (held.get(one.id)?.ask === ask) {
      demote(one, beaten);
    }
  };

  /** A chosen element's drawing taken away. */
  const undraw = (id: string) => {
    held.delete(id);
    latest.delete(id);
    waiting.delete(id);
    drawHeld();
  };

  /* Keeping the drawing through the page's changes --------------------- */

  /** The chosen element as the page stands it now ({@link standsForSteps}); null where it has left the page. */
  const standingOf = ({ el, stood }: Chosen): Element | null =>
    finished(standsForSteps(el, stood));

  /** Why nothing is done of a chosen element none stands for now, in words. */
  const leftWords = ({ el, root }: Chosen): string =>
    words.noElement(
      (lineKeyOf(el, root) ?? el.localName).replace(USE_SITE, "")
    );

  /** The drawing of `id`, which the panel holds no more, handed to the reading that took its place, till that one's own is drawn over it: taken off and drawn again, what he changed went back for as long as the new reading's gates take, and they read it as it eased. */
  const handDrawing = (id: string): void => {
    const drawing = held.get(id);
    const next = [...chosen.values()].find(({ before }) => before === id);
    if (drawing && next && !held.has(next.id)) {
      held.delete(id);
      held.set(next.id, { ...drawing, ask: NO_ASK });
    }
  };

  /** The elements a chosen element's changes were read on let go: found and read again as they are next asked for. A gate being read now lands in the map let go, and is read again ({@link gateOf}). */
  const readingsGone = (one: Chosen): void => {
    one.gates = new Map();
    one.readOn = new WeakSet();
    one.inside.clear();
    reachedLate.delete(one.id);
    one.reaches.clear();
    one.mayReach.clear();
  };

  /** All that was read of whom a chosen element's changes move let go, with what tells one the page puts in ({@link reachedBy}). */
  const gatesGone = (one: Chosen): void => {
    readingsGone(one);
    one.candidates.clear();
  };

  /** `one` as the page has it now, `el`: what was read of whom its changes move let go, and the page's writes of it heard where it is another element. */
  const standsAs = (one: Chosen, el: Element): void => {
    const another = el !== one.el;
    one.el = el;
    gatesGone(one);
    if (another) {
      hearSetBy(el);
    }
  };

  /** A chosen element's changes drawn again on the one that stands for it now, its place followed first; what is waited on is let go with it where an edit took it. */
  const redrawOne = async (id: string): Promise<void> => {
    const one = chosen.get(id);
    const how = one ? await follow(one) : "stays";
    const next = latest.get(id);
    if (!(one && next)) {
      return;
    }
    if (how === "lost") {
      lose(one);
      return;
    }
    standsAs(one, standingOf(one) ?? one.el);
    // Said to the panel again: what it moves may have changed with the sheets.
    const again = next.again || held.get(id)?.ask === next.ask;
    preview(id, { ...next, again });
    if (one.behind) {
      rewritten.add(one);
      readRewritten();
    }
  };

  /** Every chosen element drawn again: its reach found anew and its gates read again (after the page's sheets changed, or a drawn element was replaced). */
  const redraw = () => {
    landingLeft();
    for (const id of latest.keys()) {
      redrawOne(id).catch(() => undefined);
    }
    hearSheetsAnew();
    lastLanded = Date.now();
    for (const waiter of [...landed]) {
      waiter();
    }
  };
  /** The keeps waiting for their files to land: each told of every update. */
  const landed = new Set<() => void>();
  /** When an update last landed, epoch ms: a keep's write can reach the page before its word does. */
  let lastLanded = 0;

  let settle: ReturnType<typeof setTimeout> | undefined;
  /** A document's sheets changed: its probe sheets stale at once, built again once the changes settle, and every drawing gated again. */
  const sheetsChanged = (doc: Document) => {
    hearVite().catch(() => undefined);
    cascade.changed(doc);
    clearTimeout(settle);
    settle = setTimeout(() => {
      if (picking || held.size > 0) {
        cascade.ensure(doc).catch(() => undefined);
      }
      redraw();
    }, SETTLE_MS);
  };

  /** Whether a change under the head moved a page's sheet: a `<style>`'s text, a sheet's node come or gone. */
  const sheetMoved = (records: MutationRecord[]): boolean =>
    records.some((record) =>
      [record.target, ...record.addedNodes, ...record.removedNodes].some(
        (node) => {
          const el = isA(node, "Element") ? node : node.parentElement;
          return (
            isA(el, "HTMLStyleElement") ||
            (isA(el, "HTMLLinkElement") && el.rel === "stylesheet")
          );
        }
      )
    );

  /**
   * Vite replaces a sheet's text on its module's update, in each document
   * that loads it: seen as the sheet's node changes under `doc`'s head. A
   * width's document also says each update it applied
   * (`cawco:after-update`, the stage host's `entryModule`).
   */
  const hearSheets = (view: Window) => {
    const doc = view.document;
    new MutationWatch((records) => {
      // In this microtask, where the page took a sheet away: WebKit rebuilds its style for that, and takes Tune's older generations away in the same update.
      cascade.dropDead(doc, records);
      if (sheetMoved(records)) {
        sheetsChanged(doc);
      }
    }).observe(doc.head, {
      childList: true,
      subtree: true,
      characterData: true,
    });
    view.addEventListener("cawco:after-update", () => sheetsChanged(doc));
    // A linked sheet's rules come with its load, after its node came in: its probe sheet is built again then, not at the next pick.
    doc.addEventListener(
      "load",
      ({ target }) => {
        if (isA(target, "HTMLLinkElement") && target.rel === "stylesheet") {
          sheetsChanged(doc);
        }
      },
      true
    );
  };

  /** What tells the elements a change may move, by its reach rules ({@link candidatesOf}). */
  const candidatesFor = (one: Chosen, change: TuneChange): Candidates => {
    const p = partAtOf(one, change);
    const part = one.parts[p];
    if (!part) {
      return { classes: new Set(), selectors: [] };
    }
    const removed = isRemoveStep(change.step);
    const rules = removed
      ? (removeOfferOf(one, p, change.scope)?.sources[0]?.reach ?? [])
      : [writtenOf(one, p, change)?.source.reach].filter(
          (rule): rule is TuneReachRule => rule !== undefined
        );
    const link = removed ? 0 : (part.traced?.link ?? 0);
    const selectors = rules.flatMap(
      (rule) => candidatesOf(one, part, rule, link) ?? []
    );
    return {
      classes: new Set([
        ...selectors.flatMap(selectorClasses),
        ...rules.flatMap((rule) =>
          rule.kind === "rule" ? [] : rule.signature
        ),
        ...rules.flatMap((rule) =>
          rule.kind === "stamps"
            ? [rule.token, ...rule.except.flatMap(({ any }) => any)]
            : []
        ),
      ]),
      selectors,
    };
  };

  /** The chosen elements whose changes may move one of `nodes` the page just mounted, or one inside it ({@link Chosen.candidates}). */
  const reachedBy = (nodes: Iterable<Node>): Chosen[] => {
    const added = [...nodes].filter(
      (node): node is Element =>
        isA(node, "Element") && !node.localName.startsWith("cawco-")
    );
    const met = (selector: string) =>
      added.some((el) => {
        try {
          return el.matches(selector) || el.querySelector(selector) !== null;
        } catch {
          return false;
        }
      });
    return added.length === 0
      ? []
      : [...chosen.values()].filter(({ candidates }) =>
          [...candidates.values()].some(({ selectors }) => selectors.some(met))
        );
  };

  /** Whether the held changes are to be drawn again, as the task ends. */
  let redrawDue = false;
  /** The chosen elements to draw again as the task ends ({@link reachAgain}). */
  const reachedAnew = new Set<string>();
  /**
   * A chosen element's drawing found again on whom its changes move now, as
   * the task ends: no update of the page's, so no keep that waits for one is
   * told ({@link landed}). Gates being read, for a drawing or for a keep's
   * check, are read to their end first.
   */
  const reachAgain = (id: string) => {
    if (reachedAnew.size === 0) {
      setTimeout(() => {
        const ids = [...reachedAnew];
        reachedAnew.clear();
        for (const each of ids) {
          // Every drawing made again takes these with it.
          if (!(redrawDue || waiting.has(each) || isChecked(each))) {
            redrawOne(each).catch(() => undefined);
          }
        }
      }, 0);
    }
    reachedAnew.add(id);
  };

  /** Whom `reached`'s changes move isn't who their gates say. */
  const reachChanged = (reached: readonly Chosen[]) => {
    for (const { id } of reached) {
      reachedLate.add(id);
      if (held.has(id)) {
        reachAgain(id);
      }
    }
  };

  /** The page took a drawn element out (a re-render that replaced it), or put one in that a change may move, in whichever document (`added`, the roots of what it put in): each drawing found again on what stands now. */
  const hearReplaced = (added: Iterable<Node>) => {
    reachChanged(reachedBy(added));
    if (redrawDue || held.size === 0 || drawings.elements().every(isShown)) {
      return;
    }
    redrawDue = true;
    setTimeout(() => {
      redrawDue = false;
      redraw();
    }, 0);
  };

  /** The page gave one of its elements a class a change's reach is told by, or took one: that element moves with the change now, or no more. Or did so to one a gate was read on, where what wins may be another. */
  const hearClasses = (records: readonly MutationRecord[]) => {
    const read = [...chosen.values()].filter(
      ({ candidates }) => candidates.size > 0
    );
    if (read.length === 0) {
      return;
    }
    const on = new Set<Element>();
    const turned = new Set<string>();
    for (const { oldValue, target } of records) {
      if (!isA(target, "Element")) {
        continue;
      }
      const had = new Set((oldValue ?? "").split(SPACES).filter(Boolean));
      const has = new Set(target.classList);
      const names = [...had, ...has].filter(
        (name) => had.has(name) !== has.has(name)
      );
      for (const name of names) {
        turned.add(name);
        on.add(target);
      }
    }
    reachChanged(
      read.filter(
        ({ candidates, readOn }) =>
          [...on].some((el) => readOn.has(el)) ||
          [...candidates.values()].some(({ classes }) =>
            [...turned].some((name) => classes.has(name))
          )
      )
    );
  };

  /** The page's turns of classes heard, in every document. */
  const classesHeard = new MutationWatch(hearClasses);

  // And on Vite's own word that an update landed (`vite:afterUpdate`), where the page is served by Vite.
  /**
   * Vite's client on this page: its own script tag, or (SvelteKit imports
   * it from its start script, so no tag names it) the root's, where Vite
   * serves the page's sheets (`data-vite-dev-id`). Null where Vite doesn't
   * serve the page.
   */
  const viteClient = (): string | null =>
    [
      ...document.querySelectorAll<HTMLScriptElement>(
        "script[type=module][src]"
      ),
    ]
      .map((one) => one.src)
      .find((src) => new URL(src).pathname.endsWith("/@vite/client")) ??
    (document.querySelector("style[data-vite-dev-id]")
      ? new URL("/@vite/client", location.origin).href
      : null);
  /** Vite's client heard, or being heard: once per page. */
  let viteHeard = false;
  /**
   * Vite's word that an update landed (`vite:afterUpdate`), and that one is
   * on its way (`vite:beforeUpdate`: the server's message is in, its
   * modules not yet fetched, which on a loaded machine takes seconds), each
   * by its payload (tune-arrived.ts `ServerUpdates`), heard once its client
   * is on the page: tried as the page loads and again as Vite puts its first
   * sheet in (SvelteKit imports the client after the page's
   * DOMContentLoaded).
   */
  const hearVite = async (): Promise<void> => {
    const client = viteHeard ? null : viteClient();
    if (!client) {
      return;
    }
    viteHeard = true;
    try {
      const module = (await import(/* @vite-ignore */ client)) as {
        createHotContext?: (path: string) => {
          on: (event: string, listener: (payload: unknown) => void) => void;
        };
      };
      const hot = module.createHotContext?.("/@cawco/tune");
      hot?.on("vite:afterUpdate", (payload) => {
        linesLetGo((file) => replacesModule(payload, file));
        updates.landed(payload);
        for (const doc of documents()) {
          sheetsChanged(doc);
        }
      });
      hot?.on("vite:beforeUpdate", (payload) => {
        updates.begun(payload);
      });
    } catch {
      // Not Vite's client after all: the sheets' own changes alone.
    }
  };
  /** The updates Vite sent this page ({@link hearVite}). */
  const updates = new ServerUpdates();
  /** When each file a keep wrote was written, by the clock of the machine that holds it ({@link TuneWrittenMessage}): none while one is being written. */
  const writtenAt = new Map<string, number>();
  if (document.readyState === "loading") {
    addEventListener("DOMContentLoaded", hearVite, { once: true });
  } else {
    hearVite();
  }

  /* A keep's check ------------------------------------------------------ */

  /** Whether the page's dev server said an update holding the files of a write in one of the page's sheets landed: its word is of this page's own modules, a width's document runs its own. */
  const broughtFor = (
    { files, sheet }: Written,
    read: readonly { el: Element }[]
  ): boolean =>
    read.every(({ el }) => el.ownerDocument === document) &&
    files.every((file) => {
      const at = writtenAt.get(file);
      return at !== undefined && updates.brought(file, at, sheet);
    });

  /**
   * Of the elements read, those the page has a kept change's write on
   * (tune-arrived.ts). A write of classes, or in an element's own style,
   * reaches each element as the page draws that one again, which on a busy
   * machine comes well after the module that holds it has run: only its text
   * on the element that bears it ({@link KeptOn.bears}) says so. One in a
   * rule reaches every element at once: its text stands in the page's
   * sheets, or the server's update that holds its files landed. Only on one
   * of these has a write that doesn't show missed.
   */
  const arrivedSteps = function* <T extends { el: Element; one: KeptOn }>(
    { written }: KeptChange,
    read: readonly T[]
  ): Steps<T[]> {
    if (!written) {
      return [];
    }
    const inSheets = written.classes === null && written.rule !== null;
    const brought = inSheets && broughtFor(written, read);
    const env = envFor();
    const out: T[] = [];
    for (const root of new Set(read.map(({ el }) => rootOf(el)))) {
      yield;
      const built = env.installedOf(root)?.built;
      const there = read.filter(({ el }) => rootOf(el) === root);
      if (!built) {
        // The page's sheets as they stand now, read again: asked once more when they are.
        cascade.ensure(root).catch(() => undefined);
      } else if (inSheets) {
        out.push(...(brought || textStands(written, null, built) ? there : []));
      } else if (ruled(written, built)) {
        out.push(
          ...there.filter(({ el, one }) => {
            const on = one.bears === undefined ? null : outFrom(el, one.bears);
            return (
              on !== null &&
              textStands(written, { el: on, style: env.inlineOf(on) }, built) &&
              readsStand(written, on, built)
            );
          })
        );
      }
    }
    return out;
  };

  /** Each element a kept change was read on as it stands now, with what its check holds of it: itself or what took its place, else the one its line draws at its place; and where that line draws none, though no edit took it away, the node the check was made on while the page still shows it. */
  const keptFoundSteps = function* (
    entry: KeptChange,
    standing: readonly (Element | null)[],
    root: string,
    lines: Lines
  ): Steps<{ el: Element; one: KeptOn }[]> {
    const found: { el: Element; one: KeptOn }[] = [];
    const els = keptEls.get(entry);
    for (const [at, one] of entry.each.entries()) {
      const was = els?.[at]?.el;
      const el =
        standing[at] ??
        (yield* drawnBySteps(lines, one.key, root, one.tag))[one.at] ??
        foundAgain(one) ??
        (was && isShown(was) && one.key !== GONE_LINE ? was : undefined);
      if (el) {
        found.push({ el, one });
      }
    }
    return found;
  };

  /** Whether an element shows what a kept change gives, and every other longhand of the declaration it wrote that computes otherwise than before the keep, but one a change of the keep is for (a field's row gap from a class, its column gap from a rule), the keep's own. */
  const keptShown = (
    check: KeptCheck,
    change: TuneChange,
    { el, one }: { el: Element; one: KeptOn }
  ): { moved: string[]; shows: boolean } => {
    const style = styleOf(el);
    const own = new Set(one.values.map(([name]) => name));
    // A Remove's are the sides it takes; each by its logical names too.
    for (const longhand of one.besides
      ? check.kept.flatMap(setLonghands)
      : []) {
      own.add(longhand);
      for (const name of logicalNamesOf(longhand, check.flow)) {
        own.add(name);
      }
    }
    return {
      shows: one.values.every(([longhand, value]) =>
        sameOn(el, longhand, shownOf(style, longhand), value)
      ),
      moved: (one.besides ?? [])
        .filter(
          ([name, was]) =>
            !own.has(name) &&
            besideMoved(name, was, besideValue(style, name, change), change)
        )
        .map(([name]) => name),
    };
  };

  /**
   * What `reach` shows of a kept change ({@link keptShown}), a few
   * elements a step (tune-slices.ts `sizedSteps`), with Tune's drawing off: a step pressed
   * since the keep is not what the files gave. Those that differ, each with
   * whether it shows the change and what moved beside it, read no further
   * than the first unless `whole`; null where one has left the page since it
   * was found.
   */
  const keptShowsSteps = function* (
    check: KeptCheck,
    change: TuneChange,
    reach: readonly { el: Element; one: KeptOn }[],
    whole: boolean
  ): Steps<
    { el: Element; moved: string[]; one: KeptOn; shows: boolean }[] | null
  > {
    let left = false;
    const differ: {
      el: Element;
      moved: string[];
      one: KeptOn;
      shows: boolean;
    }[] = [];
    yield* sizedSteps(reach, (batch) => {
      left = batch.some(({ el }) => !isShown(el));
      if (left) {
        return "stop";
      }
      const read = asPage(
        batch.map(({ el }) => el),
        () =>
          batch.map((each) => ({ ...each, ...keptShown(check, change, each) }))
      );
      differ.push(
        ...read.filter(({ moved, shows }) => !shows || moved.length > 0)
      );
      return !whole && differ.length > 0 ? "stop" : undefined;
    });
    return left ? null : differ;
  };

  /** The checks whose lines may be of another text than the one they are followed from: made across updates that went on past the wait for them ({@link checkRead}). */
  const ofTwoTexts = new WeakSet<KeptCheck>();

  /** A kept change none of whose elements was read, with why ({@link unreadOf}). One not found hasn't left the page by that where nothing says the lines it was looked for by are where the page draws them now. */
  const noneRead = (
    check: KeptCheck,
    { change, each, gone }: KeptChange,
    found: number,
    reached: number
  ): KeptRead => {
    const unread = unreadOf(each.length + gone, found, reached);
    const isTold = checkFollowedAt.has(check) && !ofTwoTexts.has(check);
    return unread === "left" && !isTold
      ? lateRead(change)
      : { change, held: null, missed: 0, unread };
  };

  /** What one kept change gives once its files reach the page: each element the written change wins on, at the widths it covers, read against what it computed as drawn; a write that doesn't show on a page that hasn't it is unread, `late` ({@link arrivedSteps}). */
  const keptReadSteps = function* (
    check: KeptCheck,
    entry: KeptChange,
    { settled, whole }: KeptReading,
    lines: Lines
  ): Steps<KeptRead> {
    const { beaten, change, covers } = entry;
    const { root } = check;
    if (entry.over) {
      return { change, held: null, missed: 0, unread: "later" };
    }
    const settling: KeptRead = {
      change,
      held: null,
      missed: 0,
      settling: true,
    };
    // The elements the check was made on, while the page that made it stands: a hot update may leave them no place to be found again by (a React fiber kept across it, a library's shared place).
    const standing = yield* keptNowSteps(entry, root, settled, lines);
    // An element read stands only as the old drawing of a line its update drew anew: nothing is read till the update takes it out.
    if (standing === "settling") {
      return settling;
    }
    const found = yield* keptFoundSteps(entry, standing, root, lines);
    yield;
    const reached = found.filter(({ el }) => reachedAt(el, covers, beaten));
    const reach = reached.filter(({ el, one }) =>
      standsStill(el, one, entry.written)
    );
    // None it is drawn on read: none on the page (its own update took them away, their layer closed, the route changed), or none at a width or in a state the change counts at. Nothing proves the write either way.
    if (reach.length === 0) {
      return noneRead(check, entry, found.length, reached.length);
    }
    const differ = yield* keptShowsSteps(check, change, reach, whole);
    if (!differ) {
      return settled ? lateRead(change) : settling;
    }
    // One the page hasn't the write on yet has missed nothing.
    const missing = entry.written ? yield* arrivedSteps(entry, differ) : differ;
    if (differ.length > 0 && missing.length === 0) {
      return lateRead(change);
    }
    const moved = [...new Set(missing.flatMap((one) => one.moved))];
    return {
      change,
      held: missing.length === 0,
      missed: missing.filter(({ shows }) => !shows).length,
      ...(moved.length > 0 ? { moved } : {}),
    };
  };

  /** Whether the page has every write of a keep on each element it moves ({@link arrivedSteps}), no style asked for. */
  const hereSteps = function* (check: KeptCheck): Steps<boolean> {
    const { root } = check;
    const lines: Lines = new Map();
    for (const entry of check.changes.filter(({ over }) => !over)) {
      const standing = yield* keptNowSteps(entry, root, false, lines);
      if (standing === "settling") {
        return false;
      }
      const found = (yield* keptFoundSteps(
        entry,
        standing,
        root,
        lines
      )).filter(({ el, one }) => standsStill(el, one, entry.written));
      const arrived = yield* arrivedSteps(entry, found);
      if (arrived.length === 0 || arrived.length < found.length) {
        return false;
      }
    }
    return true;
  };

  /** A keep's check read ({@link keptReadSteps}), change by change; unless `whole`, up to the first that doesn't show, which it ends on. */
  const checkKeptSteps = function* (
    check: KeptCheck,
    reading: KeptReading
  ): Steps<KeptRead[]> {
    const lines: Lines = new Map();
    const now: KeptRead[] = [];
    for (const entry of check.changes) {
      const read = yield* keptReadSteps(check, entry, reading, lines);
      now.push(read);
      if (!reading.whole && read.held !== true) {
        break;
      }
    }
    return now;
  };

  /**
   * A keep's check read in tasks a slicer cuts apart, what the page left due
   * settled ahead of each. Made and read in one task, the check of a fill
   * at every use of the session chip (79 elements) was 146 ms in WebKit and
   * 163 in Chromium; read again every 100 ms while a step stood drawn, the
   * config rail's were 190 to 321 ms each, 62 of them between a press and
   * its answer. Null once `live` says no.
   */
  const checkKept = async (
    check: KeptCheck,
    reading: KeptReading,
    live: () => boolean
  ): Promise<KeptRead[] | null> => {
    await followCheck(check);
    await linesTold(check);
    await frames.settled();
    return live()
      ? sliced(checkKeptSteps(check, reading), live, frames.settled)
      : null;
  };

  /** What draws the elements a check will look for by their line, those it was made on having left the page, read off React to its end: while a module's map is still fetched (a page the write loaded again), nothing says which line draws one that stands there. */
  const linesTold = async (check: KeptCheck): Promise<void> => {
    const tags = check.changes.flatMap((entry) => {
      const els = keptEls.get(entry);
      return entry.each.flatMap(({ tag }, at) => {
        const el = els?.[at]?.el;
        return el && isShown(el) ? [] : [tag];
      });
    });
    for (const tag of new Set(tags)) {
      await placesRead(queried(CSS.escape(tag)));
    }
  };

  /** The line of each element a check was made on that is on the page still, as it was followed ({@link keepLine}). */
  const keepLines = (check: KeptCheck): void => {
    for (const entry of check.changes) {
      for (const [at, { key }] of entry.each.entries()) {
        const el = keptEls.get(entry)?.[at]?.el;
        const [, use, file = "", line, column] = key.match(LINE_KEY) ?? [];
        if (el && isShown(el) && file && !use) {
          keepLine(el, { column: Number(column), file, line: Number(line) });
        }
      }
    }
  };

  /** When each check's lines were last followed, by the page's count of updates landed; none while where they stand can't be told, so they are asked of again. */
  const checkFollowedAt = new WeakMap<KeptCheck, number>();
  /** The lines a keep's check finds its elements by, followed as a pick's are ({@link follow}), once the page draws them as they stand: an edit above them that lands before the check answers makes each a neighbour's. */
  const followCheck = async (check: KeptCheck): Promise<void> => {
    // Asked at each read: the host's own word of a module follows its write by as long as its watcher takes.
    const modules = await modulesNow(check.modules);
    if (modules) {
      renameChecked(check, modules);
    }
    const { landedAt } = updates;
    if (viteHeard && checkFollowedAt.get(check) === landedAt) {
      return;
    }
    const each = check.changes.flatMap((one) => one.each);
    const lines = [...new Set(each.map(({ key }) => key))].flatMap((key) => {
      const [, use = "", file, line, column] = key.match(LINE_KEY) ?? [];
      return file === undefined
        ? []
        : [
            {
              key,
              place: { column: Number(column), file, line: Number(line) },
              use,
            },
          ];
    });
    const now = await sinceOf(
      { places: lines.map(({ place }) => place), texts: check.texts },
      (file) => lines.some(({ place }) => file.endsWith(place.file))
    );
    if (now === "untold") {
      checkFollowedAt.delete(check);
      return;
    }
    checkFollowedAt.set(check, landedAt);
    if (!now) {
      return;
    }
    const followed = new Map(
      lines.map(({ key, use }, at) => {
        const to = now.places[at];
        return [key, to ? `${use}${stampKey(to.stamp)}` : GONE_LINE];
      })
    );
    for (const one of each) {
      one.key = followed.get(one.key) ?? one.key;
    }
    keepLines(check);
    for (const { file, version } of now.files) {
      check.texts[file] = version;
    }
  };

  /** The checks with no answer yet, by their ask ({@link Owed}): what the page puts in is heard from the start of each ({@link holdDrawn}), and let go as it is answered. */
  const checking = new Map<
    number,
    Omit<Owed, "check"> & {
      /** The keep's other chosen elements, what they change read with it. */
      beside?: string[];
      /** What it reads, once that is made. */
      check?: KeptCheck;
      id: string;
      release: () => void;
    }
  >();
  /** Whether a keep's check is being made of what chosen element `id`'s gates say. */
  const isChecked = (id: string): boolean =>
    [...checking.values()].some(
      ({ beside = [], check, id: own }) =>
        !check && [own, ...beside].includes(id)
    );
  /** The checks the page before this one left with no answer, by their ask, till the panel asks for each again. */
  const owedBefore = takeOwed();
  const checkOver = (ask: number) => {
    checking.get(ask)?.release();
    checking.delete(ask);
    dropReleased();
  };

  /** The chosen elements the panel holds no more, by their ids, till no check is of one ({@link dropReleased}). */
  const released = new Set<string>();
  /** Each of them let go but those a keep's check still reads, with all that was read of it: its element may have left the page, and one node kept keeps its document. */
  const dropReleased = () => {
    const checked = new Set(
      [...checking.values()].flatMap(({ beside = [], id }) => [id, ...beside])
    );
    for (const id of [...released].filter((each) => !checked.has(each))) {
      const one = chosen.get(id);
      released.delete(id);
      chosen.delete(id);
      drawnNamed.delete(id);
      reachedLate.delete(id);
      if (one) {
        rewritten.delete(one);
        unheardOf(one.el);
      }
    }
  };

  /**
   * What a keep wrote, drawn from Keep until its check answers, by the
   * check's ask: the page takes seconds to have the write, and with its
   * drawing let go at Keep an element went back to its old value till then
   * (the config rail's corners 8px for 1.8 s, between a drawn 4px and the
   * written one).
   */
  const landing = new Map<
    number,
    Pick<Drawing, "drawn" | "states"> & { changes: TuneChange[]; id: string }
  >();

  /** `one`'s kept `changes` drawn till their check `ask` answers, with what their classes move by their names (`named`). */
  const drawLanding = (
    one: Chosen,
    changes: TuneChange[],
    ask: number,
    named: Named
  ) => {
    const { drawn, states } = drawingOf(one, changes, named);
    landing.set(ask, { changes, drawn, id: one.id, states });
  };

  /** Changes handed to the agent, those the hub refused to write among them, drawn no more as what a keep of theirs wrote. */
  const landNone = async (
    one: Chosen,
    handed: readonly TuneChange[]
  ): Promise<void> => {
    const gone = new Set(handed.map((change) => JSON.stringify(change)));
    for (const [ask, { changes, id }] of landing) {
      const left = changes.filter(
        (change) => !gone.has(JSON.stringify(change))
      );
      if (id !== one.id || left.length === changes.length) {
        continue;
      }
      const named = await namedOf(one, left, () => landing.has(ask));
      if (named && left.length > 0) {
        drawLanding(one, left, ask, named);
      } else {
        landing.delete(ask);
      }
    }
  };

  /** What a keep drew that the page has taken out since is let go: what stands in its place is drawn from the file. */
  const landingLeft = () => {
    if (landing.size === 0) {
      return;
    }
    for (const { drawn } of landing.values()) {
      for (const el of [...drawn.keys()]) {
        if (!isShown(el)) {
          drawn.delete(el);
        }
      }
    }
    drawHeld();
  };

  /** What the keeps of `asks` wrote drawn no more: the page shows its own. */
  const landingOver = (asks: readonly number[]) => {
    if (landing.size === 0) {
      return;
    }
    for (const ask of asks) {
      landing.delete(ask);
    }
    drawHeld();
  };

  /** A keep's check answered: each write the page has and doesn't show recorded as failed (the panel puts it back), then the panel told; `unseen` where the read failed. */
  const answered = (check: KeptCheck, answers: KeptRead[], unseen = false) => {
    checkOver(check.ask);
    landingOver([check.ask]);
    for (const [at, one] of check.changes.entries()) {
      if (!unseen && one.write && answers[at]?.held === false) {
        failedWrites.set(
          one.write,
          words.undoneWhy(
            tuneFaceWords.properties[one.change.property] ?? one.change.property
          )
        );
      }
    }
    deps.post(TUNE_CHECKED, {
      ask: check.ask,
      id: check.id,
      held: answers.map(({ settling: _, ...one }) => one),
      unseen,
    } satisfies TuneChecked);
  };

  /** A keep's check answered from what the page read (`now`), wherever it was read from: each change unchecked, undecided, where the check can't tell where a change's declarations count ({@link KeptCheck.undecided}), so nothing it read proves a write either way. */
  const answerRead = (check: KeptCheck, now: KeptRead[]) => {
    answered(
      check,
      check.undecided === null
        ? now
        : check.changes.map(({ change }) => ({
            change,
            held: null,
            missed: 0,
            unread: "undecided",
          }))
    );
  };

  /** Every element a kept change moves: those its gate found the written change wins on (a place he picked is a write), and the chosen one, which a variable's change on an ancestor moves; the agent's edit, the chosen one alone (whether it changed is what he is told). */
  const keptOn = (
    one: Chosen,
    change: TuneChange,
    gate = one.gates.get(changeKeyOf(partAtOf(one, change), change))
  ): Element[] => {
    const { covers, beaten, kind } = keptOffer(
      one,
      partAtOf(one, change),
      change
    );
    const els =
      kind === "agent" ? [one.el] : new Set([one.el, ...(gate?.drawn ?? [])]);
    // One that has left the page since its gate was read shows nothing to check.
    return [...els].filter(
      (el) => isShown(el) && reachedAt(el, covers, beaten)
    );
  };

  /** Each element a keep's check reads for a kept change (the `at`th of the keep), with the longhands it reads there: those the change sets on each element it moves ({@link keptOn}), and those the keep's classes move by their names ({@link namedOf}) where its own classes stand, where they reach. */
  const checkedOn = (
    one: Chosen,
    change: TuneChange,
    at: number,
    named: Named
  ): Map<Element, string[]> => {
    const out = new Map(
      keptOn(one, change).map((el) => [el, setOn(one, change, el)])
    );
    const { covers, beaten } = keptOffer(one, partAtOf(one, change), change);
    for (const [el, { by, declarations }] of named) {
      if (by.has(at) && reachedAt(el, covers, beaten)) {
        out.set(el, [
          ...new Set([
            ...(out.get(el) ?? []),
            ...declarations.map(([name]) => name),
          ]),
        ]);
      }
    }
    return out;
  };

  /** A kept change's offer: its kind, and the widths it covers. */
  const keptOffer = (
    one: Chosen,
    p: number,
    change: TuneChange
  ): {
    beaten: TuneBeaten | null;
    covers: TuneCovers;
    kind: TuneOffer<unknown>["kind"];
  } => {
    const everywhere: TuneCovers = { from: null, to: null };
    if (isRemoveStep(change.step)) {
      const remove = removeOfferOf(one, p, change.scope);
      return {
        kind: remove?.kind ?? "agent",
        covers: remove?.sources[0]?.covers ?? everywhere,
        beaten: null,
      };
    }
    const changed = changeOfferOf(one, p, change.scope);
    const source = changed?.sources[change.source];
    return {
      kind: changed?.kind ?? "agent",
      covers: source?.covers ?? everywhere,
      beaten: source?.beaten ?? null,
    };
  };

  /**
   * What one change declares on each element it moves as it will be written:
   * a deletion's fallbacks, a step's declarations; why one can't be told to
   * count into `doubt`. An element a step.
   */
  const declaredBySteps = function* (
    one: Chosen,
    change: TuneChange,
    doubt: { why: string | null }
  ): Steps<[Element, [string, string][]][]> {
    const p = partAtOf(one, change);
    const gate = one.gates.get(changeKeyOf(p, change));
    const written = writtenOf(one, p, change);
    const gives = written
      ? stepGives(written.source, { ...change, step: written.step })
      : null;
    const out: [Element, [string, string][]][] = [];
    for (const el of gate?.drawn ?? []) {
      yield;
      doubt.why ??= gives ? one.holds.undecided(el, gives) : null;
      const own = keptOwn(one, gate, el, gives);
      out.push([
        own ? drawnOn(one, el, own) : el,
        own ??
          takenOf(
            change,
            setOn(one, change, el),
            gate?.fallbacks.get(el) ?? []
          ),
      ]);
    }
    return [...out, ...variablesDrawn(one, gate, gives)];
  };

  /** A step's variables as drawn and written alone on each element its class lands on where its sides don't win ({@link Gate.variables}). */
  const variablesDrawn = (
    one: Chosen,
    gate: Gate | undefined,
    gives: readonly TuneGives[] | null
  ): [Element, [string, string][]][] =>
    gives
      ? [...(gate?.variables ?? [])].map(([el, names]) => [
          el,
          one.holds.on(el, gives).filter(([name]) => names.has(name)),
        ])
      : [];

  /** A step's declarations as a keep writes them on `el`, those that count there ({@link besideOf}); null for no step. */
  const keptOwn = (
    one: Chosen,
    gate: Gate | undefined,
    el: Element,
    gives: readonly TuneGives[] | null
  ): [string, string][] | null =>
    gives && gate ? besideOf(one, gate, el, one.holds.on(el, gives)) : null;

  /**
   * For a step written in or beside a declaration (its plan's `declared`),
   * what each of `els` computes at rest (Tune's drawing off) for every
   * longhand of that declaration and of the one the page found winning
   * (`padding` for a write at `--card-pad`), but those the change was
   * offered for, their logical names, and the variable a write at one is
   * for: a keep moves none of them. A few elements a step (tune-slices.ts `sizedSteps`).
   * For a removal, those of the declaration it takes some sides of, which
   * the write leaves the others. None for a step written in no declaration.
   */
  const besidesSteps = function* (
    one: Chosen,
    change: TuneChange,
    els: readonly Element[]
  ): Steps<Map<Element, [string, string][]>> {
    const read = new Map<Element, [string, string][]>();
    const p = partAtOf(one, change);
    const won = one.parts[p]?.winner?.chain[0]?.set;
    const set = won && won.kind !== "default" ? won : null;
    const written = writtenOf(one, p, change);
    // What a deletion takes some sides of, the others written again beside it.
    const name = isRemoveStep(change.step)
      ? set?.property
      : written && planOf(written.source.plan)?.declared?.name;
    if (!name) {
      return read;
    }
    const flow = flowIn(one);
    const offered = new Set([
      ...change.sides.flatMap((side) => {
        const longhand = longhandOf(change.property, side);
        return [longhand, ...logicalNamesOf(longhand, flow)];
      }),
      ...(name.startsWith("--") ? [name] : []),
    ]);
    // The page's own CSSOM names a declaration's longhands.
    const { style: scratch } = document.createElement("div");
    for (const each of [name, ...(set ? [set.property] : [])]) {
      scratch.setProperty(each, "initial");
    }
    // One the layout resolves (an `auto` margin beside the one taken away) moves with the change, and says nothing of the write.
    const { style: said } = document.createElement("div");
    if (set) {
      said.setProperty(set.property, set.text);
    }
    const longhands = [...scratch].filter(
      (each) =>
        !(
          offered.has(each) || LAYOUT_RESOLVED.test(said.getPropertyValue(each))
        )
    );
    // A height beside a size is read with it ({@link besideValue}).
    const names = [...longhands, "font-size"];
    yield* sizedSteps(els, (batch) => {
      asPage(
        batch,
        () => {
          for (const el of batch) {
            const style = styleOf(el);
            read.set(
              el,
              longhands.map((each): [string, string] => [
                each,
                besideValue(style, each, change),
              ])
            );
          }
        },
        names
      );
    });
    return read;
  };

  /** The page's rules a change's write is in, whatever it does there (a step in the declaration or in a rule after it, a declaration or a class of its `@apply` taken out): every one that has the body ({@link bodiesIn}). None for a write on an element, and none under `@scope`, whose root `matches()` can't tell. */
  const writtenRules = (
    one: Chosen,
    p: number,
    change: TuneChange
  ): Entry[] => {
    const part = one.parts[p];
    const step = writtenOf(one, p, change);
    const reaches = step
      ? [step.source.reach]
      : (removeOfferOf(one, p, change.scope)?.sources[0]?.reach ?? []);
    return part
      ? reaches.flatMap((reach) =>
          reach.kind === "rule"
            ? bodiesIn(one, part, reach, step ? (part.traced?.link ?? 0) : 0)
                .all.map(({ declaration }) => declaration.entry)
                .filter(({ scopes }) => scopes.length === 0)
            : []
        )
      : [];
  };

  /**
   * What a change's write puts on the page, and the files it is in
   * (tune-arrived.ts): its classes, on the elements they land on; or what it
   * declares, in the rule or the element's own style it writes, a
   * declaration it deletes by its name. A class written in a rule's own body
   * (`@apply`) lands on no element and makes no rule of its name: it is what
   * that rule declares. None for a change the agent makes.
   */
  const writtenText = (
    one: Chosen,
    p: number,
    change: TuneChange,
    changes: readonly TuneChange[]
  ): Written | undefined => {
    const step = writtenOf(one, p, change);
    const removal = removeOfferOf(one, p, change.scope)?.sources[0];
    const files = step
      ? [planOf(step.source.plan)?.file ?? ""].filter(Boolean)
      : spansOf(removal).map((span) => span.file);
    if (files.length === 0) {
      return undefined;
    }
    const reach = step ? [step.source.reach] : (removal?.reach ?? []);
    const inBody =
      reach.length > 0 && reach.every(({ kind }) => kind === "rule");
    const classes = inBody ? null : classesOf(one, change, changes);
    return {
      files: [...new Set(files)],
      ...(classes
        ? {
            classes: { added: classes.added, removed: classes.removed },
            declares: [],
            rule: null,
            sheet: null,
          }
        : { classes: null, ...declaredText(one, p, change) }),
    };
  };

  /** What a change that writes no class declares ({@link writtenText}), and where: a step's declarations in the rule or the style its place names, or the one a Remove deletes. */
  const declaredText = (
    one: Chosen,
    p: number,
    change: TuneChange
  ): Pick<Written, "declares" | "rule" | "sheet"> => {
    const part = one.parts[p];
    const step = writtenOf(one, p, change);
    const setter =
      part?.answer.links[step ? (part.traced?.link ?? 0) : 0]?.setter ?? null;
    const rule = setter?.kind === "rule" ? setter.declaration : null;
    const gives = step
      ? stepGives(step.source, { ...change, step: step.step })
      : null;
    const declares = gives?.map(([name, value]): [string, string] => [
      name,
      value,
    ]) ?? [
      [
        rule?.declared ?? (setter?.kind === "inline" ? setter.declared : ""),
        "",
      ],
    ];
    const inline = step
      ? step.source.preview.kind === "inline"
      : setter?.kind === "inline";
    return inline
      ? { declares, rule: null, sheet: null }
      : {
          declares,
          // A rule the page's sheets hold none of by this name is one whose text never stands.
          rule: rule?.entry.whole ?? "",
          sheet: rule?.entry.sheet ?? null,
        };
  };

  /** Where `el` stands in one of `rules`: on itself, or, for a value that inherits (`inherits`), the nearest ancestor it takes it from ({@link KeptOn.stands}), in every one that matches there; none where none does (a variable's rule on the root, read below). */
  const holderIn = (
    el: Element,
    rules: readonly Entry[],
    inherits: boolean
  ): { stands: NonNullable<KeptOn["stands"]> } | null => {
    let up = 0;
    for (let at: Element | null = el; at; at = outFrom(at, 1)) {
      const here = at;
      const on = rules.filter((entry) => stands(here, entry));
      if (on.length > 0) {
        return {
          stands: { rule: on.map(({ whole }) => whole).join(", "), up },
        };
      }
      if (!inherits) {
        return null;
      }
      up += 1;
    }
    return null;
  };

  /**
   * How far up from an element a change moves the one that bears its write
   * is ({@link KeptOn.bears}): the nearest, itself among them, that carries
   * the class the write takes out or goes in beside, or, for a class of its
   * own, one it lands on; the one whose style it declares in. Nothing for a
   * write in a rule, and where none is.
   */
  const bearerUp = (
    one: Chosen,
    p: number,
    change: TuneChange,
    written: Written | undefined
  ): ((el: Element) => Pick<KeptOn, "bears">) => {
    const source = writtenOf(one, p, change)?.source;
    const part = one.parts[p];
    const link = part?.answer.links[source ? (part.traced?.link ?? 0) : 0];
    const beside = source
      ? source.preview.replaces
      : removeOfferOf(one, p, change.scope)?.sources[0]?.gone;
    const carries = new Set(classesOf(one, change, [change])?.carries ?? []);
    const styled = link?.setter?.kind === "inline" ? link.holder : one.el;
    const bears = (at: Element): boolean => {
      if (written?.classes) {
        // One the merge took the old class of takes the new all the same.
        return (
          carries.has(at) ||
          (beside !== null &&
            beside !== undefined &&
            at.classList.contains(beside))
        );
      }
      return written?.rule === null && at === styled;
    };
    return (el) => {
      let up = 0;
      for (let at: Element | null = el; at; at = outFrom(at, 1)) {
        if (bears(at)) {
          return { bears: up };
        }
        up += 1;
      }
      return {};
    };
  };

  /** For an element a change moves, the state its step counts in there now ({@link KeptOn.state}), or the one the class it takes off does (`focus-visible:outline-accent`): out of it, neither the class nor what shows without it is what was drawn. None for one that counts whatever the state. */
  const stateNow = (one: Chosen, p: number, change: TuneChange) => {
    const step = writtenOf(one, p, change);
    const gives = step
      ? stepGives(step.source, { ...change, step: step.step })
      : null;
    const gone = step
      ? null
      : removeOfferOf(one, p, change.scope)?.sources[0]?.gone;
    const setter = one.parts[p]?.answer.links[0]?.setter;
    const taken =
      gone && setter?.kind === "rule"
        ? withoutClass(setter.declaration.entry.whole, gone)
        : ":scope";
    return (el: Element): Pick<KeptOn, "state"> => {
      if (gives) {
        const state = one.holds.stateOf(el, gives);
        return state === null ? {} : { state };
      }
      return taken !== ":scope" && safeMatch(el, taken) ? { state: taken } : {};
    };
  };

  /** What each of `els` computes for the longhands `on` names there with every change of a keep on it and on what it stands in, as they will be written (`declared`): a few elements a step (tune-slices.ts `sizedSteps`), each with those it stands in, since the page draws the keep on every other meanwhile. */
  const keptValuesSteps = function* (
    els: readonly Element[],
    on: ReadonlyMap<Element, string[]>,
    declared: ReadonlyMap<Element, [string, string][]>
  ): Steps<Map<Element, [string, string][]>> {
    const values = new Map<Element, [string, string][]>();
    yield* sizedSteps(els, (batch) => {
      const wanted = new Map(
        [...new Set(batch.flatMap(chainOf))].flatMap((el) => {
          const own = declared.get(el);
          return own || batch.includes(el) ? [[el, own ?? []] as const] : [];
        })
      );
      withInline(wanted, () => {
        for (const el of batch) {
          const style = styleOf(el);
          values.set(
            el,
            (on.get(el) ?? []).map((longhand): [string, string] => [
              longhand,
              shownOf(style, longhand),
            ])
          );
        }
      });
    });
    return values;
  };

  /** The longhands a change sets, each by its logical names on `one` too. */
  const setNames = (one: Chosen, change: TuneChange): string[] => {
    const flow = flowIn(one);
    return setLonghands(change).flatMap((longhand) => [
      longhand,
      ...logicalNamesOf(longhand, flow),
    ]);
  };

  /**
   * What a keep's `changes` of `one`, with those of its other elements
   * (`beside`), declare on every element they move as they will be written:
   * what a step sets over what another's Remove leaves there. With the
   * longhands the others set on each: those of a rule two elements were
   * picked by land on both.
   */
  const keepDeclaredSteps = function* (
    { changes, one }: KeptBeside,
    beside: readonly KeptBeside[],
    doubt: { why: string | null }
  ): Steps<{
    declared: Map<Element, [string, string][]>;
    others: Map<Element, Set<string>>;
  }> {
    const declared = new Map<Element, [string, string][]>();
    const others = new Map<Element, Set<string>>();
    const all = [
      ...beside.flatMap((each) =>
        each.changes.map((change) => ({ change, of: each.one }))
      ),
      ...changes.map((change) => ({ change, of: one })),
    ];
    const removes = all.filter(({ change }) => isRemoveStep(change.step));
    const steps = all.filter(({ change }) => !isRemoveStep(change.step));
    for (const { change, of } of [...removes, ...steps]) {
      const names = of === one ? [] : setNames(of, change);
      const why = of === one ? doubt : { why: null };
      const turned = of.gates.get(
        changeKeyOf(partAtOf(of, change), change)
      )?.turned;
      for (const [el, sets] of yield* declaredBySteps(of, change, why)) {
        declared.set(el, [...(declared.get(el) ?? []), ...sets]);
        // One whose text runs another way takes it on a side the change's own names don't say.
        others.set(
          el,
          new Set([
            ...(others.get(el) ?? []),
            ...names,
            ...(turned?.has(el) ? setOn(of, change, el) : []),
          ])
        );
      }
    }
    return { declared, others };
  };

  /**
   * A keep's check: each change with the elements it moves, and what each
   * computes with every change of the keep on it as it will be written,
   * those of its other elements (`beside`) too; the longhands beside each
   * step as its gate read them, else read now, but those another element's
   * change sets there, which its own check reads. As steps a slicer cuts
   * apart; an element that leaves the page meanwhile shows nothing to
   * check, and `whole` is false for it.
   */
  const checkOfSteps = function* (
    one: Chosen,
    { ask, changes }: Pick<TuneKeptMessage, "ask" | "changes">,
    beside: readonly KeptBeside[]
  ): Steps<{ check: KeptCheck; named: Named; whole: boolean }> {
    const doubt = { why: null as string | null };
    const { declared, others } = yield* keepDeclaredSteps(
      { changes, one },
      beside,
      doubt
    );
    yield;
    // What the keep's classes move by their names, every change's at once, past what it declares.
    // As the drawing that stands read it, where the keep is that drawing's.
    const drawnOf = held.get(one.id)?.changes;
    const named =
      (JSON.stringify(drawnOf) === JSON.stringify(changes)
        ? drawnNamed.get(one.id)
        : null) ?? (yield* namedSteps(turnedBy(one, changes), declared));
    for (const [el, { declarations }] of named) {
      declared.set(el, [...(declared.get(el) ?? []), ...declarations]);
    }
    const lines: Lines = new Map();
    const made: KeptCheck["changes"] = [];
    let whole = true;
    for (const [at, change] of changes.entries()) {
      yield;
      const on = checkedOn(one, change, at, named);
      const els = [...on.keys()];
      const values = yield* keptValuesSteps(els, on, declared);
      const atRest =
        one.gates.get(changeKeyOf(partAtOf(one, change), change))?.besides ??
        new Map<Element, [string, string][]>();
      const besides = new Map(
        [
          ...atRest,
          ...(yield* besidesSteps(
            one,
            change,
            els.filter((el) => !atRest.has(el))
          )),
        ].map(([el, stood]) => [
          el,
          stood.filter(([name]) => !others.get(el)?.has(name)),
        ])
      );
      const entry = yield* keptEntrySteps(
        one,
        change,
        changes,
        { besides, values },
        lines
      );
      whole &&= entry.gone === 0;
      made.push(entry);
    }
    return {
      whole,
      check: {
        ask,
        id: one.id,
        flow: flowIn(one),
        kept: changes,
        root: one.root,
        modules: one.traced?.modules,
        texts: { ...one.traced?.read?.texts },
        undecided: doubt.why,
        changes: made,
      },
      named,
    };
  };

  /** One change of a keep's check: each element it moves by its place among its line's, so a page the write reloads (Astro's, a server's) is read on the elements it moved, not on every element its line draws; with what it computes (`values`) and what stands beside the write there (`besides`). */
  const keptEntrySteps = function* (
    one: Chosen,
    change: TuneChange,
    changes: readonly TuneChange[],
    {
      besides,
      values,
    }: {
      besides: ReadonlyMap<Element, [string, string][]>;
      values: ReadonlyMap<Element, [string, string][]>;
    },
    lines: Lines
  ): Steps<KeptChange> {
    const p = partAtOf(one, change);
    const { beaten, covers, kind } = keptOffer(one, p, change);
    const rules = writtenRules(one, p, change);
    const inherits = setLonghands(change).every(inheritsLonghand);
    const stateIn = stateNow(one, p, change);
    const written =
      kind === "agent" ? undefined : writtenText(one, p, change, changes);
    const bearsAt = bearerUp(one, p, change, written);
    /** What stands beside the write on an element. */
    const standsOf = (el: Element) => {
      const beside = besides.get(el);
      return beside ? { besides: beside } : {};
    };
    /** What the check holds of an element beside its place and its values: what stands beside the write there, its state, where the write's text stands, what its stamp found it by, and where it stands in the rule written. */
    const heldOf = (el: Element) => ({
      ...standsOf(el),
      ...stateIn(el),
      ...bearsAt(el),
      ...(deps.asWritten ? { named: stampedBy(el) } : {}),
      ...(rules.length > 0 ? holderIn(el, rules, inherits) : {}),
    });
    const each: KeptOn[] = [];
    const els: KeptEl[] = [];
    for (const [el, computed] of values) {
      yield;
      if (!isShown(el)) {
        continue;
      }
      const key = lineKeyOf(el, one.root) ?? "";
      const tag = el.localName;
      each.push({
        key,
        tag,
        ...heldOf(el),
        at: (yield* drawnBySteps(lines, key, one.root, tag)).indexOf(el),
        values: computed,
      });
      els.push({ el, frames: null, path: pathOf(el), tag });
    }
    const write =
      kind === "agent"
        ? null
        : failedKey(
            one,
            change,
            isRemoveStep(change.step) ? "remove" : "change"
          );
    const entry = {
      beaten,
      change,
      covers,
      each,
      gone: values.size - each.length,
      sets: setNames(one, change),
      ...(write ? { write } : {}),
      ...(written ? { written } : {}),
    };
    keptEls.set(entry, els);
    return entry;
  };

  /** A keep answered unchecked: this page holds no element of the pick's to read, which proves the write neither way. */
  const answerUnread = (
    id: string,
    changes: readonly TuneChange[],
    ask: number,
    why: "anew" | "left"
  ): void => {
    undraw(id);
    checkOver(ask);
    deps.post(TUNE_CHECKED, {
      ask,
      id,
      held: changes.map((change) => ({
        change,
        held: null,
        missed: 0,
        unread: why,
      })),
      unseen: false,
    } satisfies TuneChecked);
  };

  /**
   * Whether the chosen element is on the page, taken again where the page
   * has replaced it since it was drawn on (an update landing as Keep is
   * pressed), whom its changes move then found again with it. One an update
   * has taken out and not drawn anew yet is waited for as long as an update
   * takes to settle: the agent's part of a keep comes as the page draws
   * what Tune's part wrote.
   */
  const takenAgain = async (one: Chosen): Promise<boolean> => {
    const until = Date.now() + KEPT_SETTLE_MS;
    let now = standingOf(one);
    while (!now && Date.now() < until) {
      await waited(KEPT_READ_MS);
      // One the update drew at another line is known there once it is followed.
      await follow(one);
      now = standingOf(one);
    }
    if (!now) {
      // Which line draws each may still be being read off React: known only once it has been.
      await placesRead(queried(CSS.escape(one.el.localName)));
      now = standingOf(one);
    }
    if (chosen.get(one.id) !== one) {
      // Its document went meanwhile, and what was read of it.
      return false;
    }
    if (now && now !== one.el) {
      standsAs(one, now);
    }
    return now !== null;
  };

  /** A keep's changes on its other elements, whom each moves found; none of one this page doesn't hold now. */
  const besideGated = async (
    beside: TuneKeptMessage["beside"]
  ): Promise<KeptBeside[]> => {
    const out: KeptBeside[] = [];
    for (const { changes, id } of beside) {
      const one = chosen.get(id);
      if (one && !isAway(one)) {
        await gatesOf(one, changes);
        out.push({ changes, one });
      }
    }
    return out;
  };

  /** Each file `changes` are written in as one still to be written: when it was before says nothing of this keep ({@link writtenAt}). */
  const writeDue = (one: Chosen, changes: readonly TuneChange[]): void => {
    for (const change of changes) {
      const p = partAtOf(one, change);
      for (const file of writtenText(one, p, change, changes)?.files ?? []) {
        writtenAt.delete(file);
      }
    }
  };

  /** Whether an update the server began a moment ago is still on its way: the page may draw its code before it is said to have landed. One that never lands is waited for no longer than a write's is. */
  const updateOnWay = (): boolean => updates.due(Date.now() - KEPT_WAIT_MS);

  /**
   * The check of a keep's changes, read off the gates of the element they
   * are of and of those beside it, till one read has them whole; null once
   * none stands for the element. It holds each element by its line and the
   * text that line is of, so both are read of one text: an update that
   * draws the page while it is made has it made again, and one made across
   * updates that didn't stop is known as that ({@link ofTwoTexts}). Keep
   * pressed as an
   * edit's update landed had the new line of the old text, where no tag
   * stood, and a right write was said to have left the page.
   */
  const checkRead = async (
    one: Chosen,
    { ask, beside, changes }: TuneKeptMessage
  ): Promise<{ check: KeptCheck; named: Named } | null> => {
    const always = () => true;
    const until = Date.now() + KEPT_SETTLE_MS;
    const followed = async (): Promise<boolean> => {
      while (updateOnWay() && Date.now() < until) {
        await waited(KEPT_READ_MS);
      }
      await follow(one);
      if (reachedLate.has(one.id)) {
        gatesGone(one);
      }
      return await takenAgain(one);
    };
    while (await followed()) {
      const { gates } = one;
      const { turns } = updates;
      const line = lineKeyOf(one.el, "");
      // Who each change moves, where its drawing hasn't found it yet (kept before it was drawn), and what stands beside it.
      await gatesOf(one, changes);
      const others = await besideGated(beside);
      await frames.settled();
      const made = await sliced(
        checkOfSteps(one, { ask, changes }, others),
        always,
        frames.settled
      );
      if (one.gates !== gates) {
        // Let go while it was read, by an update that landed: with no gate to say what the changes give, the check would hold each element to what it showed before them.
        continue;
      }
      // Vite says when it draws the page; of any other server's update the text says it, asked for anew.
      const isMoved = !viteHeard && (await follow(one)) === "moved";
      const drawnMeanwhile =
        isMoved ||
        updates.turns !== turns ||
        updateOnWay() ||
        lineKeyOf(one.el, "") !== line;
      if (drawnMeanwhile && Date.now() < until) {
        continue;
      }
      if (made && isShown(one.el) && (made.whole || Date.now() > until)) {
        if (drawnMeanwhile) {
          ofTwoTexts.add(made.check);
        }
        return made;
      }
      // One of them replaced while it was read (WebKit lands an update between two slices): who the changes move is found again.
      gatesGone(one);
    }
    return null;
  };

  /** What a keep's check reads, made as Keep is pressed, before a file it writes can land, with what its classes move by their names; null where this page holds no element of the pick's, the keep answered so. */
  const checkMade = async (
    said: TuneKeptMessage
  ): Promise<{ check: KeptCheck; named: Named } | null> => {
    const { ask, by, changes, id, since } = said;
    const beside = said.beside.map((each) => each.id);
    const one = chosen.get(id);
    if (!one || isAway(one)) {
      // Chosen on a page a reload has since drawn anew (one served as written reloads for the keep's write before the agent's part reaches it).
      answerUnread(id, changes, ask, "anew");
      return null;
    }
    writeDue(one, changes);
    // What the page puts in from here on: the update that carries the write may draw the element's line anew beside the old drawing, which is never read.
    checking.set(ask, {
      again: false,
      beside,
      by,
      id,
      release: holdDrawn(documents()),
      since,
    });
    const made = await checkRead(one, said);
    if (!made) {
      answerUnread(id, changes, ask, chosen.get(id) === one ? "left" : "anew");
      return null;
    }
    Object.assign(checking.get(ask) ?? {}, { check: made.check });
    for (const each of beside) {
      if (held.has(each) && reachedLate.has(each)) {
        reachAgain(each);
      }
    }
    return made;
  };

  /** Whether a check is under way for a keep said again: this page's own, or the one the page before it left, gone on with once this one has loaded. */
  const goesOn = ({ ask, id, since }: TuneKeptMessage): boolean => {
    if (checking.get(ask)?.since === since) {
      return true;
    }
    const owed = owedBefore.get(ask);
    owedBefore.delete(ask);
    if (owed?.since !== since) {
      return false;
    }
    checking.set(ask, { ...owed, id, release: holdDrawn(documents()) });
    whenLoaded(window, () => awaitWrite(owed, true));
    return true;
  };

  /**
   * The written changes' files reaching the page: each element read, their
   * drawing off, once the update lands, and the drawing let go once the
   * check answers ({@link landing}). Changes handed to the
   * agent wait for its edits: every update that lands is read, and the
   * check answers once every element carries them, or when the agent's
   * wait runs out.
   */
  const kept = async (said: TuneKeptMessage): Promise<void> => {
    const { ask, by, changes, id, since } = said;
    if (goesOn(said)) {
      return;
    }
    clearGlide();
    const made = await checkMade(said);
    if (!made) {
      return;
    }
    const { check, named } = made;
    const one = chosen.get(id);
    if (one && by === "agent") {
      await landNone(one, changes);
    } else if (one) {
      drawLanding(one, changes, ask, named);
    }
    undraw(id);
    if (one) {
      setOver(one, []);
    }
    deps.post(TUNE_CHECKING, { ask } satisfies TuneChecking);
    awaitWrite({ again: false, by, check, since }, false);
  };

  /** `owed`'s check read till it answers: on the page it was made on, or on one `loaded` in its place, whose files came with the load. */
  const awaitWrite = ({ by, check, since }: Owed, loaded: boolean): void => {
    const { ask } = check;
    const agent = by === "agent";
    let starts: ReturnType<typeof setTimeout> | undefined;
    let ends: ReturnType<typeof setTimeout> | undefined;
    /** Whether the elements are being read, again and again, till one read answers. */
    let reading = false;
    let done = false;
    const live = () => !done;
    /** The check read no more here, every wait of it let go. */
    const stop = () => {
      done = true;
      clearTimeout(starts);
      clearTimeout(ends);
      landed.delete(heard);
    };
    /** The check answered once. */
    const answer = (post: () => void) => {
      if (!done) {
        stop();
        post();
      }
    };
    /** A read that throws answers as a keep that fails does (`kept`'s caller), so no check stays unanswered. */
    const unread = () => answer(() => answered(check, [], true));
    /** An update the server began since the keep, still on its way (a component's module behind its stylesheet's): nothing read meanwhile counts for a write. */
    const updateDue = () => !agent && updates.due(since);
    const asked = Date.now();
    /** How long a write's update is waited for before a miss: on a page loaded since, none, as its files came with it. */
    const wait = loaded ? 0 : KEPT_WAIT_MS;
    let readFrom = asked;
    function begin() {
      if (!reading) {
        reading = true;
        readTillAnswered().catch(unread);
      }
    }
    function heard() {
      readFrom = Date.now();
      begin();
    }
    /** The elements read again while updates land: answered once each carries the change, or once the wait is over on a page that has every write. */
    async function readTillAnswered() {
      while (reading && live()) {
        await waited(KEPT_READ_MS);
        if (live() && !updateDue()) {
          await readLanded();
        }
      }
    }
    /** Whether the wait is over: no update heard for as long as the last one takes to settle. An element gone from the page may be drawn again by the update still on its way (a lazy part, a route): read till then. */
    const over = () =>
      !updateDue() &&
      Date.now() - readFrom > KEPT_SETTLE_MS &&
      (agent || Date.now() - asked > wait);
    // What was heard may be another part's update, the write's own still to come: a change the page hasn't the write of waits for it till the deadline, as an old drawing its update takes out does.
    const awaits = (now: KeptRead[]) =>
      now.some((each) => each.settling || each.unread === "late");
    /** The keep's drawing let go once the page has every write: what it shows is its own from here on, and read as it stands. */
    async function landingDone() {
      if (
        landing.has(ask) &&
        (await sliced(hereSteps(check), live, frames.settled))
      ) {
        landingOver([ask]);
      }
    }
    async function readLanded() {
      await followCheck(check);
      await landingDone();
      // An old drawing still standing a whole wait after the update last heard is the page's own, for an agent's edit.
      const settled = agent && Date.now() - readFrom > KEPT_WAIT_MS;
      const first = await checkKept(check, { settled, whole: false }, live);
      if (first?.every((each) => each.held === true)) {
        answer(() => answerRead(check, first));
        return;
      }
      if (!(first && over())) {
        return;
      }
      if (awaits(first)) {
        await loadedWithout();
        return;
      }
      if (agent) {
        // An agent's edit lands in several updates: this one didn't carry it yet, so the next is read.
        reading = false;
        return;
      }
      const now = await checkKept(check, { settled, whole: true }, live);
      if (now && !awaits(now) && over()) {
        answer(() => answerRead(check, now));
      }
    }
    /** Whether the page's own stylesheets are still to be fetched again for the write: one nothing updates may have linked one a watcher rebuilt after it loaded (a Tailwind CLI's output). */
    let sheets = loaded && deps.asWritten;
    /**
     * What a page loaded since the keep does while it hasn't Tune's write: it was sent before
     * its server took it (Django's reloader looks each second), or its dev
     * server said so before the page could hear. Its sheets are fetched
     * again, then the page loads once more; past that, an update may bring
     * it till the deadline, and one nothing updates is read for good.
     */
    async function loadedWithout() {
      if (!loaded || agent) {
        return;
      }
      if (sheets) {
        sheets = false;
        await sheetsAgain().catch(() => undefined);
        readFrom = Date.now();
      } else if (!checking.get(ask)?.again) {
        for (const each of checking.values()) {
          each.again = true;
        }
        stop();
        location.reload();
      } else if (deps.asWritten) {
        await readLast();
      }
    }
    /** The check answered at its deadline: each write unchecked where an update is still on its way, or landed as it was read; else from the page as it reads then, an old drawing still standing read as the page's own. */
    async function readLast() {
      const from = readFrom;
      const now = updateDue()
        ? null
        : await checkKept(check, { settled: true, whole: true }, live);
      const read = now ?? check.changes.map(({ change }) => lateRead(change));
      answer(() =>
        answerRead(
          check,
          read.map((each) =>
            each.held === false && readFrom !== from
              ? lateRead(each.change)
              : each
          )
        )
      );
    }
    if (loaded) {
      starts = setTimeout(heard, KEPT_RELOAD_MS);
    } else if (!agent) {
      // No update heard by the wait's end (a dev server whose updates the page can't hear, Next's in place): read all the same.
      starts = setTimeout(begin, KEPT_WAIT_MS);
    }
    // A check answers by its deadline whatever the page does meanwhile (updates landing one after another keep the reads above waiting).
    ends = setTimeout(
      () => {
        readLast().catch(unread);
      },
      agent ? AGENT_WAIT_MS - (asked - since) : KEPT_ANSWER_MS
    );
    landed.add(heard);
    // The write's update landed before its word reached the page: read it now.
    if (!loaded && lastLanded >= since) {
      heard();
    }
  };

  /** The checks of the keep that began at `since`, once what it wrote is known: one that wrote nothing is drawn no more ({@link landing}), and what the others wrote is told apart from an earlier keep's still checked ({@link partChecks}). */
  const checksPart = (
    since: number,
    unwritten: TuneWrittenMessage["unwritten"]
  ): void => {
    const not = new Map(
      unwritten.map(({ ask, changes }) => [
        ask,
        new Set(changes.map((change) => JSON.stringify(change))),
      ])
    );
    const all = [...checking.values()].filter(({ by }) => by === "tune");
    for (const { check, since: began } of all) {
      if (!check || began !== since) {
        continue;
      }
      const made = check.changes.filter(
        ({ change }) => !not.get(check.ask)?.has(JSON.stringify(change))
      );
      if (made.length === 0) {
        landingOver([check.ask]);
      }
      for (const { check: before, since: was } of all) {
        if (before && was < since) {
          partChecks(before.changes, made);
        }
      }
    }
  };

  /** The last writes the page was told of ({@link TuneWrittenMessage}). */
  let wroteLast: WriteSpan | null = null;
  /** A frame that loaded as they were made loaded once more ({@link loadedThrough}): it may show a file as it was, with nothing to tell it. */
  const freshen = (view: Window): void => {
    if (
      wroteLast &&
      view.location.protocol.startsWith("http") &&
      loadedThrough(view, wroteLast)
    ) {
      view.location.reload();
    }
  };

  /* Picking -------------------------------------------------------------- */

  /** The innermost element holding both `a` and `b` (one, where it holds the other): what a press that went down on one and up on the other pressed, as a click's target is. */
  const commonOf = (a: Element, b: Element): Element => {
    for (let at: Element | null = a; at; at = at.parentElement) {
      if (at.contains(b)) {
        return at;
      }
    }
    return b;
  };

  /** The press a pointer began on the page while picking: where, on what. */
  let pressed: {
    id: number;
    target: Element;
    x: number;
    y: number;
  } | null = null;
  /** The last press that chose, for a second one in its place: what a click's count is to it. */
  let lastPress: { at: number; count: number; x: number; y: number } | null =
    null;

  /**
   * Every press of the page while picking is Tune's: the page's own
   * handlers hear none of it. One choose path for mouse, pen and touch: a
   * pointer let go where it went down (within {@link PRESS_SLOP}) chooses
   * what both ends stand in. Pointer events reach a disabled control
   * (`<button disabled>`) as they do any other, where a browser sends it no
   * click, so it and the group it fills are chosen as any element is. A
   * press let go again in its place within {@link PRESS_AGAIN_MS} counts
   * as a click's second (one rung inward).
   */
  const onPress = (event: MouseEvent) => {
    if (!picking || event.button !== 0) {
      return;
    }
    const target = isA(event.target, "Element") ? event.target : null;
    const down = event.type === "pointerup" ? pressed : null;
    if (event.type === "pointerup") {
      pressed = null;
    }
    if (!target || deps.own(target)) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    if (!isA(event, "PointerEvent")) {
      return;
    }
    if (event.type === "pointerdown") {
      pressed = {
        id: event.pointerId,
        target,
        x: event.clientX,
        y: event.clientY,
      };
    } else if (down) {
      pressedUp(down, event, target);
    }
  };

  /** A pointer let go on `target` after going down at `down`: where both ends stand chosen, a second press in its place one rung inward; nothing where it moved away or is another pointer. */
  const pressedUp = (
    down: NonNullable<typeof pressed>,
    event: PointerEvent,
    target: Element
  ) => {
    const { clientX: x, clientY: y } = event;
    if (
      down.id !== event.pointerId ||
      Math.hypot(x - down.x, y - down.y) > PRESS_SLOP
    ) {
      return;
    }
    const again =
      lastPress !== null &&
      event.timeStamp - lastPress.at < PRESS_AGAIN_MS &&
      Math.hypot(x - lastPress.x, y - lastPress.y) <= PRESS_SLOP;
    const count = again && lastPress ? lastPress.count + 1 : 1;
    lastPress = { at: event.timeStamp, count, x, y };
    const ladder = ladderOf(commonOf(down.target, target));
    if (ladder.length > 0) {
      const { ctrlKey, metaKey } = event;
      choose(
        ladder,
        pickRung(ladder, last?.el ?? null, { ctrlKey, metaKey, detail: count }),
        0
      );
    }
  };
  /** A selection the keys or a long press would start, stopped while Tune picks: its presses are taken already ({@link onPress}). */
  const onSelectStart = (event: Event) => {
    if (picking) {
      event.preventDefault();
    }
  };
  const onCancel = (event: PointerEvent) => {
    if (pressed?.id === event.pointerId) {
      pressed = null;
    }
  };

  /* Marks ---------------------------------------------------------------- */

  /** The element marked now: grips name it to the panel. */
  let markedId: string | null = null;
  const marks = tuneMarks(deps.shadow, (action) => {
    if (markedId) {
      deps.post(TUNE_GRIP, { id: markedId, ...action } satisfies TuneGripped);
    }
  });
  let lastHoverTarget: Element | null = null;
  let deepSelect = false;
  const updateHover = (target: Element | null) => {
    const ladder = target && !deps.own(target) ? ladderOf(target) : [];
    const rung = deepSelect ? 0 : meantRung(ladder);
    const el = ladder[rung] ?? null;
    marks.hover(el);
  };
  const onMove = (event: PointerEvent) => {
    if (!picking) {
      return;
    }
    const target = isA(event.target, "Element") ? event.target : null;
    const nextDeep = event.metaKey || event.ctrlKey;
    if (target === lastHoverTarget && nextDeep === deepSelect) {
      return;
    }
    lastHoverTarget = target;
    deepSelect = nextDeep;
    updateHover(target);
  };
  const onModifier = (event: KeyboardEvent) => {
    if (!picking || (event.key !== "Meta" && event.key !== "Control")) {
      return;
    }
    const nextDeep = event.metaKey || event.ctrlKey;
    if (nextDeep !== deepSelect) {
      deepSelect = nextDeep;
      updateHover(lastHoverTarget);
    }
  };
  const onBlur = () => {
    if (deepSelect) {
      deepSelect = false;
      if (picking) {
        updateHover(lastHoverTarget);
      }
    }
  };
  const onLeave = () => {
    lastHoverTarget = null;
    marks.hover(null);
  };

  const heardDocs = new WeakSet<Document>();
  /**
   * The person heard in `view`: this window, and each same-origin frame's
   * (page.ts hands every one as it comes), whose presses, pointer and keys
   * never reach this window's listeners. Its sheets' updates are heard
   * there too, and the marks hear it.
   */
  const hear = (view: Window) => {
    const doc = view.document;
    if (heardDocs.has(doc)) {
      return;
    }
    heardDocs.add(doc);
    for (const type of [
      "pointerdown",
      "mousedown",
      "pointerup",
      "mouseup",
      "click",
    ] as const) {
      view.addEventListener(type, onPress as EventListener, { capture: true });
    }
    // No text selected while Tune picks: a press is taken above, and keys or a long press start no selection.
    view.addEventListener("selectstart", onSelectStart, { capture: true });
    view.addEventListener("pointercancel", onCancel as EventListener, {
      capture: true,
      passive: true,
    });
    view.addEventListener("pointermove", onMove as EventListener, {
      capture: true,
      passive: true,
    });
    for (const type of ["keydown", "keyup"] as const) {
      view.addEventListener(type, onModifier as EventListener, {
        capture: true,
        passive: true,
      });
    }
    view.addEventListener("blur", onBlur);
    doc.documentElement.addEventListener("pointerleave", onLeave);
    new MutationWatch((records) => {
      const added = records.flatMap((record) => [...record.addedNodes]);
      if (
        added.some(
          (node) => isA(node, "Element") && !node.localName.startsWith("cawco-")
        )
      ) {
        mounts.count += 1;
      }
      hearTaken();
      hearReplaced(added);
    }).observe(doc.documentElement, { childList: true, subtree: true });
    classesHeard.observe(doc.documentElement, {
      attributes: true,
      attributeFilter: ["class"],
      attributeOldValue: true,
      subtree: true,
    });
    hearSheets(view);
    marks.hear(view);
    if (picking) {
      armIn(doc);
    }
    if (view !== window) {
      // What it drew before it was heard is put in now.
      mounts.count += 1;
      hearReplaced([doc.documentElement]);
      whenGone(view, () => letGoOf(doc));
      whenLoaded(view, () => freshen(view));
    }
  };
  hear(window);
  // The page itself goes: what stands for each element chosen on it is found on the one that loads in its place, by the id the panel holds it by. One it never asked for since it loaded itself is asked for by no one.
  whenGone(window, () => {
    keepLeft(
      [...chosen.values()]
        .filter((one) => !isAway(one) || inUse(one))
        .map((one) => leftOf(one, one.stood.frames ?? framePaths(one.el)))
    );
    keepOwed([
      ...owedBefore.values(),
      ...[...checking.values()].flatMap(({ again, by, check, since }) =>
        check ? [{ again, by, check, since }] : []
      ),
    ]);
  });
  for (const one of takeLeft()) {
    chosen.set(one.id, leftBehind(one));
  }

  /** The chosen element `mark.id` marked, its reach the outline's; none for a null id or one the page no longer holds. */
  const markChosen = (said: TuneMark) => {
    const one = said.id ? chosen.get(said.id) : undefined;
    markedId = one ? one.id : null;
    if (one && !setByHeard.has(one.el)) {
      hearSetBy(one.el);
    }
    if (!one || isAway(one)) {
      marks.mark(null);
      return;
    }
    const { outline } = said;
    let reach: Element[] = [];
    if (outline) {
      const p = partAtOf(one, { ...outline, step: "" });
      reach = p >= 0 ? reachOf(one, p, outline.scope, outline.source) : [];
    }
    marks.mark({
      el: one.el,
      name: nameOf(one.el),
      tag: said.tag,
      scope: said.scope,
      grips: said.grips,
      reach,
    });
  };

  /** Element `id` read again, or the rung beside it: where the page drew it anew (a kept change's update), the element its line draws at its place. */
  const reselect = async (
    id: string,
    ask: number,
    step?: "parent" | "child"
  ): Promise<void> => {
    const refused = (why: string) =>
      deps.post(TUNE_SELECTED, { ask, refusal: refusalOf("no-element", why) });
    const one = chosen.get(id);
    if (!one) {
      refused(words.noElement(id));
      return;
    }
    const before = reads;
    const how = await follow(one);
    if (before !== reads) {
      // A press came first.
      return;
    }
    if (how === "lost") {
      lose(one);
      return;
    }
    const el = standingOf(one);
    if (!el) {
      refused(leftWords(one));
      return;
    }
    const { ladder, rung } = ladderAt(el, one.ladder, one.rung);
    if (step === "parent" && rung < ladder.length - 1) {
      choose(ladder, rung + 1, ask);
    } else if (step === "child" && rung > 0) {
      choose(ladder, rung - 1, ask);
    } else {
      choose(ladder, rung, ask);
    }
  };

  return {
    hear,
    /** A click on the page chooses an element, or presses it again; on, every document's probe sheet is built away from any pick, off, put away (tune-cascade.ts `disarm`). */
    pick: (on: boolean) => {
      picking = on;
      if (on) {
        // Every probe sheet, each document's and its shadow roots', then the selection's marks drawn once unseen (tune-marks.ts
        // `warm`), away from any pick: a build's style read after the warm-up's marks would pay their first style itself. Once the frame that
        // takes the sheets in is drawn, which Firefox pays by the page's elements whatever a sheet holds (23 ms for an empty one with 14,500 of
        // them, 0.4 with 2,500): the marks' own style, reads and paint stood in that frame too.
        Promise.all(documents().map(armIn))
          .then(nextFrame)
          .then(() => {
            if (picking) {
              marks.warm();
            }
          });
      } else {
        lastHoverTarget = null;
        deepSelect = false;
        marks.hover(null);
        if (held.size === 0) {
          cascade.disarm();
        }
      }
    },
    /** The element at a point of the viewport, chosen; or a chosen one read again. */
    select: (said: TuneSelect) => {
      if ("id" in said) {
        reselect(said.id, said.ask, said.step).catch(() => undefined);
        return;
      }
      const { x, y, ask } = said;
      const el = elementAt(x, y);
      if (el) {
        const ladder = ladderOf(el);
        choose(ladder, meantRung(ladder), ask);
      } else {
        deps.post(TUNE_SELECTED, {
          ask,
          refusal: refusalOf("no-element", words.noElement(`${x}, ${y}`)),
        });
      }
    },
    mark: (said: TuneMark) => {
      markChosen(said);
    },
    preview: ({ ask, changes, id, set }: TunePreview) => {
      const one = chosen.get(id);
      if (one) {
        setOver(one, changes, set);
      }
      if (one && reachedLate.has(id) && !waiting.has(id)) {
        gatesGone(one);
      }
      preview(id, { again: false, ask, changes });
    },
    /** A chosen element's drawing taken away, or every element's; and all that was read of one the panel holds no more (`gone`). */
    clear: ({ gone, id }: TuneClear) => {
      if (gone && id !== null) {
        handDrawing(id);
      }
      const ids = id === null ? [...held.keys()] : [id];
      const affected = ids.flatMap((one) => [
        ...(held.get(one)?.drawn.keys() ?? []),
      ]);
      if (affected.length > 0) {
        glide(new Set(affected));
      }
      for (const one of ids) {
        undraw(one);
      }
      for (const one of id === null ? chosen.values() : []) {
        setOver(one, []);
      }
      if (gone && id !== null) {
        released.add(id);
        dropReleased();
      }
    },
    kept: (said: TuneKeptMessage) => {
      const { ask, id } = said;
      kept(said).catch(() => {
        checkOver(ask);
        landingOver([ask]);
        deps.post(TUNE_CHECKED, { ask, id, held: [], unseen: true });
      });
    },
    /**
     * A keep's writes are in the files, each written when it says
     * ({@link checksPart}). A page that got
     * its files before them, and nothing brings them to, loads again: one
     * whose server sends a file of the project's as it is, or one that
     * loaded as they were written ({@link loadedThrough}) and owes no check
     * of them that would find so.
     */
    written: ({ since, until, unwritten, wrote }: TuneWrittenMessage) => {
      checksPart(since, unwritten);
      for (const { at, file } of wrote) {
        writtenAt.set(file, at);
      }
      if (wrote.length === 0) {
        return;
      }
      wroteLast = { since, until };
      const answers = [...checking.values()].some(
        (each) => each.check && each.since === since
      );
      if (
        performance.timeOrigin < until &&
        (deps.asWritten || (!answers && loadedThrough(window, wroteLast)))
      ) {
        location.reload();
        return;
      }
      for (const { defaultView: view } of documents()) {
        if (view && view !== window) {
          whenLoaded(view, () => freshen(view));
        }
      }
    },
  };
}
