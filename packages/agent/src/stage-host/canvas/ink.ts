/**
 * How big a drawing is, one rule for every reading of it: the design
 * graph's frame, a Preview's (preview-page.ts), the report's box (rig.ts) and the
 * picture (stage.ts `picture`). A story that names a crop
 * (`parameters.crop`, core `StoryCrop`) is laid out at its own width and
 * shown cut exactly to its element's border box and pad ({@link holdCrop});
 * any other is what it draws, laid out at its width but never padded out to
 * it ({@link drawnWidth}). Either is grown to hold the floating layers its
 * story opened outside it (layers.ts).
 */

import { childElements, isA, styleOf } from "@cawco/core/realm";
import type { StoryCrop } from "@cawco/core/stage";
import { rectOf } from "@cawco/preview/overlay/frames";
import {
  CUT_FRAME,
  layersOf,
  reachPast,
  watchLayers,
  windowOf,
} from "./layers";

/** A color of no alpha, as a computed value writes it. */
const NO_ALPHA = /^rgba\(.*,\s*0\)$|\/\s*0\)$/u;

/** Whether a color is painted at all: neither transparent nor of no alpha. */
const painted = (color: string): boolean =>
  color !== "transparent" && !NO_ALPHA.test(color);

/**
 * Whether element `el` draws something of its own: a box with no element
 * in it, a border, an outline, a shadow, a background image, or a
 * background of its own on a box narrower than the drawing (`across`, its
 * body's width). A box that holds others across the drawing's whole width
 * with only a background (a story's wrapper laid out at the screen's
 * width) is the drawing's ground, not something it shows.
 */
function drawsOwn(el: Element, across: number): boolean {
  if (!el.firstElementChild) {
    return true;
  }
  const style = styleOf(el);
  const border = ["top", "right", "bottom", "left"].some(
    (side) =>
      style.getPropertyValue(`border-${side}-style`) !== "none" &&
      Number.parseFloat(style.getPropertyValue(`border-${side}-width`)) > 0 &&
      painted(style.getPropertyValue(`border-${side}-color`))
  );
  return (
    border ||
    style.boxShadow !== "none" ||
    (style.outlineStyle !== "none" &&
      Number.parseFloat(style.outlineWidth) > 0) ||
    style.backgroundImage !== "none" ||
    (painted(style.backgroundColor) &&
      el.getBoundingClientRect().width < across - 1)
  );
}

/** The outermost boxes a story lays out in drawing `body`: its children, past every box-less wrapper a decorator mounts it in (`display: contents`), its fixed layers left out (layers.ts). */
function* rootsOf(body: Element): Generator<Element> {
  for (const child of childElements(body)) {
    const { display, position } = styleOf(child);
    if (display === "contents") {
      yield* rootsOf(child);
    } else if (position !== "fixed") {
      yield child;
    }
  }
}

/**
 * How far right what a drawing draws reaches from its body's start, px,
 * or its whole width where it stands as far in from its end as from its
 * start (a screen with its padding, a centred one):
 * its outermost boxes narrower than its body ({@link rootsOf}), whatever
 * they paint, for a row's padding past its last control is part of the row
 * as it is of one that paints a ground; every box that draws something of
 * its own ({@link drawsOwn}) and every
 * run of text, each cut where an ancestor clips its overflow. A story laid
 * out at a screen's width that shows one cut of it (the calls page's crop)
 * draws that cut alone, and its Preview stands at that width, not the
 * screen's.
 */
function inkWidth(body: HTMLElement): number {
  const { left, width: across } = body.getBoundingClientRect();
  const clipKept = new Map<Element, number>();
  /** The rightmost edge `el`'s ancestors up to the body let it show at. */
  const clipOf = (el: Element | null): number => {
    if (!el || el === body) {
      return Number.POSITIVE_INFINITY;
    }
    const kept = clipKept.get(el);
    if (kept !== undefined) {
      return kept;
    }
    const style = styleOf(el);
    const own =
      style.overflowX === "visible"
        ? Number.POSITIVE_INFINITY
        : el.getBoundingClientRect().right;
    const clip = Math.min(own, clipOf(el.parentElement));
    clipKept.set(el, clip);
    return clip;
  };
  let right = 0;
  let start = Number.POSITIVE_INFINITY;
  // Its own outermost boxes, their padding with them, where they stand narrower than the drawing.
  for (const root of rootsOf(body)) {
    const box = root.getBoundingClientRect();
    if (box.width > 0 && box.height > 0 && box.width < across - 1) {
      right = Math.max(right, box.right - left);
      start = Math.min(start, box.left - left);
    }
  }
  // Every node: an element or a run of text is read, anything else passed by.
  const walk = body.ownerDocument.createTreeWalker(body, NodeFilter.SHOW_ALL);
  const range = body.ownerDocument.createRange();
  for (let node = walk.nextNode(); node; node = walk.nextNode()) {
    let box: DOMRect | null = null;
    let from: Element | null = null;
    if (isA(node, "Text")) {
      if (node.data.trim()) {
        range.selectNodeContents(node);
        box = range.getBoundingClientRect();
        from = node.parentElement;
      }
    } else if (isA(node, "Element") && drawsOwn(node, across)) {
      box = node.getBoundingClientRect();
      from = node.parentElement;
    }
    if (box && box.width > 0 && box.height > 0) {
      right = Math.max(right, Math.min(box.right, clipOf(from)) - left);
      start = Math.min(start, box.left - left);
    }
  }
  // Drawn as far in from its end as from its start (a screen padded, or centred): it is laid out across its whole width.
  return across - right <= Math.max(0, start) + 1 ? across : Math.ceil(right);
}

/** A box in px, from the drawing body's start. */
export interface DrawnBox {
  h: number;
  w: number;
  x: number;
  y: number;
}

/**
 * The box crop `crop` names in drawing `body`: the border boxes of every
 * element its selectors find there, one box round them all, `pad` px out
 * on each side, from the body's start; null where they find none.
 */
function cropBoxOf(body: HTMLElement, crop: StoryCrop): DrawnBox | null {
  const from = body.getBoundingClientRect();
  let box: { bottom: number; left: number; right: number; top: number } | null =
    null;
  for (const selector of crop.selector) {
    let found: NodeListOf<Element>;
    try {
      found = body.querySelectorAll(selector);
    } catch {
      continue;
    }
    for (const el of found) {
      const r = el.getBoundingClientRect();
      if (r.width === 0 && r.height === 0) {
        continue;
      }
      box = box
        ? {
            left: Math.min(box.left, r.left),
            top: Math.min(box.top, r.top),
            right: Math.max(box.right, r.right),
            bottom: Math.max(box.bottom, r.bottom),
          }
        : { left: r.left, top: r.top, right: r.right, bottom: r.bottom };
    }
  }
  if (!box) {
    return null;
  }
  const x = Math.floor(box.left - from.left - crop.pad);
  const y = Math.floor(box.top - from.top - crop.pad);
  return {
    x,
    y,
    w: Math.ceil(box.right - from.left + crop.pad) - x,
    h: Math.ceil(box.bottom - from.top + crop.pad) - y,
  };
}

/** Each cropped body's box as {@link holdCrop} last cut it. */
const cutBoxes = new WeakMap<HTMLElement, DrawnBox>();

/**
 * Frame `frame` stood at `box` of its body `body`: as big as the box,
 * clipping the rest, what it shows moved so the box stands at its start;
 * the whole drawing where `box` is null. Where the frame holds the body's
 * width's document (the stage's drawing), that document is moved and the
 * story keeps the layout it has in the app's window, so a layer it opens
 * above or before the box has the room the app gives it; in a build's
 * cut (mount.ts), inside that document, the body is moved. Whatever is placed from
 * the frame's corner reads where things stand off their own boxes, so the
 * move is carried to it.
 */
function cutTo(frame: HTMLElement, body: HTMLElement, box: DrawnBox | null) {
  if (box) {
    cutBoxes.set(body, box);
  } else {
    cutBoxes.delete(body);
  }
  if (box) {
    frame.dataset[CUT_FRAME] = "";
  } else {
    delete frame.dataset[CUT_FRAME];
  }
  frame.style.inlineSize = box ? `${box.w}px` : "";
  frame.style.blockSize = box ? `${box.h}px` : "";
  frame.style.overflow = box ? "clip" : "";
  frame.style.overflowClipMargin = box ? "0px" : "";
  const host = body.ownerDocument.defaultView?.frameElement;
  const moved =
    isA(host, "HTMLIFrameElement") && frame.contains(host) ? host : body;
  moved.style.marginInlineStart = box ? `${-box.x}px` : "";
  moved.style.marginBlockStart = box ? `${-box.y}px` : "";
}

/**
 * Frame `frame` held cut to the crop its story names ({@link cropBoxOf}),
 * grown on every side to hold the layers its story opened (a popover that
 * opens upward from it): the box every reading of it says
 * ({@link drawnBox}). Measured now and again in the next animation frame
 * after the drawing or a layer moves ({@link watchLayers}), so a crop of
 * an element that arrives or moves after the mount follows it. The release
 * puts the whole drawing back.
 */
export function holdCrop(
  frame: HTMLElement,
  body: HTMLElement,
  crop: StoryCrop
): () => void {
  let asked = 0;
  const cut = () => {
    asked = 0;
    const box = cropBoxOf(body, crop)
      ? drawnBox(body, crop, layersOf(body))
      : null;
    const was = cutBoxes.get(body);
    if (
      box?.x !== was?.x ||
      box?.y !== was?.y ||
      box?.w !== was?.w ||
      box?.h !== was?.h
    ) {
      cutTo(frame, body, box);
    }
  };
  const soon = () => {
    asked ||= requestAnimationFrame(cut);
  };
  const unwatch = watchLayers(body, soon);
  cut();
  return () => {
    cancelAnimationFrame(asked);
    unwatch();
    cutTo(frame, body, null);
  };
}

/** Whether drawing `body` stands cut to its crop: its crop found what it names ({@link holdCrop}). */
export const cropHeld = (body: HTMLElement): boolean => cutBoxes.has(body);

/** The drawing's own box: its crop's, where its story names one ({@link holdCrop}); else at its start, as tall as it lays out and as wide as it draws ({@link inkWidth}), its whole width where it fills its screen (runtime.ts `sizeBody` set its height). */
function ownBox(body: HTMLElement, crop?: StoryCrop | null): DrawnBox {
  const box = crop ? cropBoxOf(body, crop) : (cutBoxes.get(body) ?? null);
  if (box) {
    return box;
  }
  const own = body.offsetWidth;
  return {
    x: 0,
    y: 0,
    w: body.style.blockSize ? own : Math.min(own, inkWidth(body)),
    h: body.offsetHeight,
  };
}

/** Box `box` of drawing `body` grown to hold each of `layers` whole, on whichever side it reaches past, from the body's start: an uncut drawing's frame grows at its foot and its end (layers.ts `holdLayers`), the only sides a layer reaches past it, and a cut one's holds them on every side ({@link holdCrop}). */
function grownBox(
  body: HTMLElement,
  box: DrawnBox,
  layers: readonly HTMLElement[]
): DrawnBox {
  if (layers.length === 0) {
    return box;
  }
  // Read in the page's viewport (layers.ts), where the drawing may stand scaled (Fit's zoom): its own px are the page's over that scale.
  const at = rectOf(body);
  const scale = body.offsetWidth > 0 ? at.width / body.offsetWidth : 1;
  const left = at.left + box.x * scale;
  const top = at.top + box.y * scale;
  const reach = reachPast(
    {
      left,
      top,
      right: left + box.w * scale,
      bottom: top + box.h * scale,
    },
    layers,
    windowOf(body)
  );
  const own = (page: number) => Math.ceil(page / scale);
  const up = own(reach.top);
  const back = own(reach.left);
  return {
    x: box.x - back,
    y: box.y - up,
    w: box.w + back + own(reach.right),
    h: box.h + up + own(reach.bottom),
  };
}

/**
 * The box drawing `body` stands at for every reading of it: its own box
 * ({@link ownBox}) grown to hold each floating layer in `layers` (layers.ts
 * `layersOf`, what its story opened outside it) whole, on whichever side it
 * reaches past, from the body's start.
 */
export const drawnBox = (
  body: HTMLElement,
  crop?: StoryCrop | null,
  layers: readonly HTMLElement[] = []
): DrawnBox => grownBox(body, ownBox(body, crop), layers);

/** How far right drawing `body` and its `layers` reach from the start of its own box (a crop's where it stands cut to one): how wide it stands for every reading of it ({@link drawnBox}). */
export function drawnWidth(
  body: HTMLElement,
  layers: readonly HTMLElement[] = []
): number {
  const own = ownBox(body);
  const box = grownBox(body, own, layers);
  return box.x + box.w - own.x;
}
