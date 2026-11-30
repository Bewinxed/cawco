import type { HarnessKind } from "@cawco/core/harness/kinds";
import { DAY_MS } from "@cawco/core/time";
import { and, desc, eq, lte } from "drizzle-orm";
import type { BunSQLiteDatabase } from "drizzle-orm/bun-sqlite";
import { startRequests } from "./schema";

/** As long as a turn's usage (turn-usage.ts): two weeks. */
const START_REQUESTS_RETENTION_MS = 14 * DAY_MS;

export type StartRequestRow = typeof startRequests.$inferSelect;

/** A delegate's fresh start, as its first request read it (schema.ts `startRequests`). */
export interface StartRequestsDb {
  /** The starts of `delegateType` on `harness` kept, newest first. */
  readonly of: (
    delegateType: string,
    harness: HarnessKind
  ) => StartRequestRow[];
  /** Drops starts older than the retention; how many went. */
  readonly prune: (now?: number) => number;
  /** A session's first request; a second for the same session is ignored. */
  readonly put: (row: StartRequestRow) => void;
}

export const startRequestsDb = (db: BunSQLiteDatabase): StartRequestsDb => ({
  put: (row) => {
    db.insert(startRequests).values(row).onConflictDoNothing().run();
  },
  of: (delegateType, harness) =>
    db
      .select()
      .from(startRequests)
      .where(
        and(
          eq(startRequests.delegateType, delegateType),
          eq(startRequests.harness, harness)
        )
      )
      .orderBy(desc(startRequests.at))
      .all(),
  prune: (now = Date.now()) =>
    db
      .delete(startRequests)
      .where(lte(startRequests.at, new Date(now - START_REQUESTS_RETENTION_MS)))
      .returning({ instanceId: startRequests.instanceId })
      .all().length,
});
