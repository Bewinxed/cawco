/**
 * How a plan's task stands now, by its own state and by what the sessions on
 * it do, each read as its mark is (session-status.ts `sessionAgentMark`), so
 * a task never stands otherwise than the sessions drawn under it.
 */
import { sessionAgentMark } from "../session-status";
import type { PlanTask } from "./plan-line";

/** The ways a task can stand, in the order the person reads them: what waits on them, what failed, what is worked on, what stands still, what is ahead. */
const STANDINGS = ["needs", "failed", "moving", "still", "ahead"] as const;
type Standing = (typeof STANDINGS)[number];

/** What each session still on a task does, one given to a to-do of it too. */
const doing = (task: PlanTask) =>
  [
    ...task.workers.filter((one) => !one.ended).map((one) => one.id),
    ...task.todos.flatMap((todo) =>
      todo.session && todo.state !== "done" ? [todo.session] : []
    ),
  ].map((id) => sessionAgentMark(id).state);

export const standingOf = (task: PlanTask): Standing => {
  const does = doing(task);
  if (task.state === "needs" || does.includes("needs")) {
    return "needs";
  }
  if (task.state === "failed") {
    return "failed";
  }
  if (does.includes("working") || does.includes("thinking")) {
    return "moving";
  }
  if (does.includes("failed")) {
    return "failed";
  }
  if (task.state === "stopped" || does.length > 0) {
    return "still";
  }
  return task.state === "moving" ? "moving" : "ahead";
};

/** A task's place in that order, the first 0. */
export const placeOf = (task: PlanTask): number =>
  STANDINGS.indexOf(standingOf(task));

/** Whether the sessions on a task have all stopped moving, so nothing of it plays. */
export const isQuiet = (task: PlanTask): boolean =>
  (task.workers.length > 0 || doing(task).length > 0) &&
  !doing(task).some((state) => state === "working" || state === "thinking");

/** Whether something under the to-do at `at` is at work or waits on the person: that one moves for it, and it stands still. */
export const movesWithin = (
  todos: PlanTask["todos"],
  at: number
): boolean => {
  const { depth } = todos[at];
  for (let i = at + 1; i < todos.length && todos[i].depth > depth; i += 1) {
    if (todos[i].state === "working" || todos[i].state === "needs") {
      return true;
    }
  }
  return false;
};

/** Whether a to-do that no session of its own has moves for the task: its session then stands still beside it, one movement for one piece of work. */
export const todoMoves = ({ todos }: PlanTask): boolean =>
  todos.some(
    (todo, at) =>
      todo.state === "working" && !todo.session && !movesWithin(todos, at)
  );
