/**
 * The records the person's return reads (return-recap.ts): each task's move
 * as it happened (`task_moves`), the work items that landed in a stretch,
 * the sessions that hear of a task, and what each session did itself: the
 * turns it ended (`completed_turns`) and the commits it made
 * (`session_commits`).
 */

import type { CommitsRead } from "@cawco/core/session-commits";
import { DAY_MS } from "@cawco/core/time";
import {
  and,
  count,
  eq,
  gte,
  inArray,
  isNotNull,
  isNull,
  like,
  lt,
  lte,
  notExists,
  or,
  sql,
} from "drizzle-orm";
import type { BunSQLiteDatabase } from "drizzle-orm/bun-sqlite";
import {
  completedTurns,
  instances,
  sessionCommits,
  sessionPlanSteps,
  sessionReplies,
  TASK_MOVES_KEPT_DAYS,
  taskMoves,
  turnUsage,
  workItems,
} from "./schema";

/** A task's move from one stage to another, as it happened. */
export type TaskMoveRow = typeof taskMoves.$inferSelect;

/** A work item whose work landed: the session that ran it, who started it, and its commit. */
export interface LandedItem {
  /** When it ended, landed. */
  endedAt: Date | null;
  /** Its `finish_item`'s headline; null when it gave none. */
  headline: string | null;
  id: string;
  /** The session that ran it. */
  instanceId: string;
  /** The commit pushed; null on a landing kept as stored that did not read. */
  landedSha: string | null;
  /** The session that started it, which hears its report. */
  parentInstanceId: string;
  projectId: string | null;
  /** The task it was an attempt at, if any. */
  taskId: string | null;
  title: string;
}

/** How many of something a session did. */
export interface SessionCount {
  instanceId: string;
  n: number;
}

export interface ReturnRecapDb {
  /** The commits the sessions made between `from` and `to`, oldest first: whose, its subject, and when. */
  readonly commitsBetween: (
    from: Date,
    to: Date
  ) => {
    at: Date;
    commit: string;
    instanceId: string;
    pushedTo: string | null;
    subject: string;
  }[];
  /**
   * The sessions that hear of task `taskId` of `projectId`: each whose plan
   * names it or one of its to-dos, and each that started work on it.
   */
  readonly hearing: (projectId: string, taskId: string) => string[];
  /** The work items whose work landed as they ended between `from` and `to`. */
  readonly landedBetween: (from: Date, to: Date) => LandedItem[];
  /** The tasks' moves between `from` and `to`, oldest first. */
  readonly movesBetween: (from: Date, to: Date) => TaskMoveRow[];
  /**
   * What session `instanceId`'s git did (core `CommitsRead`), in one
   * transaction: each commit it made kept once; each an amend or rebase of
   * its replaced let go, so the commit is told as it now stands; then each
   * push marks the session's commits it sent, not pushed before, with its
   * branch. Rows past {@link TASK_MOVES_KEPT_DAYS} days go.
   */
  readonly noteCommits: (instanceId: string, read: CommitsRead) => void;
  /** Keeps a task's move, and lets go of those past {@link TASK_MOVES_KEPT_DAYS} days. */
  readonly noteMove: (row: TaskMoveRow) => void;
  /** Keeps a reply a session wrote, once, and lets go of those past {@link TASK_MOVES_KEPT_DAYS} days. */
  readonly noteReply: (row: typeof sessionReplies.$inferSelect) => void;
  /** The replies the sessions wrote between `from` and `to`, oldest first: whose, its first line, its record, and when. */
  readonly repliesBetween: (
    from: Date,
    to: Date
  ) => { at: Date; instanceId: string; line: string; record: string }[];
  /** The turns each session ended between `from` and `to`, its keep-alive pings left out, by session. */
  readonly turnsBetween: (from: Date, to: Date) => SessionCount[];
}

/** The instant the rows kept {@link TASK_MOVES_KEPT_DAYS} days reach back to from `at`. */
const keptSince = (at: Date): Date =>
  new Date(at.getTime() - TASK_MOVES_KEPT_DAYS * DAY_MS);

export const returnRecapDb = (db: BunSQLiteDatabase): ReturnRecapDb => ({
  noteMove: (row) => {
    db.insert(taskMoves).values(row).onConflictDoNothing().run();
    db.delete(taskMoves)
      .where(lt(taskMoves.at, keptSince(row.at)))
      .run();
  },
  noteCommits: (instanceId, { made, replaced, pushed }) => {
    db.transaction((tx) => {
      for (const commit of made) {
        tx.insert(sessionCommits)
          .values({
            instanceId,
            commit: commit.sha,
            subject: commit.subject,
            at: new Date(commit.at),
          })
          .onConflictDoNothing()
          .run();
      }
      if (replaced.length > 0) {
        tx.delete(sessionCommits)
          .where(
            and(
              eq(sessionCommits.instanceId, instanceId),
              inArray(sessionCommits.commit, replaced)
            )
          )
          .run();
      }
      for (const push of pushed) {
        if (push.commits.length > 0) {
          tx.update(sessionCommits)
            .set({ pushedTo: push.branch })
            .where(
              and(
                eq(sessionCommits.instanceId, instanceId),
                isNull(sessionCommits.pushedTo),
                inArray(sessionCommits.commit, push.commits)
              )
            )
            .run();
        }
      }
      const newest = Math.max(0, ...made.map((commit) => commit.at));
      if (newest > 0) {
        tx.delete(sessionCommits)
          .where(lt(sessionCommits.at, keptSince(new Date(newest))))
          .run();
      }
    });
  },
  noteReply: (row) => {
    db.insert(sessionReplies).values(row).onConflictDoNothing().run();
    db.delete(sessionReplies)
      .where(lt(sessionReplies.at, keptSince(row.at)))
      .run();
  },
  repliesBetween: (from, to) =>
    db
      .select({
        instanceId: sessionReplies.instanceId,
        line: sessionReplies.line,
        record: sessionReplies.record,
        at: sessionReplies.at,
      })
      .from(sessionReplies)
      .where(and(gte(sessionReplies.at, from), lte(sessionReplies.at, to)))
      .orderBy(sessionReplies.at)
      .all(),
  commitsBetween: (from, to) =>
    db
      .select({
        instanceId: sessionCommits.instanceId,
        commit: sessionCommits.commit,
        subject: sessionCommits.subject,
        pushedTo: sessionCommits.pushedTo,
        at: sessionCommits.at,
      })
      .from(sessionCommits)
      .where(and(gte(sessionCommits.at, from), lte(sessionCommits.at, to)))
      .orderBy(sessionCommits.at)
      .all(),
  turnsBetween: (from, to) =>
    db
      .select({ instanceId: completedTurns.instanceId, n: count() })
      .from(completedTurns)
      .where(
        and(
          gte(completedTurns.completedAt, from.toISOString()),
          lte(completedTurns.completedAt, to.toISOString()),
          notExists(
            db
              .select({ one: sql`1` })
              .from(turnUsage)
              .where(
                and(
                  eq(turnUsage.instanceId, completedTurns.instanceId),
                  eq(turnUsage.resultId, completedTurns.resultId),
                  eq(turnUsage.keepAlive, true)
                )
              )
          )
        )
      )
      .groupBy(completedTurns.instanceId)
      .all(),
  movesBetween: (from, to) =>
    db
      .select()
      .from(taskMoves)
      .where(and(gte(taskMoves.at, from), lte(taskMoves.at, to)))
      .orderBy(taskMoves.at)
      .all(),
  landedBetween: (from, to) =>
    db
      .select({
        id: workItems.id,
        instanceId: workItems.instanceId,
        parentInstanceId: workItems.parentInstanceId,
        title: workItems.title,
        headline: workItems.headline,
        landedSha: workItems.landedSha,
        projectId: workItems.projectId,
        taskId: workItems.taskId,
        endedAt: workItems.endedAt,
      })
      .from(workItems)
      .where(
        and(
          or(isNotNull(workItems.landedSha), isNotNull(workItems.landedUnread)),
          gte(workItems.endedAt, from),
          lte(workItems.endedAt, to)
        )
      )
      .orderBy(workItems.endedAt)
      .all(),
  hearing: (projectId, taskId) => [
    ...new Set([
      ...db
        .selectDistinct({ instanceId: sessionPlanSteps.instanceId })
        .from(sessionPlanSteps)
        .innerJoin(instances, eq(instances.id, sessionPlanSteps.instanceId))
        .where(
          and(
            eq(instances.projectId, projectId),
            or(
              eq(sessionPlanSteps.id, taskId),
              like(sessionPlanSteps.id, `${taskId}:%`)
            )
          )
        )
        .all()
        .map((row) => row.instanceId),
      ...db
        .selectDistinct({ instanceId: workItems.parentInstanceId })
        .from(workItems)
        .where(
          and(eq(workItems.projectId, projectId), eq(workItems.taskId, taskId))
        )
        .all()
        .map((row) => row.instanceId),
    ]),
  ],
});
