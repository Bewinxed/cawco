/**
 * What in the page is the overlay's own and what is the page's: its layers
 * and stand-ins told from the page's elements, its writes from the page's
 * changes, and the page's content nearest a point.
 */

import { OVERLAY_TOP } from "@cawco/core/house-root";
import { rectOf } from "./frames";
import { drawnIn } from "./trees";

/** The layer of stand-ins over a frame (embeds.ts): the overlay's own, never the page's. */
export const STAND_INS = "data-cawco-stand-ins";

/** What takes a finger over a frame of another origin in Comment mode (finger.ts): the overlay's own too. */
export const COVER_TAG = "cawco-cover";

/**
 * The overlay's own elements in the page: its host, its ink, pin and change
 * layers (the pins' room under the page's foot, and their pills' layer in
 * this document and in each same-origin frame's), and its stand-ins and
 * covers over frames of another origin (embeds.ts, finger.ts). What changes in them is never the
 * page's: a pill painted in its layer, read as the page's, placed every
 * mark again on the next frame, which painted the pill again, every frame.
 */
export const OVERLAY_OWN = `${OVERLAY_TOP}, cawco-overlay, svg[data-cawco-ink], svg[data-cawco-pins], cawco-pins, cawco-foot, [data-cawco-changes], [${STAND_INS}], ${COVER_TAG}`;
/** Whether `node` is the overlay's own or stands in it (a node of a frame's document included). */
export const ownNode = (node: Node | null): boolean => {
  const el =
    node?.nodeType === Node.ELEMENT_NODE
      ? (node as Element)
      : (node?.parentElement ?? null);
  return !!el?.closest(OVERLAY_OWN);
};
/** What a document's head holds that bears on what the page draws: its stylesheets, and the metas its viewport and colours are read from. */
const HEAD_DRAWS =
  'style, link[rel~="stylesheet" i], meta[name="viewport" i], meta[name="color-scheme" i]';
const headDraws = (node: Node): boolean =>
  node.nodeType === Node.ELEMENT_NODE && (node as Element).matches(HEAD_DRAWS);
/**
 * Whether `record` may change what the page draws, or where: never one of
 * the overlay's own ({@link ownNode}), nor one in the head that touches no
 * {@link HEAD_DRAWS}. A page keeps writing its head while nothing on it
 * moves (a tab icon drawn frame by frame into its `<link rel="icon">`, a
 * title that counts), and each write read as the page's measured its foot
 * and placed its marks again, for as long as the page stood open.
 */
export const changesPage = (record: MutationRecord): boolean => {
  const { target } = record;
  if (ownNode(target)) {
    return false;
  }
  const el =
    target.nodeType === Node.ELEMENT_NODE
      ? (target as Element)
      : target.parentElement;
  return (
    !el?.closest("head") ||
    headDraws(el) ||
    // What made it one of them is gone from it: a sheet turned off by its `rel`.
    record.attributeName === "rel" ||
    record.attributeName === "name" ||
    [...record.addedNodes, ...record.removedNodes].some(headDraws)
  );
};

/** A viewport point's distance from a box. */
const distanceTo = (r: DOMRect, x: number, y: number) =>
  Math.hypot(
    Math.max(r.left - x, 0, x - r.right),
    Math.max(r.top - y, 0, y - r.bottom)
  );

/** The content nearest the viewport's `x`, `y` inside `el`: down through what is only the page's box; null when it holds none. */
export const contentNearIn = (
  el: Element,
  x: number,
  y: number,
  pageSized: (one: Element) => boolean
): Element | null => {
  let at = nearestChild(el, x, y);
  while (at && pageSized(at)) {
    at = nearestChild(at, x, y);
  }
  return at;
};

/** The child of `el` with a box nearest the viewport's `x`, `y`, the overlay's own left out; null when it has none. */
const nearestChild = (el: Element, x: number, y: number): Element | null => {
  let nearest: Element | null = null;
  let least = Number.POSITIVE_INFINITY;
  for (const child of drawnIn(el)) {
    const r = rectOf(child);
    if (r.width > 0 && r.height > 0 && !child.closest(OVERLAY_OWN)) {
      const far = distanceTo(r, x, y);
      if (far < least) {
        nearest = child;
        least = far;
      }
    }
  }
  return nearest;
};
