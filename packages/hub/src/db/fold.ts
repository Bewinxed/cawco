/**
 * A session going on in a new conversation, under a new row: folded into one
 * session with it ({@link FoldDb.foldContinued}), or as a session of its own
 * that takes on what the one before it had ({@link FoldDb.carryOn}). What
 * each kind of row a session owns does is owned-rows.ts's.
 */

import { CONTINUATION_ORIGIN } from "@cawco/core/harness/kinds";
import { REACH_ASK_TOOL } from "@cawco/core/reach-rights";
import { and, asc, eq, gte, isNull, ne, or, sql } from "drizzle-orm";
import {
  isReadonlyArrayNonEmpty,
  map,
  type NonEmptyReadonlyArray,
} from "effect/Array";
import { handCalls } from "./capability-calls";
import type { DbCore } from "./core";
import { idList } from "./id-list";
import { inArray } from "./in-array";
import {
  conversationsOf,
  mayStartOf,
  putConversations,
  putMayStart,
} from "./instances";
import { handRows, walkOwned } from "./owned-rows";
import { ownerKey } from "./owner-columns";
import {
  asks,
  delegateEvents,
  instanceAliases,
  instanceConversations,
  instanceMayStart,
  instances,
  limitEvents,
  type PriorConversation,
  planChanges,
  sentMessageBodies,
  sentMessages,
} from "./schema";
import { writeBody } from "./sends";
import { copySteps } from "./session-plans";
import type { Tx } from "./tx";

/** What folding a session's former rows into it did, for the hub's log. */
interface FoldedSession {
  /** The former rows whose process may still run: each is ended at its machine's register, then goes. */
  ending: string[];
  formers: string[];
  instanceId: string;
  /** Sends that failed only because a process went away, pending again for the session now. */
  owedAgain: string[];
}

type SessionRow = typeof instances.$inferSelect;

/**
 * What of a session's row is its conversation's, its process's or its
 * launch's: a fold leaves the survivor's own. Every other column says in
 * {@link FoldDb.foldContinued}'s fold what it is of the sessions folded, the
 * type's to hold, so a column added later is not lost there unsaid.
 */
type OfTheSurvivor =
  // Which process, on which machine and folder, and how it stands or ends.
  | "cwd"
  | "endAttempts"
  | "endConfirmedAt"
  | "endIntent"
  | "endReason"
  | "endRetryAt"
  | "freshStartAt"
  | "id"
  | "lastError"
  | "lastErrorKind"
  | "launchDir"
  | "machineId"
  | "machineRemoved"
  | "owedAt"
  | "owedSpawn"
  | "personStoppedAt"
  | "scratchWorktree"
  | "folderGone"
  | "storeUnread"
  | "launched"
  | "workplace"
  | "spawnedAt"
  | "startSentAt"
  | "status"
  | "turnEndedAt"
  | "turnOpenAt"
  | "updatedAt"
  | "wakesItself"
  // Its conversation, and what its harness said of that.
  | "cacheColdAt"
  | "cacheColdReason"
  | "cacheColdUnread"
  | "cacheTtl"
  | "contextReadAt"
  | "contextTokens"
  | "effort"
  | "forkedFrom"
  | "keepAliveSent"
  | "keepAliveStopped"
  | "keepAliveTurn"
  | "lastRequestAt"
  | "modelUsageSeen"
  | "sessionId"
  // What its start said, from the session it goes on from (continuations.ts `spawnTarget`, spawns.ts `carriedFrom`).
  | "accountId"
  | "chosenEffort"
  | "clean"
  | "harness"
  | "hubModel"
  | "kind"
  | "model"
  | "namedAccount"
  | "origin"
  | "permissionMode"
  | "startsWithAll"
  // Written with the types it may start (`instance_may_start`), and with a separate session's going on.
  | "continuedInto"
  | "mayStartAny";

/** What a fold writes on the survivor's row: every column that is no {@link OfTheSurvivor}. */
type FoldedColumns = Pick<SessionRow, Exclude<keyof SessionRow, OfTheSurvivor>>;

export interface FoldDb {
  /**
   * Session `to` takes on what `from` had and has no more use for, in one
   * transaction, where `from`'s row stands (the person's own Continue,
   * continuations.ts `separateSession`, and a session that goes on from one
   * that can't, plan-changes.ts `goOnFrom`): its reach grants, its plan, its
   * open asks, and each other kind of row owned-rows.ts says it carries. Its
   * live work goes beside it (`handOverAll`, `carryOwn`).
   */
  readonly carryOn: (from: string, to: string) => void;
  /**
   * Folds session `from` into `to`, the continuation it went on in, as
   * {@link foldFormerSessions} folds a former row, in one transaction: `from`
   * is a former id of `to` from here (and so is every id that was a former
   * id of `from`), what it ran and was sent is `to`'s, its conversation is
   * the one before `to`'s, and its row goes, or is ended first when its
   * process may still run. Undefined when `from` is no longer recorded.
   */
  readonly foldContinued: (
    from: string,
    to: string
  ) => FoldedSession | undefined;
  readonly foldFormerSessions: (
    /** Whether a send that failed for `reason` failed only because a process went away. */
    owedAgain: (reason: string) => boolean
  ) => FoldedSession[];
}

export const foldDb = (core: DbCore): FoldDb => {
  const { db, revokeIdentities, dropInstances } = core;

  /**
   * Folds `formerIds` into `survivorId`, inside the caller's transaction
   * ({@link DbShape.foldFormerSessions}). The sessions are read as they
   * started, the one that runs last. Each one a continuation started opened
   * on its "Continued on" line, which is the line between the conversation
   * before it and its own; every other "Continued on" line of theirs is the
   * same move told on the other side, and goes.
   */
  const foldInto = (
    tx: Tx,
    survivorId: string,
    formerIds: readonly string[],
    owedAgain: (reason: string) => boolean
    // biome-ignore lint/complexity/noExcessiveCognitiveComplexity: one transaction moving every kind of row a session owns, in the order they depend on each other
  ): FoldedSession | undefined => {
    const survivor = tx
      .select()
      .from(instances)
      .where(eq(instances.id, survivorId))
      .get();
    const formers = isReadonlyArrayNonEmpty(formerIds)
      ? tx
          .select()
          .from(instances)
          .where(
            and(inArray(instances.id, formerIds), ne(instances.id, survivorId))
          )
          .all()
      : [];
    if (!(survivor && isReadonlyArrayNonEmpty(formers))) {
      return undefined;
    }
    const members = [...formers, survivor].sort(
      (a, b) => a.createdAt.getTime() - b.createdAt.getTime()
    );
    const [root] = members;
    const order = [
      ...members.filter((member) => member.id !== survivorId),
      survivor,
    ];
    const gone = map(formers, (member) => member.id);
    const ids: NonEmptyReadonlyArray<string> = [survivorId, ...gone];
    const continued = tx
      .select({
        id: limitEvents.id,
        instanceId: limitEvents.instanceId,
        at: limitEvents.at,
      })
      .from(limitEvents)
      .where(
        and(
          inArray(limitEvents.instanceId, ids),
          eq(limitEvents.kind, "continued")
        )
      )
      .orderBy(asc(limitEvents.at))
      .all();
    const opened = new Map<string, string>();
    for (const member of members) {
      const first = continued.find((event) => event.instanceId === member.id);
      if (member.id !== root.id && first) {
        opened.set(member.id, first.id);
      }
    }
    // A line between two conversations a member already holds stands, as
    // does the one each member opened on.
    const kept = new Set([
      ...opened.values(),
      ...members.flatMap((member) =>
        conversationsOf(tx, member.id).flatMap((one) =>
          one.next ? [one.next] : []
        )
      ),
    ]);
    const told = continued
      .filter((event) => !kept.has(event.id))
      .map((event) => event.id);
    if (isReadonlyArrayNonEmpty(told)) {
      tx.delete(limitEvents).where(inArray(limitEvents.id, told)).run();
    }
    // Each former's own earlier conversations (one folded before), then the
    // one it ran.
    const prior: PriorConversation[] = order
      .slice(0, -1)
      .flatMap((member, at) => [
        ...conversationsOf(tx, member.id),
        ...(member.sessionId
          ? [
              {
                sessionId: member.sessionId,
                harness: member.harness,
                model: member.model,
                accountId: member.accountId,
                endedAt: member.updatedAt.getTime(),
                next: opened.get(order[at + 1].id) ?? null,
              },
            ]
          : []),
      ]);
    // Since the first continuation, what failed only because a process
    // went away is the session's still: pending again, kept whole and owed
    // by the hub as it starts (server.ts `keepPendingWhole`).
    const since = continued[0]?.at ?? root.createdAt;
    const again = tx
      .select({ uuid: sentMessages.uuid, reason: sentMessages.reason })
      .from(sentMessages)
      .where(
        and(
          inArray(sentMessages.instanceId, ids),
          eq(sentMessages.state, "failed"),
          gte(sentMessages.acceptedAt, since)
        )
      )
      .all()
      .filter((send) => owedAgain(send.reason ?? ""))
      .map((send) => send.uuid);
    if (isReadonlyArrayNonEmpty(again)) {
      tx.update(sentMessages)
        .set({
          state: "pending",
          reason: null,
          refusal: null,
          anchor: null,
          owedHeld: false,
          envelope: null,
          delivery: null,
          held: false,
        })
        .where(inArray(sentMessages.uuid, again))
        .run();
    }
    // Each session a continuation started opened on a message from the one
    // before it: the opening of a fresh conversation now, folded under the
    // line before it rather than read as a hand-off.
    for (const member of members) {
      const [first] = tx
        .select({ uuid: sentMessages.uuid, body: sentMessageBodies.body })
        .from(sentMessages)
        .innerJoin(
          sentMessageBodies,
          eq(sentMessageBodies.uuid, sentMessages.uuid)
        )
        .where(eq(sentMessages.instanceId, member.id))
        .orderBy(asc(sentMessages.acceptedAt))
        .limit(1)
        .all();
      const origin = first?.body?.origin;
      if (
        member.id !== root.id &&
        first?.body &&
        origin?.kind === "peer" &&
        origin.fromSession &&
        ids.includes(origin.fromSession)
      ) {
        writeBody(tx, first.uuid, {
          ...first.body,
          origin: { kind: "system", name: CONTINUATION_ORIGIN },
        });
      }
    }
    walkOwned(
      "fold",
      {
        sent_messages: () =>
          tx.run(
            sql`UPDATE ${sentMessages} SET instance_id = ${survivorId},
        envelope = CASE WHEN json_valid(envelope) THEN json_set(envelope, '$.instanceId', ${survivorId}, '$.machineId', ${survivor.machineId}, '$.payload.instanceId', ${survivorId}) ELSE envelope END
        WHERE instance_id IN (${idList(gone)})`
          ),
        // Its identity too: the session it is now holds its own.
        session_identities: () => revokeIdentities(tx, gone),
        // What it may start is the session's as it began: its oldest row's.
        instance_may_start: () => {
          if (root.id !== survivorId) {
            putMayStart(tx, survivorId, mayStartOf(tx, root.id));
          }
          tx.delete(instanceMayStart)
            .where(inArray(instanceMayStart.instanceId, gone))
            .run();
        },
        capability_calls: () => handCalls(tx, gone, survivorId),
        // Its conversations: the former rows' first, in the order they
        // began, then the survivor's own. They are the survivor's alone from
        // here: a former's own rows go now, as a former still running keeps
        // its row until its machine ends it, and each row names the line
        // after it (`instance_conversations_next`, unique), so a former that
        // had gone on in a fresh conversation before held that line's row
        // twice and failed the fold (Private office's Caw, 2026-11-05
        // 10:13:07).
        instance_conversations: () => {
          tx.delete(instanceConversations)
            .where(inArray(instanceConversations.instanceId, gone))
            .run();
          putConversations(tx, survivorId, [
            ...prior,
            ...conversationsOf(tx, survivorId),
          ]);
        },
      },
      ({ column, fold }) => {
        if (fold === "drop") {
          tx.run(
            sql`DELETE FROM ${column.table} WHERE ${sql.identifier(column.name)} IN (${idList(gone)})`
          );
          return;
        }
        handRows(tx, column, gone, survivorId, {
          once: fold === "once",
          // A session nested under one of the former rows is the session's;
          // the former rows themselves go below.
          ...(column.table === instances ? { but: ids } : {}),
        });
      }
    );
    // The session as it began: its parent, its work and its place, its
    // toolset, and its name — but the owner's, which nothing replaces.
    const first = <K extends keyof typeof survivor>(key: K) =>
      members.map((member) => member[key]).find((value) => value !== null) ??
      null;
    const named = [...members]
      .reverse()
      .find((member) => member.titleSource === "owner");
    const parent = members
      .map((member) => member.parentInstanceId)
      .find((id) => id !== null && !ids.includes(id));
    const controller = members
      .map((member) => member.controlledBy)
      .find((id) => id !== null && !ids.includes(id));
    // The person's marks on it, each its newest on any member: one session
    // to them, so their last word to it, their Done and their last look
    // carry on. Left on the survivor's own, a project's Caw continued at its
    // account's limit lost the person's last word and left Recent (origin
    // `project`, nothing written to it yet), and a Done session came back.
    const newest = (key: "wroteAt" | "doneAt" | "seenAt"): Date | null =>
      members.reduce<Date | null>((at, member) => {
        const own = member[key];
        return own && (!at || own.getTime() > at.getTime()) ? own : at;
      }, null);
    // Whether the hub keeps its cache warm is the person's switch on the
    // session: as it stood on the one it went on from last, where the
    // harness that cache is kept by is still its own.
    const last = order.at(-2);
    tx.update(instances)
      .set({
        createdAt: root.createdAt,
        parentInstanceId: parent ?? null,
        parentToolUseId: first("parentToolUseId"),
        controlledBy: controller ?? null,
        workItemId: first("workItemId"),
        projectId: first("projectId"),
        role: first("role"),
        delegateType: first("delegateType"),
        delegateTypeProject: first("delegateTypeProject"),
        derivedTitle: root.derivedTitle ?? survivor.derivedTitle,
        keepAliveEnabled:
          survivor.keepAliveEnabled ||
          (last?.harness === survivor.harness && last.keepAliveEnabled),
        wroteAt: newest("wroteAt"),
        doneAt: newest("doneAt"),
        seenAt: newest("seenAt"),
        ...(survivor.titleSource === "owner"
          ? { title: survivor.title, titleSource: survivor.titleSource }
          : {
              title: named?.title ?? root.title,
              titleSource: named ? ("owner" as const) : root.titleSource,
            }),
      } satisfies FoldedColumns)
      .where(eq(instances.id, survivorId))
      .run();
    // A former row with a process that may run is ended first, by its
    // machine, and goes once that is confirmed ({@link confirmInstanceEnd}).
    const ending = formers
      .filter(
        (member) => !["stopped", "discarded", "error"].includes(member.status)
      )
      .map((member) => member.id);
    if (isReadonlyArrayNonEmpty(ending)) {
      tx.update(instances)
        .set({
          endIntent: "delete",
          endConfirmedAt: null,
          endReason: `folded into ${survivorId}`,
          endRetryAt: null,
          endAttempts: 0,
          keepAliveEnabled: false,
          keepAliveTurn: null,
          status: "stopping",
          workItemId: null,
          parentInstanceId: null,
          controlledBy: null,
        })
        .where(inArray(instances.id, ending))
        .run();
    }
    dropInstances(
      tx,
      gone.filter((id) => !ending.includes(id))
    );
    return { instanceId: survivorId, formers: gone, ending, owedAgain: again };
  };

  return {
    carryOn: (from, to) =>
      db.transaction((tx) => {
        walkOwned(
          "carry",
          {
            // Its reach asks, and its questions with its parent, wait on: the
            // hub holds them. A prompt its process waited on ends with that.
            delegate_events: () =>
              tx
                .update(delegateEvents)
                .set({ instanceId: to })
                .where(
                  and(
                    eq(delegateEvents.instanceId, from),
                    eq(delegateEvents.kind, "ask"),
                    eq(delegateEvents.status, "pending"),
                    or(
                      eq(delegateEvents.toolName, REACH_ASK_TOOL),
                      inArray(
                        delegateEvents.requestId,
                        tx
                          .select({ id: asks.id })
                          .from(asks)
                          .where(
                            and(
                              inArray(asks.instanceId, [from, to]),
                              eq(asks.state, "open")
                            )
                          )
                      )
                    )
                  )
                )
                .run(),
            asks: () =>
              tx
                .update(asks)
                .set({ instanceId: to })
                .where(and(eq(asks.instanceId, from), eq(asks.state, "open")))
                .run(),
            session_plans: () => copySteps(tx, from, to),
            plan_changes: () => {
              const open = or(
                and(
                  isNull(planChanges.toldAt),
                  isNull(planChanges.undelivered)
                ),
                eq(planChanges.settled, false)
              );
              tx.update(planChanges)
                .set({ instanceId: to })
                .where(and(eq(planChanges.instanceId, from), open))
                .run();
              tx.update(planChanges)
                .set({ receiver: ownerKey(planChanges.receiver, to) })
                .where(
                  and(
                    eq(
                      planChanges.receiver,
                      ownerKey(planChanges.receiver, from)
                    ),
                    open
                  )
                )
                .run();
            },
          },
          ({ carry, column }) => {
            if (carry === "move" || carry === "once") {
              handRows(tx, column, [from], to, { once: carry === "once" });
            }
          }
        );
      }),
    foldFormerSessions: (owedAgain) => {
      const open = db
        .select()
        .from(instanceAliases)
        .where(eq(instanceAliases.folded, false))
        .all();
      const bySurvivor = new Map<string, string[]>();
      for (const alias of open) {
        bySurvivor.set(alias.instanceId, [
          ...(bySurvivor.get(alias.instanceId) ?? []),
          alias.id,
        ]);
      }
      return [...bySurvivor].flatMap(([survivorId, formerIds]) =>
        db.transaction((tx) => {
          const folded = foldInto(tx, survivorId, formerIds, owedAgain);
          tx.update(instanceAliases)
            .set({ folded: true })
            .where(inArray(instanceAliases.id, formerIds))
            .run();
          return folded ? [folded] : [];
        })
      );
    },
    foldContinued: (from, to) =>
      db.transaction((tx) => {
        tx.update(instanceAliases)
          .set({ instanceId: to })
          .where(eq(instanceAliases.instanceId, from))
          .run();
        tx.insert(instanceAliases)
          .values({ id: from, instanceId: to, folded: true })
          .onConflictDoUpdate({
            target: instanceAliases.id,
            set: { instanceId: to, folded: true },
          })
          .run();
        // Nothing a process lost is failed in a live fold: the hub owes what
        // `from` was handed and never read before it folds (server.ts
        // `foldContinued`).
        return foldInto(tx, to, [from], () => false);
      }),
  };
};
