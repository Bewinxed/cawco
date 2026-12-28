/**
 * The scrolling transcript: the folded rows, virtualized. The live tail rides
 * as rows of its own (see `buildRowsFrom`), so streaming text, an open reasoning
 * block and the tool in flight all scroll with the conversation. Announces
 * genuine arrivals — and blocked-on-you — through a dedicated live region
 * beside the log, never through the virtualized container itself.
 */
import { transcriptWords } from "@cawco/core/words/transcript";
import { untrack } from "svelte";
import { track } from "#lib/platform/track.js";
import type { ConversationFind } from "../find/conversation-find.svelte";
import type { SessionState } from "../stores/sessions.svelte";
import { faultMessage } from "../stores/transcript-reads.svelte";
import type { Ticket } from "./arrivals.svelte";
import type { Landing } from "./kept-place.svelte";
import { clearAfterFade } from "./mark-fade";
import { type OpenAsk, openAt } from "./open-at.svelte";
import type { Row } from "./rows";

/** How long a seek in a list already drawn runs before the dock says so, ms: past the second a wait is felt as one. Our own call. */
const SEEK_SAID_MS = 1000;

/** The most frames a seek re-centres for while rows around it measure: our own call. */
const SEEK_FRAMES = 30;
export interface RecordSeekHost {
  readonly arrivals: {
    readonly tickets: Map<string, Ticket>;
  };
  readonly finder: {
    readonly findHere: ConversationFind;
    holds: boolean;
  };
  readonly keeper: {
    readonly anchorIndex: () => number;
    readonly forgetBack: () => void;
    holdUntil: number;
    keepFrame: number;
    keptPlace: { block: string; into: number } | null;
    readonly placeAt: (top: number) => { block: string; into: number } | null;
    readonly reachBack: (own: SessionState) => "failed" | "lacks" | "reading";
    readonly readerMoved: number;
    readonly restore: () => boolean;
    resume: Landing | null;
    standsAtTail: boolean;
    readonly wordsAwaited: boolean;
  };
  readonly older: {
    readonly paged: () => SessionState | null;
  };
  readonly pin: {
    readonly lastTop: number;
    readonly restsWherePut: () => void;
    readonly scroller: HTMLElement | undefined;
    readonly standsAway: () => void;
    readonly stopFollow: () => void;
  };
  readonly region: {
    announcement: string;
  };
  readonly rowBuild: {
    readonly rowCount: number;
  };
  readonly rowDraw: {
    readonly renderedRows: Row[];
  };
  readonly session: SessionState;
  readonly shown: boolean;
  readonly visible: boolean;
}

export class RecordSeek {
  readonly #host: RecordSeekHost;

  // Opened at a record
  /**
   * THE RECORD ASKED FOR IS READ BACK TO, ITS WORDS IN VIEW, AND MARKED.
   *
   * `?at=` names a record of this conversation, or a time in it: the first
   * record stored at or after it (open-at.svelte.ts `rowAt`), and the words
   * it matched on, if any (`&match=`). It is a landing like a kept place
   * (`resume`), at those words or the record rather than at the view's top
   * (`seekInto`): the rows back through it are read in one read (KeptPlace
   * `reachBack`), before the list is drawn by the reveal, which draws it
   * there, or in place by `seeking` once it is. Either way the view then
   * stands off the tail, so nothing that arrives there moves it, until the
   * reader scrolls; one that came to rest on the tail follows it (ScrollPin
   * `restsWherePut`). A record the hub says the conversation does not hold
   * is said to be gone, and one it or the machine did not answer for is said
   * so, with Try again; the view stays where it was, or opens at the latest
   * row.
   */
  /** Bumped by each ask: what re-runs a reveal under way to read back to it. */
  asked = $state(0);

  /** The record sought in a list already drawn. */
  seeking = $state<string | null>(null);

  /** The row opened at, by key: `on` until the reader moves on, then fading. */
  marked = $state<{ key: string; state: "on" | "off" } | null>(null);

  /** The record asked for is not here (`gone`, the hub's word), or it could not be read back to (`unread`). */
  unfound = $state<"gone" | "unread" | null>(null);

  /** A seek in place is taking long enough to say so ({@link SEEK_SAID_MS}). */
  slow = $state(false);

  /** What the dock says of a seek: under way, or how it ended short of the record, which the live region says once. */
  readonly words = $derived.by((): string | null => {
    if (this.unfound === null) {
      return this.slow ? transcriptWords.seeking : null;
    }
    if (this.unfound === "gone") {
      return transcriptWords.momentGone;
    }
    const fault = this.#host.older.paged()?.olderFault;
    return fault
      ? transcriptWords.momentUnread(faultMessage(fault))
      : transcriptWords.momentNotShown;
  });

  /** The last ask, for {@link again}. */
  #last: OpenAsk | null = null;

  /** The reader's moves as the last ask was made (KeptPlace `readerMoved`). */
  #movedAsked = 0;

  /** The reader has scrolled since the record was asked for, and nothing seeks it any more: the place they are at is theirs. */
  get leftBehind(): boolean {
    return (
      this.#last !== null &&
      this.seeking === null &&
      this.#host.keeper.resume === null &&
      this.#host.keeper.readerMoved !== this.#movedAsked
    );
  }

  /** Try again: the record that could not be read back to, sought again. */
  again = (): void => {
    if (this.#last) {
      this.seek(this.#last);
    }
  };

  seek(ask: OpenAsk): void {
    const { at, terms } = ask;
    this.#last = ask;
    this.#movedAsked = this.#host.keeper.readerMoved;
    this.marked = null;
    this.unfound = null;
    this.#host.keeper.forgetBack();
    // A landing's place still held (`holdPlace`) is let go, as the reader's
    // own scroll lets it go: put back each frame, it undid the seek's writes
    // until the hold ran out (seek-words, its stored-uuid leg).
    this.#host.keeper.holdUntil = 0;
    cancelAnimationFrame(this.#host.keeper.keepFrame);
    this.#host.keeper.keepFrame = 0;
    this.#host.keeper.resume = { tail: false, at, terms };
    this.#host.keeper.standsAtTail = false;
    if (this.#host.shown) {
      this.seeking = at;
    } else {
      this.asked += 1;
    }
  }

  /** The ask this transcript is seeking, until it has arrived. */
  taking: string | null = null;

  /** The pages before the record sought are being read. */
  #reading: boolean;

  /**
   * The reader scrolls while the pages before find's place are read: they
   * are elsewhere, and the place is let go. In the few frames the view is
   * put at a place it stands to be read at, the seek has it: a trackpad's
   * momentum as Next is pressed would undo the press.
   */
  readerLeft(): void {
    const { findHere } = this.#host.finder;
    if (!this.#reading || findHere.sought !== this.seeking) {
      return;
    }
    openAt.delete(this.#host.session.instanceId);
    findHere.sought = null;
    this.taking = null;
    this.seeking = null;
    this.#host.keeper.resume = null;
  }

  /** The seek is over: the record is in view, drawn by the row at `index`, and marked, or it is said why not (`unfound`). */
  arrived(docId: string, index: number | "gone" | "unread"): void {
    this.taking = null;
    if (openAt.get(this.#host.session.instanceId)?.at === docId) {
      openAt.delete(this.#host.session.instanceId);
    }
    // Said once, here, where the seek ends: a landing is a state change and
    // a record not held is a refusal (PRODUCT.md, screen readers), and
    // nothing after it (a scroll, a live row) says it again.
    if (typeof index === "string") {
      this.marked = null;
      this.unfound = index;
      this.#host.region.announcement = this.words ?? "";
      return;
    }
    // Find's own seek marks the words, not the row, and its place is said
    // by its count (find/FindLine).
    const found = this.#host.finder.findHere.sought === docId;
    if (found) {
      this.#host.finder.findHere.sought = null;
    }
    this.marked = found
      ? null
      : { key: this.#host.rowDraw.renderedRows[index].key, state: "on" };
    // The record opened at is the place now, as a reader's scroll to it is.
    this.#host.keeper.keptPlace = this.#host.keeper.placeAt(
      this.#host.pin.lastTop
    );
    // The finder's own words for the key that brought the reader here
    // ("↵ open at that line", docs/tom/find-and-mention-chosen.md).
    // Find steps on from a match, so its view stays at it, the end included.
    if (found) {
      this.#host.finder.holds = this.#host.finder.findHere.stands;
      this.#host.pin.standsAway();
    } else {
      this.#host.region.announcement = "Opened at that line.";
      this.#host.pin.restsWherePut();
    }
  }

  /** The reader has moved on: the mark fades where it stands, and the note goes. */
  letGo = (event?: Event): void => {
    // A press on the line's own Try again is no moving on.
    if (
      event?.target instanceof Element &&
      event.target.closest("[data-open-at]")
    ) {
      return;
    }
    this.unfound = null;
    if (this.marked?.state !== "on") {
      return;
    }
    const { key } = this.marked;
    this.marked = { key, state: "off" };
    clearAfterFade(
      () => this.marked,
      key,
      () => {
        this.marked = null;
      }
    );
  };

  constructor(host: RecordSeekHost) {
    this.#host = host;
    this.#reading = false;

    // An ask is the view's until a transcript of it has arrived at it: one
    // unmounted mid-seek (its pane's state changing under it while the newest
    // page is read) leaves it to the next.
    $effect(() => {
      const ask = openAt.get(this.#host.session.instanceId);
      if (ask === undefined || ask.at === this.taking) {
        return;
      }
      this.taking = ask.at;
      untrack(() => this.seek(ask));
    });

    // In a list already drawn: the pages before are read until one holds the
    // record, then the view is put at it (`seekInto`) over the frames the rows
    // around it take to measure (`restore`, as the reveal does).
    $effect(() => {
      const docId = this.seeking;
      this.#reading = false;
      if (!(docId && this.#host.shown && this.#host.visible)) {
        return;
      }
      track(this.#host.rowBuild.rowCount);
      const own = this.#host.older.paged();
      if (this.#host.session.loading || !own || own.loading) {
        return;
      }
      if (untrack(this.#host.keeper.anchorIndex) < 0) {
        const ended = this.#host.keeper.reachBack(own);
        if (ended === "reading") {
          this.#reading = true;
          return;
        }
        // The view stays where the reader has it, and the dock says why.
        untrack(() => {
          this.#host.keeper.resume = null;
          this.seeking = null;
          this.arrived(docId, ended === "lacks" ? "gone" : "unread");
        });
        return;
      }
      let frame: number | null = null;
      let frames = 0;
      const step = (): void => {
        frame = requestAnimationFrame(() => {
          frame = null;
          // Moved, or its words are not drawn yet (their fold opening): it
          // reads them again next frame.
          if (
            (this.#host.keeper.restore() || this.#host.keeper.wordsAwaited) &&
            frames < SEEK_FRAMES
          ) {
            frames += 1;
            step();
            return;
          }
          const index = this.#host.keeper.anchorIndex();
          this.#host.keeper.resume = null;
          this.seeking = null;
          this.arrived(docId, index < 0 ? "unread" : index);
        });
      };
      untrack(() => {
        this.#host.pin.stopFollow();
        this.#host.arrivals.tickets.clear();
        step();
      });
      return () => {
        if (frame !== null) {
          cancelAnimationFrame(frame);
        }
      };
    });

    // A seek in place that takes a while says so, until it ends.
    $effect(() => {
      if (!(this.seeking && this.#host.shown && this.#host.visible)) {
        return;
      }
      const said = setTimeout(() => {
        this.slow = true;
      }, SEEK_SAID_MS);
      return () => {
        clearTimeout(said);
        this.slow = false;
      };
    });

    // What could not be read back to is sought again once the older page the
    // failure left behind reads again by itself (transcript-reads
    // `olderFailed`: the machine back, the backoff), while the reader has
    // not moved on.
    let failed = false;
    $effect(() => {
      const fault = this.#host.older.paged()?.olderFault ?? null;
      const mended = failed && fault === null && this.unfound === "unread";
      failed = fault !== null && this.unfound === "unread";
      if (mended) {
        untrack(this.again);
      }
    });

    // A press or a key in the transcript is the reader's, as their scroll is
    // (`onscroll`).
    $effect(() => {
      const node = this.#host.pin.scroller;
      if (!(node && (this.marked?.state === "on" || this.unfound))) {
        return;
      }
      node.addEventListener("pointerdown", this.letGo);
      node.addEventListener("keydown", this.letGo);
      return () => {
        node.removeEventListener("pointerdown", this.letGo);
        node.removeEventListener("keydown", this.letGo);
      };
    });
  }
}
