/**
 * What the person wrote or did on a task that no session has yet
 * (task-input.ts, task-approval.ts): one `task_input` row a piece, kept from before the write that puts it on
 * the task until the step that records who has it.
 */
import { and, asc, eq } from "drizzle-orm";
import type { BunSQLiteDatabase } from "drizzle-orm/bun-sqlite";
import type { BriefSays } from "../task-writing";
import { inArray } from "./in-array";
import { taskInput } from "./schema";
import type { TaskPiece } from "./stored-types";

export type TaskInputRow = typeof taskInput.$inferSelect;

/** A row as the writing it is; undefined for an approval, which is an act. */
export const pieceOf = ({
  at,
  kind,
  text,
}: TaskInputRow): TaskPiece | undefined =>
  kind === "approval" ? undefined : { at: at.getTime(), kind, text };

/** One piece of the person's on a task: a comment, a to-do they added, the task itself, by its title, or their approval of it, with its move. */
export type Written = Pick<TaskInputRow, "kind" | "text"> &
  Partial<Pick<TaskInputRow, "movedFrom" | "movedTo">>;

export interface TaskInputDb {
  /** Every piece owed, oldest first. */
  readonly all: () => TaskInputRow[];
  /** The pieces are on their task: owed to a session from here. */
  readonly landed: (ids: readonly number[]) => void;
  /** Lets go of pieces: in the step that records who has them, or once they are on no task. */
  readonly letGo: (ids: readonly number[]) => void;
  /** Lets go of the person's writing on task `taskId` that a new session's brief says: in the transaction that records that brief. */
  readonly letGoSaid: (
    projectId: string,
    taskId: string,
    says: BriefSays
  ) => void;
  /** The pieces of `kinds` on task `taskId` owed to a session, oldest first. */
  readonly owedOn: (
    projectId: string,
    taskId: string,
    kinds: readonly TaskInputRow["kind"][]
  ) => TaskInputRow[];
  /** Keeps `written` before task `taskId`'s file has it, at the moment `at` it is written with; the rows' ids. */
  readonly writing: (
    projectId: string,
    taskId: string,
    written: readonly Written[],
    at: Date
  ) => number[];
}

export const taskInputDb = (db: BunSQLiteDatabase): TaskInputDb => ({
  all: () => db.select().from(taskInput).orderBy(asc(taskInput.id)).all(),
  landed: (ids) => {
    db.update(taskInput)
      .set({ landed: true })
      .where(inArray(taskInput.id, [...ids]))
      .run();
  },
  letGo: (ids) => {
    db.delete(taskInput)
      .where(inArray(taskInput.id, [...ids]))
      .run();
  },
  letGoSaid: (projectId, taskId, says) => {
    const ids = db
      .select()
      .from(taskInput)
      .where(
        and(eq(taskInput.projectId, projectId), eq(taskInput.taskId, taskId))
      )
      .all()
      .flatMap((row) => {
        const piece = pieceOf(row);
        return piece && says(piece) ? [row.id] : [];
      });
    db.delete(taskInput).where(inArray(taskInput.id, ids)).run();
  },
  owedOn: (projectId, taskId, kinds) =>
    db
      .select()
      .from(taskInput)
      .where(
        and(
          eq(taskInput.projectId, projectId),
          eq(taskInput.taskId, taskId),
          inArray(taskInput.kind, [...kinds]),
          eq(taskInput.landed, true)
        )
      )
      .orderBy(asc(taskInput.id))
      .all(),
  writing: (projectId, taskId, written, at) =>
    db
      .insert(taskInput)
      .values(written.map((one) => ({ ...one, projectId, taskId, at })))
      .returning({ id: taskInput.id })
      .all()
      .map((row) => row.id),
});
