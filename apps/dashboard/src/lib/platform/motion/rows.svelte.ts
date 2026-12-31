import { type Attachment, createAttachmentKey } from "svelte/attachments";
import {
  deliverWithRoot,
  type FrameObserver,
  frameObserver,
} from "#lib/platform/frame-observer.js";
import { whenIdle } from "#lib/platform/idle-build.svelte.js";
import { watchRendered } from "#lib/platform/rendered.js";
import { hearCssFolds } from "./css-folds";
import { dur, ease, glide, motionOk } from "./curves.svelte";
import { standInStep } from "./in-step.svelte";
import { movesNothing, outOfFlowIn, sizingChanges } from "./sizing";
import { styleRan } from "./style-ran";

/** The `data-*` names the page's styles select on, and the sheets they were read from. */
let styled: { sheets: number; names: Set<string> } | undefined;

/**
 * The page's sheets are read for `styledData` while it is idle, once a
 * container is there to need them. Read by the first row to leave, every
 * rule of every sheet was walked in that change's task: 40ms at 4x CPU in
 * Chromium, in the tap that first opened the phone's sidebar, and in no
 * open after it (sidebar-lab cprof, one tab).
 */
let stylesAsked = false;
function readStylesAhead(): void {
  if (!stylesAsked) {
    stylesAsked = true;
    whenIdle(styledData);
  }
}

/** Each `data-*` name a selector reads (`[data-state=open]`, `[data-slot]`). */
const SELECTED = /\[\s*(data-[\w-]+)/gu;

/**
 * The `data-*` attributes some style selects on: what an element is drawn
 * by, as against what code finds it by. Read from the page's sheets once
 * for each set of them (a route's sheet arriving adds one).
 */
function styledData(): Set<string> {
  const sheets = document.styleSheets;
  if (styled?.sheets === sheets.length) {
    return styled.names;
  }
  const names = new Set<string>();
  const read = (rules: CSSRuleList) => {
    for (const rule of rules) {
      if (rule instanceof CSSStyleRule) {
        for (const [, name] of rule.selectorText.matchAll(SELECTED)) {
          names.add(name);
        }
      }
      // @media, @layer, @supports, @container, and nested style rules.
      if (rule instanceof CSSGroupingRule) {
        read(rule.cssRules);
      }
    }
  };
  for (const sheet of sheets) {
    // Another origin's sheet (an extension's) is not the page's, and its
    // rules are closed to it: reading them throws.
    if (!sheet.href || new URL(sheet.href).origin === location.origin) {
      read(sheet.cssRules);
    }
  }
  styled = { sheets: sheets.length, names };
  return names;
}

/**
 * What names an element to a lookup or a reader, never to its look: an id
 * and what points at one, a form name, an accessible name or description.
 */
const NAMING = new Set([
  "id",
  "name",
  "for",
  "form",
  "headers",
  "title",
  "alt",
  "aria-label",
  "aria-labelledby",
  "aria-describedby",
  "aria-description",
  "aria-details",
  "aria-controls",
  "aria-owns",
  "aria-activedescendant",
  "aria-errormessage",
  "aria-flowto",
  "aria-keyshortcuts",
  "aria-roledescription",
]);

/** The list's own names for a row: its key, its flight and its arrival, its shared element. */
const ROW_KEYS = new Set([
  "data-key",
  "data-flip",
  "data-flip-held",
  "data-flip-in",
  "data-share",
]);

/**
 * A copy of a row is a picture of it and nobody's row: it keeps what draws
 * it (its classes, its style and the `data-*` states the styles select on)
 * and loses every name (NAMING, the list's keys, and every `data-*`
 * attribute no style reads: `data-row-name`, `data-artifact`, a block's id).
 * A lookup by name, in the app or in a spec, finds the real row alone, never
 * a copy still closing where it stood. Hidden from readers and inert.
 */
function anonymous(copy: HTMLElement): void {
  const drawn = styledData();
  for (const node of [copy, ...copy.querySelectorAll("*")]) {
    for (const { name } of [...node.attributes]) {
      if (
        NAMING.has(name) ||
        ROW_KEYS.has(name) ||
        (name.startsWith("data-") && !drawn.has(name))
      ) {
        node.removeAttribute(name);
      }
    }
  }
  copy.setAttribute("aria-hidden", "true");
  copy.inert = true;
}

/**
 * Every other list moves the same way when what it shows changes, whatever
 * changed it: a machine coming back, a badge a deploy raises, a count, a
 * toggle, a re-sort. Attach to the container, `{...reflow()}`, and mark
 * what travels with `data-flip`:
 *
 * - `data-flip` (a row): arriving, it is uncovered top to bottom as it fades
 *   in, while what follows it slides down to make its room; leaving, a copy
 *   of it closes and fades where it stood while what follows slides up into
 *   the space;
 * - `data-flip="pop"` (a chip, a badge, a count): it scales in from
 *   --pop-scale as it fades, and out the same way reversed, while its
 *   neighbours slide aside or together; arriving where they are still
 *   making its room, it pops once they have made it, so it is never drawn
 *   over a neighbour sliding out of its place;
 * - `data-flip="box"` (a card whose edge is drawn): a row too, and when what
 *   is inside it grows or shrinks, its edge travels to the new size; with
 *   "pop" as well (`data-flip="pop box"`, a count's pill) it pops in and out
 *   and its width travels as the count grows a digit.
 * - `data-flip-enter="own"` beside any of these: it arrives with an entrance
 *   of its own, so it is not popped or uncovered here; it still slides, and
 *   still leaves the way its mark says.
 * - Under a skeleton (the kit's SkeletonOf) whose bones still stand, a
 *   row that arrives takes the skeleton's hand-over, its bones fading as it
 *   sharpens where they stood, so it is not uncovered or popped here; the
 *   rest still slides.
 *
 * Layout changes once, in the update that changes the DOM, and everything
 * marked that moved starts, in that same update, on a transform that holds
 * it where it was drawn, then slides home. So nothing is ever painted where
 * it jumped to: a MutationObserver hears the change, and the frame's
 * callbacks read every place it moved (`heard`), once a frame, before the
 * frame is painted. Places are layout boxes
 * (offsets, which transforms never move), each read against its nearest
 * marked ancestor, so a group that slides carries its rows and a row that
 * moves inside it adds only its own step. A box takes its new room in the
 * layout from the first frame and only its edge travels (`edgeOf`), so
 * nothing after it moves except on its own transform. A container inside
 * another with its own `reflow` owns its marks. `data-flip-anchor` marks a
 * box someone else moves (a tree's open group, motion/branch): the
 * marks inside it are read against it, so they travel only for what moves
 * inside it, and it is never slid, uncovered or copied here.
 *
 * Movement eases in-out over --duration-slow (over --duration-base in a batch a
 * tree's closing paces, `atTravel`); entrances ease out over --duration-slow and
 * exits over --duration-base (design.css `data-flip-in`, `data-flip-out`),
 * except that a row's fade, in a batch that paces its moves, runs over its
 * clip's duration (`besideClip`). With reduced motion nothing travels:
 * arrivals and departures only fade.
 */
interface Box {
  h: number;
  w: number;
  x: number;
  y: number;
}

interface Placed extends Box {
  /** Against the container, where a copy of it would stand. */
  cx: number;
  cy: number;
  /** The element it stood in, as it was placed: where a copy of it stands, and the grid it takes its columns from (`copyLooksOf`). */
  parent: HTMLElement | null;
  /** The nearest marked ancestor `x` and `y` are read against, or the container. */
  ref: HTMLElement;
}

interface Move {
  /** The slide, once it has taken over from the hold. */
  animation?: Animation;
  /** It has no transform of its own as the slide began (`transformsOf`): it slides on `transform`. */
  bare: boolean;
  /** Drops the slide's start while a style still holds the element. */
  hold?: () => void;
  /** Its element's own `translate` as the slide began, under the hold and the slide. */
  own: string;
  /** How much of the way it has come at a progress of its timing (`paced`). */
  share?: (progress: number) => number;
  x: number;
  y: number;
}

/**
 * The one frame every move a change sets off starts on, its time on the
 * document timeline, and the pace they travel at. A change's slides, its
 * boxes' edges, its arrivals and departures, and a tree fold (motion/branch)
 * all ask for it in the update that changes the DOM; the first ask opens a
 * batch that starts two frames on (the hold `#slide` explains), and every
 * ask until then joins it. Each animation is created held at its first
 * frame and given this start time, so every edge is on the same frame of
 * the same curve as the edge next to it: a box's edge and the row under it
 * never part by a frame.
 *
 * `now`: the batch carries on from the frame it was asked in, the last one
 * drawn. It runs in the next frame's callbacks with that frame's time as its
 * start, so the next frame already shows it under way, from exactly where
 * the last one left everything. A tree folding (motion/branch `fold`) asks
 * so, and a tree turned back while it opens: its line held where it was
 * drawn, two frames of waiting were two frames of a line standing still
 * mid-stroke. A click sets both off, and Chrome leaves a shift within
 * 500ms of input out of the layout shift score, so the hold the two frames
 * keep for a change that comes on its own (live data) is not needed here.
 * A tree opening from rest still waits: it mounts out of the layout and is
 * shown a task after its click (motion/branch `open`), so building its rows
 * and laying them out are two tasks, each inside a frame.
 *
 * `pace`, how the batch's moves travel. A tree closing asks with `close`
 * (motion/branch `fold`): every move in its batch travels over --duration-base
 * rather than --duration-slow, so closing is quicker than opening and never
 * waits. A tree opening asks with its line's
 * `speed` (px a ms): every move in its batch glides at that speed
 * (curves `glide`), as its line does, so its room's edge, and every row under
 * it, keep step with the line's head and are never outrun by it; on the
 * rows' in-out curve the room had to open in 110–212ms to stay ahead of a
 * line running at an even pace, and at 280ms the head ran up to 29px below
 * its edge. Two trees opening in one batch (the same tree in the rail's
 * Sessions and in its project, open-trees) travel at the first one's speed,
 * the list it was opened in, which asks a task before the other: each line
 * runs at that speed too, so no room falls behind its line. A later tree
 * only makes it faster, as far as its `least`: the speed it needs to open
 * within --duration-slow. A closing and an opening are batches apart, each at
 * its own pace.
 */
interface Pace {
  /** A caller's clock (`reflowOn`): every move travels on it. */
  clock?: { duration: number; easing: string };
  close: boolean;
  speed: number | null;
}

/**
 * A caller's clock for a container's next change (`reflowOn`): where its
 * moves start on the document timeline, how long they take and on what
 * curve.
 */
export interface ReflowClock {
  duration: number;
  easing: string;
  start: number;
}
type Run = (at: number, pace: Pace) => void;
interface Batch {
  pace: Pace;
  runs: Set<Run>;
  /** Its start, when it carries on from the frame it was asked in (`now`). */
  since: number | null;
}
/** The batch still taking asks: the one the current update joins. */
let taking: Batch | null = null;

export function atTravel(
  run: Run,
  ask: { close?: boolean; least?: number; now?: boolean; speed?: number } = {}
): () => void {
  // A tree closing and a tree opening never share a batch: the one asked
  // second opens the next, and every ask after it joins that one.
  const apart =
    taking !== null &&
    ((ask.close === true && taking.pace.speed !== null) ||
      (ask.speed !== undefined && taking.pace.close));
  if (!taking || apart) {
    const open: Batch = {
      runs: new Set(),
      pace: { close: false, speed: null },
      since: null,
    };
    taking = open;
    let frames = 0;
    const tick = () => {
      frames += 1;
      if (frames < (open.since === null ? 2 : 1)) {
        requestAnimationFrame(tick);
        return;
      }
      // From here on it is closed: a later ask opens the next batch.
      if (taking === open) {
        taking = null;
      }
      const at = open.since ?? Number(document.timeline.currentTime);
      for (const go of open.runs) {
        go(at, open.pace);
      }
    };
    requestAnimationFrame(tick);
  }
  const joined = taking;
  if (ask.now && joined.since === null) {
    joined.since = Number(document.timeline.currentTime);
  }
  if (ask.close) {
    joined.pace.close = true;
  }
  if (ask.speed !== undefined) {
    joined.pace.speed = Math.max(
      joined.pace.speed ?? ask.speed,
      ask.least ?? ask.speed
    );
  }
  joined.runs.add(run);
  return () => {
    joined.runs.delete(run);
  };
}

/**
 * A move `distance` px long, from `from` to `to`, at a batch's pace, and
 * how much of the way it has come at a given progress of its timing.
 */
function paced(
  pace: Pace,
  from: Keyframe,
  to: Keyframe,
  distance: number
): {
  frames: Keyframe[];
  share: (progress: number) => number;
  timing: { duration: number; easing: string };
} {
  if (pace.clock) {
    return {
      frames: [from, to],
      share: (progress) => progress,
      timing: pace.clock,
    };
  }
  if (pace.speed && distance > 0) {
    const along = glide(distance, pace.speed);
    return {
      frames: along.frames(from, to),
      share: (progress) => along.covered(progress * along.duration) / distance,
      timing: { duration: Math.max(1, along.duration), easing: "linear" },
    };
  }
  return {
    frames: [from, to],
    share: (progress) => progress,
    timing: pace.close ? closing() : travel(),
  };
}

/** A keyframe as an animation reads it back, without its timing. */
const valuesOf = (frame: ComputedKeyframe): Keyframe => {
  const { offset, easing, composite, computedOffset, ...values } = frame;
  return values;
};

/** An animation's keyframes, each at its place and on its curve, to make it again. */
const framesOf = (animation: Animation): Keyframe[] =>
  (animation.effect instanceof KeyframeEffect
    ? animation.effect.getKeyframes()
    : []
  ).map(({ computedOffset, ...frame }) => ({
    ...frame,
    offset: computedOffset,
  }));

/**
 * An animation held at its first frame until the batch starts, then run
 * from the batch's start. One that is cancelled in the meantime stays
 * cancelled. `distance`: it moves rows (an edge, a width, a box's size, a
 * row's uncovering), that many px, so it takes the batch's pace.
 */
function heldToTravel(animation: Animation, distance?: number): Animation {
  animation.pause();
  atTravel((at, pace) => {
    if (animation.playState !== "paused") {
      return;
    }
    const effect =
      animation.effect instanceof KeyframeEffect ? animation.effect : null;
    if (effect && distance !== undefined && (pace.speed || pace.close)) {
      const [first, ...after] = effect.getKeyframes();
      const move = paced(
        pace,
        valuesOf(first),
        valuesOf(after.at(-1) ?? first),
        distance
      );
      effect.setKeyframes(move.frames);
      effect.updateTiming(move.timing);
    }
    animation.startTime = at;
  });
  return animation;
}

/** An animation put on a caller's clock (`reflowOn`, `reflow`'s `clock`): its timing, from its start. */
function onClock(animation: Animation, clock: ReflowClock): Animation {
  animation.effect?.updateTiming({
    duration: clock.duration,
    easing: clock.easing,
  });
  animation.startTime = clock.start;
  return animation;
}

/** What a row arriving or leaving fades by (design.css `data-flip-in`, `data-flip-out`): in place, or popping. */
type Fade = "fade" | "pop";

/**
 * A row's fade, or its pop, run by the stylesheet (design.css
 * `data-flip-in`, `data-flip-out`) and held at its first frame until its
 * batch starts, when `timed` says what the batch's moves make of it: how
 * long it takes, and how long it waits. `done` once it has run.
 */
function fadeAtTravel(
  element: HTMLElement,
  {
    done,
    state,
    timed,
  }: {
    done: () => void;
    state: { flipIn: Fade } | { flipOut: Fade };
    timed?: (pace: Pace) => { over?: number; wait?: number };
  }
): void {
  Object.assign(element.dataset, state, { flipHeld: "" });
  atTravel((_at, pace) => {
    const { over, wait } = timed?.(pace) ?? {};
    if (over !== undefined) {
      element.style.setProperty("--flip-over", `${over}ms`);
    }
    if (wait) {
      element.style.setProperty("--flip-wait", `${wait}ms`);
    }
    delete element.dataset.flipHeld;
    styleRan(element).then(done);
  });
}

/**
 * How long a row's fade takes beside its clip: in a batch that paces its
 * moves (a tree closing, `closing`; a tree opening at its line's speed,
 * `glide`), the duration that pace gave the clip, so the row is uncovered or
 * closed and faded over one length. In any other batch it keeps its own
 * (arrivals --duration-slow, departures --duration-base). Asked after the
 * clip has its pace.
 */
const besideClip =
  (clip: Animation, distance: number) =>
  (pace: Pace): { over?: number } =>
    pace.close || (pace.speed && distance > 0)
      ? { over: Number(clip.effect?.getTiming().duration) }
      : {};

/** The rows arriving now, each until its fade has run (`arrives`). */
const arriving = new Set<HTMLElement>();

/** A row fades or pops in, and holds nothing of it once it has. */
function arrives(
  element: HTMLElement,
  as: Fade,
  timed?: (pace: Pace) => { over?: number; wait?: number }
): void {
  arriving.add(element);
  fadeAtTravel(element, {
    done: () => arrived(element),
    state: { flipIn: as },
    timed,
  });
}

/** `element` stands as it is: nothing of its arrival is left on it. */
function arrived(element: HTMLElement): void {
  if (!arriving.delete(element)) {
    return;
  }
  delete element.dataset.flipIn;
  delete element.dataset.flipHeld;
  untimed(element);
}

/** No batch's times are left on `element` (`fadeAtTravel`). */
function untimed(element: HTMLElement): void {
  element.style.removeProperty("--flip-over");
  element.style.removeProperty("--flip-wait");
}

/**
 * It stands in a skeleton's content while the skeleton's bones are still
 * drawn: the skeleton hands its place over to it (SkeletonOf).
 */
const handedOver = (element: HTMLElement): boolean => {
  const skeleton = element.closest('[data-slot="skeleton-of"]');
  return (
    skeleton !== null &&
    skeleton.querySelector(":scope > [data-bones-box]") !== null
  );
};

/** It pops (scales in and out) rather than being uncovered like a row. */
const pops = (element: HTMLElement) =>
  (element.dataset.flip ?? "").includes("pop");
/** Its edges travel when it changes size. */
const hasEdges = (element: HTMLElement) =>
  (element.dataset.flip ?? "").includes("box");

/** Marked, and this container's rather than a nested one's. */
const ownedBy = (node: HTMLElement, element: HTMLElement) =>
  element.parentElement?.closest("[data-reflow]") === node;

/** The layout box against the container, or null where it is not laid out in it. */
/**
 * Layout boxes against a container, each offset parent read once: walked
 * from every element in turn, a list's shared ancestors were read again for
 * every row in them, a long task of offsets in the frame a tree opened.
 */
function boxesIn(node: HTMLElement) {
  /** An element's border-box corner in the container, or null outside it. */
  const corners = new Map<HTMLElement, { x: number; y: number } | null>();
  const cornerOf = (at: HTMLElement): { x: number; y: number } | null => {
    const known = corners.get(at);
    if (known !== undefined) {
      return known;
    }
    const parent =
      at.offsetParent instanceof HTMLElement ? at.offsetParent : null;
    let corner: { x: number; y: number } | null = null;
    if (parent === node) {
      corner = { x: at.offsetLeft, y: at.offsetTop };
    } else if (parent) {
      const base = cornerOf(parent);
      corner = base && {
        x: base.x + parent.clientLeft + at.offsetLeft,
        y: base.y + parent.clientTop + at.offsetTop,
      };
    }
    corners.set(at, corner);
    return corner;
  };
  return (element: HTMLElement): Box | null => {
    const corner = cornerOf(element);
    return corner
      ? { ...corner, w: element.offsetWidth, h: element.offsetHeight }
      : null;
  };
}

function referenceIn(node: HTMLElement, element: HTMLElement): HTMLElement {
  let at = element.parentElement;
  while (at && at !== node) {
    if (
      (at.hasAttribute("data-flip") || at.hasAttribute("data-flip-anchor")) &&
      ownedBy(node, at)
    ) {
      return at;
    }
    at = at.parentElement;
  }
  return node;
}

/** A marked element: one a container places (`data-flip`), or reads others against (`data-flip-anchor`). */
const MARKED = "[data-flip], [data-flip-anchor]";

/** A node that is, or holds, a marked element. */
const holdsMarked = (node: Node): boolean =>
  node instanceof Element &&
  (node.matches(MARKED) || node.querySelector(MARKED) !== null);

/**
 * Every fold in flight, and what stands it where it set out from (closed
 * for a row opening, open for one folding shut, the height it was drawn at
 * for a fold from there): the declarations of a script's (motion/fold), the
 * runs of a stylesheet's (motion/css-folds), which are read at their start. A fold moves its box, and everything after it,
 * frame by frame with no change to the DOM, so a container reads every
 * place with each fold inside it stood there (`pastFolds`), from the
 * fold's first frame to its end (`foldLanded`). Its every reading is then
 * of where the change it heard put its rows, the fold's own height in none
 * of them. Read as drawn instead, a change heard mid-fold (the menu that
 * asked closing over an inline ask as it opened) read the room the fold had
 * made since the last reading as a change of its own: the row's edge
 * travelled from the height it had before the fold, its clip shut the
 * half-open ask and uncovered it again, and the ask opened twice.
 */
interface Standing {
  /** Each property and the value it set out from. */
  declared: readonly [string, string][];
  runs: readonly CSSTransition[];
}
const flights = new Map<HTMLElement, Standing>();

/**
 * A fold sets out (motion/fold): `standing`, each property and the value
 * it set out from. A fold turned back while in flight set out where the
 * first one did, and keeps those.
 */
export function foldSetOut(
  node: HTMLElement,
  standing: [string, string][]
): void {
  if (!flights.has(node)) {
    flights.set(node, { declared: standing, runs: [] });
  }
}

/**
 * A fold has landed, or stopped where it stands: every `reflow` around it
 * (`around`, found while it was in the page, or else from where it is) reads
 * its rows where they now stand, the fold's room included.
 */
export function foldLanded(node: HTMLElement, around?: HTMLElement[]): void {
  flights.delete(node);
  reread(around ?? reflowsFrom(node.parentElement));
}

let hearsFolds = false;
/** From the first `reflow` on, each fold a stylesheet runs is one in flight. */
function hearFolds(): void {
  if (!hearsFolds) {
    hearsFolds = true;
    hearCssFolds({
      landed: (node) => foldLanded(node),
      ran: (node, runs) => {
        flights.set(node, { declared: [], runs });
      },
    });
  }
}

/** The folds in flight inside `node`; a fold no longer in the page has none. */
function flightsIn(node: HTMLElement): [HTMLElement, Standing][] {
  const inside: [HTMLElement, Standing][] = [];
  for (const [fold, standing] of flights) {
    if (!fold.isConnected) {
      flights.delete(fold);
    } else if (fold !== node && node.contains(fold)) {
      inside.push([fold, standing]);
    }
  }
  return inside;
}

/** A box with a fold in flight inside it. */
const holdsFlight = (element: HTMLElement): boolean =>
  flightsIn(element).length > 0;

/**
 * Runs `read` with every fold in flight inside `node` stood where it set out
 * from (`flights`): important inline declarations win over a fold's
 * keyframes, and are taken back before anything is drawn. Over a
 * transition nothing wins, so a stylesheet's run is put at its start for the
 * read and back where it was. A fold stood shut
 * shortens the page under every scroller around it, and the browser clamps
 * a scroll the shorter page cannot hold, for good (a rail scrolled to its
 * foot, an ask opening on its last row): each scroll it clamped is put back.
 */
function pastFolds<T>(node: HTMLElement, read: () => T): T {
  const inside = flightsIn(node);
  if (inside.length === 0) {
    return read();
  }
  const scrolls = new Map<Element, number>();
  for (const [fold] of inside) {
    for (let at = fold.parentElement; at; at = at.parentElement) {
      if (!scrolls.has(at) && at.scrollTop > 0) {
        scrolls.set(at, at.scrollTop);
      }
    }
  }
  const runs = inside
    .flatMap(([, standing]) => standing.runs)
    .filter((run) => run.playState === "running")
    .map((run) => ({ at: run.currentTime, run }));
  for (const { run } of runs) {
    run.currentTime = 0;
  }
  const held = inside.map(([fold, standing]) => ({
    fold,
    was: standing.declared.map(([prop, value]): [string, string, string] => {
      const own: [string, string, string] = [
        prop,
        fold.style.getPropertyValue(prop),
        fold.style.getPropertyPriority(prop),
      ];
      fold.style.setProperty(prop, value, "important");
      return own;
    }),
  }));
  const reading = read();
  const clamped = [...scrolls].filter(([at, top]) => at.scrollTop !== top);
  for (const { fold, was } of held) {
    for (const [prop, own, priority] of was) {
      fold.style.setProperty(prop, own, priority);
    }
  }
  for (const { at, run } of runs) {
    run.currentTime = at;
  }
  for (const [at, top] of clamped) {
    at.scrollTop = top;
  }
  return reading;
}

/**
 * Every marked element the container lays out, placed against its
 * reference, with each fold in flight inside it where it set out from
 * (`pastFolds`).
 */
const placesIn = (node: HTMLElement): Map<HTMLElement, Placed> =>
  pastFolds(node, () => drawnPlaces(node));

/**
 * How far below its place in the reading (`pastFolds`) a row that left was
 * drawn: as far as the folds in flight above it had moved the row that
 * stood under it, in its column, or else the foot of the one that stood
 * over it. Read off a row that is still there, drawn and as read (`drawn`,
 * `now`); its own place in the reading (`placed`) finds it.
 */
function foldShift(
  was: Placed,
  placed: Map<HTMLElement, Placed>,
  now: Map<HTMLElement, Placed>,
  drawn: Map<HTMLElement, Placed>
): number {
  let under: { at: number; shift: number } | null = null;
  let over: { at: number; shift: number } | null = null;
  for (const [element, read] of now) {
    const then = placed.get(element);
    const seen = drawn.get(element);
    if (
      !(then && seen) ||
      then.cx + then.w <= was.cx ||
      then.cx >= was.cx + was.w
    ) {
      continue;
    }
    if (then.cy >= was.cy + was.h - 0.5 && (!under || then.cy < under.at)) {
      under = { at: then.cy, shift: seen.cy - read.cy };
    }
    const foot = then.cy + then.h;
    if (foot <= was.cy + 0.5 && (!over || foot > over.at)) {
      over = { at: foot, shift: seen.cy + seen.h - (read.cy + read.h) };
    }
  }
  return under?.shift ?? over?.shift ?? 0;
}

/** Every marked element the container lays out, placed against its reference, as drawn now. */
function drawnPlaces(node: HTMLElement): Map<HTMLElement, Placed> {
  const boxes = new Map<HTMLElement, Box>();
  const boxIn = boxesIn(node);
  for (const element of node.querySelectorAll<HTMLElement>(MARKED)) {
    const box = ownedBy(node, element) ? boxIn(element) : null;
    if (box) {
      boxes.set(element, box);
    }
  }
  const places = new Map<HTMLElement, Placed>();
  for (const [element, box] of boxes) {
    const ref = referenceIn(node, element);
    const origin = ref === node ? { x: 0, y: 0 } : boxes.get(ref);
    if (origin) {
      places.set(element, {
        ...box,
        x: box.x - origin.x,
        y: box.y - origin.y,
        cx: box.x,
        cy: box.y,
        parent: element.parentElement,
        ref,
      });
    }
  }
  return places;
}

/** A point of content: where it was drawn and where it is now, against a scroller's content. */
interface AnchorPoint {
  now: number;
  was: number;
}

/**
 * The content a change keeps still in a scroller's view (Reflow `#anchor`),
 * as CSS's scroll anchoring picks it (CSS Scroll Anchoring, "anchor node
 * selection"): the first marked box whose top stands in the view, unless a
 * box holding the view's top ends before it, which is then the anchor
 * itself. A box holding the view's top that is a container of its own
 * (`reflow` inside `reflow`: the home in the rail) is read through, its own
 * rows standing for it: a box that grew at its end moved nothing anyone
 * sees, one that grew above the view moved every row in it. `band` is the
 * view, `at` where the boxes' container stood and stands, all against the
 * scroller's content.
 */
function anchorIn(
  rows: { placed: Map<HTMLElement, Placed>; now: Map<HTMLElement, Placed> },
  band: { top: number; bottom: number },
  at: { was: number; now: number }
): AnchorPoint | null {
  let first: AnchorPoint | null = null;
  let holding: (AnchorPoint & { end: number }) | null = null;
  for (const [element, was] of rows.placed) {
    const place = rows.now.get(element);
    const top = at.was + was.cy;
    if (!place || top >= band.bottom || top + was.h <= band.top) {
      continue;
    }
    const point = { was: top, now: at.now + place.cy };
    const shown = top >= band.top ? point : readThrough(element, point, band);
    if (shown && (first === null || shown.was < first.was)) {
      first = shown;
    }
    if (top < band.top && (holding === null || top > holding.was)) {
      holding = { ...point, end: top + was.h };
    }
  }
  return holding && (first === null || first.was >= holding.end)
    ? { was: holding.was, now: holding.now }
    : first;
}

/** A box holding the view's top, read through to its own rows where it is a container moving them this frame (`anchorIn`). */
function readThrough(
  element: HTMLElement,
  at: AnchorPoint,
  band: { top: number; bottom: number }
): AnchorPoint | null {
  const inner = states.get(element)?.moving;
  return inner
    ? anchorIn(inner, band, {
        was: at.was + inner.inset,
        now: at.now + inner.inset,
      })
    : null;
}

/** How far a slide in flight still holds its element from its place. */
function heldBy(move: Move | undefined) {
  if (!move) {
    return { x: 0, y: 0 };
  }
  if (move.hold !== undefined) {
    return { x: move.x, y: move.y };
  }
  if (move.animation?.playState !== "running") {
    return { x: 0, y: 0 };
  }
  const timed = move.animation.effect?.getComputedTiming().progress ?? 1;
  const progress = move.share ? move.share(timed) : timed;
  return { x: move.x * (1 - progress), y: move.y * (1 - progress) };
}

/** An element's own transforms as a slide reads them (`#slide`). */
interface Transforms {
  /** No transform of its own at all: none of `translate`, `rotate`, `scale` or `transform`. */
  bare: boolean;
  /** Its own `translate`. */
  translate: string;
}

function transformsOf(styles: CSSStyleDeclaration): Transforms {
  return {
    translate: styles.translate,
    bare: [
      styles.translate,
      styles.rotate,
      styles.scale,
      styles.transform,
    ].every((value) => value === "none" || value === ""),
  };
}

/** An element's own `translate`, offset by a step: composed, never replaced. */
function offsetTranslate(own: string, x: number, y: number): string {
  if (own === "none" || own === "") {
    return `${x}px ${y}px`;
  }
  const [ownX = "0px", ownY = "0px"] = own.split(" ");
  return `calc(${ownX} + ${x}px) calc(${ownY} + ${y}px)`;
}

const travel = () => ({
  duration: dur("--duration-slow"),
  easing: ease("--ease-in-out"),
});
/** Travel in a batch a tree's closing paces (`atTravel`). */
const closing = () => ({
  duration: dur("--duration-base"),
  easing: ease("--ease-in-out"),
});

/** Where a container's rows can be seen, top and bottom, in the viewport. */
interface Seen {
  bottom: number;
  top: number;
}

/**
 * The band of the viewport a container's rows can be seen in: the viewport
 * cut by the scrollport of every scroller around them, the container's own
 * included. A row below its scroller's fold is laid out inside the viewport
 * and seen by nobody: the location picker's repository list mounting its
 * rows a slice at a time under a list 18rem tall started an entrance for
 * every one of them.
 */
function seenIn(node: HTMLElement): Seen {
  let top = 0;
  let bottom = window.innerHeight;
  for (let at: HTMLElement | null = node; at; at = at.parentElement) {
    const { overflowY } = getComputedStyle(at);
    if (overflowY === "auto" || overflowY === "scroll") {
      const edge = at.getBoundingClientRect().top + at.clientTop;
      top = Math.max(top, edge);
      bottom = Math.min(bottom, edge + at.clientHeight);
    }
  }
  return { top, bottom };
}

/**
 * Drawn where it can be seen (`seen`, the container's `seenIn`). An element
 * that arrives out of sight has nothing to show arriving: a long list
 * mounting a chunk at a time past the fold would otherwise start two
 * animations a row for rows nobody sees. A row arriving under `visibility:
 * hidden` (an offer kept for a conversation the composer is not writing to)
 * is laid out where it would show and seen by nobody, so it arrives without
 * an entrance too.
 */
function onScreen(element: HTMLElement, seen: Seen): boolean {
  const { top, bottom } = element.getBoundingClientRect();
  return (
    bottom > seen.top &&
    top < seen.bottom &&
    element.checkVisibility({ visibilityProperty: true })
  );
}

/**
 * Neither where it is drawn now nor where it is laid out now is in the
 * viewport: a move nobody can see. Sliding it anyway is worse than wasted. A
 * list growing a page at a time past the fold moves what sits under it on
 * every page, and a slide still in flight when the next page lands carries on
 * from where it is drawn, so while the reader scrolls it trails further and
 * further behind its place until it is drawn on screen, still sliding away:
 * the fleet board's Not running, its Show moving out from under the pointer.
 * `dy` is how far above its place it is drawn. Places are read in the
 * container's content, so `view` is where that content's top is in the
 * viewport, scroll included (the rail): unscrolled, a row half a rail down
 * was taken for one below the viewport, and jumped where it should have
 * slid. Where it can be seen is the container's `seenIn`: a row a
 * virtualized list keeps drawn past its scroller's fold is seen by nobody.
 */
function unseen(view: number, place: Placed, dy: number, seen: Seen): boolean {
  const top = view + place.cy;
  const off = (at: number) => at + place.h <= seen.top || at >= seen.bottom;
  return off(top) && off(top + dy);
}

/**
 * `height`: its laid-out height, how far its uncovering travels. `room`:
 * when, after the batch starts, the last of what moves in it has arrived
 * (0 with nothing moving): a pop waits for its room.
 */
function arrival(
  element: HTMLElement,
  still: boolean,
  height: number,
  room: () => number
) {
  // It brings its own entrance (a delegate chip whose mark flew in, or one
  // that was simply there when the page loaded, or what a skeleton's bones
  // hand over to); its neighbours still slide.
  if (element.dataset.flipEnter === "own" || handedOver(element)) {
    return;
  }
  if (still) {
    arrives(element, "fade");
  } else if (pops(element)) {
    // Asked after the batch's moves, so it runs after they have their pace.
    arrives(element, "pop", () => ({ wait: room() }));
  } else {
    // Uncovered on the curve the rows after it slide down on, from the frame
    // they start on, so its bottom edge is their top edge all the way: a
    // frame late, the edge of a 100px row stood 10px off the next row's.
    // CSS can't: Chromium (159) starts a stylesheet's animation a frame after the slides' in a frame with work in it.
    const uncovers = element.animate(
      [{ clipPath: "inset(0 0 100% 0)" }, { clipPath: "inset(0 0 0 0)" }],
      travel()
    );
    uncovers.onfinish = () => uncovers.cancel();
    const clip = heldToTravel(uncovers, height);
    arrives(element, "fade", besideClip(clip, height));
  }
}

/**
 * The columns a row that left was drawn on, as a copy of it is drawn on
 * them: the tracks of the grid it stood in that its box ran across, px
 * each, and that grid's gap between them. A grid that takes its columns
 * from one around it (`subgrid`) is read off that one.
 */
interface Columns {
  gap: string;
  tracks: string;
}

/** A grid's tracks against the container: where each starts and how wide it is, px, and its gap. */
interface Lines {
  gap: number;
  tracks: { size: number; start: number }[];
}

/** A resolved track list's line names, and the space between its tracks. */
const LINE_NAMES = /\[[^\]]*\]/gu;
const BETWEEN_TRACKS = /\s+/u;

/** A resolved track list's sizes, its line names left out; none for one that is not all lengths. */
function sizesOf(list: string): number[] | undefined {
  const sizes = list
    .replace(LINE_NAMES, " ")
    .trim()
    .split(BETWEEN_TRACKS)
    .map(Number.parseFloat);
  return sizes.length > 0 && !sizes.some(Number.isNaN) ? sizes : undefined;
}

/** What reads a grid's tracks against `node` ({@link Lines}), every grid once; none for a box that is no grid, or one laid right to left. */
function linesIn(node: HTMLElement): (parent: HTMLElement) => Lines | null {
  const grids = new Map<HTMLElement, Lines | null>();
  let frame: { left: number; scale: number } | undefined;
  const read = (parent: HTMLElement): Lines | null => {
    const own = getComputedStyle(parent);
    if (!own.display.endsWith("grid") || own.direction === "rtl") {
      return null;
    }
    let grid = parent;
    let style = own;
    while (style.gridTemplateColumns.startsWith("subgrid")) {
      const up = grid.parentElement;
      if (!up) {
        return null;
      }
      grid = up;
      style = getComputedStyle(up);
    }
    const sizes = sizesOf(style.gridTemplateColumns);
    if (!sizes) {
      return null;
    }
    if (!frame) {
      const box = node.getBoundingClientRect();
      frame = {
        left: box.left,
        scale: box.width > 0 ? node.offsetWidth / box.width : 1,
      };
    }
    const gap = Number.parseFloat(style.columnGap) || 0;
    let start =
      (grid.getBoundingClientRect().left - frame.left) * frame.scale -
      node.clientLeft +
      node.scrollLeft +
      grid.clientLeft +
      (Number.parseFloat(style.paddingLeft) || 0);
    const tracks = sizes.map((size) => {
      const track = { size, start };
      start += size + gap;
      return track;
    });
    return { gap, tracks };
  };
  return (parent) => {
    let lines = grids.get(parent);
    if (lines === undefined) {
      lines = read(parent);
      grids.set(parent, lines);
    }
    return lines;
  };
}

/**
 * Where a copy of a row that left stands: in the element the row stood in,
 * placed against the box that holds what is absolutely placed there (its
 * padding box's corner in the container, as places are read).
 */
interface Stand {
  parent: HTMLElement;
  x: number;
  y: number;
}

/** How a copy of a row that left is drawn: the columns it ran across, and where it stands. */
interface CopyLook {
  columns?: Columns;
  stand?: Stand;
}

/** A `contain` that holds what is absolutely placed inside. */
const HOLDING_CONTAINS = /layout|paint|strict|content/u;
/** A `will-change` that holds what is absolutely placed inside. */
const HOLDING_PROMISES = /transform|translate|scale|rotate|perspective|filter/u;

/**
 * The box that holds what is absolutely placed in `parent`: the nearest of
 * it and its ancestors, up to the container, that is positioned or holds
 * them by a transform, a filter, a perspective, a containment or a promise
 * of one. One whose box is its children's (`display: contents`) holds
 * nothing.
 */
function holderIn(node: HTMLElement, parent: HTMLElement): HTMLElement {
  for (let at: HTMLElement | null = parent; at && at !== node;) {
    const style = getComputedStyle(at);
    if (
      style.display !== "contents" &&
      (style.position !== "static" ||
        [
          style.transform,
          style.translate,
          style.scale,
          style.rotate,
          style.perspective,
          style.filter,
          style.backdropFilter,
        ].some((value) => value !== "none" && value !== "") ||
        HOLDING_CONTAINS.test(style.contain) ||
        HOLDING_PROMISES.test(style.willChange))
    ) {
      return at;
    }
    at = at.parentElement;
  }
  return node;
}

/**
 * How each departing row's copy is drawn ({@link CopyLook}), read with the
 * change's other styles.
 *
 * It stands in the element its row stood in, while that is still in the
 * page: there it inherits what the row inherited and is matched by what
 * matched the row (a tree's `.kit-tree-rail > .kit-tree-row`, the indent a
 * row's under-box hands what stands in it), is clipped by what clipped it,
 * and rides what carries it. Put in the container instead, a copy lost all
 * of that and was drawn shifted while it closed. With its element gone too,
 * it stands in the container.
 *
 * It stands in a copy of its own columns, by what reads its grid
 * (`linesOf`), only where they run its box edge to edge: a row in no grid,
 * in a grid laid right to left, or across tracks that moved since it was
 * placed, leaves as its box alone.
 */
function copyLooksOf(
  node: HTMLElement,
  placed: ReadonlyMap<HTMLElement, Placed>,
  departures: readonly [HTMLElement, Placed, unknown][],
  linesOf: (parent: HTMLElement) => Lines | null
): Map<HTMLElement, CopyLook> {
  const looks = new Map<HTMLElement, CopyLook>();
  const boxIn = boxesIn(node);
  /**
   * Where the holder's corner was as the row was placed: its step inside
   * the marked box that carries it (itself, or the nearest round it), from
   * where that box was placed. The copy is put there, and rides the box's
   * slide from where it was drawn; placed against the holder's new place,
   * it stood off by as far as the box moved.
   */
  const wasCorner = (holder: HTMLElement): { x: number; y: number } | null => {
    const mark = holder.closest<HTMLElement>(MARKED);
    const then = mark && node.contains(mark) ? placed.get(mark) : undefined;
    const box = boxIn(holder);
    const markBox = then && mark ? boxIn(mark) : null;
    if (!(box && then && markBox)) {
      return box;
    }
    return { x: then.cx + box.x - markBox.x, y: then.cy + box.y - markBox.y };
  };
  for (const [element, was] of departures) {
    const { parent } = was;
    if (!(parent?.isConnected && node.contains(parent))) {
      continue;
    }
    const look: CopyLook = {};
    const holder = holderIn(node, parent);
    const corner = holder === node ? { x: 0, y: 0 } : wasCorner(holder);
    if (corner) {
      look.stand = {
        parent,
        x: corner.x + (holder === node ? 0 : holder.clientLeft),
        y: corner.y + (holder === node ? 0 : holder.clientTop),
      };
    }
    const lines = linesOf(parent);
    const across = lines?.tracks.filter(
      (track) =>
        track.start >= was.cx - 1 &&
        track.start + track.size <= was.cx + was.w + 1
    );
    const first = across?.[0];
    const last = across?.at(-1);
    if (
      lines &&
      across &&
      first &&
      last &&
      Math.abs(first.start - was.cx) <= 1 &&
      Math.abs(last.start + last.size - (was.cx + was.w)) <= 1
    ) {
      look.columns = {
        tracks: across.map((track) => `${track.size}px`).join(" "),
        gap: `${lines.gap}px`,
      };
    }
    looks.set(element, look);
  }
  return looks;
}

/**
 * A copy of what left, where it was drawn, standing where its look says
 * (`copyLooksOf`). A row that stood in a grid stands in a grid of the
 * columns it ran across, so a row drawn on them (a subgrid, or cells placed
 * by column lines) is drawn on them still: taken out of its grid's flow
 * alone, a subgrid row had no grid to take columns from, its tracks fell to
 * none, and every cell stacked in one column the row's whole width (a
 * repository's description drawn under its lock and time). Its coming and
 * going moves no row, and is no change to hear (`data-out-of-flow`).
 */
function copyOf(
  node: HTMLElement,
  element: HTMLElement,
  was: Placed,
  at: { x: number; y: number },
  look: CopyLook | undefined
): HTMLElement | null {
  const clone = element.cloneNode(true);
  if (!(clone instanceof HTMLElement)) {
    return null;
  }
  anonymous(clone);
  untimed(clone);
  const { columns, stand } = look ?? {};
  const place = {
    position: "absolute",
    top: `${was.cy + at.y - (stand?.y ?? 0)}px`,
    height: `${was.h}px`,
    margin: "0",
    boxSizing: "border-box",
    pointerEvents: "none",
    transform: "none",
  };
  let copy = clone;
  if (columns) {
    // The copy is the grid, the row its one cell across every track.
    copy = document.createElement("div");
    copy.setAttribute("aria-hidden", "true");
    copy.inert = true;
    copy.style.display = "grid";
    copy.style.gridTemplateColumns = columns.tracks;
    copy.style.columnGap = columns.gap;
    Object.assign(clone.style, {
      gridColumn: "1 / -1",
      gridRow: "1",
      margin: "0",
      transform: "none",
    });
    copy.append(clone);
  }
  Object.assign(copy.style, place, {
    left: `${was.cx + at.x - (stand?.x ?? 0)}px`,
    width: `${was.w}px`,
  });
  copy.dataset.outOfFlow = "";
  // Nobody's row is nobody's choice: the choice has moved on to a row that
  // is there, and a copy among the rows squares no corner beside it.
  for (const lit of [copy, ...copy.querySelectorAll("[data-row-lit]")]) {
    if (lit.getAttribute("data-row-lit") === "true") {
      lit.setAttribute("data-row-lit", "false");
    }
  }
  (stand?.parent ?? node).append(copy);
  return copy;
}

/** A row that left goes from where it was drawn (`copyOf`), closing or shrinking away. */
function departure(
  node: HTMLElement,
  element: HTMLElement,
  was: Placed,
  at: { x: number; y: number },
  still: boolean,
  look: CopyLook | undefined
) {
  const copy = copyOf(node, element, was, at, look);
  if (!copy) {
    return;
  }
  const done = () => copy.remove();
  // It goes from the frame the rows around it start moving on.
  if (still || pops(element)) {
    fadeAtTravel(copy, { done, state: { flipOut: still ? "fade" : "pop" } });
    return;
  }
  // Its foot is the next row's top all the way (`arrival`), and closed it
  // stands so until it is taken out.
  const closed = "inset(0 0 100% 0)";
  copy.style.clipPath = closed;
  // CSS can't: Chromium (159) starts a stylesheet's animation a frame after the slides' in a frame with work in it.
  const closes = copy.animate(
    [{ clipPath: "inset(0 0 0 0)" }, { clipPath: closed }],
    travel()
  );
  closes.onfinish = () => closes.cancel();
  const clip = heldToTravel(closes, was.h);
  fadeAtTravel(copy, {
    done,
    state: { flipOut: "fade" },
    timed: besideClip(clip, was.h),
  });
}

/**
 * How far past its own box a clip is left open on a side it does not cut,
 * px: room for what a box draws outside itself (a shadow, a rim, a focus
 * ring, a well's bleed), and no more.
 *
 * Whatever is animated inside a clipped box is drawn from a layer of its
 * own, and then the browser draws the clip from a layer too, as large as
 * the clip. Open by 100vmax, each was the box and 1440px beyond it on every
 * open side: a tree's forty rows took the page from 78 to over 200
 * megapixels of layers on a screen at two device pixels, the tiles of
 * everything else (the rail, the transcript) were dropped to make room, and
 * a frame went out before they were drawn again: the rail and the pane
 * blinked on every fold.
 */
export const BLEED = 64;

/**
 * A moving edge clips only at the edge: above it and either side, whatever
 * the box draws outside itself (a shadow, a nesting rail reaching up to its
 * parent's glyph, an arm out to the left) shows all the while.
 */
const OPEN = `${-BLEED}px`;
/** A box's clip, read for where its bottom edge is drawn: above (hiding) or below its foot. */
const CLIP_BOTTOM = /^inset\(\S+ \S+ (-?[\d.]+)px/u;
const CUBIC = /^cubic-bezier\(([^)]+)\)$/u;

/** A keyframe's curve at `t` (0 to 1): `linear`, or a `cubic-bezier()` (the curves the runs here are made on). */
function curveAt(easing: string, t: number): number {
  const points = CUBIC.exec(easing.trim())?.[1].split(",").map(Number);
  if (points?.length !== 4) {
    return t;
  }
  const [x1, y1, x2, y2] = points;
  const at = (a: number, b: number, s: number) =>
    3 * a * s * (1 - s) ** 2 + 3 * b * s ** 2 * (1 - s) + s ** 3;
  // The curve's own s where its x is t, by halving: x rises with s.
  let lo = 0;
  let hi = 1;
  for (let step = 0; step < 24; step += 1) {
    const mid = (lo + hi) / 2;
    if (at(x1, x2, mid) < t) {
      lo = mid;
    } else {
      hi = mid;
    }
  }
  return at(y1, y2, (lo + hi) / 2);
}

/**
 * Where a run made here (an edge, a width) stands now, in px, read off its
 * own keyframes at its clock's progress: no style or layout is read for it.
 * Read off the page instead, in the frame's callbacks after the update that
 * changed the rows, its clip laid the page out there (decision-pages (o):
 * 20–28ms of layout a reply's frame at 4x). `pick` reads a keyframe's value;
 * null where no keyframe carries one.
 */
function drawnBy(
  animation: Animation,
  pick: (frame: ComputedKeyframe) => number | null
): number | null {
  const effect =
    animation.effect instanceof KeyframeEffect ? animation.effect : null;
  const frames = effect?.getKeyframes() ?? [];
  const timed = effect?.getComputedTiming().progress;
  const progress = timed ?? (animation.playState === "finished" ? 1 : 0);
  for (let i = 0; i + 1 < frames.length; i += 1) {
    const [a, b] = [frames[i], frames[i + 1]];
    if (progress <= b.computedOffset || i + 2 === frames.length) {
      const from = pick(a);
      const to = pick(b);
      if (from === null || to === null) {
        return null;
      }
      const span = b.computedOffset - a.computedOffset;
      const t = span > 0 ? (progress - a.computedOffset) / span : 1;
      return (
        from + (to - from) * curveAt(a.easing, Math.min(1, Math.max(0, t)))
      );
    }
  }
  return frames[0] ? pick(frames[0]) : null;
}

/** A keyframe's px value of `property`; null where it has none. */
const pxOf =
  (property: "height" | "width") =>
  (frame: ComputedKeyframe): number | null => {
    const value = frame[property];
    return typeof value === "string" ? Number.parseFloat(value) : null;
  };
/** A keyframe's clip's bottom inset, px; 0 where it clips nothing there. */
const clipOf = (frame: ComputedKeyframe): number => {
  const value = frame.clipPath;
  const clip = typeof value === "string" ? CLIP_BOTTOM.exec(value) : null;
  return clip ? Number.parseFloat(clip[1]) : 0;
};

/** A keyframe's opacity. */
const opacityOf = (frame: ComputedKeyframe): number => Number(frame.opacity);

/** Nothing drawn: a comment, or text with nothing to show. */
const blank = (node: Node): boolean =>
  node.nodeType === Node.COMMENT_NODE ||
  (node.nodeType === Node.TEXT_NODE && !node.textContent?.trim());

/**
 * What of a row fades in: the one box that stands on it, where it holds
 * nothing else, so the ground it slides on (`data-flip-over`) stays whole
 * over the rows it passes while it does.
 */
const standsOn = (row: HTMLElement): HTMLElement => {
  const drawn = [...row.childNodes].filter((node) => !blank(node));
  return drawn.length === 1 && drawn[0] instanceof HTMLElement ? drawn[0] : row;
};

/**
 * A row's fade from `from` to `to`, on its list's clock (`reflow`'s
 * `clock`), over the whole of its way or one half of it: where rows leave
 * and arrive in one change they stand in the same places, so what leaves is
 * gone by half way and what arrives comes from there, and no row's words are
 * read through another's.
 */
const fadeOn = (
  element: HTMLElement,
  from: number,
  to: number,
  clock: ReflowClock,
  half?: "first" | "second"
): Animation => {
  const frames: Keyframe[] = [{ opacity: from }, { opacity: to }];
  if (half) {
    frames.splice(1, 0, {
      offset: 0.5,
      opacity: half === "first" ? to : from,
    });
  }
  return onClock(
    // CSS can't: it goes on from how much of the row is drawn, on the clock its list's edge moves on.
    element.animate(frames),
    clock
  );
};

/**
 * A shrinking box, as the change found it: its bottom margin, and whether it
 * draws anything of its own (a background, a shadow, an outline, a border
 * down a side or along its foot) that would jump to its new size.
 */
interface Shrink {
  margin: number;
  paints: boolean;
}

function shrinkOf(styles: CSSStyleDeclaration): Shrink {
  const side = (edge: "Right" | "Bottom" | "Left") =>
    styles[`border${edge}Style`] !== "none" &&
    Number.parseFloat(styles[`border${edge}Width`]) > 0;
  return {
    margin: Number.parseFloat(styles.marginBottom),
    paints:
      !["rgba(0, 0, 0, 0)", "transparent"].includes(styles.backgroundColor) ||
      styles.backgroundImage !== "none" ||
      styles.boxShadow !== "none" ||
      (styles.outlineStyle !== "none" &&
        Number.parseFloat(styles.outlineWidth) > 0) ||
      side("Right") ||
      side("Bottom") ||
      side("Left"),
  };
}

/**
 * A box's edge, from where it is drawn to its new size, while the room it
 * takes in the layout is the new size throughout, so nothing after it moves
 * on its account. The box is laid out at its new height at once, and a clip
 * moves its bottom edge from where it was drawn: growing, the clip hides the
 * new strip and uncovers it; shrinking, it reaches below the box over the
 * strip given up and closes on it. Nothing is laid out again as it moves:
 * a box that shrank by its height laid the list out on every frame, and
 * with a session streaming a tree's fold dropped frames that its opening
 * did not.
 *
 * A box that draws something of its own (`Shrink.paints`: at its new size
 * at once, its background or border would jump) shrinks by its height: held
 * at its drawn height over an equal and opposite bottom margin (negative, it
 * sums with a following margin instead of collapsing into it; a positive one
 * would collapse, and the room would not add up), clipped at that height.
 * Either way the clip is the only cut: overflow is left alone, so the box's
 * layout (its margins, a stacking context) is the same before, during and
 * after.
 */
function edgeOf(
  element: HTMLElement,
  from: number,
  to: number,
  /** Read with every other style of the change, when it shrinks. */
  shrink: Shrink | null,
  clock: EffectTiming = travel()
): Animation {
  if (!shrink?.paints) {
    // CSS can't: it runs between two sizes read off the page, on its batch's start and pace.
    return element.animate(
      [
        { clipPath: `inset(${OPEN} ${OPEN} ${to - from}px ${OPEN})` },
        { clipPath: `inset(${OPEN} ${OPEN} 0px ${OPEN})` },
      ],
      clock
    );
  }
  const { margin } = shrink;
  const clipPath = `inset(${OPEN} ${OPEN} 0px ${OPEN})`;
  // CSS can't: it runs between two sizes read off the page, on its batch's start and pace.
  return element.animate(
    [
      {
        height: `${from}px`,
        marginBottom: `${margin + to - from}px`,
        clipPath,
      },
      { height: `${to}px`, marginBottom: `${margin}px`, clipPath },
    ],
    clock
  );
}

/**
 * An edge in flight that a change found still bound for the same size: it
 * is made again from the same size, on the same clock, rather than started
 * afresh from where it is drawn on a later batch's frame. Started afresh, a
 * change made while a tree closed (a row's time ticking over, the same tree
 * folding in another list) put the room's edge a frame or two behind the
 * rows sliding up under it, and they slid over the rows it still held.
 */
interface Carry extends Sizes {
  /** Its keyframes as they were made: a glide's own stretches included. */
  frames: Keyframe[];
  start: number;
  timing: EffectTiming;
}
/** An edge's sizes, and whether it moves by its clip, the box laid out at `to`. */
interface Sizes {
  clip: boolean;
  from: number;
  to: number;
}
/** Each edge's own sizes, for carrying it across a change. */
const edgeSizes = new WeakMap<Animation, Sizes>();

/**
 * A box's width, from where it is drawn to its new width. In the flow, an
 * equal and opposite right margin keeps its room at the new width throughout
 * (inline margins never collapse); placed absolutely, nothing follows it and
 * only the width travels.
 */
function spanOf(
  element: HTMLElement,
  from: number,
  to: number,
  /** Read with every other style of the change: placed out of the flow, its right margin. */
  { placed, margin }: { margin: number; placed: boolean }
): Animation {
  const frames = placed
    ? [{ width: `${from}px` }, { width: `${to}px` }]
    : [
        { width: `${from}px`, marginRight: `${margin + to - from}px` },
        { width: `${to}px`, marginRight: `${margin}px` },
      ];
  // CSS can't: it runs between two widths read off the page, on its batch's start and pace.
  return element.animate(frames, travel());
}

/** What one change will do, decided before anything is written. */
interface Plan {
  /** On its list's own clock: each row still sliding or fading that this change leaves where it is, taken up again with the rest (`#onOneClock`). */
  carried: { element: HTMLElement; x: number; y: number }[];
  edges: { carry?: Carry; element: HTMLElement; from: number; to: number }[];
  slides: { element: HTMLElement; x: number; y: number }[];
  spans: { element: HTMLElement; from: number; to: number }[];
  stops: HTMLElement[];
}

/**
 * What a row's own columns hold (`data-flip-cell`), in a list on its own
 * clock: a cell slides sideways as its column takes a new width. A `cut`
 * cell holds a name its column cuts, in one box: given more room, it is
 * uncovered up to where the cell after it is drawn, never read through it;
 * given less, it is cut at once where it will end.
 */
const CELLS = "[data-flip-cell]";
const cellsOf = (row: HTMLElement): HTMLElement[] => [
  ...row.querySelectorAll<HTMLElement>(CELLS),
];
const cuts = (cell: HTMLElement): boolean => cell.dataset.flipCell === "cut";

/**
 * What moves for a cell to be drawn `x` px from its place: itself; for a
 * `cut` one, whose words stand still, the box they are seen through, and the
 * words back the other way in it.
 */
const cellParts = (cell: HTMLElement, x: number): [HTMLElement, string][] => {
  const parts: [HTMLElement, string][] = [[cell, `translateX(${x}px)`]];
  const words = cuts(cell) ? cell.firstElementChild : null;
  if (words instanceof HTMLElement) {
    parts.push([words, `translateX(${-x}px)`]);
  }
  return parts;
};

/** A cell under way to its place: how far from it the run set out, px. */
interface CellRun {
  runs: Animation[];
  x: number;
}

/** A copy of a row that left a list on its own clock (`Reflow` `#onOneClock`): its fade, the row's key, where it stands in the list, and where its cells are drawn (`#cellsDrawn`). */
interface Leaving {
  cells: number[];
  fade: Animation;
  key: string | undefined;
  x: number;
  y: number;
}

/** One container's marked elements: where each was last laid out, and what is moving. */
class Reflow {
  readonly #node: HTMLElement;
  /** A caller's clock for the next change (`reflowOn`), until it has run out. */
  #clock: ReflowClock | null = null;
  readonly #moves = new Map<HTMLElement, Move>();
  readonly #edges = new Map<HTMLElement, Animation>();
  readonly #spans = new Map<HTMLElement, Animation>();
  /** On its list's own clock (`reflow`'s `clock`): each row fading in. */
  readonly #fades = new Map<HTMLElement, Animation>();
  /** On its list's own clock: the copies of what the last change took away, one change's at a time. */
  readonly #leaving = new Map<HTMLElement, Leaving>();
  /** On its list's own clock: the rows the last change slid, marked over the rest until the next one, so nothing is laid out again as they land. */
  readonly #over = new Set<HTMLElement>();
  /**
   * On its list's own clock: the rows put in since its last change was
   * read. Each says so (`data-coming-in`, design.css) from the update that
   * puts it in until it has faded in, so its marks' loops start once it
   * stands: Mobile Safari drew nothing of one started under the fade until
   * the fade ended.
   */
  readonly #coming = new Set<HTMLElement>();
  /** What every move of the list runs on, asked at each change; none where the list moves on its batch's. */
  readonly #ownClock: (() => ReflowClock | null) | undefined;
  /**
   * On its list's own clock: each grid of rows' tracks as last laid out. A
   * change of the rows is a change of the columns they size, and a row that
   * left goes as it was drawn, its names whole, not on the columns of what stays.
   */
  #lines = new Map<HTMLElement, Lines | null>();
  /** On its list's own clock: where each cell of its rows was last laid out against the container, px: its start, or the end of a `cut` one. */
  #cells = new Map<HTMLElement, number>();
  /** On its list's own clock: the cells sliding with their columns. */
  readonly #cellRuns = new Map<HTMLElement, CellRun>();
  /** Where each marked element was last laid out; null until the container is first read (`firstRead`). */
  #placed: Map<HTMLElement, Placed> | null = null;
  /**
   * Where its marked elements are laid out now, read by this frame's
   * change (`plan`) and not yet written: a container around it reads its
   * rows' moves through it (`anchorIn`). Null outside a change.
   */
  #next: Map<HTMLElement, Placed> | null = null;
  /** The scroll the rows were last drawn at (`#anchor`). */
  #scroll: number;
  /** Where the content's top is in the viewport, read once a change. */
  #view: number | null = null;
  /**
   * The container is not being rendered: an ancestor skips its content
   * (`content-visibility: hidden`, the home board put away under a
   * conversation) or it has no box. It has no layout to read, and reading
   * one lays it out, so nothing here measures it until it is rendered again
   * (`rendered`), which takes one fresh reading.
   */
  #skipped: boolean;

  #viewTop(): number {
    this.#view ??=
      this.#node.getBoundingClientRect().top +
      this.#node.clientTop -
      this.#scroll;
    return this.#view;
  }

  /**
   * Nothing is read as the container mounts: read in the effect that
   * mounted it, its places laid the page out between the writes of that
   * flush. It is read first where a frame has laid it out (`firstRead`):
   * its size observer's first report, or the first change heard before
   * that report, in the frame's callbacks.
   */
  constructor(node: HTMLElement, ownClock?: () => ReflowClock | null) {
    this.#node = node;
    this.#ownClock = ownClock;
    this.#skipped = false;
    this.#scroll = 0;
  }

  /** The next change's moves run on `clock` (`reflowOn`). */
  useClock(clock: ReflowClock) {
    this.#clock = clock;
  }

  /** The caller's clock, taken by the change it was set for; none once it has run out. */
  #takeClock(): ReflowClock | null {
    const clock = this.#clock;
    this.#clock = null;
    return clock &&
      Number(document.timeline.currentTime) < clock.start + clock.duration
      ? clock
      : null;
  }

  /**
   * The container's first reading: every place and the scroll as they
   * stand, none of it a change to animate. Nothing was painted before it,
   * so nothing has a place to travel from.
   */
  firstRead() {
    if (this.#placed !== null || this.#skipped) {
      return;
    }
    this.#placed = placesIn(this.#node);
    this.#readColumns(this.#placed);
    this.#stood([]);
    this.#scroll = this.#node.scrollTop;
    this.#view = null;
    this.#heardAt = new Set();
  }

  /** The columns as these places are laid out on them, where the list moves on its own clock: its grids' tracks, and the cells on them. */
  #readColumns(places: ReadonlyMap<HTMLElement, Placed>): void {
    this.#lines = this.#linesNow(places);
    this.#cells = this.#cellsNow(places);
  }

  #cellsNow(
    places: ReadonlyMap<HTMLElement, Placed>
  ): Map<HTMLElement, number> {
    const cells = new Map<HTMLElement, number>();
    if (this.#ownClock) {
      const boxIn = boxesIn(this.#node);
      for (const cell of [...places.keys()].flatMap(cellsOf)) {
        const box = boxIn(cell);
        if (box) {
          cells.set(cell, box.x + (cuts(cell) ? box.w : 0));
        }
      }
    }
    return cells;
  }

  /** Where a row's cells are drawn, as last laid out and with what is left of their way. */
  #cellsDrawn(row: HTMLElement): number[] {
    return cellsOf(row).map(
      (cell) => (this.#cells.get(cell) ?? 0) + this.#cellLeft(cell)
    );
  }

  /** Each cell of `row` drawn off its new place, and by how much: from where `drawn` has it, or, a `cut` one given less room, not at all. */
  #cellMoves(
    row: HTMLElement,
    drawn: readonly number[]
  ): { cell: HTMLElement; x: number }[] {
    return cellsOf(row).flatMap((cell, i) => {
      const x = (drawn[i] ?? 0) - (this.#cells.get(cell) ?? 0);
      return i < drawn.length && (cuts(cell) ? x < -0.5 : Math.abs(x) > 0.5)
        ? [{ cell, x }]
        : [];
    });
  }

  /** Cells go from `x` px off their places to them, on their list's own clock. */
  #slideCells(
    moves: readonly { cell: HTMLElement; x: number }[],
    clock: ReflowClock
  ): void {
    for (const { cell, x } of moves) {
      const run: CellRun = {
        x,
        runs: cellParts(cell, x).map(([part, transform]) =>
          onClock(
            // CSS can't: it goes on from where the cell is drawn, on the clock its row and its list's edge move on.
            part.animate([{ transform }, { transform: "translateX(0px)" }]),
            clock
          )
        ),
      };
      this.#cellRuns.set(cell, run);
      run.runs[0].finished.then(
        () => {
          if (this.#cellRuns.get(cell) === run) {
            this.#cellRuns.delete(cell);
          }
        },
        () => {
          /* taken up, or let go, by the next change */
        }
      );
    }
  }

  /** A row that left, its cells still on their way: they stand where they are drawn, for the copy taken of it. */
  #holdCells(row: HTMLElement): void {
    for (const cell of cellsOf(row)) {
      const left = this.#cellLeft(cell);
      if (left !== 0) {
        for (const [part, transform] of cellParts(cell, left)) {
          part.style.transform = transform;
        }
      }
    }
  }

  /** How far a cell under way is drawn from its place. */
  #cellLeft(cell: HTMLElement): number {
    const run = this.#cellRuns.get(cell);
    const progress = run?.runs[0].effect?.getComputedTiming().progress ?? 1;
    return run ? run.x * (1 - progress) : 0;
  }

  /** The tracks of the grids these places stand in, where the list moves on its own clock. */
  #linesNow(
    places: ReadonlyMap<HTMLElement, Placed>
  ): Map<HTMLElement, Lines | null> {
    const lines = new Map<HTMLElement, Lines | null>();
    if (this.#ownClock) {
      const read = linesIn(this.#node);
      for (const { parent } of places.values()) {
        if (parent && !lines.has(parent)) {
          lines.set(parent, read(parent));
        }
      }
    }
    return lines;
  }

  get skipped(): boolean {
    return this.#skipped;
  }

  /** Handed over (`handOver`) and not yet read again: nothing it hears is a change to animate. */
  #resting = false;

  get resting(): boolean {
    return this.#resting;
  }

  /**
   * Handed over: what changes from now to the frame after is no change to
   * animate, and every place is read again behind that frame, from the
   * layout it drew, rather than inside the update that made the change.
   * With the page hidden there is no frame to wait for and nothing seen to
   * keep still, and it goes on hearing as before.
   */
  rest() {
    if (this.#skipped || this.#resting || document.hidden) {
      return;
    }
    this.#resting = true;
    requestAnimationFrame(() =>
      setTimeout(() => {
        this.#resting = false;
        this.rendered(!this.#skipped);
      })
    );
  }

  /**
   * Rendered again, or skipped (`watchRendered`). Rendered again, every
   * place and the scroll are read as they stand: whatever changed while it
   * was skipped is where it is, and none of it is a change to animate.
   */
  rendered(on: boolean) {
    this.#skipped = !on;
    if (on) {
      this.#placed = placesIn(this.#node);
      this.#readColumns(this.#placed);
      this.#stood([...this.#fades.keys()]);
      this.#scroll = this.#node.scrollTop;
      this.#view = null;
      this.#heardAt = new Set();
    }
  }

  /**
   * The marked elements the changes heard since the last reading landed
   * inside (`hear`), each the innermost this container places; null once
   * one landed anywhere else: on a marked element itself, bringing or
   * taking one, or outside every one.
   */
  #heardAt: Set<HTMLElement> | null = new Set();

  /** The rows `records` put in a list on its own clock are coming (`#coming`). */
  #comes(records: readonly MutationRecord[]): void {
    for (const node of records.flatMap((record) => [...record.addedNodes])) {
      if (node instanceof HTMLElement) {
        for (const row of [
          node,
          ...node.querySelectorAll<HTMLElement>("[data-flip]"),
        ]) {
          if (row.dataset.flip !== undefined) {
            row.dataset.comingIn = "";
            this.#coming.add(row);
          }
        }
      }
    }
  }

  /** The change that put rows in is read: each stands, but those of `fading`. */
  #stood(fading: readonly HTMLElement[]): void {
    for (const row of this.#coming) {
      if (!fading.includes(row)) {
        delete row.dataset.comingIn;
      }
    }
    this.#coming.clear();
  }

  /**
   * Where changes landed. A change inside a marked element (its words, a
   * count, a class on something in it) moves nothing else unless that
   * element's size changed, which the reading checks (`plan`); any other
   * change can move anything, and every place is read again.
   */
  hear(records: readonly MutationRecord[]) {
    if (this.#ownClock && !this.#skipped && !this.#resting) {
      this.#comes(records);
    }
    for (const record of records) {
      const inside = this.#landedIn(record);
      if (inside) {
        this.#heardAt?.add(inside);
      } else {
        this.#heardAt = null;
      }
    }
  }

  /** The innermost marked element of this container a change landed inside; null when it moved one. */
  #landedIn(record: MutationRecord): HTMLElement | null {
    const at =
      record.target instanceof Element
        ? record.target
        : record.target.parentElement;
    if (
      !at ||
      (record.type === "attributes" && at.matches(MARKED)) ||
      (record.type === "childList" &&
        [...record.addedNodes, ...record.removedNodes].some(holdsMarked))
    ) {
      return null;
    }
    let inside = at.closest<HTMLElement>(MARKED);
    while (inside && !ownedBy(this.#node, inside)) {
      inside = inside.parentElement?.closest<HTMLElement>(MARKED) ?? null;
    }
    // One holding marked elements of its own lays them out: a change in it
    // can move them inside it whatever its own size does.
    return inside && inside.querySelector(MARKED) === null ? inside : null;
  }

  /**
   * Every change heard landed inside marked elements that kept their size,
   * with nothing in flight to read again: nothing this container places has
   * moved. Read in the delivery, on the frame's layout, so it costs no
   * layout of its own: a session's words changing in the rail read every
   * place in it, on every hub message.
   */
  #nothingMoved(placed: Map<HTMLElement, Placed>): boolean {
    const landed = this.#heardAt;
    if (
      landed === null ||
      landed.size === 0 ||
      (this.#drawn !== null && this.#drawn.size > 0)
    ) {
      return false;
    }
    for (const element of landed) {
      const was = placed.get(element);
      if (!(
        was &&
        element.isConnected &&
        element.offsetWidth === was.w &&
        element.offsetHeight === was.h
      )) {
        return false;
      }
    }
    return true;
  }

  /**
   * Where the marked elements were last laid out, for a change to move them
   * from; null when there is nothing to move: the container is skipped, or
   * this change is its first reading (heard before its size observer's first
   * report), which reads them now.
   */
  #placedBefore(): Map<HTMLElement, Placed> | null {
    if (this.#skipped) {
      return null;
    }
    if (this.#placed === null) {
      this.firstRead();
      return null;
    }
    return this.#placed;
  }

  /** Every place is new and none of it is a change to animate (the container resized). */
  reread() {
    this.#drawn = null;
    if (this.#placed === null) {
      this.firstRead();
    } else if (!this.#skipped) {
      this.#placed = placesIn(this.#node);
      this.#readColumns(this.#placed);
      this.#stood([...this.#fades.keys()]);
      this.#heardAt = new Set();
    }
  }

  get node(): HTMLElement {
    return this.#node;
  }

  /** Where each box in flight is drawn, from `release` for the change's `plan`. */
  #drawn: Map<HTMLElement, { carry?: Carry; h?: number; w?: number }> | null =
    null;

  /**
   * A change's first step, in the frame's callbacks before it lays the
   * change out (`heard`): where each box in flight is drawn, read off its
   * own run, and every such run dropped, so the frame lays each box out at
   * its own size for `plan` to read.
   */
  release() {
    if (this.#skipped || this.#placed === null) {
      return;
    }
    this.#drawn = this.#releaseEdges();
  }

  /**
   * The change, read on the layout the frame has just done (the shared size
   * observer's delivery, `inside`): every decision first, reading only, and
   * every style the writes need, in one go; it answers the writes, which the
   * delivery runs once every site there has read. Read in the frame's
   * callbacks instead, after the update that changed the rows, its places
   * laid the page out there (decision-pages (o): `offsetParent` 2x 8–18ms
   * and a clip's style 20–28ms, a reply's frame at 4x). Read and written a
   * row at a time, each row's write laid the page out again for the next
   * row's read, ten layouts in the update that opened a tree.
   */
  plan(): (() => void) | undefined {
    const placed = this.#placedBefore();
    if (!placed) {
      return;
    }
    const unmoved = this.#nothingMoved(placed);
    this.#heardAt = new Set();
    if (unmoved) {
      this.#drawn = null;
      // A name changed in a row sizes its grid's columns, and no row.
      this.#readColumns(placed);
      this.#stood([...this.#fades.keys()]);
      return;
    }
    const still = !motionOk.current;
    const drawn = this.#drawn ?? new Map();
    this.#drawn = null;
    // A row that left past a fold in flight is copied where it was drawn
    // (`#departures`): read with the frame's layout, before any fold is stood
    // where it set out from.
    const drawnNow =
      flightsIn(this.#node).length > 0 &&
      [...placed.keys()].some((element) => !element.isConnected)
        ? drawnPlaces(this.#node)
        : null;
    const now = placesIn(this.#node);
    this.#next = now;
    const scrolled = this.#anchor(now);
    this.#view = null;
    const plan: Plan = {
      carried: [],
      slides: [],
      stops: [],
      edges: [],
      spans: [],
    };
    const arrivals: [HTMLElement, number][] = [];
    /** Where its rows can be seen: read once, for the first row that moves, arrives or leaves. */
    let seen: Seen | undefined;
    const seenNow = (): Seen => {
      seen ??= seenIn(this.#node);
      return seen;
    };
    for (const [element, place] of now) {
      if (element.hasAttribute("data-flip-anchor")) {
        continue;
      }
      const was = placed.get(element);
      if (was && !still) {
        this.#travel(
          element,
          was,
          place,
          drawn.get(element),
          scrolled,
          plan,
          seenNow
        );
      } else if (
        !was &&
        (place.ref === this.#node || placed.has(place.ref)) &&
        onScreen(element, seenNow())
      ) {
        arrivals.push([element, place.h]);
      }
    }
    const departures = this.#departures(
      placed,
      now,
      drawnNow,
      scrolled,
      seenNow
    );
    if (this.#ownClock) {
      const drawnOn = this.#lines;
      const looks = copyLooksOf(
        this.#node,
        placed,
        departures,
        (parent) => drawnOn.get(parent) ?? null
      );
      const cells = new Map(
        [...placed.keys()].map((row) => [row, this.#cellsDrawn(row)])
      );
      this.#readColumns(now);
      return this.#onOneClock(this.#ownClock, {
        arrivals,
        cells,
        looks,
        departures,
        now,
        plan,
      });
    }
    const looks = copyLooksOf(
      this.#node,
      placed,
      departures,
      linesIn(this.#node)
    );
    // Every style the writes need, in one pass. An element under a slide or
    // its hold has its own transforms as the slide began (`Move.own`,
    // `Move.bare`): read with its hold dropped instead, the drop laid the
    // page out under the read.
    const own = plan.slides.map((slide) => {
      const move = this.#moves.get(slide.element);
      return move
        ? { translate: move.own, bare: move.bare }
        : transformsOf(getComputedStyle(slide.element));
    });
    // A box with a fold in flight inside moves its edge by its clip: its
    // sizes are read with the fold where it set out from, and held at them
    // by its height it would cut the fold off where it is drawn.
    const shrinks = plan.edges.map((edge) =>
      edge.to < edge.from && !edge.carry && !holdsFlight(edge.element)
        ? shrinkOf(getComputedStyle(edge.element))
        : null
    );
    const spans = plan.spans.map((span) => {
      const styles = getComputedStyle(span.element);
      return {
        placed: styles.position === "absolute" || styles.position === "fixed",
        margin: Number.parseFloat(styles.marginRight),
      };
    });
    return () =>
      this.#write(plan, {
        arrivals,
        looks,
        departures,
        now,
        own,
        shrinks,
        spans,
        still,
      });
  }

  /**
   * The rows this change took away where they could be seen, each with where
   * it was drawn: a scroll this change made moves the content under the
   * viewport, and the copy with it. One drawn where nobody saw it leaves no
   * copy. `drawn`: where a fold in flight was stood for the reading
   * (`pastFolds`), the places as drawn this frame, so a row that left past
   * the fold is copied where the fold had moved it (`foldShift`).
   */
  #departures(
    placed: Map<HTMLElement, Placed>,
    now: Map<HTMLElement, Placed>,
    drawn: Map<HTMLElement, Placed> | null,
    scrolled: number,
    seen: () => Seen
  ): [HTMLElement, Placed, { x: number; y: number }][] {
    const departures: [HTMLElement, Placed, { x: number; y: number }][] = [];
    for (const [element, was] of placed) {
      const gone = !(
        now.has(element) ||
        element.isConnected ||
        element.hasAttribute("data-flip-anchor")
      );
      if (gone && (was.ref === this.#node || now.has(was.ref))) {
        const held = heldBy(this.#moves.get(element));
        const shift = drawn ? foldShift(was, placed, now, drawn) : 0;
        const at = { x: held.x, y: held.y + scrolled + shift };
        const top = this.#viewTop() + was.cy + at.y;
        const band = seen();
        if (top + was.h > band.top && top < band.bottom) {
          departures.push([element, was, at]);
        }
      }
    }
    return departures;
  }

  /**
   * A change of a list on its own clock (`reflow`'s `clock`), its reads done:
   * the clock is asked, and the writes answered put all of it on that one
   * run, each row from where it is drawn. What stays slides, its cells with
   * their columns (`data-flip-cell`), what arrives fades in where it stands,
   * what left fades out where it was drawn; no row is cut, as the edge its
   * owner moves uncovers and covers them. A change
   * that comes while the last one runs takes up every row under way with its
   * own, a row that comes back from the copy it left, and lets the other
   * copies go, so one change's are drawn at a time. With no clock the change
   * lands whole.
   */
  #onOneClock(
    ownClock: () => ReflowClock | null,
    {
      arrivals,
      cells,
      looks,
      departures,
      now,
      plan,
    }: {
      arrivals: [HTMLElement, number][];
      /** Where the cells of each row that was there are drawn (`#cellsDrawn`). */
      cells: ReadonlyMap<HTMLElement, number[]>;
      looks: Map<HTMLElement, CopyLook>;
      departures: [HTMLElement, Placed, { x: number; y: number }][];
      now: Map<HTMLElement, Placed>;
      plan: Plan;
    }
  ): () => void {
    const places = () => {
      this.#placed = now;
      this.#next = null;
    };
    if (
      arrivals.length + departures.length + plan.slides.length === 0 &&
      plan.stops.length === 0
    ) {
      return () => {
        places();
        this.#stood([...this.#fades.keys()]);
      };
    }
    const clock = ownClock();
    const shifts = [...now.keys()].flatMap((row) =>
      this.#cellMoves(row, cells.get(row) ?? [])
    );
    const shown = (element: HTMLElement): number => {
      const fade = this.#fades.get(element);
      return fade ? (drawnBy(fade, opacityOf) ?? 1) : 1;
    };
    const slides = [...plan.slides, ...plan.carried];
    const fades = [...this.#fades.keys()]
      .filter((element) => now.has(element))
      .map((element) => ({ element, from: shown(element) }));
    for (const [element] of arrivals) {
      if (element.dataset.flipEnter === "own" || handedOver(element)) {
        continue;
      }
      const left = [...this.#leaving.values()].find(
        (one) => one.key !== undefined && one.key === element.dataset.key
      );
      const place = now.get(element);
      fades.push({
        element,
        from: left ? (drawnBy(left.fade, opacityOf) ?? 0) : 0,
      });
      if (left && place && Math.abs(left.y - place.cy) > 0.5) {
        slides.push({ element, x: left.x - place.cx, y: left.y - place.cy });
      }
      shifts.push(...this.#cellMoves(element, left?.cells ?? []));
    }
    const goes = departures.map(([element, was, at]) => ({
      at,
      cells: cells.get(element) ?? [],
      element,
      from: shown(element),
      was,
    }));
    const own = slides.map(({ element }) => {
      const move = this.#moves.get(element);
      return move
        ? { translate: move.own, bare: move.bare }
        : transformsOf(getComputedStyle(element));
    });
    return () => {
      for (const { element } of goes) {
        this.#holdCells(element);
      }
      this.#letGo([...plan.stops, ...slides.map((slide) => slide.element)]);
      places();
      this.#stood(clock ? fades.map((row) => row.element) : []);
      if (!clock) {
        return;
      }
      slides.forEach(({ element, x, y }, i) => {
        this.#slide(element, x, y, own[i], clock);
        // Over what comes and goes on its way, and on a ground, so no row's
        // words are read through another's (design.css).
        element.dataset.flipOver = "";
        this.#over.add(element);
      });
      this.#slideCells(shifts, clock);
      for (const { element, from } of fades) {
        this.#arrives(element, from, clock, goes.length > 0);
      }
      for (const { at, cells: drawn, element, from, was } of goes) {
        this.#leaves(
          element,
          was,
          at,
          drawn,
          looks.get(element),
          from,
          clock,
          fades.length > 0 ? "first" : undefined
        );
      }
    };
  }

  /** The last change's runs are let go of where they stand: the slides of `moved`, every cell's, every fade, and its copies with their rows' places. */
  #letGo(moved: readonly HTMLElement[]): void {
    for (const element of moved) {
      this.#stop(element);
    }
    for (const { runs } of this.#cellRuns.values()) {
      for (const run of runs) {
        run.cancel();
      }
    }
    this.#cellRuns.clear();
    for (const element of this.#over) {
      // One that left takes it into its copy: it goes on the ground it was
      // drawn on, over the rows it was passing.
      if (element.isConnected) {
        delete element.dataset.flipOver;
      }
    }
    this.#over.clear();
    for (const [copy, { fade }] of this.#leaving) {
      fade.cancel();
      copy.remove();
    }
    this.#leaving.clear();
    for (const [element, fade] of this.#fades) {
      fade.cancel();
      this.#coming.add(element);
    }
    this.#fades.clear();
  }

  /** A row fades in from how much of it was drawn, on its list's own clock, and is `#coming` until it has. */
  #arrives(
    element: HTMLElement,
    from: number,
    clock: ReflowClock,
    othersLeave: boolean
  ): void {
    const fade = fadeOn(
      standsOn(element),
      from,
      1,
      clock,
      othersLeave ? "second" : undefined
    );
    trackAnimation(this.#fades, element, fade);
    fade.finished.then(
      () => {
        delete element.dataset.comingIn;
      },
      () => {
        /* taken up, or let go, by the next change */
      }
    );
  }

  /** A row that left, on its list's own clock: its copy fades from how much of it was drawn, under the rows that slide over its place. */
  #leaves(
    element: HTMLElement,
    was: Placed,
    at: { x: number; y: number },
    cells: number[],
    look: CopyLook | undefined,
    from: number,
    clock: ReflowClock,
    half: "first" | undefined
  ): void {
    const copy = copyOf(this.#node, element, was, at, look);
    if (!copy) {
      return;
    }
    standInStep(copy);
    copy.style.zIndex = element.dataset.flipOver === undefined ? "-2" : "-1";
    copy.style.opacity = "0";
    const fade = fadeOn(copy, from, 0, clock, half);
    this.#leaving.set(copy, {
      cells,
      fade,
      key: element.dataset.key,
      x: was.cx + at.x,
      y: was.cy + at.y,
    });
    fade.finished.then(
      () => {
        this.#leaving.delete(copy);
        copy.remove();
      },
      () => {
        /* let go by the next change */
      }
    );
  }

  /** A change's writes (`plan`), in the delivery once every site there has read. */
  #write(
    plan: Plan,
    {
      arrivals,
      looks,
      departures,
      now,
      own,
      shrinks,
      spans,
      still,
    }: {
      arrivals: [HTMLElement, number][];
      looks: Map<HTMLElement, CopyLook>;
      departures: [HTMLElement, Placed, { x: number; y: number }][];
      now: Map<HTMLElement, Placed>;
      own: Transforms[];
      shrinks: (Shrink | null)[];
      spans: { margin: number; placed: boolean }[];
      still: boolean;
    }
  ) {
    for (const element of [
      ...plan.stops,
      ...plan.slides.map((s) => s.element),
    ]) {
      this.#stop(element);
    }
    // A caller's clock (`reflowOn`): every move of this change starts at
    // its start, on its timing, rather than the batch's.
    const clock = this.#takeClock();
    const travels = (animation: Animation, distance: number): Animation =>
      clock ? onClock(animation, clock) : heldToTravel(animation, distance);
    plan.slides.forEach((slide, i) => {
      this.#slide(slide.element, slide.x, slide.y, own[i], clock);
    });
    // What moves in this batch, for when its room is made (`arrival`).
    const moving: Animation[] = [];
    const slid = plan.slides.map((slide) => this.#moves.get(slide.element));
    const room = (): number => {
      let last = 0;
      for (const animation of [
        ...moving,
        ...slid.flatMap((move) => (move?.animation ? [move.animation] : [])),
      ]) {
        const end = animation.effect?.getComputedTiming().endTime;
        if (typeof end === "number") {
          last = Math.max(last, end);
        }
      }
      return last;
    };
    plan.edges.forEach((edge, i) => {
      const { carry } = edge;
      let animation: Animation;
      let clip: boolean;
      if (carry) {
        // CSS can't: it carries on a run a change found under way, on that run's own clock.
        animation = edge.element.animate(carry.frames, carry.timing);
        animation.startTime = carry.start;
        ({ clip } = carry);
      } else {
        animation = travels(
          edgeOf(edge.element, edge.from, edge.to, shrinks[i]),
          Math.abs(edge.to - edge.from)
        );
        clip = !shrinks[i]?.paints;
      }
      edgeSizes.set(animation, { from: edge.from, to: edge.to, clip });
      moving.push(animation);
      trackAnimation(this.#edges, edge.element, animation);
    });
    plan.spans.forEach((span, i) => {
      const animation = travels(
        spanOf(span.element, span.from, span.to, spans[i]),
        Math.abs(span.to - span.from)
      );
      moving.push(animation);
      trackAnimation(this.#spans, span.element, animation);
    });
    for (const [element, height] of arrivals) {
      arrival(element, still, height, room);
    }
    for (const [element, was, at] of departures) {
      departure(this.#node, element, was, at, still, looks.get(element));
    }
    this.#placed = now;
    this.#next = null;
  }

  /**
   * The container's own scroll anchoring, in place of the browser's (off on
   * every reflow container): the content the reader sees at the top of the
   * view moved (a tree opening in a list higher up), so the container
   * scrolls by as much and that content stays where it is drawn. The
   * browser's anchoring scrolls the same way, but after this has placed
   * every slide from where rows were drawn, so each was moved twice: the
   * whole rail jumped by the change and slid back. Here the scroll is made
   * first and every move, copy and edge is read with it. Returns how far it
   * scrolled.
   *
   * The anchor is content in view (`anchorIn`), as CSS's own anchoring
   * picks it. Taken as the first box at or below the view's top wherever it
   * stood, it was the box after a tall one that held the whole view: rows
   * added at the end of the phone sheet's Recent (one box of the rail, the
   * home's own reflow) pushed the projects' head below them down, and the
   * rail scrolled by each screen of rows it added, so the next screen came
   * at once, nine in a flick, and the list ran off to its end.
   */
  #anchor(now: Map<HTMLElement, Placed>): number {
    const node = this.#node;
    // The scroll the rows were drawn at: content that got shorter may have
    // had the browser clamp it already, in the layout reading the places.
    // The scroll it leaves is kept here, read before anything is written:
    // read after the change's writes, it laid the page out again.
    const before = this.#scroll;
    if (before <= 0 || this.#placed === null) {
      this.#scroll = node.scrollTop;
      return this.#scroll - before;
    }
    const anchor = anchorIn(
      { placed: this.#placed, now },
      { top: before, bottom: before + node.clientHeight },
      { was: 0, now: 0 }
    );
    if (anchor && Math.abs(anchor.now - anchor.was) >= 0.5) {
      node.scrollTop = before + anchor.now - anchor.was;
    }
    this.#scroll = node.scrollTop;
    return this.#scroll - before;
  }

  /**
   * Its rows as this frame's change moves them, for a container around it
   * to anchor on (`anchorIn`): where they were and where they are now,
   * against its padding box. None where it is not moving them this frame,
   * or scrolls them itself.
   */
  get moving(): {
    placed: Map<HTMLElement, Placed>;
    now: Map<HTMLElement, Placed>;
    inset: number;
  } | null {
    return this.#placed && this.#next && this.#scroll === 0
      ? { placed: this.#placed, now: this.#next, inset: this.#node.clientTop }
      : null;
  }

  /** The reader (or a page) scrolled: rows are drawn at this scroll now. */
  scrolled() {
    if (!this.#skipped) {
      this.#scroll = this.#node.scrollTop;
    }
  }

  /**
   * Where each box mid-tween is drawn, read off its own run (`drawnBy`); its
   * tween is dropped so the frame lays it out at its natural size. Every box
   * is read before any tween is dropped.
   */
  #releaseEdges() {
    const drawn = new Map<
      HTMLElement,
      { carry?: Carry; h?: number; w?: number }
    >();
    for (const [element, animation] of this.#edges) {
      // A box whose edge moves by its clip is laid out at the size it is
      // bound for, and drawn to where the clip's bottom inset puts its edge:
      // above that size (growing) or below it (shrinking). Read from the
      // size it is laid out at now, a tree folded while it opened (its group
      // already out of the flow) was taken for drawn 81px above its own top,
      // and the fold "grew" it from there, clipping its parent row away
      // until it had closed. One that moves by its height is drawn as tall
      // as its run holds it.
      const hidden = drawnBy(animation, clipOf) ?? 0;
      const sizes = edgeSizes.get(animation);
      const start = animation.startTime;
      const whole = sizes?.clip
        ? sizes.to
        : (drawnBy(animation, pxOf("height")) ?? sizes?.to ?? 0);
      drawn.set(element, {
        h: whole - hidden,
        // In flight on its batch's clock: carried if it is bound the same way.
        carry:
          sizes && start !== null && animation.playState === "running"
            ? {
                ...sizes,
                frames: framesOf(animation),
                start: Number(start),
                timing: animation.effect?.getTiming() ?? travel(),
              }
            : undefined,
      });
    }
    for (const [element, animation] of this.#spans) {
      const w = drawnBy(animation, pxOf("width"));
      drawn.set(element, {
        ...drawn.get(element),
        ...(w === null ? {} : { w }),
      });
    }
    for (const animation of [
      ...this.#edges.values(),
      ...this.#spans.values(),
    ]) {
      animation.cancel();
    }
    this.#edges.clear();
    this.#spans.clear();
    return drawn;
  }

  /** What a change does to one element, decided with reads only (`plan`). */
  #travel(
    element: HTMLElement,
    was: Placed,
    place: Placed,
    drawn: { carry?: Carry; h?: number; w?: number } | undefined,
    scrolled: number,
    plan: Plan,
    seen: () => Seen
  ) {
    const step = heldBy(this.#moves.get(element));
    // Read against the container itself, a place is in its content: a scroll
    // this change made (`#anchor`) moved the content under the viewport, so
    // it is drawn that much further down than its place says.
    const shift = place.ref === this.#node ? scrolled : 0;
    const x = was.x + step.x - place.x;
    const y = was.y + shift + step.y - place.y;
    const moved =
      was.ref === place.ref &&
      (was.x !== place.x || Math.abs(was.y + shift - place.y) > 0.01);
    if (!moved && (step.x !== 0 || step.y !== 0)) {
      plan.carried.push({ element, ...step });
    }
    if (moved && (Math.abs(x) > 0.5 || Math.abs(y) > 0.5)) {
      if (unseen(this.#viewTop(), place, y, seen())) {
        plan.stops.push(element);
      } else {
        plan.slides.push({ element, x, y });
      }
    } else if (moved) {
      // Laid out where it is drawn (a change turned back before its slide
      // started): whatever slide it was waiting on is dropped, not run late.
      plan.stops.push(element);
    }
    if (!hasEdges(element)) {
      return;
    }
    // Held at the drawn size until the batch starts, so the edge leaves on
    // the frame the rows after it do; one in flight to this same size
    // carries on, on its own clock (`Carry`).
    const carry = drawn?.carry;
    const tall = drawn?.h ?? was.h;
    if (carry && Math.abs(carry.to - place.h) <= 0.5) {
      plan.edges.push({ element, from: carry.from, to: carry.to, carry });
    } else if (Math.abs(tall - place.h) > 0.5) {
      plan.edges.push({ element, from: tall, to: place.h });
    }
    const wide = drawn?.w ?? was.w;
    if (Math.abs(wide - place.w) > 0.5) {
      plan.spans.push({ element, from: wide, to: place.w });
    }
  }

  /** `own`: its own transforms, read with its hold dropped (`change`). */
  #slide(
    element: HTMLElement,
    x: number,
    y: number,
    own: Transforms,
    clock: ReflowClock | null = null
  ) {
    // The first frames hold it with a style, which their layout reads. An
    // animation started in the same update runs off the main thread, and the
    // frame is drawn, and counted as a layout shift, as though it had
    // jumped. The slide takes over from the same place when the batch starts
    // (`atTravel`), on the batch's clock.
    //
    // An element with no transform of its own, which is nearly every row,
    // slides on `transform`. On `translate` instead, a slide under a box
    // whose edge moves by its clip (`edgeOf`, the change's own boxes round
    // it) took the clip off the compositor, and the page restyled and
    // re-layered every frame of every change in the rail (a looping clip
    // over a sliding child: 195 frames in 4s on the page's own thread on
    // `translate`, 66 on `transform`, 66 with neither; scale fleet). One
    // with a transform of its own (a control's centring, a chip's scale)
    // slides on `translate`, composed with its own: added where it has a
    // `translate`, which Chrome then runs on the page's own thread (the
    // trace's `compositeFailed` 16, `kEffectHasNonReplaceCompositeMode`).
    const move: Move = { x, y, own: own.translate, bare: own.bare };
    this.#moves.set(element, move);
    const go = (at: number, pace: Pace) => {
      const slide = own.bare
        ? paced(
            pace,
            { transform: `translate(${x}px, ${y}px)` },
            { transform: "translate(0px, 0px)" },
            Math.hypot(x, y)
          )
        : paced(
            pace,
            { translate: `${x}px ${y}px` },
            { translate: "0px 0px" },
            Math.hypot(x, y)
          );
      // CSS can't: it slides between two places read off the page, on its batch's start and pace.
      const animation = element.animate(slide.frames, {
        ...slide.timing,
        composite:
          own.translate === "none" || own.translate === "" ? "replace" : "add",
      });
      animation.startTime = at;
      move.animation = animation;
      move.share = slide.share;
      animation.finished.then(
        () => {
          if (this.#moves.get(element) === move) {
            this.#moves.delete(element);
          }
          animation.cancel();
        },
        () => {
          /* superseded by the next slide */
        }
      );
    };
    // On a caller's clock it starts in this delivery, where the change is
    // read and before the frame is painted, so no hold is needed.
    if (clock) {
      go(clock.start, {
        clock: { duration: clock.duration, easing: clock.easing },
        close: false,
        speed: null,
      });
      return;
    }
    element.style.translate = offsetTranslate(own.translate, x, y);
    move.hold = atTravel((at, pace) => {
      move.hold = undefined;
      element.style.translate = "";
      go(at, pace);
    });
  }

  /** Whatever slide or hold the element is under, dropped where it stands. */
  #stop(element: HTMLElement) {
    const move = this.#moves.get(element);
    if (!move) {
      return;
    }
    if (move.hold !== undefined) {
      move.hold();
      element.style.translate = "";
    }
    move.animation?.cancel();
    this.#moves.delete(element);
  }
}

function trackAnimation(
  running: Map<HTMLElement, Animation>,
  element: HTMLElement,
  animation: Animation
) {
  running.set(element, animation);
  animation.finished.then(
    () => {
      if (running.get(element) === animation) {
        running.delete(element);
      }
      animation.cancel();
    },
    () => {
      /* superseded by the next change */
    }
  );
}

/**
 * Sent (`reread`) to a `reflow` container, and every one around it, by an
 * owner that moves its contents itself (a group relay, a fold): every
 * place is re-read as it now stands, so what that owner removed and added
 * is not taken for a change to animate.
 */
export const REFLOW_REREAD = "reflow:reread";

/**
 * The `reflow` container at `node`, if it is one, and every one around it,
 * the nearest first. What moves rows with no change to the DOM a container
 * hears (a fold, a relay driving its groups' heights) moves them for every
 * container around it too, so each of them reads its rows again when it
 * lets go (`reread`): otherwise its next change starts them from where they
 * stood before. Told to the Sessions list alone, a tab switch left the home
 * around it holding the Working tab's height for it, and the next tree
 * opened there grew the list from that height, its clip hiding every row
 * under the tree for most of a second.
 */
export function reflowsFrom(node: Element | null): HTMLElement[] {
  const found: HTMLElement[] = [];
  for (
    let at = node?.closest<HTMLElement>("[data-reflow]") ?? null;
    at;
    at = at.parentElement?.closest<HTMLElement>("[data-reflow]") ?? null
  ) {
    found.push(at);
  }
  return found;
}

/** Each container reads its rows where they stand now, animating nothing. */
export function reread(containers: HTMLElement[]): void {
  for (const container of containers) {
    container.dispatchEvent(new Event(REFLOW_REREAD));
  }
}

/**
 * Every container that heard a change in this update, placed from the
 * innermost out. A container inside another is a box of the outer one, and
 * until the inner one has placed its own rows its last change's edges are
 * still applied: the outer one read the inner box at the size it was
 * leaving (a tree reopened in the home list mid-fold was read as still
 * folded), placed nothing under it, and the rail jumped once the inner one
 * caught up.
 */
const changed = new Map<Reflow, number>();
/**
 * Once a frame: every container that heard a change since the last frame
 * lets go of its boxes in flight in the frame's callbacks (`release`), and
 * reads where its rows are on the layout that frame does, in the shared size
 * observer's delivery (`plan`), before it paints. Read in the microtask
 * behind each update, a list's places were read right after that update
 * wrote them: a streaming session rewrites a row's words with every message,
 * and each one laid the page out on the spot (`offsetParent` alone
 * 487–500ms a 20s two-pane stream). Read in the frame's callbacks, they laid
 * the page out there, ahead of the frame's own layout. A frame's worth of
 * changes is one reading, and nothing is drawn where it jumped to.
 *
 * Its writes in the delivery (edges, arrivals) resize boxes another observer
 * measures (virtua's rows, holding a tool group's list), after the frame
 * delivered their depth: with nothing shallower delivered, the page raised
 * "ResizeObserver loop completed with undelivered notifications"
 * (virtua-tail). The root reports in that delivery (`deliverWithRoot`), so
 * every box the writes resize is deeper and delivered again in the frame.
 * A list changed from a frame's own callbacks would be read the frame after;
 * nothing changes one there (their frame callbacks write styles this does
 * not hear, or stand outside every list).
 */
function heard(state: Reflow, depth: number): void {
  if (state.skipped || state.resting) {
    return;
  }
  if (changed.size === 0) {
    requestAnimationFrame(() => {
      const order = [...changed].sort((a, b) => b[1] - a[1]);
      changed.clear();
      const settles = [...settling];
      settling.clear();
      for (const settle of settles) {
        settle();
      }
      const sizes = reflowSizes();
      for (const [each, at] of order) {
        if (!each.resting) {
          each.release();
          due.set(each, at);
          // Observed again, it reports in this frame's delivery, where
          // its change is read (`plan`).
          sizes.observe(each.node);
        }
      }
      if (due.size > 0) {
        deliverWithRoot();
      }
    });
  }
  changed.set(state, depth);
}

/**
 * The containers whose change is read in the next delivery (`plan`), by
 * their nesting: placed from the innermost out, all read before any writes.
 */
const due = new Map<Reflow, number>();
/** Each container's width as its last report gave it: a new one is read again whole (`reread`). */
const widths = new WeakMap<Element, number>();
let sizesOfReflows: FrameObserver | undefined;
/**
 * Every `reflow` container's size observer. A container that changed width
 * (a window, the rail's width) has every place new, and none of it a change
 * to animate: read again on the layout the resize made. Its height alone is
 * its rows' own doing, which the change that made it places. A container
 * with a change due reads it there (`plan`), on the frame's own layout, and
 * its writes run with every site's.
 */
const reflowSizes = (): FrameObserver => {
  sizesOfReflows ??= frameObserver(null, {
    inside: (entries) => {
      const reported = new Set<Element>();
      for (const entry of entries) {
        reported.add(entry.target);
        const state = states.get(entry.target);
        const { width } = entry.contentRect;
        if (state && widths.get(entry.target) !== width) {
          widths.set(entry.target, width);
          // A change heard in the same frame is no change to animate
          // either: its places were read at the old width, so every box
          // would travel from it. The side pane's Library, its count of
          // what stands past the foot changing as the pane slid to its
          // width, had its regions' width run from the pane's last width
          // every frame, the cards flipping columns with it at rest.
          due.delete(state);
          state.reread();
        }
      }
      const order = [...due]
        .filter(([state]) => reported.has(state.node))
        .sort((a, b) => b[1] - a[1]);
      const writes: (() => void)[] = [];
      for (const [state] of order) {
        due.delete(state);
        const write = state.plan();
        if (write) {
          writes.push(write);
        }
      }
      return writes.length > 0
        ? () => {
            for (const write of writes) {
              write();
            }
          }
        : undefined;
    },
  });
  return sizesOfReflows;
};

/** Writes that the next change must read rows after (`beforeReflow`). */
const settling = new Set<() => void>();

/**
 * Runs `settle` once, before the next change reads where rows are: in the
 * frame's callbacks after the update that made it (`heard`), which come after
 * everything the update set off (Svelte starts a transition in a microtask
 * of its own). A fold's turns are read here (motion/branch `afterWrites`):
 * read in a microtask of their own, a fold's rows were read before the
 * transition that holds them out of the layout, and laid out a tree of
 * forty in the click.
 */
export function beforeReflow(settle: () => void): void {
  settling.add(settle);
}

/** Each `reflow` container's state, by its element (`skippedAt`). */
const states = new WeakMap<Element, Reflow>();

/**
 * Tells a `reflow` container its contents are being handed over: what it
 * holds is swapped for what it holds for someone else, both built already
 * (a composer handed the next conversation shows that one's offer). Nothing
 * arrived or left, so nothing it hears until the frame after is animated,
 * and it reads its places again behind that frame: read in the switch, every
 * place in it laid the page out mid-update, the pane coming in with it.
 */
export function handOver(container: HTMLElement): void {
  states.get(container)?.rest();
}

/**
 * Puts the next change a `reflow` container hears on a caller's clock: its
 * slides, edges and spans start at `clock.start` on the document timeline
 * and travel over `clock.duration` on `clock.easing`, rather than on the
 * batch's start and pace, so they run as one with motion of the caller's
 * own (the top bar making room for the sidebar's toggle as the sidebar
 * slides). Arrivals and departures keep their own entrance and exit. A
 * clock no change takes before it would have ended is dropped. Every other
 * change, and every other caller's, is placed as before.
 */
export function reflowOn(container: HTMLElement, clock: ReflowClock): void {
  states.get(container)?.useClock(clock);
}

/**
 * Whether the `reflow` container around `node` is not being rendered (an
 * ancestor skips its content: the home board put away under a conversation),
 * or `node` stands in a surface nobody sees (`data-offscreen`, motion/rest:
 * a kept sheet at rest, a pane put away). Nothing in it can be seen moving,
 * and measuring it lays it out. Asked by whatever moves rows of its own
 * inside a container (motion/branch) and by a word that would morph
 * (MorphText), and answered from what the page already says, with nothing
 * read off its layout. The phone's sidebar, built at rest and laid out
 * unseen, opened each tree its idle build drew as a list in view does, its
 * rows measured as they came: 78ms of forced layouts at 4x CPU in the
 * seconds its build ran.
 */
export function skippedAt(node: Element): boolean {
  if (node.closest("[data-offscreen]")) {
    return true;
  }
  const container = node.closest<HTMLElement>("[data-reflow]");
  return (container && states.get(container)?.skipped) ?? false;
}

/** How many elements up to the root: a container's nesting. */
const depthOf = (node: Element): number => {
  let depth = 0;
  for (let at = node.parentElement; at; at = at.parentElement) {
    depth += 1;
  }
  return depth;
};

/** A node that takes room: an element not marked out of the flow (`outOfFlowIn`), or text with something to show. */
const takesRoom = (node: Node, box: Node): boolean =>
  (node.nodeType === Node.ELEMENT_NODE && !outOfFlowIn(node, box)) ||
  (node.nodeType === Node.TEXT_NODE && Boolean(node.textContent?.trim()));

/**
 * Whether a change heard in a container can have moved a row: anything but
 * nodes coming and going that take no room — the anchors a block leaves
 * behind (Svelte's comments), empty text. A composer handed to the next
 * conversation renders that conversation's offer where the last one's
 * stood, and with neither drawing a card, the swap was those anchors alone:
 * every tab switch read every place in the stack, and the page's layout
 * with it, for a change that moved nothing.
 */
const canMove = (record: MutationRecord, box: Node): boolean =>
  !(movesNothing(record) || outOfFlowIn(record.target, box)) &&
  (record.type !== "childList" ||
    [...record.addedNodes, ...record.removedNodes].some((node) =>
      takesRoom(node, box)
    ));

/** Whether `record` put `element`, or what holds it, in the page. */
const isPutBack = (record: MutationRecord, element: HTMLElement): boolean =>
  [...record.addedNodes].some((node) => node.contains(element));

/** A list's rows moved as they change, for as long as `node` stands. */
const reflows =
  (
    on: readonly string[],
    clock?: () => ReflowClock | null
  ): Attachment<HTMLElement> =>
  (node) => {
    hearFolds();
    readStylesAhead();
    const state = new Reflow(node, clock);
    const watching = watchRendered(node, (shown) => state.rendered(shown));
    states.set(node, state);
    const depth = depthOf(node);
    const watcher = new MutationObserver((records) => {
      // A row put elsewhere while it arrives (a re-sort) has arrived: put
      // back in the page, a stylesheet's animation starts over.
      for (const element of arriving) {
        if (records.some((record) => isPutBack(record, element))) {
          arrived(element);
        }
      }
      const moving = records.filter((record) => canMove(record, node));
      if (moving.length > 0) {
        state.hear(moving);
        heard(state, depth);
      }
    });
    watcher.observe(node, sizingChanges(on));
    // Its width read again, and its changes read, on the frame's own layout
    // (`reflowSizes`).
    const sizes = reflowSizes();
    sizes.observe(node);
    const readAgain = () => state.reread();
    node.addEventListener(REFLOW_REREAD, readAgain);
    const scrolled = () => state.scrolled();
    node.addEventListener("scroll", scrolled, { passive: true });
    return () => {
      node.removeEventListener(REFLOW_REREAD, readAgain);
      node.removeEventListener("scroll", scrolled);
      watcher.disconnect();
      sizes.unobserve(node);
      due.delete(state);
      // Changed and gone within a frame, it was observed again from that frame, for good.
      changed.delete(state);
      watching.stop();
    };
  };

/**
 * A list's own element, spread on it: the mark its style reads (design.css
 * `data-reflow`: it is the containing block of what is drawn in it, and the
 * browser's scroll anchoring is off, for it anchors its own scroll,
 * `#anchor`), and the attachment that moves its rows.
 *
 * `on`: the attributes inside it that carry a state its rows' sizes follow
 * (motion/sizing): heard as a class turning is, each named by its site.
 *
 * `data-flip-cell` on what stands in a row's columns, with `clock`: it
 * slides sideways as its column takes a new width; `"cut"` on the box round
 * a name its column cuts (CELLS).
 *
 * `clock`: the list stands in an edge its owner moves (a menu in the
 * composer's card, composer-stack `OpenedCard`), and each change of it runs
 * whole on the clock asked for it here, the edge's own, in the frame the
 * change is laid out in: what stays slides, and what arrives and leaves only
 * fades, as the edge uncovers it (`Reflow` `#onOneClock`). Null lands it.
 */
export function reflow({
  clock,
  on = [],
}: {
  clock?: () => ReflowClock | null;
  on?: readonly string[];
} = {}): { "data-reflow": ""; [attachment: symbol]: Attachment<HTMLElement> } {
  return { "data-reflow": "", [createAttachmentKey()]: reflows(on, clock) };
}
