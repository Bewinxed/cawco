/** A session's kept notes, by kind (limit, watch, context, machine), and where it moved from. */

import { and, eq, isNull, lte, sql } from "drizzle-orm";
import type { DbCore } from "./core";
import { instances, type MachineLineKind, sessionLines } from "./schema";
import type { SessionLineKind } from "./stored-types";

interface LimitNote {
  at: number;
  content: string;
  id: string;
}

/** A recap as its row keeps it: when the person put it away, null while it stands over the composer. */
export type RecapLine = LimitNote & { seenAt: number | null };

/** A machine's line as its row keeps it, with which kind it is. */
export type MachineLine = LimitNote & { kind: MachineLineKind };

/** How many of a session's machine lines of each kind are kept. */
const LIMIT_NOTES_KEPT = 20;

/** A fleet-watch line kept for a session ({@link DbShape.noteWatchLine}). */
type WatchLine = LimitNote;

/** How many of a session's fleet-watch lines are kept. */
// @limit measured: peaked at 10 per session over 87 sessions (session_lines on the hub, to 2026-11-26); kept at twice that
const WATCH_LINES_KEPT = 20;

/** How many of a session's lines about its context are kept ({@link DbShape.noteContextLine}). */
// @limit measured: peaked at 13 per session over 33 sessions (session_lines on the hub, to 2026-11-26); kept at twice that
const CONTEXT_LINES_KEPT = 26;

/** How many of a session's lines about notices that ended undelivered are kept ({@link DbShape.noteUnsentLine}). */
const UNSENT_LINES_KEPT = 20;

/** How many of the recaps the person put away a session keeps ({@link DbShape.noteRecapLine}); one that stands is kept until they do. */
// @limit measured: peaked at 8 per session over 12 sessions (session_lines on the hub, to 2026-11-26); kept at twice that
const RECAP_LINES_KEPT = 16;

/** How many of a session's conclusions are kept ({@link DbShape.noteConcludedLine}): the hub starts a session for one work item, which ends once. */
const CONCLUDED_LINES_KEPT = 1;

/** A session's move line ({@link DbShape.noteMovedHere}). */
interface MovedHere {
  at: number;
  moved: string;
  stayed?: string;
}

export interface SessionLinesDb {
  /** The conclusions kept on the session's row (core `ITEM_CONCLUDED`), oldest first. */
  readonly concludedLinesOf: (id: string) => LimitNote[];
  /** The session's lines about its context ({@link DbShape.noteContextLine}), oldest first. */
  readonly contextLinesOf: (id: string) => LimitNote[];
  /** The lines its machine said, kept on the session's row, each kind oldest first. */
  readonly machineLinesOf: (id: string) => MachineLine[];
  /** The move a session started from, as {@link noteMovedHere} kept it; null when none. */
  readonly movedHereOf: (id: string) => MovedHere | null;
  /**
   * Keeps what a session the hub started on a project's thing concluded on
   * its row (core `ITEM_CONCLUDED`), the last {@link CONCLUDED_LINES_KEPT}.
   * False when one under its id is kept already, or the hub keeps no row
   * for the session.
   */
  readonly noteConcludedLine: (id: string, line: LimitNote) => boolean;
  /**
   * Keeps a line about the session's context on its row (core
   * `CONTEXT_LINE`, its `content` the line as JSON), the last {@link
   * CONTEXT_LINES_KEPT}: one already kept under its id is what it says now,
   * where it stood. False when the hub keeps no row for the session.
   */
  readonly noteContextLine: (id: string, line: LimitNote) => boolean;
  /** Keeps a line its machine said on the session's row, the last {@link LIMIT_NOTES_KEPT} of its kind; false when one under its id is already kept. */
  readonly noteMachineLine: (
    id: string,
    kind: MachineLineKind,
    note: LimitNote
  ) => boolean;
  /** Records that a session started where its project was moved to for it: the move's ready line. */
  readonly noteMovedHere: (id: string, line: MovedHere) => void;
  /**
   * Keeps the recap of the person's return on the session's row (core
   * `RETURN_RECAP`, its `content` the recap as JSON), standing over the
   * composer until they put it away, and the last {@link
   * RECAP_LINES_KEPT} of those they did. False when one under its id is kept already, or the
   * hub keeps no row for the session.
   */
  readonly noteRecapLine: (id: string, line: LimitNote) => boolean;
  /**
   * Keeps the line for notices owed to the session that ended undelivered
   * (core `NOTICES_ENDED`) on its row, the last {@link UNSENT_LINES_KEPT}.
   * False when the hub keeps no row for the session.
   */
  readonly noteUnsentLine: (id: string, line: LimitNote) => boolean;
  /** Keeps a fleet-watch line on the session's row, the last {@link WATCH_LINES_KEPT}. */
  readonly noteWatchLine: (id: string, line: WatchLine) => void;
  /** The recaps of the person's returns kept on the session's row, oldest first. */
  readonly recapLinesOf: (id: string) => RecapLine[];
  /** The sessions with a recap standing over their composer. */
  readonly recapsStanding: () => string[];
  /**
   * Writes `to` over a recap kept on the session's row under `lineId`, only
   * while it still says `from`: what makes one press of its button the only
   * one that wakes the session (hub return-recap.ts `wake`). False when it
   * says otherwise now, or is no longer kept.
   */
  readonly rewriteRecapLine: (
    id: string,
    lineId: string,
    from: string,
    to: string
  ) => boolean;
  /**
   * The person put away the recaps standing on the session that came by
   * `through`; with none, all of them. Those that stood, by their ids.
   */
  readonly seeRecaps: (id: string, at: Date, through?: Date) => string[];
  /** A recap put away stands again: the person is back and what it says still waits on them. */
  readonly standRecapAgain: (id: string, lineId: string) => void;
  /** The lines for notices that ended undelivered kept on the session's row, oldest first. */
  readonly unsentLinesOf: (id: string) => LimitNote[];
  /** The fleet-watch lines kept on the session's row, oldest first. */
  readonly watchLinesOf: (id: string) => WatchLine[];
}

export const sessionLinesDb = (core: DbCore): SessionLinesDb => {
  const { db } = core;

  /** A session's lines of one kind, in the order written. */
  const linesOf = (instanceId: string, kind: SessionLineKind) =>
    db
      .select()
      .from(sessionLines)
      .where(
        and(
          eq(sessionLines.instanceId, instanceId),
          eq(sessionLines.kind, kind)
        )
      )
      .orderBy(sql`rowid`)
      .all()
      .map((row) => ({
        ...row,
        at: row.at.getTime(),
        seenAt: row.seenAt?.getTime() ?? null,
      }));

  /**
   * Keeps a line of a session's, and the last `kept` of its kind, in one
   * transaction; false when one under its id is kept already, or the hub
   * keeps no row for the session.
   */
  const keepLine = (
    instanceId: string,
    kind: SessionLineKind,
    line: LimitNote,
    kept: number,
    /** One already kept under its id says this now, where it stood: true for a line said again as it goes. */
    again = false
  ): boolean =>
    db.transaction((tx) => {
      if (
        !tx
          .select({ id: instances.id })
          .from(instances)
          .where(eq(instances.id, instanceId))
          .get()
      ) {
        return false;
      }
      const added = tx
        .insert(sessionLines)
        .values({
          instanceId,
          kind,
          id: line.id,
          at: new Date(line.at),
          content: line.content,
        })
        .onConflictDoNothing()
        .returning({ id: sessionLines.id })
        .all();
      if (added.length === 0) {
        if (again) {
          tx.update(sessionLines)
            .set({ content: line.content })
            .where(
              and(
                eq(sessionLines.instanceId, instanceId),
                eq(sessionLines.kind, kind),
                eq(sessionLines.id, line.id)
              )
            )
            .run();
        }
        return again;
      }
      // A recap still standing is not history yet: only those put away count.
      const past =
        kind === "recap"
          ? sql`instance_id = ${instanceId} AND kind = ${kind} AND seen_at IS NOT NULL`
          : sql`instance_id = ${instanceId} AND kind = ${kind}`;
      tx.run(
        sql`DELETE FROM ${sessionLines} WHERE ${past} AND rowid NOT IN (SELECT rowid FROM ${sessionLines} WHERE ${past} ORDER BY rowid DESC LIMIT ${kept})`
      );
      return true;
    });

  return {
    noteMovedHere: (id, line) => {
      const values = {
        at: new Date(line.at),
        content: line.moved,
        stayed: line.stayed ?? null,
      };
      db.insert(sessionLines)
        .values({ instanceId: id, kind: "moved", id: "moved", ...values })
        .onConflictDoUpdate({
          target: [sessionLines.instanceId, sessionLines.kind, sessionLines.id],
          set: values,
        })
        .run();
    },
    movedHereOf: (id) => {
      const [row] = linesOf(id, "moved");
      return row
        ? {
            at: row.at,
            moved: row.content,
            ...(row.stayed === null ? {} : { stayed: row.stayed }),
          }
        : null;
    },
    noteWatchLine: (id, line) => {
      keepLine(id, "watch", line, WATCH_LINES_KEPT);
    },
    noteContextLine: (id, line) =>
      keepLine(id, "context", line, CONTEXT_LINES_KEPT, true),
    contextLinesOf: (id) =>
      linesOf(id, "context").map(({ id: lineId, at, content }) => ({
        id: lineId,
        at,
        content,
      })),
    watchLinesOf: (id) =>
      linesOf(id, "watch").map(({ id: lineId, at, content }) => ({
        id: lineId,
        at,
        content,
      })),
    noteUnsentLine: (id, line) =>
      keepLine(id, "unsent", line, UNSENT_LINES_KEPT),
    noteRecapLine: (id, line) => keepLine(id, "recap", line, RECAP_LINES_KEPT),
    rewriteRecapLine: (id, lineId, from, to) =>
      db
        .update(sessionLines)
        .set({ content: to })
        .where(
          and(
            eq(sessionLines.instanceId, id),
            eq(sessionLines.kind, "recap"),
            eq(sessionLines.id, lineId),
            eq(sessionLines.content, from)
          )
        )
        .returning({ id: sessionLines.id })
        .all().length > 0,
    noteConcludedLine: (id, line) =>
      keepLine(id, "concluded", line, CONCLUDED_LINES_KEPT),
    concludedLinesOf: (id) =>
      linesOf(id, "concluded").map(({ id: lineId, at, content }) => ({
        id: lineId,
        at,
        content,
      })),
    recapLinesOf: (id) =>
      linesOf(id, "recap").map(({ id: lineId, at, content, seenAt }) => ({
        id: lineId,
        at,
        content,
        seenAt,
      })),
    recapsStanding: () =>
      db
        .selectDistinct({ id: sessionLines.instanceId })
        .from(sessionLines)
        .where(and(eq(sessionLines.kind, "recap"), isNull(sessionLines.seenAt)))
        .all()
        .map((row) => row.id),
    seeRecaps: (id, at, through) =>
      db
        .update(sessionLines)
        .set({ seenAt: at })
        .where(
          and(
            eq(sessionLines.instanceId, id),
            eq(sessionLines.kind, "recap"),
            isNull(sessionLines.seenAt),
            through ? lte(sessionLines.at, through) : undefined
          )
        )
        .returning({ id: sessionLines.id })
        .all()
        .map((row) => row.id),
    standRecapAgain: (id, lineId) => {
      db.update(sessionLines)
        .set({ seenAt: null })
        .where(
          and(
            eq(sessionLines.instanceId, id),
            eq(sessionLines.kind, "recap"),
            eq(sessionLines.id, lineId)
          )
        )
        .run();
    },
    unsentLinesOf: (id) =>
      linesOf(id, "unsent").map(({ id: lineId, at, content }) => ({
        id: lineId,
        at,
        content,
      })),
    noteMachineLine: (id, kind, note) =>
      keepLine(id, kind, note, LIMIT_NOTES_KEPT),
    machineLinesOf: (id) =>
      (["limit", "outdated", "room"] as const).flatMap((kind) =>
        linesOf(id, kind).map(({ id: lineId, at, content }) => ({
          kind,
          id: lineId,
          at,
          content,
        }))
      ),
  };
};
