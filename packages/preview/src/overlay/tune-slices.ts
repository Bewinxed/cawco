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
 * How long a step's items may run before the step ends at the next item,
 * ms ({@link stepSpent}): items cost unevenly, and a slice predicts its
 * next step from the one before. A probe build's step of eight rules ran
 * 0.3 to 15 ms in Nightly as Tune turned on (machine load 41 to 119): one
 * of a theme's rule of 103 declarations and 33 selectors, or of a rule
 * whose selectors nest `:is()` and `:not()`, after a slice of cheap ones
 * made a task of 12.7 to 13.4 ms. Cut by the clock too, its steps over 2
 * ms were 2 to 5 a load where they had been 5 to 14 (4 loads each, machine
 * load 36 to 50).
 */
const STEP_MS = 1;
/** When the step of a slice that runs now began, ms. */
let stepAt = 0;
/** Whether the step that runs now has run its time ({@link STEP_MS}): a loop's next item starts a step of its own. */
export const stepSpent = (): boolean => performance.now() - stepAt >= STEP_MS;

/**
 * How long after the start of the page's last frame Tune's turns may begin
 * in Firefox before they wait for the next one, ms: with the slice that
 * begins last ({@link SLICE_MS}), they end before a 60 Hz frame's 16.7 ms
 * are up. Gecko draws a frame in a refresh tick, which runnables queued
 * ahead of it delay: Tune's turns back to back left frames 33 to 65 ms
 * apart as it armed (Nightly 164, E6). Turning Tune on with 400 rows more,
 * the longest frame gap: an idle of 4 ms every 12 ms of turns, which drew
 * a frame only where the tick fell in it, 25 to 34 ms; the next frame waited
 * for after 12 ms counted from the last one's paint, 22 to 30 ms; counted
 * from its start as here, 23 to 24 ms, the arming 575 to 733 ms long
 * instead of 376 to 506.
 */
const GECKO_RUN_MS = 8;
/**
 * How long after its start the page's own frame may have run in Firefox,
 * ms, for a turn of Tune's to follow it before the next frame: a frame
 * that restyled for this long (the 400 rows' marks, 12 to 17 ms in
 * Nightly) leaves the next one due within the time a turn takes, and the
 * turn waits for that frame instead. Turning Tune on with 400 rows more,
 * the frames 30 ms apart were the page's style flush of 400 elements with
 * a turn of Tune's after it before the next tick (E6).
 */
const GECKO_LATE_MS = 12;
/** How many frames in a row a turn waits out in Firefox ({@link GECKO_LATE_MS}) before it goes on regardless: Tune's work gets a turn every few frames however busy the page is. */
const GECKO_WAITS = 3;
/** When the page's last frame between Tune's turns began, ms (its animation frame's time). */
let frameAt = 0;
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
    performance.now() - frameAt > GECKO_RUN_MS
  ) {
    // The frame's callbacks run before it is drawn: the turn goes on in a task after them, unless the frame ran so long that the next is due first.
    return new Promise((resolve) => {
      let waited = 0;
      const after = (time: number) => {
        frameAt = time;
        posted(() => {
          if (
            performance.now() - frameAt > GECKO_LATE_MS &&
            waited < GECKO_WAITS
          ) {
            waited += 1;
            requestAnimationFrame(after);
            return;
          }
          resolve();
        });
      };
      requestAnimationFrame(after);
    });
  }
  return messageTask();
};

/** A new task, by a message, and no frame waited for: for work on a page nobody waits on a frame of (the guides' read of a drawing, which stands still). */
export const messageTask = (): Promise<void> =>
  new Promise((resolve) => {
    posted(resolve);
  });

/** `then` in a task of its own, by a message. */
const posted = (then: () => void): void => {
  const { port1, port2 } = new MessageChannel();
  port1.onmessage = () => {
    port1.close();
    then();
  };
  port2.postMessage(null);
};

/**
 * Runs each job it is given once the one before it has ended, however that
 * ended: for work spread over tasks that leaves something standing on the
 * page between them, which another run of it would take for the page's.
 */
export const inTurn = (): (<T>(job: () => Promise<T>) => Promise<T>) => {
  let last: Promise<unknown> = Promise.resolve();
  return (job) => {
    const mine = last.then(job, job);
    last = mine;
    return mine;
  };
};

/** What a step of {@link sizedSteps} is sized to run, ms: under a slice's, as one of its items may cost twice another's. */
const SIZED_MS = 4;
/** The most items a step of it reads, where the ones before cost next to nothing: sixteen chips are 32 ms of Chromium's at 4x. */
const SIZED_ITEMS = 16;
/**
 * `items` read a few a step, where what one costs isn't known ahead: an
 * element read with a drawing taken off it, or put on, is restyled with all
 * inside it that inherits, 2 ms of Chromium's at 4x for a chip and 40 for
 * the 614 elements of an empty state's figure. The first step takes one, and
 * each next as many as fit {@link SIZED_MS} at what the last cost each, at
 * most {@link SIZED_ITEMS}. Each step ends its task ({@link CUT}): the next style asked
 * for pays the walk of the page's layers its layout left due in WebKit,
 * 13 ms with 400 rows more in the dashboard's rail, which the frame between
 * them takes. Ends early where `read` says `stop`.
 */
export function* sizedSteps<T>(
  items: readonly T[],
  read: (batch: T[]) => "stop" | undefined
): Steps<void> {
  let size = 1;
  for (let at = 0; at < items.length;) {
    yield CUT;
    const from = performance.now();
    const batch = items.slice(at, at + size);
    if (read(batch) === "stop") {
      return;
    }
    at += batch.length;
    const each = Math.max(performance.now() - from, 0.1) / batch.length;
    size = Math.max(1, Math.min(SIZED_ITEMS, Math.floor(SIZED_MS / each)));
  }
}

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
export function sliced<T>(
  steps: Steps<T>,
  live?: undefined,
  turn?: () => Promise<void>
): Promise<T>;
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
    stepAt = began;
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
