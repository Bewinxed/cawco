/**
 * What the hub knows of a machine's stored Claude conversations that says
 * whether each has to stay (hub kept-conversations.ts), read in a few
 * statements for the whole machine: thousands of sessions are asked of at
 * once.
 */
import { CLAUDE } from "@cawco/core/harness/claude";
import type { InstanceStatus } from "@cawco/core/protocol";
import { and, eq, isNotNull, isNull, ne, notInArray, or } from "drizzle-orm";
import type { BunSQLiteDatabase } from "drizzle-orm/bun-sqlite";
import { inArray } from "./in-array";
import {
  instanceConversations,
  instances,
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

export interface KeptConversationsDb {
  /** Every Claude conversation of the sessions on `machineId`, however long ago each ran, but of one being deleted: its deletion takes it. */
  readonly on: (machineId: string) => SessionConversation[];
  /** The conversations on `machineId` the person deleted. */
  readonly purged: (machineId: string) => string[];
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
  const standsOn = (machineId: string) =>
    and(
      eq(instances.machineId, machineId),
      eq(instances.machineRemoved, false),
      or(
        isNull(instances.endIntent),
        notInArray(instances.endIntent, ["delete", "delete-transcript"])
      )
    );
  return {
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
    purged: (machineId) =>
      db
        .select({ sessionId: purgedSessions.sessionId })
        .from(purgedSessions)
        .where(eq(purgedSessions.machineId, machineId))
        .all()
        .map((row) => row.sessionId),
    working: () =>
      new Set(
        [
          ...db
            .select({ id: workItems.instanceId })
            .from(workItems)
            .where(inArray(workItems.state, ["starting", "running"]))
            .all(),
          ...db
            .select({ id: workItems.instanceId })
            .from(workspaces)
            .innerJoin(workItems, eq(workItems.workspaceId, workspaces.id))
            .where(ne(workspaces.state, "archived"))
            .all(),
          ...db
            .selectDistinct({ id: sentMessages.instanceId })
            .from(sentMessages)
            .where(eq(sentMessages.state, "pending"))
            .all(),
          ...db
            .selectDistinct({ id: sessionPlanSteps.instanceId })
            .from(sessionPlanSteps)
            .where(and(isNotNull(sessionPlanSteps.waitsOn), stepOpen))
            .all(),
        ].map((row) => row.id)
      ),
  };
};
