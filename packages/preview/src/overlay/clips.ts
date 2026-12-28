/**
 * What a page lets show of an element: the one rule for what cuts what,
 * read by Comment mode's marks (frames.ts `clipOf`) and by the design
 * graph's stage (its drawing's ink, its layers and its alignment guides,
 * agent stage-host canvas paint.ts, layers.ts, guides.ts).
 *
 * A box is cut, on each axis apart, by the padding box of every element
 * that holds it whose `overflow` on that axis is not visible or whose paint
 * is contained, and by its own `clip-path` or `clip` and theirs. What holds
 * it follows how it is placed (CSS Positioned Layout): one `absolute` is
 * cut only from what it is placed against up, one `fixed` from what holds a
 * fixed box (a transform, a filter), and one in the top layer by the window
 * alone.
 */
import { drawnBy, isA, styleOf } from "@cawco/core/realm";

/** A box by its edges. */
export interface Edges {
  bottom: number;
  left: number;
  right: number;
  top: number;
}

/** `a` cut to `b`. */
export const cut = (a: Edges, b: Edges): Edges => ({
  left: Math.max(a.left, b.left),
  top: Math.max(a.top, b.top),
  right: Math.min(a.right, b.right),
  bottom: Math.min(a.bottom, b.bottom),
});

export const UNCUT: Edges = {
  left: Number.NEGATIVE_INFINITY,
  top: Number.NEGATIVE_INFINITY,
  right: Number.POSITIVE_INFINITY,
  bottom: Number.POSITIVE_INFINITY,
};

/** What the platform puts in a document's top layer, over every z-index of it: a shown popover and a modal dialog (an element in fullscreen is `:modal` too). */
const TOP_LAYER = ":popover-open, :modal";

/** Whether `el` stands in its document's top layer, whose box escapes every ancestor's clip. */
export const inTopLayer = (el: Element): boolean => el.matches(TOP_LAYER);

const SPACES = /\s+/u;
const COMMAS = /[\s,]+/u;
const INSET = /^inset\((?<sides>.+?)(?:\s+round\s.*)?\)$/u;
const CLIP = /^rect\((?<sides>.+)\)$/u;

/** What `clip-path: inset()` or `clip: rect()` in `style` leaves of box `box` and of all it holds, a side past the box where it is let out; null where `style` has neither, or one whose lengths a computed value doesn't resolve. */
function insetTo(style: CSSStyleDeclaration, box: Edges): Edges | null {
  const { clipPath, position } = style;
  const inset = INSET.exec(clipPath)?.groups?.sides;
  let left: Edges | null = null;
  if (inset) {
    const [top = "", right = top, bottom = top, start = right] =
      inset.split(SPACES);
    const px = (side: string, of: number) =>
      Number.parseFloat(side) * (side.endsWith("%") ? of / 100 : 1);
    const wide = box.right - box.left;
    const tall = box.bottom - box.top;
    left = {
      left: box.left + px(start, wide),
      top: box.top + px(top, tall),
      right: box.right - px(right, wide),
      bottom: box.bottom - px(bottom, tall),
    };
  } else {
    // CSS Masking, "clip": it applies to a box placed `absolute` or `fixed`.
    const rect =
      (position === "absolute" || position === "fixed") &&
      CLIP.exec(style.clip)?.groups?.sides;
    if (rect) {
      const [top = "", right = "", bottom = "", start = ""] =
        rect.split(COMMAS);
      const from = (side: string, corner: number, auto: number) =>
        side === "auto" ? auto : corner + Number.parseFloat(side);
      left = {
        left: from(start, box.left, box.left),
        top: from(top, box.top, box.top),
        right: from(right, box.left, box.right),
        bottom: from(bottom, box.top, box.bottom),
      };
    }
  }
  return left && Object.values(left).every(Number.isFinite) ? left : null;
}

/** Whether `style` clips box `box` to nothing: `clip-path: inset(50%)` and its like, or `clip: rect(0, 0, 0, 0)`, what a word meant for a reader alone is drawn with. */
export function clippedAway(style: CSSStyleDeclaration, box: Edges): boolean {
  const left = insetTo(style, box);
  return left !== null && (left.bottom <= left.top || left.right <= left.left);
}

/** Whether an animation of `el`'s that hasn't ended moves its opacity or its clip: it is on its way in or out. */
export const comesOrGoes = (el: Element): boolean =>
  el
    .getAnimations()
    .some(
      ({ effect, playState }) =>
        playState !== "finished" &&
        isA(effect, "KeyframeEffect") &&
        effect
          .getKeyframes()
          .some((frame) => "opacity" in frame || "clipPath" in frame)
    );

/** Containment that cuts what a box holds at its own edges. */
const PAINT_CONTAINED = /paint|strict|content/u;

/** A border's width, px. */
const widthOf = (value: string): number => Number.parseFloat(value) || 0;

/** The padding box of an element whose border box is `box`: what its `overflow` and its paint containment cut to. */
export const paddingBox = (style: CSSStyleDeclaration, box: Edges): Edges => ({
  left: box.left + widthOf(style.borderLeftWidth),
  top: box.top + widthOf(style.borderTopWidth),
  right: box.right - widthOf(style.borderRightWidth),
  bottom: box.bottom - widthOf(style.borderBottomWidth),
});

const SCROLLS = /auto|scroll/u;

/** What element `el`, its border box `box`, shows its content in: its padding box, less the scrollbars that stand in it, at the scale it is drawn at. */
function scrollport(
  el: Element,
  style: CSSStyleDeclaration,
  box: Edges
): Edges {
  const inner = paddingBox(style, box);
  if (
    !isA(el, "HTMLElement") ||
    el.offsetWidth === 0 ||
    el.offsetHeight === 0
  ) {
    return inner;
  }
  // Its box is as drawn, its borders and scrollbars as laid out.
  const sx = (box.right - box.left) / el.offsetWidth;
  const sy = (box.bottom - box.top) / el.offsetHeight;
  const left = widthOf(style.borderLeftWidth);
  const top = widthOf(style.borderTopWidth);
  const right = widthOf(style.borderRightWidth);
  const bottom = widthOf(style.borderBottomWidth);
  const scrolls = SCROLLS.test(`${style.overflowX} ${style.overflowY}`);
  // The engine gives whole px: less than one is its rounding, no scrollbar.
  const bar = (px: number) => (scrolls && px >= 1 ? px : 0);
  const start = bar(el.clientLeft - left);
  const end = bar(el.offsetWidth - el.clientWidth - left - right - start);
  const foot = bar(el.offsetHeight - el.clientHeight - top - bottom);
  return {
    left: box.left + (left + start) * sx,
    top: box.top + top * sy,
    right: box.right - (right + end) * sx,
    bottom: box.bottom - (bottom + foot) * sy,
  };
}

/** Whether `style` cuts what it holds at its padding box: across (x) and down (y). */
export function clipsOf(style: CSSStyleDeclaration): {
  x: boolean;
  y: boolean;
} {
  // CSS Overflow and CSS Containment: neither applies to a box laid out inline.
  if (style.display === "inline" || style.display === "contents") {
    return { x: false, y: false };
  }
  const both =
    PAINT_CONTAINED.test(style.contain) || style.contentVisibility === "auto";
  return {
    x: both || style.overflowX !== "visible",
    y: both || style.overflowY !== "visible",
  };
}

/** What element `el`'s own clip lets show of its box `box` and of all it holds, out of `within`: a shape other than an inset, and one on its way in or out, counts as the box it is drawn in. */
function shapedTo(
  el: Element,
  style: CSSStyleDeclaration,
  box: Edges,
  within: Edges
): Edges {
  const inset = insetTo(style, box);
  if (!inset && style.clipPath === "none") {
    return within;
  }
  return cut(within, inset && !comesOrGoes(el) ? inset : box);
}

/** What element `el` with box `box` lets show of what it holds, out of `within`. */
function clippedTo(
  el: Element,
  style: CSSStyleDeclaration,
  box: Edges,
  within: Edges
): Edges {
  const shaped = shapedTo(el, style, box, within);
  const { x, y } = clipsOf(style);
  if (!(x || y)) {
    return shaped;
  }
  const inner = scrollport(el, style, box);
  return cut(shaped, {
    left: x ? inner.left : UNCUT.left,
    right: x ? inner.right : UNCUT.right,
    top: y ? inner.top : UNCUT.top,
    bottom: y ? inner.bottom : UNCUT.bottom,
  });
}

const says = (value: string | undefined, none: string) =>
  !!value && value !== none;
const CONTAINS = /paint|layout|strict|content/u;
const CHANGES = /transform|translate|scale|rotate|perspective|filter/u;

/** Whether `style` makes its element the containing block of the fixed boxes in it (css-transforms-1, filter-effects-1, css-contain-2). */
export const holdsFixed = (style: CSSStyleDeclaration): boolean =>
  says(style.transform, "none") ||
  says(style.translate, "none") ||
  says(style.scale, "none") ||
  says(style.rotate, "none") ||
  says(style.perspective, "none") ||
  says(style.filter, "none") ||
  says(style.backdropFilter, "none") ||
  CONTAINS.test(style.contain) ||
  CHANGES.test(style.willChange);

/** Whether what is placed `absolute` in an element of `style` is placed against it, and so cut where it cuts. */
export const places = (style: CSSStyleDeclaration): boolean =>
  style.position !== "static" || holdsFixed(style);

/** What lets a box show, by how it is placed in what holds it. */
export interface Shows {
  absolute: Edges;
  fixed: Edges;
  /** One laid out in it, `static`, `relative` or `sticky`. */
  flow: Edges;
  /** One in the top layer: the window. */
  top: Edges;
}

/** What `window` lets show, whatever its place. */
export const showsAll = (window: Edges): Shows => ({
  absolute: window,
  fixed: window,
  flow: window,
  top: window,
});

/** What of `held` lets element `el` show, by its own place. */
export function placedIn(
  el: Element,
  { position }: CSSStyleDeclaration,
  held: Shows
): Edges {
  if (inTopLayer(el)) {
    return held.top;
  }
  if (position === "absolute" || position === "fixed") {
    return held[position];
  }
  return held.flow;
}

/** What lets element `el`, its border box `box`, show: what holds it, and its own clip. */
export const showsOf = (
  el: Element,
  style: CSSStyleDeclaration,
  box: Edges,
  held: Shows
): Edges => shapedTo(el, style, box, placedIn(el, style, held));

/** Whether `el`'s overflow is its window's: its document's root's, and its body's while the root's is visible (CSS Overflow, "propagated to the viewport"). */
function isWindows(el: Element): boolean {
  const { body, documentElement: root } = el.ownerDocument;
  if (el !== body) {
    return el === root;
  }
  const { x, y } = clipsOf(styleOf(root));
  return !(x || y);
}

/** What element `el`, its border box `box`, lets show of what it holds, `held` letting it show itself. */
export function showsIn(
  el: Element,
  style: CSSStyleDeclaration,
  box: Edges,
  held: Shows
): Shows {
  if (style.display === "contents" || isWindows(el)) {
    return held;
  }
  const flow = clippedTo(el, style, box, placedIn(el, style, held));
  // Asked only where its clip is another than what such a box in it has already.
  const fixed = flow !== held.fixed && holdsFixed(style) ? flow : held.fixed;
  const absolute =
    flow !== held.absolute && places(style) ? flow : held.absolute;
  return { absolute, fixed, flow, top: held.top };
}

/** One reading of what elements of a document are let show, `window` of it seen, each worked out once: every box in the document's own viewport. */
export class Clips {
  readonly #shows = new Map<Element, Shows>();
  readonly #styleOf: (el: Element) => CSSStyleDeclaration;
  readonly #window: Shows;

  constructor(
    window: Edges,
    styles: (el: Element) => CSSStyleDeclaration = styleOf
  ) {
    this.#window = showsAll(window);
    this.#styleOf = styles;
  }

  #within(el: Element | null): Shows {
    if (!el) {
      return this.#window;
    }
    let shows = this.#shows.get(el);
    if (!shows) {
      shows = showsIn(
        el,
        this.#styleOf(el),
        el.getBoundingClientRect(),
        this.#within(drawnBy(el))
      );
      this.#shows.set(el, shows);
    }
    return shows;
  }

  /** What of all that holds `el` lets show what stands in its place. */
  round(el: Element): Edges {
    return placedIn(el, this.#styleOf(el), this.#within(drawnBy(el)));
  }

  /** What lets `el` show, its own clip with it. */
  on(el: Element): Edges {
    return showsOf(
      el,
      this.#styleOf(el),
      el.getBoundingClientRect(),
      this.#within(drawnBy(el))
    );
  }

  /** What lets the text and the children laid out in `el` show. */
  within(el: Element): Edges {
    return this.#within(el).flow;
  }
}
