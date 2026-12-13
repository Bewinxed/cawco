/**
 * The New Session form's fleet (NewSession.stories.ts, the `/dev/new-session`
 * page): the sidebar's fleet (sidebar-fixture.ts: studio-mac and build-box
 * online, nimbus-build-02 offline, cockpit checked out on build-box at
 * /srv/cockpit, caw-landing on studio-mac), each online machine reporting
 * its harnesses, two Claude accounts signed in on build-box with their
 * catalog, and the hub (hub-fixture.ts) answering what the form asks: the
 * folders each machine holds, placement, a folder's `/` commands, a move's
 * estimate, a continuation's sizing, and every start.
 */

import {
  ACCOUNT_RESERVE,
  type Account,
  CLAUDE_PROVIDER,
} from "@cawco/core/accounts";
import type { HarnessCapabilities, HarnessReport } from "@cawco/core/harness";
import type { HarnessKind, ModelInfo } from "@cawco/core/harness/kinds";
import type { PermissionMode } from "@cawco/core/harness/modes";
import type { MoveEstimate } from "@cawco/core/move";
import { DAY_MS } from "@cawco/core/time";
import { HttpResponse, http } from "msw";
import type { StoryHub } from "../../hub/hub-fixture";
import { projectRows } from "../../sidebar-fixture";
import { accountsState } from "../../stores/accounts.svelte";
import {
  boardState,
  holdMachines,
  type Machine,
} from "../../stores/board.svelte";
import { projectsState } from "../../stores/projects.svelte";

const STUDIO = "m-studio-mac";
export const BUILD = "m-build-box";
const NIMBUS = "m-nimbus-build-02";
export const COCKPIT = "p-cockpit";

/** What every start the hub was asked for went with, newest last; on the page as `__newSessionAsked` for whoever drives it. */
const asked: { verb: string; machineId: string; body: unknown }[] = [];

const capabilities = (
  permissionModes: PermissionMode[],
  effort: boolean
): HarnessCapabilities =>
  ({
    compaction: true,
    contextUsage: true,
    costUsd: true,
    deleteSession: true,
    effort,
    fleet: true,
    fork: true,
    getSessionMessages: true,
    handoff: true,
    hooks: true,
    images: true,
    interrupt: true,
    listSessions: true,
    mcpControl: true,
    mcpStatus: true,
    permissionModes,
    plugins: true,
    reloadSkills: true,
    renameSession: true,
    rewind: true,
    setModel: true,
    skills: true,
    subagents: true,
  }) as HarnessCapabilities;

const report = (
  harness: HarnessKind,
  modes: PermissionMode[],
  effort: boolean,
  models?: ModelInfo[]
): HarnessReport =>
  ({
    auth: "authenticated",
    capabilities: capabilities(modes, effort),
    harness,
    installed: true,
    ...(models ? { models } : {}),
  }) as HarnessReport;

const CLAUDE_MODES: PermissionMode[] = [
  "default",
  "plan",
  "acceptEdits",
  "auto",
  "bypassPermissions",
  "fullSend",
];

const model = (
  value: string,
  displayName: string,
  contextWindow: number
): ModelInfo => ({
  value,
  displayName,
  description: "",
  supportedEffortLevels: ["low", "medium", "high"],
  contextWindow,
});

const CATALOG: ModelInfo[] = [
  model("default", "Default (recommended)", 200_000),
  model("claude-opus-5-5", "Opus 5.5", 200_000),
  model("claude-sonnet-5-5", "Sonnet 5.5", 1_000_000),
  model("claude-haiku-5-5", "Haiku 5.5", 64_000),
];

const account = (
  id: string,
  label: string,
  hue: Account["hue"],
  order: number
): Account => ({
  atPlanLimit: "move",
  createdAt: Date.now() - 40 * DAY_MS,
  email: `${id}@example.dev`,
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

/** The folders each machine holds; any other folder is not there. */
const FOLDERS: Record<string, string[]> = {
  [BUILD]: ["/srv/cockpit", "/srv/northwind", "/home/robin", "~"],
  [STUDIO]: ["/srv/landing", "/Users/robin", "~", "~/code"],
};

let seeded = false;

/** Writes the fleet into the stores, once a page. */
export function seedNewSession(): void {
  if (seeded) {
    return;
  }
  seeded = true;
  Object.assign(globalThis, { __newSessionAsked: asked });
  const now = Date.now();
  const machine = (
    machineId: string,
    hostname: string,
    status: "online" | "offline",
    more: Partial<Machine> = {}
  ): Machine => ({
    auth: "authenticated",
    hostname,
    joinedAt: now - 60 * DAY_MS,
    machineId,
    os: hostname === "studio-mac" ? "darwin" : "linux",
    pausedUntil: null,
    pauseStopped: null,
    status,
    ...more,
  });
  holdMachines([
    machine(STUDIO, "studio-mac", "online", {
      home: "/Users/robin",
      chosenModes: { claude: "default" },
      harnesses: [
        report(
          "claude",
          CLAUDE_MODES.filter((mode) => mode !== "auto"),
          true
        ),
      ],
    }),
    machine(BUILD, "build-box", "online", {
      home: "/home/robin",
      chosenModes: { claude: "acceptEdits" },
      harnesses: [
        report("claude", CLAUDE_MODES, true),
        report("pi", [], false, [model("gpt-5", "GPT-5", 400_000)]),
      ],
    }),
    machine(NIMBUS, "nimbus-build-02", "offline"),
  ]);
  projectsState.projects = projectRows(now);
  projectsState.projectsRead = true;
  boardState.fleetRead = true;
  const accounts = [
    account("acct-personal", "Personal", "violet", 0),
    account("acct-work", "Work", "cyan", 1),
  ];
  accountsState.accounts = {
    access: [],
    accounts,
    bench: [],
    catalogFaults: [],
    catalogs: accounts.map((one) => ({
      accountId: one.id,
      models: CATALOG,
      defaultEfforts: { "claude-opus-5-5": "high" },
    })),
    codexLeaving: [],
    codexSignins: [],
    credit: [],
    pending: [],
    readings: [],
    rebalances: [],
    routing: [],
    signins: accounts.map((one) => ({
      accountId: one.id,
      machineId: BUILD,
      state: "signed-in",
    })),
  } as unknown as typeof accountsState.accounts;
}

const ESTIMATE: MoveEstimate = {
  needed: true,
  path: "/Users/robin/code/cockpit",
  display: "~/code/cockpit",
  bytes: 340_000_000,
  lfsBytes: 0,
  uncommittedFiles: 2,
  ask: {
    key: "move-key",
    title: "Move ~/code/cockpit to studio-mac?",
    lines: [
      "Clones cockpit from build-box, 340 MB.",
      "Carries your 2 uncommitted files.",
    ],
  },
} as unknown as MoveEstimate;

/** The hub the form stands on: every read answered, every start taken. */
export const newSessionHub: StoryHub = {
  fs: (machineId, op, path) => {
    if (op === "list" && FOLDERS[machineId]?.includes(path)) {
      return [{ name: "src", kind: "dir", size: 0 }];
    }
    if (path.includes("unreadable")) {
      throw new Error("EACCES: permission denied");
    }
    throw new Error(`ENOENT: ${path} does not exist`);
  },
  spawn: (machineId, start) => {
    asked.push({ verb: "spawn", machineId, body: start.payload });
    return { ok: true };
  },
  http: [
    http.get("*/api/accounts/placement", ({ request }) => {
      const url = new URL(request.url);
      if (url.searchParams.get("model") === "claude-haiku-5-5") {
        return HttpResponse.json(
          {
            title: "No account can start it",
            detail: "No Claude account here offers Haiku 5.5.",
            code: "not-placed",
          },
          { status: 400 }
        );
      }
      return HttpResponse.json({
        accountId: "acct-work",
        model: url.searchParams.get("model") ?? "default",
        why: "Work has the most room this week.",
      });
    }),
    http.get("*/api/agents/:id/commands", () =>
      HttpResponse.json([
        { name: "review", description: "Review the diff", argumentHint: "" },
        {
          name: "ship",
          description: "Ship it",
          argumentHint: "",
          kind: "skill",
        },
      ])
    ),
    http.get("*/api/projects/:id/move-estimate", () =>
      HttpResponse.json(ESTIMATE)
    ),
    http.post("*/api/projects/:id/moves", async ({ request }) => {
      asked.push({ verb: "move", machineId: "", body: await request.json() });
      return HttpResponse.json({ id: "move-1", targetInstanceId: "s-moved" });
    }),
    http.get("*/api/instances/:id/continue", () =>
      HttpResponse.json({
        asks: 4,
        liveContextTokens: 180_000,
        summariseInputTokens: 120_000,
        openingTokens: 9000,
      })
    ),
    http.post("*/api/instances/:id/continue", async ({ request }) => {
      asked.push({
        verb: "continue",
        machineId: "",
        body: await request.json(),
      });
      return HttpResponse.json({ continuationId: "job-1" });
    }),
    http.get("*/api/model-windows", () => HttpResponse.json({ claude: {} })),
    http.all("*/api/*", () => new Promise<never>(() => undefined)),
  ],
};
