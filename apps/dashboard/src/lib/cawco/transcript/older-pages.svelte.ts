import { detach } from "@cawco/core/detach";
/**
 * The scrolling transcript: the folded rows, virtualized. The live tail rides
 * as rows of its own (see `buildRowsFrom`), so streaming text, an open reasoning
 * block and the tool in flight all scroll with the conversation. Announces
 * genuine arrivals — and blocked-on-you — through a dedicated live region
 * beside the log, never through the virtualized container itself.
 */
import { flushSync, onDestroy, untrack } from "svelte";
import type { VirtualizerHandle } from "virtua/svelte";
import {
  type FrameObserver,
  frameObserver,
} from "#lib/platform/frame-observer.js";
import { whenIdle } from "#lib/platform/idle-build.svelte.js";
import { track } from "#lib/platform/track.js";
import { type SessionState, sessionsStore } from "../stores/sessions.svelte";
import { readOlderPage } from "../stores/transcript-reads.svelte";
import type { Row } from "./rows";

/** Viewports of rows kept ahead of the view at rest (`askOlder`). */
const LEAD_SCREENS = 3;

/** Pages read before the view with no scroll of the reader's (`askOlder`): one, in idle time. */
const UNASKED_PAGES = 1;

/**
 * How far a scroll coasts, in milliseconds of its speed: iOS's normal
 * deceleration rate, 0.998 a millisecond, as `rate / (1 - rate)`.
 */
const COAST_MS = 0.998 / (1 - 0.998);

/** The weight a scroll's speed takes against the ones before it. */
const SPEED_WEIGHT = 0.5;

export interface OlderPagesHost {
  readonly jumper: {
    readonly jumping: boolean;
  };
  readonly keeper: {
    readonly putPlace: () => boolean;
  };
  readonly landed: boolean;
  readonly pin: {
    readonly atBottom: boolean;
    lastWrite: number | null;
    readonly list: VirtualizerHandle | undefined;
    readonly listing: HTMLElement | undefined;
    readonly pinBottom: () => void;
    readonly tailTop: (node: HTMLElement) => number;
    readonly scroller: HTMLElement | undefined;
    readonly touchScroll: boolean;
  };
  readonly rowBuild: {
    readonly built: { readonly before: boolean };
    readonly builtPrint: string;
    readonly printOf: () => string;
    readonly rowCount: number;
  };
  readonly rowDraw: {
    readonly renderedRows: Row[];
  };
  readonly session: SessionState;
  readonly shown: boolean;
  readonly visible: boolean;
  readonly whole: {
    readonly holdView: () => void;
  };
}

export class OlderPages {
  readonly #host: OlderPagesHost;

  // Older pages
  /**
   * The session whose older pages this view asks for: the store's own. The
   * server's stand-in for it (see `SessionPane`) is dropped the moment the
   * store's read lands, and a page put in front of it would go with it.
   */
  paged(): SessionState | null {
    const store = sessionsStore.session(this.#host.session.instanceId);
    return store === this.#host.session ? store : null;
  }

  /**
   * OLDER PAGES ARE IN PLACE BEFORE THE READER REACHES THEM.
   *
   * The view holds the newest page and whatever its reader has scrolled up
   * to. The next older page is asked for while the rows still standing
   * between the view's top and the first row held (`ahead`) are more than
   * the scroll under way can cover: `LEAD_SCREENS` viewports at rest, and
   * moving up, as far again as the scroll's speed carries it while it slows
   * to a stop and while a page is read (`lead`). An iOS flick travels
   * several viewports (2,000-2,500px for a hard one on a 390px phone), and a
   * reader flicking again before it stops travels as far again each time:
   * one viewport of lead, as this asked before, was used up by the flick
   * that crossed it, and the reader met the strip before the rows. A list
   * shorter than its viewport is inside the lead by definition, so it fills,
   * a page at a time, until it can scroll or the conversation's start is in
   * hand.
   *
   * `ahead` counts the rows virtua holds in front of the list while a touch
   * scroll moves (`held`) only as far as the room before the list reaches
   * (`olderRoom`): past it they stand above the scroller's top, where no
   * scroll reaches them until virtua writes its held scroll at rest.
   *
   * Asked from the reader's scrolling and again once a page has landed (the
   * rows in front may still be too few), never before the list is drawn,
   * never for a pane off screen, and not again for a page that failed: that
   * one is read again by the newest page's rules (transcript-reads
   * `olderFailed`) or its own Try again (the strip above the list). Nor
   * while the store holds rows the list has not built yet (`printOf`
   * against `builtPrint`): the rows before the view are then the ones from
   * before the last page landed, and a second page was read for a view that
   * already had six screens in front (38 rows read as 548 on a cold load),
   * its rows put in front under a reader at the tail. The rows built ask
   * again (the row count, below).
   */
  askOlder(above: number): void {
    const store = this.paged();
    const { list } = this.#host.pin;
    if (
      !(list && this.#host.shown && this.#host.visible && store?.cursor) ||
      store.hydrating ||
      store.loading ||
      store.olderFault ||
      untrack(this.#host.rowBuild.printOf) !== this.#host.rowBuild.builtPrint
    ) {
      return;
    }
    this.readHeld();
    const ahead = above + Math.min(this.held, this.olderRoom);
    const viewport = list.getViewportSize();
    if (ahead >= this.lead(viewport)) {
      return;
    }
    if (this.speed > 0) {
      this.#movedAt ??= performance.now();
    }
    const moved = this.#movedAt !== null;
    // The room before the rows in view, or the reader on the move: now.
    if (moved || ahead < viewport) {
      this.#unidle();
      this.#read(store);
      return;
    }
    // Neither: one page, once the page is idle, and no more until the
    // reader scrolls up.
    if (this.#idleRead || this.#readUnasked >= UNASKED_PAGES) {
      return;
    }
    this.#idleRead = whenIdle(() => {
      this.#idleRead = null;
      if (
        store.cursor &&
        !(store.hydrating || store.loading || store.olderFault) &&
        this.paged() === store
      ) {
        this.#readUnasked += 1;
        this.#read(store);
      }
    });
  }

  /**
   * THE PAGES BEFORE THE VIEW ARE READ AS THE READER SCROLLS TO THEM. A
   * conversation opened at its tail reads `UNASKED_PAGES` page before the
   * rows on its own, once the page is idle, and the rest only once the
   * reader scrolls up (`speed`): a cold load read three pages of 250 rows
   * at once, among the load's own work (1,145-1,304ms on the rig), for a
   * reader who may never scroll. The room before the rows on screen is
   * read for at once, as before: a list shorter than its view fills.
   */
  #movedAt: number | null = null;

  /** Pages read before the reader scrolled up. */
  #readUnasked = 0;

  /** The page waiting for an idle moment, to call off. */
  #idleRead: (() => void) | null = null;

  #unidle(): void {
    this.#idleRead?.();
    this.#idleRead = null;
  }

  #read(store: SessionState): void {
    const asked = performance.now();
    detach(
      readOlderPage(store.instanceId).then(() => {
        this.readMs = performance.now() - asked;
      }),
      "readOlderPage"
    );
  }

  /**
   * How far ahead of the view the first row held must stand, px: the lead
   * at rest, and the distance the scroll's own speed still carries it, as
   * iOS projects a scroll's coast (UIScrollView's normal deceleration, 0.998
   * a millisecond: `speed * 0.998 / (1 - 0.998)`, Apple's "Designing Fluid
   * Interfaces", WWDC 2018) and while a page is read (`readMs`).
   */
  lead(viewport: number): number {
    return viewport * LEAD_SCREENS + this.speed * (COAST_MS + this.readMs);
  }

  /** How fast the view moves up, px/ms, smoothed over its scrolls; 0 at rest. */
  speed = 0;

  /** Where the scroll stood when last heard, and when. */
  #last: { at: number; top: number } | null = null;

  /** How long the last older page took to be read, ms. */
  readMs = 0;

  /**
   * Where the view stood when its scroll was last heard, px: kept through
   * rest (`#last` is let go there), so a change above the list heard after
   * the browser has clamped the view (`keepPlace`) knows where it stood.
   */
  viewTop: number | null = null;

  /**
   * A scroll to `top`: its upward speed, kept for the lead (`lead`). A
   * write of virtua's at rest (its held scroll) moves the view down and
   * reads as no speed up.
   */
  noteScroll(top: number): void {
    this.viewTop = top;
    const at = performance.now();
    const last = this.#last;
    this.#last = { at, top };
    if (this.strip === "room" && !this.roomHeld) {
      this.roomHeld = true;
    }
    if (!last || at <= last.at) {
      return;
    }
    const now = Math.max(0, (last.top - top) / (at - last.at));
    this.speed = this.speed * (1 - SPEED_WEIGHT) + now * SPEED_WEIGHT;
  }

  /** The scroll came to rest (virtua's scroll end): no speed, and nothing held in front. */
  rested(): void {
    this.speed = 0;
    this.#last = null;
    this.roomHeld = false;
    this.readHeld();
  }

  /**
   * THE ROOM BEFORE THE ROWS STAYS UNTIL THE SCROLL OVER IT RESTS. The page
   * that ends the conversation takes the room with it (`Built.before`); one
   * landing mid-flick would take the room, and the rows virtua holds in it,
   * from under the reader, and putting the view back would write the scroll
   * iOS is moving. So a scroll that began while the room stood keeps it
   * (the markup) until virtua's scroll end, which never comes while a finger
   * is down.
   *
   * A scroll holds the room only where the room stands. Where the page
   * before could not be read, the strip says why instead; a scroll there
   * holding the room swapped the line for the room, several screens taller,
   * and its rest swapped them back. At the tail the line's return clamped
   * the view, that clamp's scroll held the room again, the pin wrote the
   * view down to the tail past it, and that write's rest brought the line
   * back: 0.6 of layout shift every 316ms for as long as the reader sat at
   * the bottom (the owner's trace, 2026-12-10).
   */
  roomHeld = $state(false);

  /**
   * What the strip before the list shows (the markup): why the page before
   * these could not be read, the room it comes into, or nothing.
   */
  readonly strip = $derived.by((): "fault" | "room" | null => {
    if (this.#host.rowDraw.renderedRows.length === 0) {
      return null;
    }
    if (this.#host.session.olderFault && !this.roomHeld) {
      return "fault";
    }
    return this.#host.rowBuild.built.before || this.roomHeld ? "room" : null;
  });

  /**
   * THE ROWS HELD IN FRONT STAND IN THE ROOM BEFORE THE LIST.
   *
   * On iOS WebKit virtua does not write the scroll while a touch scroll
   * moves (iOS stops a momentum scroll that is written, and puts back one
   * written under a finger; inokawa/virtua#403): a page put in front, and a
   * row above the view that measures taller than its estimate, are held as
   * one pending scroll, and every row is drawn that much higher
   * (`getItemOffset(0)` is less than 0 by as much) until the scroll comes to
   * rest. Those rows stand above the list's own box, px: in the room before
   * it (`olderRoom`), which the skeleton there gives up to them from its foot
   * (the markup's `older-room`), so a row and a bone never share a place.
   * With no room there, as the strip before the list was one line tall, they
   * stood over it and over the scroller's top, where the reader's scroll
   * stopped short of them, at the strip.
   */
  held = $state(0);

  /** Reads `held` off virtua's offsets as they stand. */
  readHeld(): void {
    const { list } = this.#host.pin;
    const next =
      list && this.#host.rowDraw.renderedRows.length > 0
        ? Math.max(0, -list.getItemOffset(0))
        : 0;
    if (next !== this.held) {
      this.held = next;
    }
  }

  /**
   * The list's place in the view, heard in the shared size observer's
   * delivery (frame-observer.ts): the listing is observed again in the
   * frame's callbacks, so it reports in that frame's delivery, and is read
   * there, on the layout the frame has just done (as motion/rows' `heard`
   * reads its containers). Read in the frame's callbacks, its boxes laid out
   * what the update had just written (`askOlder`, 15.6ms of style in a
   * reply's 51ms frame).
   */
  nearStart: FrameObserver | null = null;

  /** Asked for in the frame's callbacks: the listing reports in that frame's delivery. */
  nearFrame = 0;

  askOlderInFrame(): () => void {
    cancelAnimationFrame(this.nearFrame);
    this.nearFrame = requestAnimationFrame(() => {
      this.nearFrame = 0;
      const node = this.#host.pin.listing;
      if (!node) {
        return;
      }
      this.nearStart ??= frameObserver(null, {
        read: (entries) => {
          const target = entries.at(-1)?.target;
          if (!target) {
            return;
          }
          this.nearStart?.unobserve(target);
          if (this.#host.pin.scroller) {
            this.askOlder(
              this.#host.pin.scroller.getBoundingClientRect().top -
                target.getBoundingClientRect().top
            );
          }
        },
      });
      this.nearStart.observe(node);
    });
    return () => {
      cancelAnimationFrame(this.nearFrame);
      this.nearFrame = 0;
    };
  }

  /**
   * How tall the strip before the list stands (see the markup): the page
   * being read, or the one that could not be. The list starts under it, and
   * virtua is told so (`startMargin`). Its border box as laid out, to the
   * layout's own fraction of a pixel: `offsetHeight` rounds it, and the list
   * was taken to start where it does not.
   */
  olderRoom = $state(0);

  /**
   * THE STRIP BEFORE THE LIST MOVES NOTHING. It comes and goes with the
   * cursor, and grows when a read fails — above every row, where a change of
   * height would push the whole conversation by as much. Heard in the
   * resize itself, after the frame's layout and before its paint, and
   * handed to what keeps the view: at the tail the pin, anywhere else the
   * rows on screen (ListWhole `holdView`).
   */
  keepPlace = (node: HTMLElement) => {
    // biome-ignore lint/style/noRestrictedGlobals: THE STRIP BEFORE THE LIST MOVES NOTHING: the view is kept after the frame's layout and before its paint, so the rows on screen never jump; deferred, a frame paints them pushed down
    const watch = new ResizeObserver((entries) => {
      const room =
        entries.at(-1)?.borderBoxSize[0]?.blockSize ?? node.offsetHeight;
      if (room === this.olderRoom) {
        return;
      }
      const shrank = this.olderRoom - room;
      const stood = this.viewTop;
      const moved = this.putBack(stood, shrank);
      const { scroller } = this.#host.pin;
      this.olderRoom = room;
      // virtua hears of the view's move in the flush that tells it of the
      // strip, so the rows there are drawn in this frame. Heard from the
      // browser's own scroll event, a frame later, it drew the rows of where
      // the view had stood, and the reader's screen stood empty for a frame.
      if (moved) {
        scroller?.dispatchEvent(new Event("scroll"));
      }
      flushSync();
      if (!(this.#host.landed && scroller) || this.#host.jumper.jumping) {
        return;
      }
      if (this.#host.pin.atBottom) {
        // The strip going with the conversation's start, under a view at the
        // tail: the browser has already clamped the view to the content's
        // new end, which can stand past the tail (a room held for a card
        // that left, ScrollPin `heldRoom`), and the pin takes a view standing
        // in that room for the reader's own place (`pinBottom`). So the view is put
        // back where it stood, less the strip's shrink: the rows on screen,
        // the last on the foot, stay where they were. Never short of the
        // tail: virtua's scroll for the page that took the strip is heard
        // first when it lands in the same frame, and where the view stood is
        // past the shrink already. Taken off it again, every cold load of a
        // conversation of two pages stood the strip's height (1,314px) over
        // its end, its newest rows out of sight.
        if (shrank > 0 && stood !== null) {
          const back = Math.max(
            this.#host.pin.tailTop(scroller),
            stood - shrank
          );
          if (scroller.scrollTop !== back) {
            scroller.scrollTop = back;
          }
          this.#host.pin.lastWrite = scroller.scrollTop;
          return;
        }
        this.#host.pin.pinBottom();
        return;
      }
      this.#host.whole.holdView();
    });
    // Its border box: its top padding is the head's room (`--head-room`),
    // which a phone's pane toggle takes as it comes over a conversation with
    // an artifact, after the list has landed. Observed by its content box,
    // the default, that growth was never heard: the list stood 44px under the
    // composer, and every row moved down by as much as it was drawn.
    watch.observe(node, { box: "border-box" });
    return () => watch.disconnect();
  };

  /**
   * Away from the tail, the view put back by the strip's change, before
   * virtua hears of it: told first (its `startMargin`, in the flush after),
   * it drew the rows for where the view stood under the strip's old
   * height, the row the reader saw went from the page, and nothing was left
   * to hold the view by (ListWhole `holdView`). Every row on screen moved by
   * the strip's height as it went with the conversation's first page:
   * 1,314px on the scratch stack, three turns under a reader who had
   * scrolled up to read, and the place a reload drew was the one they had
   * left.
   *
   * The strip can go in the flush that puts the conversation's first page in
   * front: virtua's scroll for that page is then clamped at an end the strip
   * no longer holds off, and heard as where the view stood. A reader less
   * than the strip's height from the tail was put as far up as the strip had
   * been tall (a place 1,156px up moved to 1,365px up). What was clamped says
   * nothing of their place, so it is put back by its block (KeptPlace
   * `putPlace`). Says whether the view was put anywhere.
   */
  putBack(stood: number | null, shrank: number): boolean {
    const { scroller, atBottom, touchScroll } = this.#host.pin;
    if (
      !scroller ||
      stood === null ||
      shrank === 0 ||
      !this.#host.landed ||
      atBottom ||
      touchScroll ||
      this.#host.jumper.jumping
    ) {
      return false;
    }
    const end = scroller.scrollHeight - scroller.clientHeight;
    if (Math.abs(stood - end) <= 1 && this.#host.keeper.putPlace()) {
      return true;
    }
    scroller.scrollTop = Math.max(0, stood - shrank);
    this.#host.pin.lastWrite = scroller.scrollTop;
    return true;
  }

  constructor(host: OlderPagesHost) {
    this.#host = host;

    onDestroy(() => {
      this.nearStart?.disconnect();
      this.#unidle();
    });

    // Rows put in front or taken from it: virtua has shifted its offsets in
    // its own pre-update (its `shift`), and what it holds in front is read
    // before the frame paints them.
    $effect(() => {
      track(this.#host.rowDraw.renderedRows.length);
      untrack(() => this.readHeld());
    });

    // What can bring the first rows near without a scroll: the list drawn, a
    // page landed with few rows in it, the pane coming on screen. Read in the
    // next frame, once virtua has moved the view by what the page added.
    $effect(() => {
      const store = this.paged();
      if (
        !(this.#host.shown && this.#host.visible && store?.cursor) ||
        store.hydrating ||
        store.loading ||
        store.olderFault
      ) {
        return;
      }
      track(this.#host.rowBuild.rowCount);
      return this.askOlderInFrame();
    });
  }
}
