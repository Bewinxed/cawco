/**
 * The scrolling transcript: the folded rows, virtualized. The live tail rides
 * as rows of its own (see `buildRowsFrom`), so streaming text, an open reasoning
 * block and the tool in flight all scroll with the conversation. Announces
 * genuine arrivals — and blocked-on-you — through a dedicated live region
 * beside the log, never through the virtualized container itself.
 */
import { flushSync, untrack } from "svelte";
import type { VirtualizerHandle } from "virtua/svelte";
import {
  type FrameObserver,
  frameObserver,
  frameSize,
} from "#lib/platform/frame-observer.js";
import { carry } from "#lib/platform/motion/share.svelte.js";
import { noteChange } from "../repeated-keys";
import type { SessionState } from "../stores/sessions.svelte";
import type { Ticket } from "./arrivals.svelte";
import { type FirstOffset, takeFirstOffset } from "./first-offset";
import {
  type Landing,
  type ReaderPlace,
  TURN_HOLD_MS,
} from "./kept-place.svelte";
import type { Row } from "./rows";
import { rowsBox } from "./rows-box";
import type { FootRead } from "./send-slides.svelte";

/** How many screens from the tail the reader goes before "Jump to latest"
      shows; our own call, no source sets it. */
const FAR_FROM_LATEST = 0.75;

/** How long a scroll is still the reader's once their input ends, ms: a fling's momentum. Our own call. */
const FLING_MS = 1000;

/** Keys that move the view: the scroll keys, and Tab bringing what it focuses into view. */
const movesView = (key: string): boolean =>
  SCROLL_KEYS.has(key) || key === "Tab";

/** Keys that send the view down, and no further than its end. */
const DOWN_KEYS = new Set(["PageDown", "ArrowDown", " "]);

/** How far off the bottom still counts as the tail: a pixel's rounding. */
const TAIL_SLACK = 1;

/** A thinking row opening or closing on the kit's reveal. */
const isThinking = (target: Element): boolean =>
  !!target.closest('[data-slot="thinking-steps-content"]');

/** A scroller's tail and view as read together (`readTail`). */
export interface Tail {
  /** Where the tail stands (`tailTop`). */
  bottom: number;
  /** The view's height (`clientHeight`). */
  view: number;
  /** Where the view stood (`scrollTop`). */
  was: number;
}

/** Keys that scroll the transcript: pressed during a jump, they are the reader's. */
export const SCROLL_KEYS = new Set([
  "PageUp",
  "PageDown",
  "ArrowUp",
  "ArrowDown",
  "Home",
  "End",
  " ",
]);
export interface ScrollPinHost {
  readonly arrivals: {
    readonly tickets: Map<string, Ticket>;
  };
  readonly finder: {
    readonly holds: boolean;
    readonly keepInView: () => void;
    readonly movedOn: () => void;
  };
  /** The person is tapping through a run of asks over the foot (Transcript `footHolds`): the view holds still, at the tail or not, until it ends. */
  readonly footHolds: boolean;
  readonly jumper: {
    readonly jumping: boolean;
    readonly jumpScrolled: (node: HTMLElement) => void;
  };
  readonly keeper: {
    holdUntil: number;
    readonly grewAbove: (by: number) => void;
    keptPlace: { block: string; into: number } | null;
    readonly offsetOf: (place: ReaderPlace) => number | null;
    readonly placeAt: (top: number) => ReaderPlace | null;
    readonly holdTurn: () => void;
    readonly putInTurn: () => void;
    readerMoved: number;
    resume: Landing | null;
  };
  readonly landed: boolean;
  readonly landing: {
    readonly followBottom: () => void;
    readonly cancelLand: () => void;
  };
  readonly mounted: {
    readonly aside: ReadonlyMap<string, number>;
    awayScroll: number;
    readonly catchUpRest: () => void;
    readonly landFar: (was: number) => void;
    readonly liftInView: (top: number) => void;
    readonly narrow: boolean;
    readonly stagedReady: boolean;
    readonly stageFar: () => void;
  };
  readonly older: {
    readonly askOlder: (above: number) => void;
  };
  readonly parkedHeight: number;
  readonly rowDraw: {
    readonly renderedRows: Row[];
  };
  readonly seek: {
    readonly letGo: () => void;
    readonly marked: { key: string; state: "on" | "off" } | null;
    readonly unfound: "gone" | "unread" | null;
  };
  readonly session: SessionState;
  readonly shown: boolean;
  readonly slides: {
    readonly carrySlides: (scrolled: number) => void;
    /** The view stands still while the rows a leaving card uncovers are built. */
    readonly holding: boolean;
    readonly readFoot: () => FootRead | null;
    /** Rows wait to ride a change of the room under the list (SendSlides `footWas`). */
    readonly riding: boolean;
    readonly slideFoot: (read: FootRead | null, scrolled: number) => void;
    /** How many rows are on their way to their places (SendSlides). */
    readonly sliding: number;
  };
  /** The server's first screen stands in for the list, in this scroller. */
  readonly standsIn: boolean;
  readonly visible: boolean;
  readonly whole: {
    readonly keepWhole: () => boolean;
    readonly keepSeen: () => void;
    readonly seen: { readonly owed: number } | null;
    readonly see: (offset: number | null) => void;
  };
}

/** A finger that landed outside a scroller (`#stray`): where it started, where it is, and whether that scroller took it. */
interface Stray {
  taken: boolean;
  x: number;
  x0: number;
  y: number;
  y0: number;
}

export class ScrollPin {
  readonly #host: ScrollPinHost;

  scroller = $state<HTMLElement | undefined>();

  /**
   * The scroller's height: what sets how far past the view virtua mounts
   * rows (its `bufferSize`, `BUFFER_SCREENS` of it), so a row is measured
   * well before the reader reaches it.
   * virtua takes up a row's change of size for the reader only while the row
   * is wholly above the view; scrolling up, a row it had only estimated
   * (`ROW_ESTIMATE`) that came into view unmeasured — any page put in front,
   * met by a wheel longer than its default 200px — grew there and pushed
   * the rows under it down by the difference. Read as the scroller mounts,
   * and a change in the next frame (frameSize): the rows it mounts lay the
   * list out again.
   */
  viewHeight = $state(0);

  readonly measureView = frameSize(
    (node: HTMLElement) => node.clientHeight,
    (value) => {
      this.viewHeight = value;
    }
  );

  /** virtua's imperative handle: its sizes, its cache, and `scrollToIndex` for
      a row that is not the tail (the tray's reveal). */
  list = $state<VirtualizerHandle | undefined>();

  /** The box around the list; its first child is virtua's container. */
  listing = $state<HTMLElement>();

  /** The strip before the list: its top padding is the head's room (`headRoom`). */
  headStrip = $state<HTMLElement>();

  /** The room past the end for what rises past the composer (the markup). */
  parkedRoom = $state<HTMLElement>();

  atBottom = $state(true);

  /** Past FAR_FROM_LATEST screens from the tail, and not back at it since. */
  farFromLatest = $state(false);

  /**
   * Counts the reader's scrolls that came to rest away from the tail
   * (`onscrollend`): each is a new place for the server's next render to
   * draw (Transcript `keepPlace`).
   */
  restsAway = $state(0);

  /**
   * Where the reader was, as the scroll handler last saw it. A pane hides
   * inside whatever task hid it — a finger lifting off a swipe between tabs
   * — and reading the scroller there forced a layout into that task; what the
   * landing keeps is already known without asking.
   */
  lastTop = 0;

  /** Where the list's first row begins in the scroller (virtua's container, under the spare), as the scroll handler last saw it. */
  listStart = 0;

  /** The scroll height the last scroll event saw — what tells a clamp from a reader. */
  lastHeight = 0;

  /** The scroller's width as its last resize was heard (`onresize`). */
  #width = 0;

  /** The scroller changed its width since the last scroll was read: its next scroll is the turn's (`whoseScroll`). */
  #turned = false;

  /** Until when the rows are wrapping again after a change of width (`#turn`), performance.now(). */
  #turnUntil = 0;

  /**
   * The scroller changed its width (a phone turned, its pane resized): what
   * the reader saw stays seen, and their place is held over the frames the
   * rows take to wrap again (KeptPlace `holdTurn`). Heard where virtua hears
   * the rows resize, since a turn need not scroll at all.
   */
  #turn(): void {
    this.#turned = true;
    this.#turnUntil = performance.now() + TURN_HOLD_MS;
    // A flick let go before the turn is over: what scrolls from here is the
    // turn's and virtua's, never its momentum's (a turn ends it), and taken
    // for the reader's (`FLING_MS`), virtua's corrections for the rows
    // wrapped again moved the reader's place to wherever they passed (a
    // turn 158ms after a flick, Chromium at 390). A finger still down keeps
    // its scroll. A tail put off for that input is read behind this turn
    // (`onresize`), and owed no more.
    if (this.inputOff !== undefined) {
      clearTimeout(this.inputOff);
      this.inputOff = undefined;
      this.inputOn = false;
      this.touchScroll = false;
      this.#tailOwed = false;
    }
    this.#host.whole.keepSeen();
    if (this.#host.landed && !this.atBottom) {
      this.#host.keeper.holdTurn();
    }
  }

  /**
   * THE READER'S SCROLL FOLLOWS THE READER'S INPUT. A scroll is theirs only
   * while their own input is under way — a wheel, a finger, a key that moves
   * the view, a mouse press (the scrollbar's, a selection dragged past an
   * edge) — and for `FLING_MS` after it ends, so a
   * fling's momentum and a key's smooth scroll are still theirs; each scroll
   * of theirs in that time holds it on. Any other scroll is the list's own
   * (virtua keeping the rows on screen where they stand while rows above
   * them measure), and moves nothing of the reader's. Told by where the rows
   * stand instead, an iPhone's landing let go of its place: virtua 0.53.4
   * there holds back its correction for rows measured above the view while
   * the view counts as scrolling, which the landing's own writes start
   * (`p() && 0 !== I ? b += t : S += t`), and writes it with `scrollBy` when
   * its 150ms scroll-end timer fires; while it is pending `getItemOffset`
   * subtracts it and `findItemIndex` does not, so the row read at the view's
   * top stood hundreds of pixels above it, and the correction's own scroll,
   * 172–252ms after the landing's last write, read as the reader's in 14 of
   * 20 landings (transcript-cold-load demo, WebKit at 390).
   */
  inputOn: boolean;

  /**
   * The reader's input under way is a finger's (`readerInput`): the last
   * input to begin was a touch, not a wheel, a key or a mouse press.
   */
  fingerInput: boolean;

  /**
   * A finger is scrolling the view, or the momentum it set going has not
   * come to rest (virtua's scroll end, which never comes while a finger is
   * down): from the first scroll of the reader's that a finger makes. Taken
   * from the first scroll, not the touch, so a tap that scrolls nothing
   * leaves it unset. Nothing writes the scroll offset while it holds
   * (ListWhole `holdView`): iOS stops a momentum scroll that is written, and
   * puts back an offset written under a finger (inokawa/virtua#403).
   */
  touchScroll: boolean;

  /** A finger is down on the scroller. */
  finger = $state(false);

  /**
   * The one finger down on the page that landed outside the scroller, where
   * it started and where it is now: the browser can still give this
   * scroller its scroll, picking the scroller once the finger has moved
   * (`#takeStray`). On a phone's first load the strip stands its tab in
   * front as it first measures, and a finger that landed on the strip in
   * that moment scrolled the conversation sliding in under it with none of
   * the scroller's own touch events: read as no one's, the reader's first
   * scroll was put back to the tail at the next group change.
   */
  #stray: Stray | null = null;

  /** A finger is down, the reader's on this scroller. */
  #fingerOn(): void {
    if (!this.finger) {
      this.finger = true;
      this.unheard = this.list === undefined;
    }
    this.fingerInput = true;
    this.inputBegins();
  }

  /** The last finger lifted. */
  #fingerOff(): void {
    this.finger = false;
    this.unheard = false;
    this.inputEnds();
  }

  /**
   * The finger that landed outside this scroller scrolls it: what is under
   * it now is the scroller's (not the composer standing over its foot), and
   * it has gone further up or down than across (not the strip's swipe).
   * Read in the scroll's own handler, on the layout it has just read.
   */
  #takeStray(scroller: HTMLElement): void {
    const stray = this.#stray;
    if (this.inputOn || !stray || stray.taken) {
      return;
    }
    const under = document.elementFromPoint(stray.x, stray.y);
    if (
      !(under && scroller.contains(under)) ||
      Math.abs(stray.y - stray.y0) <= Math.abs(stray.x - stray.x0)
    ) {
      return;
    }
    stray.taken = true;
    this.#fingerOn();
  }

  /**
   * The finger down landed before the list was made: virtua never heard it,
   * and takes a finger that rests for a scroll that has (its scroll end,
   * which writes what it held). Nothing is put in front until it lifts.
   */
  unheard = $state(false);

  /** The first screen's scroller as the reader left it before the page was live (first-offset.ts), until the landing has read it. */
  #first: FirstOffset | undefined;

  /**
   * The reader has scrolled the first screen: it stands where nothing of the
   * page's put it. Asked once, as the list lands.
   */
  readonly readerScrolledFirst = (): boolean => {
    const first = this.#first;
    this.#first = undefined;
    first?.release();
    return (
      first !== undefined &&
      this.scroller !== undefined &&
      Math.abs(this.scroller.scrollTop - first.at) > TAIL_SLACK
    );
  };

  /**
   * The scroller says where it stands, right behind a write that moves the
   * view to another row: a place put (KeptPlace), the room before the rows
   * going (OlderPages `keepPlace`). virtua and the pin go by the last scroll
   * they heard, and the browser's own event for the write comes a frame
   * later or several. When it comes it says nothing new: the offset is the
   * one heard, and this component's own (`lastWrite`). A write to the tail
   * needs none (`pinBottom`, `endMoved`): the pin writes it again for
   * whatever moves it.
   *
   * Said once more as the list lands in it: it was put there before the page
   * was live, with no scroll for the page to hear. What keeps a box's scroll
   * by its events (workspace/dock.svelte.ts) knew nothing of it, and a
   * conversation moved into a split stood at its top.
   */
  readonly sayWhere = (): void => {
    this.scroller?.dispatchEvent(new Event("scroll"));
  };

  /**
   * THE READER IS AHEAD OF WHAT IS HEARD OF THEM. A glide (a wheel, the End
   * key) moves the view on between its scroll events, up to 150px. What
   * holds the rows where the reader saw them (ListWhole `holdView`,
   * KeptPlace `scrollToRow`) goes by the last event: put back to there at
   * each line that came in under them, a glide to the end of a reply being
   * written stopped short of it, or never left. So this is how far their own
   * scroll has taken the view since it was heard at `heard`, px.
   *
   * virtua moves the view as well, for a row that grew: also one that only
   * begins above the view, while a scroll moves. It does so once its
   * observer has said so (`onresize`), so where the view stood there is the
   * reader's (`#readerTop`). With no such delivery, a view that moved over
   * rows that did not (`moved`, px) is theirs too, but where the list no
   * longer reaches as far: that is the browser's clamp.
   */
  readonly readerWent = (heard: number, moved: number): number => {
    if (!(this.inputOn && this.scroller)) {
      return 0;
    }
    const top = this.#readerTop;
    if (top !== null) {
      this.#readerTop = null;
      return top - heard;
    }
    const { clientHeight, scrollHeight, scrollTop } = this.scroller;
    return Math.abs(moved) <= 0.5 && heard <= scrollHeight - clientHeight
      ? scrollTop - heard
      : 0;
  };

  /** Where the view stood in virtua's delivery, before what it writes for it: for the hold behind it (`readerWent`), and none later. */
  #readerTop: number | null = null;

  /** The timer that ends `inputOn` once the input has ended. */
  inputOff: ReturnType<typeof setTimeout> | undefined;

  /** The reader's input, which sends the view `down` px, or at least that far; nowhere known, 0. */
  inputBegins(down = 0): void {
    clearTimeout(this.inputOff);
    this.inputOff = undefined;
    this.inputOn = true;
    this.#sentToEnd = false;
    // Come to the end in this same scroll, they keep the end they reached;
    // at it already, there is none to set out for.
    if (this.restsAtTail) {
      return;
    }
    this.tailMark = null;
    if (down > 0 && !this.atBottom && this.scroller) {
      const tail = this.tailTop(this.scroller);
      this.tailMark = this.#host.keeper.placeAt(tail);
      // From where it was last heard: Chromium has moved the view by the
      // time it tells of the wheel.
      this.#sentToEnd = this.lastTop + down >= tail;
    }
  }

  /**
   * The tail was to be read under the reader's input, whose scroll a write
   * would end: read once that input is over (`inputEnds`). Only then: a
   * view the page itself took off the tail (a sign-in's card brought into
   * view) still counts as at it, and a press there moves nothing.
   */
  #tailOwed: boolean;

  /** The input ended: what it scrolls is the reader's for `FLING_MS` more. */
  inputEnds(): void {
    clearTimeout(this.inputOff);
    this.inputOff = setTimeout(() => {
      this.inputOn = false;
      this.inputOff = undefined;
      if (this.#tailOwed) {
        this.#tailOwed = false;
        if (this.pinned()) {
          this.pinNext();
        }
      }
    }, FLING_MS);
  }

  /** The reader's input on the scroller, and on the page for keys and a press let go anywhere. */
  readerInput = (node: HTMLElement): (() => void) => {
    const options = { passive: true } as const;
    const wheel = (event: WheelEvent): void => {
      this.fingerInput = false;
      // By lines or pages, how far is the browser's to say.
      this.inputBegins(
        event.deltaMode === WheelEvent.DOM_DELTA_PIXEL
          ? event.deltaY
          : Math.sign(event.deltaY)
      );
      this.inputEnds();
    };
    const touch = (): void => this.#fingerOn();
    const lift = (event: TouchEvent): void => {
      if (event.touches.length === 0) {
        this.#fingerOff();
      }
    };
    // Every finger on the page: one that lands outside the scroller may
    // still be given its scroll (`#stray`); a second finger is the deck's.
    // Followed on the element it landed on, which hears its moves and its
    // lift even once it has left the page (the window then hears neither).
    const strayDown = (event: TouchEvent): void => {
      const [one] = event.touches;
      const { target } = event;
      if (
        !(event.touches.length === 1 && one && target instanceof HTMLElement) ||
        node.contains(target)
      ) {
        this.#stray = null;
        return;
      }
      const stray: Stray = {
        taken: false,
        x0: one.clientX,
        y0: one.clientY,
        x: one.clientX,
        y: one.clientY,
      };
      this.#stray = stray;
      const move = (moved: TouchEvent): void => {
        const [now] = moved.touches;
        if (now) {
          stray.x = now.clientX;
          stray.y = now.clientY;
        }
      };
      const up = (lifted: TouchEvent): void => {
        if (lifted.touches.length > 0) {
          return;
        }
        target.removeEventListener("touchmove", move);
        target.removeEventListener("touchend", up);
        target.removeEventListener("touchcancel", up);
        if (this.#stray === stray) {
          this.#stray = null;
        }
        if (stray.taken) {
          this.#fingerOff();
        }
      };
      target.addEventListener("touchmove", move, options);
      target.addEventListener("touchend", up, options);
      target.addEventListener("touchcancel", up, options);
    };
    // A finger is read by its touch events: its pointer is cancelled as the
    // scroll takes it over, ahead of the scroll it makes.
    const press = (event: PointerEvent): void => {
      if (event.pointerType === "mouse") {
        this.fingerInput = false;
        this.inputBegins();
      }
    };
    const release = (event: PointerEvent): void => {
      if (event.pointerType === "mouse" && this.inputOn) {
        this.inputEnds();
      }
    };
    const key = (event: KeyboardEvent): void => {
      const target = event.target instanceof Node ? event.target : null;
      if (
        movesView(event.key) &&
        (target === document.body || node.contains(target))
      ) {
        this.fingerInput = false;
        this.inputBegins(
          event.key === "End"
            ? Number.POSITIVE_INFINITY
            : Number(DOWN_KEYS.has(event.key))
        );
      }
    };
    const keyUp = (event: KeyboardEvent): void => {
      if (movesView(event.key) && this.inputOn) {
        this.inputEnds();
      }
    };
    // What the reader did before the page was live goes on as theirs.
    this.#first = takeFirstOffset(node);
    if (this.#first?.fingers) {
      untrack(touch);
    } else if (this.#first?.theirs) {
      this.fingerInput = this.#first.touched;
      this.inputBegins();
      this.inputEnds();
    }
    node.addEventListener("wheel", wheel, options);
    node.addEventListener("touchstart", touch, options);
    node.addEventListener("touchmove", touch, options);
    node.addEventListener("touchend", lift, options);
    node.addEventListener("touchcancel", lift, options);
    node.addEventListener("pointerdown", press, options);
    addEventListener("pointerup", release, options);
    addEventListener("pointercancel", release, options);
    addEventListener("keydown", key, options);
    addEventListener("keyup", keyUp, options);
    const heard = { capture: true, passive: true } as const;
    addEventListener("touchstart", strayDown, heard);
    return () => {
      removeEventListener("touchstart", strayDown, heard);
      clearTimeout(this.inputOff);
      node.removeEventListener("wheel", wheel);
      node.removeEventListener("touchstart", touch);
      node.removeEventListener("touchmove", touch);
      node.removeEventListener("touchend", lift);
      node.removeEventListener("touchcancel", lift);
      node.removeEventListener("pointerdown", press);
      removeEventListener("pointerup", release);
      removeEventListener("pointercancel", release);
      removeEventListener("keydown", key);
      removeEventListener("keyup", keyUp);
    };
  };

  /**
   * The frame a pane is shown in, from `visible` rising to the task after
   * that frame's rendering. The scroll event its scroller fires there (the
   * offset it was put away at, taken back as it is drawn) is read after the
   * frame, in that task (`onscroll`): read in the event, its offset, height
   * and boxes forced a style pass of their own ahead of the frame's (two
   * panes, a focus switch: "style 365 by" the handler before the frame's
   * 1089), and a switch restyled past what it shows. Nobody is scrolling a
   * pane in the frame it appears in, so every other scroll is read in its
   * event, where the reader's own scroll is told from this component's
   * writes before the next frame's follow can land over it.
   */
  showing: boolean;

  /** The frame and the task a scroll held in a pane's showing frame is read in. */
  heldFrame = 0;

  heldTask: ReturnType<typeof setTimeout> | undefined;

  /**
   * A scroll, as virtua's own scroll handler hands it on (its `onscroll`):
   * the offset it has just read off the scroller. That read is virtua's,
   * and it lays out whatever the tasks before the event wrote; read here
   * behind it, the scroller's height and boxes are that same layout, read
   * again for nothing. Read as the event's own listener instead, ahead of
   * virtua's, they were the read that laid it out (`readScroll`, Layout
   * 17.1ms in a 107ms task: a reply's long frames).
   */
  onListScroll = (offset: number): void => {
    noteChange("transcript scroll");
    this.#host.mounted.awayScroll = 0;
    if (this.#host.mounted.aside.size > 0) {
      this.#host.mounted.liftInView(offset);
    }
    if (!this.showing) {
      this.readScroll(offset);
      return;
    }
    if (this.heldFrame === 0) {
      this.heldFrame = requestAnimationFrame(() => {
        this.heldTask = setTimeout(() => {
          this.heldFrame = 0;
          this.readScroll(this.list?.getScrollOffset() ?? offset);
        });
      });
    }
  };

  /** What a scroll to `offset` did (`onListScroll`). */
  readScroll(offset: number): void {
    if (!(this.scroller && this.list && this.#host.landed)) {
      return;
    }
    const down = offset > this.lastTop;
    this.lastTop = offset;
    this.#readerTop = null;
    // A far landing's scroll: what it left and the screen above follow.
    if (this.#host.mounted.narrow) {
      this.#host.mounted.catchUpRest();
    }
    const height = this.scroller.scrollHeight;
    const clamped =
      !down &&
      height < this.lastHeight &&
      offset >= height - this.scroller.clientHeight - 1;
    this.lastHeight = height;
    const turned = this.#turned;
    this.#turned = false;
    this.listStart =
      (rowsBox(this.listing)?.getBoundingClientRect().top ?? 0) -
      this.scroller.getBoundingClientRect().top +
      offset;
    // Until the reveal the list is laid out but not painted: nothing on it
    // is the reader's to have scrolled. virtua's own writes land here while
    // it measures the rows the store's read brings in — untagged, and at a
    // cold load on a phone one of them left 5,400px of tail under the
    // landing, read as the reader scrolling up, and the transcript opened
    // stranded there with the follow let go. The server's first screen is
    // the reader's to scroll, in this same scroller, and the list lands
    // where they are.
    if (!(this.#host.shown || this.#host.standsIn)) {
      return;
    }
    // Wherever the view now is, and whoever moved it: near the first rows
    // held, the page before them is asked for.
    this.#host.older.askOlder(this.lastTop - this.listStart);
    if (this.#host.jumper.jumping) {
      this.giveRoomBack(this.scroller, offset);
      this.#host.jumper.jumpScrolled(this.scroller);
      return;
    }
    this.#takeStray(this.scroller);
    const whose = this.whoseScroll(offset, clamped, turned);
    // A room held under the reader is theirs to scroll out of. Any other
    // scroll (virtua's for rows measured above the view, the view held for
    // them, a clamp) is read against a list that has not caught up with it:
    // virtua's for a recap's lines put in above the reader read them 86px
    // out of the room, gave it back, and the view clamped 262px up the list.
    if (whose === "reader") {
      this.giveRoomBack(this.scroller, offset);
    }
    // Where the rows on screen are held away from the tail (ListWhole
    // `holdView`): seen at the reader's scroll and at this component's own,
    // and at no other (a smooth scroll to a row, a clamp), which its hold
    // would write over.
    this.#seeAt(whose, offset);
    if (whose !== "reader") {
      return;
    }
    // The reader's scroll moved the view off what this component last wrote:
    // its tag says nothing more, so their scroll coming back to that same
    // offset (the tail they left, where nothing arrived since) is theirs.
    // Kept, the last scroll of their way back down read as the pin's own,
    // and the tail was never taken back: "Jump to latest" stood at the end,
    // and a reload returned to where they had scrolled up to (scratch
    // stack, 2026-12-15: a wheel down at 2530, 2650, then 2710, the pin's
    // last write). Not counted as a write (`writes`): nothing was written.
    this.#lastWrite = null;
    // A fling goes on after the finger lifts: each scroll of it holds on.
    if (this.inputOff !== undefined) {
      this.inputEnds();
    }
    if (this.fingerInput) {
      this.touchScroll = true;
    }
    this.#host.keeper.readerMoved += 1;
    if (!this.#host.shown) {
      this.#host.keeper.resume = null;
    }
    this.#host.keeper.holdUntil = 0;
    this.#host.keeper.keptPlace = this.#host.keeper.placeAt(this.lastTop);
    // Read before the list measured what came in above them in their row:
    // they are that much further into it (ListWhole `seen`).
    this.#host.keeper.grewAbove(this.#host.whole.seen?.owed ?? 0);
    this.stopFollow();
    // A row the reader scrolls to is not arriving, whenever it came in: what
    // is still waiting to mount is theirs to read, not ours to play.
    this.#host.arrivals.tickets.clear();
    if (this.#host.seek.marked?.state === "on" || this.#host.seek.unfound) {
      this.#host.seek.letGo();
    }
    this.#host.finder.movedOn();
    // The reader's scroll has the screen until it comes to rest: nothing
    // writes the scroll offset under a finger, its momentum or its bounce,
    // however near the tail it moves. The tail is taken back at rest, and
    // only there (`onscrollend`).
    this.atBottom = false;
    const tail = this.tailTop(this.scroller);
    const distance = tail - offset;
    this.restsAtTail = this.#reachesEnd(offset, tail);
    // Hysteresis: up past the far mark, and it stays until back at the tail.
    this.farFromLatest =
      !this.restsAtTail &&
      (this.farFromLatest ||
        distance > FAR_FROM_LATEST * this.scroller.clientHeight);
  }

  /**
   * Whether the reader's own scroll to `offset` has them at the end, which
   * stands at `tail` now: at or past it, or the end they set out for
   * (`tailMark`), where that scroll stops. Once there they are at the end
   * for as long as they stay at or past the one they reached (into a held
   * room included): rows arriving while the scroll bounces off the end move
   * the end on, and the bounce settles short of it.
   */
  #reachesEnd(offset: number, tail: number): boolean {
    if (tail - offset <= TAIL_SLACK) {
      this.tailMark = this.#host.keeper.placeAt(tail);
      return true;
    }
    const end = this.tailMark && this.#host.keeper.offsetOf(this.tailMark);
    if (end !== null && offset >= end - TAIL_SLACK) {
      return true;
    }
    if (this.restsAtTail) {
      this.tailMark = null;
    }
    return false;
  }

  /**
   * The list got shorter under a reader who has come to its end and is not
   * at rest there yet: the browser clamps them to the end as it is now, and
   * that is the end they reached.
   */
  endCameUp(): void {
    if (this.restsAtTail && this.scroller) {
      this.tailMark = this.#host.keeper.placeAt(this.tailTop(this.scroller));
    }
  }

  /**
   * What the reader sees after a scroll to `offset` that was `whose`: seen
   * there, nothing at a scroll of no one's, and at a turn's own scroll what
   * they saw before it (`#turn`).
   */
  #seeAt(whose: "ours" | "reader" | "turn" | "other", offset: number): void {
    if (whose === "turn") {
      this.#host.whole.keepSeen();
    } else {
      this.#host.whole.see(whose === "other" ? null : offset);
    }
  }

  /**
   * Whose scroll to `offset` was: one that may be the browser's clamp
   * (`clamped`), in a scroller whose width changed since the last one or not
   * (`turned`).
   *
   * Every write this component makes is tagged with the position it wrote.
   * An event that matches the tag is our OWN motion — the paced follow, or
   * the pin holding the bottom while a row opens — and says nothing about
   * where the reader is looking, even under their finger. Neither does the
   * browser clamping the offset because the content under it got shorter
   * (a tail row folding shut): that event comes with a smaller scroll
   * height, leaves the offset at its end, and never takes the view down (a
   * glide that comes to the end as the list gets shorter does). Nor does any scroll that
   * follows none of the reader's input (`inputOn`): virtua keeping the rows
   * on screen where they are while rows above them change size, measured
   * as they mount under a ride to the tail or a landing, a history chunk
   * put in front. Taken for the reader, one of those let go of the tail in
   * the middle of a returning pane's catch-up and left it 2,800px short for
   * good. A scroll their input makes is the READER: wheel, scrollbar drag,
   * keyboard, a finger, its momentum and its bounce. The first one after the
   * scroller changed its width is the TURN's (a phone laid on its side, a
   * pane opening beside the conversation), whoever wrote it: the engine
   * fitting the offset to the new box, virtua to the rows wrapped again, the
   * strip over the list going (OlderPages `putBack`). It is not the reader's,
   * though a flick of theirs ended within `FLING_MS`, and where it leaves the
   * rows is not yet where they are held.
   */
  whoseScroll(
    offset: number,
    clamped: boolean,
    turned: boolean
  ): "ours" | "reader" | "turn" | "other" {
    if (turned) {
      return "turn";
    }
    if (this.lastWrite !== null && Math.abs(offset - this.lastWrite) <= 1) {
      return "ours";
    }
    return clamped || !this.inputOn ? "other" : "reader";
  }

  /**
   * Where the reader's own scrolling last left the view, until it comes to
   * rest: at the tail, or away from it. Null once a rest has read it, and
   * while nothing of the reader's has moved the view since.
   */
  restsAtTail: boolean | null = null;

  /**
   * The reader's last input sent the view to the end: the End key, or a
   * wheel that turned further than the way left. Where their glide comes to
   * rest is the end then, though it stops short: virtua writes the scroll to
   * keep the rows in place (a page put in front, a row above that settles),
   * and WebKit ends the glide there (5 returns in 48).
   */
  #sentToEnd = false;

  /** The reader is at the end: at rest there, or come to it and about to be. No row holds their view then. */
  get atEnd(): boolean {
    return this.atBottom || this.restsAtTail === true;
  }

  /**
   * THE END A READER CAN REACH IS THE ONE THEY SET OUT FOR: as it stood when
   * their input last sent the view down (`inputBegins`), and once they are
   * at the end, as it stood when they reached it. An engine that glides to
   * where a wheel or a key sends the view (WebKit 130ms, Firefox 200ms)
   * stops at the end there was then: with a line of a reply come in on the
   * way, the reader stood 32px short of the end they had scrolled to, and
   * the conversation went on without them (20 returns in 48, WebKit). Kept
   * as the reader's own place is (KeptPlace `placeAt`): a page put in front
   * on the way moves every offset, and not that; nor does what virtua held
   * back while a finger's glide ran, and writes once it is at rest. It
   * stands until their next input. Null for a scroll that is sent nowhere:
   * up, a finger's, the scrollbar's.
   */
  tailMark: ReaderPlace | null = null;

  /**
   * The scroll has come to rest. virtua says so 150ms after the last scroll
   * event, and never while a finger is on the screen, so a drag, the
   * momentum after it and the bounce at the end are one scroll. A reader
   * who comes to rest at the tail is following it again; anywhere else,
   * they stay where they are.
   */
  onscrollend = (): void => {
    this.touchScroll = false;
    if (this.#host.jumper.jumping) {
      return;
    }
    if (this.restsAtTail === null) {
      // virtua writes what it held back while the view scrolled (OlderPages
      // `held`) behind this call, its part of a pixel dropped by the engine,
      // and no row resizes with it: the pin reads where that leaves the tail.
      if (this.pinned()) {
        this.pinNext();
      }
      return;
    }
    const tail = this.restsAtTail || this.#sentToEnd;
    this.restsAtTail = null;
    this.#sentToEnd = false;
    if (tail) {
      this.atBottom = true;
      this.farFromLatest = false;
      this.#host.landing.followBottom();
    } else {
      this.tailMark = null;
      this.restsAway += 1;
    }
  };

  /**
   * The tail is the scroller's own maximum, past the padding band under the
   * list, which is exactly the height of the composer column: the last row
   * fully in view, above the floating composer stack. (`scrollToIndex(…,
   * 'end')` seats the last row's foot on the VIEWPORT's foot, behind the
   * composer: virtua's box math stops at the list.)
   */
  /** The frame the next write to the tail is waiting for, and this
   *  component's LAST WRITE — the tag that tells its own scroll events from
   *  the reader's while their input is under way (`inputOn`). */
  following: number | null = null;

  // Null until the first write: a number here (it was -1) is within a pixel
  // of the top, and the reader's scroll to 0 read as our own write.
  #lastWrite: number | null = null;

  get lastWrite(): number | null {
    return this.#lastWrite;
  }

  set lastWrite(offset: number | null) {
    this.#lastWrite = offset;
    this.writes += 1;
  }

  /** How many times `lastWrite` has been tagged: a write of this component's since the reader's place was seen (ListWhole `seen`). */
  writes = 0;

  stopFollow(): void {
    if (this.following !== null) {
      cancelAnimationFrame(this.following);
    }
    this.following = null;
  }

  /**
   * A PINNED TRANSCRIPT STAYS PINNED. While the reader is at the tail, the
   * tail is where the view is, every frame: what arrives there moves by its
   * own entrance (a row's reserve and cascade), not by the scroll. The
   * follow used to ride to a new tail over --duration-slow, which left every
   * landing up to 24px short for a quarter of a second — on 450 streamed
   * frames, 16 of them more than a pixel off. It yields to the reader in
   * `onscroll`: any scroll that moves what is on screen lets go.
   */
  /**
   * WHILE A ROW OPENS, ITS EDGE IS THE SCROLL.
   *
   * A tool call opens its own height (`Row`'s `open`), a reasoning block
   * folds, a failed send's reason unfolds: the bottom of the list moves on
   * every frame of the motion. virtua measures the row on every one of those
   * frames, so the pin (`onresize`, below) puts the view back in the frame
   * the row grew: the row's growth is what moves it. One motion, at the row's
   * own curve.
   */

  /**
   * The view put somewhere away from the tail by the transcript itself (a
   * record opened at, the reader's place read back to after a reload) says
   * how far it stands, as a reader's scroll to it would ({@link
   * farFromLatest}): put there by no scroll of theirs, it showed no "Jump to
   * latest" however far up it stood (728px up, coming back to a page
   * reloaded while hidden: Simulator report ca7f0ed1).
   */
  standsAway(): void {
    if (!this.scroller) {
      return;
    }
    const distance = this.tailTop(this.scroller) - this.scroller.scrollTop;
    this.farFromLatest =
      distance > FAR_FROM_LATEST * this.scroller.clientHeight;
  }

  /**
   * The view put at a record the reader pressed, or at the place they left
   * or scrolled the first screen to, comes to rest there as their
   * own scroll would ({@link onscrollend}): one the end stopped is at the
   * tail and follows it, any other stands away from it. Left standing away
   * at the end itself, the next row came in behind the card over the foot.
   */
  restsWherePut(): void {
    if (
      this.scroller &&
      this.tailTop(this.scroller) - this.scroller.scrollTop <= TAIL_SLACK
    ) {
      this.atBottom = true;
      this.farFromLatest = false;
      return;
    }
    this.standsAway();
  }

  /**
   * THE TAIL STANDS CLEAR OF WHAT IS PARKED OVER THE FOOT. What the composer
   * grows past its rows (an ask, a pick, find's places: `parkedHeight`)
   * stands over the transcript's foot, and the room kept past the list for
   * it (`parkedRoom`) is the tail's: at the tail the last row stands above
   * the card, so a row arriving there (the away note, a new message)
   * is read, never hidden under it (owner, 2026-12-15: "why doesn't the
   * safe area of the transcript adjust to make these visible?"). A view at
   * the tail goes with it as a card parks or leaves (ListWhole's foot
   * observer); a view anywhere else holds still (`heldRoom`), so a card
   * moves nothing the reader reads away from the end (owner, a7443251: "it
   * shouldn't push the transcript up"). What the room holds past the card
   * (`heldRoom`) is not the tail's, nor is what the list's box holds under
   * its last row while virtua draws its rows higher (`#drawnShort`). Read
   * after the layout the scroll height has just forced, as laid out.
   */
  tailTop(node: HTMLElement): number {
    const room = this.parkedRoom?.getBoundingClientRect().height ?? 0;
    return (
      this.#laidHeight(node) -
      node.clientHeight -
      this.#drawnShort() -
      Math.max(0, room - this.#host.parkedHeight)
    );
  }

  /**
   * The scroller's height as laid out. Rows riding down to where a card left
   * them, or up from there as one rises (SendSlides `slideFoot`), are drawn
   * past the list's end, and the browser counts them in `scrollHeight`: a pin
   * in the middle of a card's rise put the view as far past the tail as the
   * card is tall, the conversation gone from under it for the frames until
   * the next. The last box in its flow, before the dock stuck to its foot,
   * never rides.
   */
  #laidHeight(node: HTMLElement): number {
    const end = node.querySelector(
      ':scope > [data-slot="dock"]'
    )?.previousElementSibling;
    if (this.#host.slides.sliding === 0 || !end) {
      return node.scrollHeight;
    }
    return Math.max(
      node.clientHeight,
      Math.round(
        end.getBoundingClientRect().bottom -
          node.getBoundingClientRect().top -
          node.clientTop +
          node.scrollTop +
          Number.parseFloat(getComputedStyle(node).paddingBottom)
      )
    );
  }

  /** How far short of its box's end the list's last row is drawn, px: what virtua holds in front until the scroll rests (OlderPages `held`), read off it as it stands. */
  #drawnShort(): number {
    return Math.max(0, -(this.list?.getItemOffset(0) ?? 0));
  }

  /** Where the list ends in the scroller, the whole parked room past it: what a held room is measured from. */
  #listEnd(node: HTMLElement): number {
    const room = this.parkedRoom?.getBoundingClientRect().height ?? 0;
    return node.scrollHeight - node.clientHeight - this.#drawnShort() - room;
  }

  /**
   * A CARD THAT LEAVES TAKES NO ROOM FROM UNDER A READER AWAY FROM THE END.
   * The reader who scrolled up within the card's height of the end stands
   * that far into the parked room; the card going shrinks the room, and the
   * browser would clamp the view back up by the difference, moving every
   * row. So the room is held at where they stand (`heldRoom`) as the card
   * leaves, and given back only as they scroll out of it (`readScroll`):
   * the end moves with them, and nothing clamps. A view at the tail is held
   * nothing: it stays at the end, the rows coming down with it.
   */
  heldRoom = $state(0);

  /** The parked height the held room was last decided at (the effect in the constructor). */
  #parkedWas = 0;

  /**
   * THE PIN MOVES THE VIEW THE ROWS RIDE. A room that shrinks under a view
   * at the tail, while its rows wait to ride the change (SendSlides
   * `footWas`), is held at the height it was drawn at (`heldRoom`) until the
   * pin's next read: let go at once, the browser clamped the view up the
   * shorter list as the page was laid out, ahead of any read of that frame,
   * and the rows were read either where the clamp left them, a layout
   * forced to know where (53ms at 4x CPU, the away note closing at 1440), or
   * in the next frame, after one painted at their new place over the card
   * still folding. The pin reads them on its frame's layout, puts the view
   * at the tail itself (`pinBottom`), as it does for a room that grows, and
   * gives the room back once that frame is drawn (`#giveRideBack`). The
   * room held, px; null with none.
   */
  #rideHeld: number | null = null;

  /** The frame the held room is given back in, once the pin has put the view at the tail. */
  #rideBack = 0;

  /**
   * The room held for a ride (`held` px) is given back in the next frame's
   * callbacks, unless something has held it since: the view stands at the
   * tail of the room as it will be, so nothing clamps. Given back inside
   * the pin's delivery instead, the room resized at a depth the delivery
   * had passed, held back as a loop.
   */
  #giveRideBack(held: number): void {
    cancelAnimationFrame(this.#rideBack);
    this.#rideBack = requestAnimationFrame(() => {
      this.#rideBack = 0;
      if (this.#rideHeld === null && this.heldRoom === held) {
        this.heldRoom = 0;
      }
    });
  }

  /**
   * The room under a view at the tail changes from `was` to `next` px: held
   * nothing, told so without a read, or held as drawn while rows wait to
   * ride it shrinking (`#rideHeld`).
   */
  #roomAtTail(was: number, next: number): void {
    // As drawn: the card's height it was last decided at, or the room held
    // past it.
    const drawn = Math.max(was, this.heldRoom);
    this.#rideHeld = next < drawn && this.#host.slides.riding ? drawn : null;
    this.heldRoom = this.#rideHeld ?? 0;
    if (this.#rideHeld !== null) {
      this.pinNext();
    }
  }

  readonly roomHeight = $derived.by(() =>
    Math.max(this.#host.parkedHeight, this.heldRoom)
  );

  /**
   * The view held for a reader away from the tail (ListWhole `holdView`)
   * reaches `short` px past the scroller's end: the room under the list
   * holds that much more, so it is reached and not clamped. What stands
   * under the list besides the card's room (the composer's rows, the tray
   * row) gives up its height as the card goes too.
   */
  holdRoomFor(short: number): void {
    const room = this.parkedRoom?.getBoundingClientRect().height ?? 0;
    this.heldRoom = Math.max(this.heldRoom, room + short);
  }

  /** A room held open under a reader gives itself back as they scroll out of it (to `offset`), never under them: read at their own scroll alone (`readScroll`). */
  giveRoomBack(node: HTMLElement, offset: number): void {
    if (this.heldRoom > 0) {
      const into = offset - this.#listEnd(node);
      this.heldRoom = into > this.#host.parkedHeight ? into : 0;
    }
  }

  /**
   * Pin the viewport to the bottom. Called from the list's own resize (see the
   * pin below), after virtua has laid the list out and before the frame is
   * painted, so the viewport and the opening row move on the same frame.
   */
  /**
   * Where the tail stands and where the view does, read together: a pin
   * reads them where layout costs nothing (a delivery's read, `readTail` in
   * list-landing's `#lander`) and writes from them after (`pinBottom`).
   */
  readTail(): Tail | null {
    const node = this.scroller;
    return node
      ? {
          bottom: this.tailTop(node),
          was: node.scrollTop,
          view: node.clientHeight,
        }
      : null;
  }

  /**
   * Puts the view at the tail, from `tail` as read (now, if none is handed
   * in). Everything it reads, it reads before it writes: the rows waiting
   * to ride a change of the room under the list (SendSlides `readFoot`)
   * among them, so the layout the frame did is the only one.
   */
  pinBottom(tail: Tail | null = this.readTail()): void {
    if (!(this.scroller && tail) || this.#host.slides.holding) {
      return;
    }
    // A finger on the first screen, or just off it: its scroll may be on its
    // way, held back by the page's own start, and a write would end it.
    if (!this.#host.shown && this.inputOn) {
      this.#tailOwed = true;
      return;
    }
    const { bottom, was, view } = tail;
    const foot = this.#host.slides.readFoot();
    // A room held for its rows' ride is the pin's to give back: the view
    // goes to the tail of the room as it will be (`#rideHeld`).
    const ride = this.#rideHeld;
    this.#rideHeld = null;
    if (ride !== null) {
      this.#giveRideBack(ride);
    }
    // At the tail already, or past it in a room held for a reader: where
    // the view stands is the pin's, and its scroll (the browser clamping a
    // list that got shorter under it) is told from the reader's by it
    // (`lastWrite`).
    if (bottom - was <= 0.5 && ride === null) {
      this.lastWrite = was;
      this.#host.slides.slideFoot(foot, 0);
      return;
    }
    // Short of the tail, it is put there. Short by more than a view because
    // a turn wrapped the rows it holds taller, it is put there at once: those
    // rows are drawn, and staged they left the newest row under the
    // composer, a screen and more below it, for six frames.
    if (bottom - was > view && performance.now() >= this.#turnUntil) {
      // Drawn already: its rows are built first (`stageFar`), and the
      // pin lands once they are.
      if (
        this.list &&
        this.#host.shown &&
        this.#host.rowDraw.renderedRows.length > 0 &&
        !this.#host.mounted.stagedReady
      ) {
        this.#host.mounted.stageFar();
        return;
      }
      this.#host.mounted.landFar(was);
    }
    this.scroller.scrollTop = bottom;
    // Read once, as written: asked again behind the flights started below,
    // the scroll offset laid the page out for them.
    const now = this.scroller.scrollTop;
    this.lastWrite = now;
    // A send landing at the tail is carried through the pin. The pin runs
    // once the list has measured the row it drew, a frame after that row
    // was first drawn and its flight begun; lifted with the list in that
    // one frame, the flight lost most of its way on a phone, where the tail
    // sits right over the composer (33px of flight, 114px of jump on iOS).
    if (this.listing) {
      carry(this.listing, was - now);
      this.#host.slides.carrySlides(now - was);
    }
    this.#host.slides.slideFoot(foot, now - was);
  }

  /**
   * A disclosure the READER opens — a tool's body, a branch, a note — holds
   * its header where they clicked it and opens downward. Riding the bottom
   * through it scrolled the header they had just clicked off the top of the
   * view; so the transcript lets go of the tail instead, exactly as if they
   * had scrolled. A reasoning block folding shut is the transcript's own
   * motion, and keeps the pin.
   */
  onrevealstart = (event: Event): void => {
    const { target } = event;
    if (
      target instanceof Element &&
      !isThinking(target) &&
      target.getAttribute("data-state") === "open"
    ) {
      this.#letGo();
    }
  };

  /**
   * A disclosure opening (ui/collapsible's Content): its track's own
   * height transition starts, bubbling up from it, as the CSS runs it; no
   * script of the accordion's says so.
   */
  onfoldrun = (event: TransitionEvent): void => {
    const { target } = event;
    if (
      event.propertyName === "grid-template-rows" &&
      target instanceof Element &&
      target.parentElement?.dataset.slot === "collapsible-content" &&
      target.hasAttribute("data-open") &&
      !isThinking(target)
    ) {
      this.#letGo();
    }
  };

  /** The tail let go, as if the reader had scrolled. */
  #letGo(): void {
    this.stopFollow();
    this.#host.arrivals.tickets.clear();
    this.atBottom = false;
  }

  /**
   * A SHOWN CONVERSATION WHOSE READER IS AT ITS END STAYS AT ITS END,
   * whatever moved the end (a row coming in, the pane's own size, the
   * composer's room) and whichever pane is worked in: the one beside is
   * being watched. One whose reader is anywhere else stays where they are.
   * The reader alone says which (`atBottom`): their own scroll coming to rest,
   * a landing, a jump; a view the browser puts at its end is not theirs.
   * While the person taps through a run of asks over the foot
   * (`footHolds`) it holds still, and goes to its end once that ends.
   * It costs a pane beside no more than its rows do, which come in on the
   * scheduler's turns (scheduler.svelte.ts). One put away waits until it is
   * shown (`landAway`), but for its first drawing: its list is measured and
   * put on its end before anybody sees it.
   */
  readonly pinned = (): boolean =>
    this.#host.landed &&
    this.atBottom &&
    !this.#host.footHolds &&
    !this.#host.jumper.jumping &&
    (this.#host.visible || !this.#host.shown);

  /**
   * A PANE PUT AWAY AT ITS TAIL IS LAID OUT AT ITS TAIL.
   *
   * Put away, a pane is skipped (PaneLeaf `.pane-hidden`): its rows are built
   * on the scheduler's turns but never measured, so nothing moves its view,
   * and minutes of a busy session leave the view it was put away at screens
   * above its end (2,400px after 3 min, tab-return 1b). Started by the
   * press, the far landing that distance makes (`stageFar`, `landFar`) ran
   * in front of the reader: each step's measurement pinned again in virtua's
   * observer, a layout forced behind the rows it had just flushed, 20ms a
   * frame for 300ms, and the landing's own frame 35ms. The reach lays the
   * pane out unseen first (warm.svelte.ts), and virtua measures its rows
   * there: the landing starts then, its steps out of sight, so the press
   * finds a pane at its tail holding the rows of that view. Only from
   * virtua's observer,
   * which a skipped pane never hears (Chromium delivers no ResizeObserver
   * entry inside `content-visibility: hidden`, and a scroll write there lays
   * the subtree out to land): a read of the page in a pane put away would lay
   * it out. And in a task of its own behind the frame that measured: that
   * frame already styles every element the pane holds.
   */
  readonly awayAtTail = (): boolean =>
    this.#host.landed &&
    this.atBottom &&
    !this.#host.jumper.jumping &&
    !this.#host.visible;

  landingAway: ReturnType<typeof setTimeout> | undefined;

  landAway(): void {
    this.landingAway ??= setTimeout(() => {
      this.landingAway = undefined;
      if (this.awayAtTail()) {
        const was = this.scroller?.scrollTop;
        if (this.#host.whole.keepWhole()) {
          flushSync();
        }
        this.pinBottom();
        if (this.scroller && this.scroller.scrollTop !== was) {
          this.#host.mounted.awayScroll = 2;
        }
      }
    });
  }

  /**
   * THE PIN. While the reader is at the tail, the list getting taller is
   * followed, by this and nothing else: one writer of the tail's offset, in
   * the frame the list grew.
   *
   * A row growing (an answer streaming in, a row arriving, a row opening or
   * settling taller) and the scroller's own box changing (the window, the
   * composer column's clearance) are all measured by virtua's one
   * ResizeObserver, and virtua says so through `onresize` (virtua 0.53.2,
   * made for "stay at the bottom": inokawa/virtua#301, #408). That call comes
   * inside virtua's observer, after the frame's layout and before its paint.
   * The list's new height is still Svelte state there: the pin keeps the
   * list whole (`keepWhole`) and asks for the delivery after the layout
   * that state is written to (`pinNext`), where it reads the height the
   * frame will paint off that layout and writes the tail before the paint.
   * It used to flush the state into virtua's container in the call and read
   * the height there, which laid the page out under that flush's writes:
   * the rows it mounted styled inside the pin (`tailTop`, 10.1ms of style
   * in one reply frame at 4x CPU throttle). A row that flush mounts (the
   * range grown with the view) is observed at the next frame, not inside
   * the delivery (virtua 0.54.0, inokawa/virtua#952): observed there, WebKit
   * reported "ResizeObserver loop completed with undelivered notifications"
   * as an ask left under a reader at the tail (composer-layers).
   *
   * It pins in the frame virtua measured in. It used to wait two microtasks: the landing
   * asked virtua to `scrollToIndex` the last row, and virtua aims such a
   * scroll again at every measurement, in a microtask it queues behind this
   * call, at the row that was last when it was asked, for as long as rows
   * measure under 150ms apart — the whole of a streamed reply. Pinned in the
   * call, that aim wrote after it every frame (the reply grew 1,500px under
   * the composer in 3 of 5 runs); pinned two microtasks later, the two wrote
   * every frame and the pin won by ordering. The landing is the pin's now
   * (`land`), so no scroll of virtua's is left aiming at the tail, and the
   * pin is the last write of the frame by being the only one.
   *
   * Nothing else writes the tail while it streams. A row taken out at the end
   * (a parked ask's call, a tail row that went) is the browser's: the list
   * gets shorter, and the offset is clamped to the new end. What that leaves
   * of a pixel is `keepWhole`'s (`wholeHeight`). The strip above the list is
   * `keepPlace`'s.
   */
  onresize = (): void => {
    const view = this.list?.getViewportSize() ?? 0;
    const shrank = this.viewSeen > 0 ? this.viewSeen - view : 0;
    this.viewSeen = view;
    const width = this.scroller?.clientWidth ?? 0;
    if (this.#width !== 0 && width !== this.#width) {
      this.#turn();
    }
    this.#width = width;
    this.#host.keeper.putInTurn();
    if (!this.pinned()) {
      if (this.awayAtTail()) {
        this.landAway();
      } else {
        if (this.inputOn) {
          this.#readerTop = this.scroller?.scrollTop ?? null;
        }
        this.endMoved(shrank);
      }
      return;
    }
    this.#host.whole.keepWhole();
    this.pinNext();
  };

  /** The scroller's own height as `onresize` last read it. */
  viewSeen = 0;

  /**
   * THE COMPOSER'S ROOM MOVES THE END, NOT THE ROWS. The room a pane keeps
   * for its composer changes as a tray chip comes or goes (SessionPane
   * `trayStands`): a tab's foot grows or shrinks by the tray row, a docked
   * pane's scroller by as much. A view standing at the end before that
   * change stays at the end after it, in the delivery that saw it, before
   * the frame paints: its last row stays clear of the chip. This is for a
   * view the pin doesn't hold (`pinned`) that stands at the end all the
   * same, the reader's scroll there not at rest yet. A view anywhere else
   * keeps its offset, so no row it reads moves. One find put at its match is find's
   * to keep, at the end or not (TranscriptFind `holds`): the end is not
   * where the reader chose to be.
   */
  endMoved(shift: number): void {
    if (
      !(this.scroller && this.#host.landed) ||
      this.#host.jumper.jumping ||
      Math.abs(shift) < 0.5
    ) {
      return;
    }
    if (this.#host.finder.holds) {
      this.#host.finder.keepInView();
      return;
    }
    const tail = this.tailTop(this.scroller);
    if (Math.abs(tail - shift - this.scroller.scrollTop) > TAIL_SLACK) {
      return;
    }
    this.scroller.scrollTop = tail;
    this.lastWrite = this.scroller.scrollTop;
  }

  /**
   * THE PIN READS ON THE FRAME'S OWN LAYOUT. What the pin has to follow is
   * written by the flush behind the delivery that asked for it (virtua's
   * sizes, the spare), and the frame lays it out before it delivers again,
   * to every box deeper than the shallowest it has delivered. The pin's
   * mark (the markup, under the foot) is deeper than any row of the list, so
   * observed again here it is delivered in the frame's next round, on that
   * layout: the pin reads the tail there, with nothing to lay out, and its
   * write lands before the paint. Asked for outside a delivery (a flush in a
   * task), it is delivered in the next frame's first round.
   */
  pinMark = $state<HTMLElement>();

  pinSizes: FrameObserver | null = null;

  pinAsked: boolean;

  /**
   * The list has taken the first screen's place (ListLanding
   * `drawAtLanding`). Laid over that screen, its own padding (ListWhole
   * `spare`) was no part of what the scroller scrolls; now it is, and the
   * tail is read again, in this frame.
   */
  placed(): void {
    if (this.inputOn) {
      this.#tailOwed = true;
    } else if (this.pinned()) {
      this.pinNext();
    }
  }

  pinNext(): void {
    const mark = this.pinMark;
    if (!mark) {
      return;
    }
    this.pinAsked = true;
    this.pinSizes ??= frameObserver(null, {
      read: (entries) => {
        if (!this.pinAsked) {
          return;
        }
        this.pinAsked = false;
        // Each mark it reported, the one now and one a remount replaced.
        for (const { target } of entries) {
          this.pinSizes?.unobserve(target);
        }
        if (this.pinned()) {
          this.#host.whole.keepWhole();
          this.pinBottom();
        }
      },
    });
    this.pinSizes.observe(mark);
  }

  constructor(host: ScrollPinHost) {
    this.#host = host;
    this.inputOn = false;
    this.fingerInput = false;
    this.touchScroll = false;
    this.showing = false;
    this.pinAsked = false;
    this.#tailOwed = false;

    $effect(() => {
      if (!this.#host.visible) {
        return;
      }
      this.showing = true;
      let task: ReturnType<typeof setTimeout> | undefined;
      const frame = requestAnimationFrame(() => {
        task = setTimeout(() => {
          this.showing = false;
        });
      });
      return () => {
        cancelAnimationFrame(frame);
        clearTimeout(task);
        this.showing = false;
      };
    });

    // An effect's teardown, never `onDestroy`: that one runs on the server
    // too, at the end of every server render, where there is no frame to
    // cancel and `cancelAnimationFrame` is not defined (a 500 on every
    // conversation's page).
    $effect(() => () => {
      cancelAnimationFrame(this.heldFrame);
      clearTimeout(this.heldTask);
      cancelAnimationFrame(this.#rideBack);
      this.pinSizes?.disconnect();
    });

    // Before the room is drawn at the card's new height, on the layout it
    // stands at: a reader at the tail is held nothing, any other reader the
    // room they stand in. At the tail is the pin's to say: a card folding
    // takes its bar's row off the foot first (a phone's answered question),
    // and the view clamped to that end stood short of the card's height,
    // read as scrolled up. The room held then left every later tail that
    // much short, the newest rows under whatever parked next. A reader at
    // the tail is held nothing, or the room as drawn while their rows wait
    // to ride it (`#roomAtTail`), told so without a read: this runs in the
    // flush that has written the stack's new cards, and a read here laid
    // all of it out ahead of the frame (41ms at 4x CPU, the away note
    // closing over a question).
    $effect.pre(() => {
      const next = this.#host.parkedHeight;
      untrack(() => {
        const was = this.#parkedWas;
        this.#parkedWas = next;
        if (!(this.scroller && this.parkedRoom)) {
          return;
        }
        if (this.pinned()) {
          this.#roomAtTail(was, next);
          return;
        }
        this.#rideHeld = null;
        if (next >= this.parkedRoom.getBoundingClientRect().height) {
          return;
        }
        const into = this.scroller.scrollTop - this.#listEnd(this.scroller);
        this.heldRoom = into > next && into < was - TAIL_SLACK ? into : 0;
      });
    });

    // A run of asks tapped through over the foot holds the view still, the
    // rows the answers add arriving under the cards (`footHolds`); as it
    // ends, a reader still at the end goes to it once, with those rows.
    let holds = untrack(() => this.#host.footHolds);
    $effect(() => {
      const now = this.#host.footHolds;
      const ended = holds && !now;
      holds = now;
      if (ended) {
        untrack(() => {
          if (this.pinned()) {
            this.pinNext();
          }
        });
      }
    });

    $effect(() => {
      const node = this.scroller;
      if (!node) {
        return;
      }
      node.addEventListener("revealstart", this.onrevealstart);
      node.addEventListener("transitionrun", this.onfoldrun);
      return () => {
        node.removeEventListener("revealstart", this.onrevealstart);
        node.removeEventListener("transitionrun", this.onfoldrun);
        this.#host.landing.cancelLand();
        clearTimeout(this.landingAway);
        this.landingAway = undefined;
        this.stopFollow();
      };
    });
  }
}
