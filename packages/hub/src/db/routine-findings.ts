/**
 * What the hub filed from a program's output, by the key of each finding
 * (schema `routineFindings`): a `tasks` routine's and fleet watch's causes,
 * each written with its task (tasks.ts `fileFound`, `create`). A row
 * is claimed before its task's file is written and landed once the file is
 * committed: every read but {@link RoutineFindingsDb.pending} is of landed
 * rows alone.
 */
import type { FiledTask, FiledTasks } from "@cawco/core/routine-kinds";
import { and, asc, eq, isNotNull, isNull, lte, sql } from "drizzle-orm";
import type { BunSQLiteDatabase } from "drizzle-orm/bun-sqlite";
import { inArray } from "./in-array";
import { projectTasks, routineFindings, taskTriggers } from "./schema";

export type FindingRow = typeof routineFindings.$inferSelect;
/** A routine's finding, whose machine is always known. */
export type RoutineFindingRow = FindingRow & { machine: string };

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
  /** The task of project `projectId` last filed under each key of the routine's, by key. */
  readonly newest: (
    triggerId: string,
    projectId: string
  ) => Map<string, string>;
  /** Every row of a project's tasks, claimed or landed. */
  readonly ofProject: (projectId: string) => FindingRow[];
  /** The rows of one task, claimed or landed; none for a task filed from no output. */
  readonly ofTask: (projectId: string, taskId: string) => FindingRow[];
  /** The routine's rows claimed in project `projectId` and never landed: a hub stopped between the two. */
  readonly pending: (
    triggerId: string,
    projectId: string
  ) => RoutineFindingRow[];
  /** A page of the tasks run `runId` filed after `skip` of them, in the order it filed them. */
  readonly tasksOf: (runId: string, limit: number, skip: number) => FiledTask[];
}

/** A finding's routine, joined where its task is in the routine's own project: a task a fold took in counts there once the routine is there too. */
const ITS_ROUTINE = and(
  eq(taskTriggers.id, routineFindings.triggerId),
  eq(taskTriggers.projectId, routineFindings.projectId)
);

/** A finding's task as the board holds it, joined; one archived or deleted has no row there. */
const ITS_ROW = and(
  eq(projectTasks.projectId, routineFindings.projectId),
  eq(projectTasks.id, routineFindings.taskId)
);

/** A filed task's title: its id names one with no row on the board. */
const TITLE = sql<string>`coalesce(${projectTasks.title}, ${routineFindings.taskId})`;

export const routineFindingsDb = (db: BunSQLiteDatabase): RoutineFindingsDb => {
  const tasksOf = (runId: string, limit: number, skip: number): FiledTask[] =>
    db
      .select({
        id: routineFindings.taskId,
        title: TITLE,
      })
      .from(routineFindings)
      .innerJoin(taskTriggers, ITS_ROUTINE)
      .leftJoin(projectTasks, ITS_ROW)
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
      rows.length === 0
        ? []
        : db
            .insert(routineFindings)
            .values(rows)
            .returning({ id: routineFindings.id })
            .all()
            .map((row) => row.id),
    filedBy: (runs, limit) => {
      if (runs.length === 0) {
        // No run filed anything; `IN ()` would be read as a scan.
        return new Map();
      }
      // One read for them all: each run's rows numbered and counted, then
      // the first `limit` of each kept.
      const numbered = db
        .select({
          runId: routineFindings.runId,
          id: routineFindings.taskId,
          title: TITLE.as("title"),
          total:
            sql<number>`count(*) over (partition by ${routineFindings.runId})`.as(
              "total"
            ),
          n: sql<number>`row_number() over (partition by ${routineFindings.runId} order by ${routineFindings.id})`.as(
            "n"
          ),
        })
        .from(routineFindings)
        .innerJoin(taskTriggers, ITS_ROUTINE)
        .leftJoin(projectTasks, ITS_ROW)
        .where(
          and(
            inArray(routineFindings.runId, [...runs]),
            isNotNull(routineFindings.filedAt)
          )
        )
        .as("numbered");
      const filed = new Map<string, FiledTasks>();
      for (const { runId, id, title, total } of db
        .select()
        .from(numbered)
        // A run that filed any keeps its count however few are shown.
        .where(lte(numbered.n, Math.max(limit, 1)))
        .orderBy(asc(numbered.runId), asc(numbered.n))
        .all()) {
        if (runId === null) {
          continue;
        }
        const of = filed.get(runId) ?? { total, tasks: [] };
        if (of.tasks.length < limit) {
          of.tasks.push({ id, title });
        }
        filed.set(runId, of);
      }
      return filed;
    },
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
    newest: (triggerId, projectId) =>
      // Oldest first, so the newest of a key is the one its entry keeps.
      new Map(
        db
          .select({ key: routineFindings.key, taskId: routineFindings.taskId })
          .from(routineFindings)
          .where(
            and(
              eq(routineFindings.triggerId, triggerId),
              eq(routineFindings.projectId, projectId),
              isNotNull(routineFindings.filedAt)
            )
          )
          .orderBy(asc(routineFindings.id))
          .all()
          .map((row) => [row.key, row.taskId])
      ),
    ofProject: (projectId) =>
      db
        .select()
        .from(routineFindings)
        .where(eq(routineFindings.projectId, projectId))
        .orderBy(asc(routineFindings.id))
        .all(),
    ofTask: (projectId, taskId) =>
      db
        .select()
        .from(routineFindings)
        .where(
          and(
            eq(routineFindings.projectId, projectId),
            eq(routineFindings.taskId, taskId)
          )
        )
        .all(),
    pending: (triggerId, projectId) =>
      db
        .select()
        .from(routineFindings)
        .where(
          and(
            eq(routineFindings.triggerId, triggerId),
            eq(routineFindings.projectId, projectId),
            isNull(routineFindings.filedAt)
          )
        )
        .orderBy(asc(routineFindings.id))
        .all()
        .flatMap((row) =>
          row.machine === null ? [] : [{ ...row, machine: row.machine }]
        ),
    tasksOf,
  };
};
