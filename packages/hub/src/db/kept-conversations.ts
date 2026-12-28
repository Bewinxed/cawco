/**
 * What the hub knows of a machine's stored Claude conversations that says
 * whether each has to stay (hub kept-conversations.ts), read in a few
 * statements for the whole machine: thousands of sessions are asked of at
 * once.
 */
import { CLAUDE } from "@cawco/core/harness/claude";
import type { HarnessKind } from "@cawco/core/harness/kinds";
import type { InstanceStatus } from "@cawco/core/protocol";
import type {
  RanConversation,
  StoredConversation,
} from "@cawco/core/session/controls";
import {
  and,
  eq,
  isNotNull,
  isNull,
  ne,
  not,
  notExists,
  or,
} from "drizzle-orm";
import type { BunSQLiteDatabase } from "drizzle-orm/bun-sqlite";
import { isReadonlyArrayNonEmpty } from "effect/Array";
import { inArray } from "./in-array";
import {
  instanceConversations,
  instances,
  leftConversations,
  purgedSessions,
  sentMessages,
  sessionPlanSteps,
  workItems,
  workspaces,
} from "./schema";
import { stepOpen } from "./session-plans";

/** One conversation of a session: the one it runs, or one it went on from. */
export interface SessionConversation {
  /** The account whose dir it is in; null: the machine's own. */
  accountId: string | null;
  /** Its session is marked as having no conversation any more (core `conversation-gone`): always false of one it went on from. */
  gone: boolean;
  instanceId: string;
  kind: string;
  sessionId: string;
  status: InstanceStatus;
  /** Null on a session nobody delegated. */
  workItemId: string | null;
}

/** A conversation a session's deletion takes, and where it is stored. */
export interface OwnConversation {
  /** The account it is stored for; null: the machine's own. */
  accountId: string | null;
  harness: HarnessKind;
  sessionId: string;
}

export interface KeptConversationsDb {
  /** Of the conversations `sessionIds` of `machineId`, those whose session's row went with no word of its files: it was removed while a build ran that knew nothing of what machines keep, one no session has now. */
  readonly forgotten: (
    machineId: string,
    sessionIds: readonly string[]
  ) => string[];
  /** The conversations `sessionIds` are handed back on `machineId`: nothing is owed of them. */
  readonly handedBack: (
    machineId: string,
    sessionIds: readonly string[]
  ) => void;
  /** The conversations on `machineId` whose sessions' rows are gone and whose files stay, each owed to it (schema `leftConversations`): none a session has again, one being deleted too. */
  readonly left: (machineId: string) => StoredConversation[];
  /** Every conversation of session `instanceId`, the ones it went on from too, that no other session still has: one being deleted itself has none. */
  readonly ofSession: (instanceId: string) => OwnConversation[];
  /** Every Claude conversation of the sessions on `machineId`, however long ago each ran, but of one being deleted: its deletion takes it. */
  readonly on: (machineId: string) => SessionConversation[];
  /** Every conversation of another harness than Claude Code of the sessions on `machineId`, but of one being deleted, and one marked gone. */
  readonly ran: (machineId: string) => RanConversation[];
  /** The sessions on `machineId` that went on from conversation `sessionId`, and stand. */
  readonly wentOnFrom: (machineId: string, sessionId: string) => string[];
  /** The sessions whose work is open by the hub's own rows: a live work item, a workspace that stands or is held, a message not read yet, a wait on a step of their plan. */
  readonly working: () => Set<string>;
}

export const keptConversationsDb = (
  db: BunSQLiteDatabase
): KeptConversationsDb => {
  const ofSession = {
    instanceId: instances.id,
    kind: instances.kind,
    status: instances.status,
    workItemId: instances.workItemId,
  };
  const deleting = inArray(instances.endIntent, [
    "delete",
    "delete-transcript",
  ]);
  const standsOn = (machineId: string) =>
    and(
      eq(instances.machineId, machineId),
      eq(instances.machineRemoved, false),
      or(isNull(instances.endIntent), not(deleting))
    );
  /** No session has the conversation `column` names, or went on from it, one being deleted included. */
  const noneHas = (
    column: typeof leftConversations.sessionId | typeof purgedSessions.sessionId
  ) =>
    and(
      notExists(
        db
          .select({ id: instances.id })
          .from(instances)
          .where(eq(instances.sessionId, column))
      ),
      notExists(
        db
          .select({ id: instanceConversations.instanceId })
          .from(instanceConversations)
          .where(eq(instanceConversations.sessionId, column))
      )
    );
  /** Of the conversations `keys`, those a session other than `instanceId`, not being deleted itself, runs or went on from. */
  const heldElsewhere = (
    instanceId: string,
    keys: readonly string[]
  ): Set<string> => {
    if (!isReadonlyArrayNonEmpty(keys)) {
      return new Set();
    }
    const stays = and(
      ne(instances.id, instanceId),
      or(isNull(instances.endIntent), not(deleting))
    );
    return new Set(
      [
        ...db
          .select({ sessionId: instances.sessionId })
          .from(instances)
          .where(and(inArray(instances.sessionId, keys), stays))
          .all(),
        ...db
          .select({ sessionId: instanceConversations.sessionId })
          .from(instanceConversations)
          .innerJoin(
            instances,
            eq(instances.id, instanceConversations.instanceId)
          )
          .where(and(inArray(instanceConversations.sessionId, keys), stays))
          .all(),
      ].flatMap(({ sessionId }) => sessionId ?? [])
    );
  };
  return {
    ofSession: (instanceId) => {
      const all = [
        ...db
          .select({
            accountId: instances.accountId,
            harness: instances.harness,
            sessionId: instances.sessionId,
          })
          .from(instances)
          .where(eq(instances.id, instanceId))
          .all(),
        ...db
          .select({
            accountId: instanceConversations.accountId,
            harness: instanceConversations.harness,
            sessionId: instanceConversations.sessionId,
          })
          .from(instanceConversations)
          .where(eq(instanceConversations.instanceId, instanceId))
          .all(),
      ].flatMap(({ sessionId, ...one }) =>
        sessionId === null ? [] : [{ ...one, sessionId }]
      );
      const held = heldElsewhere(
        instanceId,
        all.map((one) => one.sessionId)
      );
      return all.filter((one) => !held.has(one.sessionId));
    },
    on: (machineId) => [
      ...db
        .select({
          ...ofSession,
          accountId: instances.accountId,
          kindOfError: instances.lastErrorKind,
          sessionId: instances.sessionId,
        })
        .from(instances)
        .where(
          and(
            standsOn(machineId),
            eq(instances.harness, CLAUDE.kind),
            isNotNull(instances.sessionId)
          )
        )
        .all()
        .flatMap(({ kindOfError, sessionId, ...row }) =>
          sessionId === null
            ? []
            : [{ ...row, gone: kindOfError === "conversation-gone", sessionId }]
        ),
      ...db
        .select({
          ...ofSession,
          accountId: instanceConversations.accountId,
          sessionId: instanceConversations.sessionId,
        })
        .from(instanceConversations)
        .innerJoin(
          instances,
          eq(instances.id, instanceConversations.instanceId)
        )
        .where(
          and(
            standsOn(machineId),
            eq(instanceConversations.harness, CLAUDE.kind)
          )
        )
        .all()
        .map((row) => ({ ...row, gone: false })),
    ],
    ran: (machineId) => [
      ...db
        .select({
          accountId: instances.accountId,
          harness: instances.harness,
          sessionId: instances.sessionId,
        })
        .from(instances)
        .where(
          and(
            standsOn(machineId),
            ne(instances.harness, CLAUDE.kind),
            or(
              isNull(instances.lastErrorKind),
              ne(instances.lastErrorKind, "conversation-gone")
            )
          )
        )
        .all()
        .flatMap(({ sessionId, ...one }) =>
          sessionId === null ? [] : [{ ...one, sessionId }]
        ),
      ...db
        .select({
          accountId: instanceConversations.accountId,
          harness: instanceConversations.harness,
          sessionId: instanceConversations.sessionId,
        })
        .from(instanceConversations)
        .innerJoin(
          instances,
          eq(instances.id, instanceConversations.instanceId)
        )
        .where(
          and(
            standsOn(machineId),
            ne(instanceConversations.harness, CLAUDE.kind)
          )
        )
        .all(),
    ],
    handedBack: (machineId, sessionIds) => {
      if (!isReadonlyArrayNonEmpty(sessionIds)) {
        return;
      }
      db.delete(leftConversations)
        .where(
          and(
            eq(leftConversations.machineId, machineId),
            inArray(leftConversations.sessionId, sessionIds)
          )
        )
        .run();
    },
    forgotten: (machineId, sessionIds) =>
      isReadonlyArrayNonEmpty(sessionIds)
        ? db
            .select({ sessionId: purgedSessions.sessionId })
            .from(purgedSessions)
            .where(
              and(
                eq(purgedSessions.machineId, machineId),
                inArray(purgedSessions.sessionId, sessionIds),
                noneHas(purgedSessions.sessionId),
                notExists(
                  db
                    .select({ id: leftConversations.sessionId })
                    .from(leftConversations)
                    .where(
                      and(
                        eq(
                          leftConversations.machineId,
                          purgedSessions.machineId
                        ),
                        eq(
                          leftConversations.sessionId,
                          purgedSessions.sessionId
                        )
                      )
                    )
                )
              )
            )
            .all()
            .map((row) => row.sessionId)
        : [],
    wentOnFrom: (machineId, sessionId) =>
      db
        .select({ id: instances.id })
        .from(instanceConversations)
        .innerJoin(
          instances,
          eq(instances.id, instanceConversations.instanceId)
        )
        .where(
          and(
            eq(instanceConversations.sessionId, sessionId),
            standsOn(machineId)
          )
        )
        .all()
        .map((row) => row.id),
    left: (machineId) =>
      db
        .select({
          accountId: leftConversations.accountId,
          sessionId: leftConversations.sessionId,
        })
        .from(leftConversations)
        .where(
          and(
            eq(leftConversations.machineId, machineId),
            noneHas(leftConversations.sessionId)
          )
        )
        .all(),
    working: () => {
      const standing = db
        .select({ id: workspaces.id })
        .from(workspaces)
        .where(ne(workspaces.state, "archived"))
        .all()
        .map((row) => row.id);
      return new Set(
        [
          ...db
            .select({ id: workItems.instanceId })
            .from(workItems)
            .where(inArray(workItems.state, ["starting", "running"]))
            .all(),
          ...(isReadonlyArrayNonEmpty(standing)
            ? db
                .select({ id: workItems.instanceId })
                .from(workItems)
                .where(inArray(workItems.workspaceId, standing))
                .all()
            : []),
          // In the order of the index that holds the pending ones alone.
          ...db
            .select({ id: sentMessages.instanceId })
            .from(sentMessages)
            .where(eq(sentMessages.state, "pending"))
            .orderBy(sentMessages.acceptedAt)
            .all(),
          ...db
            .selectDistinct({ id: sessionPlanSteps.instanceId })
            .from(sessionPlanSteps)
            .where(and(isNotNull(sessionPlanSteps.waitsOn), stepOpen))
            .all(),
        ].map((row) => row.id)
      );
    },
  };
};
