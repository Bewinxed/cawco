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
import type { Point } from "#lib/platform/motion/scrub.js";
import { spread } from "#lib/platform/motion/spread.js";
import { swipeHeld } from "../../workspace/swiping.svelte";

/** How far a file zooms in. */
const MOST = 4;

const clamp = (value: number, least: number, most: number) =>
  Math.min(most, Math.max(least, value));

/** What a zoom holds between the fingers when no part of the file stands under them. */
const PART = "[data-zoom-part]";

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
    return spread({
      start: (target) => {
        if (swipeHeld()) {
          return false;
        }
        from = this.by;
        part = target.closest(PART) ?? scroller.querySelector(PART);
        this.held = true;
        return part !== null;
      },
      move: (by, at, dx, dy) => {
        scroller.scrollBy({ behavior: "instant", left: -dx, top: -dy });
        const next = clamp(from * by, 1, this.#most());
        if (next === this.by || !part) {
          return;
        }
        const was = part.getBoundingClientRect();
        flushSync(() => {
          this.by = next;
        });
        const now = part.getBoundingClientRect();
        scroller.scrollBy({
          behavior: "instant",
          left: now.left + ((at.x - was.left) / was.width) * now.width - at.x,
          top: now.top + ((at.y - was.top) / was.height) * now.height - at.y,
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
    return spread({
      start: () => {
        lines = frame.querySelector(".head-fade-scroller");
        if (swipeHeld() || !lines) {
          return false;
        }
        from = zoom.by;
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
        const left = (frame.scrollLeft + x - dx) / was;
        const top = lines.scrollTop + (y - dy) / was;
        if (next !== was) {
          flushSync(() => {
            zoom.by = next;
          });
        }
        lines.scrollTop = top - y / next;
        frame.scrollLeft = left * next - x;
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
  scale,
}: {
  end?: () => void;
  least: () => number;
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
    return spread({
      start: (target) => {
        scroller = scrollerRound(target, node);
        from = scale();
        return scroller !== null && !swipeHeld();
      },
      move: (by, at, dx, dy) => {
        if (scroller) {
          scroller.scrollBy({ behavior: "instant", left: -dx, top: -dy });
          zoomTo(scroller, clamp(from * by, least(), MOST), at);
        }
      },
      end: () => end?.(),
    })(node);
  };
};
