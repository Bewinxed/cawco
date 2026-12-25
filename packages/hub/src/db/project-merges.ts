/**
 * What a merge of two projects has done so far (schema `projectMergeTasks`,
 * `projectFoldsOwed`): the tasks it took in, by their number in both, while
 * the project folded still stands, and once its rows moved, what is left to
 * do for it.
 */
import { and, eq } from "drizzle-orm";
import type { BunSQLiteDatabase } from "drizzle-orm/bun-sqlite";
import { projectFoldsOwed, projectMergeTasks } from "./schema";

export type MergedTaskRow = typeof projectMergeTasks.$inferSelect;
export type FoldOwedRow = typeof projectFoldsOwed.$inferSelect;

export interface ProjectMergesDb {
  /** Rows for tasks about to be taken in. */
  readonly claim: (rows: readonly MergedTaskRow[]) => void;
  /** Lets go of the rows of tasks `was` of `fromId`, whose files were not written. */
  readonly letGo: (
    fromId: string,
    intoId: string,
    was: readonly string[]
  ) => void;
  /** The folds whose rows moved and which are not through. */
  readonly owed: () => FoldOwedRow[];
  /** Nothing is left to do for the fold of `fromId`. */
  readonly settled: (fromId: string) => void;
  /** The projects a merge began taking `fromId`'s tasks into. */
  readonly startedInto: (fromId: string) => string[];
  /** Every task of `fromId` a merge numbered in `intoId`, written or not. */
  readonly taken: (fromId: string, intoId: string) => MergedTaskRow[];
}

export const projectMergesDb = (db: BunSQLiteDatabase): ProjectMergesDb => {
  const between = (fromId: string, intoId: string) =>
    and(
      eq(projectMergeTasks.fromId, fromId),
      eq(projectMergeTasks.intoId, intoId)
    );
  return {
    claim: (rows) => {
      // A row a statement: a project may hold more tasks than one takes.
      db.transaction((tx) => {
        for (const row of rows) {
          tx.insert(projectMergeTasks).values(row).run();
        }
      });
    },
    letGo: (fromId, intoId, was) => {
      db.transaction((tx) => {
        for (const task of was) {
          tx.delete(projectMergeTasks)
            .where(
              and(between(fromId, intoId), eq(projectMergeTasks.was, task))
            )
            .run();
        }
      });
    },
    owed: () => db.select().from(projectFoldsOwed).all(),
    settled: (fromId) => {
      db.delete(projectFoldsOwed)
        .where(eq(projectFoldsOwed.fromId, fromId))
        .run();
    },
    startedInto: (fromId) =>
      db
        .selectDistinct({ intoId: projectMergeTasks.intoId })
        .from(projectMergeTasks)
        .where(eq(projectMergeTasks.fromId, fromId))
        .all()
        .map((row) => row.intoId),
    taken: (fromId, intoId) =>
      db.select().from(projectMergeTasks).where(between(fromId, intoId)).all(),
  };
};
