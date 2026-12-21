/**
 * Tune's work cut into tasks, so the page gets its turn between them: work
 * whose cost grows with the page is written as steps, a `yield` after each
 * element, source or rule, and run in slices by the clock, or to its end
 * at once for a caller that needs the answer now. Both run the same steps,
 * so both give the same answer.
 */

import { engine } from "./engine";

/** A place where a task is always cut: the step after it costs too much to share a task with what came before it, however little that took. */
export const CUT = Symbol("cut");

/** Work as steps: each `yield` is a place to cut a task ({@link CUT} one where it is always cut), and what it returns is its answer. */
export type Steps<T> = Generator<undefined | typeof CUT, T>;

/** How long a slice runs before the page gets its turn, ms: about half the 12.5 ms a task of Tune's may take, so one whose last step ran long stays under it. */
const SLICE_MS = 6;
/** How long a slice may run with its next step, ms, where that step costs what the one before it did: under the 12.5 ms a task of Tune's may take, with room for the engine's own work in it. */
const TASK_MS = 10;
/**
 * What a step of a kind of work not yet run to its end on this page is
 * taken to cost, ms: a first run's has no measure of its own, and its code
 * runs for the first time. Ours: a pick's selection on a fresh page in
 * WebKit with 400 rows more, a step of 6.4 to 6.7 ms where the same steps
 * took half that on the next pick, so a slice that had spent 6 ms before
 * it made a task of 12.6 ms.
 */
const FIRST_RUN_MS = 6;
/** The kinds of work (a generator function's steps) run to their end on this page: a kind not yet run has no measured step. */
const measured = new WeakSet<object>();

/**
 * How long Tune's turns run back to back in Firefox before one waits for
 * the page's next frame, ms. Gecko draws the page's frame in a refresh
 * tick, which a runnable already queued delays: through Tune's arming at 0
 * rows more, turns taken by a message left frames 33 to 65 ms apart (Nightly
 * 164, E6); an idle of 4 ms every 12 drew a frame only where the tick fell
 * in it, and with 400 rows more left 30.7 and 32.8 ms gaps as Tune turned
 * on, its turns of 4 to 5 ms back to back past the tick.
 */
const GECKO_RUN_MS = 12;
/** When Gecko's page last drew a frame between Tune's turns, ms. */
let drewAt = 0;

/**
 * Gives the page its turn, its frames included: a new task, by a message, in
 * every engine, and in Firefox, once every {@link GECKO_RUN_MS}, the task
 * after the page's next frame. A `scheduler.yield()` continuation runs ahead of the frame in
 * Chromium (task_priority.h: `kNormalPriorityContinuation` above
 * `kNormalPriority`), which draws only once 100 ms have gone by without one
 * (main_thread_scheduler_impl.cc, `kDefaultRenderingStarvationThreshold`):
 * frames of 118 to 132 ms while Tune armed at 4x CPU, none over 50 ms with a
 * message. `scheduler.postTask` is in no WebKit, and a timer set from a
 * timer's task waits 4 ms each time, where a pick has fifty.
 */
export const nextTask = (): Promise<void> => {
  if (
    engine === "gecko" &&
    !document.hidden &&
    performance.now() - drewAt > GECKO_RUN_MS
  ) {
    // The frame's callbacks run before it is drawn: the turn goes on in a task after them.
    return new Promise((resolve) => {
      requestAnimationFrame(() => {
        posted(() => {
          drewAt = performance.now();
          resolve();
        });
      });
    });
  }
  return new Promise((resolve) => {
    posted(resolve);
  });
};

/** `then` in a task of its own, by a message. */
const posted = (then: () => void): void => {
  const { port1, port2 } = new MessageChannel();
  port1.onmessage = () => {
    port1.close();
    then();
  };
  port2.postMessage(null);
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

/**
 * `steps` run in slices, each its own task of about {@link SLICE_MS} a
 * `turn` after the one before, the first in the caller's; null once `live`
 * says no. Each next step is taken to cost what the one before it did, and
 * where its `kind` (by default the generator function the steps are of) has
 * not yet run to its end on this page, at least {@link FIRST_RUN_MS}.
 */
export function sliced<T>(steps: Steps<T>): Promise<T>;
export function sliced<T>(
  steps: Steps<T>,
  live: () => boolean,
  turn?: () => Promise<void>,
  kind?: object
): Promise<T | null>;
export async function sliced<T>(
  steps: Steps<T>,
  live: () => boolean = () => true,
  turn: () => Promise<void> = nextTask,
  kind: object = Object.getPrototypeOf(steps)
): Promise<T | null> {
  const first = !measured.has(kind);
  let start = performance.now();
  for (;;) {
    const began = performance.now();
    const step = steps.next();
    if (step.done) {
      measured.add(kind);
      return step.value;
    }
    const now = performance.now();
    const next = first ? Math.max(now - began, FIRST_RUN_MS) : now - began;
    // A step that cost much (a batch of measures) is likely followed by its like: the slice ends before the two share a task.
    if (
      step.value === CUT ||
      now - start >= SLICE_MS ||
      now - start + next > TASK_MS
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
