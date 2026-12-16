/**
 * The person's return, as a session says it (core return-recap.ts): the
 * card over its composer, and the transcript's line where it happened.
 */

import { andList } from "@cawco/providers/names";
import type { ReturnRecap } from "../return-recap";
import { shortSha } from "../short-id";

/** `n` of a kind, counted: "1 task moved", "2 tasks moved". */
const counted = (n: number, one: string, many: string): string =>
  `${n} ${n === 1 ? one : many}`;

export const returnRecapWords = {
  /** The card's title, and the kind the transcript's line is drawn under. */
  noteKind: "While you were away",
  /** What the session did itself, a fact each, in the transcript's line's title. */
  worked: ({ turns, commits }: NonNullable<ReturnRecap["worked"]>): string[] =>
    [
      turns > 0 ? counted(turns, "turn", "turns") : "",
      commits > 0 ? counted(commits, "commit", "commits") : "",
    ].filter(Boolean),
  /** The card's lists, named for a screen reader: the questions open to them; and the changelog's what landed, pull requests, commits and tasks. */
  questions: "Open questions",
  landed: "Landed",
  pulls: "Pull requests",
  commits: "Commits",
  tasks: "Tasks",
  /** What a line's mark or chip says, on hover and focus: whether work waits on a question, or it waited as they came back (on the transcript's line); where a commit stands, pushed by the branch git named or not yet (a commit's chip); a task's move. */
  blocking: "Blocking",
  notBlocking: "Not blocking",
  waited: "Waited on you",
  pushedTo: (branch: string): string => `Pushed to ${branch}`,
  notPushed: "Local",
  /** A pull request's status chips in the changelog: review decision, 2-slot checks status, and terminal/draft states. */
  chip: {
    approved: "Approved",
    changes: "Changes requested",
    checks: "Checks",
    checksRunning: "Checks running",
    checksPassed: "Checks passed",
    checksFailed: "Checks failed",
    merged: "Merged",
    closed: "Closed",
    draft: "Draft",
    unread: "Not read",
  },
  moved: (from: string, to: string): string => `${from} to ${to}`,
  /** The commits of the night a pull request holds, after its standing. */
  holds: (n: number): string => counted(n, "commit", "commits"),
  /** A press on a line its session no longer keeps. */
  gone: "This recap is no longer kept.",
  /** The line: what it is, then what it holds, counted (a note draws its title alone). */
  title: (recap: ReturnRecap): string =>
    `${returnRecapWords.noteKind}: ${andList([
      ...(recap.waiting.length > 0
        ? [counted(recap.waiting.length, "waiting on you", "waiting on you")]
        : []),
      ...(recap.moved.length > 0
        ? [counted(recap.moved.length, "task moved", "tasks moved")]
        : []),
      ...(recap.landed.length > 0
        ? [counted(recap.landed.length, "delegate landed", "delegates landed")]
        : []),
      ...(recap.worked ? returnRecapWords.worked(recap.worked) : []),
    ])}`,
  /** What opens under it: each record by its link; the parts headed only when there are two or more. */
  detail: (recap: ReturnRecap): string => {
    const parts: { heading: string; lines: string[] }[] = [
      ...(recap.waiting.length > 0
        ? [
            {
              heading: "Waiting on you",
              lines: recap.waiting.map((link) => `- ${link}`),
            },
          ]
        : []),
      ...(recap.moved.length > 0
        ? [
            {
              heading: "Tasks moved",
              lines: recap.moved.map(
                ({ task, from, to }) => `- ${task}: ${from} → ${to}`
              ),
            },
          ]
        : []),
      ...(recap.landed.length > 0
        ? [
            {
              heading: "Delegates landed",
              lines: recap.landed.map(
                ({ work, commit, headline }) =>
                  `- ${work}${commit ? ` \`${shortSha(commit)}\`` : ""}${headline ? `: ${headline}` : ""}`
              ),
            },
          ]
        : []),
    ];
    return parts
      .map(({ heading, lines }) =>
        (parts.length > 1 ? [heading, ...lines] : lines).join("\n")
      )
      .join("\n\n");
  },
};
