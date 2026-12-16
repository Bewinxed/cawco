/**
 * A night away from a session, shaped as the hub keeps it (core
 * return-recap.ts): the recaps its stories draw, the questions its tree put
 * to the person, the tasks and delegates its links name, and the
 * conversation it happened in.
 */
import { RETURN_RECAP } from "@cawco/core/harness";
import type { InstanceRow } from "@cawco/core/protocol";
import { type ReturnRecap, replyHeadline } from "@cawco/core/return-recap";
import type { SessionPull } from "@cawco/core/session-pulls";
import type { SessionQuestion } from "@cawco/core/session-questions";
import type { Stage } from "@cawco/core/task-views";
import { returnRecapWords } from "@cawco/core/words/return-recap";
import type { Message } from "../types";

const BACK = Date.parse("2026-12-15T06:12:00Z");
const AWAY = BACK - 9 * 60 * 60 * 1000;

const NOTHING: ReturnRecap = {
  since: AWAY,
  back: BACK,
  waiting: [],
  moved: [],
  landed: [],
};

/** The delegates whose work landed, as the board holds them. */
const DELEGATES: [string, string][] = [
  ["c3f41446-0000-4000-8000-000000000001", "Keep the board's scroll"],
  [
    "c3f41446-0000-4000-8000-000000000002",
    "Move the sign-in for stored transcripts onto the hub",
  ],
];

/** The tasks that moved, as the hub reads each. */
export const TASKS: Record<string, { stage: string; title: string }> = {
  "tsk-97": { stage: "review", title: "Release health tiles" },
  "tsk-151": {
    stage: "in-progress",
    title: "Sign-in move for stored transcripts",
  },
  "tsk-203": {
    stage: "done",
    title: "دليل القواعد: أمثلة الهمزة والتنوين بلهجات الخليج والشام",
  },
};

/** The stage each task left. */
const LEFT: Record<string, string> = {
  "tsk-97": "in-progress",
  "tsk-151": "todo",
  "tsk-203": "review",
};

/** The project's stages, as its stages.md reads: review wears its own look. */
export const STAGES: Stage[] = [
  { name: "todo", kind: "todo", hooks: {} },
  { name: "in-progress", kind: "active", hooks: {} },
  { name: "review", kind: "waiting", icon: "eye", color: "cyan", hooks: {} },
  { name: "done", kind: "done", hooks: {} },
];

/** The branches its pushes went to: one under review since yesterday, one it opened a request for in the night. */
const HAMZA = "cawco/hamza-regions";
const LINT = "cawco/arabic-lint";

/** Its commits through the night, by subject: when (minutes in), its short name, where a push sent it. */
const COMMITS = [
  ["Keep regional hamza spellings in the hamza rule", 55, "3f9a1c2", HAMZA],
  ["Leave a bare alif at the start of a verb alone", 120, "a07e5d3", HAMZA],
  ["Put tanween on the letter before a final alif", 230, "8b04de7", LINT],
  ["No space before ، and ؛, one after", 410, "c51e9a0", null],
  ["Skip numbers written with a decimal comma", 440, "e92b6f4", null],
] as const;

/** It worked through the night and needs nothing. */
export const WORKED: ReturnRecap = {
  ...NOTHING,
  commits: COMMITS.map(([subject, minutes, sha, pushedTo]) => ({
    subject,
    at: AWAY + minutes * 60_000,
    sha,
    url: `https://github.com/robinvale/arabic-lint/commit/${sha}`,
    ...(pushedTo ? { pushedTo } : {}),
  })),
  worked: { turns: 6, commits: COMMITS.length },
};

/** Two questions wait, two delegates landed, two tasks moved, and it worked itself. */
export const BOTH: ReturnRecap = {
  ...NOTHING,
  waiting: [
    "[Does the sheet close from its leading edge?](cawco:artifact/a-sheet)",
    "[Release channel](cawco:artifact/a-release)",
  ],
  landed: [
    {
      work: `[${DELEGATES[0]?.[1]}](cawco:session/${DELEGATES[0]?.[0]})`,
      commit: "4f9c2e1a7b3d5e6f8091a2b3c4d5e6f708192a3b",
      at: AWAY + 150 * 60_000,
      headline:
        "The board keeps its place when the socket drops and comes back.",
    },
    {
      work: `[${DELEGATES[1]?.[1]}](cawco:session/${DELEGATES[1]?.[0]})`,
      commit: "b81d07ce92aa4f1d0c6e8b3f5a7d9e2c4b6a8f01",
      at: AWAY + 340 * 60_000,
      headline: "A stored transcript opens while its machine is away.",
    },
  ],
  moved: Object.entries(TASKS).map(([id, task], n) => ({
    task: `[${task.title}](cawco:task/cockpit/${id})`,
    from: LEFT[id] ?? "todo",
    to: task.stage,
    at: AWAY + (160 + n * 150) * 60_000,
  })),
  commits: WORKED.commits,
  worked: { turns: 14, commits: COMMITS.length },
};

const card = (
  key: string,
  words: string,
  artifact: { id: string; title: string }
): SessionQuestion => ({
  key: `card:${key}`,
  kind: "card",
  words,
  state: "open",
  answer: null,
  stop: { card: key },
  artifact: { ...artifact, kind: "page" },
  session: null,
});

/** What {@link BOTH} waits on, as the hub lists a session's questions. */
export const QUESTIONS: SessionQuestion[] = [
  card("edge", "Does the sheet close from its leading edge?", {
    id: "a-sheet",
    title: "Title bars: Close and the sheet's head",
  }),
  card(
    "channel",
    "Which release channel does the iOS build go out on: TestFlight's external group first, or the store's phased release?",
    { id: "a-release", title: "Release channel" }
  ),
];

/** The question its turn is parked on, in the composer. */
export const ASKED =
  "The rename touches 14 files outside the linter. Rename them in this change, or leave them for a second one?";

/** A permission its turn waits on beside the question, which the composer leaves to the recap. */
export const PUSH = "Push the linter branch to origin?";

/** The pull requests the session owns, as its row on the board carries them: checks running, checks failed, waiting for review, changes requested, and merged; pushed commits fold into their branch's request. */
const PULLS: SessionPull[] = [
  {
    url: "https://github.com/robinvale/arabic-lint/pull/41",
    repo: "robinvale/arabic-lint",
    ref: "#41",
    title: "Put tanween on the letter before a final alif",
    state: "open",
    checks: "pending",
    review: "approved",
    head: "8b04de7c41a9e2f05d3b6c7a8e9f0a1b2c3d4e5f",
    problem: null,
    ownedAt: AWAY + 240 * 60_000,
    movedAt: AWAY + 500 * 60_000,
  },
  {
    url: "https://github.com/robinvale/arabic-lint/pull/40",
    repo: "robinvale/arabic-lint",
    ref: "#40",
    title: "Strip tatweel before matching root letters",
    state: "open",
    checks: "red",
    review: "none",
    head: "7d3e9c1b4a82f06e5c1a9d3b7e4f2a8c6d0e1f32",
    problem: null,
    ownedAt: AWAY + 190 * 60_000,
    movedAt: AWAY + 420 * 60_000,
  },
  {
    url: "https://github.com/robinvale/arabic-lint/pull/39",
    repo: "robinvale/arabic-lint",
    ref: "#39",
    title: "Preserve dialect particles in stemmer",
    state: "open",
    checks: "green",
    review: "required",
    head: "4a9c2e8f1b50d73a6e2c8f4b9d1a3e7c5f0b2a48",
    problem: null,
    ownedAt: AWAY + 140 * 60_000,
    movedAt: AWAY + 360 * 60_000,
  },
  {
    url: "https://github.com/robinvale/arabic-lint/pull/38",
    repo: "robinvale/arabic-lint",
    ref: "#38",
    title: "Hamza placement by region",
    state: "open",
    checks: "green",
    review: "changes",
    head: "a07e5d3f9b21c8e64d0a7b3c5e1f2d9a8b6c4e70",
    problem: null,
    ownedAt: AWAY - 26 * 60 * 60_000,
    movedAt: AWAY + 300 * 60_000,
  },
  {
    url: "https://github.com/robinvale/arabic-lint/pull/36",
    repo: "robinvale/arabic-lint",
    ref: "#36",
    title: "Read the rules from one table",
    state: "merged",
    checks: "green",
    review: "approved",
    head: "5c2e9a41d7b03f86e1a4c9d2b7f05e3a6c8d1b94",
    problem: null,
    ownedAt: AWAY - 30 * 60 * 60_000,
    movedAt: AWAY + 90 * 60_000,
  },
];

/** The rows the board holds: the session, then the delegates its links name. */
export const rowsFor = (id: string): InstanceRow[] =>
  [[id, "Arabic linter"] as const, ...DELEGATES].map(
    ([one, title]) =>
      ({
        ...(one === id ? { pulls: PULLS } : {}),
        id: one,
        cwd: "/home/you/cockpit",
        harness: "claude",
        kind: "mainline",
        launchDir: "known",
        machineId: "build-box",
        sessionId: null,
        status: one === id ? "running" : "done",
        title,
        updatedAt: BACK,
      }) as unknown as InstanceRow
  );

const SAID: [by: "user" | "assistant", words: string][] = [
  [
    "user",
    "Finish the Arabic linter tonight, I'm off until the morning. Commit as you go.",
  ],
  [
    "assistant",
    "I'll take it rule by rule and commit each one once its cases pass: hamza placement first, then tanween, then the spacing round punctuation.",
  ],
  [
    "assistant",
    "Hamza placement is in. It reads the vowel before and after the letter, so `مسؤول` and `مسئول` are both kept where the writer's region uses them, and a bare alif at the start of a verb is left alone.",
  ],
  [
    "assistant",
    "Tanween is in. The mark goes on the letter before the final alif, and the rule now fixes the 212 places in the sample set that had it on the alif itself.",
  ],
  [
    "assistant",
    "The three rules are in and run over the sample set in 1.8 seconds.\n\nTanween is up for review in #41, and the spacing commits wait on the push. The next step is naming: the linter still calls its rules by number in 14 files outside its own folder.",
  ],
];

/** `recap` as the transcript draws its line. */
export const lineOf = (recap: ReturnRecap, id = "session"): Message => ({
  id: `${id}-recap-${recap.back}`,
  instanceId: id,
  type: "ui.system_note",
  content: returnRecapWords.detail(recap),
  timestamp: new Date(recap.back).toISOString(),
  metadata: {
    subtype: RETURN_RECAP,
    noteKind: returnRecapWords.noteKind,
    noteTitle: returnRecapWords.title(recap),
    recap,
  },
});

/** The session's conversation through the night to the person's return, its rows its own. */
export const nightOf = (id: string, recap: ReturnRecap): Message[] => [
  ...SAID.map(([type, content], at) => ({
    id: `${id}-${at}`,
    instanceId: id,
    type,
    content,
    timestamp: new Date(AWAY + at * 100 * 60_000).toISOString(),
  })),
  lineOf({ ...recap, stands: true }, id),
];

/** `recap` with where the night left off, as the hub keeps its last reply's first line and record. */
export const withReply = (id: string, recap: ReturnRecap): ReturnRecap => {
  const last = SAID.findLastIndex(([type]) => type === "assistant");
  const [, content] = SAID[last] ?? [];
  return content
    ? {
        ...recap,
        reply: {
          line: replyHeadline(content),
          record: `${id}-${last}`,
          at: AWAY + last * 100 * 60_000,
        },
      }
    : recap;
};
