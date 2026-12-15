/**
 * The person's return, as a session says it (core return-recap.ts): the
 * card over its composer, with the button that wakes the session to tell
 * them what it held for them (hub return-recap.ts `wake`), and the
 * transcript's line where it happened, counting what the card lists.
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
  /** The card's button: the session is sent one turn to tell them what it held for them. */
  wake: "Catch me up",
  /** The person's press as their transcript draws the send it made (CawCo's notice, its line). */
  woke: "Asked it to catch you up",
  /** What the session reads of the press: the hub's words, the same every time. */
  wakeText:
    "The person is back from being away and asked you to catch them up. In your reply, tell them what you held for them while they were away: plan steps you finished or that wait on them, work that landed, and choices still open.",
  /** What the session did itself, a fact each. */
  worked: ({ turns, commits }: NonNullable<ReturnRecap["worked"]>): string[] =>
    [
      turns > 0 ? counted(turns, "turn", "turns") : "",
      commits > 0 ? counted(commits, "commit", "commits") : "",
    ].filter(Boolean),
  /** Under what waited on them as they came back, on the transcript's line: answered since or not. */
  waited: "Waited on you",
  /** The press on what waits on them now, by its kind: it opens where it is answered. */
  act: (kind: "card" | "judge" | "question" | "permission" | "connect") =>
    ({
      card: "Answer",
      question: "Answer",
      permission: "Answer",
      judge: "Judge",
      connect: "Connect",
    })[kind],
  /** Under work that landed: what happened, before the work's name. */
  landed: "Landed from",
  /** After a task's name: where its stage went. */
  movedTo: (stage: string): string => `moved to ${stage}`,
  /** A press on a line that already woke its session. */
  wokeAlready: "This session was already asked to catch you up.",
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
