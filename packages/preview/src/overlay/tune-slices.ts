/**
 * Tune's work cut into tasks, so the page gets its turn between them: work
 * whose cost grows with the page is written as steps, a `yield` after each
 * element, source or rule, and run in slices by the clock, or to its end
 * at once for a caller that needs the answer now. Both run the same steps,
 * so both give the same answer.
 */

/** Work as steps: each `yield` is a place to cut a task, and what it returns is its answer. */
export type Steps<T> = Generator<void, T>;

/** How long a slice runs before the page gets its turn, ms: about half the 12.5 ms a task of Tune's may take, so one whose last step ran long stays under it. */
const SLICE_MS = 6;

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
    const step = steps.next();
    if (step.done) {
      return step.value;
    }
    if (performance.now() - start >= SLICE_MS) {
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
