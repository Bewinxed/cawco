/**
 * What the domain stores share: the connection and the closures more than
 * one of them calls. `db/index.ts` builds it once and hands it to each.
 */

import type { FleetDeniedTool } from "@cawco/core/fleet";
import { CLAUDE } from "@cawco/core/harness/claude";
import { and, eq, isNotNull, isNull, not, sql } from "drizzle-orm";
import type { BunSQLiteDatabase } from "drizzle-orm/bun-sqlite";
import {
  isReadonlyArrayNonEmpty,
  type NonEmptyReadonlyArray,
} from "effect/Array";
import { type AreasDb, areasDb } from "./areas";
import { type ArtifactEvents, artifactEvents, projectPage } from "./artifacts";
import type { TakeChanges } from "./board-log";
import { idList } from "./id-list";
import { inArray } from "./in-array";
import { walkOwned } from "./owned-rows";
import {
  artifacts,
  designProposals,
  fleetDeniedTools,
  instanceAliases,
  instanceConversations,
  instances,
  leftConversations,
  purgedSessions,
  SUPERVISOR_CONFIG_ID,
  supervisorConfig,
  taskLinks,
} from "./schema";
import { type Revocations, revocations } from "./session-identity";
import { planLinkOwner, type TaskLinksDb, taskLinksDb } from "./task-links";
import type { Tx } from "./tx";

export interface DbCore extends ArtifactEvents, Revocations {
  /** The areas and which project sits in which (db/areas.ts). */
  readonly areasStore: AreasDb;
  readonly db: BunSQLiteDatabase;
  /** The replacement for each of the fleet's denied tools that names one, by that tool. */
  readonly deniedInstead: () => Record<string, string>;
  /** The fleet's tool denials, in the order they were added. */
  readonly deniedToolNames: () => string[];
  /** The fleet's tool denials with each one's replacement, in the order they were added. */
  readonly deniedToolRows: () => FleetDeniedTool[];
  /** Deletes session rows and everything keyed to them, inside the caller's transaction. */
  readonly dropInstances: (tx: Tx, ids: readonly string[]) => void;
  /** The fleet's choices row, which drizzle 0032 writes on every hub. */
  readonly supervisorChoices: () => typeof supervisorConfig.$inferSelect;
  /** The board's change log (db/board-log.ts). */
  readonly takeChanges: TakeChanges;
  readonly taskLinksOf: TaskLinksDb;
}

export const dbCore = (
  db: BunSQLiteDatabase,
  takeChanges: TakeChanges
): DbCore => {
  const areasStore = areasDb(db);
  const taskLinksOf = taskLinksDb(db);
  const events = artifactEvents(db);
  const credentials = revocations(db);
  const { dropArtifacts } = events;
  const { revokeIdentities } = credentials;

  /**
   * Every conversation of the sessions `ids` that no other session still
   * holds, recorded purged (`purged_sessions`, by its machine and harness
   * key): find and Recent leave it out though its machine's index keeps its
   * words. Its current one and each it went on from (`instance_conversations`)
   * are on its machine; one a fold handed to the survivor, which reads it as
   * its own earlier conversation, stays. A Claude one the person was not
   * deleting stays on its machine, which is owed the word that it is left
   * there (`left_conversations`).
   */
  const purgeConversations = (
    tx: Tx,
    ids: NonEmptyReadonlyArray<string>
  ): void => {
    const going = new Set(ids);
    const named = [
      ...tx
        .select({
          accountId: instances.accountId,
          endIntent: instances.endIntent,
          harness: instances.harness,
          machineId: instances.machineId,
          sessionId: instances.sessionId,
        })
        .from(instances)
        .where(inArray(instances.id, ids))
        .all(),
      ...tx
        .select({
          accountId: instanceConversations.accountId,
          endIntent: instances.endIntent,
          harness: instanceConversations.harness,
          machineId: instances.machineId,
          sessionId: instanceConversations.sessionId,
        })
        .from(instanceConversations)
        .innerJoin(
          instances,
          eq(instances.id, instanceConversations.instanceId)
        )
        .where(inArray(instanceConversations.instanceId, ids))
        .all(),
    ].flatMap(({ sessionId, ...one }) =>
      sessionId ? [{ ...one, sessionId }] : []
    );
    const keys = [...new Set(named.map((one) => one.sessionId))];
    if (!isReadonlyArrayNonEmpty(keys)) {
      return;
    }
    const held = new Set(
      [
        ...tx
          .select({ id: instances.id, sessionId: instances.sessionId })
          .from(instances)
          .where(inArray(instances.sessionId, keys))
          .all(),
        ...tx
          .select({
            id: instanceConversations.instanceId,
            sessionId: instanceConversations.sessionId,
          })
          .from(instanceConversations)
          .where(inArray(instanceConversations.sessionId, keys))
          .all(),
      ].flatMap(({ id, sessionId }) =>
        going.has(id) || !sessionId ? [] : [sessionId]
      )
    );
    const now = new Date();
    for (const one of named) {
      const { accountId, endIntent, harness, machineId, sessionId } = one;
      if (held.has(sessionId)) {
        continue;
      }
      tx.insert(purgedSessions)
        .values({ machineId, purgedAt: now, sessionId })
        .onConflictDoNothing()
        .run();
      if (harness === CLAUDE.kind && endIntent !== "delete-transcript") {
        tx.insert(leftConversations)
          .values({ accountId, leftAt: now, machineId, sessionId })
          .onConflictDoUpdate({
            set: { accountId, leftAt: now },
            target: [leftConversations.machineId, leftConversations.sessionId],
          })
          .run();
      }
    }
  };

  /**
   * A session of `ids` that went on in one of its own (`continued_into`) is
   * a former id of that one once its row goes, as a fold's is: what still
   * names it (a send, a link, the words its continuation carries, whose
   * files its machine keeps) reaches the session it went on in.
   */
  const leaveAliases = (tx: Tx, ids: NonEmptyReadonlyArray<string>): void => {
    for (const { id, now } of tx
      .select({ id: instances.id, now: instances.continuedInto })
      .from(instances)
      .where(
        and(inArray(instances.id, ids), isNotNull(instances.continuedInto))
      )
      .all()) {
      if (!now || ids.includes(now)) {
        continue;
      }
      const instanceId =
        tx
          .select({ now: instanceAliases.instanceId })
          .from(instanceAliases)
          .where(eq(instanceAliases.id, now))
          .get()?.now ?? now;
      tx.update(instanceAliases)
        .set({ instanceId })
        .where(eq(instanceAliases.instanceId, id))
        .run();
      tx.insert(instanceAliases)
        .values({ id, instanceId, folded: true })
        .onConflictDoNothing()
        .run();
    }
  };

  /**
   * Deletes session rows and everything keyed to them, inside the caller's
   * transaction — the one way a session leaves the hub, whether its machine
   * went with it or it never started at all.
   */
  const dropInstances = (tx: Tx, list: readonly string[]): void => {
    if (!isReadonlyArrayNonEmpty(list)) {
      return;
    }
    purgeConversations(tx, list);
    leaveAliases(tx, list);
    // What its plan's steps waited on (db/task-links.ts `planLinkOwner`).
    tx.delete(taskLinks)
      .where(inArray(taskLinks.taskId, list.map(planLinkOwner)))
      .run();
    // What belonged to those sessions goes with them; what only pointed at
    // one keeps its own history, pointing nowhere (a delegate whose parent
    // went); and what their credentials granted ends.
    walkOwned(
      "drop",
      {
        design_proposals: () => {
          tx.delete(designProposals)
            .where(
              and(
                inArray(designProposals.instanceId, list),
                isNull(designProposals.approvedIn)
              )
            )
            .run();
        },
        session_identities: () => revokeIdentities(tx, list),
      },
      ({ column, drop }) => {
        const name = column.table;
        const by = sql.identifier(column.name);
        tx.run(
          drop === "delete"
            ? sql`DELETE FROM ${name} WHERE ${by} IN (${idList(list)})`
            : sql`UPDATE ${name} SET ${by} = NULL WHERE ${by} IN (${idList(list)})`
        );
      }
    );
    // Their artifacts go with them, but a project's page: its life is its
    // source's in the project's folder, so it stays with no session (the
    // key's set null), its picks and places kept.
    dropArtifacts(
      tx,
      and(inArray(artifacts.instanceId, list), not(projectPage))
    );
    tx.delete(instances).where(inArray(instances.id, list)).run();
  };

  const deniedToolRows = (): FleetDeniedTool[] =>
    db
      .select()
      .from(fleetDeniedTools)
      .orderBy(sql`rowid`)
      .all()
      .map(({ tool, useInstead }) => ({
        tool,
        ...(useInstead ? { useInstead } : {}),
      }));

  const deniedToolNames = (): string[] =>
    deniedToolRows().map(({ tool }) => tool);

  const deniedInstead = (): Record<string, string> =>
    Object.fromEntries(
      deniedToolRows().flatMap(({ tool, useInstead }) =>
        useInstead ? [[tool, useInstead]] : []
      )
    );

  const choicesRow = db
    .select()
    .from(supervisorConfig)
    .where(eq(supervisorConfig.id, SUPERVISOR_CONFIG_ID))
    .prepare();

  /** The fleet's choices row, which drizzle 0032 writes on every hub. */
  const supervisorChoices = (): typeof supervisorConfig.$inferSelect => {
    const row = choicesRow.get();
    if (!row) {
      throw new Error(
        `supervisor_config has no '${SUPERVISOR_CONFIG_ID}' row: drizzle 0032 writes it, so this database did not migrate`
      );
    }
    return row;
  };

  return {
    ...events,
    ...credentials,
    areasStore,
    db,
    deniedInstead,
    deniedToolNames,
    deniedToolRows,
    dropInstances,
    supervisorChoices,
    takeChanges,
    taskLinksOf,
  };
};
