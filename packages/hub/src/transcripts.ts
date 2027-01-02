/**
 * Every session's transcript, built once, here.
 *
 * The hub folds each session's frames into blocks as they arrive — whether
 * or not anyone is watching — so opening a session is a page read off what is
 * already built, and every client renders the same blocks (`TranscriptBuilder`,
 * @cawco/core). A session the hub has not built since it started is read from
 * its machine on its first frame or its first page, its newest window alone,
 * and the frames that arrive during that read are held and folded in behind
 * it. Older windows are read as pages reach back past what is held, each put
 * in front of it (`TranscriptBuilder.prepend`), so opening or paging a
 * transcript costs its machine and the hub the window, never the whole
 * conversation. A transcript
 * read again (a rewind, a continuation folded in, frames lost, a process gone
 * with its machine's agent, that agent on a new build) is merged into what is
 * built, never put in its place (`TranscriptBuilder.merge`): the order is the
 * stored conversation's, and what the merge changed goes out as events like
 * any fold's. Such a read goes back, window by window, to a row held before
 * whatever was missed, so nothing is left out between the two; one that would
 * have to go back too far starts the transcript again instead
 * ({@link JOIN_WINDOWS}).
 *
 * What a fold changes goes out on the session's Ledger stream as one
 * `transcript` frame of events, sequenced like everything else the stream
 * carries: a client that fetched a page at `seq` applies the events after it
 * and has exactly what the hub has.
 */
import type { FramePayload } from "@cawco/core/frames";
import type { HarnessKind } from "@cawco/core/harness/kinds";
import type { SessionCommands, SessionTooling } from "@cawco/core/protocol";
import {
  type NeutralMessage,
  type SendRecord,
  type SessionMessage,
  STREAM_SO_FAR,
} from "@cawco/core/session-messages";
import { shortId } from "@cawco/core/short-id";
import type { SessionStreamFrame } from "@cawco/core/stream";
import type {
  TranscriptEvent,
  TranscriptPage,
  TranscriptStreamFrame,
  TranscriptWhere,
} from "@cawco/core/transcript-types";
import type { TurnCut } from "@cawco/core/turn-cuts";
import type { HubLifetimeShape } from "./lifetime";
import { type HubLine, TRANSCRIPT_PAGE, TranscriptBuilder } from "./transcript";

/**
 * Where the next older window of a transcript is read: in which of its
 * conversations (the ones it went on from, oldest first, then its own) and
 * before which entry there (null: that conversation's newest window).
 */
export interface HistoryCursor {
  before: string | null;
  conversation: number;
}

/** A stored transcript's newest window as its machine answered, or why it could not. */
export type HistoryRead =
  | {
      entries: SessionMessage[];
      /** The hub's own lines, placed by the builder after the rows each followed ({@link HubLine}). */
      lines: HubLine[];
      /** The window before this one; null when this one reaches the start. */
      older: HistoryCursor | null;
      records: Record<string, SendRecord>;
      where: TranscriptWhere;
    }
  | HistoryFault;

/** An older window of a stored transcript, or why it could not be read. */
export type OlderRead =
  | {
      entries: SessionMessage[];
      older: HistoryCursor | null;
      records: Record<string, SendRecord>;
    }
  | HistoryFault;

/**
 * Why a stored transcript could not be read. `refused`: its machine refuses
 * the harness CLI it reads the conversation through (history.ts
 * `refusedRead`), until it runs one CawCo runs. `updating`: an install of
 * that CLI runs there now, and no server of it could answer meanwhile.
 */
export interface HistoryFault {
  fault: "missing" | "offline" | "timeout" | "failed" | "refused" | "updating";
  /** On `refused` and `updating`: the harness whose CLI the read waits on, on `machineId`. */
  harness?: HarnessKind;
  /** On `offline`: the sends the hub keeps for the session, which its machine's transcript holds none of (history.ts `keptSends`). */
  kept?: SendRecord[];
  machineId?: string;
  message: string;
}

export interface TranscriptPorts {
  /**
   * Keeps where one of the hub's lines, `lineId`, stands: after the rows
   * `after` names, the nearest first, as it was first placed (live, or by a
   * read that placed it by its clock). Every later read puts it there.
   */
  readonly anchor: (
    instanceId: string,
    lineId: string,
    after: readonly string[]
  ) => void;
  /** The commit the agent on `machineId` runs, as it last registered. */
  readonly build: (machineId: string) => string | undefined;
  /**
   * What the session's newest `init` listed behind `/`, as its row keeps it
   * (db `instanceCommands`): a transcript built from its stored file, which
   * holds no `init` for a Claude session, starts from it.
   */
  readonly commands: (instanceId: string) => SessionCommands | undefined;
  /**
   * No place a client holds in the session's stream now resumes
   * (stream-shape.ts `cut`): a resume from a page read before is answered
   * with `stream.reset`, and so is a follower's once its next event comes
   * past the hole this leaves.
   */
  readonly cutStream: (instanceId: string) => void;
  /**
   * Every turn of the session the hub cut, and why (db `turnCuts`): a
   * transcript built from its stored file says each one's cause where its
   * harness wrote "rejected" or "aborted".
   */
  readonly cuts: (instanceId: string) => TurnCut[];
  /**
   * Whether the session is being deleted (its row's end intent is a
   * delete): what its process still says as it goes is no transcript of it.
   */
  readonly deleting: (instanceId: string) => boolean;
  /** Whether `instanceId`'s call `toolId` was denied at its ask (db asks.ts `denied`). */
  readonly denied: (instanceId: string, toolId: string) => boolean;
  /** Whether a dashboard follows the session's stream. */
  readonly followed: (instanceId: string) => boolean;
  /** The session's stream head: the seq a page is consistent with. */
  readonly head: (instanceId: string) => number;
  /** This hub's run, the numbering {@link head} counts in (`TranscriptPage.hubRun`). */
  readonly hubRun: string;
  /**
   * Whether the session's turn is inside a call, by its agent's newest word
   * (core `pulseInCall`): what a transcript built while one runs starts from,
   * as its stored file says nothing of it.
   */
  readonly inCall: (instanceId: string) => boolean;
  /** The session whose stored conversation on `machineId` is `sessionKey`, run by `harness`, if the hub keeps one. */
  readonly instanceOf: (
    machineId: string,
    harness: HarnessKind,
    sessionKey: string
  ) => string | undefined;
  /**
   * The hub's laws (laws.ts): a law broken while a frame folds drops what
   * is built ({@link TranscriptPorts.reset}), and while a stored transcript
   * is built fails that read (`raise`); either way it is logged by name and
   * filed for an agent.
   */
  readonly laws: {
    readonly hold: <T>(read: () => T) => T | undefined;
    readonly raise: <T>(read: () => T) => T;
  };
  /** Runs the idle sweep until the hub closes. */
  readonly lifetime: HubLifetimeShape;
  /** Whether the session has a process the hub believes is running. */
  readonly live: (instanceId: string) => boolean;
  /** The session's newest stored window and the records of its sends, cut after `at` when given. */
  readonly readHistory: (
    instanceId: string,
    at: string | undefined,
    signal: AbortSignal
  ) => Promise<HistoryRead>;
  /** The window of the session's stored transcript `cursor` names, and the records of its sends. */
  readonly readOlder: (
    instanceId: string,
    cursor: HistoryCursor,
    signal: AbortSignal
  ) => Promise<OlderRead>;
  /** Tells the session's followers their stream cannot go on from what they hold: each reads the newest page again (`stream.reset`). */
  readonly reset: (instanceId: string) => void;
  /**
   * Whether the session waits on a rewind its machine has yet to make (db
   * rewinds.ts): the turn its process still runs is one taken away.
   */
  readonly rewinding: (instanceId: string) => boolean;
  /** One frame onto the session's Ledger stream. */
  readonly sequence: (instanceId: string, frame: SessionStreamFrame) => void;
  /**
   * The servers and tools the session's newest `init` announced, as its row
   * keeps them (db `instanceTooling`): the newest page says them, for the
   * `/` palette, whether or not the transcript read holds an `init`.
   */
  readonly tooling: (instanceId: string) => SessionTooling | undefined;
}

/** A transcript whose load took this long or longer says so in the log, read and build apart. */
const SLOW_LOAD_MS = 1000;

/** A transcript nobody follows and no process writes leaves memory after this. */
const IDLE_MS = 10 * 60_000;
/** At most this many such transcripts are kept, newest used first. */
const IDLE_KEEP = 40;
const SWEEP_MS = 60_000;

/**
 * How many windows a read again reads back, at most, to reach what is held:
 * the session's frames wait behind the read, and its rows go to its followers
 * as one change. Past them the transcript starts again at the windows read,
 * and the older ones are read as pages reach them. Ours: ten are 3,000 entries.
 */
const JOIN_WINDOWS = 10;

/** What a session says that changes its transcript: a frame, or a send's record. */
export type TranscriptPayload = Extract<
  FramePayload,
  { kind: "frame" | "send" }
>;

/** One of the hub's own lines, folded in as a frame is and anchored where it lands. */
interface LinePayload {
  harness: HarnessKind;
  kind: "line";
  message: NeutralMessage;
}

/** Whether the session's turn runs, said by no frame of it ({@link TranscriptsShape.turn}). */
interface TurnPayload {
  kind: "turn";
  running: boolean;
}

/** What waits behind a read in flight: a session's frame or record, one of the hub's lines, or whether its turn runs. */
type Held = TranscriptPayload | LinePayload | TurnPayload;

/**
 * What a session's transcript takes of `payload` while a rewind waits for
 * its turn to end: none of what that turn says, which was taken away with
 * it, but its end, and what the session is (`init`). A send's record and the
 * hub's own lines stand.
 */
const takenAway = (payload: Held): Held | undefined => {
  if (payload.kind === "turn") {
    return payload.running ? undefined : payload;
  }
  if (payload.kind !== "frame") {
    return payload;
  }
  const { message } = payload;
  if (message.type === "result") {
    return { kind: "turn", running: false };
  }
  return message.type === "system" && message.subtype === "init"
    ? payload
    : undefined;
};

/** A frame that paints the reply being written: a partial, or the reply so far re-sent whole. */
const partial = (message: NeutralMessage): boolean =>
  message.type === "stream_event" ||
  (message.type === "system" && message.subtype === STREAM_SO_FAR);

/**
 * A held payload after which the partials before it paint nothing: the main
 * loop's message written (its final frame, or its stream's end), the turn's
 * end, or the reply so far re-sent whole.
 */
const endsPartials = (payload: Held): boolean => {
  if (payload.kind === "turn") {
    return !payload.running;
  }
  if (payload.kind !== "frame") {
    return false;
  }
  const { message } = payload;
  switch (message.type) {
    case "assistant":
      return !message.parent_tool_use_id;
    case "result":
      return true;
    case "stream_event":
      return (
        message.event.type === "message_stop" && !message.parent_tool_use_id
      );
    case "system":
      return message.subtype === STREAM_SO_FAR;
    case "raw":
    case "user":
      break;
  }
  return false;
};

interface Entry {
  /**
   * The commit of the agent that read this transcript from its machine: what
   * a read returns is that agent's to decide, so a transcript read by an
   * older one is read again when its machine registers a newer
   * (`machineRegistered`).
   */
  build: string | undefined;
  builder: TranscriptBuilder;
  held: Held[];
  /** The read in flight, while one is; frames meanwhile wait in `held`. */
  loading: Promise<HistoryRead> | null;
  /**
   * The read asked for while one was in flight, cut after `at` when given: it
   * runs as that one ends, which may have begun before what it is asked for.
   */
  next: { at: string | undefined } | null;
  /** The window before what is held; null once the conversation's start is. */
  older: HistoryCursor | null;
  /** The older window's read in flight, while one is. */
  olderLoading: Promise<OlderRead> | null;
  /** Counts the reads merged in: an older read begun before one is not put in front of it. */
  reads: number;
  usedAt: number;
  where: TranscriptWhere | null;
}

export interface TranscriptsShape {
  /**
   * The session is being deleted, or is gone: what is built of it goes, its
   * stream cut with it, and a page of it is read again from what the hub
   * still holds, which answers it as a session that never was.
   */
  readonly forget: (instanceId: string) => void;
  /** A session frame or a send's record, folded in; its changes go out on the stream. */
  readonly ingest: (instanceId: string, payload: TranscriptPayload) => void;
  /**
   * The newest page of a session whose transcript no read has reached, as
   * its machine is away: what the hub keeps for it alone, or undefined when
   * it keeps nothing.
   */
  readonly keptPage: (
    instanceId: string,
    limit: number | undefined
  ) => Omit<TranscriptPage, "away"> | undefined;
  /**
   * One of the hub's own lines (`message`, a system frame under its line's
   * id), folded in at the end of what is built, or said again in its place;
   * where it first lands is kept ({@link TranscriptPorts.anchor}).
   */
  readonly line: (
    instanceId: string,
    message: NeutralMessage,
    harness: HarnessKind
  ) => void;
  /**
   * A machine's agent has registered, running `instanceIds`; the processes
   * of the sessions `gone` ended with the agent before it. One machine read
   * at a time:
   *
   * - Every transcript of that machine built through an agent on another
   *   commit is read again and merged in. What a read returns is the agent's
   *   to decide, and a session that ran through its agent's upgrade would
   *   otherwise lack what only the new agent reads for as long as it ran — a
   *   live transcript is never swept, and is never built twice. A read in
   *   flight as the agent registered is waited for, never made again: the
   *   hub holds such a read for the agent coming back, which answers it.
   * - Every transcript of a session in `gone` is read again too: what its
   *   process stored last may be in frames that went with that agent, and
   *   nothing sends them again. So is one whose last read failed.
   * - Every session it runs that has no transcript yet gets one, so opening
   *   it is a page off what is built, before any of them speaks.
   *
   * The same agent coming back on the same commit — a socket that dropped —
   * reads nothing again.
   */
  readonly machineRegistered: (
    machineId: string,
    instanceIds: readonly string[],
    gone: readonly string[]
  ) => Promise<void>;
  /**
   * The session's stored transcript holds what no frame brought here (frames
   * its machine lost, a send found read in it): it is read again and merged
   * in, which puts each where it was stored. A read asked for already reads
   * it too, and keeps its cut. Nothing is read when no transcript is built,
   * or when the one built has the place of `send`, the send that was found.
   */
  readonly missed: (instanceId: string, send?: string) => void;
  /**
   * The hub cut the session's turn at `at`, for `cause`: the cut, with the
   * calls its transcript held running then (core turn-cuts.ts), none when
   * no transcript of it is built. `asked`: those that still waited for leave.
   */
  readonly noteInterrupt: (
    instanceId: string,
    at: number,
    cause: string,
    asked: readonly string[]
  ) => TurnCut;
  /**
   * A page of the session's transcript, the newest when `before` is absent;
   * reaching back through the place `through` names (core
   * transcript-place.ts) and a page before it, when given: a reader's place,
   * drawn at once on a reload, or a record opened at, however far back, in
   * one read. Such a page says whether the conversation holds it (`reach`).
   */
  readonly page: (
    instanceId: string,
    limit: number | undefined,
    before: string | undefined,
    through?: string
  ) => Promise<TranscriptPage | HistoryFault | { gone: string }>;
  /** One of the hub's own lines, `blockId`, taken back out of a built transcript. */
  readonly removeLine: (instanceId: string, blockId: string) => void;
  /**
   * Read the session again from its machine — its stored transcript changed
   * under it — and merge it in; cut after the entry `at` when given (a
   * rewind), when what is held after the read's last row goes.
   */
  readonly reread: (instanceId: string, at?: string) => void;
  /**
   * Stored transcripts on `machineId` were written (its `catalog_moved`):
   * each one built here whose session runs no process the hub folds frames
   * from is read again and merged in, so its next page reaches the file's
   * end. A session run outside CawCo, or one whose process is gone, writes
   * its file with no frame to the hub: what was built of it stood at the
   * end it had when first read, page after page. One a screen follows with
   * nothing built of it is built.
   */
  readonly storedMoved: (
    machineId: string,
    moved: readonly { harness: HarnessKind; sessionId: string }[]
  ) => void;
  /**
   * The session's turn runs, or does not, where no frame says so: it is
   * inside a call, by its agent's pulse, which says nothing by itself until it
   * ends and always ends in frames; or its process is gone (killed, crashed,
   * ended) with no `result` to end the turn. A transcript not built is left
   * unbuilt: one built later asks {@link TranscriptPorts.inCall}.
   */
  readonly turn: (instanceId: string, running: boolean) => void;
}

export const createTranscripts = (ports: TranscriptPorts): TranscriptsShape => {
  const entries = new Map<string, Entry>();

  const emit = (instanceId: string, events: TranscriptEvent[]): void => {
    if (events.length === 0) {
      return;
    }
    ports.sequence(instanceId, {
      kind: "transcript",
      instanceId,
      events,
    } satisfies TranscriptStreamFrame);
  };

  /**
   * What is built of a session goes, while it is what stands (a read that
   * ends under a transcript forgotten and built again since leaves that one
   * be), and its stream is cut with it: a page cut from it, followed by the
   * events after the page's `seq`, is what was built, and no longer what a
   * build made again from its machine will hold (rows stored since with no
   * frame, a merge's changes, the places it took out), so no place a page of
   * it gave resumes ({@link TranscriptPorts.cutStream}). Its followers are
   * not told: a read of theirs that failed here would be told to read again,
   * and fail again, with no end. The next event a build sends them comes
   * past the hole, and the resume it asks for reads the page again.
   */
  const drop = (instanceId: string, entry: Entry): void => {
    if (entries.get(instanceId) !== entry) {
      return;
    }
    entries.delete(instanceId);
    ports.cutStream(instanceId);
  };

  /**
   * What `work` folds into `entry`, as events; undefined when a law broken
   * in it (laws.ts) left what is built half folded: what is built is dropped
   * then ({@link drop}), and the next read builds it afresh from its machine.
   */
  const folded = (
    instanceId: string,
    entry: Entry,
    work: () => TranscriptEvent[]
  ): TranscriptEvent[] | undefined => {
    const events = ports.laws.hold(work);
    if (events === undefined) {
      drop(instanceId, entry);
    }
    return events;
  };

  /** One held or live payload into a built transcript; a line's anchor kept where it lands. */
  const fold = (
    instanceId: string,
    entry: Entry,
    payload: Held
  ): TranscriptEvent[] => {
    if (payload.kind === "turn") {
      return payload.running
        ? entry.builder.runTurn()
        : entry.builder.endTurn();
    }
    if (payload.kind === "line") {
      const { events, after } = entry.builder.applyLine(
        payload.message,
        payload.harness
      );
      const id = "uuid" in payload.message ? payload.message.uuid : undefined;
      if (after && id) {
        ports.anchor(instanceId, id, after);
      }
      return events;
    }
    return payload.kind === "send"
      ? entry.builder.applyRecord(payload.record)
      : entry.builder.applyFrame(payload.message, payload.harness);
  };

  const builderFor = (instanceId: string): TranscriptBuilder => {
    const builder = new TranscriptBuilder(instanceId);
    const commands = ports.commands(instanceId);
    if (commands) {
      builder.carryCommands(commands);
    }
    const tooling = ports.tooling(instanceId);
    if (tooling) {
      builder.carryTooling(tooling);
    }
    builder.carryCuts(ports.cuts(instanceId));
    builder.carryDenials((toolId) => ports.denied(instanceId, toolId));
    if (ports.inCall(instanceId) && !ports.rewinding(instanceId)) {
      builder.runTurn();
    }
    return builder;
  };

  /**
   * The session's newest stored window, cut after `at` when given, and the
   * windows before it until one goes back to what `entry` held before the gap
   * (`TranscriptBuilder.joins`), as one window: a window starts where nothing
   * before it is still answered (core `WindowAsk`), so theirs, end to end,
   * are the entries one read of them all gives. `joined` is false when
   * {@link JOIN_WINDOWS} of them do not reach it. A window that could not be
   * read fails the read: merged without it, the others would leave a hole.
   */
  const readToHeld = async (
    instanceId: string,
    entry: Entry,
    at: string | undefined
  ): Promise<{ joined: boolean; read: HistoryRead }> => {
    const { signal } = ports.lifetime;
    const newest = await ports.readHistory(instanceId, at, signal);
    if ("fault" in newest) {
      return { joined: false, read: newest };
    }
    let read = newest;
    let joined = ports.laws.raise(() =>
      entry.builder.joins(newest.entries, at !== undefined)
    );
    for (let windows = 1; windows < JOIN_WINDOWS; windows += 1) {
      if (joined || read.older === null || entries.get(instanceId) !== entry) {
        break;
      }
      const before = await ports.readOlder(instanceId, read.older, signal);
      if ("fault" in before) {
        return { joined, read: before };
      }
      joined = ports.laws.raise(() => entry.builder.joins(before.entries));
      read = {
        ...read,
        entries: [...before.entries, ...read.entries],
        older: before.older,
        records: { ...read.records, ...before.records },
      };
    }
    return { joined: joined || read.older === null, read };
  };

  /**
   * The transcript starts again, at a read that does not go back to what is
   * held: each follower keeps its rows from before the gap, loses those since,
   * and reads the newest page again (`stream.reset`), back to the ones it kept.
   */
  const startAgain = (instanceId: string, entry: Entry): void => {
    console.warn(
      `[transcripts] ${shortId(instanceId)}: ${JOIN_WINDOWS} windows read back do not reach what was held; its transcript starts again at them`
    );
    emit(instanceId, entry.builder.withoutSinceGap());
    entry.builder = builderFor(instanceId);
    ports.cutStream(instanceId);
    ports.reset(instanceId);
  };

  /**
   * Reads the stored transcript back to what is held ({@link readToHeld}) and
   * merges it in, then whatever arrived while it was read
   * ({@link replayHeld}). A read that fails leaves what is built as it was
   * and folds in what arrived meanwhile, a first read's too:
   * a send's record the hub made while it read (a send its machine refused,
   * {@link ingest}) reaches every screen that follows the session, whatever
   * became of its history. A transcript no read has reached yet is never
   * served as a page ({@link page} reads it again first), so what it holds
   * is never shown as the conversation.
   */
  const load = (
    instanceId: string,
    entry: Entry,
    at?: string
  ): Promise<HistoryRead> => {
    const began = Date.now();
    entry.builder.openGap();
    // One read every dashboard of the session joins: the hub holds it.
    const loading = readToHeld(instanceId, entry, at).then(
      ({ joined, read }) => {
        const readIn = Date.now() - began;
        if (entries.get(instanceId) !== entry) {
          return read;
        }
        entry.loading = null;
        if ("fault" in read) {
          // What the hub keeps for it stands in what is built, as a send
          // made while it read does: the page of an away machine draws it
          // ({@link TranscriptsShape.keptPage}).
          // A law broken folding them fails no one's read more than the read
          // did: its followers are not told, as a read that throws tells none.
          emit(
            instanceId,
            folded(instanceId, entry, () => [
              ...(entry.where === null ? (read.kept ?? []) : []).flatMap(
                (record) => entry.builder.applyRecord(record)
              ),
              ...replayHeld(instanceId, entry),
            ]) ?? []
          );
          readNext(instanceId, entry);
          return read;
        }
        entry.where = read.where;
        entry.build = ports.build(read.where.machineId);
        // A law broken building it leaves no half-built transcript: the read
        // fails by the law's name, and the next frame or page reads again.
        const building = Date.now();
        try {
          ports.laws.raise(() => {
            if (!joined) {
              startAgain(instanceId, entry);
            }
            const { events, placed, front } = entry.builder.merge(
              read.entries,
              read.records,
              read.lines,
              at !== undefined,
              read.older === null
            );
            // The first read, or one that now opens the transcript (a rewind
            // to before what was held), says where the older windows are.
            if (front) {
              entry.older = read.older;
            }
            entry.reads += 1;
            if (entry.next) {
              // What it is asked for may be missing from here on, before
              // the frames held.
              entry.builder.openGap();
            }
            for (const line of placed) {
              ports.anchor(instanceId, line.id, line.after);
            }
            emit(instanceId, [...events, ...replayHeld(instanceId, entry)]);
          });
          // Built from nothing under screens that follow it: what they hold
          // came from a build that no longer stands ({@link drop} cut their
          // places), and a first read says nothing of itself, so each reads
          // the newest page again, off this one.
          if (entry.reads === 1) {
            ports.reset(instanceId);
          }
        } catch (error) {
          drop(instanceId, entry);
          throw error;
        }
        const builtIn = Date.now() - building;
        if (readIn + builtIn >= SLOW_LOAD_MS) {
          console.info(
            `[transcripts] ${shortId(instanceId)}: ${read.entries.length} stored entries read in ${readIn} ms, built in ${builtIn} ms`
          );
        }
        readNext(instanceId, entry);
        return read;
      },
      // A read that threw is a read that failed: no transcript is left
      // holding frames behind a promise that will never resolve.
      (error: unknown) => {
        drop(instanceId, entry);
        throw error;
      }
    );
    entry.loading = loading;
    return loading;
  };

  /**
   * What arrived during a read, folded in behind it, less what it already
   * carried. A read holds no partial (a harness stores a message once it is
   * written, or opencode what it had so far, which a re-sent reply replaces),
   * so the partials of the message still being written as the read ended are
   * folded: those after the last frame held that ends a message or re-sends
   * the reply whole. Those before it are dropped: what they painted is in the
   * read, or in what came after them.
   */
  const replayHeld = (instanceId: string, entry: Entry): TranscriptEvent[] => {
    const held = entry.held.splice(0);
    const settled = held.findLastIndex(endsPartials);
    return held.flatMap((payload, index) => {
      if (payload.kind === "frame") {
        const { message } = payload;
        if (
          partial(message) ? index < settled : entry.builder.seen(message.uuid)
        ) {
          return [];
        }
      }
      return fold(instanceId, entry, payload);
    });
  };

  const entryFor = (instanceId: string): Entry => {
    const known = entries.get(instanceId);
    if (known) {
      known.usedAt = Date.now();
      return known;
    }
    const entry: Entry = {
      build: undefined,
      builder: builderFor(instanceId),
      loading: null,
      next: null,
      held: [],
      older: null,
      olderLoading: null,
      reads: 0,
      where: null,
      usedAt: Date.now(),
    };
    entries.set(instanceId, entry);
    load(instanceId, entry).catch((error) =>
      console.error(`[hub] transcript read for ${instanceId} failed:`, error)
    );
    return entry;
  };

  const ingest = (instanceId: string, given: Held): void => {
    if (ports.deleting(instanceId)) {
      return;
    }
    const payload = ports.rewinding(instanceId) ? takenAway(given) : given;
    if (!payload) {
      return;
    }
    const entry = entryFor(instanceId);
    if (entry.loading !== null) {
      entry.held.push(payload);
      return;
    }
    const events = folded(instanceId, entry, () =>
      fold(instanceId, entry, payload)
    );
    if (events === undefined) {
      // Its followers drew what came before this frame and will hear nothing
      // of what it half did: each reads the newest page again, which builds
      // the transcript afresh from its machine; a build that breaks the law
      // again fails that read, which the pane says as it says any read that
      // failed, and reads again later.
      ports.reset(instanceId);
      return;
    }
    emit(instanceId, events);
  };

  /**
   * The window before what is held, read and put in front of it, once: a
   * second asker waits for the same read. A read again of the newest window
   * meanwhile (a rewind) leaves what this read finds out of it.
   */
  const readOlder = (
    instanceId: string,
    entry: Entry,
    cursor: HistoryCursor
  ): Promise<OlderRead> => {
    if (entry.olderLoading !== null) {
      return entry.olderLoading;
    }
    const { reads } = entry;
    const loading = ports
      .readOlder(instanceId, cursor, ports.lifetime.signal)
      .then((read) => {
        if (
          "fault" in read ||
          entries.get(instanceId) !== entry ||
          entry.reads !== reads ||
          entry.older !== cursor
        ) {
          return read;
        }
        ports.laws.raise(() => {
          const { events, placed } = entry.builder.prepend(
            read.entries,
            read.records,
            read.older === null
          );
          entry.older = read.older;
          for (const line of placed) {
            ports.anchor(instanceId, line.id, line.after);
          }
          emit(instanceId, events);
        });
        return read;
      })
      .finally(() => {
        entry.olderLoading = null;
      });
    entry.olderLoading = loading;
    return loading;
  };

  /**
   * Older windows, read until a page of `span` blocks before `before` can be
   * cut from what is held, or the conversation's start is in: a page asked
   * before a block not read yet (a reader's cursor from before the hub last
   * built it) reads back to it. Why a window could not be read, if one
   * could not.
   */
  const readBack = async (
    instanceId: string,
    entry: Entry,
    span: number,
    before: string | undefined
  ): Promise<HistoryFault | undefined> => {
    while (!entry.builder.holds(span, before) && entry.older !== null) {
      const cursor = entry.older;
      const read = await readOlder(instanceId, entry, cursor);
      if ("fault" in read) {
        return read;
      }
      // A read another read overtook put nothing in front: the page is
      // what is held.
      if (entry.older === cursor) {
        return;
      }
    }
  };

  /**
   * Older windows, read until the place `through` names is held or the
   * conversation's start is in. Why a window could not be read, if one
   * could not.
   */
  const readThrough = async (
    instanceId: string,
    entry: Entry,
    through: string
  ): Promise<HistoryFault | undefined> => {
    while (
      entry.builder.spanThrough(through, 0) === undefined &&
      entry.older !== null
    ) {
      const cursor = entry.older;
      const read = await readOlder(instanceId, entry, cursor);
      if ("fault" in read) {
        return read;
      }
      if (entry.older === cursor) {
        return;
      }
    }
  };

  /**
   * How many blocks a page takes: `limit`, or through a place, as many as
   * reach it with a page above it, and whether the conversation holds it
   * (`limit` alone where it does not). Why the windows back to the place
   * could not be read, if they could not.
   */
  const spanOf = async (
    instanceId: string,
    entry: Entry,
    limit: number | undefined,
    before: string | undefined,
    through: string | undefined
  ): Promise<
    { reach?: TranscriptPage["reach"]; span: number } | HistoryFault
  > => {
    const asked = limit ?? TRANSCRIPT_PAGE;
    if (through === undefined) {
      return { span: asked };
    }
    // The page's own end first: a cursor from before the hub last built it.
    const fault =
      (before === undefined
        ? undefined
        : await readBack(instanceId, entry, 0, before)) ??
      (await readThrough(instanceId, entry, through));
    if (fault) {
      return fault;
    }
    const span = entry.builder.spanThrough(through, asked, before);
    if (span !== undefined) {
      return { reach: "held", span };
    }
    return entry.older === null
      ? { reach: "lacks", span: asked }
      : { span: asked };
  };

  /**
   * A transcript whose history no read has reached (its first read failed)
   * is read again: what arrived without it is no page. A read again that
   * failed leaves what is built as it was: that is the page ({@link page}
   * asks for it once more).
   */
  const firstRead = async (
    instanceId: string,
    entry: Entry
  ): Promise<HistoryFault | null> => {
    const read = await (entry.loading ??
      (entry.where === null ? load(instanceId, entry) : null));
    return read && "fault" in read && entry.where === null ? read : null;
  };

  const page: TranscriptsShape["page"] = async (
    instanceId,
    limit,
    before,
    through
  ) => {
    const entry = entryFor(instanceId);
    const unread = await firstRead(instanceId, entry);
    if (unread) {
      return unread;
    }
    const taken = await spanOf(instanceId, entry, limit, before, through);
    if ("fault" in taken) {
      return taken;
    }
    const { reach, span } = taken;
    const fault = await readBack(instanceId, entry, span, before);
    if (fault) {
      return fault;
    }
    // Read and stamped in one tick: no frame can fold in between, so the page
    // is exactly the transcript at `seq`.
    const built = entry.builder.page(span, before);
    if (!built) {
      return { gone: before ?? "" };
    }
    // The last read failed, and rows may be missing for it: they reach this
    // page as changes to it, once read.
    if (entry.loading === null && entry.builder.gapped) {
      reread(instanceId);
    }
    return {
      ...built,
      ...(reach ? { reach } : {}),
      where: entry.where ?? {
        machineId: "",
        sessionKey: "",
        cwd: "",
        harness: "claude",
      },
      ...(before === undefined
        ? { seq: ports.head(instanceId), hubRun: ports.hubRun }
        : {}),
    };
  };

  const keptPage: TranscriptsShape["keptPage"] = (instanceId, limit) => {
    const entry = entries.get(instanceId);
    const built =
      entry?.where === null
        ? entry.builder.page(limit ?? TRANSCRIPT_PAGE, undefined)
        : undefined;
    return built && built.blocks.length + (built.queued?.length ?? 0) > 0
      ? {
          ...built,
          where: { machineId: "", sessionKey: "", cwd: "", harness: "claude" },
          seq: ports.head(instanceId),
          hubRun: ports.hubRun,
        }
      : undefined;
  };

  const reread = (instanceId: string, at?: string): void => {
    const entry = entries.get(instanceId);
    if (!entry) {
      return;
    }
    if (entry.loading !== null) {
      entry.next = { at };
      return;
    }
    load(instanceId, entry, at).catch((error) =>
      console.error(`[hub] transcript reread for ${instanceId} failed:`, error)
    );
  };

  const missed: TranscriptsShape["missed"] = (instanceId, send) => {
    const entry = entries.get(instanceId);
    if (entry?.next === null && !(send && entry.builder.has(send))) {
      reread(instanceId);
    }
  };

  /** The read asked for while the one that just ended ran ({@link Entry.next}). */
  const readNext = (instanceId: string, entry: Entry): void => {
    const { next } = entry;
    entry.next = null;
    if (next && entries.get(instanceId) === entry) {
      reread(instanceId, next.at);
    }
  };

  /**
   * Drops what nobody follows and nothing writes: idle past {@link IDLE_MS},
   * or past the newest {@link IDLE_KEEP} such ({@link drop}: a page read of it
   * before resumes no more). A live session's transcript is kept for as long
   * as its process runs, so opening it is never a read.
   */
  const sweep = (): void => {
    const now = Date.now();
    const idle = [...entries]
      .filter(
        ([id, entry]) =>
          !(entry.loading || ports.live(id) || ports.followed(id))
      )
      .sort(([, a], [, b]) => b.usedAt - a.usedAt);
    idle.forEach(([id, entry], index) => {
      if (index >= IDLE_KEEP || now - entry.usedAt > IDLE_MS) {
        drop(id, entry);
      }
    });
  };
  ports.lifetime.every("transcripts swept", SWEEP_MS, sweep);

  const storedMoved: TranscriptsShape["storedMoved"] = (machineId, moved) => {
    const written = new Set(
      moved.map(({ harness, sessionId }) => `${harness}:${sessionId}`)
    );
    for (const [instanceId, entry] of entries) {
      const { where } = entry;
      if (
        where?.machineId === machineId &&
        written.has(`${where.harness}:${where.sessionKey}`) &&
        !ports.live(instanceId)
      ) {
        missed(instanceId);
      }
    }
    // A session a screen follows with nothing built of it (its last build
    // failed and was dropped) is built now, and its followers read it once
    // it is ({@link load}). Paced by the machine's word, as a built one's
    // read again is: one report per transcript still for two seconds, at
    // least every ten while it keeps moving (agent session.ts
    // `#catalogMoved`), so a file that breaks its build reads once a report.
    for (const { harness, sessionId } of moved) {
      const instanceId = ports.instanceOf(machineId, harness, sessionId);
      if (
        instanceId &&
        !entries.has(instanceId) &&
        ports.followed(instanceId) &&
        !ports.live(instanceId)
      ) {
        entryFor(instanceId);
      }
    }
  };

  return {
    forget: (instanceId) => {
      entries.delete(instanceId);
      ports.cutStream(instanceId);
      ports.reset(instanceId);
    },
    storedMoved,
    ingest,
    keptPage,
    line: (instanceId, message, harness) =>
      ingest(instanceId, { kind: "line", message, harness }),
    page,
    noteInterrupt: (instanceId, at, cause, asked) =>
      entries.get(instanceId)?.builder.noteInterrupt(at, cause, asked) ?? {
        at,
        calls: [...asked],
        cause,
        asked,
      },
    removeLine: (instanceId, blockId) => {
      const entry = entries.get(instanceId);
      if (entry && entry.loading === null) {
        emit(instanceId, entry.builder.removeLine(blockId));
      }
    },
    missed,
    reread,
    turn: (instanceId, running) => {
      if (entries.has(instanceId)) {
        ingest(instanceId, { kind: "turn", running });
      }
    },
    machineRegistered: async (machineId, instanceIds, gone) => {
      const ended = new Set(gone);
      const build = ports.build(machineId);
      // What each missed is before anything it says from now on, however
      // long its read waits for the others'.
      for (const instanceId of ended) {
        const entry = entries.get(instanceId);
        if (entry && entry.loading !== null) {
          missed(instanceId);
        } else {
          entry?.builder.openGap();
        }
      }
      // One transcript's read failing is that transcript's: the rest of the
      // machine's are still read.
      const settled = (read: Promise<HistoryRead> | null): Promise<unknown> =>
        Promise.resolve(read).catch((error: unknown) =>
          console.error(`[hub] transcript read on ${machineId} failed:`, error)
        );
      for (const [instanceId, entry] of [...entries]) {
        await settled(entry.loading);
        const stale =
          entries.get(instanceId) === entry &&
          entry.where?.machineId === machineId &&
          (entry.build !== build ||
            ended.has(instanceId) ||
            entry.builder.gapped);
        if (stale && !entry.loading) {
          await settled(load(instanceId, entry));
        }
      }
      for (const instanceId of instanceIds) {
        if (!entries.has(instanceId)) {
          await settled(entryFor(instanceId).loading);
        }
      }
    },
  };
};
