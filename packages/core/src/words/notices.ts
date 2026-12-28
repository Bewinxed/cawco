/**
 * What the person reads of a notice: a message CawCo put into a session's
 * conversation for its agent (a leak, a carry-on, a wake, a restart), drawn
 * in the person's transcript as one quiet CawCo row and never as the
 * person's own message (core transcript-rules.ts `sendRow`,
 * {@link import("../harness").CAWCO_NOTICE}). The agent reads the notice's
 * own text, unchanged; the row says in one line what happened, and opens to
 * that text.
 *
 * A notice's line is written where the notice is made, on its origin
 * (`origin.line`): the hub's leak and container words name what and whose.
 * One made with no line of its own is said by its kind, its origin's name,
 * here ({@link noticeLine}).
 */

import type { AskOutcome } from "../asks";

/** Each notice kind's line, by its `system` origin's name, for one made with no line of its own. */
const BY_KIND: Readonly<Record<string, string>> = {
  act: "Told what you did",
  ask: "Told about its ask",
  "ask-told": "Told about its ask",
  browser: "Told about the browser",
  caw: "Woke Caw",
  compaction: "Asked to file its open items and compact",
  containers: "Told about its containers",
  continuation: "Opened on the summary of its last conversation",
  keepalive: "Keep-alive ping",
  leak: "Told about processes it started",
  limit: "Told to carry on after the limit",
  "machine-pause": "Told the machine pause is over",
  "move-ended": "Told what became of its background work",
  plan: "Told your plan changes",
  restore: "Told about a restart",
  "tasks-cut": "Told about a restart",
  "work-ended": "Told a background task ended",
  "work-item": "Told about its work item",
};

/** The `system` origin name a routine's run goes under, `routine:<id>` (hub memory.ts `ROUTINE_ORIGIN`). */
const ROUTINE = "routine:";

export const noticeWords = {
  /** The record of notices seen reset, refused by the hub: what came of it (`hubRefusal`). */
  recordNotResetThen: "so the notices record was not reset. Try again.",
  /** CawCo's word to a session about the workspace of work it started: held, retired, or not retired (hub workspaces.ts `workspaceNotice`). */
  workspace: "Told about a delegate's workspace",
  /** A notice whose kind has no line here. */
  fallback: "Note from CawCo",
  /** A routine's run, woken by its schedule or event. */
  routine: "Woke for a routine",
  /** What a notice of something that runs on says after its line while it does ({@link noticeLine}). */
  running: "still running",
  /** And once it has ended. */
  ended: "ended since",
  /** A project made from a session's offer, told to its conversation to be set up (hub caw.ts `setup`). */
  setupFromOffer: "Asked Caw to set up the project you made",
  /** Why an ended session (stopping, stopped, discarded) takes nothing the person does on its artifacts, in a sentence's middle. */
  sessionEnded: "it has ended",
  /** What happened, as the trigger on a page whose every question has his answer while its writer takes no input says it (hub triggers.ts). */
  answeredPageTrigger:
    "Every question on a decision page is answered, and the session that wrote it takes no input.",
  /** What the session the trigger reaches is told with it: the page is its now, and how to read it. */
  answeredPageYours: (
    title: string,
    id: string,
    writer: string | null,
    why: string
  ) =>
    `Every question on “${title}” has the person's answer, and ${writer ? `the session that wrote it, ${writer}, takes no input now (${why})` : "no session holds it"}, so it is yours: read his picks and notes with artifact_read({ id: "${id}" }).`,
  /** Why a page's answers go to no one: its session takes no input (`why`), and it is in no project whose next session could. */
  pageNobody: (why: string) =>
    `The session that asked can't take them: ${why}.`,
  /** A decided page's Make tasks, asked of the session that holds it. */
  makeTasks: (title: string) => `Asked to make tasks from “${title}”`,
  /** The person's approval of a task, told to the session that filed it (hub task-approval.ts). */
  approved: (title: string) => `Told you approved “${title}”`,
  /** What the agent was sent, as the row opens to it. */
  sent: "Sent to the agent",
  /** A run of notices with no turn between them: the newest one's line, and how many more the row holds. */
  more: (count: number) => `${count} more`,
  /** Processes a session started left running after what started them ended; `by` names the delegate whose they are. */
  leftRunning: (count: number, by: string | null) =>
    `${count === 1 ? "1 process" : `${count} processes`} left running${by ? ` by ${by}` : ""}`,
  /** A process a session started climbing in memory, past its machine's threshold. */
  leaking: (command: string, resident: string, by: string | null) =>
    `${command} is leaking memory (${resident})${by ? ` in ${by}` : ""}`,
  /** The containers a session's work started were stopped as it ended; `by` names the delegate. */
  containersStopped: (by: string | null) =>
    `Containers stopped as ${by ?? "this session"} ended`,
  /** A session at its account's limit, or stopped by a failed sign-in, told to go on once that is over. */
  carryOn: {
    limit: "Told to carry on: the usage limit no longer applies",
    signin: "Told to carry on: the sign-in is fixed",
  },
  /** Waits the session set on the steps of its plan ended, waking it (hub step-waits.ts). */
  planWaitsEnded: (count: number) =>
    count === 1
      ? "A wait on its plan ended"
      : `${count} waits on its plan ended`,
  /**
   * What a session was told of an ask of its that is no answer of yours
   * (hub asks.ts, block-picks.ts, settling.ts). That a question was asked is
   * no line here: the question itself stands in the conversation.
   */
  askTold: {
    /** A question in its reply that could not be put to you. */
    refused: "Told its question couldn't be asked",
    /** What you approved, changed since you read it, so it did not run as approved. */
    moved: "Told what you approved has changed since",
    /** An ask the hub can no longer read, withdrawn as it came back. */
    unread: "Told its ask was withdrawn unanswered",
    /** A question another session closed, its work having moved on. */
    overtaken: "Told its question no longer waits on you",
    /** A card it was deciding, withdrawn by its asker. */
    withdrawn: "Told a card it was deciding was withdrawn",
  },
  /** A move to another account ended the background work its old process ran. */
  movedEnded: (tasks: number) =>
    `Told the account move ended ${tasks === 1 ? "1 background task" : `${tasks} background tasks`}`,
  /** Commands a session left running went on without its last process, and `ended` more could not. */
  workRunsOn: (running: number, ended: number) =>
    `Told ${running === 1 ? "1 background task still runs" : `${running} background tasks still run`}${ended > 0 ? `, ${ended} ended` : ""}`,
  /** A session started in a folder that another session made. */
  othersFolder:
    "This folder's settings, hooks, servers and instructions weren't loaded: another session made it",
  /** A session reaches a container runtime with no door of CawCo's. */
  containersUntracked: "Containers it starts won't stop with it",
  /**
   * Your answer to one of its asks (core asks.ts), by how it went, said to
   * you in your own conversation: what you did, then what came of it. A
   * permit's line moves from granted to lapsed when its turn ends unspent
   * (hub asks.ts `turnEnded`), as the hub writes it again on the send.
   */
  askAnswered: {
    ran: "You approved it; it ran",
    failed: "You approved it; it failed",
    declined: "You declined it",
    cut: "You approved it; the hub restarted before it finished",
    granted: "You approved it; it may make the call once this turn",
    lapsed: "You approved it; it lapsed unused when the turn ended",
    answered: "You answered it",
    dismissed: "You dismissed it",
    connected: "You signed in; the session has its tools",
    signedin: "You signed in; the session hasn't confirmed its tools",
    handedback: "You handed the browser back",
  } satisfies Record<AskOutcome, string>,
  /**
   * A question's answer told to the session, with the answers given, in
   * the order asked: what the person reads of it in the conversation.
   */
  askAnsweredWith: (answers: string) => `Your answer: ${answers}`,
  /** A question dismissed, with what it asked, so the record says which. */
  askDismissedWith: (questions: string) => `You dismissed: ${questions}`,
};

/** What a notice is about, without its live state: the line written where it was made, else its kind's. */
const lineOf = (origin: { line?: string; name?: string }): string => {
  if (origin.line) {
    return origin.line;
  }
  const name = origin.name ?? "";
  if (name.startsWith(ROUTINE)) {
    return noticeWords.routine;
  }
  return BY_KIND[name] ?? noticeWords.fallback;
};

/**
 * The line a notice's row says: what it is about, and, for something that
 * runs on (a leak's processes), whether it still does: "1 process left
 * running, still running", then "1 process left running, ended since" once
 * the hub has heard so.
 */
export const noticeLine = (origin: {
  line?: string;
  live?: "running" | "ended";
  name?: string;
}): string => {
  const line = lineOf(origin);
  if (!origin.live) {
    return line;
  }
  return `${line}, ${origin.live === "ended" ? noticeWords.ended : noticeWords.running}`;
};
