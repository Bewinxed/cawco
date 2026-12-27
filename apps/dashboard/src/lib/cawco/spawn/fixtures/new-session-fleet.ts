/**
 * The New Session form's fleet (the `/dev/new-session` page and the form's
 * states files): the sidebar's fleet (sidebar-fixture.ts: studio-mac and build-box
 * online, nimbus-build-02 offline, cockpit checked out on build-box at
 * /srv/cockpit, caw-landing on studio-mac), each online machine reporting
 * its harnesses, two Claude accounts signed in on build-box with their
 * catalog, and the hub (hub-fixture.ts) answering what the form asks: the
 * folders each machine holds, the check of a start (its folder, mode,
 * placement and a move's estimate), a folder's `/` commands, a
 * continuation's sizing, and every start.
 */

import {
  ACCOUNT_RESERVE,
  type Account,
  CLAUDE_PROVIDER,
} from "@cawco/core/accounts";
import type { HarnessCapabilities, HarnessReport } from "@cawco/core/harness";
import type { HarnessKind, ModelInfo } from "@cawco/core/harness/kinds";
import { modeRefusal } from "@cawco/core/harness/mode-refusal";
import type { PermissionMode } from "@cawco/core/harness/modes";
import { modeOn } from "@cawco/core/harness/modes";
import type { MoveEstimate } from "@cawco/core/move";
import type { FsEntry } from "@cawco/core/protocol";
import { isGitUrl } from "@cawco/core/protocol";
import type {
  MachineCheck,
  StartAsk,
  StartCheck,
  StartRefusal,
} from "@cawco/core/start-check";
import { DAY_MS } from "@cawco/core/time";
import { spawnWords } from "@cawco/core/words/spawn";
import { HttpResponse, http } from "msw";
import type { StoryHub } from "../../hub/hub-fixture";
import { projectRows } from "../../sidebar-fixture";
import { accountsState } from "../../stores/accounts.svelte";
import {
  boardState,
  boardStore,
  holdMachines,
  type Machine,
} from "../../stores/board.svelte";
import { projectsState } from "../../stores/projects.svelte";
import { lookupOf, reposOf } from "./location-mock";

/** How long a machine's gh takes to say what a pasted URL's repository is. */
const LOOKUP_MS = 600;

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
  models?: ModelInfo[],
  installed = true
): HarnessReport =>
  ({
    auth: "authenticated",
    capabilities: capabilities(modes, effort),
    harness,
    installed,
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

/**
 * Each model's own effort scale, as its harness reports it: Opus and Fable
 * reach Max through Extra high, Sonnet stops short of Extra high, Haiku
 * takes none, GPT-5 on pi stops at High.
 */
const EVERY_LEVEL = ["low", "medium", "high", "xhigh", "max"];
const SONNET_LEVELS = ["low", "medium", "high", "max"];
const PI_LEVELS = ["low", "medium", "high"];

const model = (
  value: string,
  displayName: string,
  contextWindow: number,
  efforts: string[]
): ModelInfo => ({
  value,
  displayName,
  description: "",
  ...(efforts.length
    ? { supportsEffort: true, supportedEffortLevels: efforts }
    : { supportsEffort: false }),
  contextWindow,
});

/** Claude Code's list: aliases, each named for the model it runs (`resolvedModel`; Claude Code puts that name in its description, which the fixture leaves out), its 1M-context variants, and its default. */
const alias = (
  value: string,
  name: string,
  runs: string,
  contextWindow: number,
  efforts: string[]
): ModelInfo => ({
  ...model(value, name, contextWindow, efforts),
  resolvedModel: runs,
});

const CATALOG: ModelInfo[] = [
  alias(
    "default",
    "Default (recommended)",
    "claude-opus-5-5",
    200_000,
    EVERY_LEVEL
  ),
  alias("fable", "Fable 5.2", "claude-fable-5-2", 200_000, EVERY_LEVEL),
  alias("opus", "Opus 5.5", "claude-opus-5-5", 200_000, EVERY_LEVEL),
  alias("opus[1m]", "Opus 5.5", "claude-opus-5-5", 1_000_000, EVERY_LEVEL),
  alias("sonnet", "Sonnet 5.5", "claude-sonnet-5-5", 200_000, SONNET_LEVELS),
  alias(
    "sonnet[1m]",
    "Sonnet 5.5",
    "claude-sonnet-5-5",
    1_000_000,
    SONNET_LEVELS
  ),
  alias("haiku", "Haiku 5.5", "claude-haiku-5-5", 200_000, []),
];

const account = (
  id: string,
  label: string,
  email: string,
  hue: Account["hue"],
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

/** The folders each machine holds, each holding `FOLDERS_IN`; any other folder is not there. */
const FOLDERS: Record<string, string[]> = {
  [BUILD]: ["/srv/cockpit", "/srv/northwind", "/home/robin", "~"],
  [STUDIO]: ["/srv/landing", "/Users/robin", "~", "~/code"],
};

/** What each of those folders holds. */
const FOLDERS_IN: FsEntry[] = [
  { name: ".cache", kind: "dir", size: 0 },
  { name: ".config", kind: "dir", size: 0 },
  { name: "cockpit", kind: "dir", size: 0, git: true },
  { name: "cockpit-release-notes-and-screenshots-2026", kind: "dir", size: 0 },
  { name: "design", kind: "dir", size: 0 },
  { name: "northwind-storefront", kind: "dir", size: 0, git: true },
  { name: "scripts", kind: "dir", size: 0 },
  { name: "src", kind: "dir", size: 0 },
  { name: "vendor", kind: "dir", size: 0 },
];

/** Whether `path` is a folder there: one of the machine's, or one that stands in one of them. */
const holds = (machineId: string, path: string): boolean => {
  const at = path.lastIndexOf("/");
  const folders = FOLDERS[machineId] ?? [];
  return (
    folders.includes(path) ||
    (folders.includes(path.slice(0, at)) &&
      FOLDERS_IN.some((one) => one.name === path.slice(at + 1)))
  );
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
        report("pi", [], true, [model("gpt-5", "GPT-5", 400_000, PI_LEVELS)]),
        // Known to the daemon and not on the machine, as it reports one:
        // the list's place offers its Install.
        report("opencode", [], false, undefined, false),
      ],
    }),
    machine(NIMBUS, "nimbus-build-02", "offline"),
  ]);
  projectsState.projects = projectRows(now);
  projectsState.projectsRead = true;
  boardState.fleetRead = true;
  const accounts = [
    account(
      "acct-personal",
      "Personal",
      "robin.vale@fastmail.com",
      "violet",
      0
    ),
    account("acct-work", "Work", "robin@heronworks.ai", "cyan", 1),
  ];
  accountsState.accounts = {
    access: [],
    accounts,
    bench: [],
    catalogFaults: [],
    catalogs: accounts.map((one) => ({
      accountId: one.id,
      models: CATALOG,
      defaultEfforts: {
        "claude-opus-5-5": "xhigh",
        "claude-opus-5-5[1m]": "xhigh",
        "claude-fable-5-2": "xhigh",
        "claude-sonnet-5-5": "medium",
        "claude-sonnet-5-5[1m]": "medium",
      },
    })),
    codexLeaving: [],
    codexSignins: [],
    credit: [],
    pending: [],
    notices: [],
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

/** A machine of this fleet as a check reads it: its name, and the modes its harness takes. */
const machineAsked = (machineId: string, harness: string) => {
  const row = boardStore.machines.find((one) => one.machineId === machineId);
  const host = row?.hostname ?? machineId;
  const modes =
    row?.harnesses?.find((one) => one.harness === harness)?.capabilities
      .permissionModes ?? [];
  return { host, modes, online: row?.status === "online" };
};

/** The harnesses no account of this fleet runs a model of: a start on one goes only with a model picked. */
const UNSIGNED: ReadonlySet<string> = new Set(["pi"]);

/** The mode a start asked runs in on `modes`, or why it doesn't. */
const modeAsked = (
  named: PermissionMode | undefined,
  modes: readonly PermissionMode[],
  refusals: Partial<Record<PermissionMode, string>>,
  unchosen: string
): { mode: PermissionMode | null } | StartRefusal => {
  if (modes.length === 0) {
    return { mode: null };
  }
  if (!named) {
    return { about: "mode", mode: "unchosen", words: unchosen };
  }
  const mode = modeOn(named, modes);
  const refused = refusals[mode];
  return refused
    ? { about: "mode", mode: "refused", words: refused }
    : { mode };
};

/**
 * What the hub's check of a start says on this fleet (hub server.ts
 * `checkStarts`), in the press's order: a folder named and a git URL, the
 * mode, the folder on the machine, placement, the machine taking starts.
 */
const machineChecked = (
  machineId: string,
  { start, move }: StartAsk
): MachineCheck => {
  const harness = start.harness ?? "claude";
  const { host, modes, online } = machineAsked(machineId, harness);
  const modeRefusals = Object.fromEntries(
    CLAUDE_MODES.flatMap((one) => {
      const why = modeRefusal(host, harness, one, modes);
      return why ? [[one, why]] : [];
    })
  );
  const cwd = start.cwd ?? "";
  const listed = move || holds(machineId, cwd);
  const unchosen = spawnWords.modeUnchosen(harness, host);
  const settled = modeAsked(
    start.permissionMode,
    modes,
    modeRefusals,
    unchosen
  );
  const refusals: (StartRefusal | false)[] = [
    !cwd && { about: "where", words: spawnWords.form.enterDirectory },
    Boolean(start.bootstrap && !isGitUrl(start.bootstrap.repo)) && {
      about: "where",
      words: spawnWords.held.repo,
    },
    "words" in settled && settled,
    !listed &&
      cwd.includes("unreadable") && {
        about: "folder",
        words: spawnWords.form.dirUnreadable(host),
      },
    start.model === "claude-haiku-5-5" && {
      about: "start",
      fix: "accounts",
      words: "No Claude account here offers Haiku 5.5.",
    },
    UNSIGNED.has(harness) &&
      !start.model && {
        about: "start",
        fix: "accounts",
        words: spawnWords.startModel.refused(
          harness,
          host,
          [spawnWords.startModel.unaccounted("scripted/runner", 0)],
          null,
          null
        ).refusal,
      },
    !online && {
      about: "machine",
      words: spawnWords.form.machineOffline(host),
    },
  ];
  const refusal = refusals.find((one) => one !== false);
  if (refusal || "words" in settled) {
    return { machineId, modeRefusals, refusal: refusal || undefined };
  }
  return {
    machineId,
    modeRefusals,
    mode: settled.mode,
    ...(listed ? {} : { makesFolder: true }),
    placement: {
      accountId: "acct-work",
      model: start.model ?? "default",
      why: "Work has the most room this week.",
    },
  };
};

const checkOf = (ask: StartAsk): StartCheck => ({
  machines: ask.machineIds.map((machineId) => machineChecked(machineId, ask)),
  ...(ask.move ? { move: ESTIMATE } : {}),
});

/** The hub the form stands on: every read answered, every start taken. */
export const newSessionHub: StoryHub = {
  // Each machine's gh, as the location popover's repository picker reads
  // it: the scratch repositories across two owners, private and public, a
  // long name among them (location-mock.ts).
  control: (machineId, method, args) => {
    switch (method) {
      case "ghRepos":
        return reposOf(machineId);
      case "ghRepo":
        return lookupOf(String(args[0]), LOOKUP_MS);
      default:
        return null;
    }
  },
  fs: (machineId, op, path) => {
    if (op === "list" && holds(machineId, path)) {
      return FOLDERS[machineId]?.includes(path) ? FOLDERS_IN : [];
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
    http.post("*/api/starts/check", async ({ request }) =>
      HttpResponse.json(checkOf((await request.json()) as StartAsk))
    ),
    http.get("*/api/fleet/commands", () =>
      HttpResponse.json([
        {
          name: "motivated-ui",
          description: "The test every element and word passes",
          argumentHint: "",
          kind: "skill",
        },
        {
          name: "prepkit-product:product-prd-authoring",
          description: "Write a product requirements document",
          argumentHint: "",
          kind: "skill",
        },
      ])
    ),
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
