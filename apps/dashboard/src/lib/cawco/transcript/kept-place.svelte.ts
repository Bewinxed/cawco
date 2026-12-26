/**
 * The scrolling transcript: the folded rows, virtualized. The live tail rides
 * as rows of its own (see `buildRowsFrom`), so streaming text, an open reasoning
 * block and the tool in flight all scroll with the conversation. Announces
 * genuine arrivals — and blocked-on-you — through a dedicated live region
 * beside the log, never through the virtualized container itself.
 */
import { detach } from "@cawco/core/detach";
import { flushSync, onDestroy, untrack } from "svelte";
import type { CacheSnapshot } from "virtua";
import type { VirtualizerHandle } from "virtua/svelte";
import { track } from "#lib/platform/track.js";
import { browser } from "$app/env";
import { page } from "$app/state";
import type { ConversationFind } from "../find/conversation-find.svelte";
import type { SessionState } from "../stores/sessions.svelte";
import { type ReadTo, readBackTo } from "../stores/transcript-reads.svelte";
import type { Message } from "../types";
import { disclosure } from "./disclosure.svelte";
import {
  type KeptPlaceAt,
  placeOf as keptPlaceOf,
  placeKeptFor,
  rememberPlace,
} from "./first-screen-fit";
import { drawnAt, seenAt } from "./list-whole.svelte";
import { BUFFER_SCREENS } from "./mounted-rows.svelte";
import {
  blockOf,
  matchBox,
  recordIn,
  rowAt,
  rowHolding,
  rowNear,
} from "./open-at.svelte";
import type { Built } from "./row-build.svelte";
import type { Row } from "./rows";
import { rowsBox } from "./rows-box";

/**
 * virtua's measured sizes for each conversation, by session id, so a pane
 * that mounts again lands on measured rows instead of measuring its way
 * there. Sizes are by index: they are handed back only to rows that begin
 * with the same row and have not lost any.
 */
const sizes = new Map<
  string,
  { cache: CacheSnapshot; first: string; count: number }
>();

/**
 * Where a transcript lands: at its tail, or at a block — the first block
 * of the row at the top of the view, by id, and how many pixels of its row
 * were scrolled past. A block keeps its id whatever arrives before or
 * after it and however the rows around it fold, and the row holding it is
 * found again (open-at.svelte.ts `rowHolding`), so the place survives a
 * conversation that grew while it was away. The reader's own, kept for
 * every way back (first-screen-fit.ts). Or at a record the conversation
 * was opened at (`?at=`, open-at.svelte.ts), the words it matched on in
 * view (`seekInto`): never kept, it is the address's.
 */
export type Landing =
  | { tail: true }
  | ({ tail: false } & KeptPlaceAt)
  | { tail: false; at: string; terms: readonly string[] };

/**
 * A row's key as any later mount of this pane will fold it: a message's
 * row by the message, since an answer streamed in this view goes by the
 * live row's key (rows.ts `keepLive`) and a new fold never sees that one.
 */
const placeOf = (row: Row): string =>
  row.kind === "single" ? row.message.id : row.key;

/** How far above what find grows out of the composer the band ends, px: a line's air. Our own call. */
const FIND_GAP = 24;

/**
 * THE WORDS SOUGHT END UP IN VIEW, NOT JUST THEIR ROW. How far into the
 * row at `index` the view's top stands for a seek to it (a negative
 * distance, the room above the row), in the band the reader sees
 * (`band`). With `terms` and the first of them drawn in the record
 * (open-at.svelte.ts `matchBox`): those words at the band's middle, so a
 * tall row (a test run's output) does not leave them under the composer.
 * Not drawn, the record's fold (a call's body, its reasoning) is opened,
 * as the reader's press opens it and staying so, and they are looked for
 * again in the next frame. Otherwise the record (its part of the row, or the row while it is not
 * drawn) centred in the band, or, taller than it, its top at the band's
 * top, so its first line is read first, clear of the head. Read each
 * frame of the seek (`restore`): the row is drawn, and its words found,
 * once the first write has brought it into range.
 */
/**
 * Whether `item` is still moving by a motion of its own that ends (a fold
 * opening under the words a seek is after), never a loop (a breath): the
 * list shifts its offset by every px a row above the view's top grows, so
 * a seek that ends mid-fold leaves the words above the view.
 */
const settling = (item: Element): boolean =>
  item
    .getAnimations({ subtree: true })
    .some(
      (motion) =>
        motion.playState === "running" &&
        motion.effect?.getTiming().iterations !== Number.POSITIVE_INFINITY
    );

/** The most frames a place is put back over while the rows around it measure: our own call. */
const KEEP_FRAMES = 12;

/** How long the reader's place is held once the scroller last changed its width, ms: a phone's turn, and its rows measuring at the new width. Our own call. */
export const TURN_HOLD_MS = 1000;

/**
 * The reader's place (`placeAt`): the block at the view's top, or the
 * nearest above it, and how far past the top of its row the view stands. And
 * the row the view stands in, as it was read (`seen`): how many rows below
 * the block's, how far into it, its size, and the scroller's width, which
 * say how far through the row the reader is once it wraps to another width.
 */
export interface ReaderPlace {
  block: string;
  into: number;
  seen?: { below: number; into: number; size: number; width: number };
}

/** How long a landing's place is held once the list is drawn, ms: our own call. */
export const LANDING_HOLD_MS = 1500;

/**
 * How long a landing's place is still held once the rows around it are
 * all mounted: the last of them measuring, and virtua's own scroll
 * settling (its 150ms), ms. Our own call.
 */
const FILLED_HOLD_MS = 500;
export interface KeptPlaceHost {
  readonly finder: {
    readonly findHere: ConversationFind;
  };
  /** This transcript draws the server's markup (served-root.ts `drawsServed`): its place is the one the server drew it at. */
  readonly fromServer: boolean;
  readonly jumper: {
    readonly jumping: boolean;
  };
  readonly landed: boolean;
  readonly mounted: {
    readonly buffer: number;
    readonly unseen: boolean;
  };
  readonly older: {
    readonly paged: () => SessionState | null;
    /** The highest the view stands: at the conversation's first turn. */
    readonly top: number;
  };
  /** What the composer stands past its rows over the foot (a card, find's places): the band ends over it. */
  readonly parkedHeight: number;
  readonly pin: {
    atBottom: boolean;
    readonly atEnd: boolean;
    readonly headStrip: HTMLElement | undefined;
    readonly lastTop: number;
    lastWrite: number | null;
    readonly list: VirtualizerHandle | undefined;
    readonly listing: HTMLElement | undefined;
    readonly listStart: number;
    readonly pinBottom: () => void;
    readonly readerWent: (heard: number, moved: number) => number;
    readonly sayWhere: () => void;
    readonly scroller: HTMLElement | undefined;
    readonly touchScroll: boolean;
    readonly viewHeight: number;
  };
  readonly rowBuild: {
    readonly built: Built;
    readonly builtPrint: string;
    readonly pending: unknown;
    readonly printOf: () => string;
  };
  readonly rowDraw: {
    readonly presentation: { readonly shifted: boolean };
    readonly renderedRows: Row[];
  };
  readonly seek: {
    readonly seeking: string | null;
  };
  readonly session: SessionState;
  readonly shown: boolean;
  readonly visible: boolean;
  readonly whole: {
    readonly rooms: { foot: number; measured: boolean };
  };
}

export class KeptPlace {
  readonly #host: KeptPlaceHost;

  readonly cache: CacheSnapshot | undefined;

  /**
   * The place this pane returns to, until a landing has used it. A place at
   * a row the rows do not hold yet is read back to, a page at a time (see
   * the reveal).
   *
   * The place the reader left (first-screen-fit.ts). A reload's server
   * reads the newest page back through it and draws the first screen there
   * (Transcript `servedAs`), so the reload paints the place at once.
   */
  resume: Landing | null;

  /** This transcript lands at its tail: the place it returns to, if any, is the tail, and no record is sought (`seek`). */
  standsAtTail: boolean;

  /**
   * Keep where the reader is, for every way back to this conversation
   * (first-screen-fit.ts): the tail while the view follows it, else the
   * place their own scroll set (`keptPlace`), which the list holds at the
   * view's top whatever is put in above it, read again off the scroll's
   * last offset only where none is set. Reads nothing off the layout: the
   * row at the top of the view comes from virtua's own sizes and its
   * items' style (`topRow`), at the offset the scroll handler last saw.
   */
  keepWhere = (): void => {
    const place = this.#host.pin.atBottom
      ? null
      : (this.keptPlace ?? this.placeAt(this.#host.pin.lastTop));
    rememberPlace(this.landingFor, place && this.#inList(place));
  };

  /**
   * `place`, never above the list's first row. A reader who rests in the room
   * before it, its page still being read, is as much as thousands of pixels
   * above the first row held (2,661, traced). Returned to there, no row stood
   * at the view's top for the list to be drawn by, and the conversation
   * opened empty on every reload. They are put at that row. A row further in
   * may begin under the view's top, with the ones above it to stand there.
   *
   * Measured from where the first row is drawn, which on iOS is above the
   * list's own start while virtua holds rows in front (OlderPages `held`).
   * Measured from that start, a place 139px into a reply was kept as 5,093px
   * into it, and a reload came back to the reply's last pixel.
   */
  #inList(place: KeptPlaceAt): KeptPlaceAt {
    const { list } = this.#host.pin;
    const index = rowHolding(this.#host.rowDraw.renderedRows, place.block);
    return list && index >= 0
      ? {
          block: place.block,
          into: Math.max(
            place.into,
            list.getItemOffset(0) - list.getItemOffset(index)
          ),
        }
      : place;
  }

  /**
   * Keep where the reader is for the pane's next mount, and its sizes.
   * Called where a pane hides — inside a swipe's release, among others — so
   * it reads nothing off the layout (`keepWhere`).
   */
  saveLanding = (): void => {
    if (
      !(this.#host.pin.list && this.#host.shown) ||
      this.#host.rowDraw.renderedRows.length === 0
    ) {
      return;
    }
    sizes.set(this.landingFor, {
      cache: this.#host.pin.list.getCache(),
      first: placeOf(this.#host.rowDraw.renderedRows[0]),
      count: this.#host.rowDraw.renderedRows.length,
    });
    this.keepWhere();
  };

  /**
   * Whose place `saveLanding` keeps: the conversation this transcript drew,
   * read while it stands. Torn down because its owner stopped showing it
   * (a new conversation asked for), its `session` prop already reads the
   * owner's next value, which may be none.
   */
  landingFor: string;

  /** The row the reader's place is at, while it is being returned to: its index, or -1. */
  anchorIndex = (): number => {
    if (!this.resume || this.resume.tail) {
      return -1;
    }
    const rows = this.#host.rowDraw.renderedRows;
    if (!("at" in this.resume)) {
      return rowHolding(rows, this.resume.block);
    }
    const { at } = this.resume;
    const inHand =
      this.#host.older.paged()?.cursor === null ||
      (this.#back?.place === at && this.#back.ended === "held");
    const index = rowAt(rows, at, inHand);
    return index >= 0 || !inHand || this.#rowsLag()
      ? index
      : rowNear(rows, this.#host.session.messages, at);
  };

  /** The read back to the place sought, and how it ended; null while none was asked. */
  #back = $state.raw<{ ended: ReadTo | null; place: string } | null>(null);

  /** How the last read back to a place ended is forgotten: it is asked afresh. */
  forgetBack(): void {
    this.#back = null;
  }

  /**
   * The rows drawn lag what the session holds: a page in front is folded a
   * step a task, the rows from before it standing meanwhile (RowBuild
   * `foldInSteps`), and a change may be handed over in two (`pending`). A
   * place looked for in them then says nothing of where it is: with the
   * conversation's first page in hand and not folded yet, a record on it was
   * said not to be in the session.
   */
  #rowsLag(): boolean {
    return (
      this.#host.rowBuild.pending !== null ||
      untrack(this.#host.rowBuild.printOf) !== this.#host.rowBuild.builtPrint
    );
  }

  /**
   * THE PLACE SOUGHT IS NOT AMONG THE ROWS (`anchorIndex`): it is read back
   * to, in one read of `own` (transcript-reads `readBackTo`), and what that
   * says is the answer. `reading` until it is in and its rows are drawn;
   * `lacks` only on the hub's word that the conversation, read to its start,
   * does not hold it; `failed` where it or the machine did not answer.
   */
  reachBack(own: SessionState): "failed" | "lacks" | "reading" {
    track(this.#host.rowBuild.built);
    if (!this.resume || this.resume.tail) {
      return "lacks";
    }
    if (this.#rowsLag()) {
      return "reading";
    }
    const place = "at" in this.resume ? this.resume.at : this.resume.block;
    if (this.#back?.place === place) {
      const { ended } = this.#back;
      if (ended === null) {
        return "reading";
      }
      // Held and drawn by no row, it is no word that it is gone.
      return ended === "lacks" ? "lacks" : "failed";
    }
    if (own.cursor === null) {
      return "lacks";
    }
    untrack(() => this.#readBack(own.instanceId, place));
    return "reading";
  }

  #readBack(viewId: string, place: string): void {
    const asked = { ended: null, place };
    this.#back = asked;
    detach(
      readBackTo(viewId, place).then((ended) => {
        if (this.#back === asked) {
          // Overtaken, it is asked again by whoever still seeks it.
          this.#back = ended === "overtaken" ? null : { ended, place };
        }
      }),
      "a read back to a place"
    );
  }

  /**
   * The row at the view's top `top`: the one the reader sees there
   * (`seenAt`), as ListWhole holds the view by, or with none seen (no row
   * mounted and measured in view), the one drawn there (`drawnAt`), whatever
   * virtua holds back. -1 with no list. Read off virtua's sizes and the
   * items' own style, never the layout.
   */
  topRow(top: number): number {
    const { list, listing, listStart } = this.#host.pin;
    const rows = this.#host.rowDraw.renderedRows;
    if (!list) {
      return -1;
    }
    return (
      (listing ? seenAt(list, listing, rows, top - listStart)?.index : null) ??
      drawnAt(list, top - listStart, rows.length)
    );
  }

  /**
   * The reader's place at the view's top `top`: the first block of the row
   * there (`topRow`), or of the nearest row above it that has one (the live
   * tail's rows have none), and how far past that row's top the view stands
   * (less than nothing when the row seen begins under the top). The row
   * there itself is kept with it (`seen`): a reader in a reply still coming
   * in is in no row that has a block.
   */
  placeAt(top: number): ReaderPlace | null {
    const { list, scroller } = this.#host.pin;
    if (!list || this.#host.rowDraw.renderedRows.length === 0) {
      return null;
    }
    const at = this.topRow(top);
    const past = (index: number): number =>
      top - this.#host.pin.listStart - list.getItemOffset(index);
    for (let index = at; index >= 0; index -= 1) {
      const block = blockOf(this.#host.rowDraw.renderedRows[index]);
      if (block) {
        return {
          block,
          into: past(index),
          seen: {
            below: at - index,
            into: past(at),
            size: list.getItemSize(at),
            width: scroller?.clientWidth ?? 0,
          },
        };
      }
    }
    return null;
  }

  /**
   * How far into its row, now at `index`, the reader's place stands: as far
   * through it as it was (`seen`), where the row has wrapped to another width
   * since the place was read (a phone turned, its pane resized). A reply of
   * 3,872px read a quarter through is a quarter through at 2,288px, not
   * 908px into it, two thirds of a landscape view further on.
   */
  #intoNow(seen: NonNullable<ReaderPlace["seen"]>, index: number): number {
    const { list, scroller } = this.#host.pin;
    if (
      !(list && scroller && seen.size && seen.width) ||
      scroller.clientWidth === seen.width
    ) {
      return seen.into;
    }
    return (seen.into * list.getItemSize(index)) / seen.size;
  }

  /**
   * THE READER'S PLACE HOLDS THROUGH A TURN. The scroller changed its width
   * (ScrollPin `whoseScroll`): the rows wrap again, virtua measures them over
   * the next frames and takes some down and builds others, and the strip
   * over the list comes or goes. The reader's place is put back at each
   * frame of that (`holdPlace`), as far through its row as they were, until
   * `TURN_HOLD_MS` after the last change of width. Held by the row's element
   * alone (ListWhole `holdView`), the view stood where virtua, by a size it
   * had not measured again yet, drew the reply after it, and took the
   * reader's down.
   */
  holdTurn = (): void => {
    const until = performance.now() + TURN_HOLD_MS;
    if (performance.now() >= this.#turnUntil) {
      this.#turnMoved = this.readerMoved;
    }
    this.#turnUntil = until;
    this.holdUntil = Math.max(this.holdUntil, until);
    if (this.keepFrame === 0) {
      this.holdPlace();
    }
  };

  /** Until when a turn holds the reader's place (`holdTurn`), performance.now(). */
  #turnUntil = 0;

  /** The reader's moves as the turn began (`readerMoved`): one of theirs since ends the turn's hold. */
  #turnMoved = 0;

  /**
   * The rows resized while a turn holds the reader's place (ScrollPin
   * `onresize`, inside virtua's observer, before the frame paints): the place
   * is put back on the sizes virtua has just measured, in that frame. Put
   * back only in the next frame's callbacks, the frame between painted the
   * reply after the reader's, virtua having taken theirs down as it measured
   * it shorter. virtua draws the rows of the place in the same frame
   * (`#drawPut`).
   */
  putInTurn = (): void => {
    if (
      performance.now() >= this.#turnUntil ||
      this.readerMoved !== this.#turnMoved ||
      !this.#mayHold()
    ) {
      return;
    }
    if (this.#putPlace()) {
      queueMicrotask(this.#drawPut);
    }
  };

  /**
   * virtua draws the rows of the place just put back before the frame
   * paints: told only by the browser's scroll event, a frame later, it drew
   * the rows of where the view had stood, and the frame between was blank.
   */
  readonly #drawPut = (): void => {
    this.#host.pin.sayWhere();
    flushSync();
  };

  /** Whether a kept place may be put back now: nothing else holds the view, and no finger moves it. */
  #mayHold(): boolean {
    return (
      !!this.keptPlace &&
      this.#host.landed &&
      this.#host.shown &&
      !this.#host.pin.atEnd &&
      !this.#host.pin.touchScroll &&
      !this.#host.jumper.jumping &&
      this.#host.seek.seeking === null &&
      (this.resume === null || this.resume.tail)
    );
  }

  /**
   * The row `place` stands in now, and how far into it; null where its block
   * is gone. By the row the view stood in, not by the block's: past the end
   * of that one there is no place in it, and a reader in a reply still coming
   * in was put at the reply's first line as its next lines came (118-277px).
   */
  #rowOf(place: ReaderPlace): { index: number; into: number } | null {
    const rows = this.#host.rowDraw.renderedRows;
    const { seen } = place;
    const below = seen?.below ?? 0;
    // The row at the view's top first: it is the place's unless the list
    // moved under it, and the whole list is read for it only then.
    const top = this.topRow(this.#host.pin.lastTop) - below;
    const held =
      top >= 0 && blockOf(rows[top]) === place.block
        ? top
        : rowHolding(rows, place.block);
    if (held < 0) {
      return null;
    }
    const index = Math.min(held + below, rows.length - 1);
    return { index, into: seen ? this.#intoNow(seen, index) : place.into };
  }

  /** Puts the kept place back (`scrollToRow`); says whether the view moved. */
  #putPlace(): boolean {
    const at = this.keptPlace && this.#rowOf(this.keptPlace);
    return at !== null && this.scrollToRow(at.index, at.into);
  }

  /** The offset `place` stands at now, by virtua's sizes; null where its block is gone. */
  offsetOf(place: ReaderPlace): number | null {
    const { list, listStart } = this.#host.pin;
    const at = this.#rowOf(place);
    return list && at
      ? listStart + list.getItemOffset(at.index) + at.into
      : null;
  }

  /**
   * The band of the view the reader sees, px down from the scroller's top:
   * under the bar floating over its top (`headRoom`, the strip's padding)
   * and above the foot the composer stands over (`rooms`) and the card it
   * parks there (`parkedHeight`), and above what grows out of the composer
   * while find stands (its field on the pill's top, its places as the
   * composer's layer), which stand over the transcript without moving it
   * (find/conversation-find).
   */
  band(): { top: number; bottom: number } {
    if (!this.#host.pin.scroller) {
      return { top: 0, bottom: 0 };
    }
    const top = this.#host.pin.headStrip
      ? Number.parseFloat(getComputedStyle(this.#host.pin.headStrip).paddingTop)
      : 0;
    let bottom =
      this.#host.pin.scroller.clientHeight -
      this.#host.whole.rooms.foot -
      this.#host.parkedHeight;
    if (this.#host.finder.findHere.open) {
      const view = this.#host.pin.scroller.getBoundingClientRect();
      const dock = document.querySelector<HTMLElement>(
        `[data-slot="dock"][data-find-view="${CSS.escape(this.#host.session.instanceId)}"]`
      );
      for (const over of dock?.querySelectorAll<HTMLElement>(
        '[data-slot="cin"], [data-slot="find-layer"]'
      ) ?? []) {
        const box = over.getBoundingClientRect();
        if (box.height > 0 && box.left < view.right && box.right > view.left) {
          bottom = Math.min(bottom, box.top - view.top - FIND_GAP);
        }
      }
    }
    return { top: Number.isFinite(top) ? top : 0, bottom };
  }

  /**
   * The last `seekInto` asked for words it did not find drawn, or found in
   * a row still moving (their fold was opened, or is still opening): the
   * seek reads them again next frame rather than ending with them out of
   * the band, under the composer or above the view.
   */
  wordsAwaited: boolean;

  seekInto(index: number, terms: readonly string[]): number {
    if (!(this.#host.pin.list && this.#host.pin.scroller)) {
      return 0;
    }
    const { top, bottom } = this.band();
    const room = bottom - top;
    const drawn = this.recordDrawn(index);
    if (!drawn) {
      this.wordsAwaited = terms.length > 0;
      const size = this.#host.pin.list.getItemSize(index);
      return size < room ? -(top + (room - size) / 2) : -top;
    }
    const itemTop = drawn.item.getBoundingClientRect().top;
    const words = terms.length > 0 ? matchBox(drawn.record, terms) : null;
    this.wordsAwaited = terms.length > 0 && (!words || settling(drawn.item));
    if (words) {
      return words.top + words.height / 2 - itemTop - (top + bottom) / 2;
    }
    if (terms.length > 0 && drawn.message) {
      disclosure(drawn.message).set(true);
    }
    const box = drawn.record.getBoundingClientRect();
    const from = box.top - itemTop;
    return box.height < room
      ? from - (top + (room - box.height) / 2)
      : from - top;
  }

  /**
   * The record a seek is after, as the row at `index` draws it: the message
   * `at` names (open-at.svelte.ts `recordIn`: its id or its stored entry's
   * uuid), its own part when the row draws several (a message's, a run's
   * call, by the message's id), else the whole row; and virtua's item
   * around it, whose top its offsets measure to. None while the row is not
   * drawn.
   */
  recordDrawn(index: number): {
    item: Element;
    message: Message | undefined;
    record: Element;
  } | null {
    const row = this.#host.rowDraw.renderedRows[index];
    const drawn = row
      ? this.#host.pin.listing?.querySelector(
          `[data-row="${CSS.escape(row.key)}"]`
        )
      : null;
    if (!(row && drawn && this.resume && "at" in this.resume)) {
      return null;
    }
    const message = recordIn(row, this.resume.at, this.resume.terms);
    const part =
      message?.id === undefined
        ? null
        : drawn.querySelector(`[data-message="${CSS.escape(message.id)}"]`);
    return {
      item: drawn.closest("[data-item]") ?? drawn,
      message,
      record: part ?? drawn,
    };
  }

  /**
   * Put the reader's row back at the top of the view, as far into it as they
   * had scrolled, from virtua's sizes as they stand; says whether the
   * scroller had to move. Called until it no longer does: each write brings
   * rows into range that virtua measures, which moves the row again, and the
   * list is not drawn until it has stopped (see the reveal). virtua's own
   * `scrollToIndex` was no use here: after older history is shifted in front,
   * it chased the row to the end of the list.
   *
   * Put there, the view is said to stand there at once (ScrollPin `sayWhere`),
   * as by the hold (`holdPlace`). The browser's own event for the write can
   * come frames later. virtua corrected in between for the rows it had
   * measured, from the last offset it had heard: a conversation opened at a
   * message was thrown to its end, and the end kept as the reader's place.
   */
  restore(): boolean {
    const index = this.anchorIndex();
    if (!(this.resume && !this.resume.tail) || index < 0) {
      return false;
    }
    this.#host.pin.atBottom = false;
    const moved = this.scrollToRow(
      index,
      "at" in this.resume
        ? this.seekInto(index, this.resume.terms)
        : this.#inList(this.resume).into
    );
    if (moved) {
      this.#host.pin.sayWhere();
    }
    return moved;
  }

  /**
   * The last offset this component wrote to put a row back in its place,
   * and the offset the engine read back for it. An engine rounds a written
   * offset to its own steps (WebKit to whole pixels: 455.65625 reads back
   * 455), so a place it cannot reach any closer is reached once the offset
   * reads back what it did for that same write.
   */
  placeWrite: { target: number; read: number } | null = null;

  /**
   * Puts the row at `index` at the view's top, `into` pixels past its top,
   * from virtua's sizes as they stand; says whether the scroller had to
   * move. Within what the scroller can reach: a place past its end — rows
   * below it that are shorter now than when it was left — is its end, and one
   * above the conversation's first turn is that turn.
   */
  scrollToRow(index: number, into: number): boolean {
    if (!(
      this.#host.pin.list &&
      this.#host.pin.scroller &&
      this.#host.pin.listing
    )) {
      return false;
    }
    // Where the first row begins (virtua's container, under the spare):
    // where the place was read from (`placeAt`, `listStart`).
    const start =
      (
        rowsBox(this.#host.pin.listing) ?? this.#host.pin.listing
      ).getBoundingClientRect().top -
      this.#host.pin.scroller.getBoundingClientRect().top +
      this.#host.pin.scroller.scrollTop;
    // Never past the row's own end as virtua has it sized: a row it has not
    // measured is `ROW_ESTIMATE` tall, and a place further into it than that
    // put the row above the view, where it is never drawn, never measured,
    // and the place never reached (the reload landed on the row after it).
    // Its last pixel at the view's top, it is drawn, measured, and the next
    // write goes as far into it as the place says.
    const reach = Math.min(
      into,
      Math.max(0, this.#host.pin.list.getItemSize(index) - 1)
    );
    // Rounded to a whole pixel: WebKit drops the fraction of a `scrollTop`
    // written to it, so 2075.72 landed at 2075, and with the row's own snap
    // to the device's pixels the place stood 1.3px short (transcript-holds'
    // landings, WebKit at 390), where the nearest pixel is half a pixel off
    // at most.
    const target = Math.round(
      Math.min(
        Math.max(
          this.#host.older.top,
          start + this.#host.pin.list.getItemOffset(index) + reach
        ),
        this.#host.pin.scroller.scrollHeight -
          this.#host.pin.scroller.clientHeight
      )
    );
    const now = this.#host.pin.scroller.scrollTop;
    const { lastTop } = this.#host.pin;
    if (
      Math.abs(now - target) <= 0.5 ||
      this.#host.pin.readerWent(lastTop, target - lastTop) !== 0 ||
      (this.placeWrite !== null &&
        Math.abs(this.placeWrite.target - target) <= 0.5 &&
        now === this.placeWrite.read)
    ) {
      return false;
    }
    this.#host.pin.scroller.scrollTop = target;
    this.#host.pin.lastWrite = this.#host.pin.scroller.scrollTop;
    this.placeWrite = { target, read: this.#host.pin.lastWrite };
    return true;
  }

  /**
   * THE PLACE IS A BLOCK. The reader's place off the tail, as their own
   * scroll last left it (`readScroll`, `placeAt`), or as this component last
   * put it back: the block at the view's top and how far into its row. No
   * other scroll moves it: virtua's corrections and the strip's keep the
   * rows on screen where they stand, and a scroll the page's own layout
   * makes as it goes (a reload) is not the reader's. What a reload returns
   * to (`saveLanding`). Whatever the list does under it (a row put in above,
   * one taken out, rows folding again), the row holding that block is put
   * back at the view's top, as far into it, once the change is laid out
   * (`holdPlace`). A change only in front is virtua's own `shift`, which is
   * exact; at the tail the place does not move.
   */
  keptPlace: ReaderPlace | null = null;

  /** The row at the view's top grew by `by` px above what the reader reads in it (ListWhole `holdView`): their place is that much further into it. */
  grewAbove(by: number): void {
    const { keptPlace: place } = this;
    if (place && by !== 0) {
      const { seen } = place;
      this.keptPlace = {
        block: place.block,
        into: place.into + by,
        seen: seen && { ...seen, into: seen.into + by, size: seen.size + by },
      };
    }
  }

  /** The frame the place is put back in, while it is. */
  keepFrame = 0;

  /**
   * Bumped each time the reader moves the view, by their own scroll
   * (`readScroll`) or by Jump to latest (JumpToLatest `jump`):
   * a place put back stops being put back the moment the reader moves.
   */
  readerMoved = 0;

  /**
   * Until when a landing's place is held (performance.now()): the rows
   * around a place read back to go on measuring after the list is drawn,
   * and each measurement above it moves it, frames apart. Held for a time
   * alone, it could be let go while those rows were still coming in. The
   * list is drawn with virtua's buffer at none, and the buffer steps up a
   * frame and a task at a time, eight steps (MountedRows `buffer`). On
   * WebKit at 390 under load, frames came 220–340ms apart (transcript-holds'
   * reload legs, traced): the list was drawn with the buffer at 250 of its
   * 400px, and the place was put back at +257ms and again at +971ms, as the
   * buffer filled, after 130px of rows had come in above it. virtua on an iPhone keeps a size change made
   * while it scrolls aside rather than correcting for it at once (0.53.4
   * core: `p() && 0 !== I ? b += t : S += t`). So a landing's place is held
   * while the buffer is not whole, and `FILLED_HOLD_MS` past that.
   */
  holdUntil = 0;

  /** A landing's place held on while the rows around it are still coming in (`holdUntil`). */
  holdWhileFilling(now: number): void {
    if (
      now < this.holdUntil &&
      !this.#host.mounted.unseen &&
      this.#host.mounted.buffer < this.#host.pin.viewHeight * BUFFER_SCREENS
    ) {
      this.holdUntil = Math.max(this.holdUntil, now + FILLED_HOLD_MS);
    }
  }

  holdPlace = (): void => {
    cancelAnimationFrame(this.keepFrame);
    this.keepFrame = 0;
    if (!this.#mayHold()) {
      return;
    }
    const moved = this.readerMoved;
    let frames = 0;
    const step = (): void => {
      this.keepFrame = requestAnimationFrame(() => {
        this.keepFrame = 0;
        // The reader moved since, or the view follows the tail again. A
        // finger's scroll is iOS's to move (ScrollPin `touchScroll`): virtua
        // holds the change under it, and a write stopped its momentum.
        if (
          this.#host.pin.atEnd ||
          this.#host.pin.touchScroll ||
          this.readerMoved !== moved
        ) {
          return;
        }
        const put = this.#putPlace();
        if (put) {
          frames += 1;
          if (performance.now() < this.#turnUntil) {
            this.#drawPut();
          } else {
            this.#host.pin.sayWhere();
          }
        }
        const now = performance.now();
        this.holdWhileFilling(now);
        if ((put && frames < KEEP_FRAMES) || now < this.holdUntil) {
          step();
        }
      });
    };
    step();
  };

  constructor(host: KeptPlaceHost) {
    this.#host = host;
    this.cache = untrack(() => {
      // A pane with no saved sizes and no rows has `undefined` on both sides of
      // the first-row match, so the saved entry is checked on its own first.
      const saved = sizes.get(this.#host.session.instanceId);
      return saved !== undefined &&
        this.#host.rowBuild.built.rows.length > 0 &&
        saved.first === placeOf(this.#host.rowBuild.built.rows[0]) &&
        this.#host.rowBuild.built.rows.length >= saved.count
        ? saved.cache
        : undefined;
    });
    // Where the reader left this conversation (first-screen-fit.ts): the
    // server's copy where the server's markup is drawn, which its first
    // screen stands at, and this browser's own, the source, anywhere else.
    // None is the tail.
    this.landingFor = untrack(() => this.#host.session.instanceId);
    const kept =
      !browser || this.#host.fromServer
        ? keptPlaceOf(untrack(() => page.data.firstScreens?.[this.landingFor]))
        : placeKeptFor(this.landingFor);
    this.resume = kept ? { tail: false, ...kept } : null;
    this.standsAtTail = $state(this.resume === null);
    this.wordsAwaited = false;

    $effect.pre(() => {
      // The prop reads null while its owner tears this down.
      const session: SessionState | null = this.#host.session;
      if (session) {
        this.landingFor = session.instanceId;
      }
    });

    $effect.pre(() => {
      if (!this.#host.visible) {
        untrack(this.saveLanding);
      }
    });

    onDestroy(this.saveLanding);

    // The page put away: a reload tears it down without destroying
    // anything, and iOS closes a Home Screen app in the background with no
    // pagehide at all, so the page going hidden, which both pass through,
    // is the last moment it surely runs. A scroll the rest had not kept yet
    // was lost to a closed app, its launch landing where the reader had been
    // before it (2026-12-15).
    $effect(() => {
      const hidden = (): void => {
        if (document.hidden) {
          this.saveLanding();
        }
      };
      document.addEventListener("visibilitychange", hidden);
      return () => document.removeEventListener("visibilitychange", hidden);
    });

    $effect(() => {
      // The rows drawn are what moves the place, and whether this drawing
      // shifted them is said with them.
      const { shifted } = this.#host.rowDraw.presentation;
      // A change only in front is virtua's own `shift`, unless a landing's
      // place is still held: then it is put back after that change too.
      if (!shifted || performance.now() < this.holdUntil) {
        untrack(this.holdPlace);
      }
      return () => cancelAnimationFrame(this.keepFrame);
    });
  }
}
