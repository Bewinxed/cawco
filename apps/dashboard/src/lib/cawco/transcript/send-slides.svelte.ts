/**
 * The scrolling transcript: the folded rows, virtualized. The live tail rides
 * as rows of its own (see `buildRowsFrom`), so streaming text, an open reasoning
 * block and the tool in flight all scroll with the conversation. Announces
 * genuine arrivals — and blocked-on-you — through a dedicated live region
 * beside the log, never through the virtualized container itself.
 */
import { untrack } from "svelte";
import type { VirtualizerHandle } from "virtua/svelte";
import { dur, ease, motionOk } from "#lib/platform/motion/curves.svelte.js";
import { BLEED } from "#lib/platform/motion/rows.svelte.js";
import { track } from "#lib/platform/track.js";
import type { Handoff, Ticket } from "./arrivals.svelte";
import type { StackMove } from "./composer-stack.svelte";
import type { Fold, Row } from "./rows";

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
    readonly list: VirtualizerHandle | undefined;
    readonly listing: HTMLElement | undefined;
    readonly parkedRoom: HTMLElement | undefined;
    readonly pinned: () => boolean;
    readonly pinNext: () => void;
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
    if (!(boxes && this.#host.pin.listing) || start < 0) {
      return;
    }
    const origin = this.#host.pin.listing.getBoundingClientRect().top;
    const held = this.#heldBy(boxes, origin);
    // A row put in above that opens its own place from nothing (its arrival,
    // Row's `arrive`) moves every row under it as it opens: they slide by
    // whatever else moved them, never by its place too. Slid by it as well,
    // a send put in above the turn's indicator sent the indicator up over the
    // message before it for the frames the opening took to be measured. Its
    // place is the room virtua gave it — the next item's top less its own,
    // its size estimated until it is measured — not the row's own height.
    let opening = 0;
    let arrivedAt: number | null = null;
    for (const row of drawn.slice(start + 1)) {
      const box = boxes.get(settled.get(row.key) ?? row.key);
      const node = this.#host.pin.listing.querySelector<HTMLElement>(
        `[data-row="${CSS.escape(row.key)}"]`
      );
      const item = node?.parentElement;
      if (!(node && item)) {
        continue;
      }
      const now = item.getBoundingClientRect();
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
   * Where each row was drawn, by its foot on the screen, and where the list
   * ended, as the card over the transcript's foot left; null with none
   * leaving.
   */
  footWas: {
    at: number;
    end: number;
    feet: Map<HTMLElement, number>;
  } | null = null;

  /** The boxes that stand under the list, over the room kept for the card. */
  #under(): HTMLElement[] {
    return [
      ...(this.#host.pin.scroller?.querySelectorAll<HTMLElement>(
        ':scope > [data-slot="after-rows"], :scope > [data-slot="loose-stop"]'
      ) ?? []),
    ];
  }

  /** Where `node` stands, off any slide it is on. */
  #standing(node: HTMLElement): { bottom: number; top: number } {
    const { bottom, top } = node.getBoundingClientRect();
    const item = this.sliding > 0 ? node.parentElement : null;
    const shift =
      item && node.dataset.row !== undefined
        ? top - item.getBoundingClientRect().top - node.offsetTop
        : 0;
    return { bottom: bottom - shift, top: top - shift };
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
   * What is drawn as the card goes, by its rows and the list's height, read
   * before the update that takes it. A reader at the tail alone: the rows
   * of any other stand where they are (ScrollPin `heldRoom`).
   */
  noteFoot(): void {
    const { listing, parkedRoom, pinned } = this.#host.pin;
    this.#noted = null;
    if (!(
      listing &&
      parkedRoom &&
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
    this.#noted = {
      height: listing.getBoundingClientRect().height,
      rows: new Set(this.#rowNodes()),
    };
  }

  /** What was drawn as the card went (`noteFoot`), until it is answered for. */
  #noted: { height: number; rows: Set<HTMLElement> } | null = null;

  /** The screen held while the rows the card uncovers are built. */
  #held: { frame: number; rows: Set<HTMLElement>; since: number } | null = null;

  /** The view stands still under a card about to go: nothing pins it. */
  get holding(): boolean {
    return this.#held !== null;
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
    const wait = (): number =>
      requestAnimationFrame(() => {
        const held = this.#held;
        if (!held) {
          return;
        }
        if (
          this.#host.pin.pinned() &&
          performance.now() - held.since < FOOT_NOTED_MS &&
          (this.#landUnseen() || !this.#tailDrawn())
        ) {
          held.frame = wait();
          return;
        }
        this.#uncover(held.rows);
      });
    this.#held = {
      frame: wait(),
      rows: noted.rows,
      since: performance.now(),
    };
  }

  /** The hold let go, its card gone or standing again: the list is as tall as its rows. */
  #release(): void {
    const { listing } = this.#host.pin;
    if (this.#held) {
      cancelAnimationFrame(this.#held.frame);
      this.#held = null;
    }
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
   * coming down until it had opened and faded in. Answers whether one did:
   * it is measured in the frame about to be drawn.
   */
  #landUnseen(): boolean {
    const clear = this.#clear();
    if (clear === null) {
      return false;
    }
    const arriving = this.#rowNodes()
      .filter((node) => node.getBoundingClientRect().bottom > clear + 1)
      .flatMap((node) => node.getAnimations({ subtree: true }))
      .filter(
        (run) =>
          run.playState === "running" &&
          Number.isFinite(Number(run.effect?.getComputedTiming().endTime))
      );
    for (const run of arriving) {
      run.finish();
    }
    return arriving.length > 0;
  }

  /**
   * The rows that fill a view from the list's end are drawn, each at its
   * measured size (virtua hides one it has not measured); those not mounted
   * yet are asked for (MountedRows `staged`).
   */
  #tailDrawn(): boolean {
    const { list, listing, viewHeight } = this.#host.pin;
    const rows = this.#host.rowDraw.renderedRows;
    if (!(list && listing)) {
      return true;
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
    if (!drawn && this.#host.mounted.staged < need) {
      this.#host.mounted.staged = need;
    }
    return drawn;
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
   */
  #noteRoom(): void {
    if (this.footWas || this.#held || this.#noted) {
      return;
    }
    const move = this.#host.footMove?.();
    if (!(
      move?.own &&
      move.ms > 0 &&
      (move.clock.pending || move.clock.playState === "running")
    )) {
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
    const end = this.#clear();
    if (end === null) {
      return;
    }
    const feet = new Map<HTMLElement, number>();
    for (const node of [...this.#rowNodes(), ...this.#under()]) {
      const foot = node.getBoundingClientRect().bottom;
      if (foot <= end + 1) {
        feet.set(node, foot);
      }
    }
    this.footWas = { at: performance.now(), end, feet };
  }

  /**
   * The card goes and the rows set out: each is read where it is drawn, and
   * the update that takes the card and its room puts the view at the tail
   * before the frame is painted (`slideFoot`, from the pin). A row drawn
   * past the place the tail kept clear of the card stood behind it, and is
   * not seen to move from there.
   */
  #uncover(rows: Set<HTMLElement>): void {
    const { mounted } = this.#host;
    const end = this.#clear();
    if (end !== null && this.#host.pin.pinned()) {
      const feet = new Map<HTMLElement, number>();
      for (const node of [...rows, ...this.#under()]) {
        const foot = node.isConnected
          ? node.getBoundingClientRect().bottom
          : Number.POSITIVE_INFINITY;
        if (foot <= end + 1) {
          feet.set(node, foot);
        }
      }
      this.footWas = { at: performance.now(), end, feet };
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
   */
  slideFoot(): void {
    const was = this.footWas;
    const { listing, parkedRoom, scroller } = this.#host.pin;
    if (!(was && listing && parkedRoom && scroller)) {
      return;
    }
    if (performance.now() - was.at > FOOT_NOTED_MS) {
      this.footWas = null;
      return;
    }
    // From the list's end up: a row drawn nowhere before goes with the one
    // under it. The end where it was: the card's room is not given back yet.
    let under = was.end - parkedRoom.getBoundingClientRect().top;
    if (Math.abs(under) <= 0.5) {
      return;
    }
    this.footWas = null;
    const { timing, clock } = this.#footTiming();
    const view = scroller.getBoundingClientRect();
    const origin = listing.getBoundingClientRect().top;
    const first = this.#host.rowDraw.renderedRows[0]?.key;
    const front = first === undefined ? 0 : (this.offsetOf(first) ?? 0);
    const boxes = [...this.#rowNodes(), ...this.#under()].map((node) => ({
      node,
      item: node.dataset.row === undefined ? null : node.parentElement,
      known: was.feet.get(node),
      now: this.#standing(node),
    }));
    const moves = boxes
      .toReversed()
      .map((box) => {
        under = box.known === undefined ? under : box.known - box.now.bottom;
        return { ...box, by: under };
      })
      .toReversed();
    for (const [index, { node, item, known, now, by }] of moves.entries()) {
      const seen =
        Math.min(now.top, now.top + by) < view.bottom &&
        Math.max(now.bottom, now.bottom + by) > view.top;
      if (Math.abs(by) <= 0.5 || !seen) {
        continue;
      }
      if (item && first !== undefined) {
        this.slidFrom.set(node, {
          first,
          front,
          top: item.getBoundingClientRect().top - origin,
        });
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

  /** The rows' slide down into a card's room: on the composer's stack's move while it runs, else a fold's length. */
  #footTiming(): { clock: Animation | null; timing: KeyframeAnimationOptions } {
    const move = this.#host.footMove?.();
    if (
      move &&
      move.ms > 0 &&
      (move.clock.pending || move.clock.playState === "running")
    ) {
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

  /** A slide on `node`, counted for as long as it runs; on `clock`, started where it started, so the two stand at one point of one curve. */
  startSlide(
    node: HTMLElement,
    keyframes: Keyframe[],
    options: KeyframeAnimationOptions,
    clock: Animation | null = null
  ): void {
    this.sliding += 1;
    const settled = () => {
      this.sliding -= 1;
    };
    const run = node.animate(keyframes, { id: SLIDE, ...options });
    if (clock) {
      clock.ready.then(
        () => {
          if (run.playState !== "finished" && clock.startTime !== null) {
            run.startTime = clock.startTime;
          }
        },
        () => undefined
      );
    }
    run.finished.then(settled, settled);
  }

  /**
   * One row sliding from `box`, where it was drawn, to its item's place now
   * (`top`, drawn `height` tall), by its bottom edge — or by its top edge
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
    const gained = byTop
      ? 0
      : Math.max(0, height - box.height - node.offsetTop);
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
    for (const running of node.getAnimations()) {
      if (running.id === SLIDE) {
        running.cancel();
      }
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
    if (this.sliding === 0 || !this.#host.pin.listing) {
      return;
    }
    const origin = this.#host.pin.listing.getBoundingClientRect().top;
    for (const node of this.#host.pin.listing.querySelectorAll<HTMLElement>(
      "[data-row]"
    )) {
      const was = this.slidFrom.get(node);
      const item = node.parentElement;
      const slides = node
        .getAnimations()
        .filter((each) => each.id === SLIDE && each.playState === "running");
      if (was === undefined || !item || slides.length === 0) {
        this.slidFrom.delete(node);
        continue;
      }
      const top = item.getBoundingClientRect().top - origin;
      const front = this.offsetOf(was.first) ?? was.front;
      const moved = top - was.top - (front - was.front) - scrolled;
      if (Math.abs(moved) <= 0.5) {
        continue;
      }
      this.slidFrom.set(node, { first: was.first, front, top });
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
        }
      );
    }
  }

  constructor(host: SendSlidesHost) {
    this.#host = host;
    this.foldMove = false;

    // The stack's room changing, before the update that draws it: where
    // the rows stand is read on the layout as it was.
    let room = untrack(() => host.parkedHeight);
    let shrank = false;
    $effect.pre(() => {
      const now = host.parkedHeight;
      if (now !== room) {
        shrank = now < room;
        room = now;
        untrack(() => this.#noteRoom());
      }
    });
    // A room that shrank at the tail took the view down with it as the
    // update laid it out (the scroll clamped to the shorter list): the rows
    // set out in that same frame, or they stood a frame at their new place
    // over the card still folding, and came back up to ride it from there.
    $effect(() => {
      track(host.parkedHeight);
      untrack(() => {
        if (shrank) {
          shrank = false;
          this.slideFoot();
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
    $effect(() => () => this.#release());
  }
}
