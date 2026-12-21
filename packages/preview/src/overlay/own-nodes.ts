/**
 * What in the page is the overlay's own and what is the page's: its layers
 * and stand-ins told from the page's elements, its writes from the page's
 * changes, and the page's content nearest a point.
 */

import { OVERLAY_TOP } from "@cawco/core/house-root";
import { rectOf } from "./frames";
import { TOP_TAG } from "./top-layer";
import { drawnIn, hitAt, hitsAt } from "./trees";
import { movesNothing } from "./tune-cascade-names";

/** The layer of stand-ins over a frame (embeds.ts): the overlay's own, never the page's. */
export const STAND_INS = "data-cawco-stand-ins";

/** What takes a finger over a frame of another origin in Comment mode (finger.ts): the overlay's own too. */
export const COVER_TAG = "cawco-cover";

/**
 * The overlay's own elements in a page's trees: its box in each, whose root
 * holds every layer it draws there (top-layer.ts), and its stand-ins and
 * covers over frames of another origin (embeds.ts, finger.ts). What changes
 * in them is never the page's.
 */
export const OVERLAY_OWN = `${TOP_TAG}, [${STAND_INS}], ${COVER_TAG}`;
/**
 * The page's topmost element at the viewport's `x`, `y`, seen through the
 * overlay's own (`own`): the browser's one hit there (`elementFromPoint`,
 * whose hit test stops at the first box it meets), or where that is the
 * overlay's own, the first of all its hits that is the page's. Every hit
 * (`elementsFromPoint`) tests every box under the point: 14 to 23 ms a
 * point on the dashboard with 400 rows more at 4x CPU in Chromium, 2 to 5
 * ms in WebKit, where the first hit took 0.1 to 0.9 and 0.1.
 */
export const pageHit = (
  x: number,
  y: number,
  own: (node: Node) => boolean = ownNode
): Element | null => {
  const top = hitAt(document, x, y);
  return top && own(top)
    ? (hitsAt(document, x, y).find((hit) => !own(hit)) ?? null)
    : top;
};

/** Whether `node` is the overlay's own or stands in it, its box's root included (a node of a frame's document too). */
export const ownNode = (node: Node | null): boolean => {
  const el =
    node?.nodeType === Node.ELEMENT_NODE
      ? (node as Element)
      : (node?.parentElement ?? null);
  if (!el) {
    return false;
  }
  if (el.closest(OVERLAY_OWN)) {
    return true;
  }
  const root = el.getRootNode();
  return "host" in root && ownNode((root as ShadowRoot).host);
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
  // Tune's own marks on the page's elements set what no page rule reads: as a pick marks its chain, nothing moves.
  if (ownNode(target) || movesNothing(record.attributeName)) {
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
