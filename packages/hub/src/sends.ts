import { atProviderLimit } from "@cawco/core/accounts";
import {
  ATTACHMENTS_HOME,
  attachedFileLine,
  attachedFileName,
  attachedPictureLine,
  pictureName,
} from "@cawco/core/attachments";
import { backoffWait } from "@cawco/core/backoff";
import type { Bounded } from "@cawco/core/bounded";
import { controllerOf } from "@cawco/core/controller";
import type { HubEnvelope } from "@cawco/core/envelopes";
import type { FramePayload } from "@cawco/core/frames";
import { byPerson, isQuietNote, movesCommands } from "@cawco/core/harness";
import {
  ACT_ORIGIN,
  ARTIFACT_ORIGIN,
  ASK_TOLD_ORIGIN,
  COMPACTION_ORIGIN,
  CONTINUATION_ORIGIN,
  PLAN_ORIGIN,
} from "@cawco/core/harness/kinds";
import { traitsOf } from "@cawco/core/harness/traits";
import type {
  CheckoutMove,
  PresenceSaid,
  RoomSaid,
} from "@cawco/core/injected";
import {
  fromCawCo,
  parseArtifactNotice,
  presenceLine,
  remindedContent,
  undeliveredNotice,
  withMovedLine,
  withWrittenLine,
} from "@cawco/core/injected";
import { isRecord } from "@cawco/core/is-record";
import { makeKeyedLock } from "@cawco/core/keyed-lock";
import type { ReplyOwed } from "@cawco/core/no-reply";
import type { ReadingRoom } from "@cawco/core/notifications";
import {
  type InstanceRow,
  OVER_STATUSES,
  type SendPayload,
} from "@cawco/core/protocol";
import { relaunchOf } from "@cawco/core/relaunch";
import { CONTROL_READ_TRANSCRIPT_WINDOW } from "@cawco/core/session/controls";
import type {
  NeutralOrigin,
  NeutralUserMessage,
  SendMode,
  SendRecord,
  SentMessage,
  SessionMessage,
} from "@cawco/core/session-messages";
import { SEND_STATES, wasInterrupted } from "@cawco/core/session-messages";
import { shortId, shortSha } from "@cawco/core/short-id";
import { personWords } from "@cawco/core/skill-words";
import {
  transcriptUserText,
  withPastedText,
} from "@cawco/core/transcript-rules";
import type { TranscriptWindow, WindowAsk } from "@cawco/core/transcript-types";
import { unhandled } from "@cawco/core/unhandled";
import { signedOutUntil } from "@cawco/core/words/account-lines";
import { delegateWaitWords } from "@cawco/core/words/delegates";
import { awaySendWords } from "@cawco/core/words/held-sends";
import { type UnsentWhy, unsentWords } from "@cawco/core/words/unsent";
import type { Reopened, Reopening } from "@cawco/core/words/work";
import { Effect, Semaphore } from "effect";
import { ElysiaStatus, problem } from "elysia";
import type { ClosureContext } from "./closure-context";
import type { DbShape } from "./db";
import type { ContinuationRow } from "./db/continuations";
import type { PublicInstanceRow } from "./db/instances";
import { answeredAskOf, keptSend, type SentMessageRow } from "./db/sends";
import type {
  PersonsSend,
  SendHold,
  StoredSendRefusal,
} from "./db/stored-types";
import { rewriteSendText } from "./db/tag-markers";
import type { TurnChoice } from "./decide";
import { folderMoveHold } from "./folder-move-holds";
import type { Unstored } from "./hub-shapes";
import {
  ARTIFACT_ERRORS_ORIGIN,
  CUT_TURN_ORIGINS,
  FORK_ORIGIN,
  MOVE_ENDED_ORIGIN,
  RESTORE_ORIGIN,
  UNDELIVERED_ORIGIN,
} from "./hub-words";
import { isKeepAlive } from "./keep-alive";
import { sessionLabel } from "./labels";
import type { CallAnswer, ControlAnswer, Unanswered } from "./machine-answers";
import { PAUSE_ORIGIN } from "./machine-pause";
import { externalizeImages, mediaNameOf } from "./media";
import { OWED_NOTICE_DAYS, owedNoticeEnd, unsentLine } from "./owed-ends";
import { talksWithPerson } from "./roles";
import { LIMIT_ORIGIN, sessionWord } from "./session-word";
import { soon } from "./soon";
import { unreachable } from "./unreachable";
import { waitsAway } from "./waits-away";
import { WatchedMap } from "./watched-map";

/** What the hub did with a send, as `handoff` tells its sender. */
export interface SendDelivery {
  /** The sender directs the session (reach.ts `directs`). */
  above?: true;
  /** With `busy`: whether a command its turn runs moves to the background for the send, or holds it up until it ends; absent where its harness says neither (core trait `commandAsideFor`). */
  aside?: "moves" | "waits";
  /** The session was mid-turn when the send reached it. */
  busy: boolean;
  /**
   * What its workspace, which had retired, was opened again as in the step
   * that wrote the send's inputs and sent it (work-items.ts `handOff`).
   */
  cut?: Reopened;
  /** Queued at the hub, and why; absent when the session has it. */
  hold?: SendWait;
  /** With `hold: "paused"`: "studio-mac is paused until 00:57". */
  pause?: string;
  /** With `hold: "recut"`: how the workspace it waits for is found (work-items.ts `reopening`). */
  reopens?: Reopening;
  /** With `hold: "signin"`: what it waits until, where more than its own account signing in would do (core `signedOutUntil`). */
  signInUntil?: string;
  /**
   * It had no process, and the send started one (core `relaunchOf`): on its
   * conversation, or on the one it was forked from (`resume`), or fresh
   * under its id because it never began one (`fresh`). Absent when it had a
   * process or the send is held.
   */
  woke?: "fresh" | "resume";
}

/** Why the one decision kept a hub word as a note, as the hub's log says it. */
const noteWhy = (choice: TurnChoice): string => {
  switch (choice.why) {
    case "cold":
      return "its cache is cold";
    case "unknown":
      return "its cache isn't measured";
    case "stopped":
      return "the person stopped it";
    case "note":
      return "it is only ever a note";
    case "finish":
    case "know":
    case "own-work":
    case "person":
    case "warm":
      return `it runs (${choice.why})`;
    default:
      throw unreachable(choice.why);
  }
};

/**
 * What an `init` frame announces: the SDK session, which is what lets a
 * dashboard that joins a live session late read its transcript back, and the
 * directory the agent really opened it in — the spawn's `cwd` after the agent
 * expanded it.
 */
/**
 * What a harness said about the sends it was handed: which it holds (and,
 * `whole`, that it holds nothing else), which it stores under which id and
 * which it has read (system frames), and which one it refused (a `rejected`
 * payload). These are the hub's to turn into records; no screen draws them.
 */
export type SendSignal =
  | { kind: "stored"; storedAs: Record<string, string> }
  | { kind: "held"; held: string[]; unread: string[]; whole: boolean }
  | { kind: "read"; read: string[]; storedAs: Record<string, string> }
  | { kind: "rejected"; uuid: string; error: string };

/** How a send asks to be read. */
export const sendMode = ({ message }: SendPayload): SendMode =>
  message.shouldQuery === false ? "note" : "turn";

/**
 * What refused a send, as its record says it: an ask for a mode goes out as
 * its own field (core `ModeAsk`), never as its `refusal`, which the apps in
 * people's hands read closed.
 */
const wireRefusal = (
  refusal: StoredSendRefusal | null
): Pick<SendRecord, "modeAsk" | "refusal"> => {
  if (!refusal) {
    return {};
  }
  if (refusal.kind === "mode-ask") {
    const { kind: _kind, ...ask } = refusal;
    return { modeAsk: ask };
  }
  return { refusal };
};

/** The words a send's content carries: itself, or its text parts joined. */
const contentText = (
  content: HubEnvelope<"send">["payload"]["message"]["message"]["content"]
): string =>
  typeof content === "string"
    ? content
    : content
        .flatMap((part) => (part.type === "text" ? [part.text] : []))
        .join("\n");

/** A record's own columns as it goes out ({@link createSends}'s `toSendRecord`). */
const wireRecord = (row: SentMessageRow): SendRecord => ({
  ...(isKeepAlive(row.body) ? { keepAlive: true } : {}),
  uuid: row.uuid,
  instanceId: row.instanceId,
  acceptedAt: row.acceptedAt.toISOString(),
  ...(row.readAt ? { readAt: row.readAt.toISOString() } : {}),
  body: row.body,
  mode: row.mode,
  state: row.state,
  ...(row.reason ? { reason: row.reason } : {}),
  ...wireRefusal(row.refusal),
  ...(row.anchor ? { anchor: row.anchor } : {}),
  ...(row.harnessId ? { harnessId: row.harnessId } : {}),
  ...(row.replaces ? { replaces: row.replaces } : {}),
  ...(row.replacedBy ? { replacedBy: row.replacedBy } : {}),
});

/**
 * Why a send did not go, when the session never read it and no harness error
 * says more — what its row says beside "not sent".
 */
export const UNREAD = {
  stopped: "The session was stopped before it read this.",
  ended: "The session ended before it read this.",
  restarted: "The session restarted before it read this.",
  lost: "This never reached the session.",
  cut: "The session's process ended as it took this, and its conversation doesn't have it.",
} as const;

/** Whether a send is the hub's word that hands its session a cut turn back (cut-turns.ts `handTurnBack`). */
const handsTurnBack = ({
  origin,
}: Pick<SentMessageRow["body"], "origin">): boolean =>
  origin?.kind === "system" && origin.name === RESTORE_ORIGIN;

/** The report a delegate's send is (core `NeutralOrigin.report`), when it is one. */
const reportOf = (origin: NeutralOrigin | undefined) =>
  origin?.kind === "peer" ? origin.report : undefined;

/** `origin` as a machine is handed it: without what the hub alone reads of it. */
const handedOrigin = (origin: NeutralOrigin): NeutralOrigin => {
  if (origin.kind !== "peer") {
    return origin;
  }
  const { ask: _ask, report: _report, ...handed } = origin;
  return handed;
};

/** Why a send its machine was handed as it fell silent is looked for in its session's transcript, as the hub's log says it. */
const HELD_AGAIN = "Its machine fell silent as it was handed this.";

/**
 * The newest entries of a transcript read for the sends a session stored as
 * it stopped, restarted or came back: the notes it held sit at its very end.
 */
const STORED_TAIL = 50;

/**
 * How many stored entries a window of history asks for: two of the
 * dashboard's pages and then some, so a newest page is cut from the first
 * window read. Ours.
 */
export const HISTORY_WINDOW = 300;

/**
 * How far before a pending send's acceptance (the hub's clock) a settle read
 * reaches (the machine's clock, in the transcript's timestamps). Our call:
 * clocks a few minutes apart, and the CLI dates an absorbed send when it was
 * queued.
 */
const SETTLE_SKEW_MS = 10 * 60 * 1000;

/**
 * Transcript reads to settle sends ({@link storedIn}) one machine is asked
 * at once; the rest wait their turn, their deadline starting when they are
 * asked. Our call: a machine coming back with hundreds of sessions was
 * asked 471 reads in one second, and none was answered within 10 s
 * (2026-10-23 19:28:56, build-box, the hub's own machine).
 */
const SETTLE_READS_PER_MACHINE = 4;
/** What a session's pending sends are settled against: its transcript's (`stored`), or none and why (`unread`); `said` is a failed send's reason. */
interface SettledAgainst {
  said: string;
  stored: Map<string, boolean>;
  unread?: string;
}

/** A stored entry's message's words, as it holds them: any value, or none. */
const storedContent = ({ message }: SessionMessage): unknown =>
  isRecord(message) ? message.content : undefined;

/**
 * After a settle read its machine left unanswered, the session's next waits:
 * from 15 s, doubling to two minutes (our call: eight heartbeats). Its end is
 * the session's: an answered read, or the session gone.
 */
const SETTLE_READS = { firstMs: 15_000, mostMs: 120_000 };
/**
 * How long a session's settle reads go on failing before what the person
 * sent it, which it may have, ends saying that isn't known (our call: five of
 * {@link SETTLE_READS}'s longest waits). Counted from the first that failed
 * since its machine was back.
 */
const READ_UNKNOWN_MS = 10 * 60_000;

/**
 * A `send` whose turn carries pasted material. The agent folds attachments into
 * the message it hands the harness, so what the transcript stores is not what
 * the hub saw — and a title derived from the hub's copy would then disagree
 * with the one a loaded transcript derives, which is the disagreement this
 * whole path exists to remove. Such a send names nothing; the transcript will.
 */
const hasAttachments = (payload: SendPayload): boolean =>
  (payload.attachments?.length ?? 0) > 0;

/**
 * A `send` that is one session addressing another, rather than a reader typing.
 * The hub stays payload-opaque otherwise; this is a sanctioned peek, and it is
 * the only way the fleet can be told a session is carrying handed work.
 */
const peekPeer = ({ message }: SendPayload): string | undefined =>
  message.origin.kind === "peer"
    ? (message.origin.name ?? "another session")
    : undefined;

/**
 * A `send` that starts a turn. A queued hand-off (`shouldQuery: false`) is read
 * when the *next querying message* folds it into a turn — so that send, not any
 * turn ending, is the moment it stops being outstanding. Clearing on turn end
 * was wrong twice over: a turn already in flight when the hand-off landed
 * cleared it unread, and the SDK acknowledges even a queued append with result
 * frames, which cleared it within seconds of arriving.
 */
const isQuerySend = ({ message }: SendPayload): boolean =>
  message.shouldQuery !== false;

/**
 * A session's own send, from its CawCo tools (`handoff`, `start_session`'s
 * opening, a report): it speaks as that session or the hub, never as the
 * person. The person's words come in at four places only, each stamped by
 * the hub (stream.ts, caw.ts, moves.ts and {@link personsMessage}); the
 * hub reads a send of origin `human` as his (db sends.ts `personSaidBy`,
 * `personSaidLast`), so no session's tool may compile one.
 */
export type SessionSend = SentMessage & {
  origin: Exclude<NeutralOrigin, { kind: "human" }>;
};

/** A send's payload as a session's tools make it ({@link SessionSend}). */
export type SessionSendPayload = Omit<SendPayload, "message"> & {
  message: SessionSend;
};

/** A session's send as its tools hand it to the hub ({@link SessionSend}). */
export type SessionSendEnvelope = Omit<HubEnvelope<"send">, "payload"> & {
  payload: SessionSendPayload;
};

/**
 * Checks a session's send's `message` is the one shape every adapter reads
 * ({@link NeutralUserMessage}), with a speaker that is not the person, or
 * says why it is not, completing in place only the `type` and `uuid` a
 * well-formed caller may leave out: the body is forwarded to the agent
 * verbatim.
 *
 * A bare string is refused: it survives every hop as valid JSON and dies at
 * the far end, where the CLI reads a JSON string where a message envelope
 * belongs and drops it without a word, the session sitting at `running`
 * with no transcript and no error. A message with no origin, or the
 * person's, is refused: a session's send never speaks as him
 * ({@link SessionSend}).
 */
const normalizeRelayMessage = (
  body: SessionSendPayload
): string | undefined => {
  const needsEnvelope =
    "a session's send needs a {type:'user',message:{role:'user',content:…},origin:{kind:'peer',…}} envelope";
  // As it came: the type says what it is, the check holds what the wire carried.
  const message: unknown = body.message;
  if (!isRecord(message)) {
    return needsEnvelope;
  }
  const inner = message.message;
  if (!isRecord(inner)) {
    return needsEnvelope;
  }
  if (inner.role !== "user") {
    return "relay send message.message.role must be 'user'";
  }
  if (typeof inner.content !== "string" && !Array.isArray(inner.content)) {
    return "relay send message.message.content must be text or a block array";
  }
  // The only field a well-formed caller tends to omit, and the one every
  // reader downstream keys off (`userTurnText`, `isQuerySend`).
  if (message.type === undefined) {
    message.type = "user";
  }
  if (message.type !== "user") {
    return "relay send message.type must be 'user'";
  }
  const { origin } = message;
  if (!isRecord(origin) || typeof origin.kind !== "string") {
    return "a session's send names who it is from: message.origin, like {kind:'peer',from:<its session>}";
  }
  if (origin.kind === "human") {
    return "a session's send never speaks as the person: name its own origin";
  }
  // Which words are the person's is the hub's to say, never a session's.
  message.personSaid = undefined;
  message.uuid ??= crypto.randomUUID();
};

/**
 * Each session's sends still pending (accepted, not yet read by it), keep-
 * alive pings aside, by uuid: a send that will start its next turn. Laid on
 * its board row as `queuedSends` (board.ts `asBoard`), so every screen
 * counts a session with one waiting as still working, not only the page that
 * holds its transcript. Seeded from the database as the hub starts; every
 * record's change passes `publishSend`, which keeps it (`note`, whether that
 * session's count moved).
 */
const pendingSends = (seed: SentMessageRow[]) => {
  const byInstance = new Map<string, Set<string>>();
  const note = (row: SentMessageRow): boolean => {
    if (isKeepAlive(row.body)) {
      return false;
    }
    const held = byInstance.get(row.instanceId);
    const was = held?.has(row.uuid) ?? false;
    const now = row.state === "pending";
    if (was === now) {
      return false;
    }
    if (now) {
      byInstance.set(row.instanceId, new Set([...(held ?? []), row.uuid]));
    } else if (held) {
      held.delete(row.uuid);
      if (held.size === 0) {
        byInstance.delete(row.instanceId);
      }
    }
    return true;
  };
  for (const row of seed) {
    note(row);
  }
  return {
    note,
    count: (instanceId: string): number =>
      byInstance.get(instanceId)?.size ?? 0,
  };
};

/** What a session's machine and item hold a send for ({@link workHoldOf}). */
interface WorkHolds {
  blocked: boolean;
  finishing: boolean;
  first: WorkHold | undefined;
  held: boolean;
  moving: boolean;
  paused: boolean;
}

/**
 * Why a send waits, as its sender and the log are told: a stored
 * {@link SendHold}; `stopping`, a stop given before it that has still to end
 * the session's process (`stopStands`), after which it goes to the next one;
 * `folder`, a folder that has to stand again, and `store`, its harness's
 * conversations, which have to read again (places-back.ts); or `offline`,
 * its machine away past its reconnecting window, however long; or
 * `continuing`, its session going on from a summary.
 * Those five are read off the stop, the session and the machine each time and
 * stored as {@link STORED_AS} says: a rollback hands a pending send to the
 * build before this one, which leaves out a whole row with a value it does not
 * know (db/undone-trial.ts), and only reads this column to say why a send
 * waited.
 */
export type SendWait =
  SendHold | "continuing" | "folder" | "offline" | "stopping" | "store";

/** How each {@link SendWait} no build before it knows is stored: as the hold those builds treat the same way. */
const STORED_AS = {
  continuing: "limit",
  folder: "behind",
  offline: "agent",
  stopping: "behind",
  store: "behind",
} as const satisfies Record<Exclude<SendWait, SendHold>, SendHold>;

/** `wait` as a send's record keeps it ({@link STORED_AS}). */
const storedHold = (wait: SendWait): SendHold =>
  wait === "continuing" ||
  wait === "folder" ||
  wait === "offline" ||
  wait === "stopping" ||
  wait === "store"
    ? STORED_AS[wait]
    : wait;

type WorkHold = Extract<
  SendHold,
  "paused" | "moving" | "finishing" | "held" | "recut" | "blocked"
>;

const NO_WORK_HOLD: WorkHolds = {
  blocked: false,
  finishing: false,
  first: undefined,
  held: false,
  moving: false,
  paused: false,
};

/** What an owed send starts its session again from (`handOwed`): never a failed start or process. */
const WOKEN_BY_OWED: ReadonlySet<string> = new Set([
  "sleeping",
  "stopping",
  "stopped",
]);

/** The hold a send is said to wait for, the rest in order behind it. */
const firstWorkHold = (holds: {
  blocked: boolean;
  finishing: boolean;
  held: boolean;
  moving: boolean;
  paused: boolean;
  recut: boolean;
}): WorkHold | undefined => {
  if (holds.paused) {
    return "paused";
  }
  if (holds.moving) {
    return "moving";
  }
  if (holds.blocked) {
    return "blocked";
  }
  if (holds.finishing) {
    return "finishing";
  }
  if (holds.recut) {
    return "recut";
  }
  return holds.held ? "held" : undefined;
};

export type SendsContext = Pick<
  ClosureContext,
  | "accountWords"
  | "advanceCompaction"
  | "artifacts"
  | "asksOfAway"
  | "askStands"
  | "atLimit"
  | "awaySends"
  | "board"
  | "credentialTurns"
  | "db"
  | "directs"
  | "endAhead"
  | "forgetPending"
  | "forkNoticeFor"
  | "hubAsks"
  | "hubStep"
  | "hubTurn"
  | "inputRefusal"
  | "itemEnded"
  | "keptAsleep"
  | "laws"
  | "leadRuns"
  | "lifetime"
  | "limitRefused"
  | "machineCalls"
  | "machineName"
  | "machinePause"
  | "machinePresence"
  | "moveAtMessage"
  | "movingAtMessage"
  | "nameFromLiveTurn"
  | "opensContinuation"
  | "notifications"
  | "openAsks"
  | "places"
  | "planChanges"
  | "pulses"
  | "push"
  | "reconnectingFor"
  | "registry"
  | "sayCompaction"
  | "sendRefusal"
  | "sessionName"
  | "silentWords"
  | "startHold"
  | "providerRetries"
  | "startModelMoves"
  | "startsTurnIn"
  | "stepUuids"
  | "stepWords"
  | "stopAwaited"
  | "stopCompaction"
  | "streams"
  | "takenUpBy"
  | "transcripts"
  | "turnInFlight"
  | "wakeForSend"
  | "wakesForSend"
  | "waitsForContinuation"
  | "watch"
  | "workItems"
>;

export const createSends = (ctx: SendsContext) => {
  /**
   * Sessions that have been handed work and have not answered it yet, kept here
   * rather than in a browser: a hand-off learnt by whichever tab happened to be
   * watching is invisible on every other device, and gone after a reload.
   */
  const handoffs = new WatchedMap<string, { from: string; at: number }>();

  /* ---- send records: the hub's one account of every send (SendRecord) ---- */

  /**
   * The last thing each session said that a screen draws a row for: its
   * newest main-loop assistant frame, or the newest send it read. A send that
   * fails without being stored is placed right after it. Seeded from the
   * stored transcript by a history read when the hub has heard nothing since
   * it started.
   */
  const anchors = new Map<string, string>();
  /**
   * Sends each session has read and not yet said anything about, each with
   * the anchor it had before it was read. An error that closes the turn before
   * the model says a word is that send's failure (rule b); anything the model
   * says, a clean close, or an interrupt clears them.
   */
  const unanswered = new Map<string, Map<string, string | undefined>>();
  /** Pending sends a transcript read is deciding, so none is decided twice. */
  const deciding = new Set<string>();
  /** Why each of those ends unless its read finds it read: its session ended for good meanwhile ({@link decidedNow}). */
  const endsDecided = new Map<
    string,
    { refusal?: StoredSendRefusal; why: string }
  >();
  /** Each of `sends` another read is deciding ends there, for `why`, unless it finds it read. */
  const endWhereDecided = (
    sends: SentMessageRow[],
    why: string,
    refusal: StoredSendRefusal | undefined
  ): void => {
    for (const { uuid } of sends) {
      if (deciding.has(uuid)) {
        endsDecided.set(uuid, { why, ...(refusal ? { refusal } : {}) });
      }
    }
  };
  /** `uuid` is decided no more: still pending, it ends if its session did meanwhile. `unread`, why its transcript told nothing. */
  const decidedNow = (uuid: string, unread?: string): void => {
    deciding.delete(uuid);
    const ended = endsDecided.get(uuid);
    endsDecided.delete(uuid);
    const now = ctx.db.sendRecord(uuid);
    if (ended && now?.state === "pending") {
      failSend(
        now,
        unread === undefined ? ended.why : awaySendWords.readUnknown(unread),
        ended.refusal
      );
    }
  };

  /** Each session's sends still pending, kept as their records change ({@link pendingSends}). */
  const sendsPending = pendingSends(ctx.db.pendingSends());

  /**
   * Whether the hub can take `row` back by itself, for the person who wrote
   * it: it holds it, and an answer's ask can be asked again (asks.ts
   * `takenBack`).
   */
  const takesBack = (row: SentMessageRow): boolean => {
    const { origin } = row.body;
    if (!(
      row.state === "pending" &&
      row.owedHeld &&
      !row.endedByStop &&
      origin &&
      byPerson(origin)
    )) {
      return false;
    }
    const answers = answeredAskOf(row);
    return answers === undefined || ctx.hubAsks.reopens(answers);
  };

  /** A record as it goes out: on the stream, and with a history read. */
  const toSendRecord = (row: SentMessageRow): SendRecord => ({
    ...wireRecord(row),
    ...(takesBack(row) ? { kept: true } : {}),
  });

  /** A record's latest state onto its session's stream: where every screen hears it. */
  const publishSend = (row: SentMessageRow): void => {
    const { origin } = row.body;
    if (origin && byPerson(origin)) {
      ctx.awaySends.moved(row);
    }
    if (
      row.state !== "pending" &&
      origin?.kind === "system" &&
      (origin.name === ARTIFACT_ORIGIN ||
        origin.name === ARTIFACT_ERRORS_ORIGIN)
    ) {
      const notice = parseArtifactNotice(
        transcriptUserText(row.body.message) ?? ""
      );
      if (notice) {
        ctx.artifacts.errorsSendMoved(notice.id, row);
      }
    }
    // A send coming or going from pending moves its session's board row.
    if (sendsPending.note(row)) {
      ctx.board.sessionsMoved([row.instanceId]);
    }
    if (isKeepAlive(row.body)) {
      ctx.streams.sequence(row.instanceId, {
        kind: "send",
        instanceId: row.instanceId,
        keepAlive: true,
        record: toSendRecord(row),
      });
      return;
    }
    ctx.transcripts.ingest(row.instanceId, {
      kind: "send",
      instanceId: row.instanceId,
      record: toSendRecord(row),
    });
  };

  /**
   * One change to a record: stored, then said. The only way a record moves.
   * A record a session was handed stays its session's.
   */
  const changeSend = (
    row: SentMessageRow,
    change: Parameters<DbShape["updateSend"]>[1]
  ): SentMessageRow => {
    const moved = ctx.db.updateSend(row.uuid, change) ?? row;
    publishSend(moved);
    // A send leaving `pending`, read or never to be: what a routine's run
    // waits on (routines.ts `sendLeft`).
    if (
      row.state === "pending" &&
      moved.state !== "pending" &&
      !isKeepAlive(moved.body)
    ) {
      ctx.leadRuns?.sendLeft(moved);
      // A wait on it while its machine holds it is answered
      // (machine-calls.ts `untilAnswered`, by its uuid).
      ctx.machineCalls.sentAnswered(moved.uuid);
      // Read, or never to be: what the cut turn had read waited for this.
      if (handsTurnBack(moved.body)) {
        settlePending(moved.instanceId, UNREAD.ended, "wait");
      }
    }
    return moved;
  };
  /**
   * Where a failed send goes: after the last thing the session said — or,
   * when that is this send itself (it read it, then failed on it), after
   * what came before it.
   */
  const anchorFor = (instanceId: string, uuid: string): string | undefined => {
    const last = anchors.get(instanceId);
    return last === uuid ? unanswered.get(instanceId)?.get(uuid) : last;
  };

  /**
   * A pending send read. `answering` is the harness's own read, which the
   * model's turn follows; a read found in a stored transcript follows no
   * turn, and stands where that transcript has it, never where the hub
   * learned of it (transcripts.ts `missed`).
   */
  const readSend = (
    row: SentMessageRow,
    answering: boolean
  ): SentMessageRow => {
    if (isKeepAlive(row.body)) {
      return changeSend(row, { state: "read", readAt: new Date() });
    }
    const { origin } = row.body;
    // A live process took it up: finished work it was sent to runs again,
    // but for the hub's filing turn and its word about an ask, which reopen
    // nothing.
    if (!(
      origin?.kind === "system" &&
      (origin.name === COMPACTION_ORIGIN || origin.name === ASK_TOLD_ORIGIN)
    )) {
      ctx.workItems.reopen(row.instanceId, row.acceptedAt);
    }
    if (answering) {
      const waiting = unanswered.get(row.instanceId) ?? new Map();
      waiting.set(row.uuid, anchors.get(row.instanceId));
      unanswered.set(row.instanceId, waiting);
    } else {
      // Ahead of the record, which waits behind the read.
      ctx.transcripts.missed(row.instanceId, row.uuid);
    }
    anchors.set(row.instanceId, row.uuid);
    return changeSend(row, { state: "read", readAt: new Date() });
  };

  /** A send that will never be read, and why (what refused it, when the hub did). Final. */
  const failSend = (
    row: SentMessageRow,
    reason: string,
    refusal?: StoredSendRefusal
  ): void => {
    const anchor = anchorFor(row.instanceId, row.uuid);
    unanswered.get(row.instanceId)?.delete(row.uuid);
    changeSend(row, {
      state: "failed",
      reason,
      refusal: refusal ?? null,
      anchor: anchor ?? null,
    });
    if (row.state === "pending") {
      tellSender(row, reason);
    }
    // A compaction's own step refused: the compaction ends now, stopped,
    // and what waited behind it goes (`stepEnded`).
    const plan = ctx.db.atLimit.compaction(row.instanceId);
    if (plan && ctx.stepUuids(plan).includes(row.uuid)) {
      soon(() => ctx.advanceCompaction(row.instanceId));
    }
  };

  /**
   * The person's words to Caw whose session `instanceId` was to go on from a
   * summary first, and won't (`why`): each stands failed there, whole, to
   * send again; those that asked for it (`riding`), which only its job held,
   * and those sent while it was under way.
   */
  const notCarried = (
    instanceId: string,
    why: string,
    riding?: Pick<ContinuationRow, "createdAt" | "request">
  ): void => {
    const reason = awaySendWords.notCarried(why);
    if (riding?.request.note) {
      const { attachments, images, note } = riding.request;
      const payload: SendPayload = {
        instanceId,
        ...(attachments?.length ? { attachments } : {}),
        ...(images?.length ? { images } : {}),
        message: {
          type: "user",
          uuid: crypto.randomUUID(),
          message: { role: "user", content: note },
          parent_tool_use_id: null,
          origin: { kind: "human" },
        },
      };
      publishSend(
        ctx.db.recordSend({
          uuid: payload.message.uuid,
          instanceId,
          acceptedAt: riding.createdAt,
          body: externalizeImages(sentFrame(payload)),
          mode: sendMode(payload),
          state: "failed",
          reason,
          anchor: anchors.get(instanceId) ?? null,
        })
      );
    }
    for (const send of ctx.db.owedSends({ instanceId })) {
      if (personsOwn(send) && ctx.db.takeOwedSend(send.uuid)) {
        failSend(send, reason);
      }
    }
  };

  /**
   * Another session's message that no process ever took up (a revive that
   * failed, a send the machine refused): that session hears why, the way it
   * hears a report. A screen reads the record itself; CawCo's own notices
   * tell nobody.
   */
  const tellSender = (row: SentMessageRow, reason: string): void => {
    const { origin } = row.body;
    const sender = origin?.kind === "peer" ? origin.fromSession : undefined;
    if (!sender || sender === row.instanceId) {
      return;
    }
    const [from, to] = [
      ctx.db.getInstancesByIds([sender])[0],
      ctx.db.getInstancesByIds([row.instanceId])[0],
    ];
    if (!(from && to)) {
      return;
    }
    const sent = deliverSend(
      sessionWord(
        from,
        undeliveredNotice(sessionLabel(to).tag, reason),
        { kind: "system", name: UNDELIVERED_ORIGIN },
        { shouldQuery: false }
      )
    );
    if (sent instanceof ElysiaStatus) {
      console.warn(
        `[sends] a session's undelivered notice was not sent: ${sent.response.detail}`
      );
    }
  };

  /**
   * Sessions whose turn in flight an interrupt cut: its end is the cut's, so
   * nothing is handed back for it and no rule answers it, on every harness.
   * OpenCode says so itself (`aborted`); a Claude turn cut by an interrupt
   * ends in an error result, which was handed back as a failed turn and
   * failed its item. Marked as the interrupt is sent, before that result
   * arrives. Only a turn under way is marked: an idle session's next turn
   * is its own. One the interrupt was sent ahead of is marked as it ends
   * ({@link interruptsAsked}).
   */
  const interruptedTurns = new Set<string>();

  /**
   * Sessions an interrupt or a stop was asked of with a turn under way or a
   * message on its way, until the next turn's end. That turn is
   * {@link interruptedTurns}' when its harness says it was cut (core
   * `wasInterrupted`): the message may be read only after the interrupt was
   * sent, and Claude Code's `init`, which each of its turns opens with, takes
   * away a mark made before. The harness's word alone is not enough: CawCo's
   * agent cuts turns of its own accord too (a hook that can no longer run,
   * rules not taken, a failure repeated), and what those had read fails.
   */
  const interruptsAsked = new Set<string>();

  /** Whether a message is on its way to the session, handed over and not read. */
  const messageOnItsWay = (instanceId: string): boolean =>
    ctx.db
      .sendsIn(instanceId, ["pending"])
      .some((send) => !(send.owedHeld || isQuietNote(send.body)));

  /**
   * The session's turn was cut into by an interrupt, so the error that closes
   * it is the cut, not a failure of what it had read. `hold`: the
   * interrupt holds its delegated work until its parent, its conversation or the
   * reader writes to it (work-items.ts `interrupted`); a pause's own cut
   * does not (`pauseBegan`). What was to carry on a turn CawCo cut before,
   * by a pause or a restart, is over with it: it was stopped since. A
   * carry-on past its account's limit is the at-limit controller's to end.
   */
  const noteInterrupt = (instanceId: string, hold = true): void => {
    withdrawWords(instanceId, [PAUSE_ORIGIN, RESTORE_ORIGIN]);
    // A compaction after a move ends at an interrupt of either of its turns.
    ctx.stopCompaction(instanceId);
    unanswered.delete(instanceId);
    const underWay =
      turnsWritten.has(instanceId) || ctx.pulses.get(instanceId)?.busy === true;
    if (underWay) {
      interruptedTurns.add(instanceId);
    }
    if (underWay || messageOnItsWay(instanceId)) {
      interruptsAsked.add(instanceId);
    }
    ctx.workItems.interrupted(instanceId, hold);
    // A turn its owner stopped is not one that waits on them: no push.
    ctx.push.interrupted(instanceId);
  };

  /** The hub's own words owed to the session under any of `names` (hub-words.ts). */
  const owedWords = (
    instanceId: string,
    names: readonly string[]
  ): SentMessageRow[] =>
    ctx.db
      .owedSends({ instanceId })
      .filter(
        ({ body: { origin } }) =>
          origin?.kind === "system" && names.includes(origin.name ?? "")
      );

  /** {@link owedWords} taken back: the session never hears them. */
  const withdrawWords = (
    instanceId: string,
    names: readonly string[]
  ): void => {
    for (const send of owedWords(instanceId, names)) {
      withdrawOwed(send);
    }
  };

  /**
   * Whether the session's turn in flight was stopped by anything but its
   * machine's pause: an interrupt of the person's, its parent's or the hub's.
   * A pause that is moved finds the turn it cut itself, its own word owed.
   */
  const stoppedInTurn = (instanceId: string): boolean =>
    interruptedTurns.has(instanceId) &&
    owedWords(instanceId, [PAUSE_ORIGIN]).length === 0;

  /**
   * The person stopped the session, by a Stop or an interrupt: its turn is
   * cut ({@link noteInterrupt}), and no turn of the hub's own starts it
   * until they write to it again (decide.ts `personStopped`), its carry-on
   * past its account's limit among them (at-limit.ts `personStopped`).
   */
  const stoppedByPerson = (instanceId: string): void => {
    noteInterrupt(instanceId);
    ctx.db.setPersonStopped(instanceId, Date.now());
    ctx.atLimit.personStopped(instanceId);
  };

  /**
   * Sessions whose open turn this launch is already written down for
   * ({@link DbShape.openTurn}): one write a turn, not one a frame. A launch's
   * `init` and a turn's `result` forget it.
   */
  const turnsWritten = new Set<string>();

  /** A turn of the session is under way: its frames, or its harness reading a send. */
  const turnUnderWay = (instanceId: string): void => {
    if (turnsWritten.has(instanceId)) {
      return;
    }
    turnsWritten.add(instanceId);
    // Its words and its work are its own: none of a turn before it that
    // ended with no result (its process gone inside it) carries over.
    ctx.turnInFlight.began(instanceId);
    ctx.db.openTurn(instanceId, Date.now());
    ctx.push.turnBegan(instanceId);
  };

  /**
   * Whether the sends a harness says it read are all CawCo's quiet notes (a
   * `system` send with `shouldQuery: false`, mode `note`): a session at
   * rest stores them and starts no turn (core `isQuietNote`).
   */
  const notesOnly = (ids: readonly string[]): boolean => {
    const rows = ctx.db.sendsFor([...ids]);
    return (
      rows.length === ids.length &&
      rows.length > 0 &&
      rows.every((row) => isQuietNote(row.body))
    );
  };

  /** The session's turn ended with its result: nothing of it is left to hand back. */
  const turnOver = (instanceId: string): void => {
    turnsWritten.delete(instanceId);
    ctx.db.closeTurn(instanceId);
  };

  /**
   * Which sends a session's stored transcript holds, and whether its harness
   * has taken each up: by send uuid, true for read, false for written down
   * and still waiting ({@link SessionMessage.queued}). Linked the way a history
   * read links them ({@link linkEntries}). `unread`, why in words, when the
   * machine did not answer or could not read it: it has said nothing either way.
   */
  const storedIn = (
    instanceId: string
  ): Effect.Effect<Map<string, boolean> | { unread: string }, unknown> =>
    // In the session's turn, after the read before it whatever became of
    // that one: its turn is taken now, and the read begins once the step
    // that asked for it is over, as what it decides reads that step's rows.
    settleReads.withLock(
      instanceId,
      Effect.yieldNow.pipe(
        Effect.andThen(Effect.suspend(() => settleRead(instanceId)))
      )
    );

  /**
   * Each session's settle reads, one at a time: a later send's state, which
   * {@link overtaken} reads, is decided by the read before it.
   */
  const settleReads = makeKeyedLock<string>();
  /** A session whose last settle read told nothing, `since` when: its next is asked no sooner than `until`. */
  const settleBackoff = new Map<
    string,
    { machineId: string; since: number; tries: number; until: number }
  >();
  /**
   * Each machine's settle-read turns ({@link SETTLE_READS_PER_MACHINE}),
   * made on its first read and kept, as the hub keeps its machines:
   * a turn given back goes straight to the read waiting longest.
   */
  const settleTurns = new Map<string, Semaphore.Semaphore>();

  /** `ask` in one of `machineId`'s settle-read turns: at once, or when one is given back. */
  const inSettleTurn = <A, E>(
    machineId: string,
    ask: Effect.Effect<A, E>
  ): Effect.Effect<A, E> =>
    Effect.suspend(() => {
      let turns = settleTurns.get(machineId);
      if (!turns) {
        turns = Semaphore.makeUnsafe(SETTLE_READS_PER_MACHINE);
        settleTurns.set(machineId, turns);
      }
      return turns.withPermit(ask);
    });

  /**
   * The stored transcript a settle read decides the session's pending sends
   * against: its newest {@link STORED_TAIL} entries, and windows before them
   * until they reach back past the oldest pending send's acceptance (less
   * {@link SETTLE_SKEW_MS}), for a send is stored only after it is handed.
   * A send the CLI absorbed mid-turn is stored where it was read, and the
   * turn can run on long after: 83 entries on in one session, which a tail
   * of 50 missed, so the send was owed again and the session read it twice.
   * Oldest first; a window the machine did not answer is the read's answer.
   */
  const settleWindows = async (
    row: InstanceRow & { sessionId: string }
  ): Promise<Bounded<CallAnswer<SessionMessage[]>>> => {
    const unread = ctx.db.sendsIn(row.id, ["pending"]);
    const since =
      unread.length > 0
        ? Math.min(...unread.map((send) => send.acceptedAt.getTime())) -
          SETTLE_SKEW_MS
        : Number.POSITIVE_INFINITY;
    const windows: SessionMessage[][] = [];
    // @limit measured: a page; the next page's cursor rides the answer. 50 is the rows one page returns
    let ask: WindowAsk = { end: "newest", limit: STORED_TAIL };
    for (;;) {
      const answer: Bounded<
        ControlAnswer<typeof CONTROL_READ_TRANSCRIPT_WINDOW>
      > = await ctx.machineCalls.readStoppable(
        row.machineId,
        CONTROL_READ_TRANSCRIPT_WINDOW,
        [row.sessionId, { dir: row.cwd || undefined, window: ask }],
        {
          caller: "the hub's settle of a session's sends",
          harness: row.harness,
          // The hub's own settle: the hub holds the read.
          signal: ctx.lifetime.signal,
        }
      );
      if (answer.kind !== "answered") {
        return answer;
      }
      // An answer that is no window (not its type) is no read of the store:
      // never taken as a transcript that holds none of the sends.
      if (!answer.value.ok) {
        return { kind: "answered", value: answer.value };
      }
      const read: TranscriptWindow = answer.value.result;
      const { entries, older } = read;
      windows.unshift(entries);
      const first = entries.find((entry) => entry.timestamp)?.timestamp;
      if (older === null || !first || Date.parse(first) < since) {
        return {
          kind: "answered",
          value: { ok: true, result: windows.flat() },
        };
      }
      // @limit measured: a page; the next page's cursor rides the answer. 300 is the rows one page returns
      ask = { before: older, limit: HISTORY_WINDOW };
    }
  };

  /**
   * One settle read of the session's transcript tail, asked once its backoff
   * is over and its machine has a turn for it. One its machine left
   * unanswered, or answered that it could not make, is logged with when it was
   * asked and how long it waited, and puts the session's next read off
   * ({@link SETTLE_READS}); one that read the transcript clears that.
   */
  const askSettle = Effect.fnUntraced(function* (
    row: InstanceRow & { sessionId: string }
  ): Effect.fn.Return<Bounded<CallAnswer<SessionMessage[]>>, unknown> {
    const kept = settleBackoff.get(row.id);
    // Reads that go on failing ask for the next at once, or at the machine's
    // next heartbeat: past two of those nobody did, and this one is a first.
    if (kept && Date.now() - kept.until > 2 * SETTLE_READS.firstMs) {
      settleBackoff.delete(row.id);
    }
    const backoff = settleBackoff.get(row.id);
    if (backoff && backoff.until > Date.now()) {
      yield* Effect.sleep(backoff.until - Date.now());
    }
    return yield* inSettleTurn(
      row.machineId,
      Effect.gen(function* () {
        const askedAt = Date.now();
        const answer = yield* Effect.tryPromise({
          try: () => settleWindows(row),
          catch: (error) => error,
        });
        if (answer.kind === "answered" && answer.value.ok) {
          settleBackoff.delete(row.id);
          return answer;
        }
        // The count lives on the session's entry, across its reads: a
        // backoff kept between reads, not a retry of this one.
        const tries = (backoff?.tries ?? 0) + 1;
        const ms = backoffWait(SETTLE_READS, tries);
        const until = Date.now() + ms;
        settleBackoff.set(row.id, {
          machineId: row.machineId,
          since: settleBackoff.get(row.id)?.since ?? askedAt,
          tries,
          until,
        });
        console.warn(
          `[hub] ${row.id}: settle read on ${ctx.machineName(row.machineId)} ${answer.kind === "answered" ? "could not be made" : "not answered"} (asked at ${askedAt}, waited ${Date.now() - askedAt} ms); its next is asked no sooner than ${until}, ${Math.round(ms / 1000)} s on`
        );
        return answer;
      })
    );
  });

  /** {@link storedIn}'s one read of the session, through {@link askSettle}. */
  const settleRead = Effect.fnUntraced(function* (
    instanceId: string
  ): Effect.fn.Return<Map<string, boolean> | { unread: string }, unknown> {
    const [row] = ctx.db.getInstancesByIds([instanceId]);
    if (!row?.sessionId) {
      return new Map<string, boolean>();
    }
    const answer = yield* askSettle({ ...row, sessionId: row.sessionId });
    switch (answer.kind) {
      case "unanswered":
        return { unread: ctx.silentWords(row.machineId, answer) };
      case "answered":
        if (!answer.value.ok) {
          return {
            unread: `${ctx.machineName(row.machineId)} could not read its transcript: ${answer.value.error ?? "it gave no reason"}`,
          };
        }
        break;
      default:
        throw unreachable(answer);
    }
    return storedOf(instanceId, answer.value.result);
  });

  /**
   * The sends a settle read's entries hold, read as the newest history page
   * is: linked, a send it took up read, and the session's anchor seeded when
   * the hub has heard nothing of it since it started — so a send this fails
   * goes after what the session last said, not at the conversation's start.
   */
  const storedOf = (
    instanceId: string,
    entries: SessionMessage[]
  ): Map<string, boolean> => {
    const { last } = linkEntries(instanceId, entries);
    if (last && !anchors.has(instanceId)) {
      anchors.set(instanceId, last);
    }
    const stored = new Map<string, boolean>();
    for (const entry of entries) {
      for (const uuid of entry.sends ?? []) {
        stored.set(uuid, !entry.queued);
      }
    }
    return stored;
  };

  /**
   * Whether a later send of the session has been taken up ahead of `send`.
   * Every harness takes up what it is sent in the order it was sent, so a
   * send overtaken like this was never handed to it. CawCo's quiet note is
   * never overtaken: sends steered into the running turn are read while it
   * waits for the next one.
   */
  const overtaken = (send: SentMessageRow): boolean =>
    !isQuietNote(send.body) &&
    ctx.db
      .sendsIn(send.instanceId, ["read"])
      .some((later) => later.acceptedAt.getTime() > send.acceptedAt.getTime());

  /**
   * What a session was sent and has not read, decided against its stored
   * transcript (rule c): whatever its harness has taken up is read — a
   * process can take up the notes it was holding as it stops, and say
   * nothing — and the rest as `unstored` says, failing for `why`. `only`
   * narrows the sends decided. One another read is already deciding is left
   * to it, which ends it as this one would have ("fail": {@link endsDecided}). `decided` hears that
   * this read decided every one.
   */
  const settlePending = (
    instanceId: string,
    why: string,
    unstored: Unstored,
    only: (send: SentMessageRow) => boolean = () => true,
    decided: () => void = () => undefined,
    /** What a failed send offers back, beside `why`. */
    refusal?: StoredSendRefusal
  ): void => {
    // A turn that is over answers nothing it read; one a live process is
    // still running may yet.
    if (unstored === "fail") {
      unanswered.delete(instanceId);
    }
    // A send still owed never reached a machine, so no machine lost it; only
    // an end ("fail") ends it, and nothing owes it twice. One held again as
    // its machine fell silent may have ({@link heldAgain}): it is decided.
    const all = ctx.db
      .sendsIn(instanceId, ["pending"])
      .filter(
        (send) => unstored === "fail" || !send.owedHeld || heldAgain(send)
      )
      .filter(only);
    const sends = all.filter((send) => !deciding.has(send.uuid));
    const whole = sends.length === all.length;
    if (unstored === "fail") {
      endWhereDecided(all, why, refusal);
    }
    if (sends.length === 0) {
      if (whole) {
        decided();
      }
      return;
    }
    for (const send of sends) {
      deciding.add(send.uuid);
    }
    let unread: string | undefined;
    // The callers are frame handlers that do not wait on a machine round trip.
    ctx.lifetime.fork(
      "pending sends",
      Effect.gen(function* () {
        const answer = yield* storedIn(instanceId);
        const read = readOrUnread(instanceId, answer, sends.length, why);
        ({ unread } = read);
        // `unheld` is decided only on a read the machine answered: asked
        // again at its next heartbeat.
        if (read.unread && unstored === "unheld") {
          return;
        }
        for (const send of sends) {
          settleSend(send, read, unstored, refusal);
        }
        if (whole) {
          decided();
        }
      }).pipe(
        Effect.ensuring(
          Effect.sync(() => {
            for (const send of sends) {
              decidedNow(send.uuid, unread);
            }
          })
        ),
        // What is owed goes now to a process up or starting, or wakes an
        // asleep session for it: these, and what waited behind them
        // ({@link waitsWord}). One whose read told nothing asks for its next
        // here, which waits its backoff out ({@link askSettle}); a read that
        // broke asks for none.
        Effect.andThen(
          Effect.sync(() => {
            if (unstored !== "fail") {
              releaseOwed({ instanceId });
            }
          })
        )
      )
    );
  };

  /**
   * What {@link settlePending} settles `count` sends against: the transcript
   * read, or (unread) none, said in the log, a failed send's reason saying
   * its read is not known (`fail`: never runs again; `owe`: owed to the next
   * process, as one that took none, but for the person's own, which waits for
   * a read: {@link readUnknown}).
   */
  const readOrUnread = (
    instanceId: string,
    answer: Map<string, boolean> | { unread: string },
    count: number,
    why: string
  ): SettledAgainst => {
    if (!("unread" in answer)) {
      return { said: why, stored: answer };
    }
    console.warn(
      `[hub] ${instanceId}: its transcript could not be read to settle ${count} send(s) it never said it read: ${answer.unread}`
    );
    return {
      said: `${why} Whether it read it is not known: ${answer.unread}.`,
      stored: new Map(),
      unread: answer.unread,
    };
  };

  /**
   * What the person sent and the session's process may have had, its
   * transcript telling nothing (`unread`, why): never handed over a second
   * time on a guess. It is held here with its hand-off standing
   * ({@link heldAgain}), so it goes, or is read, by the first read that
   * answers; past {@link READ_UNKNOWN_MS} of none it ends, saying so. Never
   * while its machine is away: it waits for that as any other, and the count
   * begins again with the return ({@link handAgain}, ahead of its last step).
   */
  const readUnknown = (send: SentMessageRow, unread: string): void => {
    const reads = settleBackoff.get(send.instanceId);
    if (
      reads &&
      ctx.machinePresence(reads.machineId).kind === "connected" &&
      Date.now() - reads.since >= READ_UNKNOWN_MS
    ) {
      failSend(send, awaySendWords.readUnknown(unread));
    } else if (!send.owedHeld && ctx.db.oweUnheard(send.uuid)) {
      publishSend(keepHold(ctx.db.sendRecord(send.uuid) ?? send));
    }
  };

  /** Whether the hub's word that hands the session a cut turn back (cut-turns.ts `handTurnBack`) is still on its way to it. */
  const handBackComing = (instanceId: string): boolean =>
    ctx.db
      .sendsIn(instanceId, ["pending"])
      .some((send) => handsTurnBack(send.body));

  /**
   * A send its session's stored transcript holds, taken up: read, with no
   * turn to follow. One whose turn was cut and is on its way back waits for
   * that: it reads as read once its turn goes on ({@link changeSend}).
   */
  const readStored = (row: SentMessageRow): SentMessageRow =>
    row.state === "pending" && handBackComing(row.instanceId)
      ? row
      : readSend(row, false);

  /** One send {@link settlePending} decides, against what the read's `stored` says was taken up. */
  const settleSend = (
    send: SentMessageRow,
    { said: why, stored, unread }: SettledAgainst,
    unstored: Unstored,
    refusal?: StoredSendRefusal
  ): void => {
    // Read meanwhile, or thrown away with its session: that stands.
    const now = ctx.db.sendRecord(send.uuid);
    if (now?.state !== "pending") {
      return;
    }
    const taken = stored.get(now.uuid);
    if (taken) {
      if (unstored === "fail") {
        readSend(now, false);
      } else {
        readStored(now);
      }
      return;
    }
    if (unstored === "fail") {
      failSend(now, why, refusal);
      return;
    }
    const lost =
      unstored === "owe" ||
      (unstored === "unheld" &&
        taken === undefined &&
        !(now.held && !overtaken(now)));
    if (lost) {
      oweOrEnd(now, why, unread);
    }
  };

  /** A send its process is gone without taking, as far as its transcript says (`unread`, why that said nothing): owed to the next one, or ended where none is to have it. */
  const oweOrEnd = (
    now: SentMessageRow,
    why: string,
    unread: string | undefined
  ): void => {
    // A stop given after it ends it: no later process is owed it.
    if (now.endedByStop) {
      failSend(
        now,
        unread === undefined
          ? UNREAD.stopped
          : awaySendWords.readUnknown(unread)
      );
      return;
    }
    if (unread !== undefined && personsOwn(now) && now.delivery) {
      readUnknown(now, unread);
      return;
    }
    // A keep-alive ping is kept for no process but the one it was for, and
    // nothing starts a session to warm its cache: it did not go.
    if (!ctx.db.oweAgain(now.uuid)) {
      failSend(now, why);
      return;
    }
    console.log(
      `[hub] send ${now.uuid} to ${now.instanceId} owed again: ${why}`
    );
    publishSend(ctx.db.sendRecord(now.uuid) ?? now);
  };

  /**
   * What a session was handed and never read, owed to its next process: its
   * process went away and the session runs again, filed asleep or restored.
   * Taken up first is read.
   */
  const oweUnread = (instanceId: string, why: string): void =>
    settlePending(instanceId, why, "owe");

  /**
   * A session's process went away and nobody ended the session ({@link
   * forgetPending} for the rest). When the session runs again
   * (`runsAgain`: it has a conversation to come back on), what it was sent and never read is owed to
   * its next process; otherwise nothing can read it, and it fails for `why`.
   */
  const losePending = (
    instanceId: string,
    runsAgain: boolean,
    why: string = UNREAD.ended
  ): void => {
    ctx.forgetPending(instanceId, why, false, runsAgain ? "all" : "none");
    if (runsAgain) {
      oweUnread(instanceId, why);
    }
  };

  /**
   * THE RULE BETWEEN A STOP AND A SEND: a stop ends what was sent before it
   * was given, and nothing sent after, however late its machine hears or
   * confirms it. The hub takes both, so the order is the one it took them
   * in, kept on each send (`sent_messages.ended_by_stop`), read by no clock
   * and by no machine's word. `store` files the stop. What is pending then is
   * marked first, so a hub that ends between the two leaves no stop that ends
   * nothing; what the hub itself still holds was never handed to a process,
   * and fails now. What its machine has, or may have ({@link heldAgain}), is
   * decided once its process is gone,
   * as the stop may cut its turn into reading it ({@link stopOver}). A stop
   * is given once: asked of its machine again, or later, once the session's
   * delegates have ended (tree-stops.ts), it marks nothing more. The hub's
   * words that were to carry on a turn it had cut end with it too
   * ({@link CUT_TURN_ORIGINS}), kept at rest or not: withdrawn, as nobody sent
   * them.
   */
  const stopGiven = (
    instanceIds: readonly string[],
    store: () => void
  ): void => {
    const kept = instanceIds.flatMap(endedNow);
    store();
    for (const send of kept) {
      failSend(send, UNREAD.stopped);
    }
  };

  /** A session's part of {@link stopGiven}: its sends marked. Those the hub itself holds, to fail once the stop is filed. */
  const endedNow = (instanceId: string): SentMessageRow[] => {
    const [row] = ctx.db.getInstancesByIds([instanceId]);
    // Stopped as it was continued in another session, which what it is owed
    // goes to ({@link moveOwedSend}).
    const goesOn = !!row?.continuedInto;
    if (!goesOn) {
      withdrawWords(instanceId, CUT_TURN_ORIGINS);
    }
    return ctx.db.sendsIn(instanceId, ["pending"]).flatMap((send) => {
      if ((goesOn && send.owedHeld) || keptAtRest(send)) {
        return [];
      }
      const marked = ctx.db.updateSend(send.uuid, { endedByStop: true });
      return marked?.owedHeld && !heldAgain(marked) ? [marked] : [];
    });
  };

  /**
   * Whether a stop given to the session has still to end its process: its
   * end is not asked yet, as delegates under it end first (tree-stops.ts), or
   * its machine has not confirmed it. What is sent meanwhile waits at the
   * hub: handed to that process, the stop would end it too.
   */
  const stopStands = (instanceId: string): boolean => {
    if (ctx.stopAwaited(instanceId)) {
      return true;
    }
    const owned = ctx.db.ownedInstance(instanceId);
    return !!owned?.endIntent && !owned.endConfirmedAt;
  };

  /**
   * The process a stop was given for is gone with no stop standing: a start
   * replaced it before its machine confirmed the stop, or the hub ended
   * between that confirmation and this. What the stop marked and nothing has
   * settled is decided now. The confirmation itself settles it through
   * `forgetPending`.
   */
  const stopOver = (instanceId: string): void => {
    if (
      !stopStands(instanceId) &&
      ctx.db.sendsIn(instanceId, ["pending"]).some((send) => send.endedByStop)
    ) {
      settlePending(
        instanceId,
        UNREAD.stopped,
        "fail",
        (send) => send.endedByStop
      );
    }
  };

  /**
   * Whether an owed send is kept for its session at rest: its sender may not
   * start a turn in a stopped session (server.ts `startsTurnIn`). It never
   * reached a process, so no process's end and no stop ends it. It waits for
   * a person or its parent.
   */
  const keptAtRest = (send: SentMessageRow): boolean => {
    const { body } = send;
    const [row] = ctx.db.getInstancesByIds([send.instanceId]);
    return (
      !!(send.owedHeld && row && body.origin) &&
      !ctx.startsTurnIn(
        { ...row, status: "stopped" },
        { origin: body.origin, shouldQuery: body.shouldQuery }
      )
    );
  };

  /**
   * What a session whose process ended was sent and has not read, but what is
   * kept for it at rest ({@link keptAtRest}): all of it fails for `why` as the
   * session never runs again (`keep` none); ended by a stop (`newer`), only
   * what that stop ends fails, and the rest is owed to its next process.
   */
  const settleEnded = (
    instanceId: string,
    why: string,
    keep: "none" | "newer",
    refusal?: StoredSendRefusal
  ): void =>
    failAndOwe(
      instanceId,
      why,
      (send) => !keptAtRest(send) && (keep === "none" || send.endedByStop),
      refusal
    );

  /** What a session was sent and has not read: the sends `ends` names fail for `why`, and the rest is owed to its next process. */
  const failAndOwe = (
    instanceId: string,
    why: string,
    ends: (send: SentMessageRow) => boolean,
    refusal?: StoredSendRefusal
  ): void => {
    settlePending(instanceId, why, "fail", ends, undefined, refusal);
    settlePending(instanceId, why, "owe", (send) => !ends(send));
  };

  /**
   * THE RULE FOR A SESSION FILED FAILED: its start was refused, or its process
   * failed, and nothing starts it again but a new word to it ({@link
   * releaseOwed}). So what it was sent that asked it for a turn fails now,
   * saying why, and its sender hears it: kept, it would wait beside a session
   * nothing starts, drawn as on its way. What only rides with a turn (server.ts
   * `startsTurnIn`) stays owed for the next one.
   */
  const failWithSession = (instanceId: string, why: string): void => {
    ctx.forgetPending(instanceId, why, false, "all");
    const [row] = ctx.db.getInstancesByIds([instanceId]);
    failAndOwe(
      instanceId,
      why,
      ({ body: { origin, shouldQuery } }) =>
        !row ||
        ctx.startsTurnIn(row, {
          origin: origin ?? { kind: "human" },
          shouldQuery,
        })
    );
  };

  /** Sends handed back by their machine, decided together per session ({@link takeBack}). */
  const handedBack = new Map<string, SendPayload[]>();

  /** Whether a pending send's current hand-off is the one `send` was given. */
  const currentHandOff = (instanceId: string, send: SendPayload): boolean => {
    const record = ctx.db.sendRecord(send.message.uuid);
    return (
      record?.instanceId === instanceId &&
      record.state === "pending" &&
      !record.owedHeld &&
      (record.delivery ?? undefined) === send.delivery
    );
  };

  /**
   * One send handed back, decided ({@link takeBack}): read when the session's
   * transcript shows it taken up, owed otherwise. Owed, it is handed again
   * from the envelope its record kept as it was last handed (`envelope`,
   * before {@link presenced}), never from what the machine returned: that
   * copy carries the reminder and the person's presence already folded into
   * its words, and handed again it would carry the presence twice. The time
   * it was handed over when it is owed; infinity when it is not.
   */
  const holdBack = (
    instanceId: string,
    one: SendPayload,
    stored: Map<string, boolean> | { unread: string }
  ): number => {
    const { uuid } = one.message;
    if (!currentHandOff(instanceId, one)) {
      return Number.POSITIVE_INFINITY;
    }
    const now = ctx.db.sendRecord(uuid);
    if (!now) {
      return Number.POSITIVE_INFINITY;
    }
    // Unread: the machine handed it back whole, its own word that no
    // process took it, so it is owed as one the transcript does not hold.
    if (!("unread" in stored) && stored.get(uuid)) {
      readSend(now, false);
      return Number.POSITIVE_INFINITY;
    }
    // Handed back as a start replaced the process a stop was given for: that
    // stop ends it, and the start's process never reads it.
    if (now.endedByStop) {
      failSend(now, UNREAD.stopped);
      return Number.POSITIVE_INFINITY;
    }
    // A record that kept no envelope (a keep-alive ping, which nothing
    // hands on) has nothing to hand again: it did not go.
    if (!ctx.db.oweAgain(uuid)) {
      failSend(now, UNREAD.lost);
      return Number.POSITIVE_INFINITY;
    }
    console.log(
      `[hub] send ${uuid} to ${instanceId} came back: no process took it; owed to the session's next process`
    );
    publishSend(ctx.db.sendRecord(uuid) ?? now);
    return now.acceptedAt.getTime();
  };

  /**
   * A send its machine hands back whole (core frames.ts `HeldSendFrame`): no process
   * took it — it found none, or the one it was handed to went away. The
   * hand-off it names must be its current one: a later hand-off overtook any
   * other, and owing that again would hand it twice. Once per session, what
   * its transcript shows taken up is read, and the rest is owed to the
   * session's next process ({@link releaseOwed}), as it was last handed
   * ({@link holdBack}): at once
   * when a process event came after the hand-off, else when the next one
   * comes (machine-calls.ts `waitingForProcess`).
   */
  const takeBack = (
    machineId: string,
    instanceId: string,
    send: SendPayload
  ): void => {
    if (!currentHandOff(instanceId, send)) {
      console.log(
        `[hub] send ${send.message.uuid} to ${instanceId} came back from ${machineId} after it was settled or handed on again: left as it is`
      );
      return;
    }
    const batch = handedBack.get(instanceId);
    if (batch) {
      batch.push(send);
      return;
    }
    handedBack.set(instanceId, [send]);
    // The batch is read once the step that handed this back is over, with
    // whatever else that step handed back.
    ctx.lifetime.fork(
      "sends handed back",
      Effect.gen(function* () {
        yield* Effect.yieldNow;
        const back = handedBack.get(instanceId) ?? [];
        handedBack.delete(instanceId);
        const stored = yield* storedIn(instanceId);
        // The earliest hand-off among them: a process event since then is
        // a process that may take them (machine-calls.ts `processAt`).
        let handedAt = Number.POSITIVE_INFINITY;
        for (const one of back) {
          handedAt = Math.min(handedAt, holdBack(instanceId, one, stored));
        }
        if ((ctx.machineCalls.processAt.get(instanceId) ?? 0) > handedAt) {
          releaseOwed({ instanceId });
        } else if (Number.isFinite(handedAt)) {
          ctx.machineCalls.waitingForProcess.add(instanceId);
        }
      })
    );
  };

  /**
   * Sessions whose process outlived an agent restart, from the replacement's
   * register until what they were sent before it is decided: which machine
   * holds them, when it registered, and whether their harness has said what
   * it holds. Opencode's transcript is all it holds — it stores every send
   * the moment it is handed one — so it has said so at once; Claude's CLI
   * holds sends in a queue of its own, which it names when the agent takes
   * it over ({@link MESSAGES_HELD} with `whole`).
   */
  const inCustody = new Map<
    string,
    { machineId: string; since: number; told: boolean }
  >();

  /**
   * An outlived session's sends from before its agent restarted, decided
   * once its harness has said what it holds (rule: a send is read or failed,
   * never pending for good): read if taken up, waiting if held, and
   * otherwise it never reached the session. A machine that could not be
   * asked is asked again at its next heartbeat.
   */
  const decideCustody = (instanceId: string): void => {
    const held = inCustody.get(instanceId);
    if (!held?.told) {
      return;
    }
    settlePending(
      instanceId,
      UNREAD.lost,
      "unheld",
      (send) => send.acceptedAt.getTime() < held.since,
      () => {
        if (inCustody.get(instanceId) === held) {
          inCustody.delete(instanceId);
        }
      }
    );
    // What waited for its harness's word goes on it ({@link waitsWord}).
    releaseOwed({ instanceId });
  };

  /** A pending send the hub still holds (owed), cancelled at once; false for one its machine has. */
  const withdrawOwed = (row: SentMessageRow): boolean => {
    if (!(row.owedHeld && ctx.db.takeOwedSend(row.uuid))) {
      return false;
    }
    changeSend(row, { state: "cancelled" });
    return true;
  };

  /** A withdrawal its machine left unanswered, in a sentence. */
  const withdrawalUnanswered = (machineId: string, reply: Unanswered) =>
    reply.reason === "dead"
      ? commandAwayWords(machineId)
      : `Withdrawal got no answer: ${ctx.silentWords(machineId, reply)}.`;

  /**
   * A pending send its machine has, withdrawn from the harness, whose atomic
   * answer decides the race with its read: its record as it stands then, and
   * "started" when the session took it first.
   */
  const withdrawnThere = async (
    row: SentMessageRow,
    machineId: string
  ): Promise<{ came: "started" | "withdrawn"; now?: SentMessageRow }> => {
    const reply = await ctx.machineCalls.callAgent(
      machineId,
      "withdrawSend",
      [row.uuid],
      undefined,
      row.instanceId
    );
    switch (reply.kind) {
      case "unanswered":
        throw new Error(withdrawalUnanswered(machineId, reply));
      case "answered":
        if (!reply.value.ok) {
          throw new Error(reply.value.error ?? "Withdrawal failed.");
        }
        break;
      default:
        throw unreachable(reply);
    }
    const now = ctx.db.sendRecord(row.uuid);
    if (now?.state === "cancelled" || reply.value.result === "withdrawn") {
      return { came: "withdrawn", now };
    }
    if (now?.state === "pending") {
      readSend(now, true);
    }
    return { came: "started", now };
  };

  /**
   * Takes back a pending send before its session reads it: one the hub still
   * holds (owed) is cancelled here, never having reached the machine; one the
   * harness holds is withdrawn there ({@link withdrawnThere}).
   */
  const withdrawPending = async (
    row: SentMessageRow,
    machineId: string
  ): Promise<"withdrawn" | "started"> => {
    if (withdrawOwed(row)) {
      return "withdrawn";
    }
    const { came, now } = await withdrawnThere(row, machineId);
    if (came === "withdrawn" && now?.state === "pending") {
      changeSend(now, { state: "cancelled" });
    }
    return came;
  };

  /**
   * A pending send back at the hub, owed as before it went, for its caller to
   * cancel in the step that sends what stands in its place
   * ({@link withdrawOwed}): false when its session has read it.
   */
  const oweBack = async (
    row: SentMessageRow,
    machineId: string
  ): Promise<boolean> =>
    row.owedHeld ||
    ((await withdrawnThere(row, machineId)).came === "withdrawn" &&
      ctx.db.oweAgain(row.uuid));

  /**
   * A delegate called finish_item, which ends its turn (work-items.ts
   * `lastTurn`): each send it was handed and has not read, from one the
   * item's finishing hold keeps (work-items.ts `finishingFor`), is withdrawn
   * from its harness and owed again at the hub, kept there until that turn
   * is over. Claude's CLI holds a send handed mid-turn in a queue it drains
   * after the tool call under way: one handed as the model called
   * finish_item joined the turn after the call's answer and was read after
   * the item ended, which reopens nothing (work-items.ts `reopen`), and the
   * turn ended on it. The CLI's withdrawal is atomic with its read, so one
   * read first ("started") reached the model before it called finish_item,
   * and stands. A harness that queues no sends stores a send as it is
   * handed it, and takes no withdrawal. A withdrawal its machine leaves unanswered leaves
   * the send as it was. Never throws.
   */
  const reclaimUnread = async (instanceId: string): Promise<void> => {
    const [row] = ctx.db.getInstancesByIds([instanceId]);
    if (!traitsOf(row?.harness).queuesSends) {
      return;
    }
    const unread = ctx.db.sendsIn(instanceId, ["pending"]).filter((send) => {
      const { origin } = send.body;
      return (
        !(send.owedHeld || isKeepAlive(send.body)) &&
        !!origin &&
        ctx.workItems.finishingFor(instanceId, origin)
      );
    });
    const takeBackOne = async (send: SentMessageRow): Promise<void> => {
      const reply = await ctx.machineCalls.callAgent(
        row.machineId,
        "withdrawSend",
        [send.uuid],
        undefined,
        instanceId
      );
      if (
        reply.kind === "answered" &&
        reply.value.ok &&
        reply.value.result === "withdrawn" &&
        ctx.db.oweAgain(send.uuid)
      ) {
        console.log(
          `[hub] send ${send.uuid} to ${instanceId} taken back as it called finish_item: it goes as its next turn`
        );
        publishSend(ctx.db.sendRecord(send.uuid) ?? send);
      }
    };
    await Promise.all(unread.map(takeBackOne));
  };

  /** A retry or queued edit has superseded a send the harness no longer holds. */
  const replaceSend = (replaced: string, by: string): void => {
    const row = ctx.db.sendRecord(replaced);
    if (row?.state === "failed" || row?.state === "cancelled") {
      changeSend(row, { state: "replaced", replacedBy: by });
    }
  };

  /**
   * A harness's word about its sends (`SendSignal`): held, stored under an
   * id, read, or refused. Read ones are read in the order named; one named by
   * an id this hub has no record under was never a send — typed in the
   * harness, or its own. A send read overtakes every pending send accepted
   * before it ({@link overtaken}): those are decided against the transcript
   * at once, and any it does not hold never reached the session.
   */
  const takeSendSignal = (instanceId: string, signal: SendSignal): void => {
    if (signal.kind === "rejected") {
      const row = ctx.db.sendRecord(signal.uuid);
      if (row?.state === "pending" || row?.state === "read") {
        if (isKeepAlive(row.body)) {
          ctx.db.updateKeepAlive(instanceId, { keepAliveTurn: null });
        }
        rejectSend(row, signal.error);
      }
      return;
    }
    if (signal.kind === "held") {
      takeHeld(instanceId, signal);
      return;
    }
    for (const [uuid, harnessId] of Object.entries(signal.storedAs)) {
      ctx.db.linkSend(uuid, harnessId);
    }
    if (signal.kind === "read") {
      takeRead(instanceId, signal.read);
    }
  };

  /**
   * A send handed over again that its machine says the session took already
   * (agent taken-sends.ts): no turn started on it, so it is read with none to
   * follow. `cut`: the process that took it is gone, so it is read only when
   * the conversation the session goes on in has it, and fails otherwise,
   * saying so. One settled meanwhile stands.
   */
  const takeTaken = (instanceId: string, uuid: string, cut: boolean): void => {
    const row = ctx.db.sendRecord(uuid);
    if (row?.instanceId !== instanceId || row.state !== "pending") {
      return;
    }
    if (cut) {
      settlePending(
        instanceId,
        UNREAD.cut,
        "fail",
        (send) => send.uuid === uuid
      );
      return;
    }
    console.log(
      `[hub] send ${uuid} to ${instanceId} read: its session took it already`
    );
    readSend(row, false);
  };

  /**
   * A send its harness refused, failed after what the session last said —
   * which, when the hub has heard nothing of the session since it started,
   * a transcript read tells first ({@link storedIn}).
   */
  const rejectSend = (row: SentMessageRow, reason: string): void => {
    if (anchors.has(row.instanceId)) {
      failSend(row, reason);
      return;
    }
    ctx.lifetime.fork(
      "failed send",
      Effect.gen(function* () {
        yield* storedIn(row.instanceId);
        const now = ctx.db.sendRecord(row.uuid);
        if (now?.state === "pending" || now?.state === "read") {
          failSend(now, reason);
        }
      })
    );
  };

  /** The words of the sends session `instanceId`'s harness holds unread, by the ids it has them under, to the agent that took its process over (core `SendPayload.heldAs`). */
  const wordsBack = (instanceId: string, unread: string[]): void => {
    const [session] = ctx.db.getInstancesByIds([instanceId]);
    const agent = session && ctx.registry.agent(session.machineId);
    if (!agent) {
      return;
    }
    for (const row of ctx.db.sendsFor(unread)) {
      const kept = row.envelope && keptSend(row.envelope);
      if (!kept || row.instanceId !== instanceId || row.state !== "pending") {
        continue;
      }
      const envelope = presenced(kept);
      const heldAs = unread.find((id) => id === row.harnessId) ?? row.uuid;
      ctx.machineCalls.sendToMachine(agent, {
        ...envelope,
        payload: { ...envelope.payload, heldAs },
      });
    }
  };

  /**
   * Sends the harness says it holds: they wait for their read through an
   * agent restart. Said `whole`, by an agent taking the process over, it
   * decides the session's custody ({@link decideCustody}). The words of those
   * it names `unread` go to that agent, which has none of them (core
   * `SendPayload.heldAs`).
   */
  const takeHeld = (
    instanceId: string,
    { held, unread, whole }: SendSignal & { kind: "held" }
  ): void => {
    wordsBack(instanceId, unread);
    for (const row of ctx.db.sendsFor(held)) {
      if (row.instanceId === instanceId && row.state === "pending") {
        // Held again here as its machine fell silent, and that machine had
        // it after all: the process has it, and nothing hands it twice.
        const ours = ctx.db.takeOwedSend(row.uuid);
        const now = ctx.db.updateSend(row.uuid, { held: true });
        if (ours && now) {
          publishSend(now);
        }
      }
    }
    const taken = inCustody.get(instanceId);
    if (whole && taken) {
      taken.told = true;
      decideCustody(instanceId);
    }
  };

  /**
   * Whether `row` was taken back at the hub after its machine, fallen silent,
   * had been handed it ({@link holdUnheard}): one its session read all the
   * same is read, never drawn as gone. One read before, whose failed row the
   * person removed, stays removed.
   */
  const hadAlready = (row: SentMessageRow): boolean =>
    row.state === "cancelled" &&
    row.delivery !== null &&
    row.readAt === null &&
    !row.replacedBy;

  /**
   * Sends the harness has read, read in the order named; then every pending
   * send accepted before the latest of them is overtaken
   * ({@link overtaken}), and decided against the transcript at once.
   */
  const takeRead = (instanceId: string, ids: string[]): void => {
    const order = (row: SentMessageRow): number => {
      const at = ids.indexOf(row.uuid);
      return at >= 0 ? at : ids.indexOf(row.harnessId ?? "");
    };
    const read = ctx.db
      .sendsFor(ids)
      .filter(
        (row) =>
          row.instanceId === instanceId &&
          (row.state === "pending" || hadAlready(row))
      )
      .sort((a, b) => order(a) - order(b));
    for (const row of read) {
      if (!isKeepAlive(row.body)) {
        ctx.db.updateKeepAlive(instanceId, { keepAliveTurn: null });
      }
      readSend(row, true);
    }
    const latest = Math.max(...read.map((row) => row.acceptedAt.getTime()));
    if (Number.isFinite(latest)) {
      settlePending(
        instanceId,
        UNREAD.lost,
        "unheld",
        (send) => send.acceptedAt.getTime() < latest && !isQuietNote(send.body)
      );
    }
  };

  /**
   * What the session's own turn says about the sends it read. The model's
   * first words answer them, and are where the next failure goes; an error
   * that closes the turn before any is theirs (rule b): they fail with it,
   * and the result frame says which, so it draws no line of its own.
   */
  const observeTurn = (
    instanceId: string,
    frame: FramePayload & { kind: "frame" }
  ): void => {
    const neutral = frame.message;
    if (
      neutral.type === "result" &&
      !frame.keepAlive &&
      interruptsAsked.delete(instanceId) &&
      wasInterrupted(neutral)
    ) {
      interruptedTurns.add(instanceId);
    }
    // A turn its account's limit refused fails nothing it read: the session
    // reads it when it goes on — carried on at the reset or on another
    // account, or from a summary that carries its last turns verbatim. Nor
    // does one its credential ended that the hub sends again or carries on
    // elsewhere ({@link credentialTurns}), nor a first turn its provider
    // refused on a model the hub chose, which answers it on the hub's next
    // pick (start-model-moves.ts), nor a work item's turn its provider failed
    // on its own side, which carries on later (provider-retries.ts).
    if (
      limitRefusesTurn(instanceId, neutral) ||
      ctx.credentialTurns.has(instanceId) ||
      ctx.startModelMoves.moving(instanceId) ||
      ctx.providerRetries.faults(instanceId, neutral)
    ) {
      unanswered.delete(instanceId);
      return;
    }
    if (neutral.type === "assistant" && !neutral.parent_tool_use_id) {
      observeAnswer(instanceId, neutral);
      return;
    }
    if (neutral.type !== "result") {
      return;
    }
    const waiting = unanswered.get(instanceId);
    // An interrupt's cut fails nothing its turn read, a message read only
    // after the interrupt was sent included.
    if (
      !(neutral.is_error && waiting?.size) ||
      interruptedTurns.has(instanceId)
    ) {
      unanswered.delete(instanceId);
      return;
    }
    neutral.failedSends = failWaiting(
      instanceId,
      waiting,
      neutral.errors?.length
        ? neutral.errors.join("\n")
        : neutral.result || `Harness error (${neutral.subtype}).`,
      neutral.credentialRefused ? signedOutOf(instanceId) : undefined
    );
  };

  /**
   * The model's own message, answering what its turn read. An error the
   * harness wrote in the model's place answers nothing: what it had just
   * read failed, in its words, which its rows carry.
   */
  const observeAnswer = (
    instanceId: string,
    neutral: Extract<
      (FramePayload & { kind: "frame" })["message"],
      { type: "assistant" }
    >
  ): void => {
    // Said in a turn a rewind took away: no screen draws a row for it.
    if (ctx.db.rewinds.of(instanceId)) {
      return;
    }
    const waiting = unanswered.get(instanceId);
    if (neutral.error && waiting?.size) {
      const words = neutral.message.content
        .flatMap((block) => (block.type === "text" ? [block.text] : []))
        .join("\n");
      neutral.failedSends = failWaiting(
        instanceId,
        waiting,
        words || neutral.error
      );
      return;
    }
    unanswered.delete(instanceId);
    if (neutral.uuid) {
      anchors.set(instanceId, neutral.uuid);
    }
  };

  /**
   * Whether `neutral` is a session's account's limit refusing its turn, for a
   * session the at-limit controller carries on (at-limit.ts `carries`: one
   * with no reset to wait for is not): Claude Code's answer whose
   * `error` is its limit, the result of a turn already marked refused, or
   * one its agent marked `atLimit`. Each by core
   * `atProviderLimit`, never by words.
   */
  const limitRefusesTurn = (
    instanceId: string,
    neutral: (FramePayload & { kind: "frame" })["message"]
  ): boolean => {
    if (neutral.type === "assistant" && !neutral.parent_tool_use_id) {
      return (
        atProviderLimit({ type: neutral.error }) &&
        ctx.atLimit.carries(instanceId, neutral.limitResetsAt)
      );
    }
    return (
      neutral.type === "result" &&
      (ctx.limitRefused.has(instanceId) ||
        (neutral.is_error && neutral.atLimit === true)) &&
      ctx.atLimit.carries(instanceId, neutral.limitResetsAt)
    );
  };

  /** What refused a session's turn when its account's key was: the account, signed out on its machine by that refusal (agent-socket/turn-flow.ts `noteRefused`); none for any other credential. */
  const signedOutOf = (instanceId: string): StoredSendRefusal | undefined => {
    const [row] = ctx.db.getInstancesByIds([instanceId]);
    const out = ctx.db.accounts
      .signins()
      .find(
        (one) =>
          one.accountId === row?.accountId &&
          one.machineId === row.machineId &&
          one.state === "signed-out" &&
          one.reason !== null
      );
    return (
      out && {
        kind: "account-signed-out",
        accountId: out.accountId,
        machineId: out.machineId,
      }
    );
  };

  /** The sends a session read and nothing answered, failed for `reason`: their uuids. */
  const failWaiting = (
    instanceId: string,
    read: Map<string, string | undefined>,
    reason: string,
    refusal?: StoredSendRefusal
  ): string[] => {
    const failed = ctx.db
      .sendsFor([...read.keys()])
      .filter((row) => row.state === "read");
    for (const row of failed) {
      failSend(row, reason, refusal);
    }
    unanswered.delete(instanceId);
    return failed.map((row) => row.uuid);
  };

  /**
   * A history page's sends, and the record lines it carries.
   *
   * Each stored entry that is sends is linked to their records
   * (`SessionMessage.sends`, {@link sendFinder}). A record from before the hub
   * kept bodies takes the stored copy as its body. A pending send in an entry
   * its harness has taken up has been read: this is the read a restart kept
   * from being framed.
   *
   * The page carries every record it links, every failed record whose anchor
   * is on it — and, on the page that reaches the conversation's start, every
   * one that has none — and on the newest page every send still pending. The
   * newest page also seeds the session's anchor when the hub has heard nothing
   * of it since it started.
   */
  const sendLines = (
    instanceId: string | undefined,
    entries: SessionMessage[],
    newest: boolean,
    start: boolean
  ): { record: SendRecord }[] => {
    const { lines, last } = linkEntries(instanceId, entries);
    if (instanceId) {
      if (newest && last && !anchors.has(instanceId)) {
        anchors.set(instanceId, last);
      }
      const onPage = new Set([
        ...entries.map((entry) => entry.uuid),
        ...lines.keys(),
      ]);
      for (const send of unlinkedOnPage(instanceId, onPage, newest, start)) {
        if (!lines.has(send.uuid)) {
          lines.set(send.uuid, send);
        }
      }
    }
    return [...lines.values()].map((send) => ({ record: toSendRecord(send) }));
  };

  /**
   * The sends a page draws that none of its entries is: every one still
   * pending, on the newest page; every failed one whose anchor is on it; and,
   * on the page that reaches the conversation's start, every failed one with
   * no anchor at all.
   */
  const unlinkedOnPage = (
    instanceId: string,
    onPage: Set<string>,
    newest: boolean,
    start: boolean
  ): SentMessageRow[] =>
    ctx.db
      .sendsIn(instanceId, newest ? ["pending", "failed"] : ["failed"])
      .filter(
        (send) =>
          send.state === "pending" ||
          (send.anchor ? onPage.has(send.anchor) : start)
      );

  /**
   * What the hub alone holds of a session whose machine is away, so whose
   * transcript can't be read: every send that waits, and those that failed
   * since the session last read one, as records.
   */
  const keptSends = (instanceId: string): SendRecord[] => {
    const sends = ctx.db.sendsIn(instanceId, ["pending", "failed", "read"]);
    const last = sends.findLastIndex((send) => send.state === "read");
    return sends
      .filter(
        ({ body, state }, i) =>
          !isKeepAlive(body) &&
          (state === "pending" || (state === "failed" && i > last))
      )
      .map(toSendRecord);
  };

  /**
   * The sends a page's entries are, linked, by uuid — and the last thing on
   * the page a failed send could be anchored to. A stored error that closes
   * a turn on failed sends, with nothing said in between, is theirs (rule b,
   * read back) and draws no line of its own, as the live result frame did —
   * a send failed that way and since tried again (`replaced`) included.
   */
  const linkEntries = (
    instanceId: string | undefined,
    entries: SessionMessage[]
  ): { lines: Map<string, SentMessageRow>; last: string | undefined } => {
    const sendsOf = sendFinder(instanceId, entries);
    const lines = new Map<string, SentMessageRow>();
    let last: string | undefined;
    let failures: string[] = [];
    for (const entry of entries) {
      if (theirError(entry, failures)) {
        failures = [];
      } else if (entry.type === "assistant" && !entry.parent_tool_use_id) {
        last = entry.uuid;
        failures = [];
      }
      for (const send of linkEntry(entry, sendsOf(entry))) {
        last = send.uuid;
        if (send.state === "failed" || send.state === "replaced") {
          failures.push(send.uuid);
        }
        lines.set(send.uuid, send);
      }
    }
    return { lines, last };
  };

  /**
   * Whether a stored entry is the error that failed the sends before it —
   * an error result, or an error the harness wrote in the model's place —
   * and if so, mark it as theirs, as its live frame was: it draws no line of
   * its own, and is nobody's anchor.
   */
  const theirError = (entry: SessionMessage, failures: string[]): boolean => {
    if (failures.length === 0) {
      return false;
    }
    if (entry.type === "assistant" && entry.error) {
      entry.failedSends = failures;
      return true;
    }
    const stored = entry.message;
    if (entry.type === "system" && isRecord(stored) && stored.is_error) {
      stored.failedSends = failures;
      return true;
    }
    return false;
  };

  /**
   * Which sends a stored entry is, in the order its harness took them up:
   * the one under the send's uuid (Claude stores it, or names it as a fold's
   * source), and those stored under the entry's id — opencode's message (a
   * fork's by its original's, {@link SessionMessage.copyOf}), pi's entry, and
   * the sends Claude joined into this record.
   *
   * A record that joins several ({@link SessionMessage.joined}) is stored
   * under the last one's uuid; the others are found by their words
   * ({@link joinedWith}), once, and kept under the record's uuid from then on
   * (`harnessId`), so every later read finds them the same way.
   */
  const sendFinder = (
    instanceId: string | undefined,
    entries: SessionMessage[]
  ): ((entry: SessionMessage) => SentMessageRow[]) => {
    const found = ctx.db.sendsFor(
      entries
        .filter((entry) => entry.type === "user" || entry.sourceUuid)
        .flatMap((entry) => [
          ...(entry.sourceUuid ? [entry.sourceUuid] : []),
          entry.copyOf ?? entry.uuid,
        ])
    );
    const byUuid = new Map(found.map((send) => [send.uuid, send]));
    const byHarnessId = Map.groupBy(
      found.flatMap((send) =>
        send.harnessId === null ? [] : [{ send, harnessId: send.harnessId }]
      ),
      (held) => held.harnessId
    );
    return (entry) => {
      const own = byUuid.get(entry.sourceUuid ?? entry.uuid);
      const held = (byHarnessId.get(entry.copyOf ?? entry.uuid) ?? [])
        .map((one) => one.send)
        .filter((send) => send.uuid !== own?.uuid);
      const sends = [...held, ...(own ? [own] : [])];
      if (own && instanceId && entry.joined && held.length === 0) {
        sends.push(...joinedWith(instanceId, entry, own));
      }
      return sends.sort(
        (a, b) => a.acceptedAt.getTime() - b.acceptedAt.getTime()
      );
    };
  };

  /** A send's words as the harness was handed them, when they are words alone. */
  const sentWords = (send: SentMessageRow): string | null => {
    const { content } = send.body.message;
    return typeof content === "string" ? content : null;
  };

  /**
   * The sends Claude joined into `entry`, the stored record of `last`, ahead
   * of it: the record's words are theirs and then `last`'s, each on its own
   * line, in the order they were sent ({@link SessionMessage.joined}). Each
   * is found by its words among this session's sends before `last`, latest
   * first — the ones queued with it are the latest — and kept under the
   * record's uuid from here on. Words that do not come apart into this many
   * sends of this session join none.
   */
  const joinedWith = (
    instanceId: string,
    entry: SessionMessage,
    last: SentMessageRow
  ): SentMessageRow[] => {
    const stored = storedContent(entry);
    const own = sentWords(last);
    if (!(typeof stored === "string" && own && stored.endsWith(`\n${own}`))) {
      return [];
    }
    // What is left to account for, ending in the newline before the next part.
    let rest = stored.slice(0, stored.length - own.length);
    const partners: SentMessageRow[] = [];
    const earlier = ctx.db
      .sendsIn(
        instanceId,
        SEND_STATES.filter((state) => state !== "cancelled")
      )
      .filter(
        (send) =>
          send.harnessId === null &&
          send.acceptedAt.getTime() < last.acceptedAt.getTime()
      )
      .reverse();
    for (const send of earlier) {
      const words = sentWords(send);
      if (
        words !== null &&
        (rest === `${words}\n` || rest.endsWith(`\n${words}\n`))
      ) {
        partners.unshift(send);
        rest = rest.slice(0, rest.length - words.length - 1);
        if (partners.length === (entry.joined ?? 0) - 1) {
          break;
        }
      }
    }
    if (rest !== "") {
      return [];
    }
    for (const send of partners) {
      ctx.db.linkSend(send.uuid, last.uuid);
    }
    return partners;
  };

  /**
   * One stored entry, linked to the sends it is. A pending send in an entry
   * its harness has taken up (not {@link SessionMessage.queued}) has been
   * read: this is a read that a restart kept from being framed.
   */
  const linkEntry = (
    entry: SessionMessage,
    found: SentMessageRow[]
  ): SentMessageRow[] => {
    if (found.length === 0) {
      return found;
    }
    entry.sends = found.map((send) => send.uuid);
    return found.map((send) =>
      (send.state === "pending" || hadAlready(send)) && !entry.queued
        ? readStored(send)
        : send
    );
  };

  /**
   * A send as its record keeps it (`SendRecord.body`): the message under its
   * uuid, with what rode with it put back in — images first, then the typed
   * words, the files' lines and the pastes, the order the agent and every
   * adapter hand them to the harness in. A file's line names it by its whole
   * hash, which is what lets its row open it; the machine's own copy of the
   * line names its path there.
   */
  const sentFrame = ({
    instanceId,
    message,
    images = [],
    attachments = [],
  }: SendPayload): SentMessage => {
    if (!(images.length || attachments.length)) {
      return message;
    }
    const files = attachments
      .flatMap((attachment) =>
        attachment.kind === "file"
          ? [
              attachedFileLine(
                `${ATTACHMENTS_HOME}/${attachedFileName(instanceId, attachment, true)}`,
                attachment
              ),
            ]
          : []
      )
      .join("\n");
    const lines = withPastedText(
      files ? `\n\n${files}` : "",
      attachments.flatMap((attachment) =>
        attachment.kind === "text" ? [attachment] : []
      )
    );
    const said = message.message.content;
    return {
      ...message,
      message: {
        role: "user",
        content: [
          ...images.map(({ mediaType, data, name }) => ({
            type: "image" as const,
            ...(name ? { name } : {}),
            source: { type: "base64" as const, media_type: mediaType, data },
          })),
          ...(typeof said === "string"
            ? [{ type: "text" as const, text: said + lines }]
            : said),
        ],
      },
    };
  };

  /**
   * An envelope that names a session by one of its former ids (db
   * `instanceIdOf`: a session whose continuations the hub folded into one),
   * addressed to the session by its id now: its machine, and its id on the
   * envelope and in the payload. Unchanged for any other id. Every send,
   * control and stop that names a session by id passes here.
   */
  const byIdNow = <E extends HubEnvelope<"control" | "send">>(
    envelope: E
  ): E => {
    const named = envelope.payload.instanceId ?? envelope.instanceId;
    const now = named ? ctx.db.instanceIdOf(named) : undefined;
    if (!(named && now) || now === named) {
      return envelope;
    }
    const [row] = ctx.db.getInstancesByIds([now]);
    return {
      ...envelope,
      instanceId: now,
      machineId: row?.machineId ?? envelope.machineId,
      payload: { ...envelope.payload, instanceId: now },
    };
  };

  /**
   * What taking a send means beyond the send itself, whoever sent it — the
   * one place it is done. The reader's hand takes down fleet watch's notice
   * about the session; a session's first words name it; a queued hand-off is work the target now
   * carries, and a send that starts a turn reads it; the parent's or the
   * reader's word to a delegate starts its item's count of quiet turns over.
   */
  const afterSend = ({ payload }: HubEnvelope<"send">): void => {
    const { instanceId, message } = payload;
    if (isKeepAlive(message)) {
      return;
    }
    if (message.origin.kind === "peer" && message.origin.fromSession) {
      ctx.watch?.wordFrom(instanceId, message.origin.fromSession);
    }
    if (message.origin.kind === "human") {
      ctx.watch?.humanSend(instanceId);
      // The person wrote to it: a Stop of theirs is behind them.
      ctx.db.setPersonStopped(instanceId, null);
    }
    ctx.workItems.heard(instanceId, message.origin);
    if (!hasAttachments(payload)) {
      ctx.nameFromLiveTurn(instanceId, message);
    }
    const from = peekPeer(payload);
    if (from && !isQuerySend(payload)) {
      handoffs.set(instanceId, { from, at: Date.now() });
    } else if (isQuerySend(payload)) {
      handoffs.delete(instanceId);
    }
  };

  /**
   * A send with each picture it carries named in its words, after what it
   * says (core `attachedPictureLine`): the name the session hands it on by
   * (handed-inputs.ts `{ attachment }`), from the bytes, so every harness
   * reads it as its words. A picture reaches a session as bytes alone
   * otherwise, and the only name it had was Files' "Picture N", which the
   * hub mints by reading the whole transcript and no session sees. A send
   * already naming them (the same send handed on again) is as it was.
   */
  const picturesNamed = (
    envelope: HubEnvelope<"send">
  ): HubEnvelope<"send"> => {
    const { images = [], message } = envelope.payload;
    const said = message.message.content;
    // Its pictures as the payload carries them, and those its content holds
    // (an artifact event's, `artifactEventPayload`).
    const carried = [
      ...images,
      ...(typeof said === "string" ? [] : said).flatMap((block) =>
        block.type === "image" && block.source.type === "base64"
          ? [{ mediaType: block.source.media_type, data: block.source.data }]
          : []
      ),
    ];
    const lines = carried.flatMap(({ mediaType, data }) => {
      const name = mediaNameOf(mediaType, data);
      return name ? [attachedPictureLine(pictureName(name))] : [];
    });
    const words =
      typeof said === "string"
        ? said
        : said
            .flatMap((block) => (block.type === "text" ? [block.text] : []))
            .join("\n");
    const added = [...new Set(lines)].filter((line) => !words.includes(line));
    if (added.length === 0) {
      return envelope;
    }
    const named = added.join("\n");
    return {
      ...envelope,
      payload: {
        ...envelope.payload,
        message: {
          ...message,
          message: {
            ...message.message,
            content:
              typeof said === "string"
                ? `${said}\n\n${named}`
                : [...said, { type: "text" as const, text: named }],
          },
        },
      },
    };
  };

  /**
   * THE ONE PATH A MESSAGE TAKES INTO A SESSION, whoever sent it — a reader, a
   * rule, fleet watch's nudge, a delegate's report, another session's hand-off.
   * A session whose process is gone is woken first ({@link wakeForSend}), so
   * every sender reaches a sleeping session the same way. The machine gets
   * it, and the hub writes its record — pending, or failed when the machine
   * is not there to take it — and says so on the session's stream, so every
   * tab, device and late joiner draws the same row under the same id.
   *
   * Finished work is reached by the reader or its parent only: their send
   * wakes the same session, and the item reopens when that process reads it
   * ({@link readSend}); anyone else's fails with the item's state
   * ({@link inputRefusal}), and nothing wakes. A send nothing takes up fails
   * with why, and its sender hears it ({@link failSend}).
   *
   * A uuid the hub already has a record for is the same send again (a tab
   * trying once more after its socket dropped): the machine is not handed it
   * twice, and the record it has is said again for whoever asked.
   *
   * ONE RULE FOR EVERY HOLD: a send its session cannot take yet is never
   * handed to the machine, where a session with no process refuses it, and
   * never refused for the hold. It is accepted as owed (`sent_messages.owed_held`),
   * drawn queued like any pending send, and goes once the hold ends
   * ({@link releaseOwed}), in the order accepted. The holds: the session's
   * start held while its machine installs an update (`holdingStarts`),
   * its machine's agent away, within its reconnecting window
   * ({@link machinePresence}) or, for what nobody is left to send again,
   * however long (waits-away.ts), its account at its limit or its compaction
   * after a move under way, or its going on from a summary, whoever asked for
   * that ({@link heldAtLimit}), its item finishing against
   * one who may reopen it (work-items.ts `finishingFor`), a stop given before
   * the send that has still to end its process ({@link stopStands}), and a send owed before it
   * to the same session, which it never overtakes — but that compaction's
   * own steps (`ahead`), which go first (`compactionSend`).
   *
   */
  const deliverSend = (asked: HubEnvelope<"send">, ahead = false) => {
    const envelope = toContinuation(byIdNow(asked), "refused");
    if (!envelope) {
      return;
    }
    tellForkFirst(envelope);
    tellPlanFirst(envelope);
    return deliverToSession(picturesNamed(envelope), ahead);
  };

  /**
   * The session `instanceId`'s work goes on in now: the last of its
   * continuations (`retireContinued`), or itself; by a former id (db
   * `instanceIdOf`), as a file or a record of long ago names it, from the
   * session that is now. A chain is followed to its end; one that loops ends
   * where it started.
   */
  const continuationNow = (instanceId: string): string => {
    let now = ctx.db.instanceIdOf(instanceId);
    const seen = new Set<string>([now]);
    for (;;) {
      const into = ctx.db.getInstancesByIds([now])[0]?.continuedInto;
      const next = into && ctx.db.instanceIdOf(into);
      if (!next || seen.has(next)) {
        return now;
      }
      seen.add(next);
      now = next;
    }
  };

  /**
   * Whether a message is the hub's word to one process about itself: its
   * keep-alive ping, its carry-on at its account's reset, what its move
   * ended, its filing turn or `/compact`. Such words go to no other session.
   */
  const aboutItsProcess = (message: SentMessage): boolean =>
    isKeepAlive(message) ||
    (message.origin.kind === "system" &&
      (message.origin.name === LIMIT_ORIGIN ||
        message.origin.name === MOVE_ENDED_ORIGIN ||
        message.origin.name === COMPACTION_ORIGIN));

  /**
   * THE RULE FOR A CONTINUED SESSION'S MAIL: a send to a session a
   * continuation took the work item of never reaches it, and never wakes it
   * (core `relaunchOf` refuses it). It goes to the session its work goes on
   * in ({@link continuationNow}), from whoever sent it, as `byIdNow` does
   * for a former id; but the hub's word to its process alone
   * ({@link aboutItsProcess}) is dropped, as that process is gone. A
   * person's words sent now (`person: "refused"`) stay addressed to it, and
   * {@link inputRefusal} refuses them with where its work went, as its page
   * says in its composer's place: a person's message is never moved to
   * another session unseen. Only what was queued for it before the move
   * (`"carried"`, {@link moveOwedSend}) goes on, the person's too, its row
   * there saying it was replaced. Undefined when dropped; unchanged for any
   * other session.
   */
  const toContinuation = (
    envelope: HubEnvelope<"send">,
    person: "refused" | "carried"
  ): HubEnvelope<"send"> | undefined => {
    const named = envelope.payload.instanceId;
    const now = continuationNow(named);
    if (now === named) {
      return envelope;
    }
    const { message } = envelope.payload;
    if (person === "refused" && message.origin.kind === "human") {
      return envelope;
    }
    if (aboutItsProcess(message)) {
      console.info(
        `[continuation] ${shortId(named)} was continued in ${shortId(now)}: the hub's ${isKeepAlive(message) ? "keep-alive ping" : `${message.origin.kind === "system" ? message.origin.name : ""} word`} to its process is dropped, as that process never runs again.`
      );
      return undefined;
    }
    const [row] = ctx.db.getInstancesByIds([now]);
    console.info(
      `[continuation] A send to ${shortId(named)} goes to ${shortId(now)}, the session it was continued in (send ${message.uuid}).`
    );
    return {
      ...envelope,
      instanceId: now,
      machineId: row?.machineId ?? envelope.machineId,
      payload: { ...envelope.payload, instanceId: now },
    };
  };

  /**
   * An owed send to a continued session ({@link toContinuation}), handed on
   * as the rule says: its record says what replaced it, and the same message
   * goes to the session the work goes on in under a fresh uuid, behind what
   * that session was owed; the hub's word to the old process is cancelled.
   */
  const moveOwedSend = (
    send: SentMessageRow,
    owed: HubEnvelope<"send">
  ): void => {
    if (!ctx.db.takeOwedSend(send.uuid)) {
      return;
    }
    const moved = toContinuation(owed, "carried");
    if (!moved) {
      changeSend(send, { state: "cancelled" });
      return;
    }
    sendOn(send, moved);
  };

  /** `moved`, the message of `send` addressed to another session, sent there under a fresh uuid: `send`'s record says what replaced it. */
  const sendOn = (send: SentMessageRow, moved: HubEnvelope<"send">): void => {
    const uuid = crypto.randomUUID();
    changeSend(send, { state: "replaced", replacedBy: uuid });
    const { delivery: _delivery, ...payload } = moved.payload;
    const sent = deliverSend({
      ...moved,
      payload: { ...payload, message: { ...payload.message, uuid } },
    });
    if (sent instanceof ElysiaStatus) {
      console.warn(
        `[sends] a send carried to another session was not sent: ${sent.response.detail}`
      );
    }
  };

  /**
   * What the person sent `from`, a session the hub is about to remove with no
   * word of theirs (a continuation that failed), and what its delegates
   * reported to it, goes to `to`, the session that goes on: a deletion nobody
   * was asked about takes nothing of theirs.
   */
  const carryYours = (from: string, to: InstanceRow): void => {
    for (const send of ctx.db.owedSends({ instanceId: from })) {
      const envelope = send.envelope && keptSend(send.envelope);
      if (
        envelope &&
        (personsOwn(send) || reportOf(send.body.origin)) &&
        ctx.db.takeOwedSend(send.uuid)
      ) {
        sendOn(send, {
          ...envelope,
          instanceId: to.id,
          machineId: to.machineId,
          payload: { ...envelope.payload, instanceId: to.id },
        });
      }
    }
  };

  /**
   * The person removed `machineId` from the fleet: what waits for it can
   * never go, and ends saying so, on every page still open on its
   * session. The session's rows stay, off every screen, so a machine that
   * rejoins brings the words back as its session's, unsent.
   */
  const machineRemoved = (machineId: string): void => {
    for (const send of ctx.db.owedSends({ machineId })) {
      if (ctx.db.takeOwedSend(send.uuid)) {
        failSend(
          send,
          awaySendWords.machineRemoved(ctx.machineName(machineId))
        );
      }
    }
  };

  /**
   * A fork's first send goes behind the hub's word on whose the delegates in
   * its copied history are ({@link forkNoticeFor}): a note its first turn
   * folds in, whoever sends that turn — the person, or the parent's brief to
   * a delegate started as a fork. Once: any send on record for the session
   * means it was told, or had nothing to be told.
   */
  const tellForkFirst = ({ machineId, payload }: HubEnvelope<"send">) => {
    const { instanceId, message } = payload;
    if (
      isKeepAlive(message) ||
      !ctx.db.getInstancesByIds([instanceId])[0]?.forkedFrom ||
      ctx.db.sendsIn(instanceId, [...SEND_STATES]).length > 0
    ) {
      return;
    }
    const notice = ctx.forkNoticeFor(instanceId);
    if (!notice) {
      return;
    }
    const sent = deliverToSession(
      {
        verb: "send",
        machineId,
        instanceId,
        payload: {
          instanceId,
          message: {
            type: "user",
            uuid: crypto.randomUUID(),
            message: { role: "user", content: notice },
            parent_tool_use_id: null,
            origin: { kind: "system", name: FORK_ORIGIN },
            shouldQuery: false,
          },
        },
      },
      false
    );
    if (sent instanceof ElysiaStatus) {
      console.warn(
        `[sends] the note on whose delegates a fork has was not sent: ${sent.response.detail}`
      );
    }
  };
  /**
   * A send that starts a turn goes behind what its session is owed of the
   * person's plan changes (a tick or a move on it while it was idle; on a
   * project's Caw, his project's task plans): one note its turn reads first,
   * whoever sends that turn. The plan's own words go as they are.
   */
  const tellPlanFirst = ({ machineId, payload }: HubEnvelope<"send">) => {
    const { instanceId, message } = payload;
    if (
      isKeepAlive(message) ||
      !isQuerySend(payload) ||
      (message.origin.kind === "system" && message.origin.name === PLAN_ORIGIN)
    ) {
      return;
    }
    const words = ctx.planChanges?.foldInto(instanceId);
    if (!words) {
      return;
    }
    const sent = deliverToSession(
      {
        verb: "send",
        machineId,
        instanceId,
        payload: {
          instanceId,
          message: {
            type: "user",
            uuid: crypto.randomUUID(),
            message: { role: "user", content: words.text },
            parent_tool_use_id: null,
            origin: { kind: "system", name: PLAN_ORIGIN },
            personSaid: words.personSaid,
            shouldQuery: false,
          },
        },
      },
      false
    );
    if (sent instanceof ElysiaStatus) {
      console.warn(
        `[sends] the person's plan changes were not folded in: ${sent.response.detail}`
      );
    }
  };

  /**
   * The message `envelope` carries, opened with the hub's line that CawCo
   * moved its session's checkout (core injected.ts `withMovedLine`: cut
   * again, or rebased as it landed) when this is the first message handed
   * to a session of it since the move (work-items.ts `movedTold`), and its
   * line naming the files CawCo wrote there for someone else since the last
   * one (core `withWrittenLine`, work-items.ts `writesTold`). Called as a
   * send is handed to its machine, whichever way it goes there (at once, or
   * released after a hold), so a handoff, a follow-up's or retry's brief and
   * a continuation all carry them, on any harness. A keep-alive ping never
   * does. Answers whether it did.
   */
  const toldMove = (envelope: HubEnvelope<"send">): boolean => {
    const { instanceId, message } = envelope.payload;
    if (isKeepAlive(message)) {
      return false;
    }
    const move = ctx.workItems.movedTold(instanceId);
    const written = ctx.workItems.writesTold(instanceId);
    if (!move && written.length === 0) {
      return false;
    }
    const opened = (text: string): string => {
      const told = written.length > 0 ? withWrittenLine(text, written) : text;
      return move ? withMovedLine(told, move) : told;
    };
    const { content } = message.message;
    let next: typeof content;
    if (typeof content === "string") {
      next = opened(content);
    } else {
      const at = content.findIndex((part) => part.type === "text");
      const first = content[at];
      next =
        first?.type === "text"
          ? content.with(at, {
              ...first,
              text: opened(first.text),
            })
          : [{ type: "text", text: opened("").trim() }, ...content];
    }
    // A copy: the send's record keeps the words as they were sent, so the
    // line, which is the agent's alone, never stands in its sender's row.
    // The person's words are named before the hub's stand among them.
    envelope.payload = {
      ...envelope.payload,
      message: {
        ...message,
        personSaid: [...personWords(message)],
        message: { ...message.message, content: next },
      },
    };
    const movedWords = (how: CheckoutMove): string => {
      switch (how.kind) {
        case "recut":
          return `its clone was cut again at ${shortSha(how.commit)} on ${how.branch}`;
        case "remade":
          return `its view of ${how.folder} was made again`;
        case "landing":
          return `its checkout moved from ${shortSha(how.from)} to ${shortSha(how.to)} as it landed on ${how.branch}`;
        default:
          return unhandled("move", how);
      }
    };
    const moved = move ? [movedWords(move)] : [];
    const wrote =
      written.length > 0
        ? [
            `CawCo wrote ${written.map((one) => one.file).join(", ")} there for someone else`,
          ]
        : [];
    console.log(
      `[hub] send ${message.uuid} to ${instanceId} opens with the hub's line that ${[...moved, ...wrote].join(", and ")}`
    );
    return true;
  };

  /** HH:MM on the hub's clock, as the presence line and the notes' heading say a time. */
  const clockOf = (at: number): string =>
    new Intl.DateTimeFormat("en-GB", {
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    }).format(at);

  /**
   * The room a reply to `instanceId` is read in, from the device the person
   * read on last (notifications.ts `Rolled.room`): this chat's widths there,
   * or the chat's in front there when this one is not drawn, as it opens in
   * a pane like it. None when that device measures none or draws no chat.
   */
  const roomSaid = (
    room: ReadingRoom | null,
    instanceId: string
  ): RoomSaid | undefined => {
    const chat =
      room?.chats.find((drawn) => drawn.sessionId === instanceId) ??
      room?.chats[0];
    if (!(room && chat)) {
      return;
    }
    return {
      form: room.form,
      measurePx: chat.measurePx,
      fullPx: chat.fullPx,
      ...(chat.composerPx === undefined ? {} : { composerPx: chat.composerPx }),
    };
  };

  /** Whom `row` owes a reply, read or on its way to it: the person before the session that directs it. */
  const replyOwedBy = (row: InstanceRow): ReplyOwed | null => {
    if (ctx.db.personUnanswered(row.id) !== null) {
      return "person";
    }
    const controller = controllerOf(row);
    return controller && ctx.db.peerUnanswered(row.id, controller) !== null
      ? "controller"
      : null;
  };

  /**
   * What the session is told of the person as this send starts its turn
   * (core injected.ts `presenceLine`): on this chat (the person's own words
   * always are), here elsewhere, or away since when, and, on any other
   * send, whose message still waits for its reply: theirs, or the session's
   * that directs it.
   */
  const personSaid = (
    row: InstanceRow,
    { origin }: { origin: NeutralOrigin }
  ): PresenceSaid => {
    const instanceId = row.id;
    if (origin.kind === "human") {
      return { kind: "on" };
    }
    const person = ctx.notifications.person();
    const owed = replyOwedBy(row);
    const room = roomSaid(person.room, instanceId);
    if (person.state === "here" && person.chats.includes(instanceId)) {
      return { kind: "on", unanswered: owed, ...(room ? { room } : {}) };
    }
    if (person.state === "here") {
      return { kind: "elsewhere", unanswered: owed, ...(room ? { room } : {}) };
    }
    return {
      kind: "away",
      unanswered: owed,
      since: person.since === null ? null : clockOf(person.since),
    };
  };

  /**
   * The person's words or act as the message a session is sent (caw.ts
   * {@link PersonsSend}): their words alone on their own origin, CawCo's
   * note beside them in the send's reminder; or CawCo's notice of their act
   * on the act origin, with its line.
   */
  const personsMessage = (said: PersonsSend, uuid: string): SentMessage => ({
    type: "user",
    uuid,
    parent_tool_use_id: null,
    ...(said.by === "you"
      ? {
          message: { role: "user", content: said.words },
          origin: { kind: "human" },
          ...(said.personSaid ? { personSaid: said.personSaid } : {}),
          ...(said.note ? { reminder: said.note } : {}),
          ...(said.onTask ? { onTask: said.onTask } : {}),
        }
      : {
          message: { role: "user", content: said.text },
          origin: { kind: "system", name: ACT_ORIGIN, line: said.line },
          ...(said.personSaid ? { personSaid: said.personSaid } : {}),
        }),
  });

  /**
   * Whether a send to `row` says where the person is: a session that talks
   * with them (roles.ts `talksWithPerson`), and not a clean one, whose
   * context has none of CawCo's words (core `SpawnPayload.clean`).
   */
  const toldOfPerson = (row: InstanceRow): boolean =>
    talksWithPerson(row) && !row.clean;

  /** A send that starts a turn carries the open questions to the person its session and its delegation tree asked, the rest of its project's counted (open-asks.ts); none for a quiet note. */
  const turnAsks = (
    row: InstanceRow | undefined,
    message: HubEnvelope<"send">["payload"]["message"]
  ): string | undefined =>
    row && message.shouldQuery !== false ? ctx.openAsks.block(row) : undefined;

  /** What a session was told of the person, in the log's words. */
  const saidInLog = (said: PresenceSaid): string => {
    const room =
      said.kind !== "away" && said.room
        ? ` on a ${said.room.form}, column ${said.room.measurePx}px, full ${said.room.fullPx}px, composer ${said.room.composerPx ?? "none"}`
        : "";
    return `${said.kind}${room}${said.unanswered ? `, a message of the ${said.unanswered}'s unanswered` : ""}`;
  };

  /** `message` to session `row`, marked when it is from a session that directs that one (core `NeutralUserMessage.fromAbove`). */
  const steering = (
    message: HubEnvelope<"send">["payload"]["message"],
    row: InstanceRow | undefined
  ): HubEnvelope<"send">["payload"]["message"] => {
    const from =
      message.origin.kind === "peer" ? message.origin.fromSession : undefined;
    return row && from && ctx.directs(from, row)
      ? { ...message, fromAbove: true }
      : message;
  };

  /** What a delegate's report says beside its words when its work item went on after it: it says how the work stood then. Undefined for one that still does, and for any other send. */
  const reportSince = (origin: NeutralOrigin): string | undefined => {
    const report = reportOf(origin);
    const item = report?.item ? ctx.db.workItem(report.item) : undefined;
    const endedAt = item?.endedAt?.getTime() ?? null;
    return report && item && endedAt !== report.endedAt
      ? delegateWaitWords.reportSince(endedAt !== null)
      : undefined;
  };

  /**
   * The send as its machine is handed it: a copy with CawCo's word to the
   * agent after its text, in one `<system-reminder>` block (core
   * `remindedContent`), read fresh at every hand, a hand again included, on
   * every harness alike: the send's own reminder (core
   * `NeutralUserMessage.reminder`: where it came from, which skill applies),
   * then the person's presence ({@link personSaid}), then, on a send that
   * starts a turn, the open questions to the person it and its delegation
   * tree asked (open-asks.ts). The record keeps the
   * send as it was accepted: the person's bubble is their words alone. A
   * keep-alive ping goes as it is; a send to a session that does not talk
   * with the person (roles.ts `talksWithPerson`: a work item asks its
   * parent, never the person) carries no presence. One from a session that
   * directs it says so (core `NeutralUserMessage.fromAbove`).
   */
  const presenced = (envelope: HubEnvelope<"send">): HubEnvelope<"send"> => {
    const { instanceId, message } = envelope.payload;
    if (isKeepAlive(message)) {
      return envelope;
    }
    const [row] = ctx.db.getInstancesByIds([instanceId]);
    const said =
      row && toldOfPerson(row) ? personSaid(row, message) : undefined;
    const asking = turnAsks(row, message);
    const { reminder, ...sent } = steering(message, row);
    const since = reportSince(message.origin);
    const lines = [
      ...(reminder ? [reminder] : []),
      ...(since ? [since] : []),
      ...(said ? [presenceLine(said)] : []),
      ...(asking ? [asking] : []),
    ];
    const content =
      lines.length > 0
        ? remindedContent(sent.message.content, lines)
        : sent.message.content;
    const origin = handedOrigin(message.origin);
    if (said) {
      console.log(
        `[presence] send ${message.uuid} to ${shortId(instanceId)}: the person is ${saidInLog(said)}`
      );
    }
    return {
      ...envelope,
      payload: {
        ...envelope.payload,
        message: { ...sent, origin, message: { ...sent.message, content } },
      },
    };
  };

  /**
   * THE DOOR FOR THE HUB'S OWN TURNS (audit 3.7): a send of the hub's own
   * word that would start a turn goes through the one decision (decide.ts,
   * by what its origin's words are, hub-words.ts). One that finishes work
   * set going in the session, or is warm by construction, runs; one it only
   * needs to know is kept as a note its next turn reads
   * (`shouldQuery: false`) unless its cache is warm, never a turn of its own
   * in a session that is not.
   */
  const pricedHubTurn = (envelope: HubEnvelope<"send">): void => {
    const { instanceId, message } = envelope.payload;
    if (
      isKeepAlive(message) ||
      message.origin.kind !== "system" ||
      message.shouldQuery === false
    ) {
      return;
    }
    const choice = ctx.hubTurn(instanceId, message.origin);
    if (choice?.kind !== "note") {
      return;
    }
    envelope.payload = {
      ...envelope.payload,
      message: { ...message, shouldQuery: false },
    };
    console.info(
      `[sends] the hub's ${message.origin.name ?? "unnamed"} word to ${shortId(instanceId)} waits as a note its next turn reads (${noteWhy(choice)}; a turn now would cost ${choice.usd === null ? "an unknown amount" : `$${choice.usd.toFixed(2)}`}).`
    );
  };

  /**
   * The hub's own word opens by saying so ({@link fromCawCo}): it reaches the
   * session in the user's role, and one that opened as plain words read as
   * the person's. Their own acts, and the opening of the conversation their
   * Continue started, go as they are written.
   */
  const saidByCawCo = (envelope: HubEnvelope<"send">): void => {
    const { message } = envelope.payload;
    const { origin } = message;
    if (
      isKeepAlive(message) ||
      origin.kind !== "system" ||
      byPerson(origin) ||
      origin.name === CONTINUATION_ORIGIN
    ) {
      return;
    }
    const opened = rewriteSendText(message, fromCawCo);
    if (opened) {
      envelope.payload = { ...envelope.payload, message: opened };
    }
  };

  /**
   * The send that already went in place of the failed or withdrawn one
   * `payload` is sent in place of, and says the same, its words and its
   * files: waiting or read. Undefined when none does, so this one goes: other
   * words are another wish of the person's, whatever went before them.
   */
  const sentInstead = (payload: SendPayload): SentMessageRow | undefined => {
    const { replaces } = payload.message;
    if (!replaces) {
      return;
    }
    const says = externalizeImages(structuredClone(sentFrame(payload))).message
      .content;
    // Every send in its place, and in the place of each of those.
    const places = new Set([replaces]);
    for (const uuid of places) {
      const send = ctx.db.sendRecord(uuid);
      if (
        send &&
        uuid !== replaces &&
        (send.state === "pending" || send.state === "read") &&
        Bun.deepEquals(send.body.message.content, says)
      ) {
        return send;
      }
      for (const next of [
        ...(send?.replacedBy ? [send.replacedBy] : []),
        ...ctx.db.sentInPlaceOf(payload.instanceId, uuid),
      ]) {
        places.add(next);
      }
    }
  };

  /**
   * The place an edited message keeps while it waits: the one it was written
   * in, when `replaces` names a send taken back out of the queue for it and
   * nothing written after that one has gone to the session meanwhile.
   * Undefined for a new message, and for one sent again after it failed.
   */
  const placeKept = (replaces: string | undefined): Date | undefined => {
    const before = replaces ? ctx.db.sendRecord(replaces) : undefined;
    if (before?.state !== "cancelled") {
      return;
    }
    const passed = ctx.db
      .sendsIn(before.instanceId, ["pending", "read"])
      .some(
        (send) =>
          send.acceptedAt.getTime() > before.acceptedAt.getTime() &&
          !(send.owedHeld && send.delivery === null)
      );
    return passed ? undefined : before.acceptedAt;
  };

  /** The place of a continued session's opening among what waited for it: the first. Undefined for any other send, and with nothing waiting. */
  const openingPlace = (instanceId: string, uuid: string): Date | undefined => {
    const [first] = ctx.opensContinuation(instanceId, uuid)
      ? ctx.db.owedSends({ instanceId })
      : [];
    return first && new Date(first.acceptedAt.getTime() - 1);
  };

  /** {@link deliverSend}'s session path: the message into the session itself. */
  const deliverToSession = (
    envelope: HubEnvelope<"send">,
    ahead: boolean
    // biome-ignore lint/complexity/noExcessiveCognitiveComplexity: the single send transaction orders refusal, recovery, delivery and persistence.
  ) => {
    // The hub's own word is priced before anything reads the message.
    pricedHubTurn(envelope);
    saidByCawCo(envelope);
    const { instanceId, message } = envelope.payload;
    const { machineId } = envelope;
    const keepAlive = isKeepAlive(message);
    const known = ctx.db.sendRecord(message.uuid);
    if (known) {
      publishSend(known);
      return known;
    }
    // Sent again from a page still showing a failure another page has
    // already sent again: that one is on its way or read, so this is it.
    const instead = sentInstead(envelope.payload);
    if (instead) {
      publishSend(
        ctx.db.recordSend({
          uuid: message.uuid,
          instanceId,
          acceptedAt: new Date(),
          body: externalizeImages(sentFrame(envelope.payload)),
          mode: sendMode(envelope.payload),
          state: "replaced",
          replacedBy: instead.uuid,
        })
      );
      publishSend(instead);
      return instead;
    }
    const refused = keepAlive
      ? undefined
      : ctx.sendRefusal(instanceId, message.origin);
    if (refused?.gone) {
      return problem(409, {
        code: "send-conversation-gone",
        detail: refused.reason,
      });
    }
    // One who may start the session again writes to it while its stop waits for
    // its delegates to end: its own end is asked now, so this goes to the
    // process after it and waits on none of them.
    if (!(refused || keepAlive) && ctx.stopAwaited(instanceId)) {
      const [stopping] = ctx.db.getInstancesByIds([instanceId]);
      if (
        stopping &&
        ctx.startsTurnIn({ ...stopping, status: "stopped" }, message)
      ) {
        ctx.endAhead(instanceId);
      }
    }
    const [target] = ctx.db.getInstancesByIds([instanceId]);
    // The parent's, the conversation's or the reader's word ends an interrupt's hold
    // on the session's item, before anything below asks about it: what the
    // hold kept goes right behind this send.
    if (!(refused || keepAlive)) {
      ctx.workItems.unhold(instanceId, message.origin);
    }
    // Kept, not woken: the session has no process and this sender may not
    // start a turn in it ({@link startsTurnIn}).
    const kept =
      !(refused || keepAlive) &&
      !!target &&
      ctx.wakesForSend(target) &&
      !ctx.startsTurnIn(target, message);
    // A person's or a session's message about to start a turn in a running
    // session whose cache went cold is the moment it is decided: it may
    // move first, the message waiting at the hub until it has
    // (limit-moves.ts `moveAtMessage`; a session at rest is decided at its
    // wake, {@link wakeForSend}).
    if (
      !(refused || keepAlive || ahead) &&
      target &&
      message.origin.kind !== "system" &&
      !ctx.wakesForSend(target) &&
      ctx.startsTurnIn(target, message)
    ) {
      ctx.moveAtMessage(target);
    }
    // Kept, not handed: a turn at its account's limit would only be
    // refused, and one whose session moves first waits for its move.
    const limited =
      !(refused || keepAlive || ahead) &&
      heldAtLimit(instanceId, message.origin, message.uuid);
    // Kept while the owner has its machine paused, its folder is moving, its
    // item is blocked or held or finishing ({@link workHoldOf}): the cut of a retired workspace
    // starts as soon as anything holds this send.
    const { paused, moving, held, blocked, finishing } =
      refused || keepAlive
        ? NO_WORK_HOLD
        : workHoldOf(instanceId, machineId, message.origin, "every-hold");
    const agent = refused ? undefined : ctx.registry.agent(machineId);
    const keptForItsSession = kept || moving || held || finishing || blocked;
    const keptInHub = keptForItsSession || paused;
    // What nobody is left to send again waits for its machine however long
    // that is away (waits-away.ts). Any other is held inside its window (core
    // handover.ts `send`), and kept for its machine alone it waits only on a
    // deadline ({@link waitsWithDeadline}); else it fails, and its sender
    // hears so and decides.
    const away =
      !(refused || agent || keepAlive) &&
      ((waitsAway(message.origin, { kept: false, writerActs }) &&
        ctx.db.machineKnown(machineId)) ||
        (ctx
          .hubStep({ kind: "send", machineId, now: Date.now() })
          .some(
            (command) =>
              command.kind === "send-verdict" && command.verdict === "hold"
          ) &&
          (keptInHub || waitsWithDeadline(machineId, message.uuid))));
    const accepted = Boolean(agent) || away || keptInHub;
    if (agent && !(keptInHub || limited)) {
      if (keepAlive) {
        ctx.db.updateKeepAlive(instanceId, { keepAliveTurn: message.uuid });
      } else {
        ctx.wakeForSend(agent, machineId, instanceId);
      }
    }
    const owed =
      away ||
      keptInHub ||
      (agent !== undefined &&
        !keepAlive &&
        (returning(machineId) ||
          limited ||
          stopStands(instanceId) ||
          (!ahead && sendWaits(instanceId))));
    // Every hand-off is named, so the machine handing one back names which
    // ({@link takeBack}); a keep-alive ping is never handed back.
    const delivery = keepAlive ? undefined : crypto.randomUUID();
    if (delivery) {
      envelope.payload.delivery = delivery;
    }
    // What was sent, as its record keeps it: the hub's line on a moved
    // checkout goes to the agent alone ({@link toldMove}).
    const asSent = envelope.payload;
    if (agent && !owed) {
      toldMove(envelope);
      ctx.machineCalls.sendToMachine(agent, presenced(envelope));
    }
    // Built after the send has gone: the machine is handed the image bytes,
    // the record a reference to them.
    const mode = sendMode(envelope.payload);
    // The record as it stands now: the envelope is changed as it goes on.
    const whole = structuredClone(envelope);
    const outcome = accepted
      ? {
          state: "pending" as const,
          ...(owed ? { owedHeld: true } : {}),
          ...(delivery ? { envelope: whole } : {}),
          // Its hand-off, once it has one ({@link heldAgain}).
          ...(delivery && !owed ? { delivery } : {}),
        }
      : {
          state: "failed" as const,
          reason: refused?.reason ?? machineGoneWords(machineId),
          refusal: refused
            ? (refused.refusal ?? null)
            : { kind: "machine-away" as const, machineId },
          anchor: anchors.get(instanceId) ?? null,
        };
    let record: SentMessageRow = ctx.db.recordSend({
      uuid: message.uuid,
      instanceId,
      acceptedAt:
        (owed &&
          (openingPlace(instanceId, message.uuid) ??
            placeKept(message.replaces))) ||
        new Date(),
      body: externalizeImages(sentFrame(asSent)),
      mode,
      ...(message.replaces ? { replaces: message.replaces } : {}),
      ...outcome,
    });
    if (owed) {
      record = keepHold(record);
    }
    // The person wrote to it: the sidebar's Recent list orders it by this
    // and lists it again after a Done.
    if (accepted && byPerson(message.origin)) {
      ctx.db.noteWrote(instanceId, record.acceptedAt);
    }
    // The send it retries goes first, so a screen folds that row away as
    // this one arrives.
    if (message.replaces) {
      replaceSend(message.replaces, record.uuid);
    }
    publishSend(record);
    // A send that woke its session goes out behind what was kept for it.
    if (agent && owed && !(keptInHub || away || limited)) {
      releaseOwed({ instanceId });
    }
    // Kept at its account's limit: the move it owes, or one another account
    // has room for, is tried now, and the send goes on the account it lands
    // on ({@link AtLimit.lookNow}).
    if (
      agent &&
      limited &&
      !ctx.waitsForContinuation(instanceId, message.uuid)
    ) {
      ctx.lifetime.fork(
        "at-limit look",
        ctx.atLimit.lookNow(
          instanceId,
          "a message to it is held at its account's limit",
          ctx.takenUpBy(target, message.origin)
        )
      );
    }
    if (accepted) {
      // A link it carries hands its receiver the sight of what it names
      // (places.ts `handed`), as its sender's words wrote it.
      ctx.places.handed(
        message.origin,
        instanceId,
        contentText(asSent.message.message.content)
      );
      afterSend(envelope);
    }
    return record;
  };

  /**
   * Whether a session cannot take a send now though its machine is
   * connected: its start stands, kept here (start-holds.ts `sendSpawn`) or on
   * its way and not up, or a send owed before this one has not gone yet.
   */
  const sendWaits = (instanceId: string): boolean =>
    ctx.db.startStands(instanceId) ||
    ctx.db.owedSends({ instanceId }).length > 0;

  /**
   * Whether a send to `instanceId` waits at the hub because of its account's
   * limit: held there until an account takes it (the at-limit controller's
   * hold), where a turn would only be refused; or, moved, its compaction
   * there under way ({@link compactions}), whose steps go first and alone, so
   * Claude Code never joins anything into its `/compact`; or its filing turn
   * at its context threshold (`fileAtThreshold`), a plan of the same
   * kind, so the turn files and does nothing else; or, going on from a
   * summary, its new conversation, which gets what the session is sent
   * meanwhile behind its opening ({@link SendsContext} `waitsForContinuation`).
   * The controller's
   * own word at the reset is not held by its hold; a compaction holds
   * everything but its own steps, which go `ahead` and, handed back by a
   * machine with no process for them, go to the session's next one
   * ({@link releaseOne}). Held by their own compaction, they never went: a
   * session moved at 11:57:34 on 2026-10-22 waited on its filing turn until
   * an interrupt at 12:14:59 stopped it. Its own steps are the plan's two
   * sends by their uuids (`uuid`), not every send of the compaction's
   * origin: a Continue's filing turn, of that origin too, waits behind it.
   */
  const heldAtLimit = (
    instanceId: string,
    origin: NeutralOrigin,
    uuid: string
  ): boolean => {
    // The hub's own word to the process about its move (what it ended, its
    // carry-on) is held by neither hold: it reads with the carry-on, before
    // the filing turn.
    if (
      origin.kind === "system" &&
      (origin.name === LIMIT_ORIGIN || origin.name === MOVE_ENDED_ORIGIN)
    ) {
      return false;
    }
    // Moving before a message starts its turn: what it is sent goes once it
    // has landed (limit-moves.ts `moveAtMessage`).
    if (ctx.movingAtMessage(instanceId)) {
      return true;
    }
    const plan = ctx.db.atLimit.compaction(instanceId);
    if (plan) {
      return !ctx.stepUuids(plan).includes(uuid);
    }
    return (
      ctx.waitsForContinuation(instanceId, uuid) ||
      ctx.db.atLimit.hold(instanceId) !== undefined
    );
  };

  /**
   * What a session held at its account's limit was kept goes, in order, once
   * nothing holds it ({@link heldAtLimit}): the sessions whose owed sends
   * are held for the limit or the compaction after a move, as each hold was
   * last written ({@link keepHold}), each released whole so the sends behind
   * them go too. A send kept for anything else (its session at rest, its
   * machine away) is not the limit's to release, and each look at every
   * session's limit runs this: once it scanned every owed send of every
   * machine, two hundred and more kept for sessions at rest on build-box,
   * and held the hub's loop seconds at each look (probe-kit hub-live-copy).
   */
  const releaseLimitHeld = (): void => {
    // {@link holdOf}'s words for a send {@link heldAtLimit} keeps.
    for (const instanceId of ctx.db.owedSessionsHeld([
      "limit",
      "signin",
      "compacting",
      "filing",
    ] satisfies readonly SendHold[])) {
      releaseOwed({ instanceId });
    }
  };

  /**
   * A send to a machine past its window, as the person reads it (DESIGN.md's
   * error formula): the machine by its name, never its id; what is safe;
   * what to do.
   */
  const machineAwayWords = (machineId: string): string => {
    const name = knownMachineName(machineId);
    return `${name ?? "Its machine"} isn't connected, so this message wasn't delivered. It's kept here: send it again once ${name ?? "the machine"} is back.`;
  };
  /** Why a send to a machine that is not there fails: it is away, or out of the fleet, whose sessions a page can still stand open on. */
  const machineGoneWords = (machineId: string): string =>
    ctx.db.machineKnown(machineId)
      ? machineAwayWords(machineId)
      : awaySendWords.machineRemoved(ctx.machineName(machineId));
  /** A machine's name for a sentence, when this hub knows the machine. */
  const knownMachineName = (machineId: string): string | undefined =>
    ctx.db.machineFacts().some((each) => each.machineId === machineId)
      ? ctx.machineName(machineId)
      : undefined;
  /**
   * A command (an interrupt, a model change) refused for its machine's
   * absence, as the person reads it: the machine by its name, and, inside
   * its window, that it is on its way back.
   */
  const commandAwayWords = (machineId: string): string => {
    const name = knownMachineName(machineId) ?? "The session's machine";
    return ctx.reconnectingFor(machineId) > 0
      ? `${name} is restarting, so that didn't reach it. Try again in a moment.`
      : `${name} isn't connected, so that didn't reach it. Try again once it's back.`;
  };

  /**
   * THE ONE READING of what a session's machine and item hold a send for
   * (its order, {@link holdOf}, {@link owedHeld} and
   * {@link deliverToSession} all read it): its machine's pause, a move of its
   * folder (folder-moves.ts, which releases it as it ends), its item
   * blocked, its item's finish, its item's hold, the workspace of a held item
   * retired and cut again. `first` is what the send is said to wait for.
   *
   * A hold asks for the cut of a retired workspace in two different ways,
   * kept deliberately: `every-hold` (a send arriving, {@link deliverToSession})
   * cuts whenever the item's hold keeps it, whatever else also holds it;
   * `recut-only` (a send already owed, {@link owedHeld}) cuts only when the
   * cut is what it waits for, nothing before it in the order;
   * `words-only` ({@link holdOf}) is a reading and starts nothing.
   */
  const workHoldOf = (
    instanceId: string,
    machineId: string,
    origin: SentMessage["origin"] | undefined,
    cutWhen: "every-hold" | "recut-only" | "words-only"
  ): WorkHolds => {
    const paused = ctx.machinePause.until(machineId) !== undefined;
    const held = !!origin && ctx.workItems.heldFor(instanceId, origin);
    const blocked = ctx.workItems.blockedFor(instanceId);
    const moving = folderMoveHold(instanceId) !== undefined;
    // Kept while a retired workspace is cut again for it: the cut starts now.
    if (cutWhen === "every-hold" && held) {
      ctx.workItems.recutFor(instanceId);
    }
    // Kept while its item finishes: its landing runs, or the turn that
    // called finish_item is still ending. Handed now, it would join that
    // turn and reopen nothing; it goes as the session's next turn.
    const finishing =
      !!origin && ctx.workItems.finishingFor(instanceId, origin);
    const recut =
      held && !!origin && ctx.workItems.recutHold(instanceId, origin);
    const first = firstWorkHold({
      paused,
      moving,
      blocked,
      finishing,
      recut,
      held,
    });
    if (cutWhen === "recut-only" && first === "recut") {
      ctx.workItems.recutFor(instanceId);
    }
    return { paused, moving, held, blocked, finishing, first };
  };

  /**
   * THE RULE THAT NO HOLD IS SILENT: an owed send's hold is written on its
   * record as it is kept ({@link deliverToSession}) and again at every look
   * that keeps it ({@link releaseOne}), with a line in the hub's log when it
   * changes; each hold's words name what releases it (delegation-actions.ts
   * `HOLD_WORDS`). A hub that starts reads each one back
   * (`sayKeptAtStart`). Answers the record as stored.
   */
  const keepHold = (record: SentMessageRow): SentMessageRow => {
    const hold = holdOf(record);
    const kept = hold && storedHold(hold);
    if (!kept || kept === record.hold) {
      return record;
    }
    console.log(
      `[hub] send ${record.uuid} to ${record.instanceId} queued: ${hold}${record.hold ? ` (was ${record.hold})` : ""}`
    );
    return ctx.db.updateSend(record.uuid, { hold: kept }) ?? record;
  };

  /** {@link holdOf}'s word for a send {@link heldAtLimit} keeps. */
  const limitHoldOf = ({ instanceId, uuid }: SentMessageRow): SendWait => {
    // Behind its compaction after a move, or its filing turn at its
    // context threshold, not its old account's limit.
    const plan = ctx.db.atLimit.compaction(instanceId);
    if (plan) {
      return plan.fill ? "filing" : "compacting";
    }
    if (ctx.waitsForContinuation(instanceId, uuid)) {
      return "continuing";
    }
    // Held with no reset to wait for: its credential was refused.
    return ctx.db.atLimit.hold(instanceId)?.until === null ? "signin" : "limit";
  };

  /**
   * Why an owed send waits, in {@link SendWait}'s terms: its session at
   * rest, its account's limit, its compaction after a move or its going on
   * from a summary, its machine's
   * pause, its item's finish or hold, else its machine away, within its
   * grace or offline, else its session's start held ({@link startHold}: an update, or
   * a build older than the hub's), else sends owed before it. Undefined for
   * a send its machine has.
   */
  const holdOf = (record: SentMessageRow): SendWait | undefined => {
    if (!record.owedHeld) {
      return;
    }
    const [row] = ctx.db.getInstancesByIds([record.instanceId]);
    if (row && ctx.keptAsleep(row)) {
      return "resting";
    }
    const { origin } = record.body;
    if (origin && heldAtLimit(record.instanceId, origin, record.uuid)) {
      return limitHoldOf(record);
    }
    return (
      (row && workHoldOf(row.id, row.machineId, origin, "words-only").first) ??
      machineHold(record, row)
    );
  };

  /** {@link holdOf}'s last word: its machine away or its return still worked, its start held, or sends before it. */
  const machineHold = (
    record: SentMessageRow,
    row: InstanceRow | undefined
  ): SendWait => {
    const away = row ? ctx.machinePresence(row.machineId) : undefined;
    if (away && away.kind !== "connected") {
      return away.kind === "reconnecting" ? away.why : "offline";
    }
    if (stopStands(record.instanceId)) {
      return "stopping";
    }
    const place = ctx.db.waitsForPlace(record.instanceId);
    if (place) {
      return place;
    }
    if (!ctx.db.startStands(record.instanceId)) {
      return "behind";
    }
    // A machine away was answered above, by why it is away; a start no hold
    // keeps is on its way, or waits its turn among the hub's own (`paceSpawn`).
    const held = row && ctx.startHold(row.machineId)?.kind;
    return held && held !== "away" ? held : "starting";
  };

  /**
   * A session's send, from its CawCo tools (`handoff`, `start_session`'s
   * opening, a report): checked as a session's send must be, then the one
   * send path ({@link deliverSend}), and what became of it. A send that
   * failed is refused with why.
   */
  const sessionSend = (asked: SessionSendEnvelope, requester: InstanceRow) => {
    const envelope = byIdNow(asked);
    const { payload } = envelope;
    const malformed = normalizeRelayMessage(payload);
    if (malformed) {
      return problem(400, { code: "send-malformed", detail: malformed });
    }
    const { instanceId } = payload;
    const [before] = ctx.db.getInstancesByIds([instanceId]);
    const record = deliverSend({
      ...envelope,
      machineId: envelope.machineId || requester.machineId,
    });
    if (record instanceof ElysiaStatus) {
      return record;
    }
    const reached = reachedNow(steering(payload.message, before), before);
    // No record: the send went nowhere a session holds.
    if (!record) {
      return reached;
    }
    if (record.state === "failed") {
      return problem(404, {
        code: "send-failed",
        detail: record.reason ?? "the send failed",
      });
    }
    const hold = holdOf(record);
    const plan =
      !hold && before && ctx.wakesForSend(before)
        ? relaunchOf(before)
        : undefined;
    return {
      ...holdWords(hold, before),
      ...(plan && plan.kind !== "refused"
        ? { woke: plan.kind === "fresh" ? plan.kind : ("resume" as const) }
        : {}),
      ...reached,
    };
  };

  /** What a running turn does with `message`, sent to session `row`, as its sender is told it. */
  const reachedNow = (
    message: HubEnvelope<"send">["payload"]["message"],
    row: InstanceRow | undefined
  ): Pick<SendDelivery, "above" | "aside" | "busy"> => {
    const { commandAsideFor } = traitsOf(row?.harness);
    const moves =
      commandAsideFor === "person"
        ? byPerson(message.origin)
        : movesCommands(message);
    return {
      busy: !!row && ctx.pulses.get(row.id)?.busy === true,
      ...(message.fromAbove ? { above: true } : {}),
      ...(commandAsideFor === null ? {} : { aside: moves ? "moves" : "waits" }),
    };
  };

  /** A send's hold as its sender is told it: a pause says which machine, until when. */
  const holdWords = (
    hold: SendWait | undefined,
    row: InstanceRow | undefined
  ): Pick<SendDelivery, "hold" | "pause" | "signInUntil"> => {
    if (!hold) {
      return {};
    }
    if (hold === "signin" && row) {
      const line = ctx.db.atLimit.latestEvent(row.id)?.move;
      const until =
        line?.kind === "signed-out" ? signedOutUntil(line) : undefined;
      return until ? { hold, signInUntil: until } : { hold };
    }
    const pause =
      hold === "paused" && row
        ? ctx.machinePause.words(row.machineId)
        : undefined;
    return pause ? { hold, pause } : { hold };
  };

  /**
   * What a machine is owed, handed over once the hold it waited on is over,
   * in the order accepted and each once. A session asleep is woken first, and
   * a stopped one for what may start it again (server.ts `startsTurnIn`),
   * which was sent after its stop ({@link stopGiven}). A failed one is not, so
   * a process that keeps dying is never started again by its own sends: what
   * asked it for a turn failed with it ({@link failWithSession}), and the rest
   * waits for whatever starts it next (a person's message, a restart). A send goes only to a process that
   * is up or starting, and one whose start is still held keeps its sends
   * owed until that start goes (`flushOwedStarts`). Each goes out as
   * accepted now, under a hand-off of its own ({@link takeBack}): what its
   * machine settles at its register never counts it among the sends a
   * restart lost, as it never reached the machine before.
   */
  const releaseOwed = (
    of: { instanceId: string } | { machineId: string }
  ): void => {
    for (const send of ctx.db.owedSends(of)) {
      releaseOne(send);
    }
  };

  /** Whether session `instanceId` is owed a send that asks it for a turn, not only what rides with the next one ({@link keptAtRest}). */
  const owedTurn = (instanceId: string): boolean =>
    ctx.db.owedSends({ instanceId }).some((send) => !keptAtRest(send));

  /**
   * THE PROCESS RULE: a session whose row came to claim a process has one to
   * take what it is owed. The database says so of every path that writes it
   * (db board-log.ts `process_up`: a launch issued, a beat's or a register's
   * promotion, custody's attach, its own `init`), so no path that brings a
   * process up has to remember this: it is a process event (machine-calls.ts
   * `processEvent`, which ends a wait for one), and what is owed goes now, in
   * the order accepted ({@link releaseOwed}). Sessions whose start failed
   * while their process lived on, re-attached by their machine's custody and
   * promoted by its next beat, never read their briefs: owed sends stayed
   * "behind" through the promotion (2026-12-02).
   */
  const processUp = (instanceId: string): void => {
    ctx.machineCalls.processEvent(instanceId);
    releaseOwed({ instanceId });
  };

  /**
   * Whether an owed send stays kept for its session's account limit, its
   * machine's pause, or the rest of its item's holds. Held for
   * its workspace's turn or cut, the wait that releases it is asked for
   * here too, as the send path asks for it ({@link workHoldOf}).
   */
  const owedHeld = (
    instanceId: string,
    machineId: string,
    origin: SentMessage["origin"],
    uuid: string
  ): boolean =>
    heldAtLimit(instanceId, origin, uuid) ||
    workHoldOf(instanceId, machineId, origin, "recut-only").first !== undefined;

  /**
   * `send` is owed to a session compacting after a move (a step of it, or
   * the hub's word that goes with its carry-on) whose process is gone: it
   * ended, or never came up, before it took the step, so nothing the person
   * sees would start it, and what waits behind the compaction would wait for
   * an interrupt. The hub starts it again on its conversation (a wake, as a
   * send's, {@link wakeForSend}) and says so on the move's line. True when
   * it did; what is owed goes once it is up.
   */
  const relaunchForStep = (
    send: SentMessageRow,
    row: ReturnType<typeof ctx.db.getInstancesByIds>[number],
    agent: NonNullable<ReturnType<typeof ctx.registry.agent>>
  ): boolean => {
    const plan = ctx.db.atLimit.compaction(send.instanceId);
    if (!(plan && ctx.wakesForSend(row))) {
      return false;
    }
    console.info(
      `[at-limit] ${ctx.sessionName(row)}'s process ended before it took its ${ctx.stepWords(plan.stage)}, so the hub starts it again on ${ctx.accountWords(row.accountId)} to take it; what waits behind the compaction goes once that ends.`
    );
    if (plan.move) {
      const move = { ...plan.move, relaunched: true as const };
      ctx.db.atLimit.patchCompaction(plan.instanceId, { move });
      ctx.sayCompaction(
        { ...plan, move },
        plan.stage === "compacting" ? "compacting" : "filing"
      );
    }
    ctx.wakeForSend(agent, row.machineId, row.id);
    return true;
  };

  /**
   * An owed send its machine was handed once, as that machine had fallen
   * silent ({@link holdUnheard}): its hand-off still stands on its record.
   * Whether its session took it is read off the transcript before it goes
   * again; every other owed send has none, never handed or decided since.
   */
  const heldAgain = (send: SentMessageRow): boolean =>
    send.owedHeld && send.delivery !== null;

  /** The session's sends still pending that were accepted before `send`. */
  const sendsBefore = (send: SentMessageRow): SentMessageRow[] =>
    ctx.db
      .sendsIn(send.instanceId, ["pending"])
      .filter(
        (one) =>
          one.uuid !== send.uuid &&
          one.acceptedAt.getTime() <= send.acceptedAt.getTime()
      );

  /**
   * Whether `send` waits for its machine's word on it: a transcript read is
   * deciding it; the process that outlived its agent may have it, handed
   * before or held again, and has yet to say what it holds
   * ({@link inCustody}); or it answers a prompt
   * its machine has yet to say stands ({@link promptsSaidOn}).
   */
  const waitsWord = (send: SentMessageRow): boolean =>
    deciding.has(send.uuid) || custodyUnsaid(send) || answersUnsaid(send);

  /** Whether the process of `send`'s session, which outlived its agent, may have it and has yet to say what it holds; never one with no process. */
  const custodyUnsaid = (send: SentMessageRow): boolean => {
    if (
      inCustody.get(send.instanceId)?.told !== false ||
      send.held ||
      (send.owedHeld && !heldAgain(send))
    ) {
      return false;
    }
    const [row] = ctx.db.getInstancesByIds([send.instanceId]);
    return row !== undefined && !WOKEN_BY_OWED.has(row.status);
  };

  /**
   * Whether `machineId` is connected again and its return not yet worked
   * (agent-socket/machine-return-steps.ts): its register's last step ends its
   * window (core handover.ts), and hands over what it is owed. Sessions of
   * it come up before that, so a release each of them asks for
   * ({@link processUp}) would overtake what the machine was handed before it
   * went, still to be handed again or decided.
   */
  const returning = (machineId: string): boolean =>
    ctx.registry.agent(machineId) !== undefined &&
    ctx.machinePresence(machineId).kind !== "connected";

  /**
   * Machines that have beaten on the connection they have now: an agent says
   * its open prompts, and each one's end the hub missed, right behind its
   * register and ahead of its first beat (agent session.ts `replayOpenAsks`),
   * and what is owed to its sessions can go while its return is still worked
   * ({@link processUp}).
   */
  const promptsSaidOn = new Set<string>();

  /** Whether `send` answers a harness's own prompt, kept as the hub's, that its machine has yet to say it still holds ({@link promptsSaidOn}). */
  const answersUnsaid = (send: SentMessageRow): boolean => {
    const ask = answeredAskOf(send);
    const machineId = ctx.db.getInstancesByIds([send.instanceId])[0]?.machineId;
    return (
      ask !== undefined &&
      machineId !== undefined &&
      !promptsSaidOn.has(machineId) &&
      ctx.hubAsks.ofPrompt(ask)
    );
  };

  /** A machine's beat: what it holds open is said, so an answer that waited on that word goes ({@link promptsSaidOn}). */
  const promptsSaid = (machineId: string): void => {
    if (!promptsSaidOn.has(machineId)) {
      promptsSaidOn.add(machineId);
      releaseOwed({ machineId });
    }
  };

  /** A machine's connection ended: its prompts are to be said again. */
  const promptsUnsaid = (machineId: string): void => {
    promptsSaidOn.delete(machineId);
  };

  /**
   * An answer the hub still keeps, given where it belongs instead
   * (asks.ts `standing`): `give` hands it to the prompt its process still
   * holds, and answers whether it took it. Nothing hands the message over
   * meanwhile; taken, the message is let go, else it waits as it did.
   */
  const givenThere = (
    uuid: string,
    give: Effect.Effect<boolean, unknown>
  ): void => {
    const row = ctx.db.sendRecord(uuid);
    if (!row || deciding.has(uuid)) {
      return;
    }
    deciding.add(uuid);
    ctx.lifetime.fork(
      "an answer given at its prompt",
      give.pipe(
        Effect.tap((took) =>
          Effect.sync(() => {
            const now = ctx.db.sendRecord(uuid);
            if (took && now?.state === "pending") {
              withdrawOwed(now);
            }
          })
        ),
        Effect.ensuring(
          Effect.sync(() => {
            decidedNow(uuid);
            releaseOwed({ instanceId: row.instanceId });
          })
        )
      )
    );
  };

  /** An answer the hub still keeps whose question its machine settled first: it ends, saying so, and never reaches the session. */
  const answerClosed = (uuid: string): void => {
    const row = ctx.db.sendRecord(uuid);
    // One on its way to its prompt is the answer its machine settled it with.
    if (
      deciding.has(uuid) ||
      row?.state !== "pending" ||
      !ctx.db.takeOwedSend(uuid)
    ) {
      return;
    }
    const [to] = ctx.db.getInstancesByIds([row.instanceId]);
    failSend(
      row,
      awaySendWords.askClosedThere(to ? ctx.machineName(to.machineId) : "")
    );
  };

  /**
   * The person takes back their send `row` from where they wrote it: one the
   * hub keeps is cancelled here, and an answer's question asked again
   * (asks.ts `takenBack`) in the same step; one its machine has is
   * withdrawn there ({@link withdrawPending}).
   */
  const takeBackYours = async (
    row: SentMessageRow,
    machineId: string
  ): Promise<"withdrawn" | "started"> => {
    const ask = answeredAskOf(row);
    if (ask === undefined) {
      return await withdrawPending(row, machineId);
    }
    return ctx.db.atomically(() => {
      if (!(takesBack(row) && withdrawOwed(row))) {
        throw new Error(awaySendWords.answerGone);
      }
      ctx.hubAsks.takenBack(ask);
      return "withdrawn" as const;
    });
  };

  /**
   * One owed send, as {@link releaseOwed} hands it over; one that stays
   * owed has its hold written again ({@link keepHold}).
   */
  const releaseOne = (send: SentMessageRow): void => {
    // An ask settled or handed on meanwhile is let go: it never arrives as
    // an open one.
    if (askOver(send) ? withdrawOwed(send) : handOwed(send)) {
      return;
    }
    const still = ctx.db.sendRecord(send.uuid);
    if (still?.state === "pending" && still.owedHeld) {
      keepHold(still);
    }
  };

  /**
   * The agent `row`'s session can be handed what it is owed through, once its
   * machine's return is worked ({@link returning}): what it had before goes,
   * or is decided, ahead of anything that waited behind it.
   */
  const agentOf = (row: Pick<InstanceRow, "machineId"> | undefined) =>
    row && !returning(row.machineId)
      ? ctx.registry.agent(row.machineId)
      : undefined;

  /** {@link releaseOne}'s hand: true once the send has left the hub's keeping (handed, moved or failed). */
  const handOwed = (send: SentMessageRow): boolean => {
    // Owed with no envelope to hand: one that kept none and whose owed
    // envelope did not read when migration 0421 folded it into `envelope`
    // (its record's `owed_unread`). It stays owed, never handed or carried
    // on with an envelope made up for it.
    // Nor one a stop ends: it waits for that stop's process to be gone, never
    // for another ({@link stopOver}).
    const envelope =
      send.envelope && !send.endedByStop && keptSend(send.envelope);
    if (!envelope) {
      return false;
    }
    const [row] = ctx.db.getInstancesByIds([send.instanceId]);
    // Owed to a session whose work a continuation took on: it goes there.
    if (row?.continuedInto) {
      moveOwedSend(send, envelope);
      return true;
    }
    const agent = agentOf(row);
    if (!(row && agent)) {
      return false;
    }
    // A compaction's own step whose session's process ended before it took
    // it: the hub moved it and owes it that step, so it starts it again
    // there ({@link relaunchForStep}); the step goes once it is up.
    // Kept for a session nothing owed may wake: it waits for a send that may.
    // Handed back by a machine with no process for it: it waits for the
    // session's next one (machine-calls.ts `waitingForProcess`).
    if (
      relaunchForStep(send, row, agent) ||
      ctx.keptAsleep(row) ||
      ctx.machineCalls.waitingForProcess.has(send.instanceId)
    ) {
      return false;
    }
    // Kept while its account is at its limit: it goes once that is over.
    // Kept while its machine is paused, or an interrupt holds its item
    // against this sender: it goes once the pause ends, or one who may wake
    // it writes to it.
    const { origin } = envelope.payload.message;
    if (owedHeld(send.instanceId, row.machineId, origin, send.uuid)) {
      return false;
    }
    if (decidedFirst(send, row)) {
      return false;
    }
    const refused = ctx.sendRefusal(send.instanceId, origin);
    if (refused) {
      ctx.db.takeOwedSend(send.uuid);
      failSend(send, refused.reason, refused.refusal);
      return true;
    }
    if (WOKEN_BY_OWED.has(row.status)) {
      ctx.wakeForSend(agent, row.machineId, send.instanceId);
    }
    return handToProcess(agent, send, envelope);
  };

  /**
   * Whether something is still to be decided before owed `send` goes to
   * `row`'s session, asked for here where nothing else asks: it goes once that
   * is known, so nothing goes out of its order or twice.
   */
  const decidedFirst = (
    send: SentMessageRow,
    row: Pick<InstanceRow, "status">
  ): boolean => {
    // Behind one whose session may have had it already, or whose ask may be
    // closed.
    const before = sendsBefore(send);
    if (before.some(waitsWord) || waitsWord(send)) {
      return true;
    }
    // With no process, what it was handed before and never read is no
    // process's: it is decided first, and what is owed of it goes ahead.
    if (WOKEN_BY_OWED.has(row.status) && before.some((one) => !one.owedHeld)) {
      settlePending(send.instanceId, UNREAD.ended, "owe");
      return true;
    }
    if (heldAgain(send)) {
      settlePending(send.instanceId, HELD_AGAIN, "owe", heldAgain);
      return true;
    }
    return false;
  };

  /** `send` handed over once its session has a process up or starting that no stop is still to end, and no start held; else it stays owed for that. True when handed. */
  const handToProcess = (
    agent: NonNullable<ReturnType<typeof ctx.registry.agent>>,
    send: SentMessageRow,
    envelope: HubEnvelope<"send">
  ): boolean => {
    const [now] = ctx.db.getInstancesByIds([send.instanceId]);
    if (
      ctx.db.owesSpawn(send.instanceId) ||
      !(now && (now.status === "running" || now.status === "starting")) ||
      stopStands(send.instanceId) ||
      !ctx.db.takeOwedSend(send.uuid)
    ) {
      return false;
    }
    handReleased(agent, send, envelope);
    return true;
  };

  /**
   * An owed send handed to its machine as its hold ends ({@link releaseOne}),
   * under a hand-off of its own, the hub's line in it when it is the first
   * message since CawCo moved its checkout ({@link toldMove}). Its
   * record keeps it whole as handed (`envelope`, with this hand-off and that
   * line), in the same write as its new hand-off: what a machine that comes
   * back is handed again (`handAgain`), and what a fold or a
   * hand-back owes again, is the send as it was last handed, never as it
   * was accepted. Its row is still drawn from its words as sent (`body`):
   * that line is the agent's alone.
   *
   * The hub's own word is priced again as it goes ({@link pricedHubTurn}): one
   * taken to start a turn while its session was warm, and handed over long
   * after, is a note its next turn reads, on its record too. What finishes work
   * set going there starts its turn however long it waited.
   */
  const handReleased = (
    agent: NonNullable<ReturnType<typeof ctx.registry.agent>>,
    send: SentMessageRow,
    envelope: HubEnvelope<"send">
  ): void => {
    const delivery = crypto.randomUUID();
    envelope.payload.delivery = delivery;
    toldMove(envelope);
    const asked = envelope.payload.message.shouldQuery;
    pricedHubTurn(envelope);
    const { shouldQuery } = envelope.payload.message;
    changeSend(send, {
      acceptedAt: new Date(),
      delivery,
      envelope,
      ...(shouldQuery === asked
        ? {}
        : {
            body: { ...send.body, shouldQuery },
            mode: sendMode(envelope.payload),
          }),
    });
    ctx.machineCalls.sendToMachine(agent, presenced(envelope));
  };

  /** Sends kept for `machineId`, failed as any send to an absent machine is: on its row, with its retry. */
  const failAway = (machineId: string, sends: SentMessageRow[]): void => {
    for (const send of sends) {
      if (ctx.db.takeOwedSend(send.uuid)) {
        failSend(send, machineAwayWords(machineId), {
          kind: "machine-away",
          machineId,
        });
      }
    }
  };

  /**
   * The person's sends handed to `machineId` after its last word, held here
   * again as it reads offline: a computer asleep keeps its connection open,
   * so what was sent to it meanwhile went nowhere. Owed, each waits and is
   * taken back or edited as one written while it was offline. Its hand-off
   * stays on its record ({@link heldAgain}), as the machine may have had it.
   */
  const holdUnheard = (machineId: string): void => {
    const heard = ctx.db.machineSeen(machineId) ?? Number.POSITIVE_INFINITY;
    for (const send of ctx.db.pendingSends()) {
      const { origin } = send.body;
      if (
        origin &&
        byPerson(origin) &&
        !(send.owedHeld || send.held || send.endedByStop) &&
        send.acceptedAt.getTime() > heard &&
        ctx.db.getInstancesByIds([send.instanceId])[0]?.machineId ===
          machineId &&
        ctx.db.oweUnheard(send.uuid)
      ) {
        publishSend(keepHold(ctx.db.sendRecord(send.uuid) ?? send));
      }
    }
  };

  /**
   * A machine past its grace: it reads offline from here. The asks its
   * sessions were to answer are the person's, and the messages that handed
   * them over are let go. What nobody is left to send again waits on
   * (waits-away.ts); any other fails as a send to an absent machine does, but
   * for a start an update still holds.
   */
  const failOwedAway = (machineId: string): void => {
    holdUnheard(machineId);
    // What a paused machine was owed waits for the pause's end, its agent
    // away or not: the end hands it over once the agent is back.
    if (ctx.machinePause.until(machineId) !== undefined) {
      return;
    }
    ctx.asksOfAway(machineId);
    for (const send of ctx.db.owedSends({ machineId }).filter(askOver)) {
      withdrawOwed(send);
    }
    const kept = ctx.db.owedSends({ machineId }).filter(waitsOnMachine);
    failAway(
      machineId,
      kept.filter((send) => !waitsHoweverLong(send))
    );
    for (const send of kept.filter(waitsHoweverLong)) {
      keepHold(send);
    }
    // Law `owed-send-machine-has-deadline`, at the window's end: the machine
    // reads offline with no deadline now, so nothing its sender can make
    // again waits on it. Broken (one kept for it as those failed), it is
    // logged and filed, and what still waits ends as those did, failed on its
    // row with its retry.
    const left = ctx.db
      .owedSends({ machineId })
      .filter((send) => waitsOnMachine(send) && !waitsHoweverLong(send));
    if (
      !ctx.laws.holds(
        left.length === 0,
        "owed-send-machine-has-deadline",
        () =>
          `Machine ${machineId} reads offline with no deadline, and ${left.length} send(s) kept for it that their senders can make again still wait on it: ${left.map((send) => send.uuid).join(", ")}.`,
        () => ({ machine: machineId })
      )
    ) {
      failAway(machineId, left);
    }
  };

  /** Whether a send is the person's own words or act (core `byPerson`). */
  const personsOwn = ({ body: { origin } }: SentMessageRow): boolean =>
    !!origin && byPerson(origin);

  /**
   * Whether session `id` can send its words again when they did not go: it
   * hears so ({@link tellSender}), in this turn or its next. One gone, over,
   * gone on elsewhere or done with its work item can't, nor, as far as the hub
   * can tell, one whose own machine is away: a message kept too long does less
   * harm than one lost.
   */
  const writerActs = (id: string | undefined): boolean => {
    const [row] = id ? ctx.db.getInstancesByIds([id]) : [];
    return (
      row !== undefined &&
      !(OVER_STATUSES.has(row.status) || row.continuedInto) &&
      !ctx.itemEnded(row) &&
      ctx.machinePresence(row.machineId).kind === "connected"
    );
  };

  /** Whether an owed send waits for its machine however long it is away (waits-away.ts). */
  const waitsHoweverLong = ({ body: { origin } }: SentMessageRow): boolean =>
    !!origin && waitsAway(origin, { kept: true, writerActs });

  /** Whether `send` hands its session an ask that is no longer that session's to answer: settled, or the person's since (ask-routing.ts `askStands`). */
  const askOver = ({ body: { origin }, instanceId }: SentMessageRow): boolean =>
    origin?.kind === "peer" &&
    origin.ask !== undefined &&
    !ctx.askStands(origin.ask, instanceId);

  /**
   * THE END OF A NOTICE OWED TO A SESSION NOTHING WILL WAKE (owed-ends.ts
   * `owedNoticeEnd`): each owed notice whose session never runs again, or
   * that waited past the bound, is taken off what is owed, so nothing hands
   * it meanwhile, and fails with why, as a send to a machine past its grace
   * does ({@link failOwedAway}). Each session whose notices one look ended
   * keeps one line in its transcript ({@link noteUnsent}). `of`: a session
   * as it ends (ask-routing.ts `forgetPending`), or every owed send, at the
   * hub's start and each hour after (server.ts).
   */
  const endOwedNotices = (of: { instanceId: string } | "every"): void => {
    const now = Date.now();
    const sends = ctx.db.owedSends(of);
    if (sends.length === 0) {
      return;
    }
    const rows = new Map(
      ctx.db
        .getInstancesByIds([...new Set(sends.map((send) => send.instanceId))])
        .map((row) => [row.id, row])
    );
    const ended = new Map<string, { count: number; why: UnsentWhy }>();
    for (const send of sends) {
      const why = owedNoticeEnd(
        { acceptedAt: send.acceptedAt.getTime(), origin: send.body.origin },
        rows.get(send.instanceId),
        now
      );
      if (!(why && ctx.db.takeOwedSend(send.uuid))) {
        continue;
      }
      failSend(send, unsentWords.reason(why, OWED_NOTICE_DAYS));
      ended.set(send.instanceId, {
        count: (ended.get(send.instanceId)?.count ?? 0) + 1,
        why,
      });
    }
    for (const [instanceId, { count, why }] of ended) {
      noteUnsent(instanceId, rows.get(instanceId), count, why);
    }
  };

  /**
   * The session's one line for the notices one look ended
   * ({@link endOwedNotices}): how many and why, kept on its row and folded
   * into what its screens show now, and said in the hub's log. A session the
   * hub holds no row of has its log line alone.
   */
  const noteUnsent = (
    instanceId: string,
    row: PublicInstanceRow | undefined,
    count: number,
    why: UnsentWhy
  ): void => {
    const content = unsentWords.line(count, why, OWED_NOTICE_DAYS);
    console.info(
      `[sends] ${row ? ctx.sessionName(row) : instanceId} (${instanceId}): ${content}`
    );
    const line = {
      at: Date.now(),
      id: `unsent-${crypto.randomUUID()}`,
      content,
    };
    if (row && ctx.db.noteUnsentLine(row.id, line)) {
      ctx.transcripts.line(row.id, unsentLine(row, line), row.harness);
    }
  };

  /**
   * Whether an owed send waits on its machine: not one kept for a session at
   * rest, nor at its account's limit (it goes once the limit is over or the
   * session has moved, its machine back by then), nor while its folder moves
   * (the move waits for its machines, and releases it as it ends), nor one
   * whose session's start stands: it goes once that start does.
   */
  const waitsOnMachine = (send: SentMessageRow): boolean => {
    const [row] = ctx.db.getInstancesByIds([send.instanceId]);
    const { origin } = send.body;
    return !(
      ctx.db.startStands(send.instanceId) ||
      (row && ctx.keptAsleep(row)) ||
      folderMoveHold(send.instanceId) !== undefined ||
      (origin && heldAtLimit(send.instanceId, origin, send.uuid))
    );
  };

  /**
   * Law `owed-send-machine-has-deadline` (core invariant.ts), where a send is
   * kept for its machine and its sender can make it again ({@link deliverToSession}):
   * that machine reads paused, or reconnecting with its window's deadline
   * ahead ({@link reconnectingFor}), never offline with no deadline, which
   * nothing would ever end. Broken, it is logged and filed, and the send is not
   * kept for the machine: it fails on its row as a send to an absent
   * machine does, kept there with its retry.
   *
   * Born red, once: dad89261b^ with this check laid on, a hub just started
   * (its grace for every machine) and a machine last heard an hour ago; a
   * person's send to its session: "[law] Law broken:
   * owed-send-machine-has-deadline. … Send red-send was about to be kept for
   * machine red-machine, which reads offline with no deadline: no socket, no
   * reconnecting window ahead, no pause." The grace kept it while
   * `reconnectingFor` read the machine's last word. This tree, the same
   * run: "send red-send to red-e queued: hub", no law.
   */
  const waitsWithDeadline = (machineId: string, uuid: string): boolean =>
    ctx.laws.holds(
      ctx.machinePause.until(machineId) !== undefined ||
        ctx.reconnectingFor(machineId) > 0,
      "owed-send-machine-has-deadline",
      () =>
        `Send ${uuid} was about to be kept for machine ${machineId}, which reads offline with no deadline: no socket, no reconnecting window ahead, no pause.`,
      () => ({ send: uuid, machine: machineId })
    );

  /**
   * What stops marked in `machineId`'s sessions, settled where no stop stands
   * ({@link stopOver}): a hub that ended right after a stop's confirmation
   * left it, and only now is the machine there to read its transcript.
   */
  const stopsOverOn = (machineId: string): void => {
    const marked = ctx.db.pendingSends().filter((send) => send.endedByStop);
    for (const instanceId of new Set(marked.map((send) => send.instanceId))) {
      if (ctx.db.ownedInstance(instanceId, machineId)) {
        stopOver(instanceId);
      }
    }
  };

  /**
   * What `machineId` was handed on a connection before this one for sessions
   * it does not name now: it has no process for them, so none of it is on its
   * way. Each is decided against its transcript and owed again, whatever its
   * session's row claims (a start that was sent and lost with the link still
   * reads as starting). One whose process outlived the agent is custody's.
   */
  const loseUnnamed = (machineId: string, named: ReadonlySet<string>): void => {
    const lost = new Set(
      ctx.db
        .pendingSends()
        .filter((send) => handedEnvelope(send) !== undefined)
        .map((send) => send.instanceId)
    );
    for (const instanceId of lost) {
      if (
        !(named.has(instanceId) || inCustody.has(instanceId)) &&
        ctx.db.ownedInstance(instanceId, machineId)
      ) {
        settlePending(instanceId, UNREAD.lost, "owe");
      }
    }
  };

  /** The envelope of a send its machine was handed, which no process is known to hold, no stop ends and no ask's end has made stale ({@link handAgain}). */
  const handedEnvelope = (
    send: SentMessageRow
  ): HubEnvelope<"send"> | undefined =>
    send.owedHeld ||
    send.held ||
    send.endedByStop ||
    askOver(send) ||
    !(send.delivery && send.envelope)
      ? undefined
      : keptSend(send.envelope);

  /**
   * The machine registered again: every send a session it runs was handed
   * and has not read goes again, in the order accepted, under its own
   * hand-off. One handed on a link that dropped may never have reached the
   * machine: on 2026-10-20 a delegate's brief, handed 143 ms before its
   * machine's link was cut, stayed pending while its session sat idle, and
   * its item never started (link-under-load lane 11). The agent takes a
   * send it had already as had, never as a second turn (session.ts
   * `#handedBefore`): taken, it says so; held by its process, it says that.
   * A send owed is not handed here: it goes when its hold ends. Nor is one
   * its harness has said it holds (`held`): a process has it. An agent that
   * restarted adopts a live Claude process and tells the hub which sends its
   * CLI holds (claude.ts `adopt`, MESSAGES_HELD), but keeps none of them as
   * its own hand-offs, so one handed again here would reach that CLI twice.
   * Nor one a stop ends ({@link stopsOverOn}).
   */
  const handAgain = (machineId: string, instanceIds: string[]): void => {
    const agent = ctx.registry.agent(machineId);
    if (!agent) {
      return;
    }
    stopsOverOn(machineId);
    // Its reads count anew from its return: they failed before for its being away.
    for (const [instanceId, reads] of settleBackoff) {
      if (reads.machineId === machineId) {
        settleBackoff.delete(instanceId);
      }
    }
    let again = 0;
    for (const instanceId of instanceIds) {
      for (const send of ctx.db.sendsIn(instanceId, ["pending"])) {
        const envelope = handedEnvelope(send);
        if (!envelope) {
          continue;
        }
        ctx.machineCalls.sendToMachine(agent, presenced(envelope));
        again += 1;
      }
    }
    loseUnnamed(machineId, new Set(instanceIds));
    if (again > 0) {
      console.info(
        `[hub] ${ctx.machineName(machineId)} is back: ${again} unread send(s) handed to it again under their own hand-offs`
      );
    }
  };
  return {
    answerClosed,
    carryYours,
    notCarried,
    machineRemoved,
    givenThere,
    handAgain,
    handoffs,
    promptsSaid,
    promptsUnsaid,
    takeBackYours,
    anchors,
    unanswered,
    publishSend,
    changeSend,
    sendsPending,
    failSend,
    interruptedTurns,
    noteInterrupt,
    stoppedByPerson,
    stoppedInTurn,
    turnsWritten,
    turnUnderWay,
    notesOnly,
    turnOver,
    settleBackoff,
    settlePending,
    losePending,
    takeBack,
    inCustody,
    decideCustody,
    oweBack,
    withdrawOwed,
    withdrawPending,
    reclaimUnread,
    takeSendSignal,
    takeTaken,
    keptSends,
    observeTurn,
    sendLines,
    sentFrame,
    byIdNow,
    deliverSend,
    continuationNow,
    personsMessage,
    presenced,
    deliverToSession,
    releaseLimitHeld,
    commandAwayWords,
    sessionSend,
    releaseOwed,
    owedTurn,
    failWithSession,
    settleEnded,
    stopGiven,
    stopOver,
    releaseOne,
    processUp,
    failOwedAway,
    endOwedNotices,
  };
};
