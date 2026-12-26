/**
 * A session's plan as its tasks down one line (PlanLine): each task with its
 * state, its to-dos, who is on it and since when, and the one thing it waits
 * on. Read from what the page already holds: the plan (its steps, each
 * with what it waits on), the project's tasks (each live attempt's session)
 * and the list of what waits on the person here (waiting/rows.ts).
 */
import type { PlanStep, SessionPlan } from "@cawco/core/plan";
import type { TaskSummary } from "@cawco/core/task-views";
import { waitTarget } from "@cawco/core/wait-targets";
import type { TodoMarkState } from "#lib/components/ui/agent-mark/index.js";
import { isAsk, type WaitingRow } from "../waiting/rows";

/**
 * Where a task stands: finished, waiting on the person, its last session
 * failed or stopped, being worked on, waiting on something else, or not
 * started and free to.
 */
export type PlanTaskState =
  "done" | "needs" | "failed" | "stopped" | "moving" | "held" | "ahead";

/** A to-do under its task. */
export interface PlanTodo {
  /** How far in it stands under its task: 0 for its task's own. */
  depth: number;
  id: string;
  /** The session its work was given to, where it has one of its own. */
  session: string | null;
  /** Where it stands, as its mark says it. */
  state: TodoMarkState;
  text: string;
}

/** A session on a task: at work on it now, or the last one, where that failed or was stopped. */
export interface PlanWorker {
  /** How it ended, and why in a sentence; null while it is on it. */
  ended: { how: "failed" | "stopped"; why: string } | null;
  /** The session. */
  id: string;
  /** When it started on it, or, ended, when that was, in ms since the epoch. */
  since: number;
}

export interface PlanTask {
  /** What waits on the person, while its question is open here. */
  ask: WaitingRow | null;
  /** What it waits on that is not the person, by name. */
  heldBy: string | null;
  /** Its step's handle, which a chip names (`data-plan-row`). */
  id: string;
  name: string;
  state: PlanTaskState;
  /** Its to-dos, in the plan's order. */
  todos: PlanTodo[];
  /** The plan's open tasks it waits on, by id. */
  waits: string[];
  /** The sessions on it. */
  workers: PlanWorker[];
}

/** A stretch of the line: one task, or the finished ones folded to a count. */
export type PlanStretch =
  | { key: string; kind: "task"; task: PlanTask }
  | { key: string; kind: "finished"; tasks: PlanTask[] };

/** The most finished ones, tasks or to-dos of one task, that stand by name while others are open: more say how many. */
export const NAMED_RUN = 3;

/** The open question a step waits on the person for; null when it names none, or none still open. */
const askOf = (
  step: PlanStep,
  waiting: readonly WaitingRow[]
): WaitingRow | null => {
  const target = step.waitsOn ? waitTarget(step.waitsOn) : undefined;
  if (target?.kind !== "card") {
    return null;
  }
  return (
    waiting.find(
      (row) =>
        !isAsk(row) &&
        row.artifact.id === target.artifactId &&
        row.key.endsWith(`card:${target.card}`)
    ) ?? null
  );
};

/** Whether a step waits on the person: a card or a pin of theirs. */
const onPerson = (step: PlanStep): boolean => {
  const kind = step.waitsOn ? waitTarget(step.waitsOn)?.kind : undefined;
  return kind === "card" || kind === "pin";
};

const todoState = (step: PlanStep): TodoMarkState => {
  if (step.status === "completed") {
    return "done";
  }
  if (onPerson(step)) {
    return "needs";
  }
  return step.status === "in_progress" ? "working" : "open";
};

/** The name of the task a step waits on, as the plan or the project has it. */
const heldBy = (
  step: PlanStep,
  names: ReadonlyMap<string, string>
): string | null => {
  const target = step.waitsOn ? waitTarget(step.waitsOn) : undefined;
  return target?.kind === "task" ? (names.get(target.id) ?? target.id) : null;
};

const stateOf = (
  head: PlanStep,
  todos: readonly PlanStep[],
  workers: readonly PlanWorker[],
  waits: boolean
): PlanTaskState => {
  if (head.status === "completed") {
    return "done";
  }
  const open = [head, ...todos].filter((step) => step.status !== "completed");
  if (open.some(onPerson)) {
    return "needs";
  }
  const ended = workers.find((one) => one.ended)?.ended;
  if (ended) {
    return ended.how;
  }
  if (
    workers.length > 0 ||
    todos.some((step) => step.status === "in_progress")
  ) {
    return "moving";
  }
  if (waits) {
    return "held";
  }
  return head.status === "in_progress" ? "moving" : "ahead";
};

/** The sessions on a task: each live attempt's, else the last one's where it failed or was stopped. */
const workersOn = (task: TaskSummary): PlanWorker[] => {
  const live = task.attempts.filter((attempt) => attempt.endedAt === null);
  const [last] = task.attempts;
  if (
    live.length === 0 &&
    last &&
    (task.lastAttemptFailed || task.lastAttemptStopped)
  ) {
    return [
      {
        id: last.instanceId,
        since: last.endedAt ?? last.startedAt,
        ended: {
          how: task.lastAttemptFailed ? "failed" : "stopped",
          why: last.endedHow ?? "",
        },
      },
    ];
  }
  return live.map((attempt) => ({
    id: attempt.instanceId,
    since: attempt.startedAt,
    ended: null,
  }));
};

/** What a task still waits on, by handle: what its step says, and what its file does. */
const waitsOf = (step: PlanStep, task: TaskSummary | undefined): string[] => [
  ...new Set([
    ...(step.waitsOn ? [step.waitsOn] : []),
    ...(task?.waits ?? [])
      .filter((one) => !one.settled)
      .map((one) => one.target),
  ]),
];

/** The tasks among some waits, by id, each once: a step and its task's file may both name one. */
const tasksIn = (waits: readonly string[]): string[] => [
  ...new Set(
    waits.flatMap((wait) => {
      const target = waitTarget(wait);
      return target?.kind === "task" ? [target.id] : [];
    })
  ),
];

/** The plan's tasks in its own order, each with what stands under it. */
export function planTasks(
  plan: SessionPlan | undefined,
  tasks: readonly TaskSummary[],
  waiting: readonly WaitingRow[],
  /** The session each to-do was given to, by its step's handle. */
  given: Readonly<Record<string, string>> = {}
): PlanTask[] {
  const names = new Map(tasks.map((task) => [task.id, task.title]));
  const byId = new Map(tasks.map((task) => [task.id, task]));
  const groups: { head: PlanStep; todos: PlanStep[] }[] = [];
  for (const step of plan?.steps ?? []) {
    if (!step.todo) {
      names.set(step.task, step.content);
    }
    const last = groups.at(-1);
    if (last && step.depth > last.head.depth) {
      last.todos.push(step);
    } else {
      groups.push({ head: step, todos: [] });
    }
  }
  const open = new Set(
    groups
      .filter(({ head }) => !head.todo && head.status !== "completed")
      .map(({ head }) => head.task)
  );
  return groups.map(({ head, todos }): PlanTask => {
    const task =
      head.todo || head.status === "completed"
        ? undefined
        : byId.get(head.task);
    const workers = task ? workersOn(task) : [];
    const waits = waitsOf(head, task);
    return {
      id: head.id,
      name: head.content,
      state: stateOf(head, todos, workers, waits.length > 0),
      workers,
      ask:
        [head, ...todos]
          .filter((step) => step.status !== "completed")
          .map((step) => askOf(step, waiting))
          .find((row) => row !== null) ?? null,
      heldBy: heldBy(head, names),
      waits: tasksIn(waits).filter((id) => open.has(id)),
      todos: todos.map((step) => ({
        id: step.id,
        depth: step.depth - head.depth - 1,
        session: given[step.id] ?? null,
        state: todoState(step),
        text: step.content,
      })),
    };
  });
}

/**
 * The line's stretches: what is finished first, wherever the plan had it, so
 * what is open stands together under it in the plan's own order. More
 * finished tasks than {@link NAMED_RUN} fold to one row that says how many.
 * A plan with nothing open names every task.
 */
export function planStretches(tasks: readonly PlanTask[]): PlanStretch[] {
  const named = (task: PlanTask): PlanStretch => ({
    key: task.id,
    kind: "task",
    task,
  });
  const done = tasks.filter((task) => task.state === "done");
  const open = tasks.filter((task) => task.state !== "done");
  return [
    ...(open.length > 0 && done.length > NAMED_RUN
      ? [{ key: "finished", kind: "finished" as const, tasks: done }]
      : done.map(named)),
    ...open.map(named),
  ];
}
