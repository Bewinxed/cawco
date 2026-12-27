/**
 * How a plan's tasks and what is under them stand, as the card draws it: a
 * session by its own mark (session-status.ts `sessionAgentMark`), so a step
 * never stands otherwise than the sessions drawn under it; the rule itself
 * is core's (core plan-standing.ts).
 */
import {
  type SessionStanding,
  STANDINGS,
  type Standing,
} from "@cawco/core/plan-standing";
import type { TaskMarkState } from "#lib/components/ui/agent-mark/index.js";
import { sessionAgentMark } from "../session-status";
import type { PlanTask, PlanTodo } from "./plan-line";

export const sessionStanding = (id: string): SessionStanding => {
  const { state } = sessionAgentMark(id);
  switch (state) {
    case "needs":
    case "failed":
      return state;
    case "thinking":
    case "working":
      return "moving";
    case "away":
    case "done":
    case "idle":
      return "still";
    default:
      return state satisfies never;
  }
};

/** The mark of a task that stands as each: one nobody is at work on stands still. */
export const TASK_MARK: Record<Standing, TaskMarkState> = {
  ahead: "idle",
  done: "done",
  failed: "failed",
  held: "idle",
  moving: "working",
  needs: "needs",
  still: "idle",
};

/** A task's place in the order the person reads them, the first 0: one that waits is ahead as one that can start is. */
export const placeOf = ({ stands }: PlanTask): number =>
  STANDINGS.indexOf(stands === "held" ? "ahead" : stands);

/** Whether something under the to-do at `at` is at work or waits on the person: that one moves for it, and it stands still. */
export const movesWithin = (
  todos: readonly PlanTodo[],
  at: number
): boolean => {
  const { depth } = todos[at];
  for (let i = at + 1; i < todos.length && todos[i].depth > depth; i += 1) {
    if (todos[i].standing === "moving" || todos[i].standing === "needs") {
      return true;
    }
  }
  return false;
};

/** Whether a to-do that no session of its own has moves for the task: its session then stands still beside it, one movement for one piece of work. */
export const todoMoves = ({ todos }: PlanTask): boolean =>
  todos.some(
    (todo, at) =>
      todo.standing === "moving" &&
      todo.workers.length === 0 &&
      !movesWithin(todos, at)
  );

/** How many of a task's to-dos are done. */
export const doneIn = ({ todos }: PlanTask): number =>
  todos.filter((todo) => todo.standing === "done").length;
