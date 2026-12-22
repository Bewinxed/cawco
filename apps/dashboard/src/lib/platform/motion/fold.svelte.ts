/**
 * What folds and is no `Fold` (ui/collapsible, design.css `fold`, the kit's
 * one fold from nothing to its content's height and back):
 *
 * - `refolds` and `refold`: a box whose own content changed, from the height
 *   it was drawn at to its new one. Both ends are heights read off the page,
 *   which no stylesheet has.
 * - `unfold`: the fold as a Svelte transition, for what an `{#if}` mounts
 *   and unmounts.
 */
import type { TransitionConfig } from "svelte/transition";
import { animate } from "./animate";
import { dur, ease, easeOut, motionOk } from "./curves.svelte";
import { foldLanded, foldSetOut, reflowsFrom } from "./rows.svelte";

export interface RefoldOptions {
  easing: string;
  ms: number;
}

const running = new WeakMap<HTMLElement, Animation>();

/**
 * Every element a `refold` is moving now, and who hears one start. A
 * `morph` around it (motion/morph) follows it frame by frame instead of
 * tweening: it is a height change no mutation announces, so a tween the
 * morph started for something else (a label, a line of text) and this
 * would each set the box's height, and the box would jump between them.
 */
export const folding = new Set<HTMLElement>();
export const foldStarts = new Set<(node: HTMLElement) => void>();
/**
 * Layouts whose gap an unfolding child brings with it: a flex column's,
 * which a negative margin takes back. A grid's gap stands between its
 * tracks whatever its items' margins, so a child leaving a grid leaves the
 * gap behind until it is gone; what folds in a stack stands in a flex one.
 */
const STACKS = /flex/u;

/** The drawn height now, including a refold in flight. */
const drawn = (node: HTMLElement) => node.getBoundingClientRect().height;

/**
 * Moves `node` from `was`, the height it was drawn at, to its content's
 * height now, or to nothing where it was left with none (`empty`). With
 * reduced motion it is there at once.
 */
export function refold(
  node: HTMLElement,
  was: number,
  { ms, easing }: RefoldOptions,
  empty = false
): void {
  running.get(node)?.cancel();
  running.delete(node);
  // Clipped from the first measurement to the last frame: a clipped box holds
  // its children's margins, so the start, the end and every frame between are
  // read in the same geometry.
  node.style.overflow = "hidden";
  node.style.height = "";
  const to = empty ? 0 : node.offsetHeight;
  const settle = () => {
    node.style.overflow = empty ? "hidden" : "";
    node.style.height = empty ? "0px" : "";
  };
  if (!motionOk.current) {
    settle();
    return;
  }
  // The height moves: every `reflow` around reads past it, from where it
  // set out, until it lands (motion/rows `foldSetOut`).
  foldSetOut(node, [["height", `${was}px`]]);
  for (const heard of foldStarts) {
    heard(node);
  }
  const animation = animate(
    node,
    [
      { height: `${was}px`, overflow: "hidden" },
      { height: `${to}px`, overflow: "hidden" },
    ],
    { duration: ms, easing }
  );
  running.set(node, animation);
  folding.add(node);
  animation.finished.then(
    () => {
      if (running.get(node) === animation) {
        running.delete(node);
        folding.delete(node);
        settle();
        foldLanded(node);
      }
    },
    () => {
      // Superseded by the next one, which owns the node now; cancelled by
      // anything else, nothing moves it any more.
      if (!running.has(node)) {
        folding.delete(node);
        foldLanded(node);
      }
    }
  );
}

/**
 * A box whose own content changes its height when `key` changes (a line
 * whose words are replaced, a row whose status moves onto a line of its
 * own): an attachment that takes it from the height it was drawn at to its
 * new one, so what stands after it moves with it instead of stepping.
 * The height is read before the change is drawn and the move starts after
 * it; the first value only lands.
 */
export function refolds(key: () => unknown, options: RefoldOptions) {
  return (node: HTMLElement) => {
    let was: number | null = null;
    let first = true;
    $effect.pre(() => {
      key();
      was = first ? null : drawn(node);
    });
    $effect(() => {
      key();
      if (first) {
        first = false;
        return;
      }
      if (was !== null && Math.abs(node.offsetHeight - was) > 0.5) {
        refold(node, was, options);
      }
    });
  };
}

/**
 * A fold moves everything after it with no change to the DOM, and a
 * `reflow` around it places rows only when the DOM changes: its picture of
 * where each row stands would stay the one from before the fold, and its
 * next change would slide every row after the fold from there, a jump back
 * and a second slide. While the fold runs, every `reflow` around it reads
 * past it, from where it set out (motion/rows `foldSetOut`); when it ends,
 * each reads the rows where they now stand (`foldLanded`).
 */
function landsOnEnd(node: HTMLElement): void {
  // Found now, while it is in the page: a fold out may end detached.
  const around = reflowsFrom(node.parentElement);
  const ended = () => foldLanded(node, around);
  node.addEventListener("introend", ended, { once: true });
  node.addEventListener("outroend", ended, { once: true });
}

/**
 * A row an `unfold` is moving: the geometry it is bound for, open, and the
 * clock it moves on. A `morph` around it (motion/morph) reads its box with
 * every such row at its end, open or gone, and tweens on the row's clock.
 * Without that, the morph read whatever frame of the fold it caught: Svelte
 * writes an intro's first frame in a microtask of its own
 * (svelte/internal/client/dom/elements/transitions.js), whose order against
 * the morph's MutationObserver microtask is not fixed. Read at that first
 * frame (the row shut) or an outro's (the row still open), the morph held
 * its box at a size the fold then left, and snapped it to the real one when
 * its tween ended: a dialog jumped by the row's height.
 */
export interface Unfolding {
  easing: string;
  /** Its edges open: padding and border widths (px). */
  edges: [string, number][];
  /** Its border-box height open (px). */
  height: number;
  /** Its block-end margin open (px). */
  margin: number;
  ms: number;
}

/**
 * Every row an `unfold` is moving now. Leaving or arriving is read at the
 * time of asking (`leaving`): a bidirectional transition turned back keeps
 * the options it was made with, and with them this entry.
 */
export const unfolding = new Map<HTMLElement, Unfolding>();

/** Svelte makes a row inert for as long as it is on its way out. */
export const leaving = (node: HTMLElement) => node.inert;

/**
 * The same fold for content an `{#if}` mounts and unmounts, as a Svelte
 * transition: `in:unfold` grows it from nothing to its measured height
 * (--duration-slow), `out:unfold` folds it back (--duration-base), fading with the height, so
 * what sits below slides instead of jumping. In a column with a gap, the
 * gap it brings folds with it. `ms` overrides the length (0: no motion).
 * With reduced motion, a fade in place. A tree's rows open and fold on
 * their own primitive (motion/branch).
 */
export function unfold(
  node: HTMLElement,
  { ms }: { ms?: number } = {},
  { direction }: { direction?: "in" | "out" | "both" } = {}
): TransitionConfig {
  landsOnEnd(node);
  if (!motionOk.current) {
    return { duration: dur("--duration-fast"), css: (t) => `opacity: ${t}` };
  }
  const { height } = node.getBoundingClientRect();
  const styles = getComputedStyle(node);
  // Padding and borders fold with the height: a box cannot be drawn shorter
  // than them, so left alone they would pop in and out at the ends.
  const edges = [
    "padding-top",
    "padding-bottom",
    "border-top-width",
    "border-bottom-width",
  ].map((edge): [string, number] => [
    edge,
    Number.parseFloat(styles.getPropertyValue(edge)),
  ]);
  const { parentElement: parent } = node;
  const column =
    parent !== null &&
    parent.childElementCount > 1 &&
    STACKS.test(getComputedStyle(parent).display)
      ? Number.parseFloat(getComputedStyle(parent).rowGap) || 0
      : 0;
  const duration =
    ms ?? dur(direction === "out" ? "--duration-base" : "--duration-slow");
  const margin = Number.parseFloat(styles.marginBlockEnd) || 0;
  unfolding.set(node, {
    height,
    edges,
    margin,
    ms: duration,
    easing: ease("--ease-out"),
  });
  // Arriving it sets out shut, as its first frame stands it; leaving, open.
  // A turn back mid-way keeps where the first set out.
  const shut = !leaving(node);
  foldSetOut(node, [
    ["height", `${shut ? 0 : height}px`],
    ["min-height", "0px"],
    ...edges.map(([edge, px]): [string, string] => [
      edge,
      `${shut ? 0 : px}px`,
    ]),
    ["margin-block-end", `${shut ? -column : margin}px`],
  ]);
  const ended = () => unfolding.delete(node);
  node.addEventListener("introend", ended, { once: true });
  node.addEventListener("outroend", ended, { once: true });
  return {
    duration,
    easing: easeOut,
    css: (t) =>
      [
        "overflow: hidden",
        // A least height of its own (a row's) would hold it open to the
        // end, and it would leave in one frame.
        "min-height: 0px",
        `height: ${(t * height).toFixed(2)}px`,
        ...edges.map(
          ([edge, px]) => `${edge}: ${(t * Number(px)).toFixed(2)}px`
        ),
        `margin-block-end: ${((t - 1) * column).toFixed(2)}px`,
        `opacity: ${t}`,
      ].join("; "),
  };
}
