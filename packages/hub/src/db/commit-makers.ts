import type { CommitFound } from "@cawco/core/commit-makers";
import type { HarnessKind } from "@cawco/core/harness/kinds";
import { and, desc, eq, isNull, lt, min, or } from "drizzle-orm";
import type { BunSQLiteDatabase } from "drizzle-orm/bun-sqlite";
import { isReadonlyArrayNonEmpty } from "effect/Array";
import { inArray } from "./in-array";
import {
  agents,
  commitMakers,
  instanceConversations,
  instances,
} from "./schema";

/** Who made one commit, as the hub keeps it (schema.ts `commitMakers`). */
export interface CommitMakerRow {
  /** Its author time, epoch seconds. */
  at: number;
  found: CommitFound | null;
  harness: HarnessKind | null;
  instanceId: string | null;
  models: string[];
  paths: string[];
}

export interface CommitMakersDb {
  /** The project's records of commits made in these seconds. */
  readonly at: (
    projectId: string,
    seconds: readonly number[]
  ) => CommitMakerRow[];
  /** Every harness conversation these sessions have had, by session. */
  readonly conversations: (
    instanceIds: readonly string[]
  ) => Map<string, string[]>;
  /** The session each of these harness conversations is of; one the hub holds no session of is absent. */
  readonly holders: (sessionIds: readonly string[]) => Map<string, string>;
  /** When the hub began to keep who made the project's commits; null while it keeps none. */
  readonly keptSince: (projectId: string) => Date | null;
  /** Every machine, and when the hub last heard from it; null for one never heard. */
  readonly machines: () => { lastSeenAt: Date | null; machineId: string }[];
  /** The author time of the last commit `instanceId` made before `at`; null with none. */
  readonly previous: (instanceId: string, at: number) => number | null;
  /** One commit's record, in place of one that says the same session made it, or that nobody is known to. */
  readonly put: (projectId: string, row: CommitMakerRow) => void;
  /** The seconds the project has a record of a commit in. */
  readonly seconds: (projectId: string) => number[];
}

const COLUMNS = {
  at: commitMakers.at,
  found: commitMakers.found,
  harness: commitMakers.harness,
  instanceId: commitMakers.instanceId,
  models: commitMakers.models,
  paths: commitMakers.paths,
};

export const commitMakersDb = (db: BunSQLiteDatabase): CommitMakersDb => ({
  at: (projectId, seconds) =>
    db
      .select(COLUMNS)
      .from(commitMakers)
      .where(
        and(
          eq(commitMakers.projectId, projectId),
          inArray(commitMakers.at, seconds)
        )
      )
      .all(),
  conversations: (instanceIds) => {
    const had = new Map<string, string[]>();
    if (!isReadonlyArrayNonEmpty(instanceIds)) {
      return had;
    }
    for (const { instanceId, sessionId } of [
      ...db
        .select({
          instanceId: instanceConversations.instanceId,
          sessionId: instanceConversations.sessionId,
        })
        .from(instanceConversations)
        .where(inArray(instanceConversations.instanceId, instanceIds))
        .all(),
      ...db
        .select({ instanceId: instances.id, sessionId: instances.sessionId })
        .from(instances)
        .where(inArray(instances.id, instanceIds))
        .all(),
    ]) {
      if (sessionId) {
        had.set(instanceId, [...(had.get(instanceId) ?? []), sessionId]);
      }
    }
    return had;
  },
  holders: (sessionIds) => {
    if (!isReadonlyArrayNonEmpty(sessionIds)) {
      return new Map();
    }
    return new Map(
      [
        ...db
          .select({
            instanceId: instanceConversations.instanceId,
            sessionId: instanceConversations.sessionId,
          })
          .from(instanceConversations)
          .where(inArray(instanceConversations.sessionId, sessionIds))
          .all(),
        ...db
          .select({ instanceId: instances.id, sessionId: instances.sessionId })
          .from(instances)
          .where(inArray(instances.sessionId, sessionIds))
          .all(),
      ].flatMap(({ instanceId, sessionId }) =>
        sessionId ? [[sessionId, instanceId] as const] : []
      )
    );
  },
  keptSince: (projectId) =>
    db
      .select({ at: min(commitMakers.keptAt) })
      .from(commitMakers)
      .where(eq(commitMakers.projectId, projectId))
      .get()?.at ?? null,
  machines: () =>
    db
      .select({ lastSeenAt: agents.lastSeenAt, machineId: agents.machineId })
      .from(agents)
      .all(),
  previous: (instanceId, at) =>
    db
      .select({ at: commitMakers.at })
      .from(commitMakers)
      .where(
        and(eq(commitMakers.instanceId, instanceId), lt(commitMakers.at, at))
      )
      .orderBy(desc(commitMakers.at))
      .limit(1)
      .get()?.at ?? null,
  seconds: (projectId) =>
    db
      .selectDistinct({ at: commitMakers.at })
      .from(commitMakers)
      .where(eq(commitMakers.projectId, projectId))
      .all()
      .map(({ at }) => at),
  put: (projectId, row) => {
    db.transaction((tx) => {
      const before = tx
        .select({ id: commitMakers.id, paths: commitMakers.paths })
        .from(commitMakers)
        .where(
          and(
            eq(commitMakers.projectId, projectId),
            eq(commitMakers.at, row.at),
            or(
              isNull(commitMakers.found),
              row.instanceId === null
                ? undefined
                : eq(commitMakers.instanceId, row.instanceId)
            )
          )
        )
        .all()
        .filter((one) => Bun.deepEquals(one.paths, row.paths))
        .map((one) => one.id);
      tx.delete(commitMakers).where(inArray(commitMakers.id, before)).run();
      tx.insert(commitMakers)
        .values({ projectId, ...row })
        .run();
    });
  },
});
