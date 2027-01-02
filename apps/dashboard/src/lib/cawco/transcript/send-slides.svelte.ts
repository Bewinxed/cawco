/**
 * The scrolling transcript: the folded rows, virtualized. The live tail rides
 * as rows of its own (see `buildRowsFrom`), so streaming text, an open reasoning
 * block and the tool in flight all scroll with the conversation. Announces
 * genuine arrivals — and blocked-on-you — through a dedicated live region
 * beside the log, never through the virtualized container itself.
 */
import { untrack } from "svelte";
import type { VirtualizerHandle } from "virtua/svelte";
import {
  type FrameObserver,
  frameObserver,
} from "#lib/platform/frame-observer.js";
import { dur, ease, motionOk } from "#lib/platform/motion/curves.svelte.js";
import { goesWith, underWay } from "#lib/platform/motion/move-clock.js";
import { BLEED } from "#lib/platform/motion/rows.svelte.js";
import type { Handoff, Ticket } from "./arrivals.svelte";
import type { StackMove } from "./composer-stack.svelte";
import type { Fold, Row } from "./rows";
import { rowsBox } from "./rows-box";

/**
 * A SEND MOVES; NOTHING JUMPS. A send that goes between the rows waiting at
 * the end and its place in the conversation — read, or failed out of the
 * wait — is the same row the whole way (one key, one element), so it
 * slides there, and every row it trades places with slides aside (FLIP,
 * transform only): each is measured where it is drawn before the update,
 * and once the update is in it starts from there and travels home.
 *
 * A failed send its retry replaced folds shut where it stood (see
 * `leaving`), and the rows after it close up behind it — but the update
 * that takes it out also regroups them: the agent's turn under it joins the
 * turn above and loses its speaker line, a row's height gone in one frame.
 * So that update slides them too, on the fold's own timing: the rows after
 * the fold start where they were drawn and ride it up as one.
 *
 * Each row slides from where it was drawn to where it is drawn now, by its
 * bottom edge: a speaker line comes and goes at a row's top, so the words
 * under it hold still. Where it is drawn now can still change: a row the
 * update resized (a speaker line gained, a turn settling taller) is placed
 * by virtua once it has measured it — in the same frame, or on WebKit, when
 * a measurement slips past the frame, in the next — and every row under it
 * moves then. That move is carried into the slides still running
 * (`carrySlides`), so a slide starts where the row was and ends where it is,
 * whenever the list finishes placing it.
 */
export interface Box {
  /** Its list item's layout top and height, in the list. */
  height: number;
  /** How far the row is drawn off that top: a slide still in flight. */
  shift: number;
  top: number;
}

/** What the rows under a changing room stood on, and where they stand now, as one read found them (SendSlides `readFoot`). */
export interface FootRead {
  /** Each row and each box under the list, as it stands now, off any slide: where it is on the screen (`top`, `bottom`), where its foot is drawn (`drawn`), and its item's top in the list (`listed`, null for a box under the list). */
  readonly boxes: readonly {
    bottom: number;
    drawn: number;
    listed: number | null;
    node: HTMLElement;
    top: number;
  }[];
  /** Where the list's end stood on the screen before the room changed: a row drawn past it stood behind the card. */
  readonly end: number;
  /** Where each box's foot was drawn on the screen before the room changed; none for a box drawn nowhere then, or behind the card. */
  readonly feet: ReadonlyMap<HTMLElement, number>;
  /** The room's top on the screen now. */
  readonly room: number;
  /** The scroller on the screen. */
  readonly view: { readonly bottom: number; readonly top: number };
}

/** The name a slide's animation goes by, so a newer one can take it over. */
const SLIDE = "send-slide";
/** How long the card waits for the rows it uncovers to be drawn before it goes without them, and how long after it went its rows' old places are still where they were drawn, ms: past it the pin that comes is another change's. */
// @limit measured: the rows are drawn one to three frames after the card is put away, under 300ms at 4x CPU
const FOOT_NOTED_MS = 600;
export interface SendSlidesHost {
  readonly arrivals: {
    readonly tickets: Map<string, Ticket>;
    readonly watched: boolean;
  };
  /** The card over the foot was put away, and stands until `onuncovered`. */
  readonly cardLeaves: boolean;
  /** The composer's stack's move now, whose clock the rows coming down into a card's room ride. */
  readonly footMove: (() => StackMove | null) | undefined;
  readonly landed: boolean;
  readonly mounted: {
    readonly narrow: boolean;
    staged: number;
    stagedReady: boolean;
    readonly staging: boolean;
  };
  readonly onuncovered: (() => void) | undefined;
  /** How far what rises past the composer's rows (its stack) stands over the foot, px. */
  readonly parkedHeight: number;
  readonly pin: {
    readonly atBottom: boolean;
    /** The scroll offset the pin last wrote; null once a reader has scrolled. */
    readonly lastWrite: number | null;
    readonly list: VirtualizerHandle | undefined;
    readonly listing: HTMLElement | undefined;
    readonly parkedRoom: HTMLElement | undefined;
    readonly pinned: () => boolean;
    readonly pinNext: () => void;
    /** The room under the list as it is drawn, px (ScrollPin `roomHeight`). */
    readonly roomHeight: number;
    readonly scroller: HTMLElement | undefined;
    readonly viewHeight: number;
  };
  readonly rowBuild: {
    readonly frozenSettled: Row[];
  };
  readonly rowDraw: {
    readonly presentation: { readonly handed: ReadonlyMap<string, Handoff> };
    readonly renderedRows: Row[];
  };
  /** The row a reader away from the tail sees at the view's top, which the view is held by (ListWhole `seen`). */
  readonly whole: { readonly seen: { readonly row: HTMLElement } | null };
}

export class SendSlides {
  readonly #host: SendSlidesHost;

  /** The mounted rows as they stood before an update that moves a send. */
  beforeMove: Map<string, Box> | null = null;

  /**
   * The rows that stand still above each change in that update: the last row
   * before a send moved, and a replaced send starting its fold. The slide
   * starts under the first of them.
   */
  movedAfter = new Set<string>();

  /** The update folds a replaced send: its slides run on the fold's timing. */
  foldMove: boolean;

  /** Every mounted row's box in the list, by key. */
  measure(): Map<string, Box> {
    const boxes = new Map<string, Box>();
    if (!this.#host.pin.listing) {
      return boxes;
    }
    const origin = this.#host.pin.listing.getBoundingClientRect().top;
    for (const node of this.#host.pin.listing.querySelectorAll<HTMLElement>(
      "[data-row]"
    )) {
      const item = node.parentElement;
      if (item && node.dataset.row) {
        const box = item.getBoundingClientRect();
        boxes.set(node.dataset.row, {
          top: box.top - origin,
          height: box.height,
          shift: node.getBoundingClientRect().top - box.top - node.offsetTop,
        });
      }
    }
    return boxes;
  }

  /**
   * A live row that settled in that update, by the key of the row it became:
   * the same object on screen, so it moves from where the live row was drawn.
   */
  settledFrom = new Map<string, string>();

  /**
   * Whether this build moves a row that was already in the list — a send
   * between the wait and its place, a turn settling above a send still
   * waiting, anything put in before a row rather than after it — and if so,
   * every mounted row is measured where it stands. A build that only adds
   * rows at the end, or changes rows in place, moves nothing and measures
   * nothing.
   */
  noteMoves(
    prior: Row[],
    next: Row[],
    ended: Fold["ended"],
    settled: Row[]
  ): void {
    // The card leaving the foot moves every row already (`slideFoot`).
    if (this.#noted || this.#held || this.footWas) {
      return;
    }
    if (
      !untrack(
        () =>
          this.#host.landed && this.#host.arrivals.watched && motionOk.current
      )
    ) {
      return;
    }
    // Both begin with the same settled rows: those are in their places.
    let from =
      settled === this.#host.rowBuild.frozenSettled ? settled.length : 0;
    while (
      from < prior.length &&
      from < next.length &&
      prior[from].key === next[from].key
    ) {
      from += 1;
    }
    // Every row the last build drew is in its place, or every row it draws
    // now is: what follows is new or gone, and nothing moved. A streamed
    // word ends here, without a map of every row's place built for it.
    if (from === prior.length || from === next.length) {
      return;
    }
    const was = new Map(prior.map((row, index) => [row.key, index]));
    const moved = next
      .slice(from)
      .some((row, i) => (was.get(row.key) ?? from + i) !== from + i);
    // A change from the very first row is a different transcript, not a move.
    if (!moved || from === 0) {
      return;
    }
    this.beforeMove ??= this.measure();
    this.movedAfter.add(next[from - 1].key);
    if (ended?.into) {
      this.settledFrom.set(ended.into, ended.key);
    }
  }

  /**
   * A row starting its fold: the rows after it are measured where they
   * stand, before the update that regroups them is drawn.
   */
  noteFold(key: string): void {
    if (
      !untrack(
        () =>
          this.#host.landed && this.#host.arrivals.watched && motionOk.current
      )
    ) {
      return;
    }
    this.beforeMove ??= this.measure();
    this.movedAfter.add(key);
    this.foldMove = true;
  }

  /**
   * Every row under the change that was on screen before it, sliding from
   * where it was drawn. A row new to the list arrives by its own entrance; a
   * live row that settled moves from where the live row was; a row that was
   * not on screen before is not seen to move.
   *
   * Away from the tail the view is held by the row the reader sees at its
   * top (ListWhole `holdView`, KeptPlace `holdPlace`): whatever is put in
   * above it, that row stays where it is on the screen, so every row moves
   * on the screen by its own move in the list less that row's. Slid by its
   * move in the list alone, the row being read set out 328px up, the height
   * of a return's recap put in above it, and came back down.
   */
  slideMoves = (): void => {
    const boxes = this.beforeMove;
    const after = this.movedAfter;
    const settled = this.settledFrom;
    const timing = this.foldMove
      ? { duration: dur("--duration-slow"), easing: ease("--ease-out") }
      : { duration: dur("--duration-slow"), easing: ease("--ease-in-out") };
    this.beforeMove = null;
    this.movedAfter = new Set();
    this.settledFrom = new Map();
    this.foldMove = false;
    const drawn = this.#host.rowDraw.renderedRows;
    const start = drawn.findIndex((row) => after.has(row.key));
    const { listing } = this.#host.pin;
    if (!(boxes && listing) || start < 0) {
      return;
    }
    const origin = listing.getBoundingClientRect().top;
    const held = this.#heldBy(boxes, origin);
    // A row put in above that opens its own place from nothing (its arrival,
    // Row's `arrive`) moves every row under it as it opens: they slide by
    // whatever else moved them, never by its place too. Slid by it as well,
    // a send put in above the turn's indicator sent the indicator up over the
    // message before it for the frames the opening took to be measured. Its
    // place is the room virtua gave it — the next item's top less its own,
    // its size estimated until it is measured — not the row's own height.
    // Every row is read before any slide starts: a slide's first frame is a
    // style change, and a read behind it laid the page out again, once a row.
    const rows = drawn.slice(start + 1).flatMap((row) => {
      const node = listing.querySelector<HTMLElement>(
        `[data-row="${CSS.escape(row.key)}"]`
      );
      const item = node?.parentElement;
      return node && item
        ? [
            {
              row,
              node,
              now: item.getBoundingClientRect(),
              inset: node.offsetTop,
            },
          ]
        : [];
    });
    let opening = 0;
    let arrivedAt: number | null = null;
    for (const { row, node, now, inset } of rows) {
      const box = boxes.get(settled.get(row.key) ?? row.key);
      if (arrivedAt !== null) {
        opening += now.top - arrivedAt;
        arrivedAt = null;
      }
      if (box) {
        this.slide(
          node,
          { ...box, top: box.top + held },
          now.top - origin - opening,
          now.height,
          inset,
          timing,
          opening > 0
        );
      } else if (
        this.#host.arrivals.tickets.get(row.key)?.kind === "arrive" &&
        !this.#host.rowDraw.presentation.handed.has(row.key)
      ) {
        arrivedAt = now.top;
      }
    }
  };

  /** How far the row a reader away from the tail is held by moved in the list in that update, as it was drawn (`boxes`): 0 at the tail. */
  #heldBy(boxes: Map<string, Box>, origin: number): number {
    const row = this.#host.pin.atBottom ? null : this.#host.whole.seen?.row;
    const box = row?.dataset.row ? boxes.get(row.dataset.row) : undefined;
    const item = row?.isConnected ? row.parentElement : null;
    return box && item
      ? item.getBoundingClientRect().top - origin - box.top
      : 0;
  }

  /**
   * What the rows stood on before the room under them changed, until the
   * pin's next read sets them going (`readFoot`); null with nothing moving.
   * Read as the card over the foot was put away (`#uncover`): where each row
   * was drawn, by its foot on the screen, and where the list ended. Noted as
   * the composer's stack moved (`#noteRoom`): the room as it was drawn,
   * with nothing read.
   */
  footWas:
    | {
        at: number;
        end: number;
        feet: Map<HTMLElement, number>;
        kind: "drawn";
      }
    | { at: number; kind: "room"; pill: number; room: number }
    | null = null;

  /** The room under the list as the last update drew it (`roomHeight`), px: what a stack's move changes it from. */
  #roomDrawn = 0;

  /** The boxes that stand under the list, over the room kept for the card. */
  #under(): HTMLElement[] {
    return [
      ...(this.#host.pin.scroller?.querySelectorAll<HTMLElement>(
        ':scope > [data-slot="after-rows"], :scope > [data-slot="loose-stop"]'
      ) ?? []),
    ];
  }

  #rowNodes(): HTMLElement[] {
    return [
      ...(this.#host.pin.listing?.querySelectorAll<HTMLElement>("[data-row]") ??
        []),
    ];
  }

  /**
   * THE CARD GOES ONCE WHAT IT UNCOVERS IS DRAWN. Put away (the away note
   * over the composer), the card's room goes, and a row that arrived as it
   * went is drawn once virtua has measured it: in the same frame, or frames
   * later (WebKit, a slow phone). Let go at once, the card went down over a
   * list still finding its end: the rows jumped under it, the screen stood
   * empty, and they came down 75ms after the card had gone. So the screen is
   * held as it stands, card and all, while the tail is built under it,
   * unseen (`#hold`), and the card, the rows and the question under them set
   * out in one frame (`#uncover`).
   *
   * What is drawn as the card goes, by its rows and the list's height,
   * before the update that takes it. A reader at the tail alone: the rows
   * of any other stand where they are (ScrollPin `heldRoom`). The height is
   * the one virtua wrote on its box and the listing's paddings, as set: no
   * layout is asked for in the build this runs in, which has not drawn yet.
   */
  noteFoot(): void {
    const { listing, parkedRoom, pinned } = this.#host.pin;
    this.#noted = null;
    const rows = rowsBox(listing);
    if (!(
      listing &&
      parkedRoom &&
      rows &&
      untrack(
        () =>
          this.#host.landed &&
          this.#host.arrivals.watched &&
          motionOk.current &&
          pinned()
      )
    )) {
      return;
    }
    const px = (length: string): number => Number.parseFloat(length) || 0;
    this.#noted = {
      height:
        px(rows.style.height) +
        px(listing.style.paddingTop) +
        px(listing.style.paddingBottom),
      rows: new Set(this.#rowNodes()),
    };
  }

  /** What was drawn as the card went (`noteFoot`), until it is answered for. */
  #noted: { height: number; rows: Set<HTMLElement> } | null = null;

  /** The screen held while the rows the card uncovers are built. */
  #held: { rows: Set<HTMLElement>; since: number } | null = null;

  /** The view stands still under a card about to go: nothing pins it. */
  get holding(): boolean {
    return this.#held !== null;
  }

  /** Rows wait to ride a change of the room under the list (`footWas`). */
  get riding(): boolean {
    return this.footWas !== null;
  }

  /**
   * The list stands as tall as it was, cut at its old end: what comes in
   * past it is laid out and measured, moves nothing under the list and is
   * not seen.
   */
  #hold(): void {
    const noted = this.#noted;
    const { listing } = this.#host.pin;
    this.#noted = null;
    if (!(noted && listing)) {
      this.#host.onuncovered?.();
      return;
    }
    listing.style.height = `${noted.height}px`;
    listing.style.overflowY = "clip";
    this.#held = { rows: noted.rows, since: performance.now() };
    this.#lookNext();
  }

  /**
   * THE HOLD LOOKS ON THE FRAME'S OWN LAYOUT. Each frame it is held, the
   * hold reads what the frame has drawn in the frame's delivery, where the
   * layout is done and a read costs nothing (`#look`), and acts on it in the
   * next frame's callbacks, before that frame is laid out (`#act`): the rows
   * the card uncovers come down in the frame they set out in, and the pin
   * follows them on its layout. Read in those callbacks instead, ahead of
   * the frame's own style pass, the look brought up to date whatever the
   * tasks before them had written (2.4-2.8ms of style at 4x CPU, the away
   * note put away at 1440). Read in the delivery and acted on there, what it
   * let go of (the card, the room under the list) was laid out after the
   * delivery, where no read of the frame is left: the rows would have set
   * out from a layout read again ahead of the paint.
   */
  #holdFrames: FrameObserver | null = null;

  /** What the hold's last look found (`#look`), until it is acted on (`#act`). */
  #looked: {
    /** Arrivals behind the card, to land unseen. */
    arriving: Animation[];
    /** What the card uncovers, read as it was drawn; null with its reader away from the tail, who is held nothing. */
    drawn: { end: number; feet: Map<HTMLElement, number> } | null;
    /** How many rows from the end a view needs drawn, when some are not yet. */
    need: number;
    /** The hold waits on: arrivals to land, or rows to draw. */
    waits: boolean;
  } | null = null;

  /** The hold's look, asked for in the delivery of the frame about to be drawn, or of the next once this one's has passed. */
  #lookNext(): void {
    this.#holdFrames ??= frameObserver(() => this.#act(), {
      read: () => this.#look(),
    });
    if (!this.#holdFrames.readInFrame()) {
      this.#holdFrames.readNext();
    }
  }

  /** The hold's look at the frame, reading only: whether it waits on, and if it does not, what the card uncovers as drawn. */
  #look(): void {
    const held = this.#held;
    if (!held) {
      return;
    }
    const pinned = this.#host.pin.pinned();
    const clear = this.#clear();
    const waits = pinned && performance.now() - held.since < FOOT_NOTED_MS;
    const arriving = waits && clear !== null ? this.#arrivingUnseen(clear) : [];
    const need = waits && arriving.length === 0 ? this.#tailShort() : 0;
    const goes = !waits || (arriving.length === 0 && need === 0);
    this.#looked = {
      arriving,
      drawn:
        goes && clear !== null && pinned
          ? { end: clear, feet: this.#feetOf(held.rows, clear) }
          : null,
      need,
      waits: !goes,
    };
    this.#holdFrames?.request();
  }

  /** The hold acts on its look, in the frame's callbacks: the card goes, or the arrivals land unseen and the rows still to draw are asked for, and it looks again. */
  #act(): void {
    const looked = this.#looked;
    this.#looked = null;
    if (!(looked && this.#held)) {
      return;
    }
    if (!looked.waits) {
      this.#uncover(looked.drawn);
      return;
    }
    for (const run of looked.arriving) {
      run.finish();
    }
    if (this.#host.mounted.staged < looked.need) {
      this.#host.mounted.staged = looked.need;
    }
    this.#lookNext();
  }

  /** The hold let go, its card gone or standing again: the list is as tall as its rows. */
  #release(): void {
    const { listing } = this.#host.pin;
    this.#held = null;
    this.#looked = null;
    if (listing) {
      listing.style.height = "";
      listing.style.overflowY = "";
    }
  }

  /**
   * Where the list's end stands at the tail, clear of the card, on the
   * screen: a row drawn past it is behind the card. Null with no list.
   */
  #clear(): number | null {
    const { parkedRoom, scroller } = this.#host.pin;
    if (!(parkedRoom && scroller)) {
      return null;
    }
    const { top } = parkedRoom.getBoundingClientRect();
    const past = scroller.scrollHeight - scroller.clientHeight;
    return Math.min(top, top + scroller.scrollTop - past);
  }

  /**
   * A row arriving behind the card lands there: nobody sees its entrance,
   * and played on as the card went, its place stood bare under the rows
   * coming down until it had opened and faded in. The entrances still
   * running on rows drawn past the list's end (`clear`), as the frame drew
   * them.
   */
  #arrivingUnseen(clear: number): Animation[] {
    return this.#rowNodes()
      .filter((node) => node.getBoundingClientRect().bottom > clear + 1)
      .flatMap((node) => node.getAnimations({ subtree: true }))
      .filter(
        (run) =>
          run.playState === "running" &&
          Number.isFinite(Number(run.effect?.getComputedTiming().endTime))
      );
  }

  /**
   * The rows that fill a view from the list's end are drawn, each at its
   * measured size (virtua hides one it has not measured): 0, or how many
   * rows from the end the view needs, for those not mounted yet to be asked
   * for (MountedRows `staged`).
   */
  #tailShort(): number {
    const { list, listing, viewHeight } = this.#host.pin;
    const rows = this.#host.rowDraw.renderedRows;
    if (!(list && listing)) {
      return 0;
    }
    let need = 0;
    for (let height = 0; need < rows.length && height < viewHeight; need += 1) {
      height += list.getItemSize(rows.length - 1 - need);
    }
    const drawn = rows.slice(rows.length - need).every((row) => {
      const item = listing.querySelector<HTMLElement>(
        `[data-row="${CSS.escape(row.key)}"]`
      )?.parentElement;
      return !!item && item.style.visibility !== "hidden";
    });
    return drawn ? 0 : need;
  }

  /** Where each of `rows`, and each box under the list, is drawn by its foot, of those standing clear of the card (above `end`). */
  #feetOf(rows: Set<HTMLElement>, end: number): Map<HTMLElement, number> {
    const feet = new Map<HTMLElement, number>();
    for (const node of [...rows, ...this.#under()]) {
      const foot = node.isConnected
        ? node.getBoundingClientRect().bottom
        : Number.POSITIVE_INFINITY;
      if (foot <= end + 1) {
        feet.set(node, foot);
      }
    }
    return feet;
  }

  /**
   * THE ROWS RIDE THE STACK. The composer's stack changing the room it
   * stands in over the foot (a card rising out of the pill, the next one
   * taking the front at its own height, one brought forward) moves the
   * tail at a reader's end by as much: read where each row is drawn before
   * the room changes, they travel to where they stand after it on the
   * stack's own move (`slideFoot`), and never jump ahead of the card. Only
   * while the stack moves on its own clock, so find's places, or a
   * keyboard's fall the stack rides, move the rows as they did. A card put away is noted at its own act
   * (`#uncover`).
   *
   * Nothing is read here: this runs in the flush that has written the
   * stack's new cards, and a read laid the whole of it out ahead of the
   * frame (18ms at 4x CPU, a card arriving). The room as it was drawn is
   * noted, and the rows are read once, on the frame's own layout, by the pin
   * that follows the room (`readFoot`).
   */
  #noteRoom(): void {
    if (this.footWas || this.#held || this.#noted) {
      return;
    }
    const move = this.#host.footMove?.();
    if (!(move?.own && move.ms > 0 && underWay(move.clock))) {
      return;
    }
    if (
      !untrack(
        () =>
          this.#host.landed &&
          this.#host.arrivals.watched &&
          motionOk.current &&
          this.#host.pin.pinned()
      )
    ) {
      return;
    }
    this.footWas = {
      at: performance.now(),
      kind: "room",
      pill: move.pill,
      room: this.#roomDrawn,
    };
  }

  /**
   * The card goes and the rows set out from where the hold's last look saw
   * each drawn (`drawn`; null when it read nothing, its reader not at the
   * tail), and the update that takes the card and its room puts the view at
   * the tail before the frame is painted (`slideFoot`, from the pin). A row
   * drawn past the place the tail kept clear of the card stood behind it,
   * and is not seen to move from there.
   */
  #uncover(
    drawn: { end: number; feet: Map<HTMLElement, number> } | null
  ): void {
    const { mounted } = this.#host;
    if (drawn) {
      this.footWas = { at: performance.now(), ...drawn, kind: "drawn" };
      // The rows it lands among are built: the pin lands at once, however
      // far (ScrollPin `pinBottom`).
      mounted.stagedReady = true;
    }
    this.#release();
    this.#host.onuncovered?.();
    this.#host.pin.pinNext();
    requestAnimationFrame(() =>
      setTimeout(() => {
        mounted.stagedReady = false;
        // A far landing lets its built rows go itself (`catchUpRest`).
        if (!(mounted.staging || mounted.narrow)) {
          mounted.staged = 0;
        }
      })
    );
  }

  /**
   * THE ROWS GO WITH THE ROOM A CARD LEAVES OR TAKES. The pin has put the
   * tail at the foot the stack now stands on: each row starts where it was
   * drawn and travels to where it stands now, the card going down into the
   * pill (or rising out of it) with the last of them on the composer's
   * stack's own clock (`footMove`): its length, its curve and its start, so
   * the rows' foot and the stack's top go as one edge. A row drawn nowhere before (one
   * that arrived behind the card) comes out from under the row above it as
   * that one moves, cut at that row's foot, travelling with the row under
   * it, or with the list's end. One flight per row, on the
   * compositor, and what moves them again before they land is carried into
   * it (`carrySlides`).
   *
   * Set going from what the pin read before it wrote (`readFoot`): `scrolled`
   * is how far its write moved the view since, which moves every row on the
   * screen and none in the list. Read again here, behind the pin's write,
   * the rows laid the page out a second time; read between one row's flight
   * and the next, a time each.
   */
  slideFoot(read: FootRead | null, scrolled: number): void {
    if (!(read && this.footWas)) {
      return;
    }
    // From the list's end up: a row drawn nowhere before goes with the one
    // under it. The end where it was: the card's room is not given back yet.
    let under = read.end - (read.room - scrolled);
    if (Math.abs(under) <= 0.5) {
      return;
    }
    this.footWas = null;
    const { timing, clock } = this.#footTiming();
    const first = this.#host.rowDraw.renderedRows[0]?.key;
    const front = first === undefined ? 0 : (this.offsetOf(first) ?? 0);
    const moves = read.boxes
      .toReversed()
      .map((box) => {
        const known = read.feet.get(box.node);
        const now = { bottom: box.bottom - scrolled, top: box.top - scrolled };
        under = known === undefined ? under : known - now.bottom;
        return { ...box, known, now, by: under };
      })
      .toReversed();
    for (const [index, { node, listed, known, now, by }] of moves.entries()) {
      const seen =
        Math.min(now.top, now.top + by) < read.view.bottom &&
        Math.max(now.bottom, now.bottom + by) > read.view.top;
      if (Math.abs(by) <= 0.5 || !seen) {
        continue;
      }
      if (listed !== null && first !== undefined) {
        this.slidFrom.set(node, { first, front, top: listed });
      }
      const above = moves[index - 1]?.by ?? by;
      this.#travel(
        node,
        by,
        known === undefined ? Math.max(0, above - by) : 0,
        timing,
        clock
      );
    }
  }

  /**
   * THE ROWS ARE READ ONCE, ON THE FRAME'S LAYOUT. While rows wait to ride a
   * change of the room under them (`footWas`), the pin reads them before it
   * writes (ScrollPin `pinBottom`), in the frame observer's delivery, where
   * the frame has just laid the page out and a read costs nothing: where
   * each row and each box under the list stands, off any slide it is on,
   * and where the room and the view are. Null, reading nothing, with
   * nothing waiting: the pin runs on every frame a reply streams.
   *
   * A room the composer's stack changed was read nowhere before it changed
   * (`#noteRoom`): where things stood then is worked out from now. A room
   * that grew moved nothing on the screen; the list's end was its top less
   * the scroll's range the growth added. A room that shrinks is held as it
   * was drawn until this read (ScrollPin `#rideHeld`), so nothing has moved
   * under it either, and the pin moves the view itself.
   */
  readFoot(): FootRead | null {
    const was = this.footWas;
    const { lastWrite, listing, parkedRoom, scroller } = this.#host.pin;
    if (!(was && listing && parkedRoom && scroller)) {
      return null;
    }
    if (performance.now() - was.at > FOOT_NOTED_MS) {
      this.footWas = null;
      return null;
    }
    const room = parkedRoom.getBoundingClientRect();
    const view = scroller.getBoundingClientRect();
    const origin = listing.getBoundingClientRect().top;
    const boxes = [...this.#rowNodes(), ...this.#under()].map((node) => {
      const drawn = node.getBoundingClientRect();
      const item = node.dataset.row === undefined ? null : node.parentElement;
      const placed = item?.getBoundingClientRect().top;
      // Off any slide it is on: a row's place is its item's.
      const shift =
        placed !== undefined && this.sliding > 0
          ? drawn.top - placed - node.offsetTop
          : 0;
      return {
        bottom: drawn.bottom - shift,
        drawn: drawn.bottom,
        listed: placed === undefined ? null : placed - origin,
        node,
        top: drawn.top - shift,
      };
    });
    if (was.kind === "drawn") {
      return { boxes, end: was.end, feet: was.feet, room: room.top, view };
    }
    // What the change added to the scroll's range: the room's own, and the
    // pill's, which stands under it.
    const grown = room.height - was.room + was.pill;
    const end = Math.min(
      room.top,
      room.top +
        scroller.scrollTop -
        (scroller.scrollHeight - scroller.clientHeight - grown)
    );
    // How far the browser has moved every row since the pin's last write, the
    // scroll's range having lost that much under a view at its end (the pill
    // giving back a row as its card rises).
    const clamped = Math.max(0, (lastWrite ?? 0) - scroller.scrollTop);
    const feet = new Map<HTMLElement, number>();
    for (const box of boxes) {
      // One on its way already is seen where it was drawn, past the end too:
      // taken for one that stood behind the card, it lost the way it had left
      // as the card's height was read again in its rise.
      if (this.#slides.get(box.node)?.size) {
        feet.set(box.node, box.drawn - clamped);
      } else if (box.drawn <= end + 1) {
        feet.set(box.node, box.drawn);
      }
    }
    return { boxes, end, feet, room: room.top, view };
  }

  /** The rows' slide down into a card's room: on the composer's stack's move while it runs, else a fold's length. */
  #footTiming(): { clock: Animation | null; timing: KeyframeAnimationOptions } {
    const move = this.#host.footMove?.();
    if (move && move.ms > 0 && underWay(move.clock)) {
      return {
        clock: move.clock,
        timing: { duration: move.ms, easing: move.easing },
      };
    }
    return {
      clock: null,
      timing: {
        duration: dur("--duration-slow"),
        easing: ease("--ease-in-out"),
      },
    };
  }

  /**
   * Where each sliding row's list item stood, in the list, when its slide
   * last took its place: what a later placing of the row is measured from.
   * With it, the row that was first in the list then (`first`) and where
   * virtua had it (`front`): rows virtua puts in front since move every row
   * down the list by their height, and its own `shift` scroll moves the view
   * with them, so nothing moves on screen. Counted as a move, a page landing
   * in front carried a sliding row up over the rows above it by the page's
   * height (165px, the turn's indicator over a quick call's row, for the
   * rest of its slide).
   */
  readonly slidFrom = new WeakMap<
    HTMLElement,
    { first: string; front: number; top: number }
  >();

  /** Where virtua has the row `key` in the list, by its sizes; null when it is not in the list. */
  offsetOf(key: string): number | null {
    const index = this.#host.rowDraw.renderedRows.findIndex(
      (row) => row.key === key
    );
    return index < 0 || !this.#host.pin.list
      ? null
      : this.#host.pin.list.getItemOffset(index);
  }

  /**
   * How many slide animations are running. The list is re-placed on every
   * row it measures — each row a scroll mounts — and with nothing sliding
   * there is nothing to carry: `carrySlides` reads no layout then.
   */
  sliding = 0;

  /**
   * The slides running on each row, as they were started. Asked of the row
   * instead (`getAnimations`), each ask brought the page's style up to date
   * behind the flight started on the row before it, a style pass a row.
   */
  readonly #slides = new WeakMap<Element, Set<Animation>>();

  /** A slide on `node`, counted for as long as it runs; on `clock`, started where it started, so the two stand at one point of one curve. */
  startSlide(
    node: HTMLElement,
    keyframes: Keyframe[],
    options: KeyframeAnimationOptions,
    clock: Animation | null = null
  ): void {
    // CSS can't: it slides between places read off the page, on the clock of what moved them.
    const run = node.animate(keyframes, { id: SLIDE, ...options });
    const runs = this.#slides.get(node) ?? new Set();
    runs.add(run);
    this.#slides.set(node, runs);
    this.sliding += 1;
    const settled = () => {
      this.sliding -= 1;
      runs.delete(run);
    };
    if (clock) {
      goesWith(run, clock);
    }
    run.finished.then(() => {
      settled();
      run.cancel();
    }, settled);
  }

  /**
   * One row sliding from `box`, where it was drawn, to its item's place now
   * (`top`, drawn `height` tall, the row `inset` into its item: its
   * `offsetTop`, read with them), by its bottom edge — or by its top edge
   * (`byTop`), for a row an arrival above is pushing down: its top is what
   * moves, and a change of its own height belongs below it. Slid by the
   * bottom edge, the turn's indicator grew 5px at its top as a send arrived
   * above it and stood that far over the send for a frame.
   */
  slide(
    node: HTMLElement,
    box: Box,
    top: number,
    height: number,
    inset: number,
    timing: KeyframeAnimationOptions,
    byTop = false
  ): void {
    const delta = byTop
      ? box.top + box.shift - top
      : box.top + box.shift + box.height - (top + height);
    if (Math.abs(delta) <= 0.5) {
      return;
    }
    const first = this.#host.rowDraw.renderedRows[0]?.key;
    if (first !== undefined) {
      this.slidFrom.set(node, { first, front: this.offsetOf(first) ?? 0, top });
    }
    // A row that gained a speaker line starts with it above where the row
    // began — over the row above. It is cut off there and opens as the row
    // travels. The sides and bottom stay open as far as a well bleeds past
    // its box (motion/rows `BLEED`): the row slides on a layer as large as
    // its clip.
    const gained = byTop ? 0 : Math.max(0, height - box.height - inset);
    this.#travel(node, delta, gained, timing);
  }

  /** `node` sets out from `delta` px off its place, `gained` px of its top cut and opening as it travels; on `clock`, from its start. */
  #travel(
    node: HTMLElement,
    delta: number,
    gained: number,
    timing: KeyframeAnimationOptions,
    clock: Animation | null = null
  ): void {
    for (const running of [...(this.#slides.get(node) ?? [])]) {
      running.cancel();
    }
    // The cut is a slide of its own on the travel's timing: an effect that
    // cuts and moves dies with its renderer once carrySlides' move displaces
    // it (house/no-clip-with-move).
    this.startSlide(
      node,
      [{ translate: `0 ${delta}px` }, { translate: "0 0" }],
      timing,
      clock
    );
    if (gained <= 0) {
      return;
    }
    const open = `${-BLEED}px`;
    this.startSlide(
      node,
      [
        { clipPath: `inset(${gained}px ${open} ${open})` },
        { clipPath: `inset(0px ${open} ${open})` },
      ],
      timing,
      clock
    );
  }

  /**
   * The transcript moved its rows under a slide: virtua placed them again
   * (it measured some), or the pin scrolled the list by `scrolled`; rows
   * put in front since (`slidFrom`'s `front`) moved nothing on screen. A slide
   * is a path on the screen like a flight, so every row still sliding whose
   * place on screen moved is put back where it was drawn and taken to its new
   * place over the rest of its slide, on the slide's own curve. The reader's
   * own scrolling is not carried: it moves the list, slides and all.
   */
  carrySlides(scrolled: number): void {
    const { listing } = this.#host.pin;
    if (this.sliding === 0 || !listing) {
      return;
    }
    // Every row is read before any is carried: a carry's first frame is a
    // style change, and a read behind it laid the page out again.
    const origin = listing.getBoundingClientRect().top;
    const carried = [
      ...listing.querySelectorAll<HTMLElement>("[data-row]"),
    ].flatMap((node) => {
      const was = this.slidFrom.get(node);
      const item = node.parentElement;
      const slides = [...(this.#slides.get(node) ?? [])].filter(
        (each) => each.playState === "running" || each.playState === "paused"
      );
      if (was === undefined || !item || slides.length === 0) {
        this.slidFrom.delete(node);
        return [];
      }
      const top = item.getBoundingClientRect().top - origin;
      const front = this.offsetOf(was.first) ?? was.front;
      const moved = top - was.top - (front - was.front) - scrolled;
      return Math.abs(moved) <= 0.5
        ? []
        : [{ first: was.first, front, moved, node, slides, top }];
    });
    for (const { first, front, moved, node, slides, top } of carried) {
      this.slidFrom.set(node, { first, front, top });
      const timing = slides[0].effect?.getComputedTiming();
      const remaining = Math.max(
        ...slides.map(
          (each) =>
            Number(each.effect?.getComputedTiming().duration) -
            Number(each.currentTime)
        )
      );
      this.startSlide(
        node,
        [{ translate: `0 ${-moved}px` }, { translate: "0 0" }],
        {
          duration: remaining,
          easing: timing?.easing,
          composite: "add",
        },
        // Still held with the stack's move: it sets out with it.
        slides.some((each) => each.playState === "paused")
          ? this.#footTiming().clock
          : null
      );
    }
  }

  constructor(host: SendSlidesHost) {
    this.#host = host;
    this.foldMove = false;

    // The stack's room changing, before the update that draws it: what it
    // was drawn at is noted, and nothing read.
    let room = untrack(() => host.parkedHeight);
    $effect.pre(() => {
      const now = host.parkedHeight;
      if (now !== room) {
        room = now;
        untrack(() => this.#noteRoom());
      }
    });
    // Once it is drawn, the pin is asked for on the layout of the frame that
    // lays it out, which reads the rows before it writes (`readFoot`). A
    // room that shrinks is held as it was drawn, and asked for, by the pin
    // (ScrollPin `#rideHeld`).
    $effect(() => {
      this.#roomDrawn = host.pin.roomHeight;
      untrack(() => {
        if (this.footWas) {
          host.pin.pinNext();
        }
      });
    });

    // After the update that brought the rows the card uncovers, before it
    // is painted.
    $effect(() => {
      const leaves = host.cardLeaves;
      untrack(() => {
        if (leaves) {
          this.#hold();
        } else {
          this.#release();
        }
      });
    });
    $effect(() => () => {
      this.#release();
      this.#holdFrames?.disconnect();
    });
  }
}
