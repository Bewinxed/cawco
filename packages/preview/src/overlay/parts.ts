/**
 * What of the page a picture's crop shows, as the parts it is drawn from
 * (picture.ts): each an element drawn whole, or an element's own box alone,
 * in the order the browser paints them, with what the elements round it do
 * to it.
 *
 * From the root down, each element whose box meets the crop is drawn whole
 * when the crop holds it or its insides are no boxes of their own
 * ({@link drawnWhole}); one crossing the crop's edge is its own box, when that
 * paints anything, and its children are looked at the same way. So the work
 * grows with what the crop shows, never with the size of the element a mark
 * stands on.
 *
 * A frame of the page's own origin is more page: its document is walked as
 * the top one is, its boxes mapped through the frame's (frames.ts). It is
 * never a part with its insides in it: each document has its own faces,
 * sheets and root, and a design graph's story, drawn through the graph's
 * document, was laid out in its own face and drawn in the system's.
 *
 * A part is drawn alone, so what its ancestors do to it is carried down the
 * walk and said on it ({@link Around}): the boxes that clip it, their opacity,
 * their transforms, and where it stands in the painting order (CSS 2.1
 * appendix E).
 */

import { FORM_CONTROLS } from "@cawco/core/pin-name";
import {
  type Box,
  type FrameElement,
  frameDocument,
  into,
  isFrame,
  type Mapping,
  mapped,
  mappingOf,
  meets,
} from "./frames";

const SVG_NS = "http://www.w3.org/2000/svg";

/** Elements drawn whole wherever the crop meets them: their insides are not boxes of their own. */
export const WHOLE: ReadonlySet<string> = new Set([
  "img",
  "svg",
  "canvas",
  "video",
  "iframe",
  "frame",
  ...FORM_CONTROLS,
  "picture",
  "math",
  "object",
  "embed",
]);
/** A colour that paints nothing. */
export const CLEAR = new Set(["transparent", "rgba(0, 0, 0, 0)"]);

/** The 2 by 2 of a transform: what it does to a box's shape, its place left out. */
interface Turn {
  a: number;
  b: number;
  c: number;
  d: number;
}
const STRAIGHT: Turn = { a: 1, b: 0, c: 0, d: 1 };

/** What a part's place in the page does to it, beside its own style. */
interface Around {
  /** Its ancestors' opacity, multiplied. */
  alpha: number;
  /** Where what clips it lets it show, in the page's px; null for anywhere. */
  clip: Box | null;
  /** Whether it is an item of a flex or grid box. */
  item: boolean;
  /** Its place in the painting order ({@link byPaint}). */
  order: readonly number[];
  /** Its transform and its ancestors', multiplied. */
  turn: Turn;
}

/** One part of a picture, its boxes in the top page's px. */
export interface Part extends Around {
  /** Its drawn box, its transforms in it. */
  box: Box;
  /** The box of an element of its document, in the top page's px. */
  boxOf: (el: Element) => Box;
  colour?: string;
  el: Element;
  /** `ground`: a frame's canvas, in `colour`. `box`: the element's own box, none of its insides. `whole`: all of it but the frames in it. */
  kind: "box" | "ground" | "whole";
  view: Window;
}

/** {@link Around} as the walk carries it: what an element hands to each kind of child. */
interface Within {
  alpha: number;
  /** What clips a child in the flow, one whose containing block is the nearest positioned ancestor, and a fixed one. */
  clips: { absolute: Box | null; fixed: Box | null; flow: Box | null };
  /** The order of what is painted in the flow here, and of what stacks (the stacking context's). */
  flow: readonly number[];
  held: Held;
  /** Whether the children are items of a flex or grid box, whose `z-index` counts unpositioned. */
  items: boolean;
  /** The document's place in the top page. */
  map: Mapping;
  stack: readonly number[];
  turn: Turn;
  view: Window;
}

const holds = (outer: Box, inner: Box) =>
  inner.x >= outer.x &&
  inner.y >= outer.y &&
  inner.x + inner.w <= outer.x + outer.w &&
  inner.y + inner.h <= outer.y + outer.h;

/** What both boxes show; either may be null, for everywhere. */
const both = (a: Box | null, b: Box | null): Box | null => {
  if (!(a && b)) {
    return a ?? b;
  }
  const x = Math.max(a.x, b.x);
  const y = Math.max(a.y, b.y);
  return {
    x,
    y,
    w: Math.max(0, Math.min(a.x + a.w, b.x + b.w) - x),
    h: Math.max(0, Math.min(a.y + a.h, b.y + b.h) - y),
  };
};

/** `rect`, in the viewport `map` places, in the top page's px. */
const inPage = (map: Mapping, rect: DOMRect): Box => {
  const at = mapped(map, rect);
  return { x: at.x + scrollX, y: at.y + scrollY, w: at.width, h: at.height };
};

/** What `el` draws inside it, as the browser composes it (css-scoping-1, "flattened element tree"): its shadow tree in place of its children, and what a slot is given in the slot's place. */
export const insides = (el: Element): Iterable<Node> => {
  if (el.shadowRoot) {
    return el.shadowRoot.childNodes;
  }
  if (el.localName === "slot") {
    const given = (el as HTMLSlotElement).assignedNodes();
    return given.length > 0 ? given : el.childNodes;
  }
  return el.childNodes;
};

/** The elements of {@link insides}. */
const drawnIn = (el: Element): Element[] => {
  const found: Element[] = [];
  for (const node of insides(el)) {
    if (node.nodeType === Node.ELEMENT_NODE) {
      found.push(node as Element);
    }
  }
  return found;
};

/** What `el` is drawn inside: {@link insides}, the other way. */
const drawnBy = (el: Element): Element | null =>
  el.assignedSlot ??
  el.parentElement ??
  (el.parentNode as ShadowRoot | null)?.host ??
  null;

/** Whether `el` holds words of its own, beside its child elements: drawn whole, so its text is. */
export const ownText = (el: Element) => {
  for (const node of insides(el)) {
    if (node.nodeType === Node.TEXT_NODE && node.textContent?.trim()) {
      return true;
    }
  }
  return false;
};

/** Whether `el`'s insides are lines: words of its own, or a child set in a line that holds some, whose place is its line's. */
export const holdsLines = (el: Element, view: Window): boolean => {
  if (ownText(el)) {
    return true;
  }
  for (const child of drawnIn(el)) {
    if (
      !WHOLE.has(child.localName) &&
      view.getComputedStyle(child).display === "inline" &&
      holdsLines(child, view)
    ) {
      return true;
    }
  }
  return false;
};

/** What an element's insides are, each element and all it stands in. */
interface Held {
  /** A frame whose document is read: drawn as parts of its own wherever it stands. */
  frames: ReadonlySet<Element>;
  /**
   * A box scrolled from its start: never drawn whole, since a copy stands at
   * its scroll's start. Its children are parts where they stand, a sticky
   * one too. One whose insides are lines is no such box: its copy is moved
   * (picture.ts `scrollLines`).
   */
  scrolled: ReadonlySet<Element>;
}

/** `doc`'s {@link Held}, its shadow trees in it. */
const heldIn = (doc: Document, view: Window): Held => {
  const frames = new Set<Element>();
  const scrolled = new Set<Element>();
  const mark = (marked: Set<Element>, from: Element) => {
    for (
      let up: Element | null = from;
      up && !marked.has(up);
      up = drawnBy(up)
    ) {
      marked.add(up);
    }
  };
  const roots: ParentNode[] = [doc];
  for (const root of roots) {
    for (const el of root.querySelectorAll("*")) {
      if (el.shadowRoot) {
        roots.push(el.shadowRoot);
      }
      if (isFrame(el)) {
        if (frameDocument(el)) {
          mark(frames, el);
        }
      } else if (
        (el.scrollTop !== 0 || el.scrollLeft !== 0) &&
        el !== doc.documentElement &&
        !WHOLE.has(el.localName) &&
        !holdsLines(el, view)
      ) {
        mark(scrolled, el);
      }
    }
  }
  return { frames, scrolled };
};

/** Whether `el` holds nothing: what it draws is its own box. */
const empty = (el: Element) =>
  !WHOLE.has(el.localName) && drawnIn(el).length === 0 && !ownText(el);

/**
 * Whether anything inside `el` is painted above or below what stands round
 * `el` rather than with it: a `z-index` of its own, in no stacking context
 * between. Drawn whole, such an element would take its place in one piece,
 * and what the page paints between its box and that child would cover the
 * child. `items`: whether its children are a flex or grid box's. Each
 * element is asked once, its answer in `known`.
 */
function stacksOut(
  el: Element,
  items: boolean,
  view: Window,
  known: Map<Element, boolean>
): boolean {
  const had = known.get(el);
  if (had !== undefined) {
    return had;
  }
  const out = drawnIn(el).some((child) => {
    const style = view.getComputedStyle(child);
    if (style.display === "none") {
      return false;
    }
    const stacks = style.position !== "static" || items;
    if (isStack(style, stacks)) {
      return stacks && (Number(style.zIndex) || 0) !== 0;
    }
    return (
      !WHOLE.has(child.localName) &&
      stacksOut(child, itemsOf(style, items), view, known)
    );
  });
  known.set(el, out);
  return out;
}

/**
 * Whether `el`, in `style` at `at`, is drawn whole in the crop `box`: the
 * crop holds it and nothing in it is scrolled or painted elsewhere in the
 * order (`apart`), or its insides are no boxes
 * of their own: a replaced element, lines, or a table, whose rows and cells are sized and bordered by the others (picture.ts leaves
 * its unseen rows out).
 */
const drawnWhole = (
  el: Element,
  style: CSSStyleDeclaration,
  at: Box,
  box: Box,
  here: Within,
  apart: () => boolean
) =>
  !empty(el) &&
  ((holds(box, at) && !here.held.scrolled.has(el) && !apart()) ||
    WHOLE.has(el.localName) ||
    TABLES.has(style.display) ||
    holdsLines(el, here.view));
const TABLES = new Set(["table", "inline-table"]);

/**
 * The 2 by 2 of `style`'s `rotate`, `scale` and `transform`, in the order
 * they apply (css-transforms-2, "Current Transformation Matrix"); null for
 * none. Each is read in its computed form; a turn about another axis than z
 * is left out.
 */
const ownTurn = (style: CSSStyleDeclaration): Turn | null => {
  const { rotate, scale, transform } = style;
  const said = [
    rotate && rotate !== "none" && !rotate.includes(" ")
      ? `rotate(${rotate})`
      : "",
    scale && scale !== "none" ? `scale(${scale.split(" ").slice(0, 2)})` : "",
    transform === "none" ? "" : transform,
  ].filter(Boolean);
  return said.length > 0 ? new DOMMatrix(said.join(" ")) : null;
};

/** `inner` applied, then `outer`. */
const turned = (outer: Turn, inner: Turn): Turn => ({
  a: outer.a * inner.a + outer.c * inner.b,
  b: outer.b * inner.a + outer.d * inner.b,
  c: outer.a * inner.c + outer.c * inner.d,
  d: outer.b * inner.c + outer.d * inner.d,
});

const isStraight = ({ a, b, c, d }: Turn) =>
  a === 1 && b === 0 && c === 0 && d === 1;

const says = (value: string | undefined, none: string) =>
  !!value && value !== none;

/** Whether `style` makes its element the containing block of the fixed boxes in it (css-transforms-1, filter-effects-1, css-contain-2). */
const holdsFixed = (style: CSSStyleDeclaration) =>
  says(style.transform, "none") ||
  says(style.translate, "none") ||
  says(style.scale, "none") ||
  says(style.rotate, "none") ||
  says(style.perspective, "none") ||
  says(style.filter, "none") ||
  says(style.backdropFilter, "none") ||
  CONTAINS.test(style.contain) ||
  CHANGES.test(style.willChange);
const CONTAINS = /paint|layout|strict|content/u;
const CHANGES = /transform|translate|scale|rotate|perspective|filter/u;

/** Whether `style`, of an element `stacks` (it is positioned, or a flex or grid item), makes a stacking context. */
const isStack = (style: CSSStyleDeclaration, stacks: boolean) =>
  (stacks && style.zIndex !== "auto") ||
  style.position === "fixed" ||
  style.position === "sticky" ||
  Number(style.opacity) < 1 ||
  says(style.mixBlendMode, "normal") ||
  style.isolation === "isolate" ||
  says(style.clipPath, "none") ||
  style.willChange.includes("opacity") ||
  holdsFixed(style);

/** Two parts in the order the browser paints them: a stacking context's own box, what stands under it in negative `z-index`, its flow, then what is positioned by `z-index`; document order within each. */
const byPaint = (a: Part, b: Part) => {
  for (const [i, at] of a.order.entries()) {
    const other = b.order[i];
    if (other === undefined) {
      return 1;
    }
    if (at !== other) {
      return at - other;
    }
  }
  return a.order.length - b.order.length;
};

/** Whether the browser draws `el` in its document's top layer, over everything and clipped by nothing. */
const onTop = (el: Element) => el.matches(":popover-open, :modal, :fullscreen");

const UNCLIPPED = new Set(["inline", "contents", "none"]);

/** `el`'s padding box in the top page's px, when its `overflow` clips what it holds; null when it clips nothing. The root's overflow is the viewport's, as is the body's while the root's is visible. */
const clipOfBox = (
  el: Element,
  style: CSSStyleDeclaration,
  { map, view }: Within
): Box | null => {
  const clips = ({ display, overflowX, overflowY }: CSSStyleDeclaration) =>
    !UNCLIPPED.has(display) &&
    (overflowX !== "visible" || overflowY !== "visible");
  const doc = el.ownerDocument;
  if (
    !clips(style) ||
    el === doc.documentElement ||
    (el === doc.body && !clips(view.getComputedStyle(doc.documentElement)))
  ) {
    return null;
  }
  const r = el.getBoundingClientRect();
  const { offsetWidth = 0, offsetHeight = 0 } = el as HTMLElement;
  const sx = offsetWidth > 0 ? r.width / offsetWidth : 1;
  const sy = offsetHeight > 0 ? r.height / offsetHeight : 1;
  return inPage(
    map,
    new DOMRect(
      r.x + el.clientLeft * sx,
      r.y + el.clientTop * sy,
      el.clientWidth * sx,
      el.clientHeight * sy
    )
  );
};

const ITEMED = /flex|grid/u;
/** Whether the children of an element in `style` are a flex or grid box's items; with no box of its own, they are what it is (`items`). */
const itemsOf = ({ display }: CSSStyleDeclaration, items: boolean) =>
  display === "contents" ? items : ITEMED.test(display);

/** What `el` is drawn within, and what its children are. */
function placed(
  el: Element,
  style: CSSStyleDeclaration,
  here: Within,
  seq: number
): { around: Around; inside: Within } {
  const { position } = style;
  const positioned = position !== "static";
  const top = onTop(el);
  const stacks = positioned || here.items;
  const own = isStack(style, stacks);
  const level = stacks ? Number(style.zIndex) || 0 : 0;
  // Within a stacking context: its `z-index`, what stacks over the flow of its level, then document order.
  const order =
    top || positioned || own
      ? [...here.stack, top ? Number.POSITIVE_INFINITY : level, 1, seq]
      : [...here.flow, 0, 0, seq];
  let clip = here.clips.flow;
  if (top || position === "fixed") {
    clip = here.clips.fixed;
  } else if (position === "absolute") {
    clip = here.clips.absolute;
  }
  const ownClip = clipOfBox(el, style, here);
  const flow = ownClip ? both(clip, ownClip) : clip;
  const fixed = holdsFixed(style);
  const turn = ownTurn(style);
  const around: Around = {
    alpha: here.alpha,
    clip,
    item: here.items,
    order,
    turn: turn ? turned(here.turn, turn) : here.turn,
  };
  return {
    around,
    inside: {
      ...here,
      alpha: here.alpha * Number(style.opacity || 1),
      clips: {
        flow,
        absolute: positioned || fixed ? flow : here.clips.absolute,
        fixed: fixed ? flow : here.clips.fixed,
      },
      flow: top || positioned || own ? order : here.flow,
      stack: top || own ? order : here.stack,
      items: itemsOf(style, here.items),
      turn: around.turn,
    },
  };
}

/** Whether `el`'s own box paints anything: a ground, a border, a shadow, an outline, a generated box. */
const paintsBox = (el: Element, style: CSSStyleDeclaration, view: Window) =>
  style.visibility !== "hidden" &&
  (!CLEAR.has(style.backgroundColor) ||
    says(style.backgroundImage, "none") ||
    says(style.boxShadow, "none") ||
    says(style.backdropFilter, "none") ||
    (says(style.outlineStyle, "none") && style.outlineWidth !== "0px") ||
    ["Top", "Right", "Bottom", "Left"].some(
      (side) =>
        style.getPropertyValue(`border-${side.toLowerCase()}-width`) !== "0px"
    ) ||
    ["::before", "::after"].some((pseudo) =>
      GENERATES.test(view.getComputedStyle(el, pseudo).content)
    ));
const GENERATES = /^(?!none$|normal$)./u;

/** The 2 by 2 of every transform `el` stands in, its own left out: its ancestors', and those of the frames they stand in. */
const turnRound = (el: Element): Turn => {
  let turn = STRAIGHT;
  let up = drawnBy(el) ?? el.ownerDocument.defaultView?.frameElement;
  while (up) {
    const view = up.ownerDocument.defaultView;
    const own = view && ownTurn(view.getComputedStyle(up));
    turn = own ? turned(own, turn) : turn;
    up = drawnBy(up) ?? view?.frameElement;
  }
  return turn;
};

/** What {@link partsIn} asks of the picture it is for. */
interface Asked {
  /** The one element the picture is of, alone: nothing round it, behind it or clipping it. The page's whole when left out. */
  alone?: Element;
  /** The colour a frame's document paints its canvas; null when what stands under the frame shows through it. */
  groundOf: (frame: FrameElement, view: Window) => string | null;
  /** What no picture draws. */
  leftOut: (el: Element, at: Box) => boolean;
  /** The most parts drawn whole; past it, the rest are their boxes alone. */
  most: number;
  /** The pixels the picture gives one of the page's. */
  scale: number;
}

/** What the crop `box` of the top page shows of `view`'s document (or of `alone`, in it) and of each same-origin frame in it, in painting order. An element thinner than one of the picture's pixels is its children, which may overflow it. */
export function partsIn(
  view: Window,
  box: Box,
  { alone, groundOf, leftOut, most, scale }: Asked
): Part[] {
  const parts: Part[] = [];
  const known = new Map<Element, boolean>();
  let seq = 0;
  let wholes = 0;

  /** The frame at `at`'s own document, walked within what the frame stands in. */
  const enter = (frame: FrameElement, around: Around, inside: Within) => {
    const inner = frameDocument(frame);
    const within = inner?.defaultView;
    if (!(inner && within)) {
      return;
    }
    const map = into(inside.map, frame);
    const port = inPage(
      map,
      new DOMRect(0, 0, within.innerWidth, within.innerHeight)
    );
    const clip = both(around.clip, port);
    const colour = groundOf(frame, within);
    if (colour) {
      seq += 1;
      parts.push({
        ...around,
        alpha: inside.alpha,
        box: port,
        boxOf: (el) => inPage(map, el.getBoundingClientRect()),
        clip,
        colour,
        el: frame,
        kind: "ground",
        order: [...around.order, Number.NEGATIVE_INFINITY, 0, seq],
        view: within,
      });
    }
    walk(inner.documentElement, {
      ...inside,
      clips: { absolute: clip, fixed: clip, flow: clip },
      flow: around.order,
      held: heldIn(inner, within),
      items: false,
      map,
      stack: around.order,
      view: within,
    });
  };

  /** How `child`, in `style` at `at`, is drawn: whole, its own box, or not at all. */
  const kindOf = (
    child: Element,
    style: CSSStyleDeclaration,
    at: Box,
    here: Within,
    { around, inside }: { around: Around; inside: Within }
  ): "box" | "whole" | null => {
    if (
      wholes < most &&
      !(isFrame(child) && frameDocument(child)) &&
      Math.floor(at.w * scale) > 0 &&
      Math.floor(at.h * scale) > 0 &&
      drawnWhole(
        child,
        style,
        at,
        box,
        here,
        () =>
          inside.stack !== around.order &&
          stacksOut(child, inside.items, here.view, known)
      )
    ) {
      return "whole";
    }
    return paintsBox(child, style, here.view) ? "box" : null;
  };

  /** What of `child`'s insides is drawn apart looked at: all of them, or only the frames in it when it is `covered`, drawn whole. */
  const enterChild = (
    child: Element,
    style: CSSStyleDeclaration,
    { around, inside }: { around: Around; inside: Within },
    covered: boolean
  ) => {
    if (isFrame(child) && frameDocument(child)) {
      if (style.visibility !== "hidden") {
        enter(child, around, inside);
      }
    } else if (!covered || inside.held.frames.has(child)) {
      walk(child, inside, covered);
    }
  };

  /** `child` drawn, then its insides; `drawn` when a part it stands in already holds it. */
  const visit = (child: Element, here: Within, drawn: boolean) => {
    const at = inPage(here.map, child.getBoundingClientRect());
    if (leftOut(child, at)) {
      return;
    }
    // `display: contents` and its like: no box of its own, its children stand for it.
    const boxless = at.w === 0 && at.h === 0;
    if (!(boxless || meets(at, box))) {
      return;
    }
    seq += 1;
    const style = here.view.getComputedStyle(child);
    const place = placed(child, style, here, seq);
    const kind =
      drawn || boxless ? null : kindOf(child, style, at, here, place);
    const { clip } = place.around;
    if (kind && (!clip || meets(clip, at))) {
      wholes += kind === "whole" ? 1 : 0;
      parts.push({
        ...place.around,
        box: at,
        boxOf: (el) => inPage(here.map, el.getBoundingClientRect()),
        el: child,
        kind,
        view: here.view,
      });
    }
    enterChild(child, style, place, drawn || kind === "whole");
  };
  function walk(parent: Element, here: Within, drawn = false) {
    for (const child of drawnIn(parent)) {
      visit(child, here, drawn);
    }
  }
  const from = alone ?? view.document.documentElement;
  const start: Within = {
    alpha: 1,
    clips: { absolute: null, fixed: null, flow: null },
    flow: [],
    held: heldIn(view.document, view),
    items: false,
    map: mappingOf(from),
    stack: [],
    turn: turnRound(from),
    view,
  };
  if (alone) {
    visit(alone, start, false);
  } else {
    walk(from, start);
  }
  return parts.sort(byPaint);
}

/**
 * `part`'s size as it was laid out, before its transforms: its drawn box's,
 * undone by their 2 by 2, whose box is `|a|w + |c|h` by `|b|w + |d|h`. At or
 * near a turn of 45°, where every size of one sum draws one box, the
 * element's own rounded size stands.
 */
export function laidOut({ box, el, turn }: Part): { h: number; w: number } {
  if (isStraight(turn)) {
    return { w: box.w, h: box.h };
  }
  const [a, b, c, d] = [turn.a, turn.b, turn.c, turn.d].map(Math.abs);
  const det = a * d - b * c;
  if (Math.abs(det) > 0.2 * (a * d + b * c)) {
    return {
      w: (d * box.w - c * box.h) / det,
      h: (a * box.h - b * box.w) / det,
    };
  }
  const { offsetHeight, offsetWidth } = el as HTMLElement;
  const style = (el.ownerDocument.defaultView ?? window).getComputedStyle(el);
  return el.namespaceURI === SVG_NS
    ? {
        w: Number.parseFloat(style.width) || box.w,
        h: Number.parseFloat(style.height) || box.h,
      }
    : { w: offsetWidth, h: offsetHeight };
}
