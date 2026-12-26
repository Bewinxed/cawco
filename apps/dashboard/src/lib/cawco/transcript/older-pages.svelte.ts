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
import { afterPaint } from "../workspace/warm.svelte";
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

/**
 * How far the view may stand short of turn 0's own top and count as at it,
 * px: the part of a pixel its scroll offset can't take.
 */
const START_SLACK = 1;

/**
 * Whether virtua holds rows in front of the list while a scroll moves
 * (`held`), and the room before them is their reserve: on iOS WebKit alone,
 * asked as the room's own height asks it (Transcript, `h-older-room`).
 */
const holdsRows = (): boolean =>
  typeof CSS !== "undefined" && CSS.supports("-webkit-touch-callout", "none");

/** The weight a scroll's speed takes against the ones before it. */
const SPEED_WEIGHT = 0.5;

export interface OlderPagesHost {
  readonly jumper: {
    readonly jumping: boolean;
  };
  readonly landed: boolean;
  readonly pin: {
    readonly atBottom: boolean;
    readonly finger: boolean;
    lastWrite: number | null;
    readonly list: VirtualizerHandle | undefined;
    readonly listing: HTMLElement | undefined;
    readonly pinBottom: () => void;
    readonly sayWhere: () => void;
    readonly tailTop: (node: HTMLElement) => number;
    readonly scroller: HTMLElement | undefined;
    readonly headStrip: HTMLElement | undefined;
    readonly touchScroll: boolean;
    readonly unheard: boolean;
  };
  readonly rowBuild: {
    readonly built: { readonly before: boolean };
    readonly builtPrint: string;
    readonly printOf: () => string;
    readonly rowCount: number;
  };
  readonly rowDraw: {
    readonly renderedRows: Row[];
    /** Rows held wait to come in front of the first screen's. */
    readonly waits: boolean;
  };
  readonly session: SessionState;
  readonly shown: boolean;
  readonly visible: boolean;
  readonly whole: {
    readonly holdView: () => boolean;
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
   * `ahead` counts every row virtua holds in front of the list while a touch
   * scroll moves (`held`): they are drawn, and the reader scrolls through
   * them before the first one. Counted only as far as the room before the
   * list reaches, a reader far up it was always short of rows, and each page
   * read stood past the room as well: all ten pages of a conversation were
   * read in one run of flicks.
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
      this.#host.pin.unheard ||
      store.hydrating ||
      store.loading ||
      store.olderFault ||
      untrack(this.#host.rowBuild.printOf) !== this.#host.rowBuild.builtPrint
    ) {
      return;
    }
    this.readHeld();
    const ahead = above + this.held;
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

  /** How far up the view moved between the last two scrolls heard, px; 0 at rest. */
  #step = 0;

  /**
   * How far up a glide takes the view by the next scroll heard, px: as far
   * again as by the last. iOS slows a glide by 0.998 a millisecond, so one
   * that has more than this to go still goes this far for as long as its
   * scrolls are heard less than 346ms apart (half its speed gone): a glide
   * dying short of turn 0 is never taken for one that reaches it. None but a
   * finger's scroll coasts: a jump to a message is where it means to be.
   *
   * Never more than a view: turn 0 brought from further off passes over turns
   * the reader has not seen. A page held up hears a scroll late, and the step
   * to it is as long as the wait: 80 turns went by in one (iPhone 17 Pro
   * Simulator, 200ms and more between scrolls). A glide that goes further than
   * that by the next one goes past turn 0, onto the ground, and is stopped
   * there.
   */
  get #next(): number {
    const { list, touchScroll } = this.#host.pin;
    return touchScroll ? Math.min(this.#step, list?.getViewportSize() ?? 0) : 0;
  }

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
   * Where the view stood as the room was let go (`#letRoomGo`), read there,
   * before the change is drawn. The browser clamps the view in the layout
   * that takes the room's height away, and the scroll event that clamp
   * fires comes before the strip's resize is heard: `viewTop` is then where
   * the clamp left it, and the room's height was taken off it a second
   * time. With the conversation's first page landing as a phone was turned,
   * a reader at its newest reply was put at its 32nd turn.
   */
  #stoodBefore: number | null = null;

  /**
   * The room is let go (`go`: `#roomStands`, `roomHeld`): where the view
   * stands is kept (`#stoodBefore`) if the strip goes with it. Read only
   * then, which is still before that is drawn: every rest of a scroll comes
   * here, the pin's own too, and WebKit lays the page out for the read
   * (6.5ms in each conversation that follows its end, at each of its writes).
   */
  #letRoomGo(go: () => void): void {
    const stood = this.#roomed;
    go();
    if (stood && !this.#roomed) {
      this.#stoodBefore = this.#host.pin.scroller?.scrollTop ?? null;
    }
  }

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
    if (this.#roomed && !this.roomHeld) {
      this.roomHeld = true;
    }
    if (!last || at <= last.at) {
      return;
    }
    this.#step = Math.max(0, last.top - top);
    const now = this.#step / (at - last.at);
    this.speed = this.speed * (1 - SPEED_WEIGHT) + now * SPEED_WEIGHT;
  }

  /**
   * The scroll came to rest (virtua's scroll end): no speed, and nothing held
   * in front.
   *
   * THE ROOM GOES AT A REST THAT HOLDS NOTHING. What virtua held it writes
   * behind this call, as one scroll, and that scroll comes to rest in its
   * turn: the room goes then, where the view stands read with that write in
   * it. Let go at the first rest, the room's own write (`putBack`) came after
   * virtua's, from where the view had stood before it, and took it back:
   * 64,948px, the reader put at the conversation's first turn. The reserve
   * on iOS goes otherwise (`meetStart`).
   */
  rested(): void {
    this.speed = 0;
    this.#step = 0;
    this.#last = null;
    if (this.met) {
      this.#endMet();
      return;
    }
    if (this.held === 0) {
      this.#letRoomGo(() => {
        this.roomHeld = false;
      });
    }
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
   * THE ROOM GOES A FRAME AFTER THE PAGE THAT ENDS THE CONVERSATION. Gone in
   * the flush that put the page in front, it took its height from under
   * virtua's scroll for that page: a reader less than the room's height from
   * the tail was clamped at the new end and lost their place, and the list
   * began that much off where the scroll says it moved, which Chromium counts
   * as everything in view shifting (0.37 of a 1440 page where no row moved).
   * The page's frame painted, the room goes on its own, the view put back by
   * exactly its height (`keepPlace`).
   *
   * ON iOS IT STAYS UNTIL THE VIEW MEETS TURN 0 (`meetStart`). The rows put
   * in front and not measured yet stand at an estimate, and as the reader
   * scrolls up to them virtua holds what they measure to in this room
   * (`held`), older pages or none. Gone at a rest short of turn 0, it left
   * them nowhere to stand: the next flick stopped at the scroller's top with
   * turns still over it. And its 500,000px taken from under words at rest
   * were seen: on an iPhone the whole screen stood without its rows for five
   * frames (17 Pro Simulator, iOS 27.3, at turn 33 of 300), painted a step
   * behind the scroll.
   */
  #roomStands = $state(false);

  /**
   * THE VIEW STOPS AT TURN 0, on iOS. With nothing older, the room above it is
   * a reserve no turn comes into, and a glide went on into it for as long as
   * the reader flicked (4.5s of it, an iPhone). So as a view meets turn 0's
   * top, stands past it, or is past it by the next scroll heard (one more
   * `#next`: 735px a frame on a hard flick, all of it empty), the reserve goes
   * and turn 0 stands at the scroller's own top, where iOS bounces any
   * scroll.
   *
   * What virtua holds it writes at its scroll end alone (its `scrollTo` moves
   * the view and leaves that held), and the rows are drawn that much higher
   * until then. So of the room there stays what is held, no more (`met`):
   * turn 0 is then drawn at the very top, and stays there as the rows under it
   * are measured and held. At the scroll end neither is left, and nothing on
   * the page has moved (`#endMet`).
   *
   * In one step, before the frame paints, and with the scroller's overflow
   * hidden for that one frame (`stopped`, the markup): that ends the glide,
   * and 500,000px taken from a scroller that scrolls were painted a step
   * behind it (`#roomStands`). This is the one place a glide is written to: to
   * stop is what is wanted of it. Under a finger iOS puts a written scroll
   * back, so there it waits for the finger to lift.
   *
   * Behind the task that asks, once virtua has drawn and written what that
   * task changed: where the rows are drawn (`held`) and where the view
   * stands are read as one.
   */
  meetStart(): void {
    // The head's room counted with the reserve's: a view near turn 0 is read
    // on its layout (`#stopAtStart`), any other by what its last scroll said.
    const near =
      this.olderRoom - this.held + this.past + this.#next + START_SLACK;
    if (
      this.strip === "reserve" &&
      holdsRows() &&
      !(this.met || this.#host.pin.finger) &&
      (this.viewTop ?? 0) <= near
    ) {
      queueMicrotask(this.#stopAtStart);
    }
  }

  /** The view has met turn 0 (`meetStart`), and virtua holds rows still: the room is as tall as they are, until its scroll end. */
  met = $state(false);

  /** The scroller's overflow is hidden, for the frame the view stops in. */
  stopped = $state(false);

  /** What the strip stands past what is held, px: once the view has met turn 0, the head's room. */
  #head = 0;

  /**
   * The highest the view stands, px: where turn 0 is as far under its top as
   * in a scroller that begins with it. 0 but for the reserve above it.
   */
  get top(): number {
    const room =
      this.strip === "reserve"
        ? this.#host.pin.headStrip?.querySelector('[data-slot="older-room"]')
        : null;
    return room
      ? room.getBoundingClientRect().height - this.held + this.past
      : 0;
  }

  /** The view put at `top` by this component, virtua and the pin told so at once. */
  #putAt(scroller: HTMLElement, top: number): void {
    scroller.scrollTop = top;
    this.#host.pin.lastWrite = scroller.scrollTop;
    this.#host.pin.sayWhere();
  }

  readonly #stopAtStart = (): void => {
    flushSync();
    this.readHeld();
    const { finger, scroller } = this.#host.pin;
    if (
      !scroller ||
      this.strip !== "reserve" ||
      this.met ||
      finger ||
      !(this.#host.landed && this.#host.shown && this.#host.visible) ||
      this.#host.jumper.jumping ||
      scroller.scrollTop - this.top > this.#next + START_SLACK
    ) {
      return;
    }
    // The room is what is held from here on: the strip's height less its
    // reserve is the head's.
    this.#head = this.olderRoom - this.top - this.held + this.past;
    this.met = true;
    this.stopped = true;
    this.olderRoom = this.#head + this.held;
    flushSync();
    this.#putAt(scroller, 0);
    flushSync();
    afterPaint(() => {
      this.stopped = false;
    });
  };

  /**
   * The scroll has come to rest, and virtua writes what it held behind this
   * call: the rows go down by it, the room that stood for it goes, and the
   * view is put back where it stood, so nothing moves. virtua is told of its
   * own write first: untold, it held the range it draws until the next
   * scroll.
   */
  #endMet(): void {
    const { scroller } = this.#host.pin;
    const stood = scroller?.scrollTop ?? 0;
    this.readHeld();
    this.met = false;
    this.roomHeld = false;
    this.#roomStands = false;
    queueMicrotask(() => {
      flushSync();
      if (scroller && scroller.scrollTop !== stood) {
        this.#putAt(scroller, scroller.scrollTop);
        this.#putAt(scroller, stood);
        flushSync();
      }
    });
  }

  /**
   * What the strip before the list shows (the markup): why the page before
   * these could not be read, the room it comes into, that room as a reserve
   * once nothing older is left to come into it, or nothing.
   */
  readonly strip = $derived.by((): "fault" | "reserve" | "room" | null => {
    if (this.#host.rowDraw.renderedRows.length === 0) {
      return null;
    }
    if (this.#host.session.olderFault && !this.roomHeld) {
      return "fault";
    }
    if (this.#before) {
      return "room";
    }
    return this.#roomStands || this.roomHeld ? "reserve" : null;
  });

  /** The room stands, turns to come into it or none. */
  get #roomed(): boolean {
    return this.strip === "room" || this.strip === "reserve";
  }

  /** Rows stand before the first one drawn: a page unread, or rows that wait for the first screen to go. */
  get #before(): boolean {
    return this.#host.rowBuild.built.before || this.#host.rowDraw.waits;
  }

  /**
   * How tall the room stood as the list took the first screen's place, px,
   * and stands from then on; null where no first screen stood. It was what
   * that screen's rows left of a set length (Transcript `firstRoom`): at any
   * other height the rows would move, or the scroll be written to keep them,
   * under a finger that may be moving it.
   */
  kept = $state<number | null>(null);

  /** The first screen goes: the room stays as it stands. */
  readonly keepRoom = (): void => {
    this.kept =
      this.#host.pin.headStrip
        ?.querySelector('[data-slot="older-room"]')
        ?.getBoundingClientRect().height ?? null;
  };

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

  /**
   * THE LIST ENDS WHERE ITS ROWS ARE DRAWN. The same hold the other way
   * round (`held`): rows above the view that came out shorter leave every
   * row drawn that much lower than the list's own box until the scroll rests,
   * the last ones past its end, px. The box is given that room under its rows
   * (the markup), so what stands after them stays after them and the view is
   * not clamped short of them. Without it a phone turned on its side at the
   * tail was clamped by what its rows lost in height as they wrapped wider,
   * virtua then took the whole of it off again at rest, and the newest row
   * stood under the composer (92px, WebKit, 390 to 844).
   */
  past = $state(0);

  /** Reads `held` and `past` off virtua's offsets as they stand. */
  readHeld(): void {
    const { list } = this.#host.pin;
    const drawn =
      list && this.#host.rowDraw.renderedRows.length > 0
        ? list.getItemOffset(0)
        : 0;
    const held = Math.max(0, -drawn);
    const past = Math.max(0, drawn);
    if (held !== this.held) {
      this.held = held;
    }
    if (past !== this.past) {
      this.past = past;
    }
    // In the flush that draws the rows, so virtua reads its start with them.
    if (this.met) {
      this.olderRoom = this.#head + held;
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
      this.#head = room - this.held;
      const shrank = this.olderRoom - room;
      const stood =
        room < this.olderRoom
          ? (this.#stoodBefore ?? this.viewTop)
          : this.viewTop;
      this.#stoodBefore = null;
      const { scroller } = this.#host.pin;
      // Away from the tail the row the reader sees holds the view wherever
      // the view has been put since it was seen (ListWhole `holdView`): a
      // page landed in front in the same frame, and virtua's scroll for it,
      // already moved it, and the strip's height taken off where it stood
      // as well put the reader six replies back (Chromium, a phone turned
      // as the conversation's first page came in). Where no row is seen,
      // the offset is put back by the strip's change.
      const was = scroller?.scrollTop;
      const moved =
        !this.#host.pin.atBottom && this.#host.whole.holdView()
          ? scroller?.scrollTop !== was
          : this.putBack(stood, shrank);
      this.olderRoom = room;
      // virtua hears of the view's move in the flush that tells it of the
      // strip, so the rows there are drawn in this frame. Heard from the
      // browser's own scroll event, a frame later, it drew the rows of where
      // the view had stood, and the reader's screen stood empty for a frame.
      if (moved) {
        this.#host.pin.sayWhere();
      }
      flushSync();
      if (!(this.#host.landed && scroller) || this.#host.jumper.jumping) {
        return;
      }
      if (this.#host.pin.atBottom) {
        // Put back already with the strip's shrink; its growth is the pin's.
        if (!moved) {
          this.#host.pin.pinBottom();
        }
        return;
      }
      this.#host.whole.holdView();
    });
    // Its border box: its top padding is the head's room (`--head-room`),
    // which comes and goes as the conversation's group crosses the phone's
    // width (PaneLeaf `clears-bar-float`), after the list has landed.
    // Observed by its content box, the default, the padding is never heard:
    // a list at its tail stood 44px under the composer.
    watch.observe(node, { box: "border-box" });
    return () => watch.disconnect();
  };

  /**
   * The view put back by the strip's change, before virtua hears of it: told
   * first (its `startMargin`, in the flush after), it drew the rows for where
   * the view stood under the strip's old height, the row the reader saw went
   * from the page, and nothing was left
   * to hold the view by (ListWhole `holdView`). Every row on screen moved by
   * the strip's height as it went with the conversation's first page:
   * 1,314px on the scratch stack, three turns under a reader who had
   * scrolled up to read, and the place a reload drew was the one they had
   * left.
   *
   * At the tail, only as the strip goes with the conversation's start: the
   * browser has already clamped the view to the content's new end, which can
   * stand past the tail (a room held for a card that left, ScrollPin
   * `heldRoom`), and the pin takes a view standing in that room for the
   * reader's own place (`pinBottom`). So the view is put back where it stood,
   * less the strip's shrink: the rows on screen, the last on the foot, stay
   * where they were. Never short of the tail: where the view stood can be
   * heard past the shrink already, and taken off it again, every cold load
   * of a conversation of two pages stood the strip's height (1,314px) over
   * its end, its newest rows out of sight.
   *
   * Says whether the view was put anywhere.
   */
  putBack(stood: number | null, shrank: number): boolean {
    const { scroller, atBottom, touchScroll } = this.#host.pin;
    if (
      !scroller ||
      stood === null ||
      shrank === 0 ||
      !this.#host.landed ||
      (atBottom && shrank < 0) ||
      touchScroll ||
      this.#host.jumper.jumping
    ) {
      return false;
    }
    const least = atBottom ? this.#host.pin.tailTop(scroller) : 0;
    scroller.scrollTop = Math.max(least, stood - shrank);
    this.#host.pin.lastWrite = scroller.scrollTop;
    return true;
  }

  constructor(host: OlderPagesHost) {
    this.#host = host;

    onDestroy(() => {
      this.nearStart?.disconnect();
      this.#unidle();
    });

    $effect.pre(() => {
      if (this.#before) {
        this.#roomStands = true;
        return;
      }
      if (holdsRows()) {
        return;
      }
      return afterPaint(() =>
        this.#letRoomGo(() => {
          this.#roomStands = false;
        })
      );
    });

    // Rows put in front or taken from it: virtua has shifted its offsets in
    // its own pre-update (its `shift`), and what it holds in front is read
    // before the frame paints them. The page that ends the conversation can
    // leave the view past turn 0, as a finger that lifts there does.
    $effect(() => {
      track(this.#host.rowDraw.renderedRows.length);
      track(this.strip);
      track(this.#host.pin.finger);
      track(this.#host.shown && this.#host.visible);
      untrack(() => {
        this.readHeld();
        // A finger can have stopped before it lifts.
        this.#step = 0;
        this.meetStart();
      });
    });

    // What can bring the first rows near without a scroll: the list drawn, a
    // page landed with few rows in it, the pane coming on screen. Read in the
    // next frame, once virtua has moved the view by what the page added.
    $effect(() => {
      const store = this.paged();
      if (
        !(this.#host.shown && this.#host.visible && store?.cursor) ||
        this.#host.pin.unheard ||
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
