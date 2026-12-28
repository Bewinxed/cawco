/** What a session's row says when its daemon or server went away under it. */

import { serverDownStatus } from "../fleet-fault-reason";
import { fleetFaultWords } from "./fleet-faults";

/**
 * What the hub records on a session whose conversation its harness no longer
 * stores (core relaunch.ts `conversationGone`): a Claude Code transcript
 * missing from its machine, an OpenCode session no database on its machine
 * holds. It never runs on that conversation again.
 */
export const CONVERSATION_GONE =
  "This conversation is gone and cannot be resumed. Start a new session to continue working.";

/** The same on the session's own page, where its composer stood: what is gone, and the way on ({@link CONVERSATION_GONE}). */
export const conversationGoneWords = {
  title: "This conversation is gone",
  /** Its page has none of it to show. */
  line: (machine: string): string =>
    `${machine} no longer has it, so it can't go on.`,
  /** Under what its page still shows. */
  under: "This conversation is gone and can't go on.",
  start: "Start a new session",
};

/**
 * What a session's row says when its process went inside a turn and no
 * conversation was named for it, to CawCo or to its machine: there is nothing
 * to go on with (hub cut-turns.ts `hearTurnsLeft`).
 */
export const TURN_LOST =
  "Its process ended before its conversation had a name, so what it was working on is lost. A message to it starts it afresh.";

/**
 * Why a fork nobody has written to can't start again (core relaunch.ts
 * `relaunchOf`): it has no conversation of its own yet, and the point it was
 * made at isn't known, so neither is what it would hold.
 */
export const FORK_POINT_UNKEPT =
  "This fork ended before its first message, and the point it was forked at wasn't kept. Fork the original session again.";

/**
 * The error an OpenCode session's turn ends with when the server it ran in
 * stopped before finishing it, read back on reattach from the reply the
 * server kept unfinished. The turn did not end: it was cut, and the hub hands
 * it back to the session once.
 */
export const SERVER_STOPPED_MID_TURN =
  "The opencode server stopped before this turn finished; its reply is incomplete.";

const FINAL_STOP = /\.$/u;

/** What a session's transcript and its model are told of a server that did not connect ({@link MCP_NOT_CONNECTED}). */
export const mcpNotConnectedLine = (name: string, why: string): string => {
  const down = serverDownStatus(why);
  const reason =
    down === undefined
      ? why.trim().replace(FINAL_STOP, "")
      : fleetFaultWords.notAnswering("its server", down);
  return `${name} didn't connect: ${reason}. This session runs without its tools.`;
};

/**
 * A stop the hub sent and waited on while its machine held it, whose end
 * was not confirmed: `why` is the machine's silence (hub machine-words.ts
 * `silentWords`) or {@link STOP_ANSWERED_UNENDED}.
 */
export const stopUnconfirmed = (session: string, why: string): string =>
  `Session ${session} was told to stop and ${why}; the stop stays stored.`;

/**
 * A stop the hub stored and has not sent: `machine` is connected and cannot
 * read which processes it holds, as after its agent's restart (hub
 * session-lifecycle.ts `reconcile`).
 */
export const stopUnsent = (session: string, machine: string): string =>
  `The stop of session ${session} is stored and not sent yet, because ${machine} can't say which sessions it runs. It is sent as soon as ${machine} can.`;

/** {@link stopUnsent}, on the screen of the person who pressed Stop. */
export const stopUnsentHere = (machine: string): string =>
  `Stop is stored. It is sent as soon as ${machine} can say which sessions it runs.`;

/** A stop's session that runs again: something sent after the stop started it. */
export const stopStartedAgain = (session: string): string =>
  `Session ${session} was told to stop, and a message or a start after that stop runs it again.`;

/**
 * Why a machine couldn't end a session, on that session's row while its stop
 * is tried again (hub db instances.ts `stopRefusal`).
 */
export const stopRefusedWords = {
  /** Its turn was interrupted, and its server says it still runs. */
  turnRuns: (harness: string) => `${harness} is still running its turn.`,
  /** Its server can't be asked. */
  unread: (harness: string) => `${harness} isn't answering.`,
  /** Its server doesn't answer, though it runs: a person's next Stop ends it. */
  silent: (harness: string) =>
    `${harness} isn't answering. Stop it again to restart its server: the other sessions on it go on from the next one.`,
  /** Its server waits in the kernel, where no signal ends it. */
  onDisk: (harness: string) =>
    `${harness} is waiting on a disk that doesn't answer, and can't be ended until it does.`,
  /** It never named its conversation, and its folder has one running that no session claims. */
  unclaimed: (harness: string) =>
    `${harness} is still running something in its folder.`,
  /** Its own process outlived being ended. */
  processRuns: "Its process is still running.",
};

/** The machine answered a stop without its end being confirmed ({@link stopUnconfirmed}). */
export const STOP_ANSWERED_UNENDED =
  "its machine answered without confirming its end";
