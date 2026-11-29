import type { AccountMove } from "@cawco/core/accounts";
import { QUIET_MS } from "@cawco/core/bounded";
import {
  ACCOUNT_MOVE,
  CUSTODY_HELD,
  FLEET_WATCH,
  MOVED_HERE,
  PROJECT_NOTE,
} from "@cawco/core/harness";
import {
  descriptorOf,
  type HarnessKind,
  harnessNamed,
} from "@cawco/core/harness/kinds";
import { traitsOf } from "@cawco/core/harness/traits";
import { harnessSpec } from "@cawco/core/harness-refusal";
import { isRecord } from "@cawco/core/is-record";
import type { ProjectNote } from "@cawco/core/project-conversation";
import type { InstanceRow } from "@cawco/core/protocol";
import { CONTROL_READ_TRANSCRIPT_WINDOW } from "@cawco/core/session/controls";
import type { SendRecord, SessionMessage } from "@cawco/core/session-messages";
import { shortId } from "@cawco/core/short-id";
import { SessionMessageSchema } from "@cawco/core/stored-shapes";
import type { ToolStatus } from "@cawco/core/tools";
import type {
  TranscriptWhere,
  TranscriptWindow,
  WindowAsk,
} from "@cawco/core/transcript-types";
import { harnessRefusedWords } from "@cawco/core/words/harness";
import type { ClosureContext } from "./closure-context";
import type { HubLineMessage } from "./compaction";
import { contextLine } from "./compaction";
import { freshStartLine, machineLine } from "./cut-turns";
import type { PriorConversation } from "./db/schema";
import { externalizeImages } from "./media";
import { unsentLine } from "./owed-ends";
import { recapLine } from "./return-recap";
import { HISTORY_WINDOW } from "./sends";
import type { HubLine } from "./transcript";
import type {
  HistoryCursor,
  HistoryFault,
  HistoryRead,
  OlderRead,
} from "./transcripts";
import { unreachable } from "./unreachable";

/**
 * One line the hub writes into a session's transcript at its account's limit
 * (core `ACCOUNT_MOVE`), as its live stream and a later read both carry it.
 */
export const limitLine = (
  row: { sessionId: string | null },
  event: { id: string; at: number; move: AccountMove }
): HubLineMessage => ({
  type: "system",
  subtype: ACCOUNT_MOVE,
  move: event.move,
  uuid: `limit-${event.id}`,
  session_id: row.sessionId ?? "",
  timestamp: new Date(event.at).toISOString(),
});

/**
 * The hub's line that opens a session started where its project was moved
 * to for it (core `MOVED_HERE`): what moved, then what stayed as a sentence.
 */
export const movedHereLine = (
  row: { id: string; sessionId: string | null },
  line: { at: number; moved: string; stayed?: string }
): HubLineMessage => ({
  type: "system",
  subtype: MOVED_HERE,
  uuid: `moved-here-${row.id}`,
  session_id: row.sessionId ?? "",
  content: line.stayed
    ? `${line.moved}\n${line.stayed.charAt(0).toUpperCase()}${line.stayed.slice(1)}.`
    : line.moved,
  timestamp: new Date(line.at).toISOString(),
});

/**
 * The hub's line where a session's process is still held by its harness's
 * server and CawCo did not take it back (core `CUSTODY_HELD`): the same on
 * the live stream and a later transcript read, titled by the reason's first
 * sentence.
 */
export const custodyLine = (
  row: { id: string; sessionId: string | null },
  reason: string
): HubLineMessage => ({
  type: "system",
  subtype: CUSTODY_HELD,
  uuid: `custody-held-${row.id}`,
  session_id: row.sessionId ?? "",
  content: reason,
});

/**
 * What fleet watch did about a session (core `FLEET_WATCH`), as its row keeps
 * it: the same on the live stream and a later transcript read.
 */
export const watchLine = (
  row: { sessionId: string | null },
  line: { at: number; id: string; content: string }
): HubLineMessage => ({
  type: "system",
  subtype: FLEET_WATCH,
  uuid: line.id,
  session_id: row.sessionId ?? "",
  content: line.content,
  timestamp: new Date(line.at).toISOString(),
});

/** A project note as the hub's line in its conversation's transcript (core `PROJECT_NOTE`). */
export const projectNoteLine = (
  row: { sessionId: string | null },
  kept: { at: number; id: string; note: ProjectNote }
): HubLineMessage => ({
  type: "system",
  subtype: PROJECT_NOTE,
  uuid: kept.id,
  session_id: row.sessionId ?? "",
  content: JSON.stringify(kept.note),
  timestamp: new Date(kept.at).toISOString(),
});

/**
 * What a user turn actually says, as a title could use it: the text the reader
 * typed. A user-shaped message is not always a reader — a tool result comes
 * back on the same channel — so a turn carrying no text of its own reads as
 * nothing here rather than as an empty name.
 */
export const userTurnText = (message: unknown): string | undefined => {
  if (!isRecord(message) || message.type !== "user") {
    return undefined;
  }
  const content = isRecord(message.message)
    ? message.message.content
    : undefined;
  const text =
    typeof content === "string"
      ? content
      : // biome-ignore lint/style/noNestedTernary: content is either a block array or absent — two mutually exclusive shapes on the wire, not a simplifiable condition.
        Array.isArray(content)
        ? content
            .flatMap((block: unknown) =>
              isRecord(block) &&
              block.type === "text" &&
              typeof block.text === "string"
                ? [block.text]
                : []
            )
            .join("\n")
        : "";
  return text.trim() ? text : undefined;
};

/**
 * A machine's answer to a window read as the window it is, or undefined
 * when it is none: a read that could not see the store fails with why (each
 * harness's `readTranscriptWindow`), so an answer that holds no `entries`
 * list is no read of the store, and is never taken as an empty conversation.
 */
const transcriptWindowOf = (answer: unknown): TranscriptWindow | undefined => {
  if (!isRecord(answer)) {
    return;
  }
  const { entries, older, newer } = answer;
  return Array.isArray(entries)
    ? {
        entries: entries.flatMap((entry: unknown) => {
          const read = SessionMessageSchema.safeParse(entry);
          return read.success ? [read.data] : [];
        }),
        older: typeof older === "string" ? older : null,
        newer: typeof newer === "string" ? newer : null,
      }
    : undefined;
};

/**
 * Rows a window of a conversation's head is read in when looking for the
 * turn it opens with: its first turn is almost always among the first few.
 */
const FIRST_TURN_WINDOW = 40;

export type HistoryContext = Pick<
  ClosureContext,
  | "db"
  | "firstTurnOf"
  | "heldSessions"
  | "locateSession"
  | "machineCalls"
  | "machineFault"
  | "machineName"
  | "machinePresence"
  | "nameFromFirstTurn"
  | "refusedHarness"
  | "registry"
  | "sendLines"
  | "toolFacts"
  | "unlocatedWords"
>;

export const createHistory = (ctx: HistoryContext) => {
  /**
   * Forks the hub has started and not yet heard name their own conversation:
   * the conversation each reads its history from until then, and the turn it
   * branched at. A fork's row records no key until its `init` (`peekResume`).
   */
  const forkSeeds = new Map<string, { sessionKey: string; at?: string }>();

  /** A send record list as a map, by uuid. */
  const recordMap = (
    lines: { record: SendRecord }[]
  ): Record<string, SendRecord> =>
    Object.fromEntries(lines.map(({ record }) => [record.uuid, record]));

  /**
   * Where a session's transcript is stored, and where its history ends when
   * it is a fork not yet named. The hub's row is the single authority for a
   * session it holds; an id with no row is a stored key, located. A row that
   * never reported a key (a start refused or failed before its first turn)
   * has nothing stored anywhere, and is read like every other row
   * ({@link readHistory}): what it was sent and the hub's own lines on it are
   * its whole history.
   */
  const historyWhere = async (
    instanceId: string
  ): Promise<
    { where: TranscriptWhere; cut?: string; row?: InstanceRow } | HistoryFault
  > => {
    const [row] = ctx.db.getInstancesByIds([instanceId]);
    if (!row) {
      const located = await ctx.locateSession(instanceId);
      switch (located.kind) {
        case "nowhere":
          return { fault: "missing", message: `no session ${instanceId}` };
        // Its machine's last catalog keeps it: the read waits for the machine.
        case "away":
          return {
            fault: "offline",
            machineId: located.machineId,
            message: ctx.machineFault(located.machineId, "offline"),
          };
        case "unanswered":
          return {
            fault: "timeout",
            message: ctx.unlocatedWords(instanceId, located.machines),
          };
        case "found":
          return {
            where: {
              machineId: located.at.machineId,
              sessionKey: located.at.sessionId,
              cwd: located.at.cwd || "",
              harness: located.at.harness,
            },
          };
        default:
          throw unreachable(located);
      }
    }
    const fork = row.sessionId ? undefined : forkSeeds.get(row.id);
    const where = {
      machineId: row.machineId,
      sessionKey: row.sessionId ?? fork?.sessionKey ?? "",
      cwd: row.cwd || "",
      harness: row.harness,
    };
    return { where, cut: fork?.at, row };
  };

  /**
   * Why `where`'s machine could not read its stored conversation, once it
   * failed to: its harness reads one only through its own CLI (core traits
   * `readsThroughCli`: OpenCode's server), and with no server of it running
   * there a read needs one started, which a CLI CawCo doesn't run never is.
   * `updating`: an install of that CLI runs there now (its tool cell), so
   * the read is the install's to wait out, said as such and read again once
   * it lands. `refused`: the machine refuses the CLI (core
   * harness-refusal.ts), said as the conversation kept and where it shows
   * again, then the refusal in the machine's own sentence, which carries its
   * fix. Asked only after the machine failed the read: a server that still
   * runs there (the one a session mid-turn is on, through an update) answers
   * whatever its CLI on disk is, and that answer is the true one. A harness
   * read from the files it stored (Claude Code, pi) reads them whatever its
   * CLI is: never refused here.
   *
   * Asked of the machine's tool cells only once they are its connection's
   * (tool-facts.ts): between its register and its first tools report they
   * are the previous connection's, which the update pass never acts on
   * either, so the read waits for that report, as long as a machine's read
   * is given (one quiet spell, core bounded.ts `QUIET_MS`), then decides. A machine that never
   * says its tools in that time is said as not answering (`timeout`), one
   * gone meanwhile as offline: neither is a read of the transcript that
   * failed.
   */
  const refusedRead = async (
    where: TranscriptWhere
  ): Promise<HistoryFault | undefined> => {
    const harness = harnessNamed(where.harness);
    if (!(harness && traitsOf(harness).readsThroughCli)) {
      return;
    }
    const { machineId } = where;
    if (!(await ctx.toolFacts.until(machineId, QUIET_MS))) {
      return ctx.registry.agent(machineId)
        ? {
            fault: "timeout",
            message: harnessRefusedWords.toolsUnsaid(
              ctx.machineName(machineId)
            ),
          }
        : {
            fault: "offline",
            machineId,
            message: ctx.machineFault(machineId, "offline"),
          };
    }
    const { name } = harnessSpec(harness);
    const cell = ctx.db.agentTools(machineId)[descriptorOf(harness).tool];
    if (cell?.state === "installing") {
      return {
        fault: "updating",
        harness,
        machineId,
        message: harnessRefusedWords.updatingUnread(
          name,
          ctx.machineName(machineId),
          cell
        ),
      };
    }
    const why =
      cellRefusal(harness, machineId, cell) ??
      ctx.refusedHarness(machineId, harness);
    return why
      ? {
          fault: "refused",
          harness,
          machineId,
          message: `${harnessRefusedWords.unread(name, ctx.machineName(machineId))} ${why}`,
        }
      : undefined;
  };

  /**
   * Why the machine refuses `harness`'s CLI by its tool cell alone, once the
   * cell is its connection's ({@link refusedRead}): no copy there, or one it
   * says CawCo can't run (`wants`). The harness's own report rides a beat of
   * its own and can still be the last connection's, saying the CLI runs;
   * the cell is the newer fact, and the read that failed is its refusal,
   * never a transcript that couldn't be read.
   */
  const cellRefusal = (
    harness: HarnessKind,
    machineId: string,
    cell: ToolStatus | undefined
  ): string | undefined => {
    const spec = harnessSpec(harness);
    const machine = ctx.machineName(machineId);
    if (cell?.state === "missing") {
      return harnessRefusedWords.notInstalled(
        spec.name,
        machine,
        traitsOf(harness).requiredOnEveryMachine
      );
    }
    return cell?.wants
      ? harnessRefusedWords.notRun(
          spec.name,
          cell.version,
          machine,
          harnessRefusedWords.pressFix(
            harnessRefusedWords.press("version", spec.name, spec.exactVersion)
          )
        )
      : undefined;
  };

  /**
   * A window of the stored conversation under `where`, as its machine
   * answers, or why it could not: the conversation as it was said, every
   * turn across its compactions. A compaction changes what the model reads
   * next, never what the transcript shows; read as the active chain alone, a
   * transcript the hub read again began at the newest compaction, and every
   * turn before it was gone from the list, on every screen and after a
   * reload.
   */
  const storedWindow = async (
    where: TranscriptWhere,
    window: WindowAsk,
    /** Its asker's: the machine's read is let go once it aborts. */
    signal: AbortSignal
  ): Promise<TranscriptWindow | Extract<HistoryRead, { fault: string }>> => {
    const { machineId } = where;
    const answer = await ctx.machineCalls.readStoppable(
      machineId,
      CONTROL_READ_TRANSCRIPT_WINDOW,
      [where.sessionKey, { dir: where.cwd || undefined, window }],
      { caller: "a transcript's window", harness: where.harness, signal }
    );
    // The history fault's own words for no answer (transcripts.ts): "offline", "timeout".
    switch (answer.kind) {
      case "unanswered":
        return answer.reason === "dead"
          ? {
              fault: "offline",
              machineId,
              message: ctx.machineFault(machineId, "offline"),
            }
          : {
              fault: "timeout",
              message: ctx.machineFault(machineId, "silent"),
            };
      case "answered": {
        if (!answer.value.ok) {
          return (
            (await refusedRead(where)) ?? {
              fault: "failed",
              message: answer.value.error ?? "the transcript could not be read",
            }
          );
        }
        // A session the machine has never stored answers an empty window,
        // the same shape a brand new session has. Only a read that could see
        // the store answers a window at all: one that could not fails with
        // why (each harness's `readTranscriptWindow`), and an answer that is
        // no window is no read. Kept as the transcript (transcripts.ts
        // `load`), an empty answer stood until the hub restarted.
        const read = transcriptWindowOf(answer.value.result);
        return (
          read ?? {
            fault: "failed",
            message: `${ctx.machineName(machineId)} answered the read of this conversation with no window of it`,
          }
        );
      }
      default:
        throw unreachable(answer);
    }
  };

  const includesRewindAnchor = (
    where: TranscriptWhere,
    entry: SessionMessage,
    at: string | undefined
  ): boolean =>
    at === undefined ||
    traitsOf(where.harness).rewindAnchor !== "user-turn" ||
    entry.type !== "user";

  /** A history read that took this long or longer says so in the log, part by part. */
  const SLOW_HISTORY_MS = 1000;

  /**
   * A session's newest stored window, from its machine, with the records of
   * the sends it holds — cut after the entry `at` when given (a rewind, a
   * fork from the middle) — and where the window before it is: in its own
   * conversation, or the one it went on from once its own reaches its start.
   */
  const readHistory = async (
    instanceId: string,
    at: string | undefined,
    /** Its asker's: the machine's read is let go once it aborts. */
    signal: AbortSignal
  ): Promise<HistoryRead> => {
    const found = await historyWhere(instanceId);
    if ("fault" in found) {
      return found;
    }
    const [held] = ctx.db.getInstancesByIds([instanceId]);
    const prior = held ? ctx.db.priorConversations(held.id) : [];
    const { where } = found;
    const row = "row" in found ? found.row : held;
    const began = Date.now();
    const current = await currentWindow(
      where,
      at,
      "cut" in found ? found.cut : undefined,
      signal
    );
    if ("fault" in current) {
      return current;
    }
    const read = Date.now();
    const older = olderOf(prior.length, current.older);
    const stored = current.entries;
    // Pictures as references to the media store, before a send's record is
    // filled from one of these entries.
    externalizeImages(stored);
    const records = recordMap(
      ctx.sendLines(row?.id, stored, true, older === null)
    );
    const transcript = withoutPings(stored, records);
    const lines = row ? readRowHistory(row, transcript, older === null) : [];
    const done = Date.now();
    if (done - began >= SLOW_HISTORY_MS) {
      console.info(
        `[transcripts] ${shortId(instanceId)}'s newest window: ${stored.length} entries read in ${read - began} ms, put together here in ${done - read} ms`
      );
    }
    return { entries: transcript, lines, records, where, older };
  };

  /**
   * The window before one that began at `older` in conversation
   * `conversation` (the session's own is the last, after the
   * {@link PriorConversation}s it went on from): the window before it there,
   * else the newest of the conversation before, else none.
   */
  const olderOf = (
    conversation: number,
    older: string | null
  ): HistoryCursor | null => {
    if (older !== null) {
      return { conversation, before: older };
    }
    return conversation > 0
      ? { conversation: conversation - 1, before: null }
      : null;
  };

  /**
   * The window `cursor` names of a session's stored history, with the
   * records of the sends it holds. A conversation the session went on from
   * ends on the line that stands between it and the next ("Continued on
   * …"); the window that reaches the start of them all begins with where
   * the session's project was moved to its machine.
   */
  const readOlder = async (
    instanceId: string,
    cursor: HistoryCursor,
    /** Its asker's: the machine's read is let go once it aborts. */
    signal: AbortSignal
  ): Promise<OlderRead> => {
    const found = await conversationWhere(instanceId, cursor.conversation);
    if ("fault" in found) {
      return found;
    }
    const { conversation, row, where } = found;
    if (!where.sessionKey) {
      return { entries: [], records: {}, older: null };
    }
    const window = await storedWindow(
      where,
      cursor.before === null
        ? {
            end: "newest",
            /* @limit measured: a page; the next page's cursor rides the answer. 300 is the rows one page returns */ limit:
              HISTORY_WINDOW,
          }
        : {
            before: cursor.before,
            /* @limit measured: a page; the next page's cursor rides the answer. 300 is the rows one page returns */ limit:
              HISTORY_WINDOW,
          },
      signal
    );
    if ("fault" in window) {
      return window;
    }
    const { entries } = window;
    // A conversation the session went on from ends on the line between it
    // and the next: its newest window's last.
    const line =
      row && cursor.before === null
        ? betweenLine(row, conversation)
        : undefined;
    if (line) {
      entries.push(line);
    }
    const older = olderOf(cursor.conversation, window.older);
    externalizeImages(entries);
    const records = recordMap(
      ctx.sendLines(row?.id, entries, false, older === null)
    );
    const transcript = withoutPings(entries, records);
    if (row && older === null) {
      placeMovedHere(row, transcript);
      nameFromStart(row, transcript);
    }
    return { entries: transcript, records, older };
  };

  /**
   * Where the session's conversation `index` is stored: one it went on from
   * ({@link PriorConversation}), or its own after them.
   */
  const conversationWhere = async (
    instanceId: string,
    index: number
  ): Promise<
    | {
        conversation: PriorConversation | undefined;
        row: InstanceRow | undefined;
        where: TranscriptWhere;
      }
    | HistoryFault
  > => {
    const found = await historyWhere(instanceId);
    if ("fault" in found) {
      return found;
    }
    const [held] = ctx.db.getInstancesByIds([instanceId]);
    const row = "row" in found ? found.row : held;
    const conversation = row
      ? ctx.db.priorConversations(row.id)[index]
      : undefined;
    return {
      conversation,
      row,
      where: conversation
        ? {
            ...found.where,
            sessionKey: conversation.sessionId,
            harness: conversation.harness,
          }
        : found.where,
    };
  };

  /** The line between a conversation the session went on from and the next ("Continued on …"), if any. */
  const betweenLine = (
    row: InstanceRow,
    conversation: PriorConversation | undefined
  ): SessionMessage | undefined => {
    const event = conversation?.next
      ? ctx.db.atLimit
          .events([row.id])
          .find((one) => one.id === conversation.next)
      : undefined;
    return event ? limitEntry(row, event) : undefined;
  };

  /**
   * A stored transcript without its keep-alive pings: a ping and its answer
   * are hidden together, also after a hub restart (a new main-loop user
   * prompt closes that range; tool results do not), and their records go.
   */
  const withoutPings = (
    entries: SessionMessage[],
    records: Record<string, SendRecord>
  ): SessionMessage[] => {
    let quiet = false;
    const kept = entries.filter((entry) => {
      if (
        entry.type === "user" &&
        !entry.parent_tool_use_id &&
        userTurnText(entry)
      ) {
        quiet = (entry.sends ?? []).some(
          (id) => records[id]?.keepAlive === true
        );
      }
      return !quiet;
    });
    for (const [id, record] of Object.entries(records)) {
      if (record.keepAlive) {
        delete records[id];
      }
    }
    return kept;
  };

  /**
   * The newest window of the conversation a session runs now, as its
   * machine stores it (none yet: nothing), cut after the entry `at` a rewind
   * names, else after a fork's own `cut`.
   */
  const currentWindow = async (
    where: TranscriptWhere,
    at: string | undefined,
    forked: string | undefined,
    signal: AbortSignal
  ): Promise<TranscriptWindow | HistoryFault> => {
    if (!where.sessionKey) {
      return { entries: [], older: null, newer: null };
    }
    const cut = at ?? forked;
    const window = await storedWindow(
      where,
      cut
        ? {
            through: cut,
            /* @limit measured: a page; the next page's cursor rides the answer. 300 is the rows one page returns */ limit:
              HISTORY_WINDOW,
          }
        : {
            end: "newest",
            /* @limit measured: a page; the next page's cursor rides the answer. 300 is the rows one page returns */ limit:
              HISTORY_WINDOW,
          },
      signal
    );
    if ("fault" in window) {
      return window;
    }
    const last = window.entries.at(-1);
    if (cut && last?.uuid === cut && !includesRewindAnchor(where, last, at)) {
      window.entries.pop();
    }
    return window;
  };

  /** One of the hub's lines at an account's limit, as a stored transcript entry holds it. */
  const limitEntry = (
    row: { sessionId: string | null },
    event: { id: string; at: number; move: AccountMove }
  ): SessionMessage => ({
    type: "system",
    uuid: `limit-${event.id}`,
    session_id: row.sessionId ?? "",
    parent_tool_use_id: null,
    parent_agent_id: null,
    message: limitLine(row, event),
    timestamp: new Date(event.at).toISOString(),
  });

  /**
   * A row nobody has named, named from its stored transcript's oldest user
   * turn that says anything: the unambiguous answer to what the session is
   * called (write-once), read once the window that reaches the start is.
   */
  const nameFromStart = (
    row: InstanceRow,
    transcript: SessionMessage[]
  ): void => {
    if (!(row.title || row.derivedTitle)) {
      const first = ctx.firstTurnOf(transcript);
      if (first) {
        ctx.nameFromFirstTurn(row.id, first);
      }
    }
  };

  /**
   * What a stored transcript's newest window says about the row it belongs
   * to: a session the hub holds in custody ends on the notice that says so,
   * and, when the window reaches the start (`start`), its oldest user turn
   * names it ({@link nameFromStart}) and where its project was moved to its
   * machine opens it. Returns the hub's own lines for the builder to place,
   * each after the rows it followed when it was first placed (core
   * `HubLine`, `line_anchors`): the account lines but the one between two of
   * its conversations, which stands between them already ({@link readOlder}),
   * the lines its machine said ({@link noteMachineLine}), fleet watch's
   * (`noteWatch`), its context's (`noteContext`), the notices owed to it
   * that ended undelivered (owed-ends.ts), and where it
   * started again fresh ({@link noteFreshStart}).
   */
  const readRowHistory = (
    row: InstanceRow,
    transcript: SessionMessage[],
    start: boolean
  ): HubLine[] => {
    if (start) {
      nameFromStart(row, transcript);
    }
    const lineAnchors = ctx.db.lineAnchorsOf(row.id);
    const placed = (entry: SessionMessage, at: number): HubLine => ({
      entry,
      at,
      after: lineAnchors.get(entry.uuid) ?? null,
    });
    const between = new Set(
      ctx.db.priorConversations(row.id).map((conversation) => conversation.next)
    );
    const lines = ctx.db.atLimit
      .events([row.id])
      .filter((event) => !between.has(event.id))
      .map((event) => placed(limitEntry(row, event), event.at));
    for (const note of ctx.db.machineLinesOf(row.id)) {
      lines.push(placed(lineEntry(row, machineLine(row, note)), note.at));
    }
    // The lines the hub kept on its row, each as its kind draws it.
    for (const [said, message] of [
      ...ctx.db
        .watchLinesOf(row.id)
        .map((one) => [one, watchLine(row, one)] as const),
      ...ctx.db
        .unsentLinesOf(row.id)
        .map((one) => [one, unsentLine(row, one)] as const),
      ...ctx.db
        .recapLinesOf(row.id)
        .map((one) => [one, recapLine(row, one)] as const),
      ...ctx.db
        .contextLinesOf(row.id)
        .map((one) => [one, contextLine(row, one)] as const),
    ]) {
      lines.push(placed(lineEntry(row, message), said.at));
    }
    for (const kept of ctx.db.projectNotes.of(row.id)) {
      lines.push(placed(lineEntry(row, projectNoteLine(row, kept)), kept.at));
    }
    const fresh = ctx.db.freshStartOf(row.id);
    if (fresh !== null) {
      lines.push(placed(lineEntry(row, freshStartLine(row, fresh)), fresh));
    }
    const held = ctx.heldSessions.get(row.id);
    if (
      held &&
      ctx.registry.agent(row.machineId) &&
      (row.status === "sleeping" || row.status === "error")
    ) {
      transcript.push({
        type: "system",
        uuid: `custody-held-${row.id}`,
        session_id: row.sessionId ?? "",
        parent_tool_use_id: null,
        parent_agent_id: null,
        message: custodyLine(row, held.reason),
      });
    }
    if (start) {
      placeMovedHere(row, transcript);
    }
    return lines;
  };

  /** One of the hub's lines, `message`, as a stored transcript entry holds it. */
  const lineEntry = (
    row: { sessionId: string | null },
    message: HubLineMessage
  ): SessionMessage => ({
    type: "system",
    uuid: message.uuid,
    session_id: row.sessionId ?? "",
    parent_tool_use_id: null,
    parent_agent_id: null,
    message,
    ...(message.timestamp ? { timestamp: message.timestamp } : {}),
  });

  /** Where the session's project was moved to its machine for it: the transcript's first row. */
  const placeMovedHere = (
    row: InstanceRow,
    transcript: SessionMessage[]
  ): void => {
    const line = ctx.db.movedHereOf(row.id);
    if (!line) {
      return;
    }
    transcript.unshift({
      type: "system",
      uuid: `moved-here-${row.id}`,
      session_id: row.sessionId ?? "",
      parent_tool_use_id: null,
      parent_agent_id: null,
      message: movedHereLine(row, line),
      timestamp: new Date(line.at).toISOString(),
    });
  };

  /**
   * The first thing the stored conversation under `where` was asked: its
   * oldest user turn that says anything (`firstTurnOf`), read a window at a
   * time from its start until one does, never the whole of it. Undefined
   * when its machine does not answer, or no turn says anything.
   */
  const storedFirstTurn = async (
    where: TranscriptWhere,
    signal: AbortSignal
  ): Promise<string | undefined> => {
    for (let start: string | null = null; ;) {
      const window = await storedWindow(
        where,
        // @limit measured: a page; the next page's cursor rides the answer. 40 is the rows one page returns
        { start, limit: FIRST_TURN_WINDOW },
        signal
      );
      if ("fault" in window) {
        return;
      }
      const first = ctx.firstTurnOf(window.entries);
      if (first || window.newer === null) {
        return first;
      }
      start = window.newer;
    }
  };

  return {
    forkSeeds,
    storedFirstTurn,
    readHistory,
    readOlder,
  };
};
