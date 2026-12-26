import type { HarnessKind } from "@cawco/core/harness/kinds";
import type { SessionOrigin } from "@cawco/core/protocol";
import type { CapabilityKind } from "@cawco/core/suggest";
import { and, eq, gte, lt, sql } from "drizzle-orm";
import type { BunSQLiteDatabase } from "drizzle-orm/bun-sqlite";
import type { NonEmptyReadonlyArray } from "effect/Array";
import { idList } from "./id-list";
import { inArray } from "./in-array";
import {
  agents,
  capabilityCalls,
  instanceConversations,
  instances,
  instanceTooling,
  mcpServers,
} from "./schema";
import type { Tx } from "./tx";

/** The names in a JSON array SQLite took out of a stored listing; none when it held none. */
const namesIn = (json: string | null): string[] => {
  const read: unknown = json === null ? [] : JSON.parse(json);
  return Array.isArray(read)
    ? read.filter((name): name is string => typeof name === "string")
    : [];
};

/** One session's calls of one name on one day, as the counter folds them. */
export interface CapabilityCallsIn {
  count: number;
  day: string;
  instanceId: string;
  kind: CapabilityKind;
  lastAt: Date;
  name: string;
}

/** A session that called a name in a window: when last, and what the session is. */
export interface SessionCall {
  delegateType: string | null;
  harness: HarnessKind | null;
  instanceId: string;
  kind: CapabilityKind;
  lastAt: Date;
  name: string;
  origin: SessionOrigin | null;
  projectId: string | null;
}

/** What a session last listed: the skills behind its `/`, and its MCP servers by name. */
export interface SessionListing {
  machine: string;
  servers: string[];
  skills: string[];
}

export interface CapabilityCallsDb {
  /** Adds counted calls, summing into a row already there and keeping its newest time. */
  readonly add: (rows: CapabilityCallsIn[]) => void;
  /**
   * Each session that called a skill or an MCP server at or after `since`,
   * once per name with its newest call, and what the session is (its
   * project, delegate type, origin, harness). A session the hub no longer
   * keeps has nulls; a backfilled call of no session (`''`) is left out.
   */
  readonly bySession: (since: Date) => SessionCall[];
  /** Whether nothing has been counted yet: the backfill's cue. */
  readonly empty: () => boolean;
  /**
   * What every session active at or after `since` last listed, on which
   * machine (by its label): the skills and servers installed where it ran.
   */
  readonly listings: (since: Date) => SessionListing[];
  /** Drops every row of a day before `day`. */
  readonly prune: (day: string) => void;
  /** The fleet's MCP servers' names, enabled or not. */
  readonly serverNames: () => string[];
  /**
   * The session a harness session id is the hub's for, a conversation a
   * session went on from included, read by key: what a backfilled
   * transcript's calls are kept under.
   */
  readonly sessionOf: (sessionId: string) => string | undefined;
  /** Calls per kind, name and day on or after `day`, every session's summed. */
  readonly since: (
    day: string
  ) => { count: number; day: string; kind: CapabilityKind; name: string }[];
}

/** The calls of the sessions `from` counted as `to`'s, in the caller's transaction: a day both called a name on is one row, both counts in it. */
export const handCalls = (
  tx: Tx,
  from: NonEmptyReadonlyArray<string>,
  to: string
): void => {
  const theirs = sql`instance_id IN (${idList(from)})`;
  tx.run(sql`INSERT INTO ${capabilityCalls} (instance_id, kind, name, day, count, last_at)
    SELECT ${to}, kind, name, day, sum(count), max(last_at) FROM ${capabilityCalls} WHERE ${theirs} GROUP BY kind, name, day
    ON CONFLICT (instance_id, kind, name, day) DO UPDATE SET
      count = ${capabilityCalls}.count + excluded.count,
      last_at = max(${capabilityCalls}.last_at, excluded.last_at)`);
  tx.run(sql`DELETE FROM ${capabilityCalls} WHERE ${theirs}`);
};

export const capabilityCallsDb = (
  db: BunSQLiteDatabase
): CapabilityCallsDb => ({
  add: (rows) => {
    db.transaction((tx) => {
      for (const row of rows) {
        tx.insert(capabilityCalls)
          .values(row)
          .onConflictDoUpdate({
            target: [
              capabilityCalls.instanceId,
              capabilityCalls.kind,
              capabilityCalls.name,
              capabilityCalls.day,
            ],
            set: {
              count: sql`${capabilityCalls.count} + ${row.count}`,
              lastAt: sql`max(${capabilityCalls.lastAt}, ${row.lastAt.getTime()})`,
            },
          })
          .run();
      }
    });
  },
  bySession: (since) =>
    db
      .select({
        instanceId: capabilityCalls.instanceId,
        kind: capabilityCalls.kind,
        name: capabilityCalls.name,
        lastAt: sql<Date>`max(${capabilityCalls.lastAt})`.mapWith(
          capabilityCalls.lastAt
        ),
        projectId: instances.projectId,
        delegateType: instances.delegateType,
        origin: instances.origin,
        harness: instances.harness,
      })
      .from(capabilityCalls)
      .leftJoin(instances, eq(instances.id, capabilityCalls.instanceId))
      .where(
        and(
          inArray(capabilityCalls.kind, ["skill", "mcp"]),
          gte(capabilityCalls.lastAt, since),
          sql`${capabilityCalls.instanceId} <> ''`
        )
      )
      // Found by when each was last called: `+` keeps SQLite off the key's
      // own order (sqlite.org/optoverview.html, "The unary + operator"), by
      // which it walked every call kept.
      .groupBy(
        sql`+${capabilityCalls.instanceId}`,
        capabilityCalls.kind,
        capabilityCalls.name
      )
      .all(),
  empty: () =>
    db
      .select({ day: capabilityCalls.day })
      .from(capabilityCalls)
      .limit(1)
      .get() === undefined,
  // Only the names, taken out by SQLite: each row's whole listing decoded
  // (every server's tools, every command) took 756 ms of a 1 s count over
  // the 9,989 sessions of a copy of the live database, before its hub could
  // listen (2026-12-10), against 286 ms for the names alone.
  listings: (since) =>
    db
      .select({
        machine: agents.hostname,
        servers: sql<
          string | null
        >`(SELECT json_group_array(json_extract(s.value, '$.name')) FROM json_each(${instanceTooling.tooling}, '$.servers') s)`,
        skills: sql<
          string | null
        >`json_extract(${instanceTooling.commands}, '$.skills')`,
      })
      .from(instances)
      .leftJoin(instanceTooling, eq(instanceTooling.instanceId, instances.id))
      .innerJoin(agents, eq(agents.machineId, instances.machineId))
      .where(gte(instances.updatedAt, since))
      .all()
      .map((row) => ({
        machine: row.machine,
        servers: namesIn(row.servers),
        skills: namesIn(row.skills),
      })),
  prune: (day) => {
    db.delete(capabilityCalls).where(lt(capabilityCalls.day, day)).run();
  },
  serverNames: () =>
    db
      .select({ name: mcpServers.name })
      .from(mcpServers)
      .all()
      .map((row) => row.name),
  sessionOf: (sessionId) =>
    db
      .select({ id: instanceConversations.instanceId })
      .from(instanceConversations)
      .where(eq(instanceConversations.sessionId, sessionId))
      .get()?.id ??
    db
      .select({ id: instances.id })
      .from(instances)
      .where(eq(instances.sessionId, sessionId))
      .get()?.id,
  since: (day) =>
    db
      .select({
        kind: capabilityCalls.kind,
        name: capabilityCalls.name,
        day: capabilityCalls.day,
        count: sql<number>`sum(${capabilityCalls.count})`.mapWith(Number),
      })
      .from(capabilityCalls)
      .where(gte(capabilityCalls.day, day))
      .groupBy(capabilityCalls.kind, capabilityCalls.name, capabilityCalls.day)
      .all(),
});
