import type { LoopOwner } from "@cawco/core/words/loop";

/** A run set for later threw: said in one line with its stack and the thread it ran on. */
const runFailed = (who: LoopOwner, error: unknown): void => {
  console.error(
    `[${who}] a scheduled run failed, and only that run: ${error instanceof Error ? (error.stack ?? error.message) : String(error)}`
  );
};

/** `run`, its throw said rather than left to end the process. */
export const guarded = (who: LoopOwner, run: () => void) => (): void => {
  try {
    run();
  } catch (error) {
    runFailed(who, error);
  }
};

/**
 * Runs `run` once the current step ends (a microtask), its throw said as a
 * timer's is (lifetime.ts): the hub's one way to defer work to the end of a
 * step. A bare `queueMicrotask` is a lint error
 * (scripts/lint/hub-microtasks-soon.grit): what throws there ends the hub's
 * process. It holds no state, so what must not reach the hub's (the database
 * modules the preview server reads) loads it too.
 */
export const soon = (run: () => void): void => {
  queueMicrotask(guarded("hub", run));
};
