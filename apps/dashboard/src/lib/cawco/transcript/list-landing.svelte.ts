import { detach } from "@cawco/core/detach";
/**
 * The scrolling transcript: the folded rows, virtualized. The live tail rides
 * as rows of its own (see `buildRowsFrom`), so streaming text, an open reasoning
 * block and the tool in flight all scroll with the conversation. Announces
 * genuine arrivals — and blocked-on-you — through a dedicated live region
 * beside the log, never through the virtualized container itself.
 */
import { tick, untrack } from "svelte";
import { frameObserver } from "#lib/platform/frame-observer.js";
import { pressTiming } from "#lib/platform/press-timing.js";
import { track } from "#lib/platform/track.js";
import { type SessionState, sessionsStore } from "../stores/sessions.svelte";
import { afterPaint } from "../workspace/warm.svelte";
import { compactionMarkComing } from "./compaction-mark";
import { LANDING_HOLD_MS, type Landing } from "./kept-place.svelte";
import type { Row } from "./rows";
import { rowsBox } from "./rows-box";
import type { Tail } from "./scroll-pin.svelte";

export interface ListLandingHost {
  readonly keeper: {
    readonly anchorIndex: () => number;
    readonly holdPlace: () => void;
    holdUntil: number;
    keptPlace: { block: string; into: number } | null;
    readonly reachBack: (own: SessionState) => "failed" | "lacks" | "reading";
    readonly restore: () => boolean;
    resume: Landing | null;
  };
  landed: boolean;
  readonly mounted: {
    readonly admitAll: boolean;
  };
  readonly older: {
    readonly keepRoom: () => void;
    readonly paged: () => SessionState | null;
  };
  readonly onlanded?: () => void;
  readonly pin: {
    atBottom: boolean;
    farFromLatest: boolean;
    following: number | null;
    readonly list: unknown;
    readonly listing: HTMLElement | undefined;
    readonly parkedRoom: HTMLElement | undefined;
    readonly pinBottom: (tail?: Tail | null) => void;
    readonly placed: () => void;
    readonly readerScrolledFirst: () => boolean;
    readonly readTail: () => Tail | null;
    readonly restsWherePut: () => void;
    readonly sayWhere: () => void;
    readonly scroller: HTMLElement | undefined;
  };
  readonly rowBuild: {
    readonly builtPrint: string;
    readonly pending: { rows: Row[]; settled: Row[] } | null;
    readonly printOf: () => string;
    readonly rows: Row[];
  };
  readonly rowDraw: {
    readonly renderedRows: Row[];
  };
  readonly seek: {
    readonly arrived: (
      docId: string,
      index: number | "gone" | "unread"
    ) => void;
    readonly asked: number;
  };
  readonly session: SessionState;
  shown: boolean;
  /** The server's first screen stands in for the list, in its scroller. */
  readonly standsIn: boolean;
  readonly visible: boolean;
}

/** Where the rows of `container` in `view` stand, top to bottom; null while one of them is hidden awaiting its size. */
function drawnIn(container: HTMLElement, view: DOMRect): DOMRect[] | null {
  const boxes: DOMRect[] = [];
  for (const item of container.children) {
    const box = item.getBoundingClientRect();
    if (box.bottom > view.top && box.top < view.bottom) {
      if (item instanceof HTMLElement && item.style.visibility === "hidden") {
        return null;
      }
      boxes.push(box);
    }
  }
  return boxes.sort((a, b) => a.top - b.top);
}

/** Whether the rows at `boxes`, top to bottom, stand with no gap between them. */
const abut = (boxes: readonly DOMRect[]): boolean =>
  boxes.every((box, i) => i === 0 || box.top <= boxes[i - 1].bottom + 1);

/** The rows in view as a frame found them, and where the scroller stood then. */
interface Stood {
  boxes: readonly DOMRect[];
  scrolled: number;
}

/** Whether the rows in view stand at `now` where they stood at `was`, but for what the reader has scrolled them. */
const standStill = (was: Stood, now: Stood): boolean =>
  was.boxes.length === now.boxes.length &&
  now.boxes.every(
    (box, i) =>
      Math.abs(box.top + now.scrolled - (was.boxes[i].top + was.scrolled)) <
        0.5 && box.height === was.boxes[i].height
  );

/** What takes the keyboard's focus in `within`, in order. */
const focusable = (within: Element): HTMLElement[] => [
  ...within.querySelectorAll<HTMLElement>(
    'a[href], button, input, select, textarea, summary, [tabindex]:not([tabindex="-1"])'
  ),
];

export class ListLanding {
  readonly #host: ListLandingHost;

  /** A land asked for (`land`), made inside the next delivery (`#lander`). */
  #landDue: boolean;
  /**
   * The land, made inside the delivery of the frame about to be drawn
   * (frameObserver `readInFrame`): the scroller's end is read there on the
   * layout that frame has just done, and the view put on it before it
   * paints. Made in that frame's callbacks instead, its read laid the page
   * out ahead of the frame's own pass, under the swipe's release (WebKit:
   * 4–10ms of style for `tailTop`'s rect in a release's frames).
   */
  readonly #lander = frameObserver(null, {
    // The tail read with the delivery's reads, on the layout just done and
    // before any site's write; the land made among the writes from it.
    // Read among the writes instead, an earlier site's write left the page
    // to lay out again for `tailTop`'s rect (WebKit: about 0.8ms of style
    // a release).
    inside: () => {
      if (!this.#landDue) {
        return;
      }
      const tail = this.#host.pin.readTail();
      return () => this.landInFrame(tail);
    },
  });

  /** A land asked for is let go of: the scroller it would put at its end is gone. */
  cancelLand(): void {
    this.#landDue = false;
  }

  /** Where the record sought is drawn, or why it is not (KeptPlace `reachBack`). */
  #soughtAt(): number | "gone" | "unread" {
    const index = this.#host.keeper.anchorIndex();
    if (index >= 0) {
      return index;
    }
    const own = this.#host.older.paged();
    return own && untrack(() => this.#host.keeper.reachBack(own)) === "lacks"
      ? "gone"
      : "unread";
  }

  /**
   * The list drawn where its landing put it. A record asked for is said to
   * be reached (`arrived`); a place read back to stays the place while the
   * rows around it go on measuring (`holdPlace`): drawn at it, the list
   * moved off it by what the rows above measured to after the reveal.
   */
  drawAtLanding(): void {
    const sought =
      this.#host.keeper.resume && "at" in this.#host.keeper.resume
        ? this.#host.keeper.resume.at
        : null;
    const index = sought === null ? -1 : this.#soughtAt();
    const kept =
      this.#host.keeper.resume &&
      !this.#host.keeper.resume.tail &&
      "block" in this.#host.keeper.resume
        ? {
            block: this.#host.keeper.resume.block,
            into: this.#host.keeper.resume.into,
          }
        : null;
    this.#host.keeper.resume = null;
    const refocus = this.#focusInFirst();
    this.#host.older.keepRoom();
    this.#host.shown = true;
    pressTiming.mark("revealed", this.#host.session.instanceId);
    this.#host.pin.placed();
    if (refocus) {
      detach(tick().then(refocus), "tick");
    }
    if (sought !== null) {
      this.#host.seek.arrived(sought, index);
    }
    if (kept) {
      this.#host.keeper.keptPlace = kept;
      this.#host.keeper.holdUntil = performance.now() + LANDING_HOLD_MS;
      this.#host.keeper.holdPlace();
      this.#host.pin.restsWherePut();
    }
  }

  /**
   * The keyboard's focus stays where it is as the first screen goes: the same
   * control of the same row, in the list, takes it, and nothing scrolls. What
   * gives it there; null with none in the first screen.
   */
  #focusInFirst(): (() => void) | null {
    const held = document.activeElement;
    const row = held?.closest<HTMLElement>("[data-served-row]");
    const key = row?.dataset.servedRow;
    if (!(row && key && held instanceof HTMLElement)) {
      return null;
    }
    const at = focusable(row).indexOf(held);
    return () => {
      const drawn = this.#host.pin.listing?.querySelector(
        `[data-row="${CSS.escape(key)}"]`
      );
      const next = drawn && at >= 0 ? focusable(drawn)[at] : undefined;
      next?.focus({ preventScroll: true });
    };
  }

  /**
   * Put the view at the tail in the next frame, before it paints: the
   * reader's own scroll came to rest there (`onscrollend`). Nothing is read
   * in the task that called it; the frame's callbacks read the scroller
   * anyway, before its layout.
   */
  followBottom(): void {
    if (!this.#host.pin.scroller || this.#host.pin.following !== null) {
      return;
    }
    this.#host.pin.following = requestAnimationFrame(() => {
      this.#host.pin.following = null;
      if (this.#host.pin.atBottom) {
        this.#host.pin.pinBottom();
      }
    });
  }

  land(): void {
    if (!this.#host.landed) {
      // A place the rows do not hold yet — a reload's first rows are the
      // newest page — is read back to before the list is drawn (the reveal).
      // The tail is the pin's: put there now, at the rows' estimated sizes,
      // and put back on every measurement that follows (`onresize`) until the
      // list is drawn, focused or not (`pinned`).
      this.#host.landed = true;
      // The first screen scrolled before the list was made: the list lands
      // where the reader is, in the scroller they are in, and nothing is
      // written.
      if (this.#host.pin.readerScrolledFirst()) {
        this.#host.keeper.resume = null;
        this.#host.pin.atBottom = false;
        this.#host.pin.restsWherePut();
      } else if (this.#host.keeper.anchorIndex() >= 0) {
        this.#host.keeper.restore();
      } else {
        this.#host.pin.atBottom = true;
        this.#host.pin.pinBottom();
      }
      if (this.#host.standsIn) {
        this.#host.pin.sayWhere();
      }
      this.settle();
      return;
    }
    // Measured inside the next delivery (`#lander`), never in the task that
    // called for the land: that can be a finger lifting off a switch between
    // groups, and reading the scroller there forced a layout into it. The
    // delivery comes after that frame's layout and before its paint, so
    // what it writes is what the frame paints.
    this.#landDue = true;
    if (!this.#lander.readInFrame()) {
      this.#lander.readNext();
    }
    this.#host.pin.atBottom = true;
    this.#host.pin.farFromLatest = false;
  }

  /** The already-landed half of `land`, in the frame after it was called for. */
  landInFrame = (tail?: Tail | null): void => {
    this.#landDue = false;
    // A tail far off — a tab back from a long absence, the jump back from far
    // up — lands at the rows' estimated sizes; the rows it lands among are
    // measured in that frame's layout, and the pin puts the view back on the
    // true end before the frame is painted (`onresize`).
    if (!(
      this.#host.pin.scroller &&
      this.#host.visible &&
      this.#host.pin.atBottom
    )) {
      return;
    }
    this.#host.pin.pinBottom(tail);
    this.settle();
  };

  /** Fire `onlanded` once, the first time the transcript has content. */
  landingTold: boolean;

  settle(): void {
    if (this.landingTold) {
      return;
    }
    this.landingTold = true;
    this.#host.onlanded?.();
  }

  /**
   * The reader's place is a row the rows held do not hold yet, and the
   * pages before them are still to be read (or the rows are not the
   * store's yet): the list is not drawn.
   */
  waitsForPlace(store: SessionState | null, own: SessionState | null): boolean {
    if (
      this.#host.keeper.resume &&
      !this.#host.keeper.resume.tail &&
      this.#host.keeper.anchorIndex() < 0
    ) {
      // The place is looked for only among rows built from the store's
      // session as it stands: not while a build's second step is still to
      // come (`pending`) or the rows lag what the store holds, and not among
      // the server's stand-in rows once the store has rows to take their
      // place (`SessionPane`). Concluded not found there, the list was drawn
      // at another row with the place a moment from arriving above it
      // (transcript-holds, its reload legs).
      // Nor among the server's stand-in rows before the store has read its
      // own (`own` none): the pages back to the place are the store's to
      // read, and drawn meanwhile, the list stood at the tail for good.
      if (
        own === null ||
        this.#host.rowBuild.pending !== null ||
        untrack(this.#host.rowBuild.printOf) !==
          this.#host.rowBuild.builtPrint ||
        (store !== null &&
          store !== this.#host.session &&
          store.messages.length > 0)
      ) {
        return true;
      }
      return this.#host.keeper.reachBack(own) === "reading";
    }
    return false;
  }

  constructor(host: ListLandingHost) {
    this.#host = host;
    this.landingTold = false;
    this.#landDue = false;
    $effect(() => () => this.#lander.disconnect());

    /**
     * THE REVEAL. A transcript opening draws its rows once, where they stay.
     *
     * virtua renders a row it has not measured yet under `visibility: hidden`,
     * at an estimated offset, and shows it the moment it is measured — at its
     * real offset, in the same frame as the landing's scroll. Chrome counts a
     * hidden box that moves and appears in one frame as a layout shift, from
     * wherever it was laid out while hidden: on a cold load that was the whole
     * tail jumping from the top of the list to its place (CLS 0.62 at 1440).
     *
     * So the list's own box stays unpainted until the transcript has landed
     * and every row in the viewport is drawn and measured, and is drawn a
     * frame later — any change to the rows in between starts the wait again —
     * so the frame that shows the rows is never the frame that moved them.
     * Meanwhile a cold load's rows stand on screen as the server drew them
     * (`servedFirst`), and go in that frame, in the scroller they share, so
     * a reader scrolling them scrolls on. It waits for the newest page and for
     * nothing older — with one exception, the reader's own place (below).
     * What arrives after the reveal — a read again, an older page in front —
     * keeps the rows on screen measured and in place: see `frontOnly` and the
     * two steps in `build`.
     */
    $effect(() => {
      const node = this.#host.pin.scroller;
      const container = rowsBox(this.#host.pin.listing);
      // The newest page under way replaces these rows when they are the
      // server's stand-in for it (see `SessionPane`): the store's session takes
      // their place the moment its read is in, with the turn in flight on the
      // end. Drawn first, they would be moved under the reader. So is the
      // first page of a session the store has taken none of: what it holds
      // before then may not be the transcript (transcript-reads `fallBehind`).
      // A page read again over one taken merges into its rows by id, each
      // row kept as it stands (transcripts `mergeRows`), and is not waited
      // for: a conversation read ahead is read again as its tab opens (its
      // stream let go unfollowed, subscriptions `followHeld`), and waited
      // for, a phone stood on its bones for that round trip and its bytes.
      const store = sessionsStore.session(this.#host.session.instanceId);

      const reading =
        (this.#host.session.loading && this.#host.session.reads === 0) ||
        (store !== null && store !== this.#host.session && store.loading);
      track(this.#host.seek.asked);

      // A pane built hidden is drawn once the view holds built rows alone
      // (MountedRows `admitAll`).
      if (
        this.#host.shown ||
        reading ||
        !(this.#host.landed && this.#host.mounted.admitAll && node && container)
      ) {
        return;
      }
      // THE READER'S PLACE IS READ BACK TO. A place kept at a row older than
      // the rows held (a reload far up: the first rows are the newest page) is
      // not given up for the tail: the rows back through it are read in one
      // read (KeptPlace `reachBack`), and the list is drawn there. A read that
      // fails ends the search: the list is drawn with what it holds, the
      // failure said at its top. The place is looked for again only once those
      // rows are built: a pane off screen builds them on its scheduler turn.
      const own = this.#host.older.paged();
      if (this.waitsForPlace(store, own)) {
        return;
      }
      let frame: number | null = null;
      /** This reveal is still the one being waited for. */
      let live = true;
      /**
       * Every row in the viewport is drawn and measured: virtua has rendered
       * the rows the scroll offset covers — they abut, with no gap, from the
       * top of the viewport down — and none of them is still hidden awaiting
       * its size. Under a card as tall as its room the whole view is the room
       * kept for it and the last row ends above the view's top: the list's
       * end stands there, and no row is waited for. Asked for a row all the
       * same, the list was never drawn while the card stood.
       */
      const measured = (): DOMRect[] | null => {
        const view = node.getBoundingClientRect();
        const boxes = drawnIn(container, view);
        if (!boxes) {
          return null;
        }
        const end = this.#host.pin.parkedRoom?.getBoundingClientRect().top;
        // A reader who has scrolled up into the room before the first row
        // sees the list from that row down, or none of it yet: no row is
        // waited for there. Waited for, the list was never drawn, and they
        // stood before the room's bones for good.
        const from = Math.max(
          view.top,
          Math.min(view.bottom, container.getBoundingClientRect().top)
        );
        if (
          node.scrollTop > 0 &&
          (boxes[0]?.top ?? Math.min(end ?? view.bottom, view.bottom)) >
            from + 1
        ) {
          return null;
        }
        return abut(boxes) ? boxes : null;
      };
      /**
       * THE LIST IS DRAWN WHERE THE SERVER'S ROWS STAND. A cold load's rows
       * stand in the server's first screen (Transcript `servedFirst`) until
       * the list takes their place in one frame, so that frame must find
       * each row the server drew in view at the very place the list has
       * it. Measured is not enough: virtua sizes a row it has not drawn by
       * its estimate (`ROW_ESTIMATE`), and with only the tail's rows drawn
       * and measured the list stood shorter than it was (457px of 716 on an
       * iPhone), its last rows at the view's top and its lower half bare,
       * until the rows above it were drawn a few frames later and every row
       * moved down at once.
       *
       * A row the server drew in view the list has not drawn yet, or draws
       * elsewhere, is a list still settling, or one that stands otherwise
       * for good: a turn came in since the server read the page, or the
       * reader's own state draws a row otherwise. The next frame tells them
       * apart (`ready`).
       */
      const standsAsServed = (): boolean => {
        const served = node.querySelector<HTMLElement>(
          '[data-slot="first-screen"]'
        );
        if (!served) {
          return true;
        }
        const view = node.getBoundingClientRect();
        for (const row of served.querySelectorAll<HTMLElement>(
          "[data-served-row]"
        )) {
          const box = row.getBoundingClientRect();
          if (box.bottom <= view.top || box.top >= view.bottom) {
            continue;
          }
          const drawn = container.querySelector<HTMLElement>(
            `:scope > * > [data-row="${CSS.escape(row.dataset.servedRow ?? "")}"]`
          );
          if (
            !drawn ||
            Math.abs(drawn.getBoundingClientRect().top - box.top) > 1
          ) {
            return false;
          }
        }
        return true;
      };
      /** Where the last frame found the list's rows in view, not where the server's stand; null with none. */
      let stood: Stood | null = null;
      // Measured in the next frame's callbacks, never in the task that
      // changed the rows (a tab switch landing a pane among them): reading
      // the rows there lays the page out mid-task. The callbacks run before
      // that frame's layout, so the rows are shown in the frame they are
      // found measured, as before.
      /**
       * Measured, and standing where the server's rows stand, or standing
       * still: what settles a list (the pin's write, virtua's measuring)
       * lands within the frame that asked for it, so one whose rows stand
       * where the frame before found them has settled, and is drawn as it
       * is. One still moving is read again in the next frame. Held to a time
       * instead, a conversation a turn came into while it loaded kept the
       * server's rows on screen for four seconds.
       */
      const ready = (): boolean => {
        const boxes = measured();
        if (!boxes) {
          stood = null;
          return false;
        }
        const last = stood;
        stood = { boxes, scrolled: node.scrollTop };
        if (standsAsServed() || (last !== null && standStill(last, stood))) {
          return true;
        }
        wait();
        return false;
      };
      const wait = (): void => {
        if (frame !== null) {
          cancelAnimationFrame(frame);
        }
        frame = requestAnimationFrame(() => {
          frame = null;
          if (this.#host.keeper.restore()) {
            wait();
            return;
          }
          if (!ready()) {
            return;
          }
          // A list that opens on a compaction is shown with Caw beside the
          // word, not a frame or two before him: it waits for his picture
          // (bounded, see `compactionMarkComing`), then measures again.
          const caw = this.#host.rowDraw.renderedRows.some(
            (row) => row.kind === "compaction"
          )
            ? compactionMarkComing()
            : null;
          if (caw) {
            caw.then(() => {
              if (live) {
                wait();
              }
            });
            return;
          }
          this.drawAtLanding();
        });
      };
      const changes = new MutationObserver(wait);
      changes.observe(container, {
        attributes: true,
        attributeFilter: ["style"],
        childList: true,
        subtree: true,
      });
      wait();
      return () => {
        live = false;
        changes.disconnect();
        if (frame !== null) {
          cancelAnimationFrame(frame);
        }
      };
    });

    // A conversation with nothing in it never lands — `land` needs a row to
    // scroll to — so the handshake would never be answered and a pane waiting on
    // it would hold an invisible transcript for good. An empty read that has
    // finished IS settled; say so.
    $effect(() => {
      if (this.#host.session.loading || this.#host.rowBuild.rows.length > 0) {
        return;
      }
      this.#host.landed = true;
      this.settle();
    });

    // The landings: the first, once there are rows, and the pane shown again
    // at its tail, once, as `visible` rises — the rows it caught up on while it
    // was put away were measured with no pin running (`pinned`), so it is put
    // on their end. Nothing else lands here: what grows the tail while
    // the reader is at it — a row, a streamed word, the composer column's
    // clearance — is the pin's, in the frame it grew (`onresize`). This effect
    // used to re-land on every row and every streamed frame, a frame behind
    // the pin, a second writer of the same offset.
    //
    // A landed pane depends on `visible` alone, never on its rows or its
    // stream: an off-screen pane re-runs nothing as its session streams.
    $effect(() => {
      if (this.#host.landed) {
        if (this.#host.visible && untrack(() => this.#host.pin.atBottom)) {
          detach(
            tick().then(() => {
              if (this.#host.visible && this.#host.pin.atBottom) {
                this.land();
              }
            }),
            "tick"
          );
        }
        return;
      }
      // The list is made once the server's rows have given their heights
      // (Transcript `served`): it lands then, at them.
      if (this.#host.rowBuild.rows.length === 0 || !this.#host.pin.list) {
        return;
      }
      // A pane built hidden lands once the frame that laid its list out has
      // painted (MountedRows `admitAll`): landed in the task that built it,
      // the pin read the list's place there (`tailTop`), laying the page
      // out under the list just written, the task's longest part.
      if (!this.#host.mounted.admitAll) {
        return afterPaint(() => {
          if (!this.#host.landed) {
            this.land();
          }
        });
      }
      detach(
        tick().then(() => {
          if (!this.#host.landed) {
            this.land();
          }
        }),
        "tick"
      );
    });
  }
}
