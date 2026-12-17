/**
 * THE READER'S SCROLL OF THE FIRST SCREEN IS THEIR PLACE.
 *
 * A cold load's rows stand in the server's first screen, a scroller of its
 * own over the list (Transcript `servedRows`, `servedPlace`), from the page's
 * first paint until the list is drawn in its place. A reader can scroll it in
 * that time. The list knew nothing of it: it was drawn at its tail, and a
 * fling 2,868px up a phone's conversation snapped back to the newest turn.
 *
 * So while a finger is on the first screen, or a scroll of it has not come to
 * rest, the list is not drawn (`moving`, ListLanding's reveal): an engine
 * hands no momentum from one scroller to another, and a scroller taken away
 * under a finger ends its gesture. At rest, where the first screen stands is
 * the reader's place (KeptPlace `standAt`), and the list is drawn there.
 */
import { untrack } from "svelte";
import type { Attachment } from "svelte/attachments";
import { blockOf } from "./open-at.svelte";
import type { Row } from "./rows";

/**
 * How long after its last scroll event a scroll has come to rest, ms, and how
 * many frames more it is listened for: virtua's own rule for the list's
 * scroll end, its patch's two frames with it (patches/virtua). A page's load
 * keeps the main thread busy, and a timer held back by it fires ahead of the
 * scroll events held back with it.
 */
const REST_MS = 150;
const REST_FRAMES = 2;

/** How far off the end still counts as the tail: a pixel's rounding. */
const TAIL_SLACK = 1;

export interface FirstScrollHost {
  readonly keeper: {
    readonly standAt: (place: { block: string; into: number } | null) => void;
    readonly standsAtTail: boolean;
  };
  readonly rowDraw: {
    readonly renderedRows: Row[];
  };
}

export class FirstScroll {
  readonly #host: FirstScrollHost;

  /** A finger is on the first screen, or its scroll has not come to rest. */
  moving = $state(false);

  constructor(host: FirstScrollHost) {
    this.#host = host;
  }

  /** On the first screen: its touches and its scroll, from the moment the page is live. */
  readonly read: Attachment<HTMLElement> = (screen) => {
    let finger = false;
    let scrolled = false;
    let quiet: ReturnType<typeof setTimeout> | undefined;
    let frame = 0;
    const unrest = (): void => {
      clearTimeout(quiet);
      cancelAnimationFrame(frame);
    };
    const rests = (): void => {
      if (scrolled) {
        scrolled = false;
        this.#host.keeper.standAt(this.#placeIn(screen));
      }
      this.moving = false;
    };
    const listen = (frames: number): void => {
      frame = requestAnimationFrame(() => {
        if (frames > 1) {
          listen(frames - 1);
        } else {
          rests();
        }
      });
    };
    const settle = (): void => {
      unrest();
      if (!finger) {
        quiet = setTimeout(() => listen(REST_FRAMES), REST_MS);
      }
    };
    const scroll = (): void => {
      scrolled = true;
      this.moving = true;
      settle();
    };
    const touch = (): void => {
      finger = true;
      this.moving = true;
      unrest();
    };
    const lift = (event: TouchEvent): void => {
      if (event.touches.length === 0) {
        finger = false;
        settle();
      }
    };
    // Scrolled before the page was live: that scroll may still be moving.
    if (screen.scrollTop !== 0) {
      untrack(scroll);
    }
    const options = { passive: true } as const;
    screen.addEventListener("scroll", scroll, options);
    screen.addEventListener("touchstart", touch, options);
    screen.addEventListener("touchmove", touch, options);
    screen.addEventListener("touchend", lift, options);
    screen.addEventListener("touchcancel", lift, options);
    return () => {
      unrest();
      screen.removeEventListener("scroll", scroll);
      screen.removeEventListener("touchstart", touch);
      screen.removeEventListener("touchmove", touch);
      screen.removeEventListener("touchend", lift);
      screen.removeEventListener("touchcancel", lift);
      this.moving = false;
    };
  };

  /**
   * Where the first screen stands, as the list keeps a place (KeptPlace
   * `placeAt`): the first block of the row at the view's top and how far into
   * that row the view stands, or of the first row under it that has one. Null
   * at the tail, which a tail's screen, a reversed column, scrolls from.
   */
  #placeIn(screen: HTMLElement): { block: string; into: number } | null {
    if (
      this.#host.keeper.standsAtTail &&
      Math.abs(screen.scrollTop) <= TAIL_SLACK
    ) {
      return null;
    }
    const { top } = screen.getBoundingClientRect();
    const blocks = new Map(
      this.#host.rowDraw.renderedRows.map((row) => [row.key, blockOf(row)])
    );
    let place: { block: string; into: number } | null = null;
    for (const row of screen.querySelectorAll<HTMLElement>(
      "[data-served-row]"
    )) {
      const box = row.getBoundingClientRect();
      const block = blocks.get(row.dataset.servedRow ?? "");
      if (
        block !== undefined &&
        box.height > 0 &&
        box.bottom > top &&
        (place === null || top - box.top > place.into)
      ) {
        place = { block, into: top - box.top };
      }
    }
    return place;
  }
}
