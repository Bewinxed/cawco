import { nextTurn } from "./next-turn";

/**
 * The hub's wiring parts: a port for a dependency cycle's edge, filled once
 * by the service built later.
 */

/** An edge in the construction order's cycle: one fill, then read by name. */
export interface Port<T> {
  /** Filled once, by the service that closes the cycle. */
  fill: (value: T) => void;
  /** What was filled, or the port's silent default until then. */
  now: () => T;
}

/** A port reading `empty` until {@link Port.fill}. */
export const portOf = <T>(name: string, empty: T): Port<T> => {
  let value = empty;
  let filled = false;
  return {
    now: () => value,
    fill: (filling) => {
      if (filled) {
        throw new Error(`the hub's ${name} port was filled twice`);
      }
      filled = true;
      value = filling;
    },
  };
};

/** Something a hub that serves starts off its boot path, by name in its list. */
export interface BootStep {
  name: string;
  run: () => void;
}

/**
 * Starts the serving hub's work once it listens, each step in the list's
 * order and on a turn of the loop of its own (next-turn.ts `nextTurn`), so
 * the requests and frames waiting are answered between them; settles once
 * every step has begun. A step that throws is said with its name, and the
 * steps after it still begin, as a timer's failed run is (lifetime.ts).
 * On a copy of the live database (2026-12-10) these steps held the loop
 * 7.6 s in one piece before the hub listened, out of its 11.5 s start.
 */
export const runBootSteps = async (
  steps: readonly BootStep[]
): Promise<void> => {
  for (const { name, run } of steps) {
    await nextTurn();
    try {
      run();
    } catch (error) {
      console.error(
        `[hub] the start's step "${name}" failed, and only it: ${error instanceof Error ? (error.stack ?? error.message) : String(error)}`
      );
    }
  }
};
