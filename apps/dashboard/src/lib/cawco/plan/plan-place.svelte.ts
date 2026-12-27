/**
 * The plan's rows hold their places while the person points at the list or
 * is in it with the keyboard: none comes, goes or moves, so a press lands on
 * what it was aimed at, and what changed in between is laid out as they
 * leave. What each row says of itself goes on being true meanwhile.
 */
import { createContext } from "svelte";
import type { PlanTask } from "./plan-line";

export class PlanPlace {
  /** The person is in the list. */
  held = $state(false);
}

export const [getPlanPlace, setPlanPlace] = createContext<PlanPlace>();

/** Each of `was`, in its place, as `now` has it; one that is no more, as it was. */
const inPlaces = <T>(
  was: readonly T[],
  now: readonly T[],
  keyOf: (one: T) => string,
  as: (was: T, now: T) => T = (_, one) => one
): T[] => {
  const live = new Map(now.map((one) => [keyOf(one), one]));
  return was.map((one) => {
    const next = live.get(keyOf(one));
    return next ? as(one, next) : one;
  });
};

/** `was` as it was laid out, each row saying what `now` has of it. */
export const inPlace = (
  was: readonly PlanTask[],
  now: readonly PlanTask[]
): PlanTask[] =>
  inPlaces(
    was,
    now,
    (task) => task.id,
    (task, next) => ({
      ...next,
      ...partsInPlace(task, next),
      todos: inPlaces(
        task.todos,
        next.todos,
        (todo) => todo.id,
        (todo, one) => ({
          ...one,
          ...partsInPlace(todo, one),
          depth: todo.depth,
        })
      ),
      waits: task.waits,
    })
  );

type Parts = Pick<PlanTask, "asks" | "holds" | "workers">;
const partsInPlace = (was: Parts, now: Parts): Parts => ({
  asks: inPlaces(was.asks, now.asks, (ask) => ask.key),
  holds: inPlaces(was.holds, now.holds, (hold) => hold.key),
  workers: inPlaces(was.workers, now.workers, (worker) => worker.id),
});
