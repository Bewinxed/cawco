/**
 * A fleet shaped like the product's, written into the stores the sidebar
 * reads as the hub's first read and its frames would write them (the
 * client's `adoptInstances`, `takePulse`, `takePermissionRequest`), for
 * the sidebar's states file (sidebar-live.svelte) and the design board's
 * Sidebar section, which draws that file's frames.
 *
 * Five projects across three areas, one with a long name; three machines,
 * nimbus-build-02 away; sessions in every state the rail draws (working,
 * thinking, needs you, your turn unread and read, failed, on a machine
 * that is away), one with delegates under it (working, thinking, done,
 * failed, and two older ones folded into its "older" row), older sessions
 * in Recent's Older and behind the board (the hub's stored rows), and one
 * conversation open in front. Five projects' Caws stand in Recent, each
 * row saying what that Caw is on (caw-title.ts `cawTitle`): one by the
 * focus it set, one by the delegate it runs (Arabic linter, a project with
 * only its folder on the hub, as the owner's was on 2026-12-13), one by the
 * ask it waits on you with, one by its project's newest task, and one with
 * nothing on.
 */

import type { PermissionRequestFrame } from "@cawco/core/frames";
import type { HarnessKind } from "@cawco/core/harness/kinds";
import type { InstanceRow, SessionPulse } from "@cawco/core/protocol";
import { DAY_MS, HOUR_MS, MINUTE_MS } from "@cawco/core/time";
import { page } from "$app/state";
import { areasState } from "./home/areas.svelte";
import { grouping, runningPath } from "./home/grouping.svelte";
import type { ProjectRow } from "./projects";
import { holdActivities, takePermissionRequest } from "./stores/asks.svelte";
import {
  adoptRows,
  boardState,
  holdMachines,
  holdOlderRows,
  type Machine,
  takePulse,
} from "./stores/board.svelte";
import { projectsState } from "./stores/projects.svelte";
import { workspace } from "./workspace/workspace.svelte";

const STUDIO = "m-studio-mac";
const BUILD = "m-build-box";
const NIMBUS = "m-nimbus-build-02";

/** A machine as the hub lists it, its fleet in sync. */
const machine = (
  machineId: string,
  hostname: string,
  os: string,
  status: "online" | "offline",
  now: number
): Machine => ({
  auth: "authenticated",
  fleetSync: { state: "acked", generation: 41, sentAt: now, at: now },
  hostname,
  joinedAt: now - 60 * DAY_MS,
  machineId,
  os,
  pausedUntil: null,
  pauseStopped: null,
  status,
});

const AREAS = [
  { id: "area-cawco", name: "CawCo", position: 0 },
  { id: "area-clients", name: "Clients", position: 1 },
  { id: "area-research", name: "Research", position: 2 },
];

const PROJECTS: [id: string, name: string, area: string, machine: string][] = [
  ["p-cockpit", "cockpit", "area-cawco", BUILD],
  ["p-landing", "caw-landing", "area-cawco", STUDIO],
  [
    "p-northwind",
    "Northwind onboarding and billing migration",
    "area-clients",
    BUILD,
  ],
  ["p-evals", "agent-evals", "area-research", NIMBUS],
  ["p-arabic", "Arabic linter", "area-research", BUILD],
];

/** The projects whose only place is their folder on the hub: no checkout on a machine. */
const HUB_ONLY = new Set(["p-arabic"]);

/** Each project's newest task, as the hub's index has it (core `ProjectRow.newestTask`); none for the rest. */
const NEWEST_TASK: Record<string, string> = {
  "p-evals": "Rerun the long-context suite on the new judge",
};

/** A project as `/api/projects` answers it, its one checkout on `machineId`. */
const project = (
  [id, name, areaId, machineId]: (typeof PROJECTS)[number],
  now: number
): ProjectRow => {
  const createdAt = new Date(now - 40 * DAY_MS).toISOString();
  const hubOnly = HUB_ONLY.has(id);
  const caw = CAWS.find((one) => one.project === id);
  return {
    account: null,
    accountAtLimit: "wait",
    areaId,
    cawHarness: "claude",
    cawModel: null,
    conversationInstanceId: caw ? idOf(caw.n) : null,
    createdAt,
    eventsOn: true,
    id,
    lands: "main",
    lfsConnection: null,
    lfsUrl: null,
    links: [],
    name,
    outsiders: "hold",
    places: [
      {
        createdAt,
        found: true,
        id: `${id}-place`,
        isPrimary: !hubOnly,
        kind: hubOnly ? "hub" : "checkout",
        locateTo: null,
        machineId: hubOnly ? "hub" : machineId,
        made: false,
        missing: false,
        path: hubOnly ? `projects/${id}` : `/srv/${id.slice(2)}`,
        projectId: id,
        within: [],
      },
    ],
    primaryPlaceId: hubOnly ? null : `${id}-place`,
    newestTask: NEWEST_TASK[id] ?? null,
  };
};

/** The fleet's four projects as `/api/projects` answers them (the parts page's home with no machines reads them too). */
export const projectRows = (now: number): ProjectRow[] =>
  PROJECTS.map((one) => project(one, now));

/** A session's id: a uuid with `n` at its end (the design board's parts name the fleet's sessions by it). */
export const idOf = (n: number) =>
  `51deb0a2-0000-4000-8000-${String(n).padStart(12, "0")}`;

/** The conversation open in front: its row takes the selection. */
const OPEN_SESSION = idOf(1);

/** What a session is doing, as its rows and frames say it. */
type Doing =
  | "working"
  | "thinking"
  | "needs"
  | "yours"
  | "read"
  | "failed"
  | "away"
  | "stopped";

interface Seed {
  /** How long ago the person last wrote to it. */
  ago: number;
  doing: Doing;
  /** The harness it runs on, whose mark leads its rows. */
  harness: HarnessKind;
  n: number;
  project: string;
  title: string;
}

const SESSIONS: Seed[] = [
  {
    n: 1,
    harness: "claude",
    title: "Move the sidebar onto the kit's row grid and glyphs",
    project: "p-cockpit",
    doing: "working",
    ago: 6 * MINUTE_MS,
  },
  {
    n: 2,
    harness: "claude",
    title: "Why does the hub's migration check refuse a nightly branch",
    project: "p-cockpit",
    doing: "needs",
    ago: 3 * MINUTE_MS,
  },
  {
    n: 3,
    harness: "codex",
    title: "Cut the hero video to six seconds and caption it in four languages",
    project: "p-landing",
    doing: "thinking",
    ago: 14 * MINUTE_MS,
  },
  {
    n: 4,
    harness: "opencode",
    title: "Checkout returns 404 after payment",
    project: "p-northwind",
    doing: "yours",
    ago: 38 * MINUTE_MS,
  },
  {
    n: 5,
    harness: "pi",
    title: "Reconcile the ledger export",
    project: "p-northwind",
    doing: "failed",
    ago: 2 * HOUR_MS,
  },
  {
    n: 6,
    harness: "agy",
    title: "Nightly eval run on the long-context suite",
    project: "p-evals",
    doing: "away",
    ago: 5 * HOUR_MS,
  },
  {
    n: 7,
    harness: "claude",
    title: "Usage tracker cleanup",
    project: "p-cockpit",
    doing: "read",
    ago: DAY_MS + 2 * HOUR_MS,
  },
  {
    n: 8,
    harness: "codex",
    title: "Pricing page copy pass",
    project: "p-landing",
    doing: "read",
    ago: DAY_MS + 5 * HOUR_MS,
  },
  {
    n: 9,
    harness: "pi",
    title: "Pi sign-in flow",
    project: "p-cockpit",
    doing: "stopped",
    ago: 8 * DAY_MS,
  },
];

/**
 * The projects' Caws, each its project's conversation, asleep and written
 * to: `title` as the hub holds it ("Caw" until it names its focus), and
 * the delegate it runs, if any.
 */
const CAWS: {
  ago: number;
  /** The question it waits on you with, if any. */
  asks?: string;
  n: number;
  project: string;
  runs?: { n: number; title: string };
  title: string;
}[] = [
  {
    n: 50,
    project: "p-cockpit",
    title: "Plan the rail's move to the kit",
    ago: 20 * MINUTE_MS,
  },
  {
    n: 51,
    project: "p-arabic",
    title: "Caw",
    ago: 9 * HOUR_MS,
    runs: { n: 55, title: "Measure Arabic encoders for reader" },
  },
  { n: 52, project: "p-evals", title: "Caw", ago: 3 * HOUR_MS },
  {
    n: 54,
    project: "p-northwind",
    title: "Caw",
    ago: 50 * MINUTE_MS,
    asks: "Which ledger should the old invoices move to?",
  },
  { n: 53, project: "p-landing", title: "Caw", ago: 2 * HOUR_MS },
];

/** Each Caw's row, and the delegate it runs, as the hub files them. */
function cawsOf(now: number): InstanceRow[] {
  return CAWS.flatMap((caw) => {
    const row: InstanceRow = {
      ...rowOf(
        {
          n: caw.n,
          harness: "claude",
          title: caw.title,
          project: caw.project,
          doing: "read",
          ago: caw.ago,
        },
        now
      ),
      origin: "project",
      ...(HUB_ONLY.has(caw.project)
        ? { cwd: `/home/dev/.local/share/cawco/projects/${caw.project}` }
        : {}),
    };
    if (!caw.runs) {
      return [row];
    }
    const delegate: InstanceRow = {
      ...rowOf(
        {
          n: caw.runs.n,
          harness: "claude",
          title: caw.runs.title,
          project: caw.project,
          doing: "working",
          ago: 0,
        },
        now
      ),
      cwd: row.cwd,
      origin: "delegate",
      parentInstanceId: row.id,
      wroteAt: null,
      createdAt: now - 40 * MINUTE_MS,
      updatedAt: now - MINUTE_MS,
    };
    return [{ ...row, runningDelegates: 1 }, delegate];
  });
}

/** The harness the fleet's session `id` runs on (the parts' fixtures name it by its id). */
export const harnessOf = (id: string): HarnessKind =>
  SESSIONS.find((seed) => idOf(seed.n) === id)?.harness ?? "claude";

/** A session's row as the hub files it. */
function rowOf(seed: Seed, now: number): InstanceRow {
  const [, name, , machineId] =
    PROJECTS.find(([key]) => key === seed.project) ?? PROJECTS[0];
  const live = ["working", "thinking", "needs"].includes(seed.doing);
  const ended = live ? null : now - seed.ago + 4 * MINUTE_MS;
  const id = idOf(seed.n);
  const status = ((): InstanceRow["status"] => {
    switch (seed.doing) {
      case "failed":
        return "error";
      case "away":
        return "unknown";
      case "read":
      case "stopped":
        return "sleeping";
      case "working":
      case "thinking":
      case "needs":
      case "yours":
        return "running";
      default:
        return seed.doing satisfies never;
    }
  })();
  return {
    id,
    cwd: `/srv/${name}`,
    harness: seed.harness,
    kind: "mainline",
    mayStart: ["any"],
    startingSet: null,
    launchDir: "known",
    machineId,
    sessionId: id,
    status,
    origin: "person",
    projectId: seed.project,
    title: seed.title,
    createdAt: now - seed.ago - HOUR_MS,
    wroteAt: now - seed.ago,
    updatedAt: now - seed.ago + 4 * MINUTE_MS,
    turnEndedAt: ended,
    // Your turn on an unread row: it ended a turn the person has not opened.
    seenAt: seed.doing === "yours" || ended === null ? null : ended + MINUTE_MS,
    lastError:
      seed.doing === "failed"
        ? "The export ran out of memory at 2.1 GB, on row 418,204"
        : null,
  };
}

/** The open session's delegates (working, thinking, done, failed, and two older), each with what it is doing. */
function delegatesOf(
  parent: InstanceRow,
  now: number
): { doing: Doing; row: InstanceRow }[] {
  const under: [n: number, title: string, doing: Doing, ago: number][] = [
    [20, "Find every hand-rolled row recipe in the rail", "working", 4],
    [21, "Read the kit's lead grid and its tokens", "thinking", 5],
    [22, "Check the rail at 390 in both schemes", "read", 9],
    [23, "Rebuild the session row on the lead grid", "failed", 12],
    [24, "Map the stores the rail reads", "stopped", 3 * 24 * 60],
    [25, "List what the sidebar draws by hand", "stopped", 3 * 24 * 60 + 5],
  ];
  return under.map(([n, title, doing, minutes]) => ({
    doing,
    row: {
      ...rowOf(
        {
          n,
          title,
          doing,
          harness: DELEGATE_HARNESS[n % DELEGATE_HARNESS.length] ?? "claude",
          project: parent.projectId ?? "",
          ago: 0,
        },
        now
      ),
      origin: "delegate",
      parentInstanceId: parent.id,
      wroteAt: null,
      createdAt: now - minutes * MINUTE_MS,
      updatedAt: now - minutes * MINUTE_MS,
      turnEndedAt:
        doing === "working" || doing === "thinking"
          ? null
          : now - minutes * MINUTE_MS,
      lastError:
        doing === "failed"
          ? "The type check failed in SessionRow.svelte"
          : null,
    },
  }));
}

/** The harnesses delegates run on, in turn, so a tree shows more than one agent's mark. */
const DELEGATE_HARNESS: HarnessKind[] = ["claude", "codex", "opencode", "pi"];

/** Sessions the board no longer lists, as the hub holds them behind its stored transcripts. */
function olderOf(now: number): InstanceRow[] {
  const top = rowOf(
    {
      n: 40,
      harness: "codex",
      title: "Move invoices to the new ledger",
      project: "p-northwind",
      doing: "stopped",
      ago: 4 * DAY_MS,
    },
    now
  );
  return [
    { ...top, status: "stopped" },
    ...["Port the invoice schema", "Check totals against last quarter"].map(
      (title, k): InstanceRow => ({
        ...rowOf(
          {
            n: 41 + k,
            harness: "codex",
            title,
            project: "p-northwind",
            doing: "stopped",
            ago: 4 * DAY_MS,
          },
          now
        ),
        origin: "delegate",
        parentInstanceId: top.id,
        wroteAt: null,
      })
    ),
  ];
}

/** The daemon's word on a session this page follows no stream of, its last move at `at`. */
const pulse = (instanceId: string, doing: Doing, at: number): SessionPulse => ({
  activity: doing === "working" || doing === "thinking" ? "working" : "idle",
  at,
  busy: doing === "working" || doing === "thinking",
  // Thinking: in its turn, inside no tool.
  currentTool:
    doing === "working"
      ? { name: "Edit", glance: "SessionRow.svelte", toolId: "toolu_rail_01" }
      : null,
  instanceId,
  runningSubagents: 0,
});

/** The ask the session that needs you waits on. */
const ask = (instanceId: string, now: number): PermissionRequestFrame => ({
  kind: "permission_request",
  instanceId,
  requestId: "sidebar-ask-1",
  harness: "claude",
  input: { command: "bun run check:migrations --branch nightly" },
  toolName: "Bash",
  raisedAt: now - 2 * MINUTE_MS,
  presentation: {
    asker: "cockpit",
    changes: [],
    fields: [],
    summary: "Run the migration check against the nightly branch",
  },
});

/** The question a Caw waits on you with. */
const cawAsk = (
  instanceId: string,
  question: string,
  now: number
): PermissionRequestFrame => ({
  kind: "permission_request",
  instanceId,
  requestId: `sidebar-caw-ask-${instanceId}`,
  harness: "claude",
  input: {
    questions: [
      {
        question,
        header: "Ledger",
        multiSelect: false,
        options: [
          { label: "The new ledger", description: "Move every open invoice" },
          {
            label: "Keep them where they are",
            description: "Move only new ones",
          },
        ],
      },
    ],
  },
  toolName: "AskUserQuestion",
  raisedAt: now - 12 * MINUTE_MS,
  presentation: {
    asker: "Caw",
    changes: [],
    fields: [],
    summary: question,
  },
});

/** The asks waiting on you: the session that needs you's, and each Caw's question. */
function askAll(now: number): void {
  const needs = SESSIONS.find((seed) => seed.doing === "needs");
  if (needs) {
    takePermissionRequest(ask(idOf(needs.n), now));
  }
  for (const caw of CAWS) {
    if (caw.asks) {
      takePermissionRequest(cawAsk(idOf(caw.n), caw.asks, now));
    }
  }
}

let seeded = false;

/**
 * Writes the fleet into the stores, once a page: the machines, projects and
 * areas read, the board's rows and the older ones, each session's pulse and
 * the one ask, and the open conversation. The hub it stands on is its states
 * file's (hub-fixture.ts `standHub`, in its `beforeEach`): reached, it takes
 * every command and answers no control, so the rail reads its rows as live.
 */
export function seedSidebar(): void {
  if (seeded) {
    return;
  }
  seeded = true;
  const now = Date.now();
  holdMachines([
    machine(STUDIO, "studio-mac", "darwin", "online", now),
    machine(BUILD, "build-box", "linux", "online", now),
    machine(NIMBUS, "nimbus-build-02", "linux", "offline", now),
  ]);
  projectsState.projects = projectRows(now);
  projectsState.projectsRead = true;
  // The areas, as the hub would have them read.
  areasState.areas = AREAS;
  areasState.read = true;

  const tops = SESSIONS.map((seed) => rowOf(seed, now));
  const open = tops.find((row) => row.id === OPEN_SESSION);
  const delegates = open ? delegatesOf(open, now) : [];
  const rows = [
    ...tops.map((row) =>
      row.id === OPEN_SESSION ? { ...row, runningDelegates: 2 } : row
    ),
    ...delegates.map((one) => one.row),
    ...cawsOf(now),
  ];
  const moved = adoptRows(rows);
  if (moved) {
    holdActivities(moved);
  }
  const older = holdOlderRows(olderOf(now));
  if (older) {
    holdActivities(older);
  }
  boardState.fleetRead = true;
  boardState.liveRead = true;

  // A machine pulses the sessions it runs: when each last moved.
  for (const row of rows) {
    const seed = SESSIONS.find((one) => idOf(one.n) === row.id);
    const doing =
      seed?.doing ??
      delegates.find((one) => one.row.id === row.id)?.doing ??
      (CAWS.some((caw) => caw.runs && idOf(caw.runs.n) === row.id)
        ? "working"
        : undefined);
    if (row.status === "running" && doing) {
      const at =
        doing === "working" || doing === "thinking"
          ? now - MINUTE_MS
          : Number(row.turnEndedAt ?? row.wroteAt ?? now);
      takePulse(row.id, pulse(row.id, doing, at));
    }
  }
  askAll(now);

  // The open conversation, in front: the rail marks its row.
  Object.assign(page, {
    url: new URL(
      `/session/${OPEN_SESSION}`,
      globalThis.location?.origin ?? "http://localhost/"
    ),
  });
  workspace.reveal(OPEN_SESSION);
  // cockpit's running sessions out under its row in Projects.
  if (grouping.folded(runningPath("p-cockpit"))) {
    grouping.toggle(runningPath("p-cockpit"));
  }
}
