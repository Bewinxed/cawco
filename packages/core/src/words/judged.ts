/**
 * What the hub says of a finished task's acceptance criteria: the chip of
 * an attempt while its project's decider checks it (hub
 * acceptance-check.ts), the task's history as the hub moves it (hub
 * dispatch.ts `movedFor`), the comments it leaves on the task, what its
 * brief keeps of the comments, and how the task then shows that attempt
 * (hub tasks.ts `endedHowOf`). One name everywhere: acceptance criteria.
 */

/** "1 unmet criterion", "2 unmet criteria". */
const unmet = (count: number): string =>
  `${count} unmet ${count === 1 ? "criterion" : "criteria"}`;

export const judgedWords = {
  /** A brief's comments, cut to what the model's window holds: how many older ones it leaves out. */
  olderComments: (count: number): string =>
    `${count} older ${count === 1 ? "comment is" : "comments are"} in the task file.`,
  /** How an attempt sent back for unmet criteria ended, beside it on the task. */
  unmetHow: "Unmet acceptance criteria",

  // ── The attempt's chip in the session that asked (its status slot) ─────
  /** While its decider checks the attempt's change. */
  beingChecked: (decider: string): string => `being checked by ${decider}`,
  /** After a check found criteria unmet, while the worker fixes them. */
  fixing: (count: number): string => `fixing ${unmet(count)}`,

  // ── Comments on the task ───────────────────────────────────────────────
  /** The reviewer's comment after a not-met: each unmet criterion, then what is wrong and where. */
  unmetComment: (rows: readonly { line: string; note: string }[]): string =>
    rows.map((row) => `- ${row.line}\n  ${row.note}`).join("\n"),
  /** Criteria only the landed work can show, each with what will show it. */
  notShownYet: (rows: readonly { line: string; note: string }[]): string =>
    `Not shown yet:\n${rows.map((row) => `- ${row.line}\n  ${row.note}`).join("\n")}`,

  // ── Why the hub moved the task, in its history ─────────────────────────
  moved: {
    /** Closed: every criterion met, by whoever marks it done. */
    markedDone: (by: string): string => `Marked done by ${by}`,
    /** A coordinator's whole closed. */
    wholeDone: "The coordinator finished and every part is done",
    /** A coordinator's whole went back. */
    wholeBack: (how: string): string => `The coordinator ${how}`,
    /** How an attempt ended, when nothing more is said. */
    ended: (how: string): string => `The attempt ${how}`,
    /** Back to work: a criterion the landed work was checked against is unmet. */
    unmetLanded: (decider: string, count: number): string =>
      `${decider} found ${count} unmet acceptance ${count === 1 ? "criterion" : "criteria"} after the work landed`,
    /** Waits for you: it was blocked, and no session got its report. */
    blockedUnheard: "The attempt was blocked, and no session got its report",
    /** Waits for you: its attempt failed, and no session could start to judge that. */
    unjudged: (why: string): string =>
      `The attempt failed, and no session could start to look at it: ${why}`,
    /** Waits for you: this project's finished tasks wait for your review. */
    review: "Waiting for your review",
    /** Waits for you: its work landed, and its follow-up did not. */
    followUp: "The attempt's work landed, but its follow-up did not",
    /** Waits for you: it opened a pull request. */
    pullRequest: (url: string): string => `The attempt opened ${url}`,
    /** Waits for you: a criterion only the landed work shows. */
    notShown: (count: number): string =>
      `${count} acceptance ${count === 1 ? "criterion is" : "criteria are"} not shown yet`,
    /** Waits for you: its decider's check could not run, or ended with no verdict. */
    cameToYou: (reason: string): string => `Came to you: ${reason}`,
  },
  /** Why a check did not run, after "Came to you:": its reviewer could not start (Who decides' "can't run"). */
  cantRun: (decider: string, why: string): string =>
    `${decider} can't run: ${why}`,
  /** Why a check gave no word, after "Came to you:": its reviewer ended first. */
  endedUnjudged: (decider: string, how: string): string =>
    `${decider}'s check ${how} with no verdict`,
  /** How an attempt ended, said after "The attempt". */
  endedHow: {
    done: "finished",
    failed: "failed",
    cancelled: "was stopped",
  },
} as const;
