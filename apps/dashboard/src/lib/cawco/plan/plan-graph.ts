/**
 * What waits on what among a plan's open tasks (plan-line.ts `PlanTask.waits`),
 * as the rows and the lines its graph draws (PlanGraph). Each task that waits
 * has one line of its own, which nothing else runs in: it starts at the first
 * task it waits on, joins every other one on the way, and ends in it. A plan
 * where nothing waits on another has no line, so it is the list it is.
 */
import type { PlanTask } from "./plan-line";

/**
 * The tasks in the order they are read: by the place of each (`placeOf`,
 * standing.ts: what waits on the person first), those of one place in the
 * plan's own order, and never one over a task it waits on. A task another
 * waits on stands no later than that one's place, so what waits on the
 * person comes first with only what it waits on over it.
 */
export function inOrder(
  tasks: readonly PlanTask[],
  placeOf: (task: PlanTask) => number
): PlanTask[] {
  const places = new Map<string, number>();
  const settle = (task: PlanTask, place: number) => {
    if (place >= (places.get(task.id) ?? Number.POSITIVE_INFINITY)) {
      return;
    }
    places.set(task.id, place);
    for (const before of tasks) {
      if (task.waits.includes(before.id)) {
        settle(before, place);
      }
    }
  };
  for (const task of tasks) {
    settle(task, placeOf(task));
  }
  const left = [...tasks].sort(
    (a, b) => (places.get(a.id) ?? 0) - (places.get(b.id) ?? 0)
  );
  const order: PlanTask[] = [];
  while (left.length > 0) {
    // Tasks that wait on each other in a ring have no first: the plan's order stands.
    const next = Math.max(
      0,
      left.findIndex(
        (task) => !task.waits.some((id) => left.some((one) => one.id === id))
      )
    );
    order.push(...left.splice(next, 1));
  }
  return order;
}

/** One task's line: it starts at each task of `from` and ends in the task whose line it is. */
export interface WaitLine {
  /** What it waits on, by id, each above it. */
  from: string[];
  /** How far out from the marks it runs, 0 the nearest. */
  lane: number;
  /** The task that waits, whose line it is. */
  of: string;
}

/**
 * The lines among `rows`, and how many lanes they take (PlanLines draws
 * them). A shorter line runs nearer the marks, so a longer one goes round
 * it, and a lane is taken again only in a later row than the one its last
 * line ended in: two lines never meet in a row and read as one.
 */
export function linesOf(rows: readonly { id: string; waits: string[] }[]): {
  lanes: number;
  lines: WaitLine[];
} {
  const at = new Map(rows.map((row, i) => [row.id, i]));
  const spans = rows
    .flatMap((row, end) => {
      const from = row.waits.filter((id) => (at.get(id) ?? end) < end);
      const start = Math.min(...from.map((id) => at.get(id) ?? end));
      return from.length > 0 ? [{ end, from, of: row.id, start }] : [];
    })
    .sort((a, b) => a.end - a.start - (b.end - b.start) || a.start - b.start);
  const taken: { end: number; start: number }[][] = [];
  const lines = spans.map(({ end, from, of, start }): WaitLine => {
    const free = taken.findIndex((runs) =>
      runs.every((run) => run.end < start || run.start > end)
    );
    const lane = free === -1 ? taken.length : free;
    taken[lane] = [...(taken[lane] ?? []), { end, start }];
    return { from, lane, of };
  });
  return { lanes: taken.length, lines };
}
