/**
 * Where a piece's words stand: its runs of words, and each run's lines at
 * their ink. One walk for both halves of a skeleton: the capture bones each
 * run where its ink stands (routes/dev/bones/ink-bones.ts), and the browser
 * counts each run's lines once the real piece has landed, so the next
 * skeleton of that slot is drawn with as many lines (SkeletonOf, shape.ts).
 *
 * A run is the words a box lays out in its own lines: those an element
 * holds itself or through inline parts, never those of a part laid out as a
 * box of its own (a block, a flex or grid item, an inline-block), which is
 * walked as a run of its own. So a heading's words beside its count, a
 * button's words beside its icon, and a figure set in an inline-block (a
 * morphing numeral) are each a run. Runs are found in document order, which
 * is the order the capture records them in.
 *
 * Only what the piece shows counts: each line is cut to the boxes that clip
 * it inside the piece (an `overflow` other than visible: a truncated name,
 * an output cut at its height with a fade), words hidden from sight
 * (`sr-only`, clipped to a px) are no ink, and a run with no line left in
 * sight is no run. A button is walked into like any element, its own
 * surface boned where it has one; media and the other form controls are
 * boned as one box.
 */

import { FORM_CONTROLS } from "@cawco/core/pin-name";

/** Elements boned as one box: their box is their ink. */
const MEDIA: ReadonlySet<string> = new Set(["img", "svg", "video", "canvas"]);
const CONTROLS: ReadonlySet<string> = new Set(FORM_CONTROLS);

/** Under this many px across or down, what a box clips to shows nothing: `sr-only`'s one px. */
const UNSEEN = 2;

/** What the walk leaves out, as boneyard's own snapshot is told. */
export interface WalkConfig {
  excludeSelectors?: string[];
  excludeTags?: string[];
}

/** One line a run sets: its words' extent, capitals' top to baseline. */
export interface InkLine {
  base: number;
  left: number;
  right: number;
  top: number;
}

/** Every run of words under `root` with a line in sight, in document order. */
export function findRuns(root: Element, config?: WalkConfig): Element[] {
  const runs: Element[] = [];
  const clips = new Clips(root);
  for (const child of root.children) {
    walk(child, config, runs, clips, true);
  }
  return runs;
}

function walk(
  node: Element,
  config: WalkConfig | undefined,
  runs: Element[],
  clips: Clips,
  top: boolean
) {
  if (!shown(node)) {
    return;
  }
  const tag = node.tagName.toLowerCase();
  if (
    isBox(node) ||
    config?.excludeTags?.includes(tag) ||
    config?.excludeSelectors?.some((selector) => node.matches(selector))
  ) {
    return;
  }
  // An inline part's words are its box's: only a box (or a part the root
  // holds itself) sets lines of its own.
  if ((top || boxed(node)) && inkLines(node, clips).length > 0) {
    runs.push(node);
  }
  for (const child of node.children) {
    walk(child, config, runs, clips, false);
  }
}

/** Laid out as a box of its own: not inline, or media, which is an atomic box. */
export const boxed = (node: Element): boolean => {
  const { display } = getComputedStyle(node);
  return (
    MEDIA.has(node.tagName.toLowerCase()) ||
    (display !== "inline" && display !== "contents")
  );
};

/**
 * Boned as one box, its box its ink: media, and a form control other than a
 * button (an input's words are no text the page holds). A button is walked
 * into like any element: its surface where it has one, its words, its
 * marks.
 */
export function isBox(node: Element): boolean {
  const tag = node.tagName.toLowerCase();
  return MEDIA.has(tag) || (CONTROLS.has(tag) && tag !== "button");
}

/**
 * The words `run` lays out in its own lines: each text it holds that no
 * part laid out as a box of its own holds, and none hidden from sight.
 */
export function ownTexts(run: Element): Text[] {
  const texts: Text[] = [];
  const walker = document.createTreeWalker(run, NodeFilter.SHOW_ALL, {
    acceptNode: (node) => {
      if (node instanceof Text) {
        return node.data.trim()
          ? NodeFilter.FILTER_ACCEPT
          : NodeFilter.FILTER_SKIP;
      }
      if (!(node instanceof Element)) {
        return NodeFilter.FILTER_REJECT;
      }
      return node === run || !(boxed(node) || !shown(node))
        ? NodeFilter.FILTER_SKIP
        : NodeFilter.FILTER_REJECT;
    },
  });
  for (let t = walker.nextNode(); t; t = walker.nextNode()) {
    if (t instanceof Text) {
      texts.push(t);
    }
  }
  return texts;
}

/** It holds a part laid out as a box of its own, in sight: its words are not all it shows. */
export function holdsBox(run: Element): boolean {
  for (const inner of run.querySelectorAll("*")) {
    if (shown(inner) && boxed(inner)) {
      return true;
    }
  }
  return false;
}

export function shown(node: Element): boolean {
  const style = getComputedStyle(node);
  return (
    style.display !== "none" &&
    style.visibility !== "hidden" &&
    style.opacity !== "0"
  );
}

/** A box's edges in the viewport, px. */
export interface Rect {
  bottom: number;
  left: number;
  right: number;
  top: number;
}

const clipsX = (style: CSSStyleDeclaration) => style.overflowX !== "visible";
const clipsY = (style: CSSStyleDeclaration) => style.overflowY !== "visible";

/** It clips what it holds to a box under a px or two: what it holds is hidden from sight (`sr-only`). */
export function clipsAway(node: Element): boolean {
  const style = getComputedStyle(node);
  if (!(clipsX(style) || clipsY(style))) {
    return false;
  }
  const { width, height } = node.getBoundingClientRect();
  return (
    (clipsX(style) && width < UNSEEN) || (clipsY(style) && height < UNSEEN)
  );
}

/**
 * What each element under a root shows of itself: the boxes that clip it
 * inside the root (each `overflow` other than visible, at its padding box,
 * on the axis it clips), met. An absolute box escapes the clips of the
 * boxes between it and the box it is placed in; a fixed one every clip.
 * Each element's clip is found once per walk.
 */
export class Clips {
  readonly #root: Element;
  readonly #held = new Map<Element, Rect | null>();

  constructor(root: Element) {
    this.#root = root;
  }

  /** What `node`'s own content shows: its clip, then its own box's, where it clips. */
  inside(node: Element): Rect | null {
    const outer = this.of(node);
    const style = getComputedStyle(node);
    if (!(clipsX(style) || clipsY(style))) {
      return outer;
    }
    const r = node.getBoundingClientRect();
    const left = r.left + node.clientLeft;
    const top = r.top + node.clientTop;
    const own: Rect = {
      left: clipsX(style) ? left : Number.NEGATIVE_INFINITY,
      right: clipsX(style) ? left + node.clientWidth : Number.POSITIVE_INFINITY,
      top: clipsY(style) ? top : Number.NEGATIVE_INFINITY,
      bottom: clipsY(style) ? top + node.clientHeight : Number.POSITIVE_INFINITY,
    };
    return meet(outer, own);
  }

  /** What clips `node` itself: the boxes round it inside the root; null where none does. */
  of(node: Element): Rect | null {
    if (this.#held.has(node)) {
      return this.#held.get(node) ?? null;
    }
    let clip: Rect | null = null;
    const { position } = getComputedStyle(node);
    if (position !== "fixed") {
      let parent = node.parentElement;
      // An absolute box is clipped by the box it is placed in and what
      // clips that, not by the static boxes between.
      if (position === "absolute") {
        while (
          parent &&
          parent !== this.#root &&
          getComputedStyle(parent).position === "static"
        ) {
          parent = parent.parentElement;
        }
      }
      if (parent && parent !== this.#root && this.#root.contains(parent)) {
        clip = this.inside(parent);
      }
    }
    this.#held.set(node, clip);
    return clip;
  }
}

/** Two clips met; null is no clip. */
export function meet(a: Rect | null, b: Rect | null): Rect | null {
  if (!(a && b)) {
    return a ?? b;
  }
  return {
    left: Math.max(a.left, b.left),
    right: Math.min(a.right, b.right),
    top: Math.max(a.top, b.top),
    bottom: Math.min(a.bottom, b.bottom),
  };
}

/** A face's capital H: where its ink starts above the baseline, and its box's ascent. */
export interface Capital {
  ascent: number;
  ink: number;
}

/** One canvas measures every face, each face once (browser only). */
let measure: CanvasRenderingContext2D | null = null;
const capitals = new Map<string, Capital>();

export function capitalOf(holder: Element): Capital | null {
  const { fontStyle, fontWeight, fontSize, fontFamily } =
    getComputedStyle(holder);
  const font = `${fontStyle} ${fontWeight} ${fontSize} ${fontFamily}`;
  const held = capitals.get(font);
  if (held) {
    return held;
  }
  measure ??= document.createElement("canvas").getContext("2d");
  if (!measure) {
    return null;
  }
  measure.font = font;
  // A line fragment's rect is its content area, which starts the font's
  // ascent above its baseline; the capital H's ink is the cap height.
  const h = measure.measureText("H");
  const capital = {
    ascent: h.fontBoundingBoxAscent,
    ink: h.actualBoundingBoxAscent,
  };
  capitals.set(font, capital);
  return capital;
}

/**
 * The run's ink in sight, line by line, top to bottom: each line from its
 * capitals' top to its baseline across its own words (`ownTexts`), cut to
 * what clips them (`clips`, the piece's); a line with nothing left in sight
 * is none.
 */
export function inkLines(run: Element, clips: Clips): InkLine[] {
  const lines = new Map<number, InkLine>();
  for (const text of ownTexts(run)) {
    const holder = text.parentElement;
    const capital = holder ? capitalOf(holder) : null;
    if (!(holder && capital)) {
      continue;
    }
    const clip = clips.inside(holder);
    const range = document.createRange();
    range.selectNodeContents(text);
    for (const fragment of range.getClientRects()) {
      const base = fragment.top + capital.ascent;
      const seen = meet(clip, {
        left: fragment.left,
        right: fragment.right,
        top: base - capital.ink,
        bottom: base,
      });
      if (
        !seen ||
        seen.right - seen.left < 1 ||
        seen.bottom - seen.top < UNSEEN
      ) {
        continue;
      }
      const key = Math.round(base);
      const line = lines.get(key);
      lines.set(key, {
        left: Math.min(line?.left ?? seen.left, seen.left),
        right: Math.max(line?.right ?? seen.right, seen.right),
        top: Math.min(line?.top ?? seen.top, seen.top),
        base: Math.max(line?.base ?? seen.bottom, seen.bottom),
      });
    }
  }
  return [...lines.values()].sort((a, b) => a.base - b.base);
}

/** How many lines in sight each run of words under `root` sets, in document order. */
export function lineCounts(root: Element): number[] {
  const clips = new Clips(root);
  return findRuns(root).map((run) => inkLines(run, clips).length);
}

/** A surface boned as a container: a fill, an image, a rounded edge. */
export function surfaced(style: CSSStyleDeclaration): boolean {
  const fill = style.backgroundColor;
  const edged =
    (Number.parseFloat(style.borderTopWidth) || 0) > 0 &&
    style.borderTopColor !== "rgba(0, 0, 0, 0)" &&
    (Number.parseFloat(style.borderTopLeftRadius) || 0) > 0;
  return (
    (fill !== "rgba(0, 0, 0, 0)" && fill !== "transparent") ||
    style.backgroundImage !== "none" ||
    edged
  );
}
