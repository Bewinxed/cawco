/**
 * The rebuild scheduler: how several transcripts share one screen.
 *
 * A transcript that nobody is looking at reads its session only when its
 * turn comes round here, at the slow tier (the freeze in `Transcript.svelte`
 * holds between turns). A transcript the reader IS looking at rebuilds its
 * rows on every streamed frame, which is what makes a live turn feel live.
 * The grid introduces a third case: a pane that is genuinely on screen but is
 * not the one being worked in.
 *
 * Rebuilding those the same way the focused pane is rebuilt does not scale.
 * The measured cost of one large transcript's rebuild is ~3.6ms — 1.09s of
 * script across 300 streamed frames, the number recorded in Transcript's own
 * freeze comment. Four visible panes reacting to their own streams would put
 * roughly 14ms of row-building inside single frames, which is a dropped frame
 * every time two of them are busy at once.
 *
 * So the unfocused ones take turns. A pane's turn is asked for when its
 * session changes (its fingerprint, watched), and turns come round no closer
 * than the cadence, each bumping AT MOST ONE pane, round-robin, and only if
 * its session actually changed since it last built. The cost is therefore
 * bounded by the cadence rather than by how many panes are open or how fast
 * their agents are talking: one ~3.6ms rebuild per slot, whatever else is
 * happening. While nothing changes, nothing runs: a timer polling every
 * pane four times a second for nothing new woke an idle page 40 times in
 * 10 s with one pane unfocused.
 *
 * What deliberately does NOT wait for a turn: anything the reader needs to
 * notice. A parked permission renders from `session.pending` outside the
 * frozen region, so an unfocused pane's "needs you" is never a quarter-second
 * late. This schedules the transcript, not the alarm.
 *
 * Why not requestAnimationFrame: rAF bounds WHEN work runs, not how much of
 * it. Four dirty panes in one frame is the same spike, merely aligned to it.
 * Why not requestIdleCallback: it starves under sustained streaming, which is
 * exactly the case that needs bounding. Why not a cheaper tail-only build for
 * unfocused panes: a second row builder has to agree with the real one about
 * keys, or settle-continuity and prepend detection break in ways that only
 * show up as a flicker much later.
 */

import { untrack } from "svelte";

/**
 * How often a turn comes up. Our choice: 4Hz keeps a peripheral transcript
 * visibly alive while bounding the cost to one rebuild per slot — about 1.4%
 * of a core at the measured 3.6ms. The worst case a pane waits is this times
 * the number of unfocused panes (one second at four of them), which is fine
 * for a transcript nobody is reading and would not be for one they are.
 */
const CADENCE = 250;

/**
 * How many rounds a hidden pane sits out between turns. Our choice: every
 * fourth, so a pane nobody can see keeps up at 1Hz — enough that the switch
 * to it usually finds nothing left to fold, and a quarter of the cost of a
 * pane that is on screen. A hidden pane rebuilds warm rather than freezing
 * because the switch is what used to pay for everything it missed, in the
 * one flush that had to paint at once.
 */
const HIDDEN_EVERY = 4;

/** How a registrant's turn comes round: on screen but unfocused, or off screen entirely. */
export type Tier = "visible" | "hidden";

interface Registrant {
  /** Invalidate this pane's rows, once. */
  bump: () => void;
  /** Cheap state summary; a rebuild is skipped unless this changed. */
  fingerprint: () => string;
  last: string;
  tier: Tier;
  /** Its fingerprint has moved since it last built: it wants a turn. */
  dirty: boolean;
  /** Stops watching its fingerprint. */
  unwatch: () => void;
}

const registry = new Map<string, Registrant>();
let timer: ReturnType<typeof setTimeout> | null = null;
/** When the last turn came round, so the next is no sooner than the cadence. */
let lastTurn = Number.NEGATIVE_INFINITY;
/** Where the round-robin got to, so one busy pane cannot starve the rest. */
let cursor = 0;
/** Which round this is, so the hidden tier can be considered every Nth. */
let round = 0;

/** A turn, the cadence after the last one, while any pane wants one; none while none does. */
function schedule(): void {
  if (timer !== null || typeof window === "undefined") {
    return;
  }
  if (![...registry.values()].some((entry) => entry.dirty)) {
    return;
  }
  timer = setTimeout(tick, Math.max(0, lastTurn + CADENCE - performance.now()));
}

/**
 * Watches `entry`'s fingerprint: as it moves from what the pane last built
 * from, the pane wants a turn. Read in a root of its own, so the
 * transcript's joining effect never depends on what the fingerprint reads
 * (`join`).
 */
function watch(entry: Registrant): () => void {
  return $effect.root(() => {
    $effect(() => {
      const now = entry.fingerprint();
      untrack(() => {
        if (now !== entry.last && !entry.dirty) {
          entry.dirty = true;
          schedule();
        }
      });
    });
  });
}

function tick(): void {
  timer = null;
  lastTurn = performance.now();
  const ids = [...registry.keys()];
  if (ids.length === 0) {
    return;
  }
  round += 1;
  const hiddenToo = round % HIDDEN_EVERY === 0;
  turn(ids, hiddenToo);
  schedule();
}

function turn(ids: string[], hiddenToo: boolean): void {
  // One pass, one rebuild: walk from where we left off and stop at the first
  // pane with something new to show. Walking the whole ring would hand every
  // dirty pane a rebuild in the same tick, which is the spike this exists to
  // prevent.
  for (let i = 0; i < ids.length; i += 1) {
    const id = ids[(cursor + i) % ids.length];
    const entry = registry.get(id);
    if (!entry) {
      continue;
    }
    if (!entry.dirty || (entry.tier === "hidden" && !hiddenToo)) {
      continue;
    }
    entry.dirty = false;
    const now = untrack(entry.fingerprint);
    if (now === entry.last) {
      continue;
    }
    entry.last = now;
    cursor = (cursor + i + 1) % ids.length;
    entry.bump();
    return;
  }
  cursor = 0;
}

/** Lets go of `entry` under `id`, if it is still the one there; the timer stops with the last want. */
function leave(id: string, entry: Registrant): void {
  if (registry.get(id) !== entry) {
    return;
  }
  registry.delete(id);
  entry.unwatch();
  if (timer !== null && ![...registry.values()].some((one) => one.dirty)) {
    clearTimeout(timer);
    timer = null;
  }
}

export const rebuildScheduler = {
  /**
   * Take a turn in the rotation. Called by a transcript that is not focused —
   * on screen beside the one being read, or hidden behind it; the returned
   * function gives the turn back.
   *
   * The first fingerprint is recorded rather than acted on: the pane has just
   * built its rows, or is about to catch up on its own account, so a rebuild
   * on the next tick would be work for an unchanged picture.
   *
   * It is read untracked. A transcript joins from its own `$effect`, and a
   * fingerprint read there made every field it reads that effect's
   * dependency: each change re-ran the effect, which joined again with the
   * changed fingerprint as `last`, so no tick ever saw a change and no
   * unfocused transcript was rebuilt after it joined (Caw's dock froze on
   * a conversation's first words, 2026-10-16).
   *
   * The turn given back is this registrant's alone: a pane joining under
   * the same id (a new pane mounted as the last one goes) keeps
   * its own.
   */
  join(
    id: string,
    fingerprint: () => string,
    bump: () => void,
    tier: Tier = "visible"
  ): () => void {
    const entry: Registrant = {
      fingerprint,
      bump,
      last: untrack(fingerprint),
      tier,
      dirty: false,
      unwatch: () => undefined,
    };
    registry.get(id)?.unwatch();
    registry.set(id, entry);
    entry.unwatch = watch(entry);
    return () => leave(id, entry);
  },

  /**
   * One turn, once: `run` is called the next time a turn at `tier` comes
   * round, in place of a rebuild, and the registrant leaves the rotation.
   * For work that has to happen once and must not land in whatever task
   * made it possible — a hidden pane's transcript built when its history
   * read comes in. The returned function withdraws it before its turn.
   */
  once(id: string, run: () => void, tier: Tier = "hidden"): () => void {
    const entry: Registrant = {
      fingerprint: () => "due",
      last: "",
      tier,
      dirty: true,
      unwatch: () => undefined,
      bump: () => {
        leave(id, entry);
        run();
      },
    };
    registry.get(id)?.unwatch();
    registry.set(id, entry);
    schedule();
    return () => leave(id, entry);
  },

  /**
   * Bring one pane's rows up to date now, out of turn — called when the reader
   * reaches for its tab. Pointer-enter and pointer-down both come before the
   * click that switches, so the rebuild lands in that gap and the switch
   * itself finds nothing to catch up on: one paint, not a held frame followed
   * by a second update. No-op for a pane that is current or not taking turns.
   */
  prepare(id: string): void {
    const entry = registry.get(id);
    if (!entry) {
      return;
    }
    entry.dirty = false;
    const now = untrack(entry.fingerprint);
    if (now === entry.last) {
      return;
    }
    entry.last = now;
    entry.bump();
  },

  /** How many panes are currently taking turns. For tests and diagnostics. */
  get size(): number {
    return registry.size;
  },

  /** The cadence, so a test can reason about the bound rather than guess it. */
  get cadence(): number {
    return CADENCE;
  },
};
