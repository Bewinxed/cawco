/**
 * Each project's tasks as this page last read them, one read for whatever
 * draws them beside its own subject (a plan's card, the overview). Whoever
 * draws them reads them, and again as they change (tickers.svelte.ts
 * `tasksChangedOf`); a read that fails keeps the last list and says why.
 */
import type { TaskSummary } from "@cawco/core/task-views";
import { SvelteMap } from "svelte/reactivity";
import { failureClause } from "#lib/platform/hub-read.js";
import { newestRead } from "#lib/platform/newest-read.js";
import { listTasks } from "../project-tasks";

const lists = new SvelteMap<string, TaskSummary[]>();
const failures = new SvelteMap<string, string>();
const reads = new Map<string, ReturnType<typeof newestRead>>();

/** Reads project `id`'s tasks. */
export async function readProjectTasks(id: string): Promise<void> {
  const read = reads.get(id) ?? newestRead();
  reads.set(id, read);
  const newest = read.next();
  try {
    const { tasks } = await listTasks(id);
    if (newest()) {
      lists.set(id, tasks);
      failures.delete(id);
    }
  } catch (error) {
    console.error("[cawco] A project's tasks could not be read:", error);
    if (newest()) {
      failures.set(id, failureClause(error));
    }
  }
}

export const projectTasksStore = {
  /** Why the last read of a project's tasks failed, in a clause; undefined once one went. */
  failureOf: (id: string): string | undefined => failures.get(id),
  /** A project's tasks as last read; undefined before one landed. */
  of: (id: string): TaskSummary[] | undefined => lists.get(id),
};
