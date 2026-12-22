/**
 * How big a drawing is, one rule for every reading of it: the design
 * graph's frame, a Preview's (preview-page.ts), the report's box (rig.ts) and the
 * picture (stage.ts `picture`). A story that names a crop
 * (`parameters.crop`, core `StoryCrop`) is laid out at its own width and
 * shown cut exactly to its element's border box and pad ({@link holdCrop});
 * any other is what it paints, laid out at its width but never padded out to
 * it ({@link drawnWidth}), and as far past each side as it paints (paint.ts).
 * Either is grown to hold the floating layers its story opened outside it
 * (layers.ts).
 */

import { isA } from "@cawco/core/realm";
import type { StoryCrop } from "@cawco/core/stage";
import { rectOf } from "@cawco/preview/overlay/frames";
import {
  CUT_FRAME,
  layersBox,
  layersOf,
  pastShown,
  reachPast,
  watchLayers,
  windowOf,
} from "./layers";
import { inkWidth, paintedIn } from "./paint";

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
 * an element that arrives or moves after the mount follows it. `beside`: no
 * layer grows it (layers.ts `watchLayers`). The release puts the whole
 * drawing back.
 */
export function holdCrop(
  frame: HTMLElement,
  body: HTMLElement,
  crop: StoryCrop,
  beside = false
): () => void {
  let asked = 0;
  const cut = () => {
    asked = 0;
    watch.moving();
    const box = cropBoxOf(body, crop)
      ? drawnBox(body, crop, beside ? [] : layersOf(body))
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
  const watch = watchLayers(body, soon, beside);
  cut();
  return () => {
    cancelAnimationFrame(asked);
    watch.release();
    cutTo(frame, body, null);
  };
}

/** Whether drawing `body` stands cut to its crop: its crop found what it names ({@link holdCrop}). */
export const cropHeld = (body: HTMLElement): boolean => cutBoxes.has(body);

/** The drawing's own box: its crop's, where its story names one ({@link holdCrop}); else as wide as it draws (paint.ts `inkWidth`), as tall as it lays out, and as far past each side as it paints (layers.ts `pastShown`). */
function ownBox(body: HTMLElement, crop?: StoryCrop | null): DrawnBox {
  const box = crop ? cropBoxOf(body, crop) : (cutBoxes.get(body) ?? null);
  if (box) {
    return box;
  }
  const painted = paintedIn(body);
  const past = pastShown(body, painted);
  const own = past.right
    ? body.offsetWidth + past.right
    : inkWidth(body, painted);
  return {
    x: -past.left,
    y: -past.top,
    w: past.left + own,
    h: past.top + body.offsetHeight + past.bottom,
  };
}

/** Box `box` of drawing `body` grown to hold each of `layers` whole, on whichever side it reaches past, from the body's start: an uncut drawing's frame grows for one at its foot and its end (layers.ts `holdLayers`), the only sides a layer reaches past it, and a cut one's holds them on every side ({@link holdCrop}). */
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
    layersBox(layers, windowOf(body))
  );
  const own = (page: number) => Math.ceil(page / scale);
  const cropped = cropHeld(body);
  const up = cropped ? own(reach.top) : 0;
  const back = cropped ? own(reach.left) : 0;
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
