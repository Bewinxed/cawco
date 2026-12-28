/**
 * What a drawing paints in place, read in one pass over it: how far right
 * its ink reaches, how far past each side of its body anything of it is
 * painted (an absolute menu over or under its button, a count on its
 * corner), and the floats it holds, which layers.ts reads. The design graph's frame and a Preview's both stand at
 * what this answers, so neither cuts what the other shows.
 *
 * What a person can't see counts for nothing: a box at `visibility:
 * hidden`, one at opacity 0 or clipped to nothing with no animation of
 * that running (a closed CSS dropdown keeps its space in the layout). One
 * fading in or out counts from its first frame to its last. Each box
 * counts as far as the ancestors that hold it let it show: one placed
 * `absolute` escapes a clipping ancestor it isn't placed against. One that
 * stands clear of the body by half its screen is put out of sight on purpose
 * (a word for a reader alone at `left: -9999px`), and counts for nothing.
 *
 * iframe-resizer's page reader walks a document the same way, every
 * element's box against the document's. `scrollHeight` says less: a
 * hidden dropdown is in it, and what overflows a box of layout containment
 * is not.
 */

import { isA, viewOf } from "@cawco/core/realm";
import { screenOf, TOP_LAYER } from "./screen";
import { allClass, PSEUDO_STATES } from "./state-class";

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

const UNCUT: Edges = {
  left: Number.NEGATIVE_INFINITY,
  top: Number.NEGATIVE_INFINITY,
  right: Number.POSITIVE_INFINITY,
  bottom: Number.POSITIVE_INFINITY,
};

/** How far something reaches past each side of a box, px, 0 where it stands inside it. */
export interface Reach {
  bottom: number;
  left: number;
  right: number;
  top: number;
}

/** What a drawing paints in place, px of its own document, from its body's start. */
export interface Painted {
  /** Each outermost element of it that floats (fixed to the window, or in the top layer), in the tree's order: read apart (layers.ts), nothing of it counted here. */
  floats: HTMLElement[];
  /** How far past each side of its body. */
  past: Reach;
  /** Its rightmost edge; 0 where it paints nothing. */
  right: number;
  /** Its leftmost edge; infinite where it paints nothing. */
  start: number;
}

/** A color of no alpha, as a computed value writes it. */
const NO_ALPHA = /^rgba\(.*,\s*0\)$|\/\s*0\)$/u;

/** Whether a color is painted at all: neither transparent nor of no alpha. */
const inked = (color: string): boolean =>
  color !== "transparent" && !NO_ALPHA.test(color);

/** Elements that paint by being there, whatever their style. */
const REPLACED =
  /^(?:audio|canvas|embed|iframe|img|input|meter|object|progress|select|svg|textarea|video)$/u;
const SVG = "http://www.w3.org/2000/svg";

/** Whether `style` draws a border, an outline, a shadow or a background image. */
function edged(style: CSSStyleDeclaration): boolean {
  return (
    ["top", "right", "bottom", "left"].some(
      (side) =>
        style.getPropertyValue(`border-${side}-style`) !== "none" &&
        Number.parseFloat(style.getPropertyValue(`border-${side}-width`)) > 0 &&
        inked(style.getPropertyValue(`border-${side}-color`))
    ) ||
    style.boxShadow !== "none" ||
    (style.outlineStyle !== "none" &&
      Number.parseFloat(style.outlineWidth) > 0) ||
    style.backgroundImage !== "none"
  );
}

/**
 * Whether element `el`, `wide` px across, draws something of its own: a box
 * with no element in it, a border, an outline, a shadow, a background image,
 * or a background of its own on a box narrower than the drawing (`across`,
 * its body's width). A box that holds others across the drawing's whole
 * width with only a background (a story's wrapper laid out at the screen's
 * width) is the drawing's ground, not something it shows.
 */
const drawsOwn = (
  el: Element,
  style: CSSStyleDeclaration,
  wide: number,
  across: number
): boolean =>
  !el.firstElementChild ||
  edged(style) ||
  (inked(style.backgroundColor) && wide < across - 1);

/** Whether element `el` puts ink on its box: an empty box widened round a button for a finger, or one that only places what it holds, puts none. */
export const inks = (el: Element, style: CSSStyleDeclaration): boolean =>
  REPLACED.test(el.localName) ||
  el.namespaceURI === SVG ||
  inked(style.backgroundColor) ||
  edged(style);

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
const comesOrGoes = (el: Element): boolean =>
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

/** Whether nothing of element `el` can be seen, its box `box` in the layout all the same: at opacity 0 or clipped to nothing, and not on its way in or out. */
export const unseen = (
  el: Element,
  style: CSSStyleDeclaration,
  box: DOMRect
): boolean =>
  (style.opacity === "0" || clippedAway(style, box)) && !comesOrGoes(el);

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
export function shapedTo(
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
  const inner = paddingBox(style, box);
  return cut(shaped, {
    left: x ? inner.left : UNCUT.left,
    right: x ? inner.right : UNCUT.right,
    top: y ? inner.top : UNCUT.top,
    bottom: y ? inner.bottom : UNCUT.bottom,
  });
}

/** Containment that places what is `absolute` in a box against it. */
const PLACE_CONTAINED = /layout|paint|strict|content/u;

/** Whether what is placed `absolute` in an element of `style` is placed against it, and so cut where it cuts. */
export const places = (style: CSSStyleDeclaration): boolean =>
  style.position !== "static" ||
  style.transform !== "none" ||
  style.translate !== "none" ||
  style.scale !== "none" ||
  style.rotate !== "none" ||
  style.filter !== "none" ||
  style.perspective !== "none" ||
  PLACE_CONTAINED.test(style.contain);

/** What lets a box show, by how it is placed in what holds it. */
export interface Shows {
  /** One placed `absolute`: what holds it cuts it only where it is placed against that. */
  absolute: Edges;
  /** Any other laid out in it. */
  flow: Edges;
}

/** What element `el` with box `box`, itself shown as far as `held` lets it, lets show of what it holds. */
export function showsIn(
  el: Element,
  style: CSSStyleDeclaration,
  box: Edges,
  held: Shows
): Shows {
  const flow = clippedTo(
    el,
    style,
    box,
    style.position === "absolute" ? held.absolute : held.flow
  );
  // Asked only where its clip is another than what is placed `absolute` in it has already.
  const absolute =
    flow !== held.absolute && places(style) ? flow : held.absolute;
  return { absolute, flow };
}

/** How far past its line's own height a line of text's box reaches over and under it, px: the face's ascent and descent stand past a tight line, with no ink in them. */
function leadingPast(style: CSSStyleDeclaration, range: Range): number {
  const line = Number.parseFloat(style.lineHeight);
  const [first] = range.getClientRects();
  return first && line > 0 ? Math.max(0, (first.height - line) / 2) : 0;
}

/** A pseudo-element's `content` that writes something. */
const WRITES = /\w/u;

/** Whether element `el` may have pseudo-elements: a replaced one and a drawing's strokes have none. */
const hosts = (el: Element): boolean =>
  el.namespaceURI !== SVG && !REPLACED.test(el.localName);

/** What an `absolute` box is placed against: an element, and its box. */
interface Against {
  box: DOMRect;
  el: Element;
  /** Something placed in it may stand past its box ({@link spills}). The browser measures none that stand over its top or before its start: those are read wherever nothing cuts them there ({@link PaintRead.#opensPast}). */
  spills: boolean;
}

/** Whether what element `el` holds reaches past its box, by the browser's own measure; one laid out inline has none, and is taken to. */
const spills = (el: Element, display: string): boolean =>
  display === "inline" ||
  el.scrollWidth > el.clientWidth ||
  el.scrollHeight > el.clientHeight;

/**
 * A pseudo-element's box where it is placed `absolute` (a tooltip drawn by
 * `::after`); null for any other, which stands in its element's own box. No
 * API answers it, so it is worked out from its used values and the padding
 * box of what it is placed `against`.
 */
function pseudoBox(style: CSSStyleDeclaration, against: Against): Edges | null {
  if (
    style.position !== "absolute" ||
    style.content === "none" ||
    style.content === "normal" ||
    style.display === "none" ||
    style.visibility !== "visible" ||
    style.opacity === "0" ||
    !(
      inked(style.backgroundColor) ||
      edged(style) ||
      WRITES.test(style.content)
    )
  ) {
    return null;
  }
  const px = (value: string) => Number.parseFloat(value) || 0;
  const sized = (of: "Width" | "Height"): number => {
    const own = px(style[of === "Width" ? "width" : "height"]);
    if (style.boxSizing === "border-box") {
      return own;
    }
    return of === "Width"
      ? own +
          px(style.paddingLeft) +
          px(style.paddingRight) +
          px(style.borderLeftWidth) +
          px(style.borderRightWidth)
      : own +
          px(style.paddingTop) +
          px(style.paddingBottom) +
          px(style.borderTopWidth) +
          px(style.borderBottomWidth);
  };
  const [originX = 0, originY = 0] = style.transformOrigin
    .split(" ")
    .map((one) => px(one));
  const x =
    against.box.left +
    against.el.clientLeft +
    px(style.left) +
    px(style.marginLeft);
  const y =
    against.box.top +
    against.el.clientTop +
    px(style.top) +
    px(style.marginTop);
  const quad = DOMQuad.fromRect({
    x: -originX,
    y: -originY,
    width: sized("Width"),
    height: sized("Height"),
  });
  const moved = new DOMMatrix(
    style.transform === "none" ? undefined : style.transform
  );
  const points = [quad.p1, quad.p2, quad.p3, quad.p4].map((one) =>
    moved.transformPoint(one)
  );
  const [slideX = 0, slideY = 0] =
    style.translate === "none"
      ? []
      : style.translate.split(" ").map((one) => px(one));
  const xs = points.map((one) => one.x + originX + x + slideX);
  const ys = points.map((one) => one.y + originY + y + slideY);
  return {
    left: Math.min(...xs),
    right: Math.max(...xs),
    top: Math.min(...ys),
    bottom: Math.max(...ys),
  };
}

/** The nodes laid out in `parent`: its shadow tree's where it has one open, a slot's assigned ones, else its children. */
function* laidIn(parent: Element): Generator<Node> {
  if (parent.localName === "slot") {
    const given = (parent as HTMLSlotElement).assignedNodes();
    if (given.length > 0) {
      yield* given;
      return;
    }
  }
  const tree = parent.shadowRoot ?? parent;
  for (let node = tree.firstChild; node; node = node.nextSibling) {
    yield node;
  }
}

/** What holds an element as it is read. */
interface Held {
  /** What lets an `absolute` box in it show, and what such a one is placed against. */
  absolute: { against: Against; clip: Edges };
  /** What lets a box laid out in it show. */
  flow: Edges;
  /** It is one of the story's outermost boxes: the body's child, past every box-less wrapper a decorator mounts it in (`display: contents`). */
  outermost: boolean;
}

/** The classes a drawing's body forces a state on all of it by. */
const FORCED = PSEUDO_STATES.map(allClass);

/** A box of its own an element draws: its own, or a pseudo-element's. */
type Part = "own" | "::before" | "::after";
/**
 * What drew nothing of its own as its drawing was last read at rest. A state
 * forced on a drawing is forced on every element of it, the boxes that only
 * lay it out too: a focus ring round each would make a 72 px button as wide
 * as its window. So what a state draws round one of these widens nothing,
 * and a story is as wide in every state as at rest, and what a state brings in.
 */
const bare: Record<Part, WeakSet<Element>> = {
  own: new WeakSet(),
  "::before": new WeakSet(),
  "::after": new WeakSet(),
};

/** One reading of drawing `body` ({@link paintedIn}). */
class PaintRead {
  readonly #across: number;
  readonly #at: DOMRect;
  /** A state is forced on the drawing. */
  readonly #forced: boolean;
  /** Where what is painted past the body is near enough to be seen with it. */
  readonly #near: Edges;
  readonly #range: Range;
  readonly #view: Window & typeof globalThis;
  readonly painted: Painted = {
    floats: [],
    past: { top: 0, right: 0, bottom: 0, left: 0 },
    right: 0,
    start: Number.POSITIVE_INFINITY,
  };

  constructor(body: HTMLElement) {
    this.#view = viewOf(body);
    this.#at = body.getBoundingClientRect();
    this.#across = this.#at.width;
    this.#forced = FORCED.some((name) => body.classList.contains(name));
    const { tall, wide } = screenOf(this.#view);
    this.#near = {
      left: this.#at.left - wide / 2,
      top: this.#at.top - tall / 2,
      right: this.#at.right + wide / 2,
      bottom: UNCUT.bottom,
    };
    this.#range = body.ownerDocument.createRange();
    this.#each(body, this.#view.getComputedStyle(body), {
      absolute: {
        against: { box: this.#at, el: body, spills: spills(body, "block") },
        clip: UNCUT,
      },
      flow: UNCUT,
      outermost: true,
    });
  }

  /** Whether what shows of `box` in `within` would widen what is read so far. */
  #widens(box: Edges, within: Edges): boolean {
    return (
      (Math.min(box.right, within.right) - this.#at.left > this.painted.right ||
        box.left - this.#at.left < this.painted.start) &&
      Math.min(box.bottom, within.bottom) > Math.max(box.top, within.top)
    );
  }

  #wide(box: Edges, within: Edges): void {
    const { painted } = this;
    const { left } = this.#at;
    painted.right = Math.max(
      painted.right,
      Math.min(box.right, within.right) - left
    );
    painted.start = Math.min(painted.start, box.left - left);
  }

  /** Whether `box` reaches further past a side of the body than what is read so far, by more than a rounding. */
  #isPast(box: Edges): boolean {
    const { past } = this.painted;
    const at = this.#at;
    return (
      box.bottom - at.bottom > Math.max(past.bottom, 0.5) ||
      at.top - box.top > Math.max(past.top, 0.5) ||
      box.right - at.right > Math.max(past.right, 0.5) ||
      at.left - box.left > Math.max(past.left, 0.5)
    );
  }

  /** What of `box` shows in `within` past the body, near enough to it, kept. */
  #reach(box: Edges, within: Edges): void {
    const shown = cut(box, within);
    const near = cut(shown, this.#near);
    if (near.right <= near.left || near.bottom <= near.top) {
      return;
    }
    const { past } = this.painted;
    past.top = Math.max(past.top, this.#at.top - shown.top);
    past.right = Math.max(past.right, shown.right - this.#at.right);
    past.bottom = Math.max(past.bottom, shown.bottom - this.#at.bottom);
    past.left = Math.max(past.left, this.#at.left - shown.left);
  }

  /** What `parent`, seen and of `style`, holds. */
  #each(parent: Element, style: CSSStyleDeclaration, held: Held): void {
    const visible = style.visibility === "visible";
    for (const node of laidIn(parent)) {
      if (node.nodeType === Node.ELEMENT_NODE) {
        this.#element(node as Element, held);
      } else if (
        visible &&
        node.nodeType === Node.TEXT_NODE &&
        (node as Text).data.trim()
      ) {
        this.#text(node as Text, style, held.flow);
      }
    }
  }

  #text(node: Text, style: CSSStyleDeclaration, within: Edges): void {
    this.#range.selectNodeContents(node);
    const box = this.#range.getBoundingClientRect();
    if (box.width === 0 || box.height === 0) {
      return;
    }
    if (this.#widens(box, within)) {
      this.#wide(box, within);
    }
    if (this.#isPast(box)) {
      const { bottom, left, right, top } = box;
      const leading = leadingPast(style, this.#range);
      this.#reach(
        { left, right, top: top + leading, bottom: bottom - leading },
        within
      );
    }
  }

  /** Whether empty element `el` adds nothing wherever it is placed: its box inside what is read so far, and nothing drawn past it. */
  #addsNothing(el: Element, { absolute }: Held): boolean {
    const box = el.getBoundingClientRect();
    return !(
      this.#widens(box, UNCUT) ||
      this.#isPast(box) ||
      absolute.against.spills ||
      spills(el, "") ||
      (hosts(el) && this.#opensPast(absolute.clip))
    );
  }

  #element(el: Element, held: Held): void {
    const empty = !(el.firstChild || el.shadowRoot || el.localName === "slot");
    // The most of a drawing's elements (its icons' strokes, its dots): no style of theirs is read.
    if (empty && this.#addsNothing(el, held)) {
      return;
    }
    const style = this.#view.getComputedStyle(el);
    const { display, position } = style;
    if (display === "none") {
      return;
    }
    if (display === "contents") {
      this.#each(el, style, held);
      return;
    }
    if (position === "fixed" || el.matches(TOP_LAYER)) {
      if (isA(el, "HTMLElement")) {
        this.painted.floats.push(el);
      }
      return;
    }
    const box = el.getBoundingClientRect();
    if (unseen(el, style, box)) {
      return;
    }
    const within = position === "absolute" ? held.absolute.clip : held.flow;
    if (style.visibility === "visible" && box.width > 0 && box.height > 0) {
      this.#box(el, style, box, { ...held, flow: within });
    }
    if (style.contentVisibility === "hidden") {
      return;
    }
    const { absolute: clip, flow } = showsIn(el, style, box, {
      absolute: held.absolute.clip,
      flow: held.flow,
    });
    const holds = position !== "static" || clip !== held.absolute.clip;
    const absolute = holds
      ? { against: { box, el, spills: spills(el, display) }, clip }
      : held.absolute;
    this.#pseudos(el, absolute);
    if (!empty) {
      this.#each(el, style, { flow, absolute, outermost: false });
    }
  }

  /** Whether `part` of element `el`, which draws something now or doesn't (`draws`), widens the drawing: not where only a forced state draws it ({@link bare}). */
  #counts(el: Element, part: Part, draws: boolean): boolean {
    if (this.#forced) {
      return draws && !bare[part].has(el);
    }
    bare[part][draws ? "delete" : "add"](el);
    return draws;
  }

  /**
   * Element `el`'s own box, where it shows. One narrower than the body counts
   * whatever it paints where it is one of the outermost, for a row's padding
   * past its last control is part of the row as it is of one that paints a
   * ground; and where it stands at the body's end, for a pane beside another
   * is laid out to the window's edge, however far inside it its card stands.
   */
  #box(el: Element, style: CSSStyleDeclaration, box: DOMRect, held: Held) {
    const { flow: within, outermost } = held;
    const narrower = box.width < this.#across - 1;
    if (outermost && narrower) {
      this.#wide(box, UNCUT);
    }
    if (
      this.#widens(box, within) &&
      ((narrower && Math.abs(box.right - this.#at.right) < 1) ||
        this.#counts(el, "own", drawsOwn(el, style, box.width, this.#across)))
    ) {
      this.#wide(box, within);
    }
    if (this.#isPast(box) && inks(el, style)) {
      this.#reach(box, within);
    }
  }

  /** Whether what `clip` lets show may stand over the drawing's top or before its start, further than what is read so far. */
  #opensPast(clip: Edges): boolean {
    const { left, top } = this.painted.past;
    return clip.top < this.#at.top - top || clip.left < this.#at.left - left;
  }

  /**
   * What `el`'s pseudo-elements placed `absolute` draw, read only where that
   * may add to what is read so far, as a computed style of each costs the
   * pass as much as all the rest: they may stand past what they are placed
   * `against`, or a ground of theirs across it (a glass bar's, whose own box
   * paints nothing) would widen the drawing.
   */
  #pseudos(el: Element, { against, clip }: Held["absolute"]): void {
    if (!(
      hosts(el) &&
      (against.spills ||
        this.#opensPast(clip) ||
        this.#widens(against.box, clip))
    )) {
      return;
    }
    for (const pseudo of ["::before", "::after"] as const) {
      const style = this.#view.getComputedStyle(el, pseudo);
      const box = pseudoBox(style, against);
      // One that writes is something a state brings in (a tooltip), never a ground or a ring round what stands there.
      const counts =
        this.#counts(el, pseudo, box !== null) || WRITES.test(style.content);
      if (box && counts && this.#widens(box, clip)) {
        this.#wide(box, clip);
      }
      if (box && this.#isPast(box)) {
        this.#reach(box, clip);
      }
    }
  }
}

/** What drawing `body` paints in place now. */
export const paintedIn = (body: HTMLElement): Painted =>
  new PaintRead(body).painted;

/**
 * How wide a drawing `body` that paints `painted` is: as far right as its
 * ink reaches, up to its body's width; its whole width where it stands as
 * far in from its end as from its start (a screen with its padding, a
 * centred one), or fills its screen (runtime.ts `sizeBody` set its height).
 * A story laid out at a screen's width that shows one cut of it (the calls
 * page's crop) draws that cut alone, and its Preview stands at that width,
 * not the screen's.
 */
export function inkWidth(
  body: HTMLElement,
  { right, start }: Painted = paintedIn(body)
): number {
  const own = body.offsetWidth;
  if (body.style.blockSize) {
    return own;
  }
  const across = body.getBoundingClientRect().width;
  return across - right <= Math.max(0, start) + 1
    ? own
    : Math.min(own, Math.ceil(right));
}
