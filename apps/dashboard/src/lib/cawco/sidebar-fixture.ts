/**
 * A fleet shaped like the product's, written into the stores the sidebar
 * reads as the hub's first read and its frames would write them (the
 * client's `adoptInstances`, `takePulse`, `takePermissionRequest`), for
 * the sidebar's states file (sidebar-live.svelte) and the design board's
 * Sidebar section, which draws that file's frames.
 *
 * Four projects across three areas, one with a long name; three machines,
 * nimbus-build-02 away; sessions in every state the rail draws (working,
 * thinking, needs you, your turn unread and read, failed, on a machine
 * that is away), one with delegates under it (working, thinking, done,
 * failed, and two older ones folded into its "older" row), older sessions
 * in Recent's Older and behind the board (the hub's stored rows), and one
 * conversation open in front.
 */

import type { PermissionRequestFrame } from "@cawco/core/frames";
import type { HarnessKind } from "@cawco/core/harness/kinds";
import type { InstanceRow, SessionPulse } from "@cawco/core/protocol";
import { DAY_MS, HOUR_MS, MINUTE_MS } from "@cawco/core/time";
import { afterNavigate, goto } from "$app/navigation";
import { page } from "$app/state";
import { areasState } from "./home/areas.svelte";
import { grouping, runningPath } from "./home/grouping.svelte";
import type { ProjectRow } from "./projects";
import type { Area } from "./served-board";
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

/** The fleet's three machines, nimbus-build-02 away. */
export const MACHINES = [STUDIO, BUILD, NIMBUS] as const;

/** A machine as the hub lists it, its fleet in sync. */
export const machine = (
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

/** A project of a fixture's fleet, its one checkout on `machine`. */
export type SeedProject = [
  id: string,
  name: string,
  area: string | null,
  machine: string,
];
const PROJECTS: SeedProject[] = [
  ["p-cockpit", "cockpit", "area-cawco", BUILD],
  ["p-landing", "caw-landing", "area-cawco", STUDIO],
  [
    "p-northwind",
    "Northwind onboarding and billing migration",
    "area-clients",
    BUILD,
  ],
  ["p-evals", "agent-evals", "area-research", NIMBUS],
];

/** A project as `/api/projects` answers it, its one checkout on `machineId`. */
export const project = (
  [id, name, areaId, machineId]: SeedProject,
  now: number
): ProjectRow => {
  const createdAt = new Date(now - 40 * DAY_MS).toISOString();
  return {
    account: null,
    accountAtLimit: "wait",
    areaId,
    cawHarness: "claude",
    cawModel: null,
    conversationInstanceId: null,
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
        isPrimary: true,
        kind: "checkout",
        locateTo: null,
        machineId,
        made: false,
        missing: false,
        path: `/srv/${id.slice(2)}`,
        projectId: id,
        within: [],
      },
    ],
    primaryPlaceId: `${id}-place`,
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
/** The open conversation's address. */
const OPEN_HREF = `/session/${OPEN_SESSION}`;

/** What a session is doing, as its rows and frames say it. */
export type Doing =
  | "working"
  | "thinking"
  | "needs"
  | "yours"
  | "read"
  | "failed"
  | "away"
  | "stopped";

export interface Seed {
  /** How long ago the person last wrote to it. */
  ago: number;
  doing: Doing;
  /** The harness it runs on, whose mark leads its rows. */
  harness: HarnessKind;
  /** The machine it runs on, where it is not its project's. */
  machine?: string;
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

/** The harness the fleet's session `id` runs on (the parts' fixtures name it by its id). */
export const harnessOf = (id: string): HarnessKind =>
  SESSIONS.find((seed) => idOf(seed.n) === id)?.harness ?? "claude";

/** A session's row as the hub files it. */
export function rowOf(
  seed: Seed,
  now: number,
  projects = PROJECTS
): InstanceRow {
  const [, name, , home] =
    projects.find(([key]) => key === seed.project) ?? projects[0];
  const machineId = seed.machine ?? home;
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

/** The ask a session that needs you waits on. */
const ask = (instanceId: string, now: number): PermissionRequestFrame => ({
  kind: "permission_request",
  instanceId,
  requestId: `sidebar-ask-${instanceId}`,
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

let seeded = false;
/** The page took the open conversation's address as the fleet was seeded. */
let openShown = false;

/**
 * Puts the open conversation in front under Kit's own router (a frame on a
 * page `vite dev` serves), as the app moves between its tabs: a shallow
 * `goto` to its address, which sets the address shown (`page.shallow.url`),
 * the one the rail reads (Sidebar `onWorkspace`). Called as a frame starts,
 * after `seedSidebar`; on the stage, where `page` took the address as the
 * fleet was seeded, it does nothing. The move waits for the router to have
 * put the page in front (`afterNavigate`), and then for a microtask: Kit
 * calls those callbacks just before it marks itself started, and refuses a
 * move before that (client.js `_hydrate`).
 */
export function openInFront(): void {
  if (openShown) {
    return;
  }
  // Once: the shallow move is a navigation too, and calls this again.
  let moved = false;
  afterNavigate(() => {
    if (moved) {
      return;
    }
    moved = true;
    queueMicrotask(() => {
      goto(OPEN_HREF, { shallow: true, replace: true, state: {} });
    });
  });
}

/** A fleet to write into the stores. */
interface Fleet {
  areas: Area[];
  /** Sessions the board no longer lists. */
  older: InstanceRow[];
  projects: ProjectRow[];
  sessions: { doing: Doing; row: InstanceRow }[];
}

/**
 * Writes a fleet into the stores as the page's own: the machines, projects
 * and areas read, the board's rows and the older ones, each session's pulse
 * and the asks of those that need you, and the open conversation. The hub it
 * stands on is its states file's (hub-fixture.ts `standHub`, in its
 * `beforeEach`): reached, it takes every command and answers no control, so
 * the rail reads its rows as live.
 */
export function standFleet(fleet: Fleet, now: number): void {
  seeded = true;
  holdMachines([
    machine(STUDIO, "studio-mac", "darwin", "online", now),
    machine(BUILD, "build-box", "linux", "online", now),
    machine(NIMBUS, "nimbus-build-02", "linux", "offline", now),
  ]);
  projectsState.projects = fleet.projects;
  projectsState.projectsRead = true;
  // The areas, as the hub would have them read.
  areasState.areas = fleet.areas;
  areasState.read = true;

  const moved = adoptRows(fleet.sessions.map((one) => one.row));
  if (moved) {
    holdActivities(moved);
  }
  const older = holdOlderRows(fleet.older);
  if (older) {
    holdActivities(older);
  }
  boardState.fleetRead = true;
  boardState.liveRead = true;

  // A machine pulses the sessions it runs: when each last moved.
  for (const { doing, row } of fleet.sessions) {
    if (row.status === "running") {
      const at =
        doing === "working" || doing === "thinking"
          ? now - MINUTE_MS
          : Number(row.turnEndedAt ?? row.wroteAt ?? now);
      takePulse(row.id, pulse(row.id, doing, at));
    }
    if (doing === "needs") {
      takePermissionRequest(ask(row.id, now));
    }
  }

  // The open conversation, in front: the rail marks its row. The stage's
  // stand-in for Kit's `page` (Storybook's way, a plain object) takes its
  // address here, before any frame draws; Kit's own `page` is the router's
  // and takes no write, and a frame moves it (`openInFront`).
  openShown = Reflect.set(
    page,
    "url",
    new URL(OPEN_HREF, globalThis.location?.origin ?? "http://localhost/")
  );
  workspace.reveal(OPEN_SESSION);
}

/** The sidebar's fleet (this module's head), unless the page holds one already. */
export function seedSidebar(): void {
  if (seeded) {
    return;
  }
  const now = Date.now();
  const tops = SESSIONS.map((seed) => ({
    doing: seed.doing,
    row: {
      ...rowOf(seed, now),
      ...(idOf(seed.n) === OPEN_SESSION && { runningDelegates: 2 }),
    },
  }));
  const open = tops.find((one) => one.row.id === OPEN_SESSION);
  standFleet(
    {
      areas: AREAS,
      projects: projectRows(now),
      sessions: [...tops, ...(open ? delegatesOf(open.row, now) : [])],
      older: olderOf(now),
    },
    now
  );
  // cockpit's running sessions out under its row in Projects.
  if (grouping.folded(runningPath("p-cockpit"))) {
    grouping.toggle(runningPath("p-cockpit"));
  }
}

/** The fleet's live sessions as the rail's Running section lists them: working, asking, thinking. */
export const runningRows = (now: number): InstanceRow[] =>
  SESSIONS.filter((seed) =>
    ["working", "thinking", "needs"].includes(seed.doing)
  ).map((seed) => rowOf(seed, now));
