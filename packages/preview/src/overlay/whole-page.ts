/**
 * The page as a whole, as a place a comment stands on: a press on blank
 * space (reading.ts `contentAt`) names the page, and its pin stands at that
 * point of it. Its box is all the page scrolls through, never less than its
 * window, so a press under a short page's content lies in it, and a point
 * kept as fractions of it lies on the page at every width. The room a host's
 * chrome takes round the page (page-room.ts) is no part of it: a point kept
 * without it stands on the same content inside it.
 */
import { type Box, inTop } from "./frames";
import { roomUnderFoot } from "./ink";
import { roomOverHead, roomRound } from "./page-room";
import { pageSized } from "./reading";
import { scrollerRound } from "./scrollers";
import { hitsAt, isWhole } from "./trees";

/**
 * The scroll container that carries the whole of `doc`'s page where its
 * document itself never scrolls (a decision page's cards, an app's shell):
 * the one round what stands at the middle of the window, page-sized; null
 * where the document carries it.
 */
const pageCarrier = (doc: Document): Element | null => {
  const view = doc.defaultView ?? window;
  const root = doc.scrollingElement ?? doc.documentElement;
  if (heightIn(doc) > root.clientHeight) {
    return null;
  }
  for (const hit of hitsAt(doc, view.innerWidth / 2, view.innerHeight / 2)) {
    const carrier = scrollerRound(hit);
    if (carrier && !isWhole(carrier) && pageSized(carrier)) {
      return carrier;
    }
  }
  return null;
};

/** What the overlay's own layers add to `doc`'s scroll, px: they stand in this page's alone. */
const roomIn = (doc: Document): number =>
  doc === document ? roomUnderFoot() : 0;

/** The room the host's chrome takes round `doc`'s content, px: given this page's alone. */
const roomAbout = (doc: Document): number =>
  doc === document ? roomRound() : 0;

/** The room a host's head takes over `doc`'s content, px: given this page's alone. */
const roomOver = (doc: Document): number =>
  doc === document ? roomOverHead() : 0;

/** How tall `doc`'s own page is, px, with none of the room round it: never less than its window. */
const heightIn = (doc: Document): number => {
  const root = doc.scrollingElement ?? doc.documentElement;
  return Math.max(
    root.scrollHeight - roomIn(doc) - roomAbout(doc),
    root.clientHeight
  );
};

/** `doc`'s whole page in its own window, px: `carrier`'s content ({@link pageCarrier}), else the document's. */
const wholeIn = (
  doc: Document,
  carrier: Element | null = pageCarrier(doc)
): DOMRect => {
  if (carrier) {
    const box = carrier.getBoundingClientRect();
    return new DOMRect(
      box.left + carrier.clientLeft - carrier.scrollLeft,
      box.top + carrier.clientTop - carrier.scrollTop,
      carrier.scrollWidth,
      carrier.scrollHeight
    );
  }
  const view = doc.defaultView ?? window;
  const root = doc.scrollingElement ?? doc.documentElement;
  return new DOMRect(
    -view.scrollX,
    roomOver(doc) - view.scrollY,
    root.scrollWidth,
    heightIn(doc)
  );
};

/** `doc`'s whole page in the top page, px. */
export const wholeBox = (doc: Document): Box => {
  const box = inTop(doc, wholeIn(doc));
  return {
    x: box.x + scrollX,
    y: box.y + scrollY,
    w: box.width,
    h: box.height,
  };
};

/** What a scroll that brings a point of `doc`'s page into view starts from: inside what carries the page, else its body. */
export const carriedIn = (doc: Document): Element => {
  const carrier = pageCarrier(doc);
  return carrier?.firstElementChild ?? carrier ?? doc.body;
};

/**
 * Where a box of the overlay's own is laid to stand at a point of `doc`'s
 * page now: on the page, so it scrolls with it; in the window where a scroll
 * container carries the page, to be laid again as that scrolls. Never past
 * what the page scrolls through, so it gives it no more to scroll.
 */
export const placesOn = (doc: Document) => {
  const view = doc.defaultView ?? window;
  const carrier = pageCarrier(doc);
  const whole = wholeIn(doc, carrier);
  const x = whole.x + (carrier ? 0 : view.scrollX);
  const y = whole.y + (carrier ? 0 : view.scrollY);
  const root = doc.scrollingElement ?? doc.documentElement;
  const foot = carrier ? y + whole.height : root.scrollHeight - roomIn(doc);
  return (point: { x: number; y: number }) => ({
    left: `${(x + point.x * whole.width).toFixed(2)}px`,
    position: carrier ? "fixed" : "absolute",
    top: `${Math.min(foot, y + point.y * whole.height).toFixed(2)}px`,
  });
};
