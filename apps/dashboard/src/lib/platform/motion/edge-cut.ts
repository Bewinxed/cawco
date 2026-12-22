/**
 * A composer's field whose height changes are drawn by its clip, never by
 * its layout (motion/grow-cut). Its layout takes each change in one frame;
 * what the eye sees moves on the compositor:
 *
 * - the box's foot is cut off by `clip-path: inset()`, composed with the
 *   box's own clip, the cut moving from where the foot was drawn to where
 *   it now stands;
 * - the slice of the box's foot (`foot`: its hairline, its round corners,
 *   its shadow) is drawn under it, moving with the cut by `transform`: a
 *   clip hides all past its edge, the shadow with it.
 *
 * A box standing on its foot that grows upward (a docked composer's shell)
 * is cut across its head instead (`side: "head"`), its slice the head's.
 * A box with no clip of its own is left open on its other sides as far as
 * its shadow reaches. A translucent box is cut `flush`: along the slice's
 * inner edge, square there, so no strip of it is drawn twice.
 *
 * The keyframes are sampled a frame apart from the change's own curve, so
 * the cut and the slice stand where it puts them, each on one animation of
 * its own.
 */

import { easingOf } from "./curves.svelte";

/** One motion the cut draws: `from` px cut off the box's foot, moving to `to`. */
interface Run {
  /** When it started, on the document's timeline (ms). */
  at: number;
  curve: (t: number) => number;
  from: number;
  ms: number;
  to: number;
}

/** The box's own clip, the cut composed into the inset of its cut side. */
interface Base {
  bottom: string;
  /** Its rounding by corner (px, from the top left round), where it has no clip of its own. */
  corners: number[] | null;
  left: string;
  right: string;
  round: string;
  top: string;
}

/** The keyframes are sampled this far apart (ms): a frame at 60Hz. */
export const FRAME = 1000 / 60;
const INSET = /^inset\((.*)\)$/u;
/** One shadow of a computed `box-shadow`: its offsets, blur and spread. */
const SHADOW = /(-?[\d.]+)px (-?[\d.]+)px ([\d.]+)px (-?[\d.]+)px/gu;
const SPACES = /\s+/u;

export interface EdgeCutOptions {
  /**
   * The box is cut along the slice's inner edge, square there, and the
   * slice draws that strip alone: nothing is drawn twice where a
   * translucent box would show both.
   */
  flush?: boolean;
  /**
   * The slice of its foot drawn under it while it is cut: an empty element
   * beside it (an earlier sibling, so the box paints over it), placed and
   * styled here from the box's own look.
   */
  foot?: () => HTMLElement | null;
  /** The box's height as laid out now (px). */
  height: () => number;
  /**
   * What draws the box's look, where the box only holds it (a field in
   * the touch area round it, which also draws its focus edge): the slice
   * wears its fill, border, rounding and shadow.
   */
  look?: () => HTMLElement;
  /** The edge the cut moves: its foot (by default), or its head for a box that stands on its foot. */
  side?: "foot" | "head";
}

const now = (): number => {
  const time = document.timeline.currentTime;
  return typeof time === "number" ? time : performance.now();
};

/** A run's cut at `t`. */
const cutOf = (run: Run, t: number): number => {
  const p = Math.min(Math.max((t - run.at) / run.ms, 0), 1);
  return run.from + (run.to - run.from) * run.curve(p);
};

/** How far past its box a computed `box-shadow` draws, on its farthest side (px). */
function shadowReach(shadow: string): number {
  let reach = 0;
  for (const [, x, y, blur, spread] of shadow.matchAll(SHADOW)) {
    const out = Number(blur) + Number(spread);
    reach = Math.max(
      reach,
      Math.abs(Number(x)) + out,
      Math.abs(Number(y)) + out
    );
  }
  return Math.ceil(reach);
}

/**
 * The box's own `inset()` clip as its four sides and its rounding; with
 * none, open on each side as far as its look's shadow reaches, rounded as
 * its look is, grown by as much.
 */
function baseOf(box: HTMLElement, look: HTMLElement): Base {
  const style = getComputedStyle(box);
  const inset = INSET.exec(style.clipPath)?.[1];
  if (inset) {
    const [sides = "0px", round] = inset.split(" round ");
    const [top = "0px", right = top, bottom = top, left = right] = sides
      .trim()
      .split(SPACES);
    return {
      top,
      right,
      bottom,
      left,
      corners: null,
      round:
        round ??
        [
          style.borderTopLeftRadius,
          style.borderTopRightRadius,
          style.borderBottomRightRadius,
          style.borderBottomLeftRadius,
        ].join(" "),
    };
  }
  const drawn = look === box ? style : getComputedStyle(look);
  const reach = shadowReach(drawn.boxShadow);
  const open = `${-reach}px`;
  const corners = [
    drawn.borderTopLeftRadius,
    drawn.borderTopRightRadius,
    drawn.borderBottomRightRadius,
    drawn.borderBottomLeftRadius,
  ].map((radius) => (Number.parseFloat(radius) || 0) + reach);
  return {
    top: open,
    right: open,
    bottom: open,
    left: open,
    corners,
    round: corners.map((radius) => `${radius}px`).join(" "),
  };
}

/** A flush slice's clip: its shadow stops at the seam, so it never darkens the box. */
const sliceClip = (head: boolean, reach: string): string =>
  head
    ? `inset(${reach} ${reach} 0px ${reach})`
    : `inset(0px ${reach} ${reach} ${reach})`;

/** The box's clip with `edge` px cut off its head or its foot. */
const insetAt = (
  base: Base,
  edge: number,
  head: boolean,
  round: string
): string =>
  head
    ? `inset(${edge}px ${base.right} ${base.bottom} ${base.left} round ${round})`
    : `inset(${base.top} ${base.right} ${edge}px ${base.left} round ${round})`;

/** The rounding of a flush cut: square on the side it cuts. */
function flushRound(base: Base, head: boolean): string {
  if (!base.corners) {
    return base.round;
  }
  const [topLeft, topRight, bottomRight, bottomLeft] = base.corners;
  const corners = head
    ? [0, 0, bottomRight, bottomLeft]
    : [topLeft, topRight, 0, 0];
  return corners.map((radius) => `${radius}px`).join(" ");
}

/**
 * An edge the box draws on a pseudo-element inside it, showing now.
 */
function drawnEdge(box: HTMLElement): CSSStyleDeclaration | null {
  for (const pseudo of ["::after", "::before"]) {
    const edge = getComputedStyle(box, pseudo);
    if (
      edge.content !== "none" &&
      edge.content !== "normal" &&
      (Number.parseFloat(edge.borderBottomWidth) || 0) > 0 &&
      Number.parseFloat(edge.opacity) >= 0.5
    ) {
      return edge;
    }
  }
  return null;
}

export class EdgeCut {
  readonly #box: HTMLElement;
  readonly #options: EdgeCutOptions;
  /** The run a change of content set off; one at a time. */
  #run: Run | null = null;
  #base: Base | null = null;
  #drawn: Animation[] = [];
  /** The foot slice as placed for this cut, and how tall it is. */
  #foot: { node: HTMLElement; height: number } | null = null;

  constructor(box: HTMLElement, options: EdgeCutOptions) {
    this.#box = box;
    this.#options = options;
  }

  /** How much is cut off the foot now. */
  cutNow(): number {
    return this.#run ? cutOf(this.#run, now()) : 0;
  }

  /**
   * The content changed the box's size: the cut runs from `from` px to `to`
   * over `ms`, in place of the run the last change set off; it starts at
   * the time returned, for the clock that ends it (`stop`).
   */
  change(next: {
    from: number;
    to: number;
    ms: number;
    easing: string;
  }): number {
    const at = now();
    this.#run = {
      at,
      ms: next.ms,
      curve: easingOf(next.easing),
      from: next.from,
      to: next.to,
    };
    this.#draw();
    return at;
  }

  /** The run let go: nothing cut. */
  stop(): void {
    if (this.#run) {
      this.#run = null;
      this.#draw();
    }
  }

  /**
   * Reads how the slice of the cut side is placed and dressed from the
   * box's look, for this cut: read again at each draw, as a box standing on
   * its foot has its head somewhere new after each change. Returns how to
   * place it, so every read is made before anything is written.
   */
  #readFoot(): (() => { height: number; node: HTMLElement }) | null {
    const node = this.#options.foot?.() ?? null;
    if (!node) {
      return null;
    }
    const box = this.#box;
    const style = getComputedStyle(this.#options.look?.() ?? box);
    const line = drawnEdge(box) ?? style;
    const head = this.#options.side === "head";
    const [start, end] = head
      ? [style.borderTopLeftRadius, style.borderTopRightRadius]
      : [style.borderBottomLeftRadius, style.borderBottomRightRadius];
    const height =
      Math.max(Number.parseFloat(start) || 0, Number.parseFloat(end) || 0) + 1;
    const reach = `${-shadowReach(style.boxShadow)}px`;
    const dress = {
      left: `${box.offsetLeft}px`,
      top: `${box.offsetTop}px`,
      width: `${box.offsetWidth}px`,
      height: `${height}px`,
      backgroundColor: style.backgroundColor,
      backdropFilter: style.backdropFilter,
      boxShadow: style.boxShadow,
      borderStyle: "solid",
      borderColor: head ? line.borderTopColor : line.borderBottomColor,
      borderWidth: head
        ? `${line.borderTopWidth} ${line.borderRightWidth} 0 ${line.borderLeftWidth}`
        : `0 ${line.borderRightWidth} ${line.borderBottomWidth} ${line.borderLeftWidth}`,
      borderRadius: head ? `${start} ${end} 0 0` : `0 0 ${end} ${start}`,
      clipPath: this.#options.flush ? sliceClip(head, reach) : "",
    };
    return () => {
      Object.assign(node.style, dress);
      node.dataset.cut = "";
      return { node, height };
    };
  }

  /** What a draw reads, all before it writes: the box's clip, its height, and how to place the slice. */
  #read(): {
    base: Base;
    boxHeight: number;
    placeFoot: (() => { height: number; node: HTMLElement }) | null;
  } {
    const look = this.#options.look?.() ?? this.#box;
    return {
      base: this.#base ?? baseOf(this.#box, look),
      placeFoot: this.#readFoot(),
      boxHeight: this.#options.height(),
    };
  }

  /** The box's clip and its slice's place at each of `times`. */
  #cutFrames(
    run: Run,
    times: number[],
    offsetOf: (t: number) => number,
    { base, boxHeight }: { base: Base; boxHeight: number }
  ): { clip: Keyframe[]; slice: Keyframe[] } {
    const head = this.#options.side === "head";
    const flush = this.#options.flush === true;
    const round = flush ? flushRound(base, head) : base.round;
    const foot = this.#foot;
    // With a slice the box's own last pixel row is cut too: the slice's
    // hairline stands there, and its shadow past it. Flush, the box is cut
    // where the slice begins.
    const seam = flush ? (foot?.height ?? 0) : 1;
    const clip: Keyframe[] = [];
    const slice: Keyframe[] = [];
    for (const t of times) {
      const cut = cutOf(run, t);
      const offset = offsetOf(t);
      clip.push({
        offset,
        clipPath: insetAt(base, foot ? cut + seam : cut, head, round),
      });
      if (foot) {
        const at = head ? cut : boxHeight - cut - foot.height;
        slice.push({ offset, transform: `translateY(${at}px)` });
      }
    }
    return { clip, slice };
  }

  /**
   * Draws the run from now to its end: the box's clip and the slice, one
   * animation each.
   */
  #draw(): void {
    // Everything read before anything is written: the cancels below leave
    // the box's style stale.
    const run = this.#run;
    const read = run ? this.#read() : null;
    for (const animation of this.#drawn) {
      animation.cancel();
    }
    this.#drawn = [];
    if (!(run && read)) {
      this.#base = null;
      if (this.#foot) {
        delete this.#foot.node.dataset.cut;
        this.#foot = null;
      }
      return;
    }
    const { base, boxHeight, placeFoot } = read;
    this.#base = base;
    this.#foot = placeFoot?.() ?? null;
    const start = now();
    const end = run.at + run.ms;
    const span = Math.max(end - start, 1);
    const times: number[] = [];
    for (let t = start; t < end; t += FRAME) {
      times.push(t);
    }
    times.push(end);
    const offsetOf = (t: number) => (t - start) / span;
    const foot = this.#foot;
    const { clip, slice } = this.#cutFrames(run, times, offsetOf, {
      base,
      boxHeight,
    });
    // It ends as the clock that lets go of it does (`stop`).
    const timing = { duration: span, easing: "linear" };
    const play = (node: HTMLElement, frames: Keyframe[]) => {
      // CSS can't: its cut is worked out for every frame, between heights read off the page.
      const animation = node.animate(frames, timing);
      animation.startTime = start;
      this.#drawn.push(animation);
    };
    play(this.#box, clip);
    if (foot) {
      play(foot.node, slice);
    }
  }
}
