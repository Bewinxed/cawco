/**
 * A label that says how long ago something was ("4m", "2h"), drawn again
 * only when its own words change: each label waits for its own next change
 * (the minute, the hour it crosses), never on one clock every label reads.
 *
 * Read in a template or a derived, `dueText(at, format)` answers the words
 * for now and subscribes the reader to the moment they next differ. Labels
 * whose next change falls in the same `GRAIN` share one timer. On one clock
 * of the home (home-state `clock`, every 15 s) every age on the page, and
 * everything else that read the clock, was drawn again on each tick, its
 * words changed or not: the phone's board took 23-37ms a tick, then the
 * rail's 16ms refresh it set off (iOS 27.2 Simulator).
 *
 * `format(at, now)` must only ever move on as `now` grows (each text,
 * once passed, never comes back): the next change is searched for. The
 * same holds anything else read off the time (`dueValue`): a deadline
 * passing, a machine's sync gone unanswered, a limit's reset.
 */
import { createSubscriber } from "svelte/reactivity";

/** Labels whose words change within this of each other share a wake-up, ms: a label is at most this late. */
const GRAIN = 5000;
/** The furthest ahead a label waits before it reads its words again, ms. */
const FURTHEST = 24 * 60 * 60 * 1000;

/** One wake-up a moment, shared by every label due then. */
const wakes = new Map<number, () => void>();

/** The subscription to the wake-up at `due`: it fires once, then is let go. */
function wakeAt(due: number): () => void {
  const known = wakes.get(due);
  if (known) {
    return known;
  }
  const subscribe = createSubscriber((update) => {
    const timer = setTimeout(
      () => {
        wakes.delete(due);
        update();
      },
      Math.max(0, due - Date.now())
    );
    return () => {
      clearTimeout(timer);
      wakes.delete(due);
    };
  });
  wakes.set(due, subscribe);
  return subscribe;
}

/** The first moment after `now`, to the second, at which `key(read(…))` says otherwise. */
function nextChange<T>(
  now: number,
  read: (now: number) => T,
  key: (value: T) => string
): number {
  const said = key(read(now));
  let low = now;
  let high = now + 1000;
  // Out until it says otherwise, then back in to the second it first does.
  while (key(read(high)) === said) {
    if (high - now >= FURTHEST) {
      return now + FURTHEST;
    }
    low = high;
    high = now + (high - now) * 2;
  }
  while (high - low > 1000) {
    const mid = low + Math.floor((high - low) / 2000) * 1000;
    if (key(read(mid)) === said) {
      low = mid;
    } else {
      high = mid;
    }
  }
  return high;
}

/**
 * `read(now)` for now, its reader drawn again once what it reads would
 * change (`key`, its words by default): anything read off the time, an
 * age, a deadline passing, a limit's reset counting down. `read` must only
 * ever move on as `now` grows (each value, once passed, never comes back),
 * and read nothing else that changes with time.
 */
export function dueValue<T>(
  read: (now: number) => T,
  key: (value: T) => string = (value) => String(JSON.stringify(value))
): T {
  const now = Date.now();
  const due = Math.ceil(nextChange(now, read, key) / GRAIN) * GRAIN;
  wakeAt(due)();
  return read(now);
}

/** `format(at, now)` for now, its reader drawn again once the words change. */
export function dueText(
  at: number,
  format: (at: number, now: number) => string
): string {
  return dueValue(
    (now) => format(at, now),
    (words) => words
  );
}
