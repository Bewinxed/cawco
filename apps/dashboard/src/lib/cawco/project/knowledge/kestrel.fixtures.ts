/**
 * Project Kestrel, a private-equity deal team's project whose work lives in
 * its folder on the hub, as the hub would hand it to the dashboard: its
 * folder's files, its tasks (each a workstream), the asks its sessions
 * park, its decision pages and the sizes this device last saw its files
 * at. The states files of Home and the rail's files read it
 * (knowledge-project-live.svelte, KnowledgeProject.stories.ts).
 */

import { ASK_USER_QUESTION } from "@cawco/core/ask-tools";
import type { DecisionPageSummary } from "@cawco/core/decisions";
import { outputArtifacts } from "@cawco/core/deliverables";
import { KEPT_BOTH_FIELD, keptFieldOf } from "@cawco/core/kept-both";
import { HOUR_MS, MINUTE_MS } from "@cawco/core/time";
import type {
  StagesView,
  TaskAttempt,
  TaskSummary,
  TaskView,
} from "../../project-tasks";
import type { ProjectRow } from "../../projects";
import type { BlockedRequest } from "../../stores/sessions.svelte";
import type { FolderEntry } from "./project-folder.svelte";

export const KESTREL_ID = "kestrel";
export const KESTREL_NAME = "Project Kestrel";

/** Its row as `/api/projects` lists it: a folder on the hub and no checkout. */
export const KESTREL_ROW: ProjectRow = {
  account: null,
  accountAtLimit: "wait",
  areaId: null,
  cap: null,
  cawHarness: "claude",
  cawModel: null,
  conversationInstanceId: null,
  createdAt: "2026-11-20T09:00:00.000Z",
  eventsOn: true,
  id: KESTREL_ID,
  lands: "main",
  lfsConnection: null,
  lfsUrl: null,
  links: [],
  name: KESTREL_NAME,
  outsiders: "hold",
  places: [],
  primaryPlaceId: null,
};

export const LBO = "01 Model/Kestrel LBO.xlsx";
const QOE = "01 Model/QoE tie-out.xlsx";
export const REDLINE = "02 IC materials/Trask-MSA-redline.docx";
export const DECK = "02 IC materials/Market pages.pptx";
const DECK_COPY = "02 IC materials/Market pages (your copy).pptx";
export const MEMO = "Pages/Kestrel IC memo.md";

/** The folder as the hub lists it, recursive, folders before what they hold. */
export const KESTREL_FOLDER: FolderEntry[] = [
  { kind: "folder", path: "01 Model" },
  { kind: "file", path: LBO, size: 428_032 },
  { kind: "file", path: QOE, size: 292_864 },
  { kind: "folder", path: "02 IC materials" },
  { kind: "file", path: DECK_COPY, size: 1_981_440 },
  { kind: "file", path: DECK, size: 1_992_294 },
  { kind: "file", path: REDLINE, size: 167_936 },
  { kind: "folder", path: "Pages" },
  { kind: "file", path: MEMO, size: 9216 },
  { kind: "file", path: "AGENTS.md", size: 1402 },
  { kind: "file", path: "CIM.pdf", size: 8_808_038 },
  { kind: "file", path: "Market study.pdf", size: 4_299_161 },
  { kind: "file", path: "QoE draft.pdf", size: 2_411_724 },
];

/**
 * The sizes this device last saw the files at: the redline and the copy
 * kept beside the deck came since, and the QoE tie-out changed since.
 */
export const KESTREL_SEEN: FolderEntry[] = KESTREL_FOLDER.filter(
  (entry) => entry.path !== REDLINE && entry.path !== DECK_COPY
).map((entry) => (entry.path === QOE ? { ...entry, size: 281_600 } : entry));

/** The IC memo as its file reads. */
export const MEMO_TEXT = `# Kestrel IC memo

**Recommendation:** approve a bid for Alder Drive Systems at 11.0x FY25 adjusted EBITDA ($104.0M), an enterprise value of $1,144M.

## Returns

| Case | Exit multiple | MOIC | IRR |
| --- | ---: | ---: | ---: |
| Base | 11.0x | 2.67x | 21.7% |
| Downside | 9.5x | 1.94x | 14.2% |
| Upside | 12.0x | 3.11x | 25.4% |

## What we still need

- Payroll support for the $0.6M Q4 severance add-back (QoE tie-out, row 11).
- A pick on slide 2’s horizon: 2028 ($10.4bn) or 2030 ($15.2bn).
- Trask’s answer on the $250k liability cap, half our $500k fallback.
`;

const attempt = (
  over: Partial<TaskAttempt> & Pick<TaskAttempt, "startedAt">
): TaskAttempt => ({
  by: "attempt",
  endedAt: null,
  endedHow: null,
  headline: null,
  instanceId: `sess-${over.startedAt}`,
  result: null,
  state: "running",
  waitedOn: [],
  workItemId: `item-${over.startedAt}`,
  ...over,
});

const task = (
  over: Partial<TaskSummary> &
    Pick<TaskSummary, "id" | "title" | "stage" | "kind" | "number">
): TaskSummary => ({
  archivedAt: null,
  attempts: [],
  builtOn: [],
  closeReason: null,
  completedAt: null,
  createdAt: 0,
  createdBy: null,
  droppedAt: null,
  duplicateOf: null,
  fields: {},
  foundIn: null,
  heldBy: null,
  labels: [],
  lastAttemptFailed: false,
  lastAttemptStopped: false,
  links: [],
  liveAttempt: false,
  needsYou: false,
  outputs: [],
  partOf: null,
  parts: [],
  path: `tasks/${over.id}.md`,
  problem: null,
  queuedStart: false,
  rank: null,
  ready: false,
  startedAt: null,
  startProblem: null,
  todos: { done: 0, total: 0 },
  type: null,
  unblocks: [],
  updatedAt: 0,
  updatedBy: null,
  waits: [],
  waitsOn: [],
  ...over,
});

/** Kestrel's stages, as its board names them. */
export const KESTREL_STAGES: Record<string, string> = {
  todo: "To do",
  doing: "Checking the work",
  review: "Your review",
  done: "Done",
  dropped: "Dropped",
};

/** Its tasks at `now`: one asking, one clash to pick, one running, three closed. */
export function kestrelTasks(now: number): TaskSummary[] {
  return [
    task({
      id: "tsk-12",
      number: 12,
      title: "Market pages",
      stage: "review",
      kind: "you",
      needsYou: true,
      outputs: [DECK],
      updatedAt: now - 12 * MINUTE_MS,
      attempts: [attempt({ startedAt: now - 40 * MINUTE_MS })],
    }),
    task({
      id: "tsk-16",
      number: 16,
      title: "Pick which copy of Market pages.pptx goes on",
      stage: "review",
      kind: "you",
      needsYou: true,
      partOf: "tsk-8",
      fields: {
        [KEPT_BOTH_FIELD]: keptFieldOf({ path: DECK, copy: DECK_COPY }),
      },
      updatedAt: now - 9 * MINUTE_MS,
    }),
    task({
      id: "tsk-14",
      number: 14,
      title: "LBO & IC memo",
      stage: "doing",
      kind: "active",
      liveAttempt: true,
      outputs: [MEMO, LBO],
      attempts: [attempt({ startedAt: now - (3 * MINUTE_MS + 18_000) })],
    }),
    task({
      id: "tsk-11",
      number: 11,
      title: "Trask MSA redline",
      stage: "done",
      kind: "done",
      completedAt: now - 28 * MINUTE_MS,
      outputs: [REDLINE],
      attempts: [
        attempt({
          startedAt: now - 40 * MINUTE_MS,
          endedAt: now - 28 * MINUTE_MS,
          state: "done",
          headline:
            "Wrote 14 tracked changes and 2 comments into the .docx; Section 10.1 caps liability at $250k, half our $500k fallback.",
        }),
      ],
    }),
    task({
      id: "tsk-9",
      number: 9,
      title: "QoE tie-out",
      stage: "done",
      kind: "done",
      completedAt: now - HOUR_MS,
      outputs: [QOE],
      attempts: [
        attempt({
          startedAt: now - 70 * MINUTE_MS,
          endedAt: now - HOUR_MS,
          state: "done",
          headline:
            "Ten of eleven FY25 add-backs tie to the QoE schedules ($5.2M supported); the $0.6M Q4 severance has no payroll support yet, flagged on row 11.",
        }),
      ],
    }),
    task({
      id: "tsk-8",
      number: 8,
      title: "Deck refresh from the Q2 board pack",
      stage: "done",
      kind: "done",
      completedAt: now - 2 * HOUR_MS,
      outputs: [DECK],
      parts: ["tsk-16"],
      attempts: [
        attempt({
          startedAt: now - 3 * HOUR_MS,
          endedAt: now - 2 * HOUR_MS,
          state: "done",
          headline:
            "Rebuilt the four market slides in the house deck: action titles, the header band and a source line under every exhibit.",
        }),
      ],
    }),
    task({
      id: "tsk-6",
      number: 6,
      title: "Customer concentration quotes",
      stage: "dropped",
      kind: "dropped",
      droppedAt: now - 5 * HOUR_MS,
      closeReason:
        "Granola isn’t connected, so the six expert calls couldn’t be read.",
    }),
  ];
}

/** The question the market pages' session parks: one pick of two options. */
export function kestrelAsks(now: number): Record<string, BlockedRequest[]> {
  const question =
    "Should slide 2’s market forecast stop at 2028 ($10.4bn), or run to 2030 ($15.2bn)?";
  return {
    "tsk-12": [
      {
        cwd: `projects/${KESTREL_ID}`,
        hostname: "obelisk-of-light",
        instanceId: `sess-${now - 40 * MINUTE_MS}`,
        machineId: "machine-obelisk",
        stale: false,
        request: {
          heard: 1,
          input: {
            questions: [
              {
                header: "Horizon",
                multiSelect: false,
                question,
                options: [
                  {
                    label: "Run to 2030",
                    description: "Heavy-duty trucks drive 60% of the growth.",
                  },
                  {
                    label: "Stop at 2028",
                    description: "Matches the CIM’s own forecast window.",
                  },
                ],
              },
            ],
          },
          instanceId: `sess-${now - 40 * MINUTE_MS}`,
          presentation: {
            asker: "Market pages",
            changes: [],
            fields: [],
            project: KESTREL_NAME,
            summary: question,
          },
          raisedAt: now - 12 * MINUTE_MS,
          requestId: "ask-market-horizon",
          toolName: ASK_USER_QUESTION,
        },
      },
    ],
  };
}

const page = (
  over: Pick<DecisionPageSummary, "name" | "title" | "state" | "cards"> &
    Partial<DecisionPageSummary>
): DecisionPageSummary => ({
  after: [],
  answers: [],
  artifactId: `art-${over.name}`,
  decided: 0,
  notes: 0,
  picked: 0,
  questions: [],
  tasks: 0,
  unlocks: [],
  updatedAt: 0,
  writer: null,
  ...over,
});

/** Its decision pages. */
export function kestrelPages(now: number): DecisionPageSummary[] {
  return [
    page({
      name: "ic-memo-sign-off",
      title: "Kestrel IC memo sign-off",
      state: "picking",
      cards: 3,
      picked: 1,
      updatedAt: now - 4 * MINUTE_MS,
    }),
    page({
      name: "downside-exit",
      title: "Exit multiple for the downside case",
      state: "decided",
      cards: 2,
      picked: 2,
      decided: 2,
      updatedAt: now - 26 * HOUR_MS,
    }),
  ];
}

/** What each workstream was asked, as its task file's description says it. */
const DESCRIPTIONS: Record<string, string> = {
  "tsk-12":
    "Rebuild slide 2’s market sizing from the market study: the forecast, its CAGR and the source line under the exhibit.",
  "tsk-16":
    "Two copies of Market pages.pptx were kept when your edit met the deck refresh. Pick the one that goes on.",
  "tsk-14":
    "Run the base case at 11.0x FY25 adjusted EBITDA, add the downside and upside exits, and write the returns into the IC memo.",
  "tsk-11":
    "Redline the Trask MSA against our fallback positions: liability cap, payment terms and the renewal term.",
  "tsk-9":
    "Tie each FY25 add-back in the CIM to the QoE schedules, and flag any without support.",
  "tsk-8":
    "Refresh the four market slides from the Q2 board pack, in the house deck’s layout.",
  "tsk-6":
    "Pull the customer concentration quotes from the six expert calls into one page.",
};

/** A task as the hub reads it whole (`/tasks/:id`), from its summary: each finished attempt's headline is what it handed in, with the task's files. */
export function kestrelTaskView(summary: TaskSummary): TaskView {
  const first = Math.min(
    ...summary.attempts.map((one) => one.startedAt),
    summary.updatedAt || Number.POSITIVE_INFINITY
  );
  const made = Number.isFinite(first) ? first - HOUR_MS : summary.createdAt;
  return {
    ...summary,
    createdAt: made,
    updatedAt: summary.completedAt ?? summary.droppedAt ?? summary.updatedAt,
    attempts: summary.attempts.map((one) =>
      one.headline && one.endedAt !== null
        ? {
            ...one,
            result: {
              summary: one.headline,
              check: [],
              artifacts: outputArtifacts(summary.outputs),
              at: one.endedAt,
            },
          }
        : one
    ),
    acceptance: "",
    checks: [],
    comments: [],
    description: DESCRIPTIONS[summary.id] ?? "",
    extra: {},
    foundInNamed: null,
    hash: "0".repeat(64),
    lands: null,
    links: [],
    problems: [],
    result: null,
    sections: [],
    sendBack: null,
    todos: [],
  };
}

/** Kestrel's stages as the hub reads its stages.md: To do, then the work, your review, and the two ends. */
export const KESTREL_STAGES_VIEW: StagesView = {
  decisionStarters: [],
  moves: [{ from: "*", to: "*", who: ["you", "session"] }],
  problems: [],
  routineStarters: [],
  source: "file",
  stages: [
    { name: "todo", kind: "todo", hooks: {} },
    { name: "doing", kind: "active", hooks: {} },
    { name: "review", kind: "you", hooks: {} },
    { name: "done", kind: "done", hooks: {} },
    { name: "dropped", kind: "dropped", hooks: {} },
  ],
  starters: [],
  template: null,
  views: [],
};
