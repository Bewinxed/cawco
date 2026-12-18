/**
 * A night away from a session, as its stories draw it: the notes its
 * session left the person (core away-note.ts), the tasks and delegates
 * their links name, the conversation it happened in, and the project the
 * hub offers to make of it.
 */
import type { AwayNote } from "@cawco/core/away-note";
import type { ProjectOfferSummary } from "@cawco/core/frames";
import type { InstanceRow } from "@cawco/core/protocol";
import type { Stage } from "@cawco/core/task-views";
import type { Message } from "../types";

const BACK = Date.parse("2026-12-18T06:12:00Z");
const AWAY = BACK - 9 * 60 * 60 * 1000;

/** The delegates the notes name, as the board holds them. */
const DELEGATES: [string, string][] = [
  ["c3f41446-0000-4000-8000-000000000001", "Keep the board's scroll"],
  [
    "c3f41446-0000-4000-8000-000000000002",
    "Move the sign-in for stored transcripts onto the hub",
  ],
];

/** The tasks the notes name, as the hub reads each. */
export const TASKS = {
  "tsk-151": {
    stage: "in-progress",
    title: "Sign-in move for stored transcripts",
  },
  "tsk-203": {
    stage: "review",
    title: "دليل القواعد: أمثلة الهمزة والتنوين بلهجات الخليج والشام",
  },
} satisfies Record<string, { stage: string; title: string }>;

/** The project's stages, as its stages.md reads: review wears its own look. */
export const STAGES: Stage[] = [
  { name: "todo", kind: "todo", hooks: {} },
  { name: "in-progress", kind: "active", hooks: {} },
  { name: "review", kind: "waiting", icon: "eye", color: "cyan", hooks: {} },
  { name: "done", kind: "done", hooks: {} },
];

/** The pages the notes name, as the panel knows them. */
export const PAGES = [
  {
    id: "a-sheet",
    name: "sheet-edge",
    title: "Does the sheet close from its leading edge?",
  },
  { id: "a-release", name: "release-channel", title: "Release channel" },
] as const;

const session = (n: 0 | 1): string =>
  `[${DELEGATES[n]?.[1]}](cawco:session/${DELEGATES[n]?.[0]})`;

/** What a night's work left for the person: what landed, what waits on them, what changed. */
export const NIGHT = [
  `The scroll fix landed: ${session(0)} keeps the board's place when the socket drops and comes back.`,
  "",
  "Two answers wait on you before the iOS build goes out:",
  "",
  `- [${PAGES[0].title}](cawco:artifact/${PAGES[0].id})`,
  `- [${PAGES[1].title}](cawco:artifact/${PAGES[1].id}): TestFlight's external group first, or the store's phased release.`,
].join("\n");

/** A longer night: more than the card's room, so it scrolls inside. */
export const LONG = [
  NIGHT,
  "",
  `${session(1)} failed the migration check on a copy of the hub's database: a stored transcript from before the move had no machine. A second attempt runs now, reading the machine from the session's row; [${TASKS["tsk-151"].title}](cawco:task/cockpit/tsk-151) stays in progress until it lands.`,
  "",
  `[${TASKS["tsk-203"].title}](cawco:task/cockpit/tsk-203) is in review: the Gulf and Levant examples are in, and 3 of its 41 cases still read the hamza on the line where the region writes it on a chair.`,
].join("\n");

/** `note` as the hub serves it for session `id`. */
export const noteOf = (id: string, note: string): AwayNote => ({
  instanceId: id,
  note,
  since: AWAY,
  at: BACK - 20 * 60_000,
});

/** The rows the board holds: the session, then the delegates its notes name. */
export const rowsFor = (id: string): InstanceRow[] =>
  [[id, "Arabic linter"] as const, ...DELEGATES].map(
    ([one, title]) =>
      ({
        id: one,
        cwd: "/home/you/cockpit",
        harness: "claude",
        kind: "mainline",
        launchDir: "known",
        machineId: "build-box",
        projectId: "cockpit",
        sessionId: null,
        status: one === id ? "running" : "done",
        title,
        updatedAt: BACK,
      }) as unknown as InstanceRow
  );

const SAID: [by: "user" | "assistant", words: string][] = [
  [
    "user",
    "Finish the Arabic linter tonight, I'm off until the morning. Hold anything that needs me.",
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
];

/** "Make this a project", as the hub offers it to a session that outgrew itself. */
export const offerOf = (id: string): ProjectOfferSummary => ({
  instanceId: id,
  line: "Three delegates and a plan have run here for four days. Make it a project?",
  offeredAt: Date.parse("2026-12-17T08:10:00Z"),
  reason: "delegates",
});

/** The question its turn is parked on, in the composer. */
export const ASKED =
  "The rename touches 14 files outside the linter. Rename them in this change, or leave them for a second one?";

/** The session's conversation through the night to the person's return, its rows its own. */
export const nightOf = (id: string): Message[] =>
  SAID.map(([type, content], at) => ({
    id: `${id}-${at}`,
    instanceId: id,
    type,
    content,
    timestamp: new Date(AWAY + at * 100 * 60_000).toISOString(),
  }));
