/**
 * How an element comes and goes: Svelte's `in:`, `out:` and `transition:`
 * say when, and keep it on the page while it goes; the stylesheet moves it
 * (design.css `data-turns`). A look is what it stands in while it is away:
 * unseen, and with motion wanted, moved, scaled, blurred or cut too.
 *
 * It is one transition both ways, so what is turned back part way goes on
 * from where it is drawn. A keyframe entrance can't be: Chromium (159)
 * starts no transition on a property an animation is drawing.
 *
 * What comes is styled away once, before it is let in, and all that came in
 * one update are styled together. `@starting-style` would say so without the
 * mark, but it plays on every element drawn for the first time: one that
 * mounts with everything round it, one a keyed list moved, one shown again
 * after `display: none`. Svelte calls an `in:` only for what its own block
 * brings in.
 */
import { detach } from "@cawco/core/detach";
import type { TransitionConfig } from "svelte/transition";
import type { DurationToken, EaseToken } from "#lib/tokens/token-names.js";
import { dur, motionOk } from "./motion/curves.svelte";
import { plays, styleRan } from "./motion/style-ran";

/** Inline styles, by CSS property name. */
type Styles = Record<string, string>;

/** What an element stands in while it is away, and how long the way takes. */
export interface Away {
  /** Asked back part way, once it stands in the flow again: what else the leave moved. */
  back?: () => void;
  /** Out of a blur, or into one (`--skeleton-reveal-blur`), on its own clock. */
  blur?: boolean;
  /** The clip it is away in, and the one it stands in: two shapes of one kind. */
  cut?: { away: string; stands: string };
  /** Its curve; `--ease-out` unless said. */
  ease?: EaseToken;
  /** Its opacity away; 0 unless said. With less motion always 0. */
  fade?: number;
  /** Read as it starts to leave: what takes it out of the flow ({@link lifting}). */
  lift?: () => Styles;
  /** The duration it takes. */
  over: DurationToken;
  /** Its `scale` away. */
  scale?: string;
  /** Its `translate` away. */
  translate?: string;
  /** How long it waits before it comes, ms. */
  waits?: number;
}

/** What Svelte asks at each turn, both ways: read again every time, where options would be kept. */
type Turns = () => TransitionConfig;

/** The elements on their way, and the mark of each one's last turn. */
const turning = new WeakMap<HTMLElement, symbol>();
/** Come in this update, to be styled away together (`letIn`). */
let coming: HTMLElement[] = [];

const OWN = [
  "over",
  "ease",
  "wait",
  "fade",
  "translate",
  "scale",
  "cut",
  "rest",
  "ink",
  "haze",
  "size",
];

/** The look on the element, for the stylesheet: its kinds as `data-turns`, its values as its own properties. */
function dress(node: HTMLElement, look: Away): void {
  const moves = motionOk.current;
  const say = (name: string, value: string | undefined) =>
    value === undefined
      ? node.style.removeProperty(`--turn-${name}`)
      : node.style.setProperty(`--turn-${name}`, value);
  say("over", `var(${look.over})`);
  say("ease", `var(${look.ease ?? "--ease-out"})`);
  say("wait", look.waits ? `${look.waits}ms` : undefined);
  say("fade", moves ? look.fade?.toString() : undefined);
  say("translate", moves ? look.translate : undefined);
  say("scale", moves ? look.scale : undefined);
  say("cut", moves ? look.cut?.away : undefined);
  say("rest", moves ? look.cut?.stands : undefined);
  node.dataset.turns = [
    moves && look.translate && "move",
    moves && look.scale && "scale",
    moves && look.cut && "cut",
    moves && look.blur && "blur",
  ]
    .filter(Boolean)
    .join(" ");
}

/**
 * One in a blur runs by keyframes, which set out from their own first frame:
 * turned part way, they set out from where it is drawn.
 */
function drawnAt(node: HTMLElement): void {
  const { filter, opacity, scale } = getComputedStyle(node);
  node.style.setProperty("--turn-ink", opacity);
  node.style.setProperty("--turn-haze", filter);
  node.style.setProperty("--turn-size", scale);
}

/**
 * Goes on by `look` from where it is drawn, out of a blur or not. A
 * transition sets out from nothing an animation was drawing (Chromium 159),
 * so one that was in a blur is first held as it is drawn.
 */
function goesOnBy(node: HTMLElement, look: Away): void {
  const blurred = node.dataset.turns?.includes("blur");
  if (look.blur || blurred) {
    drawnAt(node);
  }
  if (blurred && !look.blur) {
    node.dataset.turns = "held";
    getComputedStyle(node).getPropertyValue("opacity");
  }
}

const undress = (node: HTMLElement): void => {
  turning.delete(node);
  delete node.dataset.turns;
  delete node.dataset.turnsAway;
  for (const name of OWN) {
    node.style.removeProperty(`--turn-${name}`);
  }
};

/** Let go of once what the stylesheet runs on it has run, unless it has turned again. */
function stands(node: HTMLElement): void {
  const mine = Symbol("turn");
  turning.set(node, mine);
  styleRan(node).then(() => {
    if (turning.get(node) === mine) {
      undress(node);
    }
  });
}

/** Everything that came in this update, styled away by one read and let in. */
function letIn(): void {
  const now = coming;
  coming = [];
  // The read styles the page, every one of them with it.
  const drawn = now.find((node) => node.isConnected);
  if (drawn) {
    getComputedStyle(drawn).getPropertyValue("opacity");
  }
  for (const node of now) {
    // One already on its way out again is left to go.
    if (node.dataset.turnsAway === "coming") {
      delete node.dataset.turnsAway;
      stands(node);
    }
  }
}

function comes(node: HTMLElement, look: Away): void {
  if (turning.has(node)) {
    // Asked back part way: it goes on from where it is drawn.
    goesOnBy(node, look);
    dress(node, look);
    delete node.dataset.turnsAway;
    stands(node);
    return;
  }
  dress(node, look);
  if (look.blur && motionOk.current) {
    stands(node);
    return;
  }
  turning.set(node, Symbol("turn"));
  node.dataset.turnsAway = "coming";
  if (coming.push(node) === 1) {
    queueMicrotask(letIn);
  }
}

function goes(node: HTMLElement, look: Away): void {
  const back = look.lift ? lift(node, look.lift) : undefined;
  if (turning.has(node)) {
    goesOnBy(node, look);
  }
  dress(node, { ...look, waits: undefined });
  if (look.cut) {
    // Whole until now, it had no shape to be cut from.
    getComputedStyle(node).getPropertyValue("clip-path");
  }
  turning.set(node, Symbol("turn"));
  node.dataset.turnsAway = "going";
  whenAskedBack(node, () => {
    back?.();
    look.back?.();
    if (node.dataset.turnsAway === "going") {
      if (look.blur) {
        drawnAt(node);
      }
      delete node.dataset.turnsAway;
      stands(node);
    }
  });
}

/** Runs `back` as Svelte takes back the `inert` it set on a node it lets go: the node is asked for again. */
function whenAskedBack(node: HTMLElement, back: () => void): void {
  const watch = new MutationObserver(() => {
    if (!node.inert) {
      watch.disconnect();
      back();
    }
  });
  watch.observe(node, { attributes: true, attributeFilter: ["inert"] });
}

/** Writes what `read` answers on `node`; called, each property takes back what it held inline before. */
function lift(node: HTMLElement, read: () => Styles): () => void {
  const held = Object.entries(read()).map(([prop, value]) => {
    const was = [
      prop,
      node.style.getPropertyValue(prop),
      node.style.getPropertyPriority(prop),
    ] as const;
    node.style.setProperty(prop, value);
    return was;
  });
  return () => {
    for (const [prop, value, priority] of held) {
      if (value) {
        node.style.setProperty(prop, value, priority);
      } else {
        node.style.removeProperty(prop);
      }
    }
  };
}

/**
 * An outro that lifts its node as it starts to leave: `read` reads where it
 * stands and answers the inline styles that take it out of the flow (or the
 * pointer's way, or onto a stack of its own). Asked for again while it
 * leaves (a refused password answered sooner than the fade), Svelte brings
 * the same node back, and it is set down: left lifted, whatever lay behind
 * it took its presses. For a leave the stylesheet moves, a look's `lift`.
 */
export function lifting(
  node: HTMLElement,
  read: () => Styles,
  config: TransitionConfig
): TransitionConfig {
  whenAskedBack(node, lift(node, read));
  return config;
}

/**
 * `node` comes and goes by the look `by` (read at each turn, where it is a
 * function: Svelte asks an `out:` once and keeps the answer, so a look that
 * turns on which way it goes is one; null, and this turn plays nothing), for
 * whichever of `in:`, `out:` and `transition:` asked. A leave is read at once, where it stands as its
 * update begins; one where nothing is rendered (an ancestor skips its
 * content: the home board put away under a conversation) goes at once: there
 * is no fade to see, and reading where it stands would lay it out.
 */
export function turns(
  node: HTMLElement,
  by: Away | (() => Away | null)
): Turns {
  const turn = (): TransitionConfig => {
    const look = typeof by === "function" ? by() : by;
    if (!look) {
      return { duration: 0 };
    }
    if (!node.inert) {
      comes(node, look);
    } else if (node.checkVisibility()) {
      goes(node, look);
    } else {
      return { duration: 0 };
    }
    return {
      duration: dur(look.over) + (node.inert ? 0 : (look.waits ?? 0)),
    };
  };
  // Now, where it stands as its update begins.
  let first = node.inert ? turn() : null;
  return () => {
    const config = first ?? turn();
    first = null;
    return config;
  };
}

/**
 * One that stays mounted comes and goes as {@link turns} has it: `away`, it
 * stands unseen until it is let in, from the side `look` then says.
 */
export function turned(node: HTMLElement, away: boolean, look: Away): void {
  if (!away) {
    comes(node, look);
    return;
  }
  dress(node, look);
  node.dataset.turnsAway = "going";
  const mine = Symbol("turn");
  turning.set(node, mine);
  styleRan(node).then(() => {
    // Gone, not on its way: it comes from its look's own side.
    if (turning.get(node) === mine) {
      turning.delete(node);
    }
  });
}

/**
 * Where a leaving node stands, pinned there out of the flow and out of the
 * pointer's way (its offset parent is `position: relative`): {@link lifting}'s
 * lift for every view that hands its place to another.
 */
export const pinned =
  (node: HTMLElement, more?: () => Record<string, string>) =>
  (): Record<string, string> => ({
    position: "absolute",
    top: `${node.offsetTop}px`,
    left: `${node.offsetLeft}px`,
    width: `${node.offsetWidth}px`,
    // Its margin is in where it stands already.
    margin: "0",
    "pointer-events": "none",
    ...more?.(),
  });

/**
 * Where a leaving node stands, by its box on the screen against its frame's
 * (its offset parent, else its parent), in logical sides: {@link lifting}'s
 * lift for a node that may be scaled or scrolled sideways in its row (a
 * suggestion chip), where its offsets would not say where it is drawn.
 */
export const pinnedAtBox =
  (node: HTMLElement) => (): Record<string, string> => {
    const box = node.getBoundingClientRect();
    const frame = (
      node.offsetParent ?? node.parentElement
    )?.getBoundingClientRect();
    return {
      position: "absolute",
      "inset-inline-start": `${box.left - (frame?.left ?? 0)}px`,
      "inset-block-start": `${box.top - (frame?.top ?? 0)}px`,
      "inline-size": `${box.width}px`,
      margin: "0",
    };
  };

/**
 * A fade, in or out, with or without motion: over --duration-fast unless
 * said, as what stands in one cell with what takes its place crosses it.
 * Svelte hands a directive given nothing `{}`.
 */
export const fades = (
  node: HTMLElement,
  over?: DurationToken | object
): Turns =>
  turns(node, { over: typeof over === "string" ? over : "--duration-fast" });

/**
 * Something that appears in place (a problem under a field, a notice in a
 * footer) fades up rather than popping in.
 */
export const appear = (node: HTMLElement): Turns =>
  fades(node, "--duration-base");

/**
 * A floating tag coming and going over the transcript's foot ("Jump to
 * latest", the catch-up): it rises 8px and grows from .96 as it fades in,
 * and sinks back out. `over` is its duration: --duration-slow in, --duration-base
 * out. Without motion it only fades.
 */
export const rise = (
  node: HTMLElement,
  over: "--duration-slow" | "--duration-base"
): Turns =>
  turns(node, { over, scale: "0.96", translate: "0 var(--spacing-rise)" });

/**
 * One view handing its place to another — a document to the next, a reader
 * to its editor (a skeleton hands its place by `reveal`/`revealOut`): the two cross-fade
 * over --duration-fast. The one leaving is taken out of the flow as it starts,
 * pinned where it stands (its parent is `position: relative`), so the box is only ever the size of
 * what arrives and a height morph around it has one change to follow.
 * Opacity only, so it runs with or without motion.
 */
export const crossIn = (node: HTMLElement): Turns => fades(node);
export const crossOut = (node: HTMLElement): Turns => crossOutWith(node);

/**
 * {@link crossOut} with more of the lift, read with it (a height it is held
 * at). Never a directive itself: Svelte calls a transition with its params,
 * `{}` when none are given, as the second argument.
 */
export const crossOutWith = (node: HTMLElement, more?: () => Styles): Turns =>
  turns(node, { lift: pinned(node, more), over: "--duration-fast" });

/** Words that change where they stand, out of a blur and into one. */
export const clears = (node: HTMLElement, over: DurationToken): Turns =>
  turns(node, { blur: true, over });

/** The reveal's look and clock, both ways. */
const VEIL = {
  blur: true,
  ease: "--ease-in-out",
  over: "--duration-slow",
} as const;

/**
 * The reveal (transitions.dev Skeleton loader and reveal, DESIGN.md
 * Skeleton): a skeleton handing its place to what it stood for. Both layers
 * run on one clock, --duration-slow on --ease-in-out: the content
 * fades up out of a --skeleton-reveal-blur blur while the skeleton fades out
 * into one. Every swap from a skeleton to its content takes it: `in:reveal`
 * on what arrives, and `out:revealOut` on the skeleton where it leaves the
 * flow, or `out:reveal` where the two already share one cell. With reduced
 * motion the swap is at once, as the recipe's guard has it.
 */
export const reveal = (node: HTMLElement): TransitionConfig | Turns =>
  motionOk.current ? turns(node, VEIL) : { duration: 0 };

/**
 * A skeleton leaving by its {@link reveal}, taken out of the flow where it
 * stands as it starts (pinned there, as {@link crossOut} pins), so the box
 * is only ever the size of what arrives. With reduced motion it goes at once.
 */
export const revealOut = (node: HTMLElement): TransitionConfig | Turns =>
  motionOk.current
    ? turns(node, { ...VEIL, lift: pinned(node) })
    : { duration: 0 };

/**
 * {@link reveal} for an element the page moves itself, by the stylesheet
 * (design.css `animate-unveil`, `animate-veil`): `in`, content unveiled where
 * its skeleton stood (`out:reveal` beside it in its cell, or a skeleton row
 * a `reflow` list lets go); `out`, the skeleton's cover that stays mounted.
 */
export function revealOn(node: Element, way: "in" | "out"): void {
  detach(
    plays(
      node,
      way === "in" ? "motion-safe:animate-unveil" : "motion-safe:animate-veil"
    ),
    "revealOn"
  );
}
