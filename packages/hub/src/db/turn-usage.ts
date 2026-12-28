import type { HarnessKind } from "@cawco/core/harness/kinds";
import type { ClaudeModelUsage } from "@cawco/core/session-messages";
import { DAY_MS } from "@cawco/core/time";
import { and, asc, desc, eq, gte, isNotNull, lte, sql } from "drizzle-orm";
import type { BunSQLiteDatabase } from "drizzle-orm/bun-sqlite";
import { instances, turnUsage } from "./schema";
import { noteTurns } from "./usage-periods";

/** Two weeks: two weekly windows, enough to measure a rate across a reset. */
const TURN_USAGE_RETENTION_MS = 14 * DAY_MS;

export type TurnUsageRow = typeof turnUsage.$inferSelect;

export interface TurnUsageDb {
  /**
   * The accounts a turn ran on, on `machineId`, since `since`: each one's
   * sign-in there a model's answer proved.
   */
  readonly accountsUsedOn: (machineId: string, since: number) => Set<string>;
  /**
   * What a new session of `delegateType` on `harness` pays for its first
   * turn, dollars: the median of what every recorded session of that type
   * and harness, forked as `forked` says, paid for its own; with no type,
   * of what every one of the harness did, whatever its type, a
   * continuation's summariser aside. A session
   * counts when it started since the oldest turn kept (so its first turn is
   * kept too) and its first turn that is no keep-alive was priced, the
   * turn's rows of every model summed; with how many sessions it rests on.
   * Null when none counts.
   */
  readonly firstTurnUsd: (
    delegateType: string | null,
    harness: HarnessKind,
    forked: boolean
  ) => { sessions: number; usd: number } | null;
  /** The account session `instanceId`'s last recorded turn ran on. */
  readonly lastAccountOf: (instanceId: string) => string | undefined;
  /** One account's turns over a time range, oldest first; every turn with none named. */
  readonly list: (q: {
    accountId?: string;
    since?: number;
    until?: number;
  }) => TurnUsageRow[];
  /** One session's turns since `since`, newest first, at most `limit`. */
  readonly listOf: (
    instanceId: string,
    since: number,
    limit: number
  ) => TurnUsageRow[];
  /** Drops turns older than the retention; how many went. */
  readonly prune: (now?: number) => number;
  /**
   * A claimed turn's rows, and the Claude session's new cumulative baseline,
   * together, each new row counted into the usage summary
   * (usage-periods.ts `noteTurns`); a second put of the same turn's rows is
   * ignored.
   */
  readonly put: (
    instanceId: string,
    rows: TurnUsageRow[],
    seen?: Record<string, ClaudeModelUsage>
  ) => void;
}

/** The middle of `values` (the mean of the two middle ones when even) and how many there are; null for none. */
const median = (values: number[]): { sessions: number; usd: number } | null => {
  const sorted = values.toSorted((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  const low = sorted[middle - 1];
  const high = sorted[middle];
  if (high === undefined) {
    return null;
  }
  return {
    sessions: sorted.length,
    usd: sorted.length % 2 === 1 || low === undefined ? high : (low + high) / 2,
  };
};

export const turnUsageDb = (db: BunSQLiteDatabase): TurnUsageDb => ({
  accountsUsedOn: (machineId, since) =>
    new Set(
      db
        .selectDistinct({ accountId: turnUsage.accountId })
        .from(turnUsage)
        .innerJoin(instances, eq(instances.id, turnUsage.instanceId))
        .where(
          and(
            eq(instances.machineId, machineId),
            gte(turnUsage.at, new Date(since)),
            isNotNull(turnUsage.accountId)
          )
        )
        .all()
        .flatMap((row) => (row.accountId ? [row.accountId] : []))
    ),
  lastAccountOf: (instanceId) =>
    db
      .select({ accountId: turnUsage.accountId })
      .from(turnUsage)
      .where(
        and(
          eq(turnUsage.instanceId, instanceId),
          isNotNull(turnUsage.accountId)
        )
      )
      .orderBy(desc(turnUsage.at))
      .limit(1)
      .get()?.accountId ?? undefined,
  put: (instanceId, rows, seen) => {
    db.transaction((tx) => {
      if (rows.length > 0) {
        // Only the rows written now join the usage summary: a second put of
        // the same turn's rows counts nothing twice.
        noteTurns(
          tx,
          tx
            .insert(turnUsage)
            .values(rows)
            .onConflictDoNothing()
            .returning()
            .all()
        );
      }
      if (seen) {
        tx.update(instances)
          .set({ modelUsageSeen: seen })
          .where(eq(instances.id, instanceId))
          .run();
      }
    });
  },
  // The type's sessions first, by `instances_delegate_type`, then each one's
  // turns by its id: `cross join` holds SQLite to that order (sqlite.org/
  // lang_select.html), where with no statistics it walked every turn kept.
  firstTurnUsd: (delegateType, harness, forked) =>
    median(
      db
        .all<{ usd: number }>(
          sql`with fresh as (
          select ${turnUsage.instanceId} as instance_id, ${turnUsage.resultId} as result_id,
            row_number() over (
              partition by ${turnUsage.instanceId}
              order by ${turnUsage.at}, ${turnUsage.resultId}
            ) as n
          from ${instances}
          cross join ${turnUsage} on ${turnUsage.instanceId} = ${instances.id}
          where ${instances.harness} = ${harness}
            ${delegateType === null ? sql`and ${instances.kind} <> 'summariser'` : sql`and ${instances.delegateType} = ${delegateType}`}
            and (${instances.forkedFrom} is not null) = ${forked ? 1 : 0}
            and ${instances.createdAt} >= (select min(${turnUsage.at}) from ${turnUsage})
            and ${turnUsage.keepAlive} = 0
        )
        select sum(${turnUsage.costUsd}) as usd
        from fresh
        inner join ${turnUsage}
          on ${turnUsage.instanceId} = fresh.instance_id
          and ${turnUsage.resultId} = fresh.result_id
        where fresh.n = 1
        group by fresh.instance_id
        having count(${turnUsage.costUsd}) > 0`
        )
        .map((row) => row.usd)
    ),
  list: ({ accountId, since, until }) =>
    db
      .select()
      .from(turnUsage)
      .where(
        and(
          ...(accountId ? [eq(turnUsage.accountId, accountId)] : []),
          ...(since === undefined ? [] : [gte(turnUsage.at, new Date(since))]),
          ...(until === undefined ? [] : [lte(turnUsage.at, new Date(until))])
        )
      )
      .orderBy(asc(turnUsage.at))
      .all(),
  listOf: (instanceId, since, limit) =>
    db
      .select()
      .from(turnUsage)
      .where(
        and(
          eq(turnUsage.instanceId, instanceId),
          gte(turnUsage.at, new Date(since))
        )
      )
      .orderBy(desc(turnUsage.at))
      .limit(limit)
      .all(),
  prune: (now = Date.now()) =>
    db
      .delete(turnUsage)
      .where(lte(turnUsage.at, new Date(now - TURN_USAGE_RETENTION_MS)))
      .returning({ resultId: turnUsage.resultId })
      .all().length,
});
