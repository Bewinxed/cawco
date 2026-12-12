/**
 * How big a drawing is, one rule for every reading of it: the design
 * graph's frame, a Preview's (embed.ts), the report's box (rig.ts) and the
 * picture (stage.ts `picture`). A story that names a crop
 * (`parameters.crop`, core `StoryCrop`) is laid out at its own width and
 * shown cut exactly to its element's border box and pad ({@link holdCrop});
 * any other is what it draws, laid out at its width but never padded out to
 * it ({@link drawnWidth}). Either is grown to hold the floating layers its
 * story opened outside it (layers.ts).
 */

import { isA, SizeWatch, styleOf } from "@cawco/core/realm";
import type { StoryCrop } from "@cawco/core/stage";
import { rectOf } from "@cawco/preview/overlay/frames";
import { reachPast, windowOf } from "./layers";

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

/**
 * How far right what a drawing draws reaches from its body's start, px,
 * or its whole width where it stands as far in from its end as from its
 * start (a screen with its padding, a centred one):
 * every box that draws something of its own ({@link drawsOwn}) and every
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

/** Frame `frame` stood at `box` of its body `body`: as big as the box, clipping the rest, the body moved so the box stands at its start; the whole drawing where `box` is null. */
function cutTo(frame: HTMLElement, body: HTMLElement, box: DrawnBox | null) {
  if (box) {
    cutBoxes.set(body, box);
  } else {
    cutBoxes.delete(body);
  }
  frame.style.inlineSize = box ? `${box.w}px` : "";
  frame.style.blockSize = box ? `${box.h}px` : "";
  frame.style.overflow = box ? "clip" : "";
  frame.style.overflowClipMargin = box ? "0px" : "";
  body.style.marginInlineStart = box ? `${-box.x}px` : "";
  body.style.marginBlockStart = box ? `${-box.y}px` : "";
}

/**
 * Frame `frame` held cut to the crop its story names ({@link cropBoxOf}),
 * measured now and again in the next animation frame after its body lays
 * out anew or its content changes, so a crop of an element that arrives or
 * moves after the mount follows it. The release puts the whole drawing back.
 */
export function holdCrop(
  frame: HTMLElement,
  body: HTMLElement,
  crop: StoryCrop
): () => void {
  let asked = 0;
  const cut = () => {
    asked = 0;
    const box = cropBoxOf(body, crop);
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
  const sizes = new SizeWatch(soon);
  sizes.observe(body);
  const changes = new MutationObserver(soon);
  changes.observe(body, { childList: true, subtree: true, attributes: true });
  cut();
  return () => {
    cancelAnimationFrame(asked);
    sizes.disconnect();
    changes.disconnect();
    cutTo(frame, body, null);
  };
}

/** Whether drawing `body` stands cut to its crop: its crop found what it names ({@link holdCrop}). */
export const cropHeld = (body: HTMLElement): boolean => cutBoxes.has(body);

/** The drawing's own box: its crop's, where its story names one ({@link holdCrop}); else at its start, as tall as it lays out and as wide as it draws ({@link inkWidth}), its whole width where it fills its screen (runtime.ts `sizeBody` set its height). */
function ownBox(body: HTMLElement, crop?: StoryCrop | null): DrawnBox {
  const box = cutBoxes.get(body) ?? (crop ? cropBoxOf(body, crop) : null);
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

/** Box `box` of drawing `body` grown to hold each of `layers` whole, on whichever side it reaches past, from the body's start. */
function grownBox(
  body: HTMLElement,
  box: DrawnBox,
  layers: readonly HTMLElement[]
): DrawnBox {
  if (layers.length === 0) {
    return box;
  }
  // Read in the page's viewport (layers.ts), where the drawing may stand scaled (a map card's column): its own px are the page's over that scale.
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
