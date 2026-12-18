/**
 * Tune's work cut into tasks, so the page gets its turn between them: work
 * whose cost grows with the page is written as steps, a `yield` after each
 * element, source or rule, and run in slices by the clock, or to its end
 * at once for a caller that needs the answer now. Both run the same steps,
 * so both give the same answer.
 */

/** A place where a task is always cut: the step after it costs too much to share a task with what came before it, however little that took. */
export const CUT = Symbol("cut");

/** Work as steps: each `yield` is a place to cut a task ({@link CUT} one where it is always cut), and what it returns is its answer. */
export type Steps<T> = Generator<undefined | typeof CUT, T>;

/** How long a slice runs before the page gets its turn, ms: about half the 12.5 ms a task of Tune's may take, so one whose last step ran long stays under it. */
const SLICE_MS = 6;
/** How long a slice may run with its next step, ms, where that step costs what the one before it did: under the 12.5 ms a task of Tune's may take, with room for the engine's own work in it. */
const TASK_MS = 10;

/** Gives the page its turn: `scheduler.yield()` where the engine has it, else a new task, by a message: a timer set from a timer's task waits 4 ms each time, and a pick has fifty. */
export const nextTask = (): Promise<void> => {
  const { scheduler } = globalThis as {
    scheduler?: { yield?: () => Promise<void> };
  };
  return scheduler?.yield
    ? scheduler.yield()
    : new Promise((resolve) => {
        const { port1, port2 } = new MessageChannel();
        port1.onmessage = () => {
          port1.close();
          resolve();
        };
        port2.postMessage(null);
      });
};

/** `steps` run to their end in this task. */
export function finished<T>(steps: Steps<T>): T {
  for (;;) {
    const step = steps.next();
    if (step.done) {
      return step.value;
    }
  }
}

/** `steps` run in slices, each its own task of about {@link SLICE_MS} a `turn` after the one before, the first in the caller's; null once `live` says no. */
export function sliced<T>(steps: Steps<T>): Promise<T>;
export function sliced<T>(
  steps: Steps<T>,
  live: () => boolean,
  turn?: () => Promise<void>
): Promise<T | null>;
export async function sliced<T>(
  steps: Steps<T>,
  live: () => boolean = () => true,
  turn: () => Promise<void> = nextTask
): Promise<T | null> {
  let start = performance.now();
  for (;;) {
    const began = performance.now();
    const step = steps.next();
    if (step.done) {
      return step.value;
    }
    const now = performance.now();
    // A step that cost much (a batch of measures) is likely followed by its like: the slice ends before the two share a task.
    if (
      step.value === CUT ||
      now - start >= SLICE_MS ||
      now - start + (now - began) > TASK_MS
    ) {
      await turn();
      if (!live()) {
        // What the steps put up for themselves comes down with them.
        steps.return(undefined as never);
        return null;
      }
      start = performance.now();
    }
  }
}
