/**
 * The scrolling transcript: the folded rows, virtualized. The live tail rides
 * as rows of its own (see `buildRowsFrom`), so streaming text, an open reasoning
 * block and the tool in flight all scroll with the conversation. Announces
 * genuine arrivals — and blocked-on-you — through a dedicated live region
 * beside the log, never through the virtualized container itself.
 */
import type { AwayNote } from "@cawco/core/away-note";
import { onDestroy, untrack } from "svelte";
import { track } from "#lib/platform/track.js";
import { awayNotesStore } from "../stores/away-notes.svelte";
import type { SessionState } from "../stores/sessions.svelte";
import { rebuildScheduler } from "../workspace/scheduler.svelte";
import {
  buildRowsFrom,
  type Fold,
  type FoldMemo,
  queuedFrom,
  type Row,
  type StepFold,
  stepFold,
} from "./rows";
import type { Box } from "./send-slides.svelte";

/**
 * A build: the rows, whether they grew at the front, and how the last live
 * row ended — and the array the rows begin with, `settled`: the fold's
 * settled rows (rows.ts `FoldMemo.drawn`), the same array from one build to
 * the next for as long as none of them moves. Whatever is read off every
 * row is read off those once for each such array (`perSettled`), and off
 * the rows after them each build: a streamed word moves the tail alone.
 */
export interface Built {
  /**
   * Whether the conversation had a page before these rows as they were
   * built: the strip before the list says so (the markup) for these rows,
   * and goes with the page that ends it in the flush that puts it in front.
   */
  before: boolean;
  ended: Fold["ended"];
  rows: Row[];
  settled: Row[];
  shifted: boolean;
}

/**
 * The folded rows — frozen while this pane is off screen.
 *
 * The session layout keeps one pane per open tab and never unmounts it, so
 * the scroll offset and the half-typed message survive a switch. The cost of
 * that was paid on every streamed frame: a session streaming into a tab the
 * reader is NOT looking at rebuilt every row and re-parsed the streaming
 * turn's markdown, frame after frame, forever. Measured at 1.09s of script
 * and 513 layouts per 300 streamed frames — MORE than the same stream costs
 * in the pane actually on screen, because the background session was the
 * large one. With several tabs open and one session streaming, the reader
 * pays that for a picture nobody can see.
 *
 * So an invisible transcript stops reading the session at all. While
 * `visible` is false the body below touches only `visible` and the array it
 * already built, which means nothing the session writes can invalidate it —
 * there is no recompute to skip because there is no invalidation. virtua
 * stays mounted on the rows it already has, so the DOM, the heights it
 * measured and the scroll offset are all untouched and a frozen pane costs
 * nothing per frame.
 *
 * Flipping `visible` or `focused` back on does NOT rebuild in that flush.
 * The switch used to fold every message and re-render every row inside the
 * same task as the tab change — the dock's `appendChild`, the scroll
 * restore and a 256ms fold, all before the first paint — which is the
 * delay the reader felt as the tab sticking. Now the switch paints the
 * frozen rows as they are, and the catch-up runs after that paint
 * as an APPEND: the fold restarts at the last turn before the old end, so
 * every row before it keeps its identity and the keyed each touches only
 * the rows that are actually new. The tail-follow effect below then rides
 * to the new tail if the reader was at the tail when they left.
 *
 * The grid adds a third state between those two. A pane that is visible but
 * NOT focused still has to show what its agent is saying, but rebuilding it
 * on every frame of its own stream is what makes four panes cost four times
 * one. So it reads the session under `untrack` and depends on nothing but a
 * counter the scheduler bumps when this pane's turn comes round. The session
 * can write as often as it likes; only the tick invalidates this. A hidden
 * pane takes no turns: nothing it holds is drawn until it is shown.
 */
/** No settled rows: a build whose rows are all read afresh. */
export const NO_ROWS: Row[] = [];

/** Rows whose data is the live tail's own — they exist only while the session is live. */
export const LIVE_KINDS = new Set<Row["kind"]>(["live", "livetool", "queued"]);

/** How long a step of a stepped fold runs, ms: a quarter of a frame here, a frame on a CPU four times slower. Our own call. */
const STEP_MS = 4;

/** Where a build's own tail — the live row, the tool in flight, the queue — begins. */
export function tailStart(sequence: Row[]): number {
  let start = sequence.length;
  while (start > 0 && LIVE_KINDS.has(sequence[start - 1].kind)) {
    start -= 1;
  }
  return start;
}

/**
 * Whether `next` differs from `prior` only in front: rows added before the
 * first one that survives, or dropped before it, and from that row on the
 * same rows in the same order to the end of both.
 */
function frontOnly(prior: Row[], next: Row[]): boolean {
  if (
    prior.length === 0 ||
    next.length === prior.length ||
    next.at(-1)?.key !== prior.at(-1)?.key
  ) {
    return false;
  }
  const index = new Map(next.map((row, i) => [row.key, i]));
  const from = prior.findIndex((row) => index.has(row.key));
  if (from < 0) {
    return false;
  }
  const to = index.get(prior[from].key);
  if (to === undefined) {
    return false;
  }

  return (
    next.length - to === prior.length - from &&
    prior.slice(from).every((row, i) => next[to + i].key === row.key)
  );
}
export interface RowBuildHost {
  readonly arrivals: {
    readonly ledger: (fold: Fold) => void;
  };
  readonly isFocused: boolean;
  readonly landed: boolean;
  readonly session: SessionState;
  readonly slides: {
    readonly beforeMove: Map<string, Box> | null;
    readonly noteFoot: () => void;
    readonly noteMoves: (
      prior: Row[],
      next: Row[],
      ended: Fold["ended"],
      settled: Row[]
    ) => void;
    readonly slideMoves: () => void;
  };
  readonly visible: boolean;
}

export class RowBuild {
  readonly #host: RowBuildHost;

  /** The build on screen, nothing moved and nothing ended in it since it was drawn. */
  #drawn: Built = {
    before: false,
    rows: [],
    settled: NO_ROWS,
    shifted: false,
    ended: null,
  };

  /** The rows on screen. */
  get frozen(): Row[] {
    return this.#drawn.rows;
  }

  /** The rows `frozen` begins with as the fold keeps them (see `Built`). */
  get frozenSettled(): Row[] {
    return this.#drawn.settled;
  }

  /**
   * The last build, until its rows are the ones on screen (`frozen`). Svelte
   * may ask for `built` again before then, in the same update, and nothing
   * new has the same answer: given the rows still on screen instead, a page
   * of older rows was in the list and out of it within one update, and a row
   * drawn by its new place read past the list's end.
   */
  #undrawn: Built | null = null;

  /** The rows on screen, or on their way there, handed back unchanged. */
  #standing(): Built {
    return this.#undrawn ?? this.#drawn;
  }

  /**
   * The second step of a change virtua has to take in two (see `build`):
   * the rows it ends on, and the bump that hands them over.
   */
  pending: { rows: Row[]; settled: Row[] } | null = null;

  secondStep = $state(0);

  /** What `frozen` was folded from — the incremental fold's memory. */
  memo: FoldMemo | null = null;

  /** Whether `frozen` holds a real build yet — the first one is unconditional. */
  primed: boolean;

  /** Bumped by the scheduler. The ONLY dependency of an unfocused rebuild. */
  rebuildTick = $state(0);

  /**
   * Whether the pane stood in view and in focus as its rows were last brought
   * up to date with the session. Noted once that has happened (the switch's
   * effect), never by the build that asks.
   */
  #seenVisible = $state(false);

  #seenFocused = $state(false);

  /** The pane came into view or into focus, and its rows have not been brought up to date since. */
  readonly #risen = $derived.by(
    () =>
      (this.#host.visible && !this.#seenVisible) ||
      (this.#host.isFocused && !this.#seenFocused)
  );

  /** The session has moved on from the rows as last built. */
  readonly #behind = (): boolean =>
    untrack(() => this.printOf() !== this.builtPrint);

  /**
   * From the switch until the append lands — what the tail indicator shows.
   * Longer than the hold itself: the fold happens after it ends, and the
   * indicator should stay until it has.
   */
  catching = $state(false);

  /**
   * What the session looked like when these rows were last built.
   *
   * Coming back to a conversation used to rebuild every row and re-render
   * them — markdown parsed, code highlighted — whether or not a single word
   * had arrived while it was away. Measured on a real switch: one 256ms task
   * with the main thread blocked for all of it, which is the delay a reader
   * feels as the tab "sticking".
   *
   * Nothing that has not changed needs rebuilding. When the print matches,
   * the SAME array is returned, so the keyed each sees identical rows, no
   * component re-renders, and the pane simply becomes visible again.
   */
  builtPrint = "";

  // The history the rows stand on, unlike any other session's: the store's
  // read replacing the server's stand-in with a list of the same length is a
  // build of its own, or the ledger never sees the change and takes the first
  // turn after it for history.
  // Where the waiting messages begin and which message ends the conversation
  // before them: a read moves a row there without changing how many
  // messages there are.
  readonly printOf = (): string => {
    const settled = queuedFrom(this.#host.session.messages);
    const last = this.#host.session.messages[settled - 1];

    return (
      `${this.#host.session.history}:${this.#host.session.messages.length}:${settled}:${last?.id ?? ""}:${this.#host.session.streaming.length}:` +
      `${this.#host.session.thinkingStream.length}:${this.#host.session.busy ? 1 : 0}:${this.#host.session.pending.map((ask) => `${ask.requestId}${ask.routedTo ?? ""}`).join(",")}:` +
      `${this.#host.session.openBlock}:${this.#host.session.thinkingClosing}:${this.#host.session.currentTool?.toolId ?? ""}:${this.#host.session.sdkStatus}:${this.#host.session.lastCompaction?.at ?? ""}:${this.#host.session.cursor === null ? 0 : 1}:` +
      `${last?.metadata?.sendFailed ?? ""}:${this.#host.session.rev}:${this.noteOver()?.at ?? ""}`
    );
  };

  /** The away note standing over the composer: the rows come down into its room as it goes (SendSlides `noteFoot`). */
  readonly noteOver = (): AwayNote | undefined =>
    awayNotesStore.on(this.#host.session.instanceId);

  /** That note as the last build saw it. */
  builtNote: AwayNote | undefined;

  // @kept the last build stands until it is drawn (`#undrawn`), and while the session says the same
  readonly built = $derived.by<Built>(() => {
    track(this.secondStep);
    track(this.fronted);
    // The switch flush paints what is already there; the catch-up comes
    // after the paint, once the rise has been answered (the switch's effect).
    if (this.#risen && this.primed && this.#behind()) {
      return this.#standing();
    }
    // Nobody sees it: nothing it holds is drawn again until it is shown,
    // whatever else moved meanwhile (the session, a step of a fold, a second
    // step, a page in front). The rise that shows it folds in all of it,
    // behind that switch's paint.
    if (!(this.#host.visible || this.#host.isFocused) && this.primed) {
      return this.#standing();
    }
    // A pane born off screen would otherwise hold an empty transcript until it
    // was first looked at, so the first build never consults the tier.
    if (!this.#host.isFocused && this.primed) {
      // Read, not used: this is `built`'s reactive dependency on the unfocused
      // tier's own clock — its change is what re-runs this branch to re-check
      // the print, in place of the tracked reads `untrack` below hides.
      track(this.rebuildTick);
      return untrack(this.rebuild);
    }
    // The print is the whole of what a focused build depends on: the live
    // tail's fields and the store's revision of the rows (`session.rev`),
    // which moves whenever a row is placed, moved or takes the hub's word.
    // The fold itself reads every row of the conversation, and tracked, each
    // build of a long transcript registered (and the next one compared) a
    // dependency per field per row, on every streamed frame.
    this.printOf();
    return untrack(this.rebuild);
  });

  /**
   * What the build returns once the switch and the tier have had their say.
   *
   * Reading the print tracks exactly the handful of fields that mean "there
   * is something new to draw", so an unchanged session cannot invalidate
   * this at all — and a changed one still rebuilds on the very next frame.
   * It is read BEFORE the second step of a two-step change is handed over:
   * a build that returned the second step without it depended on the bump
   * alone, and nothing the session wrote after that rebuilt the rows. A
   * session that moved between the two steps drops the second one and is
   * built afresh from the first.
   */
  rebuild = (): Built => {
    const current = this.printOf() === this.builtPrint;
    // Asked again before the last build was drawn: a second step waits for
    // the first to be on screen.
    if (current && this.#undrawn) {
      return this.#undrawn;
    }
    const caught = this.catchUp;
    this.catchUp = false;
    const next = this.pending;
    this.pending = null;
    if (next && current) {
      this.#undrawn = {
        before: this.#host.session.cursor !== null,
        rows: next.rows,
        settled: next.settled,
        shifted: frontOnly(this.frozen, next.rows),
        ended: null,
      };
      return this.#undrawn;
    }
    if (this.primed && current) {
      return this.#standing();
    }
    return this.run(caught);
  };

  /** The next build is the catch-up behind a switch's paint: what it appends is folded in steps (`foldInSteps`). */
  catchUp: boolean;

  run(caught = false): Built {
    if (this.stepping) {
      // What comes in live meanwhile is folded onto it once it is handed over.
      if (this.stepping.history === this.#host.session.history) {
        return this.#standing();
      }
      // The history moved on under the fold (another page in front, a read):
      // what it is now decides.
      this.stepping = null;
    }
    const steps = this.primed
      ? stepFold(this.#host.session, this.memo, caught)
      : null;
    if (steps) {
      this.foldInSteps(steps);
      return this.#standing();
    }
    this.builtPrint = this.printOf();
    this.#undrawn = this.build();
    return this.#undrawn;
  }

  /**
   * A PAGE IN FRONT, AND A LONG CATCH-UP, ARE FOLDED A STEP A TASK, AND
   * HANDED OVER IN ONE.
   *
   * A page of older blocks put in front of a long conversation folded every
   * message in the task its page landed in (109–432ms of script on Safari,
   * a 188ms task on Chromium's trace: transcript-holds' wheel); a tab caught
   * up after a long absence folded all its session said meanwhile in the
   * task behind the switch's paint (64–77ms frames on Safari). So
   * the rows on screen stay as they are (`#standing`), and the fold runs
   * `STEP_MS` a task, each step once a frame has painted (web.dev,
   * "Optimize long tasks"; `requestAnimationFrame` then `setTimeout`, the
   * yield every engine has: `scheduler.yield` is not in Safari, MDN
   * "Limited availability"). The build after the last step takes its memo,
   * draws the rows from it at once, and hands a page in front to virtua with
   * its `shift` in that one flush: rows added in front only, the one change
   * `shift` is for (inokawa/virtua#284).
   */
  stepping: StepFold | null = null;

  /** Bumped when a page in front is folded: the build's dependency on it. */
  fronted = $state(0);

  foldInSteps(steps: StepFold): void {
    this.stepping = steps;
    let folded = false;
    const step = () =>
      requestAnimationFrame(() =>
        setTimeout(() => {
          if (this.stepping !== steps) {
            return;
          }
          // The hand-over in a task of its own: behind the last step, it
          // was that step and the drawing of the rows in one.
          if (!folded) {
            folded = steps.step(STEP_MS);
            step();
            return;
          }
          this.handOver(steps);
        })
      );
    step();
  }

  /**
   * The stepped fold's rows, handed to the build (`fronted`). virtua's
   * buffer stands through it (MountedRows `buffer`): the rows above the
   * view are mounted and measured half a screen before a wheel brings them
   * in, landing or not. Put at none here and stepped back up over eight
   * tasks (about half a second), a wheel in that window brought rows into
   * the view that virtua mounted behind the scroll at `ROW_ESTIMATE`, drawn
   * hidden until measured: scroll-lab, Chromium wheel at 1440, the overscan
   * above the view down to 0-160px within 600ms of a landing and 3-26
   * frames a run with a row in view at its estimate; standing, 400px at
   * least and none. Handing over with it costs no longer frame: the longest
   * frame within ten of a landing, median 26-29ms a run before, 24-26ms.
   */
  handOver(steps: StepFold): void {
    this.memo = steps.memo();
    this.stepping = null;
    // The page that ends the conversation's pages takes the strip before
    // the list with it (`Built.before`), in this same flush: the rows on
    // screen are put back where they stood behind both (ListWhole
    // `holdView`, heard as virtua writes the list's new height).
    this.fronted += 1;
  }

  build(): Built {
    // The card over the foot went: the rows come down after it, each from
    // where it is drawn now.
    const note = this.noteOver();
    if (this.builtNote !== undefined && note === undefined) {
      this.#host.slides.noteFoot();
    }
    this.builtNote = note;
    const folded = buildRowsFrom(this.#host.session, this.memo);
    const { rows: next } = folded;
    ({ memo: this.memo } = folded);
    const settled = folded.memo.drawn.rows;
    this.#host.arrivals.ledger(folded);
    this.#host.slides.noteMoves(this.frozen, next, folded.ended, settled);
    // FRONT-CHANGE DETECTION for virtua's `shift` mode: an older history chunk
    // arriving puts new rows ABOVE everything on screen — without `shift`,
    // virtua keeps the scroll OFFSET and the content lurches toward the top
    // (the post-SSR "jumps to the top then back" flash). The read that
    // replaces the server's tail can also START later than it did, dropping
    // rows in front: virtua keeps its sizes by index, so without `shift` every
    // row on screen landed on an index with no size, hid, and reappeared
    // measured somewhere else (0.66 at 1440). Either is exact: the rows on
    // screen are the same, in the same order, to the end of the list.
    // Returned WITH the rows so the Virtualizer reads both in the same flush.
    //
    // Only once LANDED. Before the first landing there is no position to
    // keep — `land` teleports to the tail regardless — and asking for a shift
    // then is worse than useless: virtua has not attached its scroller yet
    // (that waits a tick after mount), so the anchoring jump stays pending
    // until the landing's own write has already put the scroller at its
    // maximum. Applied on top of that, the jump is clamped, fires no scroll
    // event, and virtua's range stays latched at empty until the reader
    // scrolls — a switched-to pane with a sized box and not one row in it.
    const landedNow = untrack(() => this.#host.landed);
    const shifted = landedNow && frontOnly(this.frozen, next);
    // TWO STEPS. The read that replaces the server's tail with the live
    // session's can change both ends at once: rows dropped or added in
    // front, and the live row arriving at the end. virtua's `shift` moves
    // its sizes at ONE end per update, and with neither the rows on screen
    // lost their sizes, hid, and reappeared measured somewhere else (0.66
    // mid-turn at 1440). So the end goes first — the rows before it
    // untouched, their sizes where they were — and the front once that is
    // drawn, as the shift it is. Both land before the paint.
    if (landedNow && !shifted) {
      const was = tailStart(this.frozen);
      const now = tailStart(next);
      // The same settled rows, or as many, is no change in front: asked
      // before copying either.
      if (
        settled !== this.frozenSettled &&
        was !== now &&
        frontOnly(this.frozen.slice(0, was), next.slice(0, now))
      ) {
        this.pending = { rows: next, settled };
        return {
          before: this.#host.session.cursor !== null,
          rows: [...this.frozen.slice(0, was), ...next.slice(now)],
          // The last build's settled rows, still in front: a tail never
          // holds a settled row (rows.ts `tailRows`).
          settled:
            this.frozenSettled.length <= was ? this.frozenSettled : NO_ROWS,
          shifted: false,
          ended: folded.ended,
        };
      }
    }
    return {
      before: this.#host.session.cursor !== null,
      rows: next,
      settled,
      shifted,
      ended: folded.ended,
    };
  }

  /** The append has landed: the rows on screen are the session's again, and the indicator under them has nothing left to wait for. */
  #caughtUp(): void {
    untrack(() => {
      if (!((this.#risen && this.#behind()) || this.stepping)) {
        this.catching = false;
      }
    });
  }

  readonly rows = $derived.by(() => this.built.rows);

  /**
   * How many rows there are, apart from the rows themselves: every build is
   * a new list, a streamed word's included, and what asks for an older page
   * cares only when a page has changed how many there are.
   */
  readonly rowCount = $derived.by(() => this.rows.length);

  constructor(host: RowBuildHost) {
    this.#host = host;
    this.primed = false;
    this.catchUp = false;

    onDestroy(() => {
      this.stepping = null;
    });

    /**
     * Take a turn in the rotation while on screen and unfocused, beside the
     * pane being read, and give it back on focus. Hidden, it takes none: it
     * draws nothing until it is shown, and folds in what came meanwhile
     * behind that switch's paint. The fingerprint is every cheap
     * O(1) reading that means "there is something new to draw" —
     * deliberately not a deep comparison, because the point is to skip the
     * expensive build, not to do an expensive check first.
     */
    $effect(() => {
      if (this.#host.isFocused || !this.#host.visible) {
        return;
      }
      return rebuildScheduler.join(
        this.#host.session.instanceId,
        this.printOf,
        () => {
          this.rebuildTick += 1;
        }
      );
    });

    // Side effects that the derived CANNOT carry (Svelte forbids writes inside
    // $derived). An $effect runs after the derived is read but before the DOM
    // renders, so the bookkeeping stays in sync with what the Virtualizer sees.
    $effect(() => {
      const { built } = this;
      if (built !== this.#drawn) {
        this.#drawn = { ...built, shifted: false, ended: null };
      }
      if (built === this.#undrawn) {
        this.#undrawn = null;
      }
      this.primed = true;
      // Its first step is on screen: the second is handed over, before the paint.
      if (this.pending && !this.#undrawn) {
        untrack(() => {
          this.secondStep += 1;
        });
      }
      this.#caughtUp();
      // The update is in: what it moved starts where it was drawn.
      if (this.#host.slides.beforeMove) {
        untrack(this.#host.slides.slideMoves);
      }
    });

    /**
     * The switch itself: a build that meets the rising edge of `visible` or
     * `focused` with something to catch up on holds the rows for this flush,
     * and the catch-up is set going here, behind its paint. It is the build
     * that decides to hold, not an `$effect.pre` ahead of it: in async mode
     * Svelte runs a flush's dirty block effects (`{#if}`, `{#each}`) as it
     * walks the tree and every `$effect.pre` after the walk, and those
     * blocks read the rows. A pre-effect's hold came after the build it was
     * meant to stop — a tab's whole history folded and shifted in front, and
     * virtua's 4767px scroll correction written, inside the release of the
     * swipe that opened it.
     *
     * The delay is `requestAnimationFrame` THEN `setTimeout(0)`, not either
     * alone. A rAF callback runs at the top of the next frame, before that
     * frame paints, and Svelte flushes the state change it makes in a
     * microtask right behind it — still before the paint, which is exactly
     * the blocking this exists to avoid. `setTimeout(0)` alone is a
     * macrotask the browser may run within the same frame interval, ahead of
     * its rendering step. The pair pins the work to the far side of one real
     * paint.
     *
     * Nothing is held when the print already matches: a pane whose rows are
     * current simply becomes visible, with no indicator to flash.
     */
    $effect(() => {
      const { isFocused, visible } = this.#host;
      const seen = () => {
        this.#seenVisible = visible;
        this.#seenFocused = isFocused;
      };
      if (!(this.#risen && this.#behind())) {
        seen();
        this.#caughtUp();
        return;
      }
      this.catching = true;
      let task: ReturnType<typeof setTimeout> | undefined;
      const frame = requestAnimationFrame(() => {
        task = setTimeout(() => {
          this.catchUp = true;
          seen();
        }, 0);
      });
      return () => {
        cancelAnimationFrame(frame);
        clearTimeout(task);
      };
    });
  }
}
