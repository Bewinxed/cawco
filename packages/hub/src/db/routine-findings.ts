/**
 * What a `tasks` routine filed, by the key of each finding (schema
 * `routineFindings`; tasks.ts `fileFound` writes it with the tasks). A row
 * is claimed before its task's file is written and landed once the file is
 * committed: every read but {@link RoutineFindingsDb.pending} is of landed
 * rows alone.
 */
import type { FiledTask, FiledTasks } from "@cawco/core/routine-kinds";
import {
  and,
  asc,
  count,
  eq,
  inArray,
  isNotNull,
  isNull,
  sql,
} from "drizzle-orm";
import type { BunSQLiteDatabase } from "drizzle-orm/bun-sqlite";
import { projectTasks, routineFindings, taskTriggers } from "./schema";

export type FindingRow = typeof routineFindings.$inferSelect;

export interface RoutineFindingsDb {
  /** Rows for tasks about to be filed, in their order; their ids. */
  readonly claim: (rows: Omit<FindingRow, "filedAt" | "id">[]) => number[];
  /** What each of `runs` filed: how many, and its first `limit` tasks; a run that filed none is left out. */
  readonly filedBy: (
    runs: readonly string[],
    limit: number
  ) => Map<string, FiledTasks>;
  /** The rows' tasks are committed: they are what the routine filed from here. */
  readonly landed: (ids: readonly number[]) => void;
  /** Lets go of rows whose tasks were not written. */
  readonly letGo: (ids: readonly number[]) => void;
  /** The task last filed under each key of the routine's, by key. */
  readonly newest: (triggerId: string) => Map<string, string>;
  /** The routine's rows claimed and never landed: a hub stopped between the two. */
  readonly pending: (triggerId: string) => FindingRow[];
  /** A page of the tasks run `runId` filed after `skip` of them, in the order it filed them. */
  readonly tasksOf: (runId: string, limit: number, skip: number) => FiledTask[];
}

export const routineFindingsDb = (db: BunSQLiteDatabase): RoutineFindingsDb => {
  const tasksOf = (runId: string, limit: number, skip: number): FiledTask[] =>
    db
      .select({
        id: routineFindings.taskId,
        // One archived or deleted has no row on the board: its id names it.
        title: sql<string>`coalesce(${projectTasks.title}, ${routineFindings.taskId})`,
      })
      .from(routineFindings)
      .innerJoin(taskTriggers, eq(taskTriggers.id, routineFindings.triggerId))
      .leftJoin(
        projectTasks,
        and(
          eq(projectTasks.projectId, taskTriggers.projectId),
          eq(projectTasks.id, routineFindings.taskId)
        )
      )
      .where(
        and(
          eq(routineFindings.runId, runId),
          isNotNull(routineFindings.filedAt)
        )
      )
      .orderBy(asc(routineFindings.id))
      .limit(limit)
      .offset(skip)
      .all();

  return {
    claim: (rows) =>
      db
        .insert(routineFindings)
        .values(rows)
        .returning({ id: routineFindings.id })
        .all()
        .map((row) => row.id),
    filedBy: (runs, limit) =>
      new Map(
        db
          .select({ runId: routineFindings.runId, total: count() })
          .from(routineFindings)
          .where(
            and(
              inArray(routineFindings.runId, [...runs]),
              isNotNull(routineFindings.filedAt)
            )
          )
          .groupBy(routineFindings.runId)
          .all()
          .flatMap(({ runId, total }) =>
            runId === null
              ? []
              : [[runId, { total, tasks: tasksOf(runId, limit, 0) }] as const]
          )
      ),
    landed: (ids) => {
      db.update(routineFindings)
        .set({ filedAt: new Date() })
        .where(inArray(routineFindings.id, [...ids]))
        .run();
    },
    letGo: (ids) => {
      db.delete(routineFindings)
        .where(inArray(routineFindings.id, [...ids]))
        .run();
    },
    newest: (triggerId) =>
      // Oldest first, so the newest of a key is the one its entry keeps.
      new Map(
        db
          .select({ key: routineFindings.key, taskId: routineFindings.taskId })
          .from(routineFindings)
          .where(
            and(
              eq(routineFindings.triggerId, triggerId),
              isNotNull(routineFindings.filedAt)
            )
          )
          .orderBy(asc(routineFindings.id))
          .all()
          .map((row) => [row.key, row.taskId])
      ),
    pending: (triggerId) =>
      db
        .select()
        .from(routineFindings)
        .where(
          and(
            eq(routineFindings.triggerId, triggerId),
            isNull(routineFindings.filedAt)
          )
        )
        .orderBy(asc(routineFindings.id))
        .all(),
    tasksOf,
  };
};
