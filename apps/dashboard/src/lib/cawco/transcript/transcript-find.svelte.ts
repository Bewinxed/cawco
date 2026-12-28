/**
 * The scrolling transcript: the folded rows, virtualized. The live tail rides
 * as rows of its own (see `buildRowsFrom`), so streaming text, an open reasoning
 * block and the tool in flight all scroll with the conversation. Announces
 * genuine arrivals — and blocked-on-you — through a dedicated live region
 * beside the log, never through the virtualized container itself.
 */
import { untrack } from "svelte";
import { track } from "#lib/platform/track.js";
import { findIn } from "../find/conversation-find.svelte";
import {
  currentMark,
  markFind,
  rangesOf,
  unmarkFind,
} from "../find/find-marks";
import type { SessionState } from "../stores/sessions.svelte";
import { recordIn, rowHolding } from "./open-at.svelte";
import type { Row } from "./rows";
import { SCROLL_KEYS } from "./scroll-pin.svelte";

export interface TranscriptFindHost {
  readonly jumper: {
    readonly jump: () => void;
  };
  readonly keeper: {
    readonly band: () => { bottom: number; top: number };
    readonly placeAt: (top: number) => { block: string; into: number } | null;
  };
  readonly landed: boolean;
  readonly pin: {
    readonly atBottom: boolean;
    readonly farFromLatest: boolean;
    readonly lastTop: number;
    readonly listing: HTMLElement | undefined;
    readonly scroller: HTMLElement | undefined;
  };
  readonly rowBuild: {
    readonly rows: Row[];
  };
  readonly rowDraw: {
    readonly renderedRows: Row[];
  };
  readonly seek: {
    readonly readerLeft: () => void;
  };
  readonly session: SessionState;
}

export class TranscriptFind {
  readonly #host: TranscriptFindHost;

  // Find in this conversation
  // (find/conversation-find): the words marked where they are drawn, the
  // place stepped to brought clear of the composer, and the way back to
  // where the conversation was read as find opened.

  readonly findHere = $derived.by(() => findIn(this.#host.session.instanceId));

  /** Read the drawn rows for the words and mark them: every place washed, the one stepped to solid. */
  markWords(): void {
    const words = this.findHere.words.trim();
    const root = this.#host.pin.listing;
    if (!(root && words && (this.findHere.open || this.findHere.landed))) {
      unmarkFind(this.#host.session.instanceId);
      return;
    }
    const { current } = this.findHere;
    /** Where a place is drawn: its record's own part of its row, else the row; the live turn's row for the live place. */
    const drawnAt = (place: {
      docId: string;
      live: boolean;
    }): Element | null => {
      if (place.live) {
        return (
          this.#host.pin.listing?.querySelector('[data-slot="live"]') ?? null
        );
      }
      const drawn =
        this.#host.rowDraw.renderedRows[
          rowHolding(this.#host.rowDraw.renderedRows, place.docId)
        ];
      const row = drawn
        ? this.#host.pin.listing?.querySelector(
            `[data-row="${CSS.escape(drawn.key)}"]`
          )
        : null;
      const message = drawn ? recordIn(drawn, place.docId, [words]) : undefined;
      return (
        (message &&
          row?.querySelector(`[data-message="${CSS.escape(message.id)}"]`)) ??
        row ??
        null
      );
    };
    const within = current ? drawnAt(current) : null;
    // Whose words the places keep reaches the transcript: with a filter
    // pressed, only the places it keeps are washed. Every place drawn is
    // in a loaded turn, so the loaded turns' places name them all.
    const { whose } = this.findHere;
    const kept =
      whose === "all"
        ? null
        : this.findHere.held.flatMap((place) =>
            place.whose === whose ? (drawnAt(place) ?? []) : []
          );
    const all = rangesOf(root, words).filter(
      (range) =>
        kept === null || kept.some((at) => at.contains(range.startContainer))
    );
    const solid =
      (within && all.find((range) => within.contains(range.startContainer))) ??
      null;
    if (!this.findHere.open) {
      // Find closed here: the place keeps its wash until the reader moves on.
      markFind(this.#host.session.instanceId, root, solid ? [solid] : [], null);
      return;
    }
    markFind(
      this.#host.session.instanceId,
      root,
      all.filter((range) => range !== solid),
      solid
    );
  }

  /**
   * The reader moves on from the place find closed at: its wash goes, and the
   * way back with it. Any scroll of theirs is that, a drag of the scrollbar
   * included (ScrollPin `whoseScroll`), and so is a wheel, a touch or a
   * scroll key that finds nothing left to scroll. A place find is still
   * reading for is let go too: found once they are elsewhere, it took them
   * back from where they had scrolled to.
   */
  movedOn = (): void => {
    this.holds = false;
    this.findHere.movedOn();
    this.#host.seek.readerLeft();
  };

  /**
   * A wheel, a touch or a scroll key on the conversation. One on what floats
   * in its dock is a press there: the touch that presses Back to where you
   * were took it away before its click.
   */
  readonly #input = (event: Event): void => {
    if (
      event.target instanceof Element &&
      event.target.closest('[data-slot="dock"]')
    ) {
      return;
    }
    if (!(event instanceof KeyboardEvent) || SCROLL_KEYS.has(event.key)) {
      this.movedOn();
    }
  };

  /**
   * THE MATCH HOLDS THE VIEW. Find put it at the place stepped to, and the
   * reader has not moved it since, through the close that leaves them there:
   * the composer's room growing or shrinking then keeps the match in view,
   * and the end of the conversation, where the match may well stand, is not
   * followed (ScrollPin `endMoved`). The composer growing its find field took
   * a view at the end down with it, and the match over its top.
   */
  holds = false;

  /**
   * The room over the foot changed while the match holds the view: a match
   * it covered, or left out, is brought back into the band the reader sees
   * (KeptPlace `band`). Closed, the view stays where it is.
   */
  keepInView = (): void => {
    const { scroller } = this.#host.pin;
    if (!(scroller && this.findHere.open)) {
      return;
    }
    const box = currentMark(
      this.#host.session.instanceId
    )?.getBoundingClientRect();
    const { bottom, top } = this.#host.keeper.band();
    const from = scroller.getBoundingClientRect().top;
    if (
      !box ||
      box.height === 0 ||
      box.top - from < top ||
      box.bottom - from > bottom
    ) {
      this.findHere.seekAgain();
    }
  };

  /** Back where you were: to the record read as find opened, or the tail. */
  backWhereYouWere = (): void => {
    this.holds = false;
    if (this.findHere.back().tail) {
      this.#host.jumper.jump();
    }
  };

  readonly showBack = $derived.by(
    () =>
      this.findHere.landed &&
      this.findHere.reading !== null &&
      this.#host.rowBuild.rows.length > 0
  );

  readonly showLatest = $derived.by(
    () =>
      this.#host.landed &&
      this.#host.pin.farFromLatest &&
      this.#host.rowBuild.rows.length > 0 &&
      !this.findHere.open &&
      !this.showBack
  );

  constructor(host: TranscriptFindHost) {
    this.#host = host;

    // Where the conversation is read: its tail, or the record at the view's top.
    $effect(() =>
      this.findHere.readFrom(() => {
        if (this.#host.pin.atBottom) {
          return { tail: true };
        }
        const place = this.#host.keeper.placeAt(this.#host.pin.lastTop);
        return place ? { tail: false, docId: place.block } : { tail: true };
      })
    );

    $effect(() => {
      // The live turn's place is the conversation's tail, being written.
      if (
        this.findHere.stepped > 0 &&
        untrack(() => this.findHere.current?.live)
      ) {
        this.holds = false;
        untrack(this.#host.jumper.jump);
      }
    });

    // Marked once a frame at most while find stands, as rows mount and the
    // live turn is written, never inside the mutation that asked.
    $effect(() => {
      const root = this.#host.pin.listing;
      if (!(root && (this.findHere.open || this.findHere.landed))) {
        unmarkFind(this.#host.session.instanceId);
        return;
      }
      track(
        this.findHere.words,
        this.findHere.at,
        this.findHere.open,
        this.findHere.whose,
        this.#host.rowDraw.renderedRows
      );
      let frame = 0;
      const schedule = () => {
        frame ||= requestAnimationFrame(() => {
          frame = 0;
          this.markWords();
        });
      };
      schedule();
      const observer = new MutationObserver(schedule);
      observer.observe(root, {
        characterData: true,
        childList: true,
        subtree: true,
      });
      return () => {
        observer.disconnect();
        cancelAnimationFrame(frame);
      };
    });

    // Its marks go with it: those of the conversation it was showing, read
    // while that conversation is still given. Read in the teardown, the
    // session was the pane's own prop as it went, already null where its
    // conversation left first (Ask Caw on a phone's project page: "Cannot
    // read properties of null (reading 'instanceId')", the page stopped).
    $effect(() => {
      const { instanceId } = this.#host.session;
      return () => unmarkFind(instanceId);
    });

    $effect(() => {
      const node = this.#host.pin.scroller;
      if (!(node && this.findHere.landed)) {
        return;
      }
      node.addEventListener("wheel", this.#input, { passive: true });
      node.addEventListener("touchstart", this.#input, { passive: true });
      node.addEventListener("keydown", this.#input);
      return () => {
        node.removeEventListener("wheel", this.#input);
        node.removeEventListener("touchstart", this.#input);
        node.removeEventListener("keydown", this.#input);
      };
    });
  }
}
