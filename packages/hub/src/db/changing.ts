/** The questions off the person's list while what they ask about is being changed (schema.ts `changingQuestions`, changing.ts). */
import { asc, eq } from "drizzle-orm";
import type { BunSQLiteDatabase } from "drizzle-orm/bun-sqlite";
import { changingQuestions } from "./schema";

export type ChangingRow = typeof changingQuestions.$inferSelect;

export interface ChangingDb {
  /** Every question off the list, the first to leave first. */
  readonly all: () => ChangingRow[];
  /** `question` is back on the list, or over: its row goes. Whether there was one. */
  readonly drop: (question: string) => boolean;
  /** `question`'s row; undefined while it is on the list. */
  readonly get: (question: string) => ChangingRow | undefined;
  /** `row`'s question leaves the list, or goes on being off it as `row` says. */
  readonly put: (row: ChangingRow) => void;
}

export const changingDb = (db: BunSQLiteDatabase): ChangingDb => ({
  all: () =>
    db
      .select()
      .from(changingQuestions)
      .orderBy(asc(changingQuestions.at))
      .all(),
  drop: (question) =>
    db
      .delete(changingQuestions)
      .where(eq(changingQuestions.question, question))
      .returning({ question: changingQuestions.question })
      .all().length > 0,
  get: (question) =>
    db
      .select()
      .from(changingQuestions)
      .where(eq(changingQuestions.question, question))
      .get(),
  put: (row) => {
    db.insert(changingQuestions)
      .values(row)
      .onConflictDoUpdate({ target: changingQuestions.question, set: row })
      .run();
  },
});
