/**
 * Who directs each session (core `controllerOf`), as the rows keep it, and
 * the one write that hands it to another: a delegate's is its row's parent,
 * its items' and its open asks', which move together; any other session's
 * is `instances.controlled_by`. Each write here is one transaction.
 */

import type { InstanceStatus } from "@cawco/core/protocol";
import { and, eq, isNotNull, isNull, or, sql } from "drizzle-orm";
import type { BunSQLiteDatabase } from "drizzle-orm/bun-sqlite";
import { isReadonlyArrayNonEmpty } from "effect/Array";
import { inArray } from "./in-array";
import { runsOnWork } from "./runs-on-work";
import {
  delegateEvents,
  instances,
  queuedTaskStarts,
  queuedWorkItems,
  workItems,
} from "./schema";
import type { Tx } from "./tx";

/** An ask that waited on one controller and waits on another. */
export interface MovedAsk {
  input: Record<string, unknown>;
  instanceId: string;
  requestId: string;
  requestKind: "question" | "tool";
  toolName: string;
}

/** What a handover moved. */
export interface HandedOver {
  /** The asks still waiting on an answer, now the new controller's to answer. */
  asks: MovedAsk[];
  /** The delegates, those a group not yet reported brought along included. */
  delegates: string[];
  items: number;
  queuedItems: number;
  queuedStarts: number;
  /** The sessions with no work item. */
  standalone: string[];
}

export interface ControlDb {
  /** The delegates that go along when `sessions` are handed over, `sessions` aside: those of a group of theirs not yet reported ({@link ControlDb.handOver}). */
  readonly alongWith: (sessions: readonly string[]) => string[];
  /** The asks waiting on `controller`'s answer, oldest first. */
  readonly asksOf: (controller: string) => MovedAsk[];
  /** The sessions with no work item `controllers` direct. */
  readonly directedBy: (controllers: readonly string[]) => string[];
  /** Session `from` goes on as session `to`: what directed the one directs the other. */
  readonly goesOnAs: (from: string, to: string) => void;
  /** The ask `requestId`, still waiting, is `to`'s to answer. */
  readonly handAsk: (requestId: string, to: string) => void;
  /**
   * `to` directs `sessions` from here, whoever did, or the person does
   * (null, for sessions with no work item alone). What of theirs waits on
   * their controller goes along: their open asks and those of the runs on
   * their work (runs-on-work.ts), the queued delegates that
   * carry on in their workspaces or wait in their groups, the queued starts
   * of their tasks, and each group of theirs not yet reported, whole, since
   * a group reports once, to one session. Their own delegates stay theirs.
   */
  readonly handOver: (
    sessions: readonly string[],
    to: string | null
  ) => HandedOver;
  /** `to` directs from here every session `from` did that has not ended, with every delegate and start `from` had queued. */
  readonly handOverAll: (from: string, to: string) => HandedOver;
  /** The person directs what `controllers` directed with no work item ({@link freeControlled}). */
  readonly release: (controllers: readonly string[]) => string[];
}

/** The statuses of a delegate that goes with its controller's continuation: not ended. */
const UNENDED = [
  "moving",
  "starting",
  "running",
  "sleeping",
] as const satisfies InstanceStatus[];

/**
 * The sessions with no work item `controllers` direct are the person's:
 * inside the transaction that files each controller's end, so none is ever
 * left to a session that is over. They run on. Answers which.
 */
export const freeControlled = (
  tx: Pick<Tx, "update">,
  controllers: readonly string[]
): string[] =>
  isReadonlyArrayNonEmpty(controllers)
    ? tx
        .update(instances)
        .set({ controlledBy: null })
        .where(inArray(instances.controlledBy, controllers))
        .returning({ id: instances.id })
        .all()
        .map((row) => row.id)
    : [];

/** What of `from`'s goes with the delegates `chosen` of it: their items, and every delegate and item of a group of theirs not yet reported. */
const withGroups = (
  items: (typeof workItems.$inferSelect)[],
  chosen: readonly string[]
): { delegates: Set<string>; items: Set<string>; groups: Set<string> } => {
  const delegates = new Set(chosen);
  const groups = new Set<string>();
  const waits = (item: (typeof items)[number]): boolean =>
    item.group !== null && item.groupReportedAt === null;
  // Each group taken in may bring a delegate with a group of its own.
  let taken = -1;
  while (taken < delegates.size) {
    taken = delegates.size;
    for (const item of items) {
      if (delegates.has(item.instanceId) && item.group && waits(item)) {
        groups.add(item.group);
      }
    }
    for (const item of items) {
      if (item.group && waits(item) && groups.has(item.group)) {
        delegates.add(item.instanceId);
      }
    }
  }
  return {
    delegates,
    groups,
    items: new Set(
      items
        .filter((item) => delegates.has(item.instanceId))
        .map((item) => item.id)
    ),
  };
};

/** Delegate events' asks as they move: each with what it asked. */
const movedAsks = (
  events: (typeof delegateEvents.$inferSelect)[]
): MovedAsk[] =>
  events.flatMap(({ instanceId, payload, requestId, requestKind, toolName }) =>
    requestId
      ? [
          {
            input: ("input" in payload && payload.input) || {},
            instanceId,
            requestId,
            requestKind: requestKind ?? "tool",
            toolName: toolName ?? "",
          },
        ]
      : []
  );

export const controlDb = (db: BunSQLiteDatabase): ControlDb => {
  /** The asks waiting on `controller`. */
  const waitingOn = (controller: string) =>
    and(
      eq(delegateEvents.parentInstanceId, controller),
      eq(delegateEvents.kind, "ask"),
      eq(delegateEvents.status, "pending")
    );

  /** The asks of `sessions`, and of the runs on their work, still waiting on `from`, `to`'s to answer from here. */
  const moveAsks = (
    tx: Tx,
    from: string,
    sessions: readonly string[],
    to: string
  ): MovedAsk[] =>
    isReadonlyArrayNonEmpty(sessions)
      ? movedAsks(
          tx
            .update(delegateEvents)
            .set({ parentInstanceId: to })
            .where(
              and(
                waitingOn(from),
                or(
                  inArray(delegateEvents.instanceId, sessions),
                  sql`${delegateEvents.instanceId} IN (SELECT instance_id FROM ${workItems} WHERE id IN ${runsOnWork(sessions)})`
                )
              )
            )
            .returning()
            .all()
        )
      : [];

  /** The delegates of `from` that have not ended, by their rows and their live items. */
  const unended = (
    tx: Tx,
    from: string,
    items: (typeof workItems.$inferSelect)[]
  ): string[] => [
    ...tx
      .select({ id: instances.id })
      .from(instances)
      .where(
        and(
          eq(instances.parentInstanceId, from),
          isNotNull(instances.workItemId),
          inArray(instances.status, UNENDED)
        )
      )
      .all()
      .map((row) => row.id),
    ...items
      .filter((item) => item.state === "starting" || item.state === "running")
      .map((item) => item.instanceId),
  ];

  /** `from`'s delegates `chosen` (every one that has not ended, for `all`) under `to`, with what goes along. */
  const moveDelegates = (
    tx: Tx,
    from: string,
    chosen: readonly string[] | "all",
    to: string
  ): Omit<HandedOver, "standalone"> => {
    const held = tx
      .select()
      .from(workItems)
      .where(eq(workItems.parentInstanceId, from))
      .all();
    const moved = withGroups(
      held,
      chosen === "all" ? unended(tx, from, held) : chosen
    );
    const delegates = [...moved.delegates];
    const items = held.filter((item) => moved.items.has(item.id));
    if (isReadonlyArrayNonEmpty(delegates)) {
      tx.update(instances)
        .set({ parentInstanceId: to })
        .where(
          and(
            eq(instances.parentInstanceId, from),
            isNotNull(instances.workItemId),
            inArray(instances.id, delegates)
          )
        )
        .run();
    }
    const itemIds = [...moved.items];
    if (isReadonlyArrayNonEmpty(itemIds)) {
      tx.update(workItems)
        .set({ parentInstanceId: to })
        .where(inArray(workItems.id, itemIds))
        .run();
    }
    const workspaces = items.map((item) => item.workspaceId);
    const queued = tx
      .select()
      .from(queuedWorkItems)
      .where(eq(queuedWorkItems.parentInstanceId, from))
      .all()
      .filter(({ request }) => {
        // Named whole or by its short id, as `delegate` takes it.
        const workspace = request?.workspace?.trim();
        return (
          chosen === "all" ||
          (!!workspace && workspaces.some((id) => id.startsWith(workspace))) ||
          (!!request?.group && moved.groups.has(request.group))
        );
      });
    tx.update(queuedWorkItems)
      .set({ parentInstanceId: to })
      .where(
        inArray(
          queuedWorkItems.id,
          queued.map((one) => one.id)
        )
      )
      .run();
    const tasks = new Set(
      items.map((item) => `${item.projectId} ${item.taskId}`)
    );
    const starts = tx
      .select()
      .from(queuedTaskStarts)
      .where(eq(queuedTaskStarts.parentInstanceId, from))
      .all()
      .filter(
        (start) =>
          chosen === "all" || tasks.has(`${start.projectId} ${start.taskId}`)
      );
    for (const start of starts) {
      tx.update(queuedTaskStarts)
        .set({ parentInstanceId: to })
        .where(
          and(
            eq(queuedTaskStarts.projectId, start.projectId),
            eq(queuedTaskStarts.taskId, start.taskId)
          )
        )
        .run();
    }
    return {
      asks: moveAsks(tx, from, delegates, to),
      delegates,
      items: items.length,
      queuedItems: queued.length,
      queuedStarts: starts.length,
    };
  };

  const directed = (
    tx: Pick<Tx, "select">,
    controllers: readonly string[]
  ): string[] =>
    isReadonlyArrayNonEmpty(controllers)
      ? tx
          .select({ id: instances.id })
          .from(instances)
          .where(inArray(instances.controlledBy, controllers))
          .all()
          .map((row) => row.id)
      : [];

  /** `sessions`, none with a work item, directed by `to`; the asks that waited on another go to it. */
  const moveStandalone = (
    tx: Tx,
    sessions: readonly { controlledBy: string | null; id: string }[],
    to: string | null
  ): MovedAsk[] => {
    const ids = sessions.map((one) => one.id);
    if (!isReadonlyArrayNonEmpty(ids)) {
      return [];
    }
    tx.update(instances)
      .set({ controlledBy: to })
      .where(and(inArray(instances.id, ids), isNull(instances.workItemId)))
      .run();
    return to === null
      ? []
      : sessions.flatMap(({ controlledBy, id }) =>
          controlledBy ? moveAsks(tx, controlledBy, [id], to) : []
        );
  };

  /** `ids`' rows as a handover reads them. */
  const rowsOf = (tx: Pick<Tx, "select">, ids: readonly string[]) =>
    isReadonlyArrayNonEmpty(ids)
      ? tx
          .select({
            controlledBy: instances.controlledBy,
            id: instances.id,
            parentInstanceId: instances.parentInstanceId,
            workItemId: instances.workItemId,
          })
          .from(instances)
          .where(inArray(instances.id, ids))
          .all()
      : [];

  /** The delegates among `rows`, by the session each reports to. */
  const byParent = (rows: ReturnType<typeof rowsOf>) =>
    Map.groupBy(
      rows.filter((row) => row.workItemId !== null),
      (row) => row.parentInstanceId
    );

  return {
    asksOf: (controller) =>
      movedAsks(
        db
          .select()
          .from(delegateEvents)
          .where(waitingOn(controller))
          .orderBy(delegateEvents.id)
          .all()
      ),
    handAsk: (requestId, to) => {
      db.update(delegateEvents)
        .set({ parentInstanceId: to })
        .where(
          and(
            eq(delegateEvents.kind, "ask"),
            eq(delegateEvents.status, "pending"),
            eq(delegateEvents.requestId, requestId)
          )
        )
        .run();
    },
    alongWith: (sessions) =>
      [...byParent(rowsOf(db, sessions))].flatMap(([from, theirs]) => {
        if (!from) {
          return [];
        }
        const held = db
          .select()
          .from(workItems)
          .where(eq(workItems.parentInstanceId, from))
          .all();
        const { delegates } = withGroups(
          held,
          theirs.map((row) => row.id)
        );
        return [...delegates].filter((id) => !sessions.includes(id));
      }),
    directedBy: (controllers) =>
      controllers.length === 0 ? [] : directed(db, controllers),
    release: (controllers) => freeControlled(db, controllers),
    goesOnAs: (from, to) =>
      db.transaction((tx) => {
        const source = tx
          .select({ controlledBy: instances.controlledBy })
          .from(instances)
          .where(eq(instances.id, from))
          .get();
        if (!source?.controlledBy) {
          return;
        }
        moveStandalone(
          tx,
          [{ id: to, controlledBy: null }],
          source.controlledBy
        );
        tx.update(instances)
          .set({ controlledBy: null })
          .where(eq(instances.id, from))
          .run();
      }),
    handOver: (sessions, to) =>
      db.transaction((tx) => {
        const rows = rowsOf(tx, sessions);
        const standalone = rows.filter((row) => row.workItemId === null);
        const handed: HandedOver = {
          asks: moveStandalone(tx, standalone, to),
          delegates: [],
          items: 0,
          queuedItems: 0,
          queuedStarts: 0,
          standalone: standalone.map((row) => row.id),
        };
        for (const [from, theirs] of byParent(rows)) {
          if (!(from && to) || from === to) {
            continue;
          }
          const moved = moveDelegates(
            tx,
            from,
            theirs.map((row) => row.id),
            to
          );
          handed.asks.push(...moved.asks);
          handed.delegates.push(...moved.delegates);
          handed.items += moved.items;
          handed.queuedItems += moved.queuedItems;
          handed.queuedStarts += moved.queuedStarts;
        }
        return handed;
      }),
    handOverAll: (from, to) =>
      db.transaction((tx) => {
        const standalone = directed(tx, [from]);
        const moved = moveDelegates(tx, from, "all", to);
        return {
          ...moved,
          asks: [
            ...moved.asks,
            ...moveStandalone(
              tx,
              standalone.map((id) => ({ id, controlledBy: from })),
              to
            ),
          ],
          standalone,
        };
      }),
  };
};
