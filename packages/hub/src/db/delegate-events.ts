/** A delegate's reports and asks, and the turns already recorded. */

import type {
  DelegateAnswerer,
  DelegateAskStatus,
  DelegateEvent,
  DelegateEventKind,
  DelegateEventPayload,
  DelegateSummary,
} from "@cawco/core/protocol";
import { REACH_ASK_TOOL } from "@cawco/core/reach-rights";
import { and, desc, eq, lt, or, sql } from "drizzle-orm";
import { isReadonlyArrayNonEmpty } from "effect/Array";
import type { DbCore } from "./core";
import { inArray } from "./in-array";
import { completedTurns, delegateEvents } from "./schema";

/** How many delegate events one page of `delegateEventsPage` holds at most. */
const DELEGATE_EVENTS_PAGE = 200;

type DelegateReportEvent = Extract<DelegateEvent, { kind: "report" }>;

type DelegateAskEvent = Extract<DelegateEvent, { kind: "ask" }>;

/**
 * A delegate_events row as everything reads it: its date as JSON writes one,
 * its payload paired with its kind, which the two columns cannot say, and a
 * report's turn identity (its own columns) back in its payload.
 */
const delegateEventOf = ({
  resultId,
  completedAt,
  kind,
  payload,
  ...row
}: typeof delegateEvents.$inferSelect): DelegateEvent => {
  const base = { ...row, createdAt: row.createdAt.toISOString() };
  // Each kind's payload is told by the field only it carries: a report's
  // body, an answer's behavior; an ask carries neither.
  if (kind === "report" && "body" in payload) {
    return {
      ...base,
      kind,
      payload: {
        ...payload,
        ...(resultId === null ? {} : { resultId }),
        ...(completedAt === null ? {} : { completedAt }),
      },
    };
  }
  if (kind === "answer" && "behavior" in payload) {
    return { ...base, kind, payload };
  }
  if (kind === "ask" && !("body" in payload || "behavior" in payload)) {
    return { ...base, kind, payload };
  }
  throw new Error(
    `delegate event ${row.id} is a ${kind} whose payload is another kind's`
  );
};

/** A report of the delegate's own, not the hub's word about its workspace (`payload.notice`). */
const ITS_REPORT = sql`${delegateEvents.kind} = 'report' and json_extract(${delegateEvents.payload}, '$.notice') is null`;

/** `payload` apart from a report's turn identity, which is its own columns. */
const turnApart = (
  payload: DelegateEventPayload
): {
  completedAt: string | null;
  payload: DelegateEventPayload;
  resultId: string | null;
} => {
  if (!("body" in payload)) {
    return { payload, resultId: null, completedAt: null };
  }
  const { resultId, completedAt, ...rest } = payload;
  return {
    payload: rest,
    resultId: resultId ?? null,
    completedAt: completedAt ?? null,
  };
};

export interface DelegateEventsDb {
  /** Claims one harness completion before any turn-end side effect. */
  readonly claimCompletedTurn: (
    instanceId: string,
    resultId: string,
    completedAt: string | undefined,
    recovered: boolean
  ) => boolean;
  /** The ask a `requestId` opened, so its answer is filed under the same parent. */
  readonly delegateAsk: (requestId: string) => DelegateEvent | undefined;
  /**
   * One page of delegate events, oldest first: the newest
   * {@link DELEGATE_EVENTS_PAGE} below `before` (an event id; absent, the
   * newest there are) of one delegate, or of every delegate of one parent.
   */
  readonly delegateEventsPage: (filter: {
    parent?: string;
    instance?: string;
    before?: number;
  }) => DelegateEvent[];
  /**
   * What each of these delegates' cards draws of its traffic with `parent`
   * ({@link DelegateSummary}); a delegate with none is left out.
   */
  readonly delegateSummaries: (
    parent: string,
    delegates: string[]
  ) => DelegateSummary[];
  /**
   * `instanceId`'s reach asks still waiting (reach-calls.ts), oldest first:
   * on whom (the person, when the session that directs it can't grant it),
   * since when, and what each asks. No ledger parks one: its row here is
   * all that says it waits.
   */
  readonly openReachAsks: (instanceId: string) => {
    on: "controller" | "person";
    requestId: string;
    since: number;
    what: string;
  }[];
  /** Each session with a reach ask still open. */
  readonly reachAskers: () => string[];
  /** Files one exchange between a delegate and its parent, and hands back the row. */
  readonly recordDelegateEvent: (event: {
    instanceId: string;
    parentInstanceId: string;
    kind: DelegateEventKind;
    requestId?: string;
    toolName?: string;
    requestKind?: "question" | "tool";
    payload: DelegateEventPayload;
    status?: DelegateAskStatus;
  }) => DelegateEvent;
  readonly recordedTurns: (instanceId: string) => {
    hasTurns: boolean;
    lastTurnAt: string | null;
    unbounded: boolean;
  };
  /** Writes the ask's input again: what the hub says of it changed with the session it waits on. */
  readonly rewriteDelegateAsk: (
    requestId: string,
    input: Record<string, unknown>
  ) => void;
  /** Closes it. An ask this hub never recorded is nothing to close. */
  readonly settleDelegateAsk: (
    requestId: string,
    status: DelegateAskStatus
  ) => void;
  /** Closes a pending ask as withdrawn, unanswered; answers it as it stands then, or nothing when none was pending. */
  readonly withdrawDelegateAsk: (
    requestId: string
  ) => DelegateEvent | undefined;
}

export const delegateEventsDb = (core: DbCore): DelegateEventsDb => {
  const { db } = core;

  return {
    // A report's turn identity is its columns, which the turn queries join on.
    recordDelegateEvent: ({ payload, ...event }) =>
      delegateEventOf(
        db
          .insert(delegateEvents)
          .values({ ...event, ...turnApart(payload) })
          .returning()
          .get()
      ),
    claimCompletedTurn: (instanceId, resultId, completedAt, recovered) => {
      const receivedAt = recovered ? undefined : new Date().toISOString();
      // Each report's identity, its body left unread.
      const reports = db
        .select({
          requestId: delegateEvents.requestId,
          resultId: delegateEvents.resultId,
          completedAt: delegateEvents.completedAt,
          createdAt: delegateEvents.createdAt,
        })
        .from(delegateEvents)
        .where(
          and(
            eq(delegateEvents.instanceId, instanceId),
            eq(delegateEvents.kind, "report")
          )
        )
        .all();
      const exact = reports.some(
        (report) =>
          report.requestId === resultId ||
          report.resultId === resultId ||
          (completedAt !== undefined &&
            (report.completedAt === completedAt ||
              report.createdAt.toISOString() === completedAt))
      );
      // An old report without a harness identity cannot prove a fresh completion.
      // Adopt that recovered identity silently, as directed; never guess by time proximity.
      const unkeyed =
        recovered &&
        reports.length > 0 &&
        reports.every(
          (report) => report.resultId === null && report.completedAt === null
        );
      const inserted = db
        .insert(completedTurns)
        .values({
          instanceId,
          resultId,
          completedAt: completedAt ?? receivedAt,
          adoptedWithoutReport: unkeyed && !exact,
        })
        .onConflictDoNothing()
        .returning()
        .all();
      return inserted.length > 0 && !exact && !unkeyed;
    },
    recordedTurns: (instanceId) => {
      // An aggregate with no grouping answers one row, always.
      const [turns] = db
        .select({
          hasTurns: sql<boolean>`count(*) > 0`.mapWith(Boolean),
          lastTurnAt: sql<
            string | null
          >`max(coalesce(${completedTurns.completedAt}, strftime('%Y-%m-%dT%H:%M:%fZ', ${delegateEvents.createdAt} / 1000.0, 'unixepoch')))`,
          unbounded:
            sql<boolean>`count(case when ${completedTurns.completedAt} is null and ${delegateEvents.createdAt} is null then 1 end) > 0`.mapWith(
              Boolean
            ),
        })
        .from(completedTurns)
        .leftJoin(
          delegateEvents,
          and(
            eq(delegateEvents.instanceId, completedTurns.instanceId),
            eq(delegateEvents.kind, "report"),
            eq(delegateEvents.resultId, completedTurns.resultId)
          )
        )
        .where(eq(completedTurns.instanceId, instanceId))
        .all();
      return turns;
    },
    delegateAsk: (requestId) => {
      const row = db
        .select()
        .from(delegateEvents)
        .where(
          and(
            eq(delegateEvents.kind, "ask"),
            eq(delegateEvents.requestId, requestId)
          )
        )
        .get();
      return row && delegateEventOf(row);
    },
    reachAskers: () =>
      db
        .selectDistinct({ instanceId: delegateEvents.instanceId })
        .from(delegateEvents)
        .where(
          and(
            eq(delegateEvents.kind, "ask"),
            eq(delegateEvents.status, "pending"),
            eq(delegateEvents.toolName, REACH_ASK_TOOL)
          )
        )
        .all()
        .map(({ instanceId }) => instanceId),
    openReachAsks: (instanceId) =>
      db
        .select()
        .from(delegateEvents)
        .where(
          and(
            eq(delegateEvents.instanceId, instanceId),
            eq(delegateEvents.kind, "ask"),
            eq(delegateEvents.status, "pending"),
            eq(delegateEvents.toolName, REACH_ASK_TOOL)
          )
        )
        .orderBy(delegateEvents.id)
        .all()
        .flatMap(({ createdAt, payload, requestId }) => {
          const input = ("input" in payload && payload.input) || {};
          return requestId
            ? [
                {
                  on:
                    input.onlyPerson === true
                      ? ("person" as const)
                      : ("controller" as const),
                  requestId,
                  since: createdAt.getTime(),
                  what:
                    typeof input.reason === "string"
                      ? input.reason
                      : REACH_ASK_TOOL,
                },
              ]
            : [];
        }),
    rewriteDelegateAsk: (requestId, input) => {
      db.update(delegateEvents)
        .set({ payload: { input } })
        .where(
          and(
            eq(delegateEvents.kind, "ask"),
            eq(delegateEvents.requestId, requestId)
          )
        )
        .run();
    },
    settleDelegateAsk: (requestId, status) => {
      db.update(delegateEvents)
        .set({ status })
        .where(
          and(
            eq(delegateEvents.kind, "ask"),
            eq(delegateEvents.requestId, requestId)
          )
        )
        .run();
    },
    withdrawDelegateAsk: (requestId) => {
      const row = db
        .update(delegateEvents)
        .set({ status: "withdrawn" })
        .where(
          and(
            eq(delegateEvents.kind, "ask"),
            eq(delegateEvents.requestId, requestId),
            eq(delegateEvents.status, "pending")
          )
        )
        .returning()
        .get();
      return row && delegateEventOf(row);
    },
    // By id after the timestamp: an ask and the answer it settles can land in
    // the same millisecond, and a reader who sees the answer first sees a
    // conversation that runs backwards.
    delegateEventsPage: ({ parent, instance, before }) =>
      db
        .select()
        .from(delegateEvents)
        .where(
          and(
            parent ? eq(delegateEvents.parentInstanceId, parent) : undefined,
            instance ? eq(delegateEvents.instanceId, instance) : undefined,
            before === undefined ? undefined : lt(delegateEvents.id, before)
          )
        )
        .orderBy(desc(delegateEvents.id))
        // @limit measured: a page; the next page's cursor rides the answer. 200 is the rows one page returns
        .limit(DELEGATE_EVENTS_PAGE)
        .all()
        .reverse()
        .map(delegateEventOf),
    // Counted in SQL, and only the rows a card draws read whole: the newest
    // report and the asks still waiting. Every other payload (each earlier
    // report's body, each settled ask's tool input) stays on disk; of a
    // settled ask only how it ended, and by whom, is read.
    delegateSummaries: (parent, delegates) => {
      if (!isReadonlyArrayNonEmpty(delegates)) {
        return [];
      }
      const mine = and(
        eq(delegateEvents.parentInstanceId, parent),
        inArray(delegateEvents.instanceId, delegates)
      );
      const counts = db
        .select({
          instanceId: delegateEvents.instanceId,
          through: sql<number>`max(${delegateEvents.id})`.mapWith(Number),
          reports:
            sql<number>`count(case when ${ITS_REPORT} then 1 end)`.mapWith(
              Number
            ),
          asks: sql<number>`count(case when ${delegateEvents.kind} = 'ask' then 1 end)`.mapWith(
            Number
          ),
          report: sql<
            number | null
          >`max(case when ${ITS_REPORT} then ${delegateEvents.id} end)`,
        })
        .from(delegateEvents)
        .where(mine)
        .groupBy(delegateEvents.instanceId)
        .all();
      const reportIds = counts.flatMap((row) =>
        row.report === null ? [] : [Number(row.report)]
      );
      const whole = db
        .select()
        .from(delegateEvents)
        .where(
          or(
            isReadonlyArrayNonEmpty(reportIds)
              ? inArray(delegateEvents.id, reportIds)
              : undefined,
            and(
              mine,
              eq(delegateEvents.kind, "ask"),
              eq(delegateEvents.status, "pending")
            )
          )
        )
        .orderBy(delegateEvents.id)
        .all()
        .map(delegateEventOf);
      const settled = db
        .select({
          instanceId: delegateEvents.instanceId,
          requestId: delegateEvents.requestId,
          requestKind: delegateEvents.requestKind,
          status: delegateEvents.status,
        })
        .from(delegateEvents)
        .where(and(mine, eq(delegateEvents.kind, "ask")))
        .orderBy(delegateEvents.id)
        .all();
      // Who gave each answer, the newest where an ask holds several.
      const answerers = new Map(
        db
          .select({
            requestId: delegateEvents.requestId,
            by: sql<DelegateAnswerer | null>`json_extract(${delegateEvents.payload}, '$.by')`,
          })
          .from(delegateEvents)
          .where(and(mine, eq(delegateEvents.kind, "answer")))
          .orderBy(delegateEvents.id)
          .all()
          .map(({ requestId, by }) => [requestId, by])
      );
      return counts.map(({ report, ...row }) => ({
        ...row,
        settled: settled.flatMap(
          ({ instanceId, requestId, requestKind, status }) => {
            if (
              instanceId !== row.instanceId ||
              !requestId ||
              !status ||
              status === "pending"
            ) {
              return [];
            }
            const by = status === "withdrawn" ? null : answerers.get(requestId);
            return [{ requestId, requestKind, status, ...(by ? { by } : {}) }];
          }
        ),
        report:
          whole.find(
            (event): event is DelegateReportEvent =>
              event.kind === "report" && event.id === Number(report)
          ) ?? null,
        pending: whole.filter(
          (event): event is DelegateAskEvent =>
            event.kind === "ask" && event.instanceId === row.instanceId
        ),
      }));
    },
  };
};
