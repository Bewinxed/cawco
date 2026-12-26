/**
 * The notes sessions wrote the person while they were away (`away_notes`,
 * away-notes.ts): one a session, as it last wrote it.
 */

import type { AwayNote } from "@cawco/core/away-note";
import { and, eq } from "drizzle-orm";
import type { BunSQLiteDatabase } from "drizzle-orm/bun-sqlite";
import { awayNotes } from "./schema";

export interface AwayNotesDb {
  /** Every session's note. */
  readonly all: () => AwayNote[];
  /** Lets session `instanceId`'s note go; with `at`, only while it is the one written then. Whether one went. */
  readonly drop: (instanceId: string, at?: Date) => boolean;
  /** Session `instanceId`'s note; null with none. */
  readonly on: (instanceId: string) => AwayNote | null;
  /** Session `instanceId`'s note, written in the stretch that began at `since`: the one it kept before is replaced. */
  readonly write: (
    instanceId: string,
    note: string,
    since: Date,
    at: Date
  ) => AwayNote;
}

const told = (row: typeof awayNotes.$inferSelect): AwayNote => ({
  instanceId: row.instanceId,
  note: row.note,
  since: row.since.getTime(),
  at: row.at.getTime(),
});

export const awayNotesDb = (db: BunSQLiteDatabase): AwayNotesDb => ({
  all: () => db.select().from(awayNotes).all().map(told),
  on: (instanceId) => {
    const row = db
      .select()
      .from(awayNotes)
      .where(eq(awayNotes.instanceId, instanceId))
      .get();
    return row ? told(row) : null;
  },
  write: (instanceId, note, since, at) => {
    const row = { instanceId, note, since, at };
    db.insert(awayNotes)
      .values(row)
      .onConflictDoUpdate({
        target: awayNotes.instanceId,
        set: { note, since, at },
      })
      .run();
    return told(row);
  },
  drop: (instanceId, at) =>
    db
      .delete(awayNotes)
      .where(
        and(
          eq(awayNotes.instanceId, instanceId),
          at ? eq(awayNotes.at, at) : undefined
        )
      )
      .returning({ instanceId: awayNotes.instanceId })
      .all().length > 0,
});
