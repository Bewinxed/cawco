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

import { isA, styleOf, viewOf } from "@cawco/core/realm";
import {
  clippedAway,
  comesOrGoes,
  cut,
  type Edges,
  inTopLayer,
  showsAll,
  showsIn,
  UNCUT,
} from "@cawco/preview/overlay/clips";
import { screenOf } from "./screen";
import { allClass, PSEUDO_STATES } from "./state-class";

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

/** Whether nothing of element `el` can be seen, its box `box` in the layout all the same: at opacity 0 or clipped to nothing, and not on its way in or out. */
export const unseen = (
  el: Element,
  style: CSSStyleDeclaration,
  box: DOMRect
): boolean =>
  (style.opacity === "0" || clippedAway(style, box)) && !comesOrGoes(el);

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

/** A length as a computed value writes it, px; 0 for a word. */
const px = (value: string): number => Number.parseFloat(value) || 0;

/** A box's border-box size as laid out, by its used `style`: before any transform of its own or of what it stands in. */
const laidOut = (style: CSSStyleDeclaration): { tall: number; wide: number } =>
  style.boxSizing === "border-box"
    ? { tall: px(style.height), wide: px(style.width) }
    : {
        tall:
          px(style.height) +
          px(style.paddingTop) +
          px(style.paddingBottom) +
          px(style.borderTopWidth) +
          px(style.borderBottomWidth),
        wide:
          px(style.width) +
          px(style.paddingLeft) +
          px(style.paddingRight) +
          px(style.borderLeftWidth) +
          px(style.borderRightWidth),
      };

/**
 * A pseudo-element's box where it is placed `absolute` (a tooltip drawn by
 * `::after`); null for any other, which stands in its element's own box. No
 * API answers it, so it is worked out from its used values and the padding
 * box of what it is placed `against`: as laid out there, then at the scale
 * that box is drawn at. A pressed control drawn at 0.97 draws its press tint
 * at 0.97 too: laid on at its full width, the tint of one across a page
 * reached past the page's end.
 */
export function pseudoBox(
  style: CSSStyleDeclaration,
  against: Against
): Edges | null {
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
  const { tall, wide } = laidOut(style);
  const [originX = 0, originY = 0] = style.transformOrigin
    .split(" ")
    .map((one) => px(one));
  const x = against.el.clientLeft + px(style.left) + px(style.marginLeft);
  const y = against.el.clientTop + px(style.top) + px(style.marginTop);
  const quad = DOMQuad.fromRect({
    x: -originX,
    y: -originY,
    width: wide,
    height: tall,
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
  const { box, el } = against;
  const on = styleOf(el);
  const as = laidOut(on);
  // One laid out inline says no size of its own (`auto`): it is taken to stand as laid out.
  const across = px(on.width) > 0 ? box.width / as.wide : 1;
  const down = px(on.height) > 0 ? box.height / as.tall : 1;
  return {
    left: box.left + Math.min(...xs) * across,
    right: box.left + Math.max(...xs) * across,
    top: box.top + Math.min(...ys) * down,
    bottom: box.top + Math.max(...ys) * down,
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
    if (position === "fixed" || inTopLayer(el)) {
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
    // What is fixed or in the top layer is a float, read apart: what lets it show is never asked.
    const { absolute: clip, flow } = showsIn(el, style, box, {
      ...showsAll(UNCUT),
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
