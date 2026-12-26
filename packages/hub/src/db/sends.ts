/** Messages sent to a session: recorded, owed, held, answered. */

import { parseAskAnswered } from "@cawco/core/asks";
import type { HubEnvelope } from "@cawco/core/envelopes";
import { ASK_ORIGIN } from "@cawco/core/harness/kinds";
import { readMarkerTag } from "@cawco/core/injected";
import type { Envelope, SendPayload } from "@cawco/core/protocol";
import type { NeutralUserMessage } from "@cawco/core/session-messages";
import {
  and,
  asc,
  desc,
  eq,
  getTableColumns,
  gt,
  isNotNull,
  isNull,
  lt,
  ne,
  notInArray,
  notLike,
  or,
  type SQL,
  sql,
} from "drizzle-orm";
import type { SQLiteColumn } from "drizzle-orm/sqlite-core";
import { chunksOf, isReadonlyArrayNonEmpty } from "effect/Array";
import { HANDLE_MIN } from "../handles";
import type { DbCore } from "./core";
import { idStarts } from "./id-starts";
import { inArray } from "./in-array";
import {
  dataMigrations,
  instances,
  sentMessageBodies,
  sentMessages,
} from "./schema";
import type { SendHold } from "./stored-types";
import type { Tx } from "./tx";

/** Ids looked up per statement (bound twice), well under SQLite's variable limit. */
const SENDS_FOR_BATCH = 500;

/** Bodies a start's rewrite reads at a time ({@link SendsDb.migrateSendsOnce}). */
const MIGRATE_BATCH = 500;

/** A send's record with its body, read by key from `sent_message_bodies` ({@link sendColumns}). */
export type SentMessageRow = typeof sentMessages.$inferSelect & {
  body: NeutralUserMessage;
};

/**
 * What the person typed to a session, as the hub recorded it: the send's
 * uuid, the session it went to, when the hub accepted it, and its words
 * (its text blocks joined; pictures left out).
 */
export interface PersonSaid {
  acceptedAt: Date;
  instanceId: string;
  text: string;
  uuid: string;
}

/** What names a message the person sent: its record as its harness or the hub keeps it, whole or its handle; the session it stands in and when, where a find hit's ref says them (core find.ts `refParts`). */
export interface SaidRef {
  /** When it was said, ms since the epoch. */
  at?: number;
  /** Its session's id, whole or its handle. */
  conversation?: string;
  record: string;
}

/** The person's newest sends `personSaidLast` reads past slash commands, which ask the harness and not the session. */
const SAID_LAST_LOOK = 20;

/** Whether an id column is `named`, or begins with it where it is long enough to be a handle ({@link HANDLE_MIN}); a range, so the column's index is read. */
const idBegins = (column: SQLiteColumn, named: string): SQL | undefined =>
  named.length < HANDLE_MIN ? eq(column, named) : idStarts(column, named);

/** A send's words: its text, or its text blocks joined; pictures and other blocks left out. */
const wordsOf = ({ message }: NeutralUserMessage): string =>
  typeof message.content === "string"
    ? message.content
    : message.content
        .flatMap((block) => (block.type === "text" ? [block.text] : []))
        .join("\n\n");

/** What a send says, as another reads of it: the words it carries, less the tag they open with, or the line its notice is told in. */
export const saidWords = ({ body }: Pick<SentMessageRow, "body">): string => {
  if (body.origin?.kind === "system" && body.origin.line) {
    return body.origin.line;
  }
  const words = wordsOf(body);
  return body.origin?.kind === "system"
    ? (readMarkerTag(words)?.rest ?? words)
    : words;
};

/** The ask whose answer a send tells its session, by id (core `askAnsweredText`); undefined for any other. */
export const answeredAskOf = ({
  body,
}: Pick<SentMessageRow, "body">): string | undefined =>
  body.origin?.kind === "system" && body.origin.name === ASK_ORIGIN
    ? parseAskAnswered(wordsOf(body))?.id
    : undefined;

/** A send as it is recorded: its row's columns, its body, and none of the columns its body writes ({@link bodyColumns}). */
export type NewSend = Omit<
  typeof sentMessages.$inferInsert,
  "originKind" | "originName" | "originFrom"
> & { body: NeutralUserMessage };

/** A send's row and its body, joined by its uuid: every read of a whole send. */
const sendColumns = {
  ...getTableColumns(sentMessages),
  body: sentMessageBodies.body,
};

/**
 * The columns of a send's row its body decides, written with the body
 * wherever it is written: who sent it, by the origin's `kind`, `name` and
 * `from`, so a session's sends are found by them with no body read.
 */
const bodyColumns = ({ origin }: NeutralUserMessage) => ({
  originKind: origin?.kind ?? null,
  originName:
    origin && "name" in origin && typeof origin.name === "string"
      ? origin.name
      : null,
  originFrom:
    origin && "from" in origin && typeof origin.from === "string"
      ? origin.from
      : null,
});

/** `body` kept as the send's body, and its row's origin columns written from it. */
export const writeBody = (
  tx: Tx,
  uuid: string,
  body: NeutralUserMessage
): void => {
  tx.insert(sentMessageBodies)
    .values({ uuid, body })
    .onConflictDoUpdate({ target: sentMessageBodies.uuid, set: { body } })
    .run();
  tx.update(sentMessages)
    .set(bodyColumns(body))
    .where(eq(sentMessages.uuid, uuid))
    .run();
};

/**
 * `instances.turn_open_at` of a session from before the hub kept the turn it
 * had open (migration `turn_open_at`): whether that turn ended is its harness's
 * transcript's word, not the hub's.
 */
export const TURN_UNRECORDED = -1;

/**
 * A send its record kept (`sent_messages.envelope`), as the hub hands it to
 * its machine: the column keeps any verb, as it always took one, and one
 * kept under another verb is no send the hub wrote.
 */
export const keptSend = ({
  verb,
  ...kept
}: Envelope<SendPayload>): HubEnvelope<"send"> | undefined =>
  verb === "send" ? { ...kept, verb } : undefined;

export interface SendsDb {
  /** What `id` was last asked before `at`, of the messages {@link turnAsks} counts. */
  readonly askedBefore: (
    id: string,
    at: Date,
    carriesOn: readonly string[],
    carriesOnAs: string
  ) => SentMessageRow | undefined;
  /** The session's turn ended. */
  readonly closeTurn: (id: string) => void;
  /** When a session last started again fresh; null when it never did. */
  readonly freshStartOf: (id: string) => number | null;
  /**
   * The cut turn `from` was handed back at `at`, which is now the session's
   * open turn. False when the row no longer holds `from`: another hand-back
   * or a turn took its place.
   */
  readonly handBackTurn: (id: string, from: number, at: number) => boolean;
  /** Keeps a pending send whole, as its machine was handed it. */
  readonly keepEnvelope: (uuid: string, envelope: HubEnvelope<"send">) => void;
  /**
   * What `id` was last sent, for `list_sessions` (session-list.ts): the
   * newest turn it read, and the person's newest message to it in any state
   * (when the person last interacted with it). Null for none.
   */
  readonly latestSends: (id: string) => {
    person: SentMessageRow | null;
    read: SentMessageRow | null;
  };
  /** Keys a send to the id its harness stores it under. */
  readonly linkSend: (uuid: string, harnessId: string) => void;
  /**
   * Runs the one-time migration `name` over every stored send, in one
   * transaction, unless it has run (`data_migrations`): `rewrite` answers a
   * send's message as it is to be kept, or null to leave it as it is. How
   * many sends it changed; null when it had run already.
   */
  readonly migrateSendsOnce: (
    name: string,
    rewrite: (body: NeutralUserMessage) => NeutralUserMessage | null
  ) => number | null;
  /**
   * The session replied at `at`: every send it has read so far has its
   * answer ({@link personUnanswered}). Sends it has not read stay owed.
   */
  readonly noteAnswered: (id: string, at: Date) => void;
  /** Records that a session started again fresh, now. */
  readonly noteFreshStart: (id: string, at: number) => void;
  /**
   * What the turn that ended at `at` left running of `id`'s only serves, so
   * nothing wakes it ({@link noteTurnEnded} `wakesItself`): nothing when a
   * turn has ended or begun since.
   */
  readonly noteOnlyServes: (id: string, at: Date) => void;
  /**
   * The session's turn ended at `at`, on the hub's clock (`turnEndedAt`). A
   * `silent` turn (it ended on no_reply_needed, saying nothing) leaves
   * nothing unseen: when the owner had seen it through its last end, they
   * have seen it through this one (`seenAt`), so no screen lists it as news.
   * One whose last end is still unseen stays news, as it was. `wakesItself`:
   * the turn ended with work of its own that will start it again (core
   * `waitsOnItself`).
   */
  readonly noteTurnEnded: (
    id: string,
    at: Date,
    silent: boolean,
    wakesItself: boolean
  ) => void;
  /**
   * The session's turn is under way, heard at `at`: kept when no turn of
   * this launch is ({@link instances.turnOpenAt}). Returns whether it moved.
   */
  readonly openTurn: (id: string, at: number) => boolean;
  /**
   * A pending send its process went away without reading, owed again: the
   * hub holds it ({@link sentMessages.owedHeld}) and hands the envelope its
   * record kept ({@link sentMessages.envelope}). Its hand-off is over
   * ({@link sentMessages.delivery}). False when it is no longer
   * pending or kept none (a record from before envelopes were kept).
   */
  readonly oweAgain: (uuid: string) => boolean;
  /** The sends still owed to their machine ({@link sentMessages.owedHeld}), pending, in the order accepted: a session's, a machine's, or every one. */
  readonly owedSends: (
    of: { instanceId: string } | { machineId: string } | "every"
  ) => SentMessageRow[];
  /**
   * The sessions with a send owed to their machine whose hold is one of
   * `holds`, or none written yet (its keeping never said why): the ids
   * alone, each once, by the pending sends' index, no send read whole.
   */
  readonly owedSessionsHeld: (holds: readonly SendHold[]) => string[];
  /**
   * {@link oweAgain} for a send its machine was handed as it had fallen
   * silent: its hand-off stays on its record, as whether its session took it
   * is still to be read (sends.ts `heldAgain`). So is that of one its
   * session's transcript could not be read for (`readUnknown`).
   */
  readonly oweUnheard: (uuid: string) => boolean;
  /**
   * A message session `from` sent session `id` that has no reply after it,
   * as {@link personUnanswered} reads the person's: any of them, a turn's or
   * a note's alike, since a hand-off is stored as either. Null when none is
   * owed.
   */
  readonly peerUnanswered: (
    id: string,
    from: string
  ) => "read" | "pending" | null;
  /** Every send still pending (accepted, not yet read by its session), each session's oldest first. */
  readonly pendingSends: () => SentMessageRow[];
  /**
   * The messages the person sent that `ref` may name, likeliest first: sends
   * of origin `human`, pending or read, not replaced by a retry. First those
   * whose uuid, or the id their harness stored them under, is `ref.record`
   * or begins with it; then, when it names its conversation, the rest he
   * sent to that session, the nearest to `ref.at` first: a message sent
   * mid-turn, or joined to others by its harness, stands in the transcript
   * under a record of its own that no send names. None when the ref names
   * nothing he sent (an agent's handoff, a hub notice).
   */
  readonly personSaidBy: (ref: SaidRef) => PersonSaid[];
  /**
   * The person's newest message to any of these sessions: a send of origin
   * `human`, pending or read, not replaced by a retry, not a slash command.
   * Undefined when he typed none to them.
   */
  readonly personSaidLast: (ids: readonly string[]) => PersonSaid | undefined;
  /**
   * The person's last message to the session, when it has no reply after it:
   * `read`, the session has it, or `pending`, it waits to reach it. His last
   * words are his newest send that reached it or waits to (a failed, replaced
   * or cancelled one never did), a turn's, not a note or a slash command,
   * which asks the harness and not the session. Null when none is owed.
   */
  readonly personUnanswered: (id: string) => "read" | "pending" | null;
  /**
   * The sessions of `projectId` the person wrote in after `since` (a send of
   * theirs, origin `human`, accepted then), each with its newest such send,
   * newest first: what a session review reads (routines.ts `fireReview`).
   */
  readonly personWroteSince: (
    projectId: string,
    since: Date
  ) => { at: Date; instanceId: string; title: string | null }[];
  readonly recordSend: (send: NewSend) => SentMessageRow;
  /** One send's record, by its uuid. */
  readonly sendRecord: (uuid: string) => SentMessageRow | undefined;
  /**
   * The sends among these ids, matched by the send's uuid or by the id its
   * harness stored it under.
   */
  readonly sendsFor: (ids: string[]) => SentMessageRow[];
  /** A session's sends in these states, oldest accepted first. */
  readonly sendsIn: (
    instanceId: string,
    states: readonly SentMessageRow["state"][]
  ) => SentMessageRow[];
  /**
   * Every message session `from` sent session `instanceId` that reached it
   * or waits to (not failed, not replaced by a retry), oldest first, its
   * words alone: what an acceptance check reads of what its worker was asked
   * after its brief (acceptance-check.ts).
   */
  readonly sentBy: (
    instanceId: string,
    from: string
  ) => { acceptedAt: Date; text: string }[];
  /** The sends of session `instanceId` sent in place of `uuid`, by uuid. */
  readonly sentInPlaceOf: (instanceId: string, uuid: string) => string[];
  /**
   * Takes a send out of the hub's keeping ({@link sentMessages.owedHeld}),
   * once: true when this took it, false when another took it first or it
   * was not owed.
   */
  readonly takeOwedSend: (uuid: string) => boolean;
  /**
   * What `id`'s turn under way (or its last one, asked as it ends) was
   * asked: the messages it read past `since`, its turn's end before,
   * oldest first, none of them CawCo's quiet notes nor a word that carries
   * an earlier turn on (`carriesOn`, origin names; `carriesOnAs`, their
   * prefix). None read, it goes on with what it was last asked: that one.
   */
  readonly turnAsks: (
    id: string,
    since: Date | null,
    carriesOn: readonly string[],
    carriesOnAs: string
  ) => SentMessageRow[];
  /** Of these sessions, or every one, those whose turn began and never ended here ({@link instances.turnOpenAt}). */
  readonly turnsOpen: (of: readonly string[] | "every") => string[];
  /**
   * Pending sends handed to a machine before the hub kept each whole
   * ({@link sentMessages.envelope}): none once {@link keepEnvelope} has
   * given each its own, which a hub start does once.
   */
  readonly unkeptSends: () => SentMessageRow[];
  /** One change to a send's record — the hub's only kind of write to one. */
  readonly updateSend: (
    uuid: string,
    change: Partial<
      Pick<
        SentMessageRow,
        | "state"
        | "reason"
        | "refusal"
        | "anchor"
        | "replacedBy"
        | "body"
        | "harnessId"
        | "held"
        | "acceptedAt"
        | "delivery"
        | "endedByStop"
        | "mode"
        | "envelope"
        | "hold"
        | "instanceId"
        | "readAt"
      >
    >
  ) => SentMessageRow | undefined;
}

export const sendsDb = (core: DbCore): SendsDb => {
  const { db } = core;

  /** The messages `id` read that asked it something: none of CawCo's quiet notes, nor a word that carries an earlier turn on. */
  const asking = (
    id: string,
    carriesOn: readonly string[],
    carriesOnAs: string
  ) =>
    and(
      eq(sentMessages.instanceId, id),
      isNotNull(sentMessages.readAt),
      or(
        isNull(sentMessages.originKind),
        ne(sentMessages.originKind, "system"),
        and(
          eq(sentMessages.mode, "turn"),
          or(
            isNull(sentMessages.originName),
            and(
              notInArray(sentMessages.originName, [...carriesOn]),
              notLike(sentMessages.originName, `${carriesOnAs}%`)
            )
          )
        )
      )
    );
  /** Whole sends, each row with its body. */
  const sends = () =>
    db
      .select(sendColumns)
      .from(sentMessages)
      .innerJoin(
        sentMessageBodies,
        eq(sentMessageBodies.uuid, sentMessages.uuid)
      );

  /** One send whole, by its uuid. */
  const sendOf = (uuid: string): SentMessageRow | undefined =>
    sends().where(eq(sentMessages.uuid, uuid)).get();

  /**
   * Whose owed sends {@link SendsDb.owedSends} reads: a session's; a
   * machine's, by its sessions' ids, so SQLite finds each one's pending
   * sends by its index (`sent_messages_state`) (joined to its sessions, it
   * read every send the hub ever kept, at each register: hub-restart-load);
   * or every one, for the look that ends the notices nothing will wake
   * (owed-ends.ts), at the hub's start and each hour after.
   */
  const owedOf = (of: Parameters<SendsDb["owedSends"]>[0]): SQL | undefined => {
    if (of === "every") {
      return;
    }
    return "instanceId" in of
      ? eq(sentMessages.instanceId, of.instanceId)
      : inArray(
          sentMessages.instanceId,
          db
            .select({ id: instances.id })
            .from(instances)
            .where(eq(instances.machineId, of.machineId))
        );
  };

  return {
    migrateSendsOnce: (name, rewrite) =>
      db.transaction((tx) => {
        if (
          tx
            .select()
            .from(dataMigrations)
            .where(eq(dataMigrations.name, name))
            .get()
        ) {
          return null;
        }
        let changed = 0;
        // By key, a batch at a time: the bodies are the hub's largest table
        // (188 MB on 2026-11-19), and one read of them all held them all.
        let after = "";
        for (;;) {
          const batch = tx
            .select()
            .from(sentMessageBodies)
            .where(gt(sentMessageBodies.uuid, after))
            .orderBy(sentMessageBodies.uuid)
            // @limit measured: a page; the next page's cursor rides the answer. 500 is the rows one page returns
            .limit(MIGRATE_BATCH)
            .all();
          for (const send of batch) {
            const body = rewrite(send.body);
            if (body) {
              writeBody(tx, send.uuid, body);
              changed += 1;
            }
          }
          const last = batch.at(-1);
          if (!last || batch.length < MIGRATE_BATCH) {
            break;
          }
          after = last.uuid;
        }
        tx.insert(dataMigrations).values({ name, at: new Date() }).run();
        return changed;
      }),
    recordSend: ({ body, ...send }) =>
      db.transaction((tx) => {
        const row = tx
          .insert(sentMessages)
          .values({ ...send, ...bodyColumns(body) })
          .returning()
          .get();
        tx.insert(sentMessageBodies).values({ uuid: row.uuid, body }).run();
        return { ...row, body };
      }),
    sendRecord: sendOf,
    sentInPlaceOf: (instanceId, uuid) =>
      db
        .select({ uuid: sentMessages.uuid })
        .from(sentMessages)
        .where(
          and(
            eq(sentMessages.instanceId, instanceId),
            eq(sentMessages.replaces, uuid)
          )
        )
        .all()
        .map((row) => row.uuid),
    pendingSends: () =>
      sends()
        .where(eq(sentMessages.state, "pending"))
        .orderBy(asc(sentMessages.acceptedAt))
        .all(),
    sendsIn: (instanceId, states) =>
      isReadonlyArrayNonEmpty(states)
        ? sends()
            .where(
              and(
                eq(sentMessages.instanceId, instanceId),
                inArray(sentMessages.state, states)
              )
            )
            .orderBy(asc(sentMessages.acceptedAt))
            .all()
        : [],
    // Each once in JS: a DISTINCT in SQL walked every send's entry in
    // `sent_messages_state` for its order, where the pending sends' own
    // index reads only those.
    owedSessionsHeld: (holds) => [
      ...new Set(
        db
          .select({ instanceId: sentMessages.instanceId })
          .from(sentMessages)
          .where(
            and(
              eq(sentMessages.state, "pending"),
              eq(sentMessages.owedHeld, true),
              or(
                isNull(sentMessages.hold),
                isReadonlyArrayNonEmpty(holds)
                  ? inArray(sentMessages.hold, holds)
                  : undefined
              )
            )
          )
          .all()
          .map((row) => row.instanceId)
      ),
    ],
    owedSends: (of) =>
      sends()
        .where(
          and(
            owedOf(of),
            eq(sentMessages.state, "pending"),
            eq(sentMessages.owedHeld, true)
          )
        )
        .orderBy(asc(sentMessages.acceptedAt))
        .all(),
    oweAgain: (uuid) =>
      db
        .update(sentMessages)
        .set({ delivery: null, owedHeld: true })
        .where(
          and(
            eq(sentMessages.uuid, uuid),
            eq(sentMessages.state, "pending"),
            isNotNull(sentMessages.envelope)
          )
        )
        .returning({ uuid: sentMessages.uuid })
        .all().length === 1,
    oweUnheard: (uuid) =>
      db
        .update(sentMessages)
        .set({ owedHeld: true })
        .where(
          and(
            eq(sentMessages.uuid, uuid),
            eq(sentMessages.state, "pending"),
            isNotNull(sentMessages.delivery),
            isNotNull(sentMessages.envelope)
          )
        )
        .returning({ uuid: sentMessages.uuid })
        .all().length === 1,
    unkeptSends: () =>
      sends()
        .where(
          and(
            eq(sentMessages.state, "pending"),
            isNull(sentMessages.envelope),
            eq(sentMessages.owedHeld, false)
          )
        )
        .all(),
    keepEnvelope: (uuid, envelope) => {
      db.update(sentMessages)
        .set({ envelope })
        .where(
          and(eq(sentMessages.uuid, uuid), eq(sentMessages.state, "pending"))
        )
        .run();
    },
    noteFreshStart: (id, at) => {
      db.update(instances)
        .set({ freshStartAt: at })
        .where(eq(instances.id, id))
        .run();
    },
    openTurn: (id, at) =>
      db
        .update(instances)
        .set({ turnOpenAt: at })
        .where(
          and(
            eq(instances.id, id),
            or(
              isNull(instances.turnOpenAt),
              sql`${instances.turnOpenAt} < coalesce(${instances.spawnedAt}, 0)`
            )
          )
        )
        .returning({ id: instances.id })
        .all().length === 1,
    turnsOpen: (of) => {
      const every = of === "every";
      if (!(every || isReadonlyArrayNonEmpty(of))) {
        return [];
      }
      return db
        .select({ id: instances.id })
        .from(instances)
        .where(
          and(
            gt(instances.turnOpenAt, 0),
            every ? undefined : inArray(instances.id, of)
          )
        )
        .all()
        .map(({ id }) => id);
    },
    closeTurn: (id) => {
      db.update(instances)
        .set({ turnOpenAt: null })
        .where(and(eq(instances.id, id), isNotNull(instances.turnOpenAt)))
        .run();
    },
    // `updatedAt` deliberately untouched: a turn's end is not the session moving.
    noteTurnEnded: (id, at, silent, wakesItself) => {
      const [was] = silent
        ? db
            .select({
              seenAt: instances.seenAt,
              turnEndedAt: instances.turnEndedAt,
            })
            .from(instances)
            .where(eq(instances.id, id))
            .all()
        : [];
      const seenThrough =
        was !== undefined &&
        (was.turnEndedAt === null ||
          (was.seenAt !== null &&
            was.seenAt.getTime() >= was.turnEndedAt.getTime())) &&
        !(was.seenAt && was.seenAt.getTime() >= at.getTime());
      db.update(instances)
        .set({
          turnEndedAt: at,
          wakesItself,
          ...(seenThrough ? { seenAt: at } : {}),
        })
        .where(eq(instances.id, id))
        .run();
    },
    noteOnlyServes: (id, at) => {
      db.update(instances)
        .set({ wakesItself: false })
        .where(
          and(
            eq(instances.id, id),
            eq(instances.turnEndedAt, at),
            isNull(instances.turnOpenAt)
          )
        )
        .run();
    },
    noteAnswered: (id, at) => {
      db.update(sentMessages)
        .set({ answeredAt: at })
        .where(
          and(
            eq(sentMessages.instanceId, id),
            eq(sentMessages.state, "read"),
            isNull(sentMessages.answeredAt)
          )
        )
        .run();
    },
    personUnanswered: (id) => {
      const [last] = db
        .select({
          answeredAt: sentMessages.answeredAt,
          body: sentMessageBodies.body,
          state: sentMessages.state,
        })
        .from(sentMessages)
        .innerJoin(
          sentMessageBodies,
          eq(sentMessageBodies.uuid, sentMessages.uuid)
        )
        .where(
          and(
            eq(sentMessages.instanceId, id),
            inArray(sentMessages.state, ["pending", "read"]),
            eq(sentMessages.mode, "turn"),
            eq(sentMessages.originKind, "human")
          )
        )
        .orderBy(desc(sentMessages.acceptedAt))
        .limit(1)
        .all();
      if (last?.answeredAt !== null) {
        return null;
      }
      const words = last.body.message.content;
      if (typeof words === "string" && words.startsWith("/")) {
        return null;
      }
      return last.state === "read" ? "read" : "pending";
    },
    peerUnanswered: (id, from) => {
      const owed = db
        .select({ state: sentMessages.state })
        .from(sentMessages)
        .where(
          and(
            eq(sentMessages.instanceId, id),
            inArray(sentMessages.state, ["pending", "read"]),
            eq(sentMessages.originKind, "peer"),
            eq(sentMessages.originFrom, from),
            isNull(sentMessages.answeredAt),
            isNull(sentMessages.replacedBy)
          )
        )
        .all();
      if (owed.length === 0) {
        return null;
      }
      return owed.some(({ state }) => state === "read") ? "read" : "pending";
    },
    personSaidBy: ({ at, conversation, record }) => {
      const his = (where: SQL | undefined): PersonSaid[] =>
        sends()
          .where(
            and(
              where,
              eq(sentMessages.originKind, "human"),
              inArray(sentMessages.state, ["pending", "read"]),
              isNull(sentMessages.replacedBy)
            )
          )
          .orderBy(desc(sentMessages.acceptedAt))
          .all()
          .flatMap((said) => {
            const text = wordsOf(said.body).trim();
            return text
              ? [
                  {
                    uuid: said.uuid,
                    instanceId: said.instanceId,
                    acceptedAt: said.acceptedAt,
                    text,
                  },
                ]
              : [];
          });
      const inConversation = conversation
        ? idBegins(sentMessages.instanceId, conversation)
        : undefined;
      const named = his(
        and(
          inConversation,
          or(
            idBegins(sentMessages.uuid, record),
            idBegins(sentMessages.harnessId, record)
          )
        )
      );
      const nearest = (one: PersonSaid) =>
        at === undefined ? 0 : Math.abs(one.acceptedAt.getTime() - at);
      const rest = inConversation ? his(inConversation) : [];
      return [
        ...new Map(
          [...named, ...rest.sort((a, b) => nearest(a) - nearest(b))].map(
            (one) => [one.uuid, one]
          )
        ).values(),
      ];
    },
    sentBy: (instanceId, from) =>
      sends()
        .where(
          and(
            eq(sentMessages.instanceId, instanceId),
            eq(sentMessages.originKind, "peer"),
            eq(sentMessages.originFrom, from),
            inArray(sentMessages.state, ["pending", "read"]),
            isNull(sentMessages.replacedBy)
          )
        )
        .orderBy(sentMessages.acceptedAt)
        .all()
        .flatMap((sent) => {
          const text = wordsOf(sent.body).trim();
          return text ? [{ acceptedAt: sent.acceptedAt, text }] : [];
        }),
    personSaidLast: (ids) =>
      isReadonlyArrayNonEmpty(ids)
        ? sends()
            .where(
              and(
                inArray(sentMessages.instanceId, ids),
                eq(sentMessages.originKind, "human"),
                inArray(sentMessages.state, ["pending", "read"]),
                isNull(sentMessages.replacedBy)
              )
            )
            .orderBy(desc(sentMessages.acceptedAt))
            // @limit measured: a page; the next page's cursor rides the answer. 20 is the rows one page returns
            .limit(SAID_LAST_LOOK)
            .all()
            .flatMap((said) => {
              const text = wordsOf(said.body).trim();
              return text && !text.startsWith("/")
                ? [
                    {
                      uuid: said.uuid,
                      instanceId: said.instanceId,
                      acceptedAt: said.acceptedAt,
                      text,
                    },
                  ]
                : [];
            })
            .at(0)
        : undefined,
    latestSends: (id) => {
      const [read] = sends()
        .where(
          and(
            eq(sentMessages.instanceId, id),
            eq(sentMessages.mode, "turn"),
            isNotNull(sentMessages.readAt)
          )
        )
        .orderBy(desc(sentMessages.readAt))
        .limit(1)
        .all();
      const [person] = sends()
        .where(
          and(
            eq(sentMessages.instanceId, id),
            eq(sentMessages.originKind, "human")
          )
        )
        .orderBy(desc(sentMessages.acceptedAt))
        .limit(1)
        .all();
      return { read: read ?? null, person: person ?? null };
    },
    askedBefore: (id, at, carriesOn, carriesOnAs) =>
      sends()
        .where(
          and(asking(id, carriesOn, carriesOnAs), lt(sentMessages.readAt, at))
        )
        .orderBy(desc(sentMessages.readAt))
        .limit(1)
        .get(),
    turnAsks: (id, since, carriesOn, carriesOnAs) => {
      const asked = asking(id, carriesOn, carriesOnAs);
      const now = sends()
        .where(and(asked, since ? gt(sentMessages.readAt, since) : undefined))
        .orderBy(asc(sentMessages.readAt))
        .all();
      return now.length > 0
        ? now
        : sends()
            .where(asked)
            .orderBy(desc(sentMessages.readAt))
            .limit(1)
            .all();
    },
    personWroteSince: (projectId, since) => {
      const at = sql<Date>`max(${sentMessages.acceptedAt})`.mapWith(
        sentMessages.acceptedAt
      );
      return db
        .select({
          instanceId: sentMessages.instanceId,
          title: instances.title,
          at,
        })
        .from(sentMessages)
        .innerJoin(instances, eq(instances.id, sentMessages.instanceId))
        .where(
          and(
            eq(instances.projectId, projectId),
            eq(sentMessages.originKind, "human"),
            gt(sentMessages.acceptedAt, since)
          )
        )
        .groupBy(sentMessages.instanceId)
        .orderBy(desc(at))
        .all();
    },
    handBackTurn: (id, from, at) =>
      db
        .update(instances)
        .set({ turnOpenAt: at })
        .where(and(eq(instances.id, id), eq(instances.turnOpenAt, from)))
        .returning({ id: instances.id })
        .all().length === 1,
    freshStartOf: (id) =>
      db
        .select({ at: instances.freshStartAt })
        .from(instances)
        .where(eq(instances.id, id))
        .get()?.at ?? null,
    takeOwedSend: (uuid) =>
      db
        .update(sentMessages)
        .set({ owedHeld: false, hold: null })
        .where(
          and(eq(sentMessages.uuid, uuid), eq(sentMessages.owedHeld, true))
        )
        .returning({ uuid: sentMessages.uuid })
        .all().length === 1,
    updateSend: (uuid, { body, ...change }) =>
      db.transaction((tx) => {
        // A send no longer pending is handed on no more: what it was is its body.
        const set =
          change.state && change.state !== "pending"
            ? { ...change, envelope: null, owedHeld: false, hold: null }
            : change;
        if (Object.keys(set).length > 0) {
          tx.update(sentMessages)
            .set(set)
            .where(eq(sentMessages.uuid, uuid))
            .run();
        }
        if (body) {
          writeBody(tx, uuid, body);
        }
        return sendOf(uuid);
      }),
    sendsFor: (ids) => {
      const rows: SentMessageRow[] = [];
      // A long transcript names more ids than SQLite binds in one statement.
      for (const batch of chunksOf(ids, SENDS_FOR_BATCH)) {
        rows.push(
          ...sends()
            .where(
              or(
                inArray(sentMessages.uuid, batch),
                inArray(sentMessages.harnessId, batch)
              )
            )
            .all()
        );
      }
      return rows;
    },
    linkSend: (uuid, harnessId) => {
      db.update(sentMessages)
        .set({ harnessId })
        .where(eq(sentMessages.uuid, uuid))
        .run();
    },
  };
};
