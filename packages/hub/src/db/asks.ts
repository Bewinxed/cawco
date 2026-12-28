/**
 * The asks the hub owns (core asks.ts, hub asks.ts): every change is one
 * write, and an answer is taken in one transaction with the start of what
 * it carries (core asks.ts `carries`; a question carries nothing), so a second
 * answer is refused and an approved call runs at most once, and a permit's
 * grant is spent or lapsed in one write, so it allows a call at most once
 * and none after it lapsed. What the hub decides by is the row's columns
 * (schema.ts `asks`); a row is read as an ask only when its kept record
 * reads and agrees with them ({@link recordOf}).
 *
 * A connect or browser ask is kept whole in `record_unread`, its kind with
 * it, `kind` and `kept` null ({@link actOf}). A build from before those kinds
 * is one a person can go back to, and it stops at its start on a `kind` it
 * does not know; a record it can't read it withdraws, telling the session
 * to ask again (asks.ts `boot`), which is what going back should do. The one
 * build that wrote them in `kind` and `kept` (6850e4b335) has its rows read
 * from there, and each is written as the rest once it changes.
 */

import {
  ACT_KEPT,
  type ActKept,
  type AskAnswer,
  type AskedBrowser,
  type AskKept,
  type AskKind,
  type AskRecord,
  type AskResult,
  type AskWithdrawnBy,
  carries,
  isGranted,
} from "@cawco/core/asks";
import type { ParkedAsk } from "@cawco/core/frames";
import {
  and,
  asc,
  desc,
  eq,
  isNotNull,
  isNull,
  notInArray,
  sql,
} from "drizzle-orm";
import type { BunSQLiteDatabase } from "drizzle-orm/bun-sqlite";
import { z } from "zod";
import type { DbCore } from "./core";
import { inArray } from "./in-array";
import { askPushes, asks, parkedAsks } from "./schema";

type AskRow = typeof asks.$inferSelect;

/** What an answer to an ask came to: taken, or refused since it was answered or withdrawn already. */
export type AskAnswered =
  { kind: "answered"; ask: AskRecord } | { kind: "closed"; ask: AskRecord };

/** An open ask whose row does not read as an ask: its id and the session that asked it. */
export interface UnreadAsk {
  id: string;
  instanceId: string;
}

export interface AsksDb {
  readonly add: (ask: AskRecord) => void;
  /**
   * The person's answer, with the start of what it carries when it allows
   * (core asks.ts `carries`), in one transaction; undefined when no ask has `id`, or its row does not read as one.
   * A take-over keeps the browser the person `holds` for it.
   */
  readonly answer: (
    id: string,
    answer: {
      at: number;
      by: AskAnswer;
      holds?: AskedBrowser["taken"];
      result: AskResult;
    }
  ) => AskAnswered | undefined;
  /** `instanceId`'s answered questions, the newest answer first, `count` at most. */
  readonly answeredOf: (instanceId: string, count: number) => AskRecord[];
  /** Open question `id` is back on the person's list, said so (core asks.ts `BACK`); undefined when it is not open. */
  readonly back: (
    id: string,
    back: NonNullable<AskRecord["back"]>
  ) => AskRecord | undefined;
  /**
   * `instanceId`'s questions that stand in a block of its replies (core
   * asks.ts `block`), whatever their state, the oldest raised first.
   */
  readonly blockQuestionsOf: (instanceId: string) => AskRecord[];
  /** How what the answer started ended: what it said, or why it failed; undefined when nothing was under way. */
  readonly carried: (
    id: string,
    end: { at: number; said?: string; failed?: string }
  ) => AskRecord | undefined;
  /**
   * Whether `instanceId`'s call `toolUseId` was denied at its ask: a permit
   * or an approve ask that gated it (its kept `toolUseId`) was answered Deny.
   * A question passed by is no denial.
   */
  readonly denied: (instanceId: string, toolUseId: string) => boolean;
  /** The ask `id`; undefined when there is none, or its row does not read as one. */
  readonly get: (id: string) => AskRecord | undefined;
  /**
   * Spends `instanceId`'s first unspent, unlapsed grant (core asks.ts
   * `isGranted`) that `matches`, in one transaction, so a grant allows one
   * call; undefined when none does.
   */
  readonly grant: (
    instanceId: string,
    matches: (ask: AskRecord) => boolean,
    at: number
  ) => AskRecord | undefined;
  /**
   * Lapses `instanceId`'s unspent grants whose answer `seen`
   * says the session has read, in one transaction; answers the ones lapsed.
   */
  readonly lapse: (
    instanceId: string,
    seen: (ask: AskRecord) => boolean,
    at: number
  ) => AskRecord[];
  /** Every open ask, oldest first. */
  readonly open: () => AskRecord[];
  /** `instanceId`'s open asks. */
  readonly openOf: (instanceId: string) => AskRecord[];
  /** Every open row that does not read as an ask (migration 0408's `record_unread`), oldest first. */
  readonly openUnread: () => UnreadAsk[];
  /**
   * An answered ask whose answer the person took back, withdrawn with its
   * answer gone; the ask as it was asked. Undefined when it is not answered,
   * or its answer started something.
   */
  readonly takeBack: (
    id: string,
    at: number,
    why: string
  ) => AskRecord | undefined;
  /**
   * The answered asks whose answer started something that has not ended,
   * `instanceId`'s alone when given, oldest first. A row that does not read
   * as an ask is none.
   */
  readonly underWay: (instanceId?: string) => AskRecord[];
  /** An ask routed to its session's parent made the person's (`routedTo` gone). */
  readonly unroute: (id: string) => void;
  /**
   * An open ask withdrawn, by the hub unless `by` names its asker or
   * another session of its project; undefined when it was not open.
   */
  readonly withdraw: (
    id: string,
    at: number,
    why: string,
    by?: { by: AskWithdrawnBy; session?: string }
  ) => AskRecord | undefined;
  /** An open row that does not read as an ask withdrawn by the hub, its state and time alone; false when it was not open. */
  readonly withdrawUnread: (id: string, at: number) => boolean;
}

/** What was asked, the kind's from the row and the rest from what it kept; undefined when the two do not agree. */
const askedOf = (
  kind: AskKind,
  asked: AskKept["asked"]
): AskRecord["asked"] | undefined => {
  if ("questions" in asked) {
    const { step: _step, ...question } = asked;
    return kind === "question" ? { kind, ...question } : undefined;
  }
  if ("carry" in asked) {
    return kind === "approve" ? { kind, ...asked } : undefined;
  }
  if ("connect" in asked) {
    return kind === "connect" ? { kind, ...asked } : undefined;
  }
  if ("browser" in asked) {
    return kind === "browser" ? { kind, ...asked } : undefined;
  }
  return kind === "permit" ? { kind, ...asked } : undefined;
};

/** A part of an ask as its row reads: `{ value }`, absent when never set; undefined when the row's columns and its kept record do not agree. */
type Part<T> = { value: T | undefined } | undefined;

/** What an answer that allows keeps: a question's answers, a permit's "Always allow". */
const allowedKept = ({
  answers,
  remember,
  updatedPermissions,
}: Omit<Extract<AskResult, { behavior: "allow" }>, "behavior">) => ({
  ...(answers === undefined ? {} : { answers }),
  ...(remember === undefined ? {} : { remember }),
  ...(updatedPermissions === undefined ? {} : { updatedPermissions }),
});

/** The answer: when and whether it allowed, the row's; who, and what they wrote, kept. */
const answerOf = (
  row: AskRow,
  kept: AskKept["answer"]
): Part<NonNullable<AskRecord["answer"]>> => {
  const { answeredAt: at, answerBehavior: behavior } = row;
  if (at === null) {
    return behavior === null && kept === undefined
      ? { value: undefined }
      : undefined;
  }
  if (behavior === null || kept === undefined) {
    return;
  }
  const { by, result } = kept;
  if (behavior === "allow") {
    return {
      value: {
        at,
        by,
        result: { behavior, ...allowedKept(result) },
      },
    };
  }
  return result.message === undefined
    ? undefined
    : { value: { at, by, result: { behavior, message: result.message } } };
};

/** What the answer started: when it started and ended, the row's; what it said, kept. */
const carriedOf = (
  row: AskRow,
  kept: AskKept["carried"]
): Part<NonNullable<AskRecord["carried"]>> => {
  const { carriedStartedAt: startedAt, carriedEndedAt: endedAt } = row;
  if (startedAt === null) {
    return endedAt === null && kept === undefined
      ? { value: undefined }
      : undefined;
  }
  return {
    value: {
      startedAt,
      ...(endedAt === null ? {} : { endedAt }),
      ...(kept?.said === undefined ? {} : { said: kept.said }),
      ...(kept?.failed === undefined ? {} : { failed: kept.failed }),
    },
  };
};

/** The withdrawal: when, the row's; why, kept. */
const withdrawnOf = (
  row: AskRow,
  kept: AskKept["withdrawn"]
): Part<NonNullable<AskRecord["withdrawn"]>> => {
  if (row.withdrawnAt === null) {
    return kept === undefined ? { value: undefined } : undefined;
  }
  if (kept === undefined) {
    return;
  }
  return {
    value: {
      at: row.withdrawnAt,
      by: kept.by ?? "hub",
      ...(kept.session === undefined ? {} : { session: kept.session }),
      why: kept.why,
    },
  };
};

/** The step an ask was asked at: kept beside what was asked, or, on a question from before every kind had one, among its fields. */
const stepOf = ({ asked, step }: AskKept): string | undefined =>
  step ?? ("questions" in asked ? asked.step : undefined);

/**
 * A row as an ask: its columns and its kept record put together. Undefined
 * when it does not read as one: its record was kept unread (migration
 * 0408), or its columns and what it kept do not agree. Such a row is never
 * granted, answered or carried.
 */
const recordOf = (row: AskRow): AskRecord | undefined => {
  const act = actOf(row);
  if (act) {
    return withParts(row, act, act.asked);
  }
  const { kept, kind } = row;
  return kept === null || kind === null
    ? undefined
    : withParts(
        row,
        { ...kept, step: stepOf(kept) },
        askedOf(kind, kept.asked)
      );
};

/** A connect or browser ask's kept record; undefined for any other row, one whose record did not read as it became columns among them. */
const actOf = ({ recordUnread }: AskRow): ActKept | undefined => {
  if (recordUnread === null) {
    return;
  }
  const json = z
    .string()
    .transform((text, issues) => {
      try {
        return JSON.parse(text);
      } catch {
        issues.addIssue("not JSON");
        return z.NEVER;
      }
    })
    .pipe(ACT_KEPT)
    .safeParse(recordUnread);
  return json.data;
};

/** An ask's parts put together, its row's columns and what it kept; undefined when they do not agree. */
const withParts = (
  row: AskRow,
  kept: Omit<AskKept, "asked">,
  asked: AskRecord["asked"] | undefined
): AskRecord | undefined => {
  const answer = answerOf(row, kept.answer);
  const carried = carriedOf(row, kept.carried);
  const withdrawn = withdrawnOf(row, kept.withdrawn);
  if (!(asked && answer && carried && withdrawn)) {
    return;
  }
  return {
    id: row.id,
    instanceId: row.instanceId,
    raisedAt: row.raisedAt,
    state: row.state,
    asked,
    ...(kept.step === undefined ? {} : { step: kept.step }),
    ...(kept.toolUseId === undefined ? {} : { toolUseId: kept.toolUseId }),
    ...(kept.back === undefined ? {} : { back: kept.back }),
    ...(row.routedToParent ? { routedTo: "parent" as const } : {}),
    ...(answer.value ? { answer: answer.value } : {}),
    ...(carried.value ? { carried: carried.value } : {}),
    ...(withdrawn.value ? { withdrawn: withdrawn.value } : {}),
    ...(row.usedAt === null ? {} : { used: { at: row.usedAt } }),
    ...(row.lapsedAt === null ? {} : { lapsed: { at: row.lapsedAt } }),
  };
};

/** The rows that read as asks, as asks. */
const readable = (rows: AskRow[]): AskRecord[] =>
  rows.flatMap((row) => recordOf(row) ?? []);

/** What an answer kept: what it allowed with ({@link allowedKept}), or a denial's message. */
const resultKept = (
  result: AskResult
): NonNullable<AskKept["answer"]>["result"] =>
  result.behavior === "deny"
    ? { message: result.message }
    : allowedKept(result);

/** What an ask keeps as JSON beside what was asked: what its columns do not hold. */
const partsOf = (ask: AskRecord): Omit<AskKept, "asked"> => ({
  ...(ask.step === undefined ? {} : { step: ask.step }),
  ...(ask.toolUseId === undefined ? {} : { toolUseId: ask.toolUseId }),
  ...(ask.back === undefined ? {} : { back: ask.back }),
  ...(ask.answer
    ? {
        answer: {
          by: ask.answer.by,
          result: resultKept(ask.answer.result),
        },
      }
    : {}),
  ...(ask.carried
    ? {
        carried: {
          ...(ask.carried.said === undefined ? {} : { said: ask.carried.said }),
          ...(ask.carried.failed === undefined
            ? {}
            : { failed: ask.carried.failed }),
        },
      }
    : {}),
  ...(ask.withdrawn
    ? {
        withdrawn: {
          why: ask.withdrawn.why,
          ...(ask.withdrawn.by === "hub" ? {} : { by: ask.withdrawn.by }),
          ...(ask.withdrawn.session === undefined
            ? {}
            : { session: ask.withdrawn.session }),
        },
      }
    : {}),
});

/** Where an ask's kind and what it keeps are written: a connect or browser ask's in `record_unread` ({@link actOf}), any other's in their columns. */
const keptIn = (ask: AskRecord) => {
  const { asked } = ask;
  const parts = partsOf(ask);
  if (asked.kind === "connect" || asked.kind === "browser") {
    const act: ActKept = { asked, ...parts };
    return { kind: null, kept: null, recordUnread: JSON.stringify(act) };
  }
  const { kind, ...rest } = asked;
  return { kind, kept: { asked: rest, ...parts }, recordUnread: null };
};

/** Every column an ask is written in, whole. */
const columnsOf = (ask: AskRecord) => ({
  state: ask.state,
  routedToParent: ask.routedTo === "parent",
  answeredAt: ask.answer?.at ?? null,
  answerBehavior: ask.answer?.result.behavior ?? null,
  carriedStartedAt: ask.carried?.startedAt ?? null,
  carriedEndedAt: ask.carried?.endedAt ?? null,
  withdrawnAt: ask.withdrawn?.at ?? null,
  usedAt: ask.used?.at ?? null,
  lapsedAt: ask.lapsed?.at ?? null,
  ...keptIn(ask),
});

export const asksDb = (db: BunSQLiteDatabase): AsksDb => {
  /** `instanceId`'s grants (core asks.ts `isGranted`) neither spent nor lapsed, oldest first, found by the row's columns. */
  const grants = (instanceId: string): AskRecord[] =>
    readable(
      db
        .select()
        .from(asks)
        .where(
          and(
            eq(asks.instanceId, instanceId),
            eq(asks.state, "answered"),
            inArray(asks.kind, ["permit", "question"]),
            eq(asks.answerBehavior, "allow"),
            isNull(asks.usedAt),
            isNull(asks.lapsedAt),
            isNull(asks.recordUnread)
          )
        )
        .orderBy(asc(asks.raisedAt))
        .all()
    ).filter((ask) => isGranted(ask.asked));
  const read = (id: string) =>
    db.select().from(asks).where(eq(asks.id, id)).get();
  const put = (ask: AskRecord): AskRecord => {
    db.update(asks).set(columnsOf(ask)).where(eq(asks.id, ask.id)).run();
    return ask;
  };
  /** The open rows, oldest first, `instanceId`'s alone when given. */
  const openRows = (instanceId?: string): AskRow[] =>
    db
      .select()
      .from(asks)
      .where(
        and(
          eq(asks.state, "open"),
          instanceId === undefined ? undefined : eq(asks.instanceId, instanceId)
        )
      )
      .orderBy(asc(asks.raisedAt))
      .all();
  return {
    add: (ask) => {
      db.insert(asks)
        .values({
          id: ask.id,
          instanceId: ask.instanceId,
          raisedAt: ask.raisedAt,
          ...columnsOf(ask),
        })
        .run();
    },
    answer: (id, { holds, ...answer }) =>
      db.transaction(() => {
        const row = read(id);
        const ask = row && recordOf(row);
        if (!ask) {
          return;
        }
        if (ask.state !== "open") {
          return { kind: "closed", ask };
        }
        return {
          kind: "answered",
          ask: put({
            ...ask,
            state: "answered",
            answer,
            ...(holds && ask.asked.kind === "browser"
              ? { asked: { ...ask.asked, taken: holds } }
              : {}),
            ...(answer.result.behavior === "allow" && carries(ask.asked.kind)
              ? { carried: { startedAt: answer.at } }
              : {}),
          }),
        };
      }),
    carried: (id, { at, said, failed }) => {
      const row = read(id);
      const ask = row && recordOf(row);
      if (!ask?.carried || ask.carried.endedAt !== undefined) {
        return;
      }
      return put({
        ...ask,
        carried: {
          startedAt: ask.carried.startedAt,
          endedAt: at,
          ...(said === undefined ? {} : { said }),
          ...(failed === undefined ? {} : { failed }),
        },
      });
    },
    get: (id) => {
      const row = read(id);
      return row && recordOf(row);
    },
    grant: (instanceId, matches, at) =>
      db.transaction(() => {
        const granted = grants(instanceId).find(matches);
        return granted && put({ ...granted, used: { at } });
      }),
    lapse: (instanceId, seen, at) =>
      db.transaction(() =>
        grants(instanceId)
          .filter(seen)
          .map((ask) => put({ ...ask, lapsed: { at } }))
      ),
    takeBack: (id, at, why) =>
      db.transaction(() => {
        const row = read(id);
        const ask = row && recordOf(row);
        if (ask?.state !== "answered" || ask.carried) {
          return;
        }
        const { answer: _answer, used: _used, ...asked } = ask;
        return put({
          ...asked,
          state: "withdrawn",
          withdrawn: { at, by: "hub", why },
        });
      }),
    unroute: (id) => {
      const row = read(id);
      const ask = row && recordOf(row);
      if (ask?.routedTo) {
        const { routedTo: _routedTo, ...unrouted } = ask;
        put(unrouted);
      }
    },
    back: (id, back) =>
      db.transaction(() => {
        const row = read(id);
        const ask = row && recordOf(row);
        return ask?.state === "open" ? put({ ...ask, back }) : undefined;
      }),
    denied: (instanceId, toolUseId) =>
      db
        .select({ id: asks.id })
        .from(asks)
        .where(
          and(
            eq(asks.instanceId, instanceId),
            eq(asks.answerBehavior, "deny"),
            inArray(asks.kind, ["permit", "approve"]),
            sql`json_extract(${asks.kept}, '$.toolUseId') = ${toolUseId}`
          )
        )
        .limit(1)
        .get() !== undefined,
    blockQuestionsOf: (instanceId) =>
      readable(
        db
          .select()
          .from(asks)
          .where(
            and(
              eq(asks.instanceId, instanceId),
              eq(asks.kind, "question"),
              sql`json_extract(${asks.kept}, '$.asked.block.name') is not null`
            )
          )
          .orderBy(asc(asks.raisedAt))
          .all()
      ),
    answeredOf: (instanceId, count) =>
      readable(
        db
          .select()
          .from(asks)
          .where(
            and(
              eq(asks.instanceId, instanceId),
              eq(asks.state, "answered"),
              eq(asks.kind, "question")
            )
          )
          .orderBy(desc(asks.answeredAt))
          .limit(count)
          .all()
      ),
    open: () => readable(openRows()),
    openOf: (instanceId) => readable(openRows(instanceId)),
    openUnread: () =>
      openRows().flatMap((row) =>
        recordOf(row) ? [] : [{ id: row.id, instanceId: row.instanceId }]
      ),
    underWay: (instanceId) =>
      readable(
        db
          .select()
          .from(asks)
          .where(
            and(
              eq(asks.state, "answered"),
              isNotNull(asks.carriedStartedAt),
              isNull(asks.carriedEndedAt),
              instanceId === undefined
                ? undefined
                : eq(asks.instanceId, instanceId)
            )
          )
          .orderBy(asc(asks.raisedAt))
          .all()
      ),
    withdraw: (id, at, why, by) =>
      db.transaction(() => {
        const row = read(id);
        const ask = row && recordOf(row);
        if (ask?.state !== "open") {
          return;
        }
        return put({
          ...ask,
          state: "withdrawn",
          withdrawn: {
            at,
            by: by?.by ?? "hub",
            ...(by?.session === undefined ? {} : { session: by.session }),
            why,
          },
        });
      }),
    withdrawUnread: (id, at) =>
      db
        .update(asks)
        .set({ state: "withdrawn", withdrawnAt: at })
        .where(and(eq(asks.id, id), eq(asks.state, "open")))
        .returning({ id: asks.id })
        .all().length > 0,
  };
};

export interface AskPartsDb {
  /**
   * The asks the push outlet took (push.ts `onAsk`), by request id, kept
   * across a restart: `take` is true only the first time, `drop` forgets
   * one whose ask settled.
   */
  readonly askPushes: {
    readonly drop: (requestId: string) => void;
    /** Drops every mark but those of `parked`; answers the request ids that went. */
    readonly keepOnly: (parked: readonly string[]) => string[];
    readonly take: (requestId: string, at: Date) => boolean;
  };
  /**
   * The asks the hub holds parked (`pending.ts`), kept across its restarts:
   * read once as it boots, written as each is parked and dropped as it ends.
   */
  readonly parkedAsks: {
    readonly drop: (requestId: string) => void;
    readonly list: () => ParkedAsk[];
    readonly save: (requestId: string, envelope: ParkedAsk) => void;
  };
}

export const askPartsDb = (core: DbCore): AskPartsDb => {
  const { db } = core;

  return {
    parkedAsks: {
      drop: (requestId) => {
        db.delete(parkedAsks).where(eq(parkedAsks.requestId, requestId)).run();
      },
      list: () =>
        db
          .select({ envelope: parkedAsks.envelope })
          .from(parkedAsks)
          .all()
          .map((row) => row.envelope),
      save: (requestId, envelope) => {
        const row = {
          requestId,
          instanceId: envelope.instanceId ?? null,
          machineId: envelope.machineId,
          envelope,
        };
        db.insert(parkedAsks)
          .values(row)
          .onConflictDoUpdate({ target: parkedAsks.requestId, set: row })
          .run();
      },
    },
    askPushes: {
      take: (requestId, at) =>
        db
          .insert(askPushes)
          .values({ requestId, takenAt: at })
          .onConflictDoNothing()
          .returning()
          .all().length > 0,
      drop: (requestId) => {
        db.delete(askPushes).where(eq(askPushes.requestId, requestId)).run();
      },
      keepOnly: (parked) =>
        db
          .delete(askPushes)
          .where(
            parked.length === 0
              ? undefined
              : notInArray(askPushes.requestId, [...parked])
          )
          .returning()
          .all()
          .map((row) => row.requestId),
    },
  };
};
