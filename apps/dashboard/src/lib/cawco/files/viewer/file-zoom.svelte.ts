/**
 * A file zoomed by two fingers in its viewer, from the size it opens at to
 * {@link MOST} times it, the spot between the fingers staying between them,
 * while the page round it holds still (motion/spread). One finger scrolls it
 * both ways, as any scroller, once it is wider than the view.
 *
 * - {@link FileZoom}: a view of its own drawing (a PDF, a picture, a slide)
 *   lays itself out at `by` times its size, its picture stretched while the
 *   fingers are down (`held`) and drawn again as they lift.
 * - {@link zoomsText}: words and code, whose lines never break anew: their
 *   scroller is drawn scaled (ZoomedText).
 * - {@link zoomsViewer}: a Word page and a grid, whose library zooms round
 *   the pointer by itself on a Ctrl-wheel (@silurus/ooxml 0.91.2's, as a
 *   trackpad's pinch is said): the fingers are handed to it as one.
 */
import { flushSync } from "svelte";
import type { Attachment } from "svelte/attachments";
import { SCROLLERS } from "#lib/components/ui/scroll-edge/head-scrub.js";
import type { Point } from "#lib/platform/motion/scrub.js";
import { spread } from "#lib/platform/motion/spread.js";
import { swipeHeld } from "../../workspace/swiping.svelte";

/** How far a file zooms in. */
const MOST = 4;

const clamp = (value: number, least: number, most: number) =>
  Math.min(most, Math.max(least, value));

/**
 * Where a box stands scrolled while fingers hold it, to the fraction of a
 * pixel, which a browser may round away (WebKit's `scrollLeft` is a whole
 * number): read back at every move, half a pixel went each time and the zoom
 * grew it, so markdown and code slid some 100px out of the fingers. PDF.js
 * keeps its own so (its viewer's `panBy`).
 *
 * It is always put at a place (`scrollTo`), never moved by a distance: on an
 * iPhone `scrollBy` is sent to the box's own scroll view as a distance, and
 * Safari 26.0, laying the box out anew in the same frame, already stands it
 * there and adds the distance again, so a page flew off at twice the pace.
 */
class Place {
  left: number;
  top: number;
  readonly #box: Element;

  constructor(box: Element) {
    this.#box = box;
    this.left = box.scrollLeft;
    this.top = box.scrollTop;
  }

  /** The box at `left` and `top`, as far as it scrolls. */
  to(left: number, top: number): void {
    const box = this.#box;
    box.scrollTo({ behavior: "instant", left, top });
    this.left = heldAt(left, box.scrollLeft);
    this.top = heldAt(top, box.scrollTop);
  }
}
/** Where the box stands on one axis: as asked, unless its end stopped it short. */
const heldAt = (asked: number, stands: number): number =>
  Math.abs(asked - stands) < 1 ? asked : stands;

/** What a zoom holds between the fingers when no part of the file stands under them. */
const PART = "[data-zoom-part]";

/** `part`'s box, where it stands on the screen with `scroller` scrolled to its start. */
const boxIn = (scroller: Element, part: Element) => {
  const { height, left, top, width } = part.getBoundingClientRect();
  return {
    height,
    left: left + scroller.scrollLeft,
    top: top + scroller.scrollTop,
    width,
  };
};

/**
 * Runs `zoom`, which draws `part` at another size, the spot of it that stood
 * at `at` less the fingers' move (`dx`, `dy`) standing at `at` after.
 */
const holdSpot = (
  { part, place, scroller }: { part: Element; place: Place; scroller: Element },
  { at, dx, dy }: { at: Point; dx: number; dy: number },
  zoom: () => void
): void => {
  const was = boxIn(scroller, part);
  const x = (place.left + at.x - dx - was.left) / was.width;
  const y = (place.top + at.y - dy - was.top) / was.height;
  zoom();
  const now = boxIn(scroller, part);
  place.to(now.left + x * now.width - at.x, now.top + y * now.height - at.y);
};

export class FileZoom {
  /** How many times its opening size the file is laid out at. */
  by = $state(1);
  /** The fingers are down. */
  held = $state(false);

  /** `most`: how far it zooms in, for a picture larger than its view. */
  constructor(most: () => number = () => MOST) {
    this.#most = most;
  }
  readonly #most: () => number;

  /** On the view's scroller, its parts marked `data-zoom-part`. */
  readonly fingers: Attachment<HTMLElement> = (scroller) => {
    let from = 1;
    let part: Element | null = null;
    let place = new Place(scroller);
    return spread({
      start: (target) => {
        if (swipeHeld()) {
          return false;
        }
        from = this.by;
        part = target.closest(PART) ?? scroller.querySelector(PART);
        place = new Place(scroller);
        this.held = true;
        return part !== null;
      },
      move: (by, at, dx, dy) => {
        if (!part) {
          return;
        }
        const next = clamp(from * by, 1, this.#most());
        holdSpot({ part, place, scroller }, { at, dx, dy }, () => {
          if (next !== this.by) {
            flushSync(() => {
              this.by = next;
            });
          }
        });
      },
      end: () => {
        this.held = false;
      },
    })(scroller);
  };
}

/**
 * On the sideways scroller of ZoomedText, `zoom` the size it draws its one
 * scroller of lines at.
 */
export const zoomsText =
  (zoom: FileZoom): Attachment<HTMLElement> =>
  (frame) => {
    let from = 1;
    let lines: Element | null = null;
    /** The frame's place, sideways, and the lines' own, down them. */
    let across = new Place(frame);
    let down = across;
    return spread({
      start: () => {
        lines = frame.querySelector(SCROLLERS);
        if (swipeHeld() || !lines) {
          return false;
        }
        from = zoom.by;
        across = new Place(frame);
        down = new Place(lines);
        return true;
      },
      move: (by, at, dx, dy) => {
        if (!lines) {
          return;
        }
        const was = zoom.by;
        const next = clamp(from * by, 1, MOST);
        const box = frame.getBoundingClientRect();
        const x = at.x - box.left;
        const y = at.y - box.top;
        // The spot between the fingers before they moved, in the lines' own px.
        const left = (across.left + x - dx) / was;
        const top = down.top + (y - dy) / was;
        if (next !== was) {
          flushSync(() => {
            zoom.by = next;
          });
        }
        down.to(down.left, top - y / next);
        across.to(left * next - x, across.top);
      },
      end: () => undefined,
    })(frame);
  };

/** The most one Ctrl-wheel zooms the library by, and the pixels that ask for it (its `canvas-viewer-mechanics`). */
const STEP = 1.1;
const STEP_PX = 10;

const SCROLLS = /auto|scroll/u;
/** The box inside `node` round `target` that scrolls, whether or not it has more to show now. */
const scrollerRound = (target: Element, node: Element): Element | null => {
  for (
    let box: Element | null = target;
    box && box !== node;
    box = box.parentElement
  ) {
    const { overflowX, overflowY } = getComputedStyle(box);
    if (SCROLLS.test(`${overflowX} ${overflowY}`)) {
      return box;
    }
  }
  return null;
};

/** On the box a library's viewer stands in: `scale` reads the size it draws at, `least` the smallest it goes to; `end`, the fingers lifted. */
export const zoomsViewer = ({
  end,
  least,
  part,
  scale,
}: {
  end?: () => void;
  least: () => number;
  /** What it draws and scrolls whole, as a selector (a Word page); none where it draws only what is in sight (a grid), whose spot is the library's to hold. */
  part?: string;
  scale: () => number;
}): Attachment<HTMLElement> => {
  /** Its viewer at `next`, the spot at `at` staying there: as many of its steps as that takes. */
  const zoomTo = (scroller: Element, next: number, at: Point) => {
    const steps = Math.log(next / scale()) / Math.log(STEP);
    for (let left = Math.abs(steps); left > 0; left -= 1) {
      scroller.dispatchEvent(
        new WheelEvent("wheel", {
          bubbles: true,
          cancelable: true,
          clientX: at.x,
          clientY: at.y,
          ctrlKey: true,
          deltaY: -Math.sign(steps) * Math.min(left, 1) * STEP_PX,
        })
      );
    }
  };
  return (node) => {
    let from = 1;
    let scroller: Element | null = null;
    let place = new Place(node);
    let held: Element | null = null;
    return spread({
      start: (target) => {
        scroller = scrollerRound(target, node);
        from = scale();
        place = new Place(scroller ?? node);
        held = part ? target.closest(part) : null;
        return scroller !== null && !swipeHeld();
      },
      move: (by, at, dx, dy) => {
        if (scroller) {
          const box = scroller;
          const zoom = () => zoomTo(box, clamp(from * by, least(), MOST), at);
          // The library reads where it stands, and scrolls it as it zooms.
          place.to(place.left - dx, place.top - dy);
          if (held?.isConnected) {
            const still = { at, dx: 0, dy: 0 };
            holdSpot({ part: held, place, scroller: box }, still, zoom);
          } else {
            zoom();
            place = new Place(box);
          }
        }
      },
      end: () => end?.(),
    })(node);
  };
};
