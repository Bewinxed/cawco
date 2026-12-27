/**
 * The fleet the parts page draws, written once a page into the stores the
 * parts read, as the hub's reads and frames would write them: the sidebar's
 * fleet (sidebar-fixture.ts: four projects, three machines with
 * nimbus-build-02 away, a session in every state the rail draws), and on top
 * of it what only the conversation parts read: the transcript of the
 * session that is asking ("Why does the hub's migration check refuse a
 * nightly branch", its Bash ask waiting), its three delegates (working,
 * needing me, done), and a short tail of what each other session did, which
 * its card shows.
 *
 * The hub a states file of the parts stands on (`partsHub`, through
 * hub/hub-fixture.ts) answers what a part asks by path (the @ menu's names,
 * the work item a file chip was changed in, a held session's transcript),
 * and any other read of the hub stays in flight, so what the stores hold is
 * what the parts show.
 */

import {
  ACCOUNT_RESERVE,
  type Account,
  type AccountForecast,
  CLAUDE_PROVIDER,
  type ProviderForecast,
} from "@cawco/core/accounts";
import type { AccountHue } from "@cawco/core/accounts/kinds";
import type {
  FindAnswer,
  FindConversation,
  FindResult,
} from "@cawco/core/find";
import type { HarnessKind } from "@cawco/core/harness/kinds";
import { presentPermission } from "@cawco/core/permission-presentation";
import { NO_SUGGESTIONS } from "@cawco/core/project-suggestions";
import type { InstanceRow, WorkItemSummary } from "@cawco/core/protocol";
import type { UserQuestion } from "@cawco/core/session-messages";
import type { StagesView, TaskList, TaskSummary } from "@cawco/core/task-views";
import { DAY_MS, HOUR_MS, MINUTE_MS } from "@cawco/core/time";
import type { TranscriptPage } from "@cawco/core/transcript-types";
import { delegateWaitWords } from "@cawco/core/words/delegate-waits";
import { judgedWords } from "@cawco/core/words/judged";
import { hubPath } from "@cawco/hub/client";
import { HttpResponse, http, type JsonBodyType } from "msw";
import type { StoryHub } from "#lib/cawco/hub/hub-fixture.js";
import { harnessOf, idOf, seedSidebar } from "#lib/cawco/sidebar-fixture.js";
import { accountsState } from "#lib/cawco/stores/accounts.svelte.js";
import {
  holdActivities,
  takePermissionRequest,
} from "#lib/cawco/stores/asks.svelte.js";
import { patchBoardRows } from "#lib/cawco/stores/board.svelte.js";
import {
  session,
  sessionsState,
  takePulseFrame,
} from "#lib/cawco/stores/sessions.svelte.js";
import { takeWorkItem } from "#lib/cawco/stores/work-items.svelte.js";
import { disclosure } from "#lib/cawco/transcript/disclosure.svelte.js";
import type { Message } from "#lib/cawco/types.js";
import { hub } from "#lib/platform/hub.js";
/** `bun run check` as it printed after the row grid change, a recording kept as it is. */
import checkOutput from "./outputs/check.txt?raw";

/** The fleet's sessions the parts name, by what each is doing (sidebar-fixture.ts `SESSIONS`). */
export const SESSIONS = {
  /** Working, open in front: "Move the sidebar onto the kit's row grid and glyphs". */
  working: idOf(1),
  /** Waiting on my go for a Bash command: "Why does the hub's migration check refuse a nightly branch". */
  asking: idOf(2),
  /** Thinking, its title the longest: "Cut the hero video to six seconds and caption it in four languages". */
  long: idOf(3),
  /** Its turn ended, unread: "Checkout returns 404 after payment". */
  unread: idOf(4),
  /** Failed: "Reconcile the ledger export". */
  failed: idOf(5),
  /** On nimbus-build-02, which is away: "Nightly eval run on the long-context suite". */
  away: idOf(6),
  /** Idle, read: "Usage tracker cleanup". */
  idle: idOf(7),
} as const;

/** A conversation whose sends the composer's recall wheel rolls through (composer-recall-part.svelte). */
export const RECALLED = idOf(40);

/** What I sent in it, oldest first, with how many minutes ago. */
const SENDS: [text: string, minutes: number][] = [
  ["Copy the hub's database to /tmp before you touch anything", 340],
  ["Why does the migration check read schema_version and not the files?", 310],
  ["Run the check against the copy, not the live hub", 290],
  ["Which hubs in the fleet still stand at 0141?", 250],
  ["Leave nimbus-build-02 alone until it's back online", 200],
  [
    "Write the fix so the check treats a migration still to run as pending, not as the branch being ahead",
    150,
  ],
  ["Show me the diff before you commit", 90],
  ["Ship it to nightly once the copy passes", 30],
];

/** The asking session's delegates. */
export const DELEGATES = {
  /** At work: its card stands in the conversation. */
  working: idOf(30),
  /**
   * At work, its command on nimbus-build-02 asked of its parent: the ask
   * waits in the parent's composer (AskParts DelegateAsk), never on its
   * own chip.
   */
  asking: idOf(31),
  /** Reported a minute ago. */
  done: idOf(32),
} as const;

const BUILD = "m-build-box";
const CWD = "/srv/cockpit";

/** The work item the migration check's file was changed in: what its chip opens. */
const CHANGED_IN = "wi-nightly-copy";

let at = 0;
/** A block of the asking session's transcript, `minutes` ago. */
const block = (
  type: Message["type"],
  content: string,
  minutes: number,
  metadata: Message["metadata"] = {},
  instanceId: string = SESSIONS.asking
): Message => {
  at += 1;
  return {
    id: `${instanceId}-parts-${at}`,
    instanceId,
    type,
    content,
    timestamp: new Date(Date.now() - minutes * MINUTE_MS).toISOString(),
    metadata,
  };
};

/** A call that ran (or is running) in session `instanceId`, `minutes` ago. */
const call = (
  tool: string,
  input: Record<string, unknown>,
  minutes: number,
  result = "",
  status: "success" | "error" | "pending" = "success",
  instanceId: string = SESSIONS.asking
): Message => {
  const made = block(
    "tool.use",
    "",
    minutes,
    {
      toolName: tool,
      toolInput: input,
      toolResult: result,
      toolStatus: status,
    },
    instanceId
  );
  return { ...made, toolCallId: `toolu_${made.id}` };
};

/** The asking session's conversation: the person's words, prose and code, calls, a thought, a delegate, a failure. */
function conversation(): Message[] {
  return [
    block(
      "user",
      "The migration check refuses the nightly branch with “schema is ahead of the hub”, and main passes. Why?",
      26
    ),
    block(
      "assistant",
      `I'll start where the check reads its branch, then compare the two schemas on [build-box](cawco:machine/${BUILD}).`,
      25
    ),
    block(
      "thinking",
      "The check compares the newest migration on the branch with the hub's schema_version row. Nightly carries 0142 from the ledger work; a hub last migrated from main stands at 0141, and the check reads that gap as the branch being ahead rather than a migration still to run.",
      25,
      { thinkingDurationMs: MINUTE_MS / 4 }
    ),
    call(
      "Read",
      { file_path: `${CWD}/scripts/migration-check.ts` },
      24,
      'const branchHead = newestMigration(branch);\nconst hubVersion = await readSchemaVersion(db);\nif (branchHead > hubVersion) {\n  refuse("schema is ahead of the hub");\n}'
    ),
    call(
      "Grep",
      { pattern: "schema_version", path: `${CWD}/packages/hub/src` },
      24,
      "packages/hub/src/db/migrate.ts:41\npackages/hub/src/db/schema.ts:12"
    ),
    call(
      "Bash",
      {
        command:
          "git log --oneline origin/main..origin/nightly -- packages/hub/migrations",
        description: "List the migrations nightly adds over main",
      },
      23,
      "a41c9e2 Ledger export keeps its cursor (0142_ledger_cursor.sql)"
    ),
    block(
      "assistant",
      [
        `Nightly carries one migration main doesn't: \`0142_ledger_cursor.sql\`, from [Reconcile the ledger export](cawco:session/${SESSIONS.failed}). The check compares the newest file on the branch with the hub's own \`schema_version\`, and treats any gap as the branch being ahead:`,
        "",
        "```ts",
        "if (branchHead > hubVersion) {",
        '  refuse("schema is ahead of the hub");',
        "}",
        "```",
        "",
        `So it refuses a migration that simply hasn't run yet, not a broken one. The fix belongs in [migration-check.ts](cawco:file/${CHANGED_IN}/scripts/migration-check.ts): run what's pending on a copy of the hub's database first, and refuse only when one of them fails.`,
      ].join("\n"),
      21
    ),
    block("tool.handoff", "", 20, {
      toolName: "mcp__cawco__delegate",
      toolInput: {
        title: "Run the nightly migrations on a copy of the hub's database",
        prompt:
          "Copy the hub's database on build-box, run every migration nightly adds over main against the copy, and report which pass and which fail, with each error whole.",
      },
      toolStatus: "success",
      handoffKind: "delegate",
      delegateInstanceId: DELEGATES.working,
      delegateTitle:
        "Run the nightly migrations on a copy of the hub's database",
      handoffBrief:
        "Copy the hub's database on build-box, run every migration nightly adds over main against the copy, and report which pass and which fail, with each error whole.",
      toolResult: `Started ${DELEGATES.working}`,
    }),
    call(
      "Bash",
      {
        command: "bun run check:migrations --branch nightly",
        description: "Run the migration check against the nightly branch",
      },
      12,
      "error: database is locked (SQLITE_BUSY)\n  at readSchemaVersion (scripts/migration-check.ts:18:9)",
      "error"
    ),
    block(
      "ui.error",
      "The hub held its database open, so the check couldn't read it.",
      11,
      { errorTitle: "Turn failed" }
    ),
    block("user", "Try it against a copy, not the live file.", 8),
    block(
      "assistant",
      `Copying it first, then I'll run the check on the copy on [build-box](cawco:machine/${BUILD}). That needs your go.`,
      7
    ),
  ];
}

const SIDEBAR = `${CWD}/apps/dashboard/src/lib/cawco/Sidebar.svelte`;
const ROW = `${CWD}/apps/dashboard/src/lib/cawco/SessionRow.svelte`;
const TREE = `${CWD}/apps/dashboard/src/lib/cawco/tree-lines.ts`;

/** The row grid as the agent proposes it: the fenced block in its reply. */
const ROW_GRID = [
  "/** The rail's row: a lead column, the words, and the end column. */",
  "export const RAIL_ROW = {",
  "  /** The lead column: a mark's box and the gap after it. */",
  '  lead: "var(--spacing-row-compact)",',
  '  gap: "var(--spacing-items)",',
  "  /** The words take the rest and never push the end column. */",
  '  words: "minmax(0, 1fr)",',
  "  /** The end column: the age, as wide as the widest in the tree. */",
  '  end: "max-content",',
  "} as const;",
  "",
  "export function railColumns(depth: number): string {",
  '  const step = [RAIL_ROW.lead, RAIL_ROW.gap].join(" + ");',
  '  const indent = "calc(" + depth + " * (" + step + "))";',
  "  return [",
  "    indent,",
  "    RAIL_ROW.lead,",
  "    RAIL_ROW.words,",
  "    RAIL_ROW.end,",
  '  ].join(" ");',
  "}",
].join("\n");

/** What the conversation in front asks me. */
const MACHINES_QUESTION: UserQuestion = {
  question:
    "The machines list draws a status dot, not a mark. How should its rows sit in the lead column?",
  header: "Machines",
  multiSelect: false,
  options: [
    {
      label: "Dot centred in the lead column",
      recommended: true,
      description:
        "Every row's words start at the same x; the dot stands where a mark would.",
    },
    {
      label: "Give each machine a mark",
      description:
        "A tile with the machine's glyph, the same size as a session's.",
    },
  ],
};

/** The open conversation in front: a long session with every kind of turn. */
function frontConversation(): Message[] {
  const s = SESSIONS.working;
  return [
    block(
      "user",
      "Move the sidebar onto the kit's row grid and glyphs.",
      58,
      {},
      s
    ),
    block(
      "assistant",
      [
        "I'll start with where the rows are drawn today, then the tree lines that hang off them. Three things set the sidebar apart from the kit right now:",
        "",
        "- `SessionRow.svelte` pads its own lead column instead of reading the row grid, so a session's mark and a project's folder start at different x.",
        "- The tree lines in `tree-lines.ts` assume a 20px mark, while the rows draw 16px boxes.",
        "- Each part of the sidebar wraps its rows in its own `div` with its own padding, so the room between parts differs.",
        "",
        `The kit's grid is in [ui/row](cawco:file/${CHANGED_IN}/apps/dashboard/src/lib/components/ui/row/row.svelte), the same one the board's lists use. I'll read the three files first.`,
      ].join("\n"),
      57,
      {},
      s
    ),
    block(
      "thinking",
      "The rail's tree steps each level by its parent's mark plus the row's gap, so if the mark size and the gap both come from tokens, the lines and the indents can't drift apart again. The end column has to be as wide as the widest age in the tree, or the titles will end at different x.",
      57,
      { thinkingDurationMs: MINUTE_MS / 3 },
      s
    ),
    call("Read", { file_path: SIDEBAR }, 56, "", "success", s),
    call("Read", { file_path: ROW }, 56, "", "success", s),
    call("Read", { file_path: TREE }, 56, "", "success", s),
    call(
      "Grep",
      {
        pattern: "row-grid|rows-grid|row-cells",
        path: `${CWD}/apps/dashboard/src`,
      },
      55,
      "apps/dashboard/src/design.css:1305\napps/dashboard/src/design.css:1312\napps/dashboard/src/lib/cawco/usage/LimitLines.svelte:39",
      "success",
      s
    ),
    call(
      "Bash",
      {
        command:
          "bun run lint -- apps/dashboard/src/lib/cawco --rule design/no-restyle",
        description: "Lint the sidebar's files for restyled kit components",
      },
      54,
      [
        "apps/dashboard/src/lib/cawco/SessionRow.svelte:520:9  design/no-restyle  min-h-8 restyles Sidebar.MenuButton's row height",
        "apps/dashboard/src/lib/cawco/home/GroupParent.svelte:81:3  design/no-restyle  ps-inset restyles Sidebar.MenuButton's inset",
        "",
        "2 problems (2 errors, 0 warnings)",
      ].join("\n"),
      "error",
      s
    ),
    block(
      "assistant",
      [
        "Two rows restyle the kit's button, which is why their insets drift. I'd put the rail's geometry in one place, so the rows, the tree lines and the end column all read the same numbers:",
        "",
        "```ts",
        ROW_GRID,
        "```",
        "",
        "Every row then draws on `railColumns(depth)`, the tree lines read the same lead and gap, and the two restyles go away. Nothing else on the board changes: the board's lists keep the kit's own grid.",
      ].join("\n"),
      52,
      {},
      s
    ),
    block(
      "user",
      "Do it, but keep the age column exactly where it is today. And check the projects list too, not just Recent: the folders there have the same problem, and the phone's sheet draws the same rows at a finger's height, so look at that before you call it done.",
      49,
      {},
      s
    ),
    call(
      "Edit",
      {
        file_path: ROW,
        old_string: [
          '<a class="flex items-center gap-items py-inside pl-inset pr-inset">',
          "  <SessionMark {agent} {status} />",
          '  <span class="flex-auto truncate">{title}</span>',
          '  <span class="num type-meta">{age}</span>',
          "</a>",
        ].join("\n"),
        new_string: [
          '<a class="grid items-center" style:grid-template-columns={railColumns(depth)}>',
          '  <span aria-hidden="true"></span>',
          "  <SessionMark {agent} {status} />",
          '  <span class="min-w-0 truncate">{title}</span>',
          '  <span class="num type-meta text-tx-2">{age}</span>',
          "</a>",
        ].join("\n"),
      },
      47,
      "",
      "success",
      s
    ),
    call(
      "Edit",
      {
        file_path: `${CWD}/apps/dashboard/src/lib/cawco/home/GroupParent.svelte`,
        old_string: '<Sidebar.MenuButton class="ps-inset">',
        new_string: "<Sidebar.MenuButton>",
      },
      46,
      "",
      "success",
      s
    ),
    block(
      "tool.handoff",
      "",
      45,
      {
        toolName: "mcp__cawco__delegate",
        toolInput: {
          title: "Measure the sidebar's rows on the phone's sheet at 390px",
          prompt:
            "Open the sidebar sheet at 390px on the stage, measure every row's lead, words and end column, and report any row whose title starts at a different x from its siblings.",
        },
        toolStatus: "success",
        handoffKind: "delegate",
        delegateInstanceId: DELEGATES.done,
        delegateTitle:
          "Measure the sidebar's rows on the phone's sheet at 390px",
        handoffBrief:
          "Open the sidebar sheet at 390px on the stage, measure every row's lead, words and end column, and report any row whose title starts at a different x from its siblings.",
        toolResult: `Started ${DELEGATES.done}`,
      },
      s
    ),
    call(
      "Bash",
      {
        command: "bun run check",
        description: "Run the repository's checks after the row grid change",
      },
      40,
      checkOutput.trimEnd(),
      "success",
      s
    ),
    block(
      "assistant",
      [
        "Done on Recent and Projects. Every row now reads `railColumns(depth)`, so:",
        "",
        "1. a session's tile starts exactly where its project's name starts, at every depth;",
        "2. the tree's tick ends one gap before the tile it reaches;",
        "3. the age column keeps its x, as you asked, measured at 244 on every row.",
        "",
        "Measured on the stage at 1440, before and after:",
        "",
        "| Row | Mark x before | Mark x after | Title x after | Age x |",
        "| --- | ---: | ---: | ---: | ---: |",
        "| cockpit (project) | 16 | 16 | 40 | |",
        "| Why does the hub's migration check refuse a nightly branch | 36 | 40 | 64 | 244 |",
        "| Move the sidebar onto the kit's row grid and glyphs | 36 | 40 | 64 | 244 |",
        "| Northwind onboarding and billing migration (project) | 16 | 16 | 40 | |",
        "| Checkout returns 404 after payment | 36 | 40 | 64 | 244 |",
        "",
        "The phone's sheet is with a delegate now, measuring every row at 390px. One thing I couldn't settle on my own: the machines list under Projects draws a status dot, not a mark, so it doesn't sit in the lead column the same way. I've asked how you want it.",
      ].join("\n"),
      12,
      {},
      s
    ),
  ];
}

/** A short tail of what a session did: what its card's live tail shows. */
const TAILS: [session: string, calls: [string, Record<string, unknown>][]][] = [
  [
    SESSIONS.long,
    [
      [
        "Bash",
        {
          command: "ffprobe -v error -show_entries format=duration hero.mp4",
          description: "Read the hero video's length",
        },
      ],
      ["Read", { file_path: "/srv/caw-landing/captions/hero.en.vtt" }],
    ],
  ],
  [
    SESSIONS.unread,
    [
      [
        "Read",
        { file_path: "/srv/northwind/src/routes/checkout/+page.server.ts" },
      ],
      [
        "Edit",
        { file_path: "/srv/northwind/src/routes/checkout/+page.server.ts" },
      ],
      [
        "Bash",
        { command: "bun test checkout", description: "Run the checkout tests" },
      ],
    ],
  ],
  [
    SESSIONS.failed,
    [
      ["Read", { file_path: "/srv/northwind/scripts/export-ledger.ts" }],
      [
        "Bash",
        {
          command: "bun scripts/export-ledger.ts --since 2026-10-01",
          description: "Export the ledger since October",
        },
      ],
    ],
  ],
  [
    SESSIONS.away,
    [
      [
        "Bash",
        {
          command: "uv run evals --suite long-context --shards 8",
          description: "Run the long-context suite",
        },
      ],
    ],
  ],
  [
    SESSIONS.idle,
    [
      ["Read", { file_path: `${CWD}/apps/dashboard/src/lib/cawco/usage.ts` }],
      ["Edit", { file_path: `${CWD}/apps/dashboard/src/lib/cawco/usage.ts` }],
    ],
  ],
];

/** One of the asking session's delegates, as the hub's `work_item` frame carries it. */
const item = (
  id: string,
  instanceId: string,
  title: string,
  state: WorkItemSummary["state"],
  minutes: number,
  result = ""
): WorkItemSummary => ({
  id,
  instanceId,
  parentInstanceId: SESSIONS.asking,
  title,
  state,
  createdAt: Date.now() - minutes * MINUTE_MS,
  endedAt: state === "done" ? Date.now() - MINUTE_MS : null,

  firstLines: { brief: title, result, error: "" },
  machinePaused: null,
  stalled: null,
  queued: null,
  checkQueue: null,
});

const WORK: WorkItemSummary[] = [
  item(
    CHANGED_IN,
    DELEGATES.working,
    "Run the nightly migrations on a copy of the hub's database",
    "running",
    20
  ),
  item(
    "wi-fleet-versions",
    DELEGATES.asking,
    "Check which hubs in the fleet still stand at 0141",
    "running",
    18
  ),
  item(
    "wi-list-migrations",
    DELEGATES.done,
    "List the migrations nightly adds over main",
    "done",
    22,
    "Nightly adds one migration over main: 0142_ledger_cursor.sql."
  ),
];

/**
 * Three task attempts the working session started, as its tray carries
 * them while the project's Advisor checks finished tasks against their
 * acceptance criteria (hub acceptance-check.ts): one being checked, one
 * fixing what its check found, one still at work.
 */
const CHECKED = {
  /** The session that started them: "Move colour tokens to two layers". */
  asker: idOf(36),
  checking: idOf(33),
  fixing: idOf(34),
  working: idOf(35),
} as const;

const CHECKED_WORK: WorkItemSummary[] = [
  {
    ...item(
      "wi-split-tokens",
      CHECKED.checking,
      "Split the colour tokens into palette and roles",
      "running",
      34
    ),
    parentInstanceId: CHECKED.asker,
    checkQueue: {
      ...delegateWaitWords.held(judgedWords.beingChecked("Advisor")),
      since: Date.now() - 3 * MINUTE_MS,
    },
  },
  {
    ...item(
      "wi-retint-sidebar",
      CHECKED.fixing,
      "Retint the sidebar to the role tokens",
      "running",
      41
    ),
    parentInstanceId: CHECKED.asker,
    checkQueue: {
      ...delegateWaitWords.held(judgedWords.fixing(1)),
      since: Date.now() - 6 * MINUTE_MS,
    },
  },
  {
    ...item(
      "wi-stage-hues",
      CHECKED.working,
      "Rename the stage hues in stages.md",
      "running",
      12
    ),
    parentInstanceId: CHECKED.asker,
  },
];

/** The harness each delegate runs on, so the tray and the rail show more than one agent's mark. */
const DELEGATE_HARNESS: Partial<Record<string, HarnessKind>> = {
  [DELEGATES.working]: "codex",
  [DELEGATES.done]: "opencode",
};

/** A delegate's own row on the board, as the hub lists it: a session its work item runs. */
const delegateRow = (work: WorkItemSummary): InstanceRow => ({
  id: work.instanceId,
  cwd: CWD,
  harness: DELEGATE_HARNESS[work.instanceId] ?? "claude",
  kind: "mainline",
  mayStart: [],
  startingSet: null,
  launchDir: "known",
  machineId: BUILD,
  sessionId: work.instanceId,
  status: work.state === "done" ? "sleeping" : "running",
  origin: "delegate",
  parentInstanceId: work.parentInstanceId,
  workItemId: work.id,
  projectId: "p-cockpit",
  title: work.title,
  createdAt: work.createdAt,
  wroteAt: null,
  updatedAt: work.endedAt ?? Date.now(),
  turnEndedAt: work.endedAt,
  seenAt: work.endedAt,
  lastError: null,
});

/** A conversation the @ menu offers, as the hub's find answers it. */
const named = (
  instanceId: string,
  title: string,
  machine: string,
  state: FindConversation["state"]
): FindConversation => ({
  kind: "conversation",
  id: instanceId,
  instanceId,
  handle: `cockpit#${instanceId.slice(-8)}`,
  title,
  cwd: CWD,
  dir: "cockpit",
  harness: harnessOf(instanceId),
  lastActivity: Date.now() - 6 * MINUTE_MS,
  matched: ["title"],
  project: { id: "p-cockpit", name: "cockpit" },
  score: 1,
  children: { count: 0 },
  lastReport: null,
  machine: { id: machine, name: machine.slice(2) },
  moments: [],
  parent: null,
  purpose: null,
  role: "session",
  sessionId: instanceId,
  state,
  task: null,
});

/** The @ menu's candidates: two sessions, a machine and the project. */
const CANDIDATES: FindResult[] = [
  named(
    SESSIONS.working,
    "Move the sidebar onto the kit's row grid and glyphs",
    BUILD,
    "working"
  ),
  named(SESSIONS.idle, "Usage tracker cleanup", BUILD, "idle"),
  {
    kind: "machine",
    id: BUILD,
    handle: "build-box",
    title: "build-box",
    lastActivity: Date.now(),
    matched: ["title"],
    project: null,
    score: 0.8,
    online: true,
  },
  {
    kind: "project",
    id: "p-cockpit",
    handle: "p-cockpit",
    title: "cockpit",
    lastActivity: Date.now(),
    matched: ["title"],
    project: null,
    score: 0.7,
  },
];

const FIND: FindAnswer = {
  coverage: { asked: false, machines: [] },
  leftOut: [],
  next: null,
  query: "",
  results: CANDIDATES,
  timing: { namesMs: 4, transcriptsMs: null },
};

/**
 * The things the inline chips part names (inline-chips-part.svelte), each
 * a `cawco:` reference's id, as the hub's reads below answer them: a task
 * with a to-do, a session's plan and its steps, a routine, and a workspace
 * on build-box. A commit and a file name the work item the migration
 * check was changed in.
 */
export const CHIP_IDS = {
  machine: BUILD,
  machineAway: "m-nimbus-build-02",
  project: "p-cockpit",
  task: "p-cockpit/tsk-142",
  todo: "p-cockpit/tsk-142/td-2",
  plan: SESSIONS.asking,
  step: `${SESSIONS.asking}/s2`,
  routine: "rt-nightly-copy",
  workspace: "ws-hub-copy",
  commit: `${CHANGED_IN}/4f2a9c1`,
  file: `${CHANGED_IN}/scripts/migration-check.ts`,
} as const;

/** The task the chips name, as the hub reads one task. */
const CHIP_TASK = {
  id: "tsk-142",
  title: "Copy the hub's database before every migration check",
  stage: "doing",
  kind: "active",
  description: "",
  comments: [],
  todos: [
    { id: "td-1", text: "Make the copy under /tmp", done: true },
    { id: "td-2", text: "Run the check on the copy", done: false },
  ],
};

/** The asking session's plan, as the hub reads a session's plan. */
const CHIP_PLAN = {
  source: "claude",
  steps: [
    {
      id: "s1",
      content: "List the migrations nightly adds over main",
      depth: 0,
      status: "completed",
    },
    {
      id: "s2",
      content: "Run the check on a copy of the hub's database",
      depth: 0,
      status: "in_progress",
    },
    {
      id: "s3",
      content: "Report which migrations pass",
      depth: 0,
      status: "pending",
    },
  ],
};

/**
 * The fleet's Claude accounts and their limits, as `/api/accounts` and the
 * forecast (`/api/accounts/forecast`) would read: Personal carrying new
 * sessions with room in both windows, Work deep into its five hours and
 * taking the delegates, and Studio at its 5-hour limit, back within the
 * hour and a half. The usage strip and its limits read them.
 */
/** A Claude subscription of the fleet's, `order` its place in fill-first order. */
const subscription = (
  id: string,
  label: string,
  email: string,
  hue: AccountHue,
  order: number
): Account => ({
  atPlanLimit: "move",
  createdAt: Date.now() - 40 * DAY_MS,
  email,
  hue,
  id,
  identity: null,
  kind: "subscription",
  label,
  neverBackup: false,
  order,
  provider: CLAUDE_PROVIDER,
  reservePct: ACCOUNT_RESERVE.weeklyPct,
  sessionReservePct: ACCOUNT_RESERVE.sessionPct,
});

/** Each account with the share of its two windows used, and when its 5 hours reset. */
const ACCOUNTS = [
  {
    account: subscription(
      "acct-personal",
      "Personal",
      "you@example.dev",
      "violet",
      0
    ),
    five: 42,
    week: 31,
    resetsIn: 2 * HOUR_MS + 10 * MINUTE_MS,
  },
  {
    account: subscription("acct-work", "Work", "you@northwind.dev", "cyan", 1),
    five: 88,
    week: 64,
    resetsIn: 47 * MINUTE_MS,
  },
  {
    account: subscription(
      "acct-studio",
      "Studio",
      "studio@example.dev",
      "amber",
      2
    ),
    five: 100,
    week: 72,
    resetsIn: HOUR_MS + 20 * MINUTE_MS,
  },
];

/** When a window that resets `inMs` from now resets, as the forecast says it. */
const resetIn = (inMs: number): string =>
  new Date(Date.now() + inMs).toISOString();

const SESSION = { kind: "session", scopeLabel: null };

/** The spans and stops are what the hub's own walk (forecast.ts `carrySequence`, `carryStops`) answers for {@link ACCOUNTS}. */
const FORECAST = (): ProviderForecast => {
  const now = Date.now();
  const personalStops = now + HOUR_MS + 35 * MINUTE_MS;
  /** Who takes new sessions, each until that many minutes from now. */
  const turns: [name: string, until: number][] = [
    ["personal", 95],
    ["work", 98],
    ["studio", 100],
    ["work", 130],
    ["personal", 135],
    ["studio", 146],
    ["work", 171],
    ["personal", 300],
  ];
  const accounts: AccountForecast[] = ACCOUNTS.map(
    ({ account, five, week, resetsIn }) => ({
      accountId: account.id,
      bindingWindow: SESSION,
      lastSeenAt: now - MINUTE_MS,
      windows: [
        {
          group: "session",
          kind: "session",
          pace: five >= 100 ? null : 12,
          resetsAt: resetIn(resetsIn),
          scopeLabel: null,
          utilization: five,
        },
        {
          group: "weekly",
          kind: "weekly_all",
          pace: 1.5,
          resetsAt: resetIn(3 * DAY_MS),
          scopeLabel: null,
          utilization: week,
        },
      ],
    })
  );
  return {
    accounts,
    delegates: [{ accountId: "acct-work", from: now, to: now + 5 * HOUR_MS }],
    provider: CLAUDE_PROVIDER,
    stops: [
      { accountId: "acct-personal", at: personalStops, window: SESSION },
      { accountId: "acct-work", at: now, window: SESSION },
      { accountId: "acct-studio", at: now, window: SESSION },
    ],
    yours: turns.map(([name, until], i) => ({
      accountId: `acct-${name}`,
      from: now + (turns[i - 1]?.[1] ?? 0) * MINUTE_MS,
      to: now + until * MINUTE_MS,
    })),
  };
};

/** The project the screen's project tab opens (sidebar-fixture.ts). */
const LANDING = "p-landing";

/** caw-landing's stages, as its stages.md names them. */
const LANDING_STAGES: StagesView = {
  stages: [
    { name: "Ready", kind: "todo", hooks: {} },
    { name: "Doing", kind: "active", hooks: {} },
    { name: "Review", kind: "you", hooks: {} },
    { name: "Shipped", kind: "done", hooks: {} },
  ],
  moves: [{ from: "*", to: "*", who: ["you"] }],
  views: [],
  suggestions: NO_SUGGESTIONS,
  problems: [],
  template: null,
  source: "file",
};

/** caw-landing's tasks: [number, title, stage, labels, to-dos done of total, hours since it moved]. */
const LANDING_TASKS: [
  number: number,
  title: string,
  stage: string,
  labels: string[],
  todos: [done: number, total: number],
  hoursAgo: number,
][] = [
  [
    31,
    "Cut the hero video to six seconds and caption it in four languages",
    "Doing",
    ["hero", "video"],
    [2, 5],
    1,
  ],
  [28, "Pricing page copy pass", "Review", ["copy"], [4, 4], 29],
  [
    34,
    "Swap the customer logos row for the three case studies with numbers",
    "Ready",
    ["social-proof"],
    [0, 3],
    6,
  ],
  [
    35,
    "Open Graph cards for every docs page, drawn from its title",
    "Ready",
    ["seo"],
    [0, 0],
    20,
  ],
  [
    33,
    "The waitlist form says what happens next once it is sent",
    "Doing",
    ["forms", "copy"],
    [1, 2],
    3,
  ],
  [
    25,
    "Lighthouse back over 95 on a phone: the fonts preloaded, the hero poster sized",
    "Shipped",
    ["performance"],
    [3, 3],
    72,
  ],
  [
    22,
    "Dark scheme for the landing, following the system's",
    "Shipped",
    ["theme"],
    [5, 5],
    120,
  ],
];

/**
 * caw-landing's tasks as the hub lists them (`GET /api/projects/p-landing/tasks`):
 * live ones, or none with `archived`.
 */
function landingTasks(url: URL): TaskList {
  const now = Date.now();
  const tasks: TaskSummary[] = url.searchParams.has("archived")
    ? []
    : LANDING_TASKS.map(
        ([number, title, stage, labels, [done, total], hoursAgo]) => {
          const kind =
            LANDING_STAGES.stages.find((one) => one.name === stage)?.kind ??
            null;
          const movedAt = now - hoursAgo * HOUR_MS;
          return {
            archivedAt: null,
            attempts: [],
            builtOn: [],
            closeReason: null,
            completedAt: kind === "done" ? movedAt : null,
            createdAt: movedAt - 2 * DAY_MS,
            createdBy: null,
            droppedAt: null,
            duplicateOf: null,
            fields: {},
            foundIn: null,
            heldBy: null,
            id: `tsk-${number}`,
            kind,
            labels,
            lastAttemptFailed: false,
            lastAttemptStopped: false,
            links: [],
            liveAttempt: kind === "active",
            needsYou: kind === "you",
            number,
            outputs: [],
            partOf: null,
            parts: [],
            path: `tasks/tsk-${number}.md`,
            problem: null,
            queuedStart: false,
            rank: null,
            ready: kind === "todo",
            stage,
            startedAt: kind === "todo" ? null : movedAt - DAY_MS,
            startProblem: null,
            title,
            todos: { done, total },
            type: null,
            unblocks: [],
            updatedAt: movedAt,
            updatedBy: null,
            waits: [],
            waitsOn: [],
          };
        }
      );
  return { problems: [], stagesProblems: [], tasks, tracker: "cawco" };
}

/** What the parts' hub answers, by path. */
const ANSWERS: Record<string, (url: URL) => JsonBodyType> = {
  [hubPath(hub.api.accounts.forecast)]: FORECAST,
  [hubPath(hub.api.find)]: () => FIND,
  [hubPath(hub.api["work-items"]({ id: CHANGED_IN }))]: () => WORK[0],
  [hubPath(
    hub.api.projects({ id: CHIP_IDS.project }).tasks({ taskId: CHIP_TASK.id })
  )]: () => CHIP_TASK,
  [hubPath(hub.api.instances({ id: SESSIONS.asking }).plan)]: () => CHIP_PLAN,
  [hubPath(hub.api.routines({ id: CHIP_IDS.routine }))]: () => ({
    id: CHIP_IDS.routine,
    name: "Nightly migration check",
    enabled: true,
    prompt: "Copy the hub's database and run tonight's migrations against it.",
    projectId: CHIP_IDS.project,
  }),
  [hubPath(hub.api.projects({ id: LANDING }).tasks)]: landingTasks,
  [hubPath(hub.api.projects({ id: LANDING }).stages)]: () => LANDING_STAGES,
  [hubPath(hub.api.workspaces({ id: CHIP_IDS.workspace }).opens)]: () => ({
    kind: "machine",
    machineId: BUILD,
  }),
};

/** A transcript read's path: the session it names. */
const TRANSCRIPT_PATH = /\/instances\/([^/]+)\/transcript$/u;

/**
 * A held session's transcript, read as the hub answers it: its newest page
 * is the rows the store holds, the conversation's start before them, so the
 * read lands on them and keeps each where it is (transcripts.svelte.ts
 * `mergeRows`). A pane opening a session reads it again before it draws its
 * rows (list-landing.svelte.ts, the reveal waits for the newest page); left
 * in flight, that read held the screen's conversation under its skeleton.
 */
function heldPage(url: URL): TranscriptPage | null {
  const id = TRANSCRIPT_PATH.exec(url.pathname)?.[1];
  const held = id ? sessionsState.sessions[id] : undefined;
  if (
    !(id && held && held.blocks.length > 0) ||
    hubPath(hub.api.instances({ id }).transcript) !== url.pathname
  ) {
    return null;
  }
  return {
    // The rows as the hub writes them: a send's state on its way is this
    // tab's own, never the hub's, and the fleet's rows carry none.
    blocks: url.searchParams.has("before")
      ? []
      : held.blocks.map(({ state: _sending, ...kept }) => kept),
    branches: [],
    cursor: null,
    where: {
      cwd: held.cwd,
      harness: held.harness ?? harnessOf(id),
      machineId: held.machineId,
      sessionKey: held.sessionId ?? id,
    },
  };
}

/**
 * Each copy of this module's held transcripts, kept on the page under a
 * symbol of its own: a states file's story that seeds modules of its own
 * loads this module afresh in its own runner (stage own.ts), and the one hub
 * the page stands on answers each copy's sessions.
 */
const HELD = Symbol.for("cawco.parts-held");
const pageHeld = globalThis as typeof globalThis & {
  [HELD]?: Set<(url: URL) => TranscriptPage | null>;
};
const heldReads = () => {
  pageHeld[HELD] ??= new Set();
  return pageHeld[HELD];
};

/**
 * The hub the parts stand on (hub/hub-fixture.ts): each path above as
 * written and a held session's transcript, any other read of the hub left in
 * flight, so what a part already shows stands. A states file whose stories
 * draw a part stands every story on it in its `beforeEach`.
 */
export const partsHub: StoryHub = {
  http: [
    ...Object.entries(ANSWERS).map(([path, answer]) =>
      http.all(`*${path}`, ({ request }) =>
        HttpResponse.json(answer(new URL(request.url)))
      )
    ),
    http.get("*/api/instances/:id/transcript", ({ request }) => {
      const url = new URL(request.url);
      for (const read of heldReads()) {
        const page = read(url);
        if (page) {
          return HttpResponse.json(page);
        }
      }
    }),
    http.all("*/api/*", () => new Promise<never>(() => undefined)),
  ],
};

// A copy's reads go with it: the stage ends a story's modules as the story unmounts.
import.meta.hot?.dispose(() => {
  heldReads().delete(heldPage);
});

let seeded = false;

/** Writes the fleet's accounts into their store, as the hub's read would: what the usage meter names its limits by. */
export function seedAccounts(): void {
  accountsState.accounts = {
    access: [],
    accounts: ACCOUNTS.map((one) => one.account),
    bench: [],
    catalogFaults: [],
    catalogs: [],
    codexLeaving: [],
    codexSignins: [],
    credit: [],
    pending: [],
    notices: [],
    readings: [],
    rebalances: [],
    routing: [],
    // Each account signed in on the build machine, as the hub would say it:
    // signed in nowhere, no session could start on it and the usage meter
    // would draw it spent.
    signins: ACCOUNTS.map((one) => ({
      accountId: one.account.id,
      checkedAt: Date.now(),
      machineId: BUILD,
      movedAt: null,
      movedFrom: null,
      reason: null,
      refusalReach: null,
      state: "signed-in" as const,
    })),
  };
}

/** Writes the parts' fleet into the stores, once a page. */
export function seedParts(): void {
  if (seeded) {
    return;
  }
  seeded = true;
  heldReads().add(heldPage);
  seedSidebar();
  seedAccounts();

  const asking = session(SESSIONS.asking);
  asking.machineId = BUILD;
  asking.cwd = CWD;
  asking.harness = "claude";
  asking.model = "claude-opus-5-5";
  asking.initialized = true;
  const said = conversation();
  asking.blocks = said;
  asking.messages = said;

  const front = session(SESSIONS.working);
  front.machineId = BUILD;
  front.cwd = CWD;
  front.harness = "claude";
  front.model = "claude-opus-5-5";
  front.initialized = true;
  const spoken = frontConversation();
  front.blocks = spoken;
  front.messages = spoken;
  // Its first edit stands open, its diff drawn.
  const edited = spoken.find((one) => one.metadata?.toolName === "Edit");
  if (edited) {
    disclosure(edited).set(true);
  }
  // It waits on my answer to its question.
  takePermissionRequest({
    kind: "permission_request",
    instanceId: SESSIONS.working,
    requestId: "parts-front-question",
    harness: "claude",
    input: { questions: [MACHINES_QUESTION] },
    toolName: "AskUserQuestion",
    raisedAt: Date.now() - 11 * MINUTE_MS,
    presentation: presentPermission(
      "AskUserQuestion",
      { questions: [MACHINES_QUESTION] },
      {
        asker: "Claude Code",
        project: "cockpit",
        current: () => undefined,
        memory: () => undefined,
        projectName: () => undefined,
      }
    ),
  });

  const recalled = session(RECALLED);
  recalled.machineId = BUILD;
  recalled.cwd = CWD;
  recalled.harness = "claude";
  recalled.initialized = true;
  const sent = SENDS.map(([text, minutes]) =>
    block("user", text, minutes, {}, RECALLED)
  );
  recalled.blocks = sent;
  recalled.messages = sent;

  for (const [id, calls] of TAILS) {
    const tail = session(id);
    tail.initialized = true;
    const rows = calls.map(([tool, input], n) =>
      call(tool, input, calls.length - n, "", "success", id)
    );
    tail.blocks = rows;
    tail.messages = rows;
  }

  const moved = patchBoardRows([...WORK, ...CHECKED_WORK].map(delegateRow), []);
  if (moved) {
    holdActivities(moved);
  }
  for (const one of [...WORK, ...CHECKED_WORK]) {
    takeWorkItem({
      kind: "work_item",
      instanceId: one.parentInstanceId,
      item: one,
    });
  }
  // Its delegates' own sessions, so their cards and chips read a machine.
  for (const id of Object.values(DELEGATES)) {
    const one = session(id);
    one.machineId = BUILD;
    one.cwd = CWD;
  }
  sessionsState.sessions[DELEGATES.working].initialized = true;
  // The one at work is in a turn, inside a command, as its machine says.
  takePulseFrame({
    kind: "pulse",
    instanceId: DELEGATES.working,
    pulse: {
      activity: "working",
      at: Date.now(),
      busy: true,
      currentTool: {
        name: "Bash",
        glance: "cp ~/.cawco/hub.db /tmp/hub-copy.db",
        toolId: "toolu_parts_copy",
      },
      instanceId: DELEGATES.working,
      runningSubagents: 0,
    },
  });
}
