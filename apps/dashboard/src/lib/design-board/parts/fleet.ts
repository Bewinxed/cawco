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
 * No hub stands behind the page: its reads are answered here (`standInHub`)
 * for what a part asks by path (the @ menu's names, the work item a file
 * chip was changed in), and any other read of the hub stays in flight, so
 * what the stores hold is what the parts show.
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
import type { InstanceRow, WorkItemSummary } from "@cawco/core/protocol";
import { DAY_MS, HOUR_MS, MINUTE_MS } from "@cawco/core/time";
import { delegateWaitWords } from "@cawco/core/words/delegate-waits";
import { judgedWords } from "@cawco/core/words/judged";
import { hubPath } from "@cawco/hub/client";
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
import { admit, left } from "#lib/cawco/transcript/tray.svelte.js";
import type { Message } from "#lib/cawco/types.js";
import { hub } from "#lib/platform/hub.js";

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
  /** Asking me to run a command on nimbus-build-02. */
  needs: idOf(31),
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

/** A short tail of what a session did: what its card's live tail shows. */
const TAILS: [session: string, calls: [string, Record<string, unknown>][]][] = [
  [
    SESSIONS.working,
    [
      [
        "Read",
        { file_path: `${CWD}/apps/dashboard/src/lib/cawco/Sidebar.svelte` },
      ],
      ["Grep", { pattern: "row-grid", path: `${CWD}/apps/dashboard/src` }],
      [
        "Edit",
        { file_path: `${CWD}/apps/dashboard/src/lib/cawco/SessionRow.svelte` },
      ],
    ],
  ],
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
  waitReason: null,
  waitUntil: null,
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
    DELEGATES.needs,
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
export const CHECKED = {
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

/** What the delegate that needs me is asking to run. */
const DELEGATE_ASK = {
  command:
    "ssh nimbus-build-02 sqlite3 ~/.cawco/hub.db 'select version from schema_version'",
  description: "Read the schema version of the hub on nimbus-build-02",
};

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
  children: { count: 0, needsYou: 0 },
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

const FORECAST = (): ProviderForecast => {
  const now = Date.now();
  const accounts: AccountForecast[] = ACCOUNTS.map(
    ({ account, five, week, resetsIn }) => ({
      accountId: account.id,
      bindingWindow: { kind: "session", scopeLabel: null },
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
    yours: [
      { accountId: "acct-personal", from: now, to: now + 4 * HOUR_MS },
      {
        accountId: "acct-work",
        from: now + 4 * HOUR_MS,
        to: now + 5 * HOUR_MS,
      },
    ],
  };
};

/** What the stand-in hub answers, by path. */
const ANSWERS: Record<string, () => unknown> = {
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
  [hubPath(hub.api.workspaces({ id: CHIP_IDS.workspace }).opens)]: () => ({
    kind: "machine",
    machineId: BUILD,
  }),
};

let stood = false;

/**
 * Answers the page's reads of the hub: each path above as written, any
 * other read left in flight, so what a part already shows stands. Once a
 * page; a proxy of the native fetch, so what else it carries stays.
 */
function standInHub(): void {
  if (stood) {
    return;
  }
  stood = true;
  globalThis.fetch = new Proxy(globalThis.fetch, {
    apply: (native, _this, [input, init]: Parameters<typeof fetch>) => {
      const { pathname } = new URL(new Request(input).url);
      const answer = ANSWERS[pathname];
      if (answer) {
        return Promise.resolve(Response.json(answer()));
      }
      if (pathname.startsWith("/api/")) {
        return new Promise<Response>(() => undefined);
      }
      return native(input, init);
    },
  });
}

/**
 * The delegate that reported, reporting again now: a finished chip holds
 * for its six seen seconds and goes (DelegateTray `HOLD`), so the tray part
 * calls this as it mounts, and the done chip
 * stands again for its hold.
 */
export function reportAgain(): void {
  const done = WORK.find((one) => one.state === "done");
  if (!done) {
    return;
  }
  left.delete(done.id);
  takeWorkItem({
    kind: "work_item",
    instanceId: SESSIONS.asking,
    item: { ...done, endedAt: Date.now() },
  });
}

let seeded = false;

/** Writes the parts' fleet into the stores, once a page. */
export function seedParts(): void {
  if (seeded) {
    return;
  }
  seeded = true;
  standInHub();
  seedSidebar();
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
    readings: [],
    rebalances: [],
    routing: [],
    signins: [],
  };

  const asking = session(SESSIONS.asking);
  asking.machineId = BUILD;
  asking.cwd = CWD;
  asking.harness = "claude";
  asking.model = "claude-opus-5-5";
  asking.initialized = true;
  const said = conversation();
  asking.blocks = said;
  asking.messages = said;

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
    // They were at work before the page loaded: their chips are simply there.
    admit(one.instanceId, "none");
  }
  takePermissionRequest({
    kind: "permission_request",
    instanceId: DELEGATES.needs,
    requestId: "parts-delegate-ask",
    harness: "claude",
    input: DELEGATE_ASK,
    toolName: "Bash",
    raisedAt: Date.now() - 3 * MINUTE_MS,
    presentation: presentPermission("Bash", DELEGATE_ASK, {
      asker: "Check which hubs in the fleet still stand at 0141",
      project: "cockpit",
      current: () => undefined,
      memory: () => undefined,
      projectName: () => undefined,
    }),
  });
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
