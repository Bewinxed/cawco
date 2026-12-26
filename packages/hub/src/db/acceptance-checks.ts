import { and, count, desc, eq, isNull } from "drizzle-orm";
import type { BunSQLiteDatabase } from "drizzle-orm/bun-sqlite";
import { inArray } from "./in-array";
import { acceptanceChecks } from "./schema";

export type AcceptanceCheckRow = typeof acceptanceChecks.$inferSelect;

/** Acceptance checks' rounds (acceptance-check.ts). */
export interface AcceptanceChecksDb {
  /** The newest round of a worker's item. */
  readonly latest: (itemId: string) => AcceptanceCheckRow | undefined;
  /** The newest round a reviewer's own item took. */
  readonly ofChecker: (checkerItemId: string) => AcceptanceCheckRow | undefined;
  /** Every round whose reviewer judges now, or whose worker fixes what it found: what a hub that starts says on their chips again. */
  readonly open: () => AcceptanceCheckRow[];
  /** The newest round of a worker's item that passed before its work landed: what a round on the landed work checks. */
  readonly passedBeforeLanding: (
    itemId: string
  ) => AcceptanceCheckRow | undefined;
  readonly put: (row: AcceptanceCheckRow) => void;
  /** How many rounds a worker's item had before its work landed. */
  readonly rounds: (itemId: string) => number;
  readonly set: (
    id: string,
    change: Partial<Omit<AcceptanceCheckRow, "id">>
  ) => void;
}

export const acceptanceChecksDb = (
  db: BunSQLiteDatabase
): AcceptanceChecksDb => ({
  open: () =>
    db
      .select()
      .from(acceptanceChecks)
      .where(inArray(acceptanceChecks.state, ["checking", "unmet"]))
      .all(),
  latest: (itemId) =>
    db
      .select()
      .from(acceptanceChecks)
      .where(eq(acceptanceChecks.itemId, itemId))
      .orderBy(desc(acceptanceChecks.createdAt))
      .get(),
  ofChecker: (checkerItemId) =>
    db
      .select()
      .from(acceptanceChecks)
      .where(eq(acceptanceChecks.checkerItemId, checkerItemId))
      .orderBy(desc(acceptanceChecks.createdAt))
      .get(),
  passedBeforeLanding: (itemId) =>
    db
      .select()
      .from(acceptanceChecks)
      .where(
        and(
          eq(acceptanceChecks.itemId, itemId),
          eq(acceptanceChecks.state, "passed"),
          isNull(acceptanceChecks.landedSha)
        )
      )
      .orderBy(desc(acceptanceChecks.createdAt))
      .get(),
  rounds: (itemId) =>
    db
      .select({ rounds: count() })
      .from(acceptanceChecks)
      .where(
        and(
          eq(acceptanceChecks.itemId, itemId),
          isNull(acceptanceChecks.landedSha)
        )
      )
      .get()?.rounds ?? 0,
  put: (row) => {
    db.insert(acceptanceChecks).values(row).run();
  },
  set: (id, change) => {
    db.update(acceptanceChecks)
      .set(change)
      .where(eq(acceptanceChecks.id, id))
      .run();
  },
});
