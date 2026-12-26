/**
 * THE USAGE SUMMARY IS SUMMED ON THE VIEWS THREAD. It adds up every bucket
 * its question covers, which may be all of them, so no key bounds it: it runs
 * on that thread's own reader (views/read.ts), and the hub's thread asks for
 * it by message (the law `control-reads-keyed`, statement-plans.ts).
 */
import { REMOVED_MACHINE } from "@cawco/core/join";
import { resolveRates } from "@cawco/core/usage/pricing";
import type {
  UsageGroupBy,
  UsageSummary,
  UsageSummaryRow,
  UsageTotals,
} from "@cawco/core/usage/types";
import { USAGE_HARNESSES } from "@cawco/core/usage/types";
import { and, eq, gte, isNotNull, lte, sql } from "drizzle-orm";
import type { BunSQLiteDatabase } from "drizzle-orm/bun-sqlite";
import { sessionLabel } from "../labels";
import { startedInColumn } from "./own-folder";
import { agents, instances, usageBuckets } from "./schema";

/** What a usage summary covers, and what it groups on. */
export interface UsageAsked {
  groupBy: UsageGroupBy;
  harness?: string;
  machineId?: string;
  since?: number;
  until?: number;
}

/** A path's last folder, or undefined for none. */
const folderOf = (path: string | null | undefined): string | undefined =>
  (path ?? "").split("/").filter(Boolean).pop();

/** Aggregates buckets in SQL (SUM/GROUP BY) and names the unpriced models. */
export const usageSummaryOf = (
  db: BunSQLiteDatabase
): ((asked: UsageAsked) => UsageSummary) => {
  /** The column a usage summary groups on. */
  const usageKey = (groupBy: UsageGroupBy) => {
    if (groupBy === "start") {
      return usageBuckets.start;
    }
    if (groupBy === "machine") {
      return usageBuckets.machineId;
    }
    if (groupBy === "model") {
      return usageBuckets.model;
    }
    if (groupBy === "project") {
      return usageBuckets.project;
    }
    return usageBuckets.sessionId;
  };

  /** Each machine by id, for naming summary rows; a removed one keeps its place. */
  const usageMachines = (wanted: boolean) => {
    const machines = new Map(
      wanted
        ? db
            .select({
              id: agents.machineId,
              hostname: agents.hostname,
              os: agents.os,
            })
            .from(agents)
            .all()
            .map((agent) => [agent.id, agent])
        : []
    );
    return (id: string) =>
      machines.get(id) ?? { id, hostname: REMOVED_MACHINE, os: "" };
  };

  /** Each harness session's newest instance: its address and its name. */
  const usageSessions = (wanted: boolean) => {
    const sessions = new Map<
      string,
      { id: string; name: string; at: number }
    >();
    if (!wanted) {
      return sessions;
    }
    for (const row of db
      .select({
        id: instances.id,
        sessionId: instances.sessionId,
        title: instances.title,
        derivedTitle: instances.derivedTitle,
        cwd: instances.cwd,
        harness: instances.harness,
        launchDir: instances.launchDir,
        startedIn: startedInColumn,
        updatedAt: instances.updatedAt,
      })
      .from(instances)
      .where(isNotNull(instances.sessionId))
      .all()) {
      const at = row.updatedAt.getTime();
      const sessionId = row.sessionId ?? "";
      const held = sessions.get(sessionId);
      if (!held || at > held.at) {
        sessions.set(sessionId, {
          id: row.id,
          name: row.title ?? row.derivedTitle ?? sessionLabel(row).name,
          at,
        });
      }
    }
    return sessions;
  };

  /** A usage query's harness: its buckets, or none for a harness this build does not scan. */
  const harnessIs = (harness: string) => {
    const scanned = USAGE_HARNESSES.find((one) => one === harness);
    return scanned === undefined ? sql`0` : eq(usageBuckets.harness, scanned);
  };

  /** The window a usage query names, or nothing — the filters fold into one AND. */
  const usageWhere = (q: {
    since?: number;
    until?: number;
    harness?: string;
    machineId?: string;
  }) =>
    and(
      q.since === undefined ? undefined : gte(usageBuckets.start, q.since),
      q.until === undefined ? undefined : lte(usageBuckets.start, q.until),
      q.harness === undefined ? undefined : harnessIs(q.harness),
      q.machineId === undefined
        ? undefined
        : eq(usageBuckets.machineId, q.machineId)
    );

  return ({ since, until, harness, machineId, groupBy }) => {
    const key = usageKey(groupBy);
    const groups = db
      .select({
        key,
        // A session's buckets all come from the one machine and checkout
        // that ran it, so max() is that machine and that folder.
        machineId: sql<string>`max(${usageBuckets.machineId})`,
        project: sql<string>`max(${usageBuckets.project})`,
        projectPath: sql<string | null>`max(${usageBuckets.projectPath})`,
        input: sql<number>`sum(${usageBuckets.inputTokens})`,
        output: sql<number>`sum(${usageBuckets.outputTokens})`,
        cacheCreation: sql<number>`sum(${usageBuckets.cacheCreationTokens})`,
        cacheRead: sql<number>`sum(${usageBuckets.cacheReadTokens})`,
        reasoning: sql<number>`sum(${usageBuckets.reasoningTokens})`,
        costUsd: sql<number>`sum(${usageBuckets.costUsd})`,
        messages: sql<number>`sum(${usageBuckets.messages})`,
      })
      .from(usageBuckets)
      .where(usageWhere({ since, until, harness, machineId }))
      .groupBy(key)
      .orderBy(key)
      .all();

    // Rows are shown by name, never by id: a machine by its hostname, a
    // session by the title its instance carries (else what it was first
    // asked, else its folder), and a session run outside CawCo by its
    // folder.
    const named = groupBy === "machine" || groupBy === "session";
    const machineOf = usageMachines(named);
    const sessions = usageSessions(groupBy === "session");

    const rows: UsageSummaryRow[] = groups.map((group) => {
      const instance = sessions.get(String(group.key));
      let label = String(group.key);
      if (groupBy === "machine") {
        label = machineOf(String(group.key)).hostname;
      } else if (groupBy === "session") {
        label = instance?.name ?? folderOf(group.projectPath) ?? group.project;
      }
      return {
        key: group.key,
        label,
        machine: named ? machineOf(group.machineId) : null,
        instanceId: instance?.id ?? null,
        input: group.input ?? 0,
        output: group.output ?? 0,
        cacheCreation: group.cacheCreation ?? 0,
        cacheRead: group.cacheRead ?? 0,
        reasoning: group.reasoning ?? 0,
        costUsd: group.costUsd ?? 0,
        messages: group.messages ?? 0,
      };
    });

    const totals: UsageTotals = {
      input: 0,
      output: 0,
      cacheCreation: 0,
      cacheRead: 0,
      reasoning: 0,
      costUsd: 0,
      messages: 0,
    };
    for (const group of rows) {
      totals.input += group.input;
      totals.output += group.output;
      totals.cacheCreation += group.cacheCreation;
      totals.cacheRead += group.cacheRead;
      totals.reasoning += group.reasoning;
      totals.costUsd += group.costUsd;
      totals.messages += group.messages;
    }

    // Models the pricing snapshot cannot price at all. Ask the pricing module
    // rather than inferring from a $0 total: a genuinely free model (say
    // `deepseek-v4-flash-free`, published at 0/0/0) also totals $0, and
    // calling that "no published price" is a lie. `resolveRates` returns null
    // only on a real miss, for the model on its provider. One its harness
    // priced itself (OpenCode's own cost) has a price. Scoped by
    // harness/machine but not by time — a model's missing price does not
    // come and go.
    const now = Date.now();
    const missingPricing = db
      .select({
        model: usageBuckets.model,
        provider: usageBuckets.provider,
        costUsd: sql<number>`sum(${usageBuckets.costUsd})`,
      })
      .from(usageBuckets)
      .where(
        and(
          sql`${usageBuckets.inputTokens} + ${usageBuckets.outputTokens} + ${usageBuckets.cacheCreationTokens} + ${usageBuckets.cacheReadTokens} + ${usageBuckets.reasoningTokens} > 0`,
          harness === undefined ? undefined : harnessIs(harness),
          machineId === undefined
            ? undefined
            : eq(usageBuckets.machineId, machineId)
        )
      )
      .groupBy(usageBuckets.model, usageBuckets.provider)
      .all()
      .filter((row) => row.costUsd === 0)
      .map((row) => (row.provider ? `${row.provider}/${row.model}` : row.model))
      .filter((model) => resolveRates(model, now) === null);

    return { rows, totals, missingPricing };
  };
};
