/**
 * Each workspace's stage (live components, core `stage.ts`), supervised by
 * the daemon with no agent in the loop: the project's own Vite, Astro or
 * Nuxt (the host, `stage-host/host.ts`) run inside the workspace's boundary
 * through the executor every command of the workspace runs through, so it
 * sees and writes what the workspace's commands do and listens on the
 * boundary's loopback, which the preview bridge reaches (`preview-bridge.ts`).
 * A session with no workspace of its own has its stage in a place over the
 * folder it works in (core workspace-id.ts `place`, hub `stagePlaceRef`), and the stage
 * runs in that place's stage clone (`stage-clone.ts`): a clone of the
 * checkout cut from its HEAD with its uncommitted changes and kept in step
 * with it, in a boundary of its own, so the toolchain writes its own tree
 * and never the person's.
 *
 * One stage per toolchain root of a workspace's clone (the dir of its
 * `vite.config`, `astro.config` or `nuxt.config`), found from the sheet's
 * story file up. Its rules, the spec's:
 *
 * - starts on the first {@link ensureStage} (an `artifact_create` of a
 *   sheet, an agent's read), the first warm-up of a design graph waiting
 *   on the person, or that they are about to open ({@link warmStage}), a
 *   build of a design graph whose files moved ({@link buildStage}), or the
 *   first request a preview of it relays ({@link wakeSource}),
 *   answering `live` within {@link STAGE_READY_MS} or `error`;
 * - installs its project first when what it installs from moved past
 *   its last install (stage-install.ts), and, live, is installed and started
 *   again once they move ({@link startAgain}); a failed install is its
 *   `error`, in the installer's words;
 * - is asked {@link HEALTH_PATH} every {@link STAGE_HEALTH_MS}; a stage that
 *   ends or stops answering is started again, {@link STAGE_RESTARTS} times
 *   with a growing wait, then stays in `error`; one that never served (its
 *   host said `fatal`, ended, or didn't answer in time) is in `error` at
 *   once, until the next use starts it;
 * - sleeps once {@link STAGE_IDLE_MS} pass with no viewer (an open socket
 *   through a preview of it) and no use (a request, an agent's read, a
 *   warm-up, a build); the next use wakes it: a stage started to build
 *   sleeps after the build on that rule;
 * - sleeps, the one with no viewer looked at least recently first (a
 *   preview's request or viewer; never a warm-up or an agent's read), when
 *   another starts and the machine would otherwise be left short of memory
 *   or run more than {@link MAX_LIVE} ({@link roomFor}, preview-room.ts);
 * - stops when its workspace is archived ({@link stopStages}), and with the
 *   daemon ({@link endStages}); the next daemon starts it on its first use,
 *   so an agent's restart, an update's included, starts no stage nobody
 *   uses;
 * - moves when its boundary is handed over (a keeper's retirement, a new
 *   form): it starts again in the boundary that runs now
 *   ({@link moveStages}), so no older boundary or keeper is kept for it.
 *
 * Each change goes to the hub as a {@link StageFrame} ({@link AgentPorts.stage}),
 * which the hub keeps in the doc of each sheet the stage serves.
 *
 * A preview's server (core `ServeSpec`, `artifact_create(kind: "preview",
 * port, serve)`), in a workspace or a place, is a stage too, keyed by its
 * port: run through the same executor, on the same rules, as its launch
 * reads its command at each start (preview-stamp.ts): the dev toolchain
 * it runs started by CawCo with Tune's stamp, or the command as written,
 * `live` once its port listens ({@link ensureServed}, {@link listens}),
 * started by its `artifact_create`, a request its preview relays (the
 * person's open of it among them), or the hub as a decision page with a
 * Preview of it goes out. It is the daemon's child, so it outlives the shell, the command and the session that asked for it;
 * it is the one server the person's preview of it is served from, so an
 * edit to its tree reaches his open page through its own reload, and it
 * stops once no artifact is served from it ({@link stopServed}).
 */

import { type ChildProcess, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { totalmem } from "node:os";
import { dirname, isAbsolute, join, relative, resolve } from "node:path";
import type { PictureCut } from "@cawco/core/artifact-picture";
import type { BackoffPolicy } from "@cawco/core/backoff";
import { type Bounded, fetchHeard, QUIET_MS } from "@cawco/core/bounded";
import { CAWCO_ENV } from "@cawco/core/cawco-env";
import {
  BuiltCanvasSchema,
  BuiltSheetsSchema,
} from "@cawco/core/control-replies";
import { failureOf } from "@cawco/core/detach";
import {
  type BackoffTries,
  backoffSchedule,
} from "@cawco/core/effect/backoff-schedule";
import {
  boundedRead,
  boundedWhileLive,
  Gone,
  Unanswered,
} from "@cawco/core/effect/bounded";
import { makeJoin } from "@cawco/core/effect/join";
import { lookUntil } from "@cawco/core/effect/poll";
import { heldBrowserPorts } from "@cawco/core/env-ports";
import { machinePlace, takeSlot } from "@cawco/core/heavy-slots";
import { MADE_OUT_ENV } from "@cawco/core/made-once";
import { OUTPUT_TAIL_KEPT } from "@cawco/core/output-tail";
import { mcpGatewayPort } from "@cawco/core/ports";
import type { PreviewSource } from "@cawco/core/preview/protocol";
import { cpuTimeUsed } from "@cawco/core/process-identity";
import { watchCpu } from "@cawco/core/run-captured";
import { hostEnvironment } from "@cawco/core/session-env";
import { shellQuote } from "@cawco/core/shell-quote";
import { shortId } from "@cawco/core/short-id";
import { type Pid, signalGroup, spawnedPid } from "@cawco/core/signal";
import {
  AS_PAGE,
  BUILT_SINCE,
  canvasPath,
  type DesignLook,
  type DesignMap,
  type DesignMoved,
  type DesignOpened,
  type DesignQuery,
  fileStoryRef,
  HEALTH_PATH,
  PAGE_FILE,
  PAGES_PATH,
  REPORT_PATH,
  type RenderAsk,
  type ServedPicture,
  type ServerStart,
  type ServeSpec,
  type SheetWeight,
  type SheetWrite,
  STAGE_HEALTH_MS,
  STAGE_IDLE_MS,
  STAGE_READY_MS,
  STAGE_RESTARTS,
  STORIES_PATH,
  STORY_FILE,
  type StageError,
  type StageFrame,
  type StageFramework,
  type StageOpened,
  type StageState,
  type StageStatus,
  type StagesFrame,
  type StageToolchain,
  type StageWarm,
  type StageWritten,
  stageErrorReason,
  storyWindow,
  UNRECORDED,
  WEIGHT_PATH,
  WRITE_PATH,
} from "@cawco/core/stage";
import {
  builtFilesBase,
  type CanvasBuildAsk,
  type PagesBuildOutput,
  type StageBuild,
  type StageBuildAnswer,
  type StageBuildDrop,
  type StageBuildDropped,
  type StageBuildFiles,
  type StageBuildFilesAsk,
  storiesHeld,
  storiesSteady,
  storiesUnread,
} from "@cawco/core/stage-build";
import {
  TUNE_PATH,
  type TuneAsk,
  type TuneTraced,
  type TuneWritten,
  tuneTracedOf,
  tuneWrittenOf,
} from "@cawco/core/stage-tune";
import {
  PagesLookedSchema,
  ReportAnswerSchema,
  SheetReadSchema,
  SheetWeightSchema,
  SheetWrittenSchema,
  StageErrorSchema,
} from "@cawco/core/stored-shapes";
import { secondsOf } from "@cawco/core/time";
import { isUiMock, otherStatesName, UI_MOCKS_DIR } from "@cawco/core/ui-mocks";
import { UI_MOCKS_RECORD } from "@cawco/core/ui-mocks-record";
import { unhandled } from "@cawco/core/unhandled";
import {
  cutShort,
  lastLines,
  newTail,
  saidTail,
  writeTail,
} from "@cawco/core/words/helpers";
import { sheetWords } from "@cawco/core/words/sheet";
import { stageBuildWords } from "@cawco/core/words/stage-build";
import { stageRenderWords } from "@cawco/core/words/stage-render";
import { uiMocksWords } from "@cawco/core/words/ui-mocks";
import type {
  WorkspaceArchive,
  WorkspaceRef,
} from "@cawco/core/workspace/controls";
import { workspaceIdKind } from "@cawco/core/workspace-id";
import { stageCloneId } from "@cawco/core/workspace-policy";
import { causeOf } from "@cawco/preview/proxy";
import {
  Cause,
  Deferred,
  Duration,
  Effect,
  Exit,
  Fiber,
  Layer,
  Predicate,
  Pull,
  Schedule,
  Schema,
  Scope,
  Semaphore,
} from "effect";
import { z } from "zod";
import type { AgentPorts } from "./agent-ports";
import { drawPage } from "./artifact-picture";
import { ensureBoundary } from "./boundary/ensure";
import { refuseShortOfWorkspace } from "./boundary/host-needs";
import { agentServerStarted } from "./boundary/servers";
import { excludeFromCheckout } from "./checkout-exclude";
import { letGo, runFork, runPromise, runSync } from "./daemon-runtime";
import { readDesignMap } from "./design-map";
import { runHubCommand } from "./hub-command";
import { cutMark } from "./interrupted-cut";
import { type MemoryNow, memoryNow } from "./machine-room";
import { type CompileDesigns, keepMade, wantMade } from "./made-store";
import { foundInside, NotOwn } from "./own-tree";
import {
  bridgeClosed,
  portServed,
  reachWorkspace,
  workspaceReached,
} from "./preview-bridge";
import {
  bytesWords,
  expectedBytes,
  lastBytes,
  MAX_LIVE,
  marginOf,
  measure,
  stagePids,
} from "./preview-room";
import { type PreviewLaunch, previewLaunch } from "./preview-stamp";
import { ASTRO_MAJOR } from "./preview-start";
import { fromPromise } from "./rejected";
import { repoTop } from "./repo-top";
import type { ServedFiles } from "./served-stamp";
import { serverRequest } from "./server-dial";
import { waitedOn } from "./spare-turns";
import {
  type BuildPlace,
  buildReads,
  buildRecord,
  buildStands,
  builtFiles,
  builtServer,
  dropBuild,
  dropFailure,
  dropReads,
  failureStands,
  keepBuild,
  keepFailure,
  keepPages,
  keepRead,
  keepReads,
  keepSteady,
  readsMoved,
} from "./stage-build";
import {
  copyBack,
  dropPin,
  followCheckout,
  inCloneTurn,
  installStage,
  isStageClone,
  pinsHeld,
  saidBefore,
  sameAsCheckout,
  stageCloneOf,
  standingCloneOf,
} from "./stage-clone";
import { designsGone, dropDesign, keepDesign } from "./stage-design";
import {
  HOST_RUNTIME_ENV,
  stageHostKey,
  writeStageHost,
} from "./stage-host/build";
import { statesFileAt } from "./stage-host/ui-mocks";
import {
  installMoved,
  installProject,
  installStanding,
  type ProjectAt,
} from "./stage-install";
import { StageRefusal, WorkspaceNotHere } from "./stage-refusal";
import {
  acrossRestarts,
  closeReaders,
  dropReaders,
  idleReaders,
  listenerFor,
  measureBuilt,
  newViteServer,
  type Rendered,
  renderCanvas,
  type ViteServer,
} from "./stage-render";
import { type BuildToWalk, steadyOf } from "./stage-steady";
import { userBun } from "./user-bun";
import { cutEnded, isBeingCut } from "./workspace-cuts";
import { keepPlace, workspaceRefs } from "./workspace-records";

/** The package each framework a sheet mounts is installed as. */
const FRAMEWORK_PACKAGES: readonly (readonly [StageFramework, string])[] = [
  ["svelte", "svelte"],
  ["vue", "vue"],
  ["solid", "solid-js"],
  ["preact", "preact"],
  ["react", "react"],
];

/** Where the host is written, in the toolchain root: git-excluded, never the project's. */
const HOST_DIR = ".cawco/stage";
const HOST_NAME = "host.mjs";
const HOST_FILE = `${HOST_DIR}/${HOST_NAME}`;

/**
 * The ports a stage takes on its boundary's loopback (the host's on macOS,
 * the outer boundary's inside another one, boundary/outer.ts),
 * one per workspace and root, by its key's hash ({@link stagePorts}), or the
 * next one free where another program holds that ({@link freePort}). Ours:
 * clear of Vite's 5173 and the common dev ports, and below Linux's ephemeral
 * range, 32768–60999 (kernel ip-sysctl.rst, `ip_local_port_range`), where a
 * socket the kernel gave a port to could hold a stage's first; 41000–48999
 * until 2026-10-26, which held the MCP gateway's port then and the
 * browsers' 43000–43060. Of its ports Wikipedia's list of TCP and UDP port numbers
 * names Syncthing's 22000 as the one common service on a developer's
 * machine (read 2026-10-26), and no stage takes it.
 */
const STAGE_PORTS = { first: 20_000, last: 23_999 } as const;
/** Syncthing's default listener: a stage beside it on the host's loopback (macOS) would never start. */
const SYNCTHING_PORT = 22_000;

/**
 * The ports a key whose hash is `hash` serves on, in the order it tries
 * them: the hash-th port of {@link STAGE_PORTS}, then each one after it,
 * round to the first, past every port CawCo holds as this agent names it now
 * (its gateway and its browsers' range, a scratch fleet's moved ones among
 * them) and Syncthing's. scripts/fixed-ports-check.ts
 * keeps every other port constant of CawCo's out of the range.
 */
const stagePorts = (hash: number): readonly [number, ...number[]] => {
  const held = new Set<number>([
    mcpGatewayPort(),
    ...heldBrowserPorts(),
    SYNCTHING_PORT,
  ]);
  const ports: number[] = [];
  for (let port = STAGE_PORTS.first; port <= STAGE_PORTS.last; port += 1) {
    if (!held.has(port)) {
      ports.push(port);
    }
  }
  const at = hash % ports.length;
  const [port, ...after] = [...ports.slice(at), ...ports.slice(0, at)];
  if (port === undefined) {
    throw new Error("No port is free for a stage.");
  }
  return [port, ...after];
};

/** How often a starting preview server's port is asked whether it answers yet. Ours. */
const SERVE_POLL_MS = 250;
/** How often a preview server's wrapper tells the daemon it is there ({@link serveScript}), in seconds. Ours. */
const SERVE_BEAT_S = 5;
/** How long a start waits for a server its last daemon left to let go of the port: past its beat. Ours. */
const SERVE_LET_GO_MS = (SERVE_BEAT_S + 7) * 1000;
/**
 * How long a sheet's start waits for the host before it to let go of the
 * port: past the runner's KILL of one this daemon ended, 4 s after its TERM
 * (boundary/runner.ts `runnerText` `cancel`), and past the beat (stage-host host.ts
 * `BEAT_MS`, 15 s) at which one an earlier daemon left finds no one reading
 * it and ends. Ours.
 */
const HOST_LET_GO_MS = 20_000;

/**
 * A preview server's command as the executor runs it: in the background of
 * a shell that writes a blank line to its stdout every {@link SERVE_BEAT_S}
 * seconds and, once that write fails (the daemon that reads it is gone, as
 * the stage host's beat finds), ends its whole process group, the server
 * with it: the group the runner's launch made the command's shell lead,
 * named by that shell's own pid (`$$`, which a subshell keeps), never by
 * `kill 0`, and after the signal with no `--`, which dash's `kill` refuses
 * (the runner's shell is bash today; the text holds for any `sh`). Otherwise it waits on the server and ends with its status, which
 * the daemon reads as a crash. SIGPIPE is ignored only after the server
 * started, so the server keeps its own.
 */
const serveScript = (command: string): string =>
  [
    "{",
    command,
    "} &",
    "s=$!",
    "trap '' PIPE",
    `(while sleep ${SERVE_BEAT_S}; do echo 2>/dev/null || { [ "$$" -gt 1 ] && kill -TERM "-$$"; exit; }; done) &`,
    "b=$!",
    'wait "$s"',
    "r=$?",
    'kill "$b" 2>/dev/null',
    'exit "$r"',
  ].join("\n");
/**
 * The waits before each start again: from 5 s, doubling, drawn between half
 * and the whole (core backoff.ts), so the three together pass a host's beat
 * (15 s) and a stage its last daemon left has let go of its port. Ours.
 * It gives up at the crash after {@link STAGE_RESTARTS} starts again.
 */
const RESTARTS: BackoffPolicy = {
  firstMs: 5000,
  mostMs: 20_000,
  giveUp: { afterTries: STAGE_RESTARTS + 1 },
};
/** How often a start asks whether its port is free yet ({@link portLetGo}). Ours. */
const LET_GO_POLL_MS = 500;
/** How long a stopped stage's group has between TERM and KILL. */
const KILL_GRACE_MS = 5000;

/** The toolchains a stage runs, by the config file that makes a dir their root; in this order where one dir has several (Astro and Nuxt run Vite inside). */
const TOOLCHAINS: [RegExp, StageToolchain][] = [
  [/^astro\.config\.[cm]?[jt]s$/u, "astro"],
  [/^nuxt\.config\.[cm]?[jt]s$/u, "nuxt"],
  [/^vite\.config\.[cm]?[jt]s$/u, "vite"],
];
/** The first Nuxt whose Vite has the Environment API the stage runs on (Nuxt 4 ships Vite 7 on). */
const NUXT_MAJOR = 4;
/**
 * Toolchains a sheet does not run on, by the file that names them (spec §2):
 * their components are shown as a page. Next.js is one: its dev compiler
 * compiles only route entries.
 */
const NO_PLUGIN: [RegExp, string][] = [
  [/^next\.config\.[cm]?[jt]s$/u, "Next.js"],
  [/^angular\.json$/u, "Angular CLI"],
  [/^webpack\.config\.[cm]?[jt]s$/u, "webpack"],
];

/** What a stage runs: the stage host on a sheet's toolchain root, or the command a workspace preview names. */
type Runs =
  | {
      /** A design folder's (stage-design.ts): its pages served, no story mounted, every compile error its own. */
      readonly design: boolean;
      readonly kind: "sheet";
      readonly kit: boolean;
      readonly runtime: string;
      readonly toolchain: StageToolchain;
    }
  | { readonly command: string; readonly kind: "serve" };

/** Where a stage's changes go (its own, and its clone's when a place has one): the hub, through the daemon. */
type StagePorts = Pick<AgentPorts, "inOwnFolder" | "stage" | "stageClone">;

/**
 * A restart series's next step (`Schedule.toStep` of {@link RESTARTS}'s
 * `backoffSchedule`): the wait before the next start, or that it gave up.
 */
type RestartStep = (
  now: number,
  input: unknown
) => Pull.Pull<[BackoffTries, Duration.Duration], never, BackoffTries>;

interface Stage {
  /** How many wait on an answer of it ({@link askStage}): held awake for them as for a viewer ({@link inUse}). */
  asked: number;
  /** The boundary it runs in: its workspace's own, or its place's stage clone's (`stage-clone.ts`). */
  readonly boundary: WorkspaceRef;
  /** Its process, while its life holds one ({@link spawned}). */
  child?: ChildProcess;
  /** Where it runs from the clone's root: a sheet's toolchain root, a server's `cwd`. */
  readonly dir: string;
  errors: StageError[];
  /** The reads of it in flight, each told of each chunk its process writes: a sign of its life ({@link askStage}). */
  readonly hearers: Set<() => void>;
  /** The install its last start read its project on (stage-install.ts `installStanding`); none before it, or for a project no manager names. */
  installedOn?: string;
  readonly key: string;
  /** The last request, viewer, agent read or warm-up: its idle time counts from here. */
  lastUse: number;
  /**
   * Its life since its last start or wait to start again ({@link begin}):
   * the scope that holds its start, its process group, the readers of its
   * output, its kept canvas readers, its health look and its mirror, all
   * ended together when {@link kill} closes it.
   */
  life?: Scope.Closeable;
  /**
   * The last look at it: a preview's request or a viewer, never a warm-up
   * (the hub's keep-up or a page going out) or an agent's read; its start
   * when none came yet. What {@link roomFor} puts to sleep first is the one
   * looked at least recently (the owner's pick on 2026-11-22, "Up to 8,
   * oldest put to sleep": "the one nobody has looked at longest").
   */
  lookedAt: number;
  message?: string;
  /** Where it serves: a sheet's as its last start found it free ({@link freePort}), a preview's server's its own. */
  port: number;
  /** Where its changes are told. */
  readonly ports: StagePorts;
  /** Settles once it is `live`, or rejects with why it is not. */
  ready?: Promise<void>;
  /** The restart series under way since its last crash, until a whole look's time live ends it ({@link crashed}). */
  restarts?: RestartStep;
  /**
   * The files, from its root, whose move its toolchain answers by starting
   * its server again, as its host said when it began to serve (stage-host
   * host.ts `restartsOn`): none until then, and none for a preview's server.
   */
  restartsOn: readonly string[];
  /** Where it runs, absolute. */
  readonly root: string;
  readonly runs: Runs;
  /** It slept: its next start is a wake (`waking`). */
  slept: boolean;
  /** A preview's server's start, as its last start read its command ({@link previewLaunch}); none before it, and none for a sheet. */
  start?: ServerStart;
  /** When its toolchain was last spawned (`Date.now()`), 0 before its first start: it read its folder as it stood then. */
  startedAt: number;
  status: StageStatus;
  /** Why that start runs with no stamp, as Tune's panel says it; null where it stamps. */
  unstamped?: string | null;
  /** Open sockets through a preview of it. */
  viewers: number;
  /** Its toolchain's Vite server, as its host says it ({@link heard}). */
  readonly vite: ViteServer;
  /** The workspace or place the hub names it by. */
  readonly workspace: WorkspaceRef;
}

/**
 * Where a stage's files are: the workspace or place the hub names (`ref`),
 * the folder its paths stand in for the stage (`folder`), and the boundary
 * the stage runs in. A workspace's are its own clone; a place's, its stage
 * clone (`stage-clone.ts`), brought in step with its checkout as it is read
 * and as its watch hears it change.
 */
interface Tree {
  readonly boundary: WorkspaceRef;
  readonly folder: string;
  readonly ports: StagePorts;
  readonly ref: WorkspaceRef;
}

/** The tree workspace or place `workspace` serves from: a workspace's own clone, a place's stage clone, a design's folder. */
const treeOf = async (
  workspace: WorkspaceRef,
  ports: StagePorts
): Promise<Tree> => {
  switch (workspaceIdKind(workspace.id)) {
    case "place":
      return {
        ref: workspace,
        ports,
        ...(await stageCloneOf(workspace, ports)),
      };
    case "design":
      await keepDesign(workspace);
      return {
        ref: workspace,
        ports,
        folder: workspace.path,
        boundary: workspace,
      };
    case "clone":
      return {
        ref: workspace,
        ports,
        folder: workspace.path,
        boundary: workspace,
      };
  }
};

/**
 * The project of the toolchain root at or above `from` installed by its own
 * package manager when its lockfile moved past its install (stage-install.ts;
 * a place's in its stage clone, stage-clone.ts `installStage`), before the
 * stage reads what is installed. Only a live stage's stands installed: one
 * whose lockfile moved starts again, as at its own look ({@link healthLook}),
 * and one on its way up installs first ({@link starting}). This joins that
 * install, the stage's server not waited for: a build asked as an open panel
 * woke its stage read a clone just cut again, before its install, as a
 * project with no toolchain. `quiet`: for a build nobody waits on.
 */
const installedFor = async (
  tree: Tree,
  from: string,
  quiet = false
): Promise<void> => {
  const root = upFrom(from, tree.folder).find(toolchainAt);
  if (!root) {
    return;
  }
  const stage = stages.get(
    sheetKey(tree.ref.id, relative(tree.folder, root) || ".")
  );
  if (stage?.status === "live") {
    if (!(await depsMoved(stage))) {
      return;
    }
    if (stage.status === "live") {
      startAgain(stage, REINSTALLING);
    }
  }
  const at = (design: boolean): ProjectAt => ({
    boundary: tree.boundary,
    from: root,
    shownAs: tree.ref.path,
    design,
    quiet,
  });
  switch (workspaceIdKind(tree.ref.id)) {
    case "place":
      await installStage(tree.ref, tree, root, { quiet, required: true });
      return;
    // A design folder's `node_modules` only this makes, as a place's clone's.
    case "design":
      await installProject(at(true), true);
      return;
    case "clone":
      await installProject(at(false), false);
      return;
  }
};

/** Where a stage's project installs: its boundary and its folder. */
const projectOf = (stage: Stage): ProjectAt => ({
  boundary: stage.boundary,
  from: stage.root,
  shownAs: stage.boundary.path,
  design: workspaceIdKind(stage.workspace.id) === "design",
});

/**
 * A stage's project installed when what it installs from moved past
 * its install, or its `node_modules` went (stage-install.ts): a place's in
 * its stage clone, cut again or brought in step with its checkout first. In a
 * folder nothing names a package manager for, a place's served command runs
 * as it is; its sheet's stage is refused. Answers what to say of the install
 * should the stage then never serve.
 */
const installFor = async (stage: Stage): Promise<string | undefined> => {
  switch (workspaceIdKind(stage.workspace.id)) {
    case "place": {
      const clone = await stageCloneOf(stage.workspace, stage.ports);
      return installStage(stage.workspace, clone, stage.root, {
        required: stage.runs.kind === "sheet",
      });
    }
    case "design":
      return installProject(projectOf(stage), true);
    case "clone":
      return installProject(projectOf(stage), false);
  }
};

/** Whether a stage's project moved past the install the stage started on, one a build made as it started ({@link installedFor}) included; a look that fails is no move, and the start after says why. */
const depsMoved = (stage: Stage): Promise<boolean> =>
  installMoved(projectOf(stage), stage.installedOn).catch(() => false);

/**
 * Whether a sheet stage runs in place stage clone `id` (starting, waking or
 * serving): its retirement waits (the hub's `stageRuns` says the same, as
 * its frames had it).
 */
const stageIn = (id: string): Stage | undefined =>
  [...stages.values()].find(
    (stage) =>
      stage.boundary.id === id &&
      (stage.status === "starting" ||
        stage.status === "waking" ||
        stage.status === "live")
  );

/**
 * An archive or discard of workspace `request.id` (workspace.ts `close`), a
 * place's stage clone in its clone's turn: refused while a stage runs in it,
 * and passing over every change that stands as in its checkout
 * (stage-clone.ts `sameAsCheckout`), so only what the checkout lacks holds
 * it. Any other workspace's stages end first, and only that workspace's:
 * nothing of it is left to serve. A design's build under way is waited for,
 * as its end would cut it, and none begins meanwhile ({@link whileStanding}). A request naming no workspace is refused
 * at the door, nothing ended: every caller (hub work-items.ts `archive`,
 * workspaces.ts `discardCreate` and its sweep's re-close, project-delete.ts
 * `dropClone`)
 * sends core `WorkspaceArchive`, whose `id` is required.
 */
export const closingStages = <T>(
  request: WorkspaceArchive,
  close: (request: WorkspaceArchive, ofCheckout?: boolean) => Promise<T>
): Promise<T> => {
  const { id } = request;
  const settled = async <R>(work: () => Promise<R>): Promise<R> => {
    closing.add(id);
    try {
      await Promise.allSettled(building.get(id) ?? []);
      return await work();
    } finally {
      closing.delete(id);
    }
  };
  if (!isStageClone(id)) {
    stopStages(id);
    return settled(() => close(request));
  }
  // Its builds take the clone's turn themselves, so they are waited for before it.
  return settled(() =>
    inCloneTurn(id, async () => {
      const running = stageIn(id);
      if (running) {
        throw new Error(
          `Workspace ${id} was not archived: ${stageWords(running)} runs in it (${running.status}), so nothing was deleted.`
        );
      }
      const { mocks, same } = request.path
        ? await sameAsCheckout(id, request.path)
        : { mocks: false, same: [] };
      return close(
        { ...request, mocks, skip: [...(request.skip ?? []), ...same] },
        true
      );
    })
  );
};

/**
 * The workspace whose network a preview's port is in: a place's sheet
 * stage and server in its stage clone's; every other port in the network
 * of the workspace the source names.
 */
export const networkOf = (source: {
  serve?: unknown;
  stage?: unknown;
  workspace?: string;
}): string | undefined => {
  if (source.workspace === undefined) {
    return;
  }
  switch (workspaceIdKind(source.workspace)) {
    case "place":
      return source.stage || source.serve
        ? stageCloneId(source.workspace)
        : source.workspace;
    case "clone":
    case "design":
      return source.workspace;
  }
};

const stages = new Map<string, Stage>();

const stateOf = (stage: Stage): StageState => {
  const state = {
    status: stage.status,
    dir: stage.dir,
    errors: stage.errors,
    at: new Date().toISOString(),
    ...(stage.message ? { message: stage.message } : {}),
  };
  return stage.runs.kind === "sheet"
    ? { ...state, runs: "sheet", toolchain: stage.runs.toolchain }
    : {
        ...state,
        runs: "serve",
        ...(stage.start ? { start: stage.start } : {}),
      };
};

/** The stage in words: a sheet's by its toolchain root, a preview's server by its command and port. */
const stageWords = (stage: Stage): string =>
  stage.runs.kind === "sheet"
    ? `The stage for ${stage.dir}`
    : `\`${stage.runs.command}\` (port ${stage.port})`;

/** Where the stage is now, as the hub is told. */
const frameOf = (stage: Stage): StageFrame => ({
  kind: "stage",
  workspace: stage.workspace.id,
  port: stage.port,
  state: stateOf(stage),
});

/** A change of the stage: logged, one line each, and told to the hub. */
const tell = (stage: Stage) => {
  console.info(
    `[stage] ${shortId(stage.workspace.id)} ${stage.runs.kind === "sheet" ? stage.dir : `port ${stage.port}`}: ${stage.status}${stage.message ? ` (${stage.message})` : ""}${stage.errors.length ? `, ${stage.errors.length} error(s): ${stage.errors[0].file || "no module named"}, ${stageErrorReason(stage.errors[0].message)}` : ""}`
  );
  stage.ports.stage(frameOf(stage));
};

/**
 * Every stage this daemon holds and where each is now, for the hub as the
 * daemon registers: a frame sent while no connection was open was dropped
 * (daemon.ts `HubLine`), and one the last daemon ran and this one doesn't
 * hold is over, which the hub reads by its absence here.
 */
export const stagesHeld = (): StagesFrame => ({
  kind: "stages",
  stages: [...stages.values()].map(frameOf),
});

/** Each dir from `from` up to `top`, both included. */
const upFrom = (from: string, top: string): string[] => {
  const dirs: string[] = [];
  for (let dir = from; ; dir = dirname(dir)) {
    dirs.push(dir);
    if (
      dir === top ||
      dirname(dir) === dir ||
      relative(top, dir).startsWith("..")
    ) {
      return dirs;
    }
  }
};

const readJson = (file: string): Record<string, unknown> | null => {
  try {
    return JSON.parse(readFileSync(file, "utf8"));
  } catch {
    return null;
  }
};

/** The name of every package the `package.json` files from `root` up to `top` depend on, in any section. */
const dependencyNames = (root: string, top: string): Set<string> => {
  const names = new Set<string>();
  for (const at of upFrom(root, top)) {
    const pkg = readJson(join(at, "package.json"));
    for (const section of [
      pkg?.devDependencies,
      pkg?.dependencies,
      pkg?.peerDependencies,
    ]) {
      if (typeof section === "object" && section !== null) {
        for (const name of Object.keys(section)) {
          names.add(name);
        }
      }
    }
  }
  return names;
};

/** Each framework a project that depends on `names` has. */
const frameworksOf = (names: ReadonlySet<string>): StageFramework[] =>
  FRAMEWORK_PACKAGES.flatMap(([framework, name]) =>
    names.has(name) ? [framework] : []
  );

/** The toolchain a dir names, by its files, among `named`. */
const namedIn = <Name extends string>(
  dir: string,
  named: [RegExp, Name][]
): Name | null => {
  let entries: string[] = [];
  try {
    entries = readdirSync(dir);
  } catch {
    return null;
  }
  return (
    named.find(([file]) => entries.some((entry) => file.test(entry)))?.[1] ??
    null
  );
};

/**
 * A path a session names (from its folder, or absolute in it), as it stands
 * in the tree the stage serves; refused when it is outside that folder.
 */
const inTree = (tree: Tree, path: string, what: string): string => {
  const inside = relative(tree.ref.path, resolve(tree.ref.path, path));
  if (inside.startsWith("..") || isAbsolute(inside)) {
    throw new StageRefusal(
      `${path} is outside ${tree.ref.path}, the folder your stage runs on: ${what}`
    );
  }
  return join(tree.folder, inside);
};

/** Where story file `story` (absolute, in `tree`) stands: at the name it was asked by, else at its other one (core ui-mocks.ts), under the toolchain root above it. */
const standsAt = (tree: Tree, story: string): string => {
  const root = upFrom(dirname(story), tree.folder).find(toolchainAt);
  return root ? statesFileAt(root, relative(root, story)) : story;
};

/**
 * The story file a sheet names, in the tree the stage serves, absolute;
 * refused when it is no story file there. By either of its two names (core
 * ui-mocks.ts), and answered under the one asked: the stage's host reads it
 * where it stands ({@link standsAt}). One that isn't written (yet, or
 * any more) is its section's problem, which the stage host keeps (kind
 * `missing`) and the canvas and the agent's read both say.
 */
const storyPath = (tree: Tree, file: string): string => {
  const abs = inTree(tree, file, "a sheet is a story file in it.");
  if (!STORY_FILE.test(abs)) {
    throw new StageRefusal(
      `${file} is no story file: a sheet is a CSF 3 file named for its component, like Card.stories.ts.`
    );
  }
  return abs;
};

/**
 * A canvas's file in the tree the stage serves, absolute: a design
 * folder's page (core `PAGE_FILE`), else a story file ({@link storyPath}).
 */
const canvasFile = (tree: Tree, file: string): string => {
  if (workspaceIdKind(tree.ref.id) !== "design") {
    return storyPath(tree, file);
  }
  const abs = inTree(tree, file, "a design's canvas names its pages in it.");
  if (!PAGE_FILE.test(abs)) {
    throw new StageRefusal(
      `${file} is no page: a design's canvas names its HTML pages, like index.html.`
    );
  }
  return abs;
};

/** Why a canvas is not opened on `file` (absolute), which is not written. */
const unwritten = (tree: Tree, file: string): StageRefusal =>
  new StageRefusal(
    `${relative(tree.folder, file)} does not exist in ${tree.ref.path}. Write it, then call again.`
  );

/** A design folder opened on nothing is refused: each of `pages` (absolute) must be written first. */
const writtenFirst = (tree: Tree, pages: string[]): void => {
  const missing = pages.find((page) => !existsSync(page));
  if (missing) {
    throw unwritten(tree, missing);
  }
};

/** Whether the hub keeps the story files of the checkout `tree` is, or is a clone of: it left its record at the top (core ui-mocks-record.ts). */
const keptOutside = async (tree: Tree): Promise<boolean> => {
  // A repository git will not read was given no record.
  const top = await repoTop(tree.ref.path).catch(() => undefined);
  return top !== undefined && existsSync(join(top, UI_MOCKS_RECORD));
};

/**
 * A canvas is made only on story files (absolute) that are written, each at
 * the one of its two places its repository uses (core ui-mocks.ts), refused
 * with the right path otherwise. One made before draws from either
 * ({@link standsAt}).
 */
const placedFirst = async (tree: Tree, stories: string[]): Promise<void> => {
  const outside = await keptOutside(tree);
  const said = (file: string) => relative(tree.folder, file);
  for (const story of new Set(stories)) {
    const root = upFrom(dirname(story), tree.folder).find(toolchainAt);
    const file = root ? relative(root, story) : "";
    const other = root ? join(root, otherStatesName(file)) : story;
    const [right, wrong] =
      isUiMock(file) === outside ? [story, other] : [other, story];
    const stands = existsSync(right);
    if (right !== wrong && existsSync(wrong)) {
      if (!stands) {
        throw new StageRefusal(
          uiMocksWords.misplaced(said(wrong), said(right), outside)
        );
      }
      // Beside its component in a repository that keeps them there, the other is no name of it.
      if (outside || story === wrong) {
        throw new StageRefusal(
          uiMocksWords.bothPlaces(said(right), said(wrong))
        );
      }
    }
    if (!stands) {
      throw unwritten(tree, right);
    }
  }
};

/** The toolchain whose root `dir` is, by its config file; null when it is none's. */
const toolchainAt = (dir: string): StageToolchain | null =>
  namedIn(dir, TOOLCHAINS);

/** A package's `version` as the project installed it, from `root` up (a workspace's packages hoist); null when it isn't. */
const installed = (name: string, root: string, top: string): string | null => {
  const pkg = upFrom(root, top)
    .map((at) => readJson(join(at, "node_modules", name, "package.json")))
    .find(Boolean);
  return pkg ? String(pkg.version) : null;
};

/** Why the toolchain at `dir` can't start a stage as installed; null when it can. */
function notInstalled(
  toolchain: StageToolchain,
  root: string,
  top: string,
  dir: string
): string | null {
  const name = sheetWords.toolchains[toolchain];
  const version = installed(toolchain, root, top);
  if (!version) {
    return `${name} isn't installed in ${dir}: run the project's install there, then call again.`;
  }
  const major = Number(version.split(".")[0]);
  // The stage's error capture and HMR are Vite's Environment API, Vite 6 on.
  if (toolchain === "vite" && !(major >= 6)) {
    return `Live components need Vite 6 or later, whose Environment API the stage runs on; ${dir} runs Vite ${version}.`;
  }
  if (toolchain === "astro" && major !== ASTRO_MAJOR) {
    return `The stage starts Astro through its experimental programmatic API, read for Astro ${ASTRO_MAJOR}; ${dir} runs Astro ${version}, whose API this CawCo hasn't read.`;
  }
  if (toolchain === "nuxt" && !(major >= NUXT_MAJOR)) {
    return `Live components need Nuxt ${NUXT_MAJOR} or later, whose Vite has the Environment API the stage runs on; ${dir} runs Nuxt ${version}.`;
  }
  return null;
}

/** What says where and how a stage runs; the rest of {@link Stage} is its life. */
type StagePlace = Omit<
  Stage,
  | "asked"
  | "status"
  | "errors"
  | "lastUse"
  | "hearers"
  | "lookedAt"
  | "restartsOn"
  | "slept"
  | "startedAt"
  | "viewers"
  | "vite"
>;

/** What a sheet's stage runs. */
type SheetRuns = Extract<Runs, { kind: "sheet" }>;

/** What the stage host's command is read off. */
type HostPlace = Pick<Stage, "dir" | "port" | "root">;

/** A preview server's place: the command it runs, known. */
type ServedPlace = StagePlace & {
  readonly runs: Extract<Runs, { kind: "serve" }>;
};

/** A stage at `found`, new and not yet started, kept in `stages`. */
function newStage(found: StagePlace): Stage {
  const stage: Stage = {
    ...found,
    asked: 0,
    status: "starting",
    errors: [],
    lastUse: Date.now(),
    hearers: new Set(),
    lookedAt: Date.now(),
    restartsOn: [],
    slept: false,
    startedAt: 0,
    viewers: 0,
    vite: newViteServer(),
  };
  stages.set(found.key, stage);
  return stage;
}

/**
 * The toolchain root above `story`, the nearest one (a Vite, Astro or Nuxt
 * config's dir), and its toolchain; one a sheet does not run on is refused
 * by name. For Tune alone (`tuneOnly`), a project with none of them (Next,
 * Rsbuild, a page with no build) has a tune-only stage at its nearest
 * project root: its own config's dir, else its `package.json`'s, else (plain
 * HTML, no package at all) the folder itself.
 */
function toolchainRoot(
  top: string,
  story: string,
  tuneOnly: boolean
): { root: string; toolchain: StageToolchain } {
  for (const at of upFrom(dirname(story), top)) {
    const toolchain = toolchainAt(at);
    if (toolchain) {
      return { root: at, toolchain };
    }
    const none = namedIn(at, NO_PLUGIN);
    if (tuneOnly && (none || existsSync(join(at, "package.json")))) {
      return { root: at, toolchain: "tune" };
    }
    if (none) {
      throw new StageRefusal(
        `Live components need a Vite, Astro or Nuxt dev toolchain; this project uses ${none}. ${AS_PAGE}`
      );
    }
  }
  if (tuneOnly) {
    return { root: dirname(story), toolchain: "tune" };
  }
  throw new StageRefusal(
    `No vite.config, astro.config or nuxt.config is above ${relative(top, story)}, so it has no dev toolchain a sheet runs on. ${AS_PAGE}`
  );
}

/** The stage a story file runs on ({@link toolchainRoot}), its runtime and port. */
const stageFor = (
  tree: Tree,
  story: string,
  rootOnly = false,
  tuneOnly = false
): StagePlace => ({
  ...hostPlaceOf(tree, story, rootOnly, tuneOnly),
  ports: tree.ports,
});

/** {@link stageFor}, for a run of the stage's host that asks the agent for nothing ({@link compileDesigns}). */
function hostPlaceOf(
  tree: Omit<Tree, "ports">,
  story: string,
  rootOnly = false,
  tuneOnly = false
): Omit<StagePlace, "ports"> & { readonly runs: SheetRuns } {
  const top = tree.folder;
  const { root, toolchain } = toolchainRoot(top, story, tuneOnly);
  const dir = relative(top, root) || ".";
  const deps = dependencyNames(root, top);
  const design = workspaceIdKind(tree.ref.id) === "design";
  // Tune reads any Vite project's elements by the stage's stamp, a framework no sheet mounts (Qwik) among them, and a tune-only stage's.
  if (!(design || tuneOnly || frameworksOf(deps).length > 0)) {
    throw new StageRefusal(
      `${dir}'s package.json names none of Svelte, Vue, React, Solid or Preact, the frameworks a sheet mounts. ${AS_PAGE}`
    );
  }
  const missing =
    toolchain === "tune" ? null : notInstalled(toolchain, root, top, dir);
  if (missing) {
    throw new StageRefusal(
      tree.folder === tree.ref.path
        ? missing
        : `${missing} The stage runs in a clone of your checkout, ${root}, whose dependencies install inside its own boundary by the project's own package manager.`
    );
  }
  // Every stage runs on the machine's own bun (user-bun.ts), whatever the
  // lockfile, as CawCo's other scripts in a boundary do. The project's config
  // is loaded by its Vite's own default loader (stage-host/host.ts
  // `startVite`), not by this runtime's import.
  const runtime = userBun();
  if (!runtime) {
    throw new StageRefusal(sheetWords.noBun);
  }
  const kit = deps.has("@sveltejs/kit");
  // SvelteKit narrows Vite's served files to `src/` and its own folders, and
  // the stage adds the mock files' (stage-host ui-mocks.ts): a story file
  // anywhere else would load as a 403 (the spike's LibProbe).
  const served = [join(root, "src"), join(root, UI_MOCKS_DIR)];
  if (
    !rootOnly &&
    kit &&
    served.every((one) => relative(one, story).startsWith(".."))
  ) {
    throw new StageRefusal(
      `SvelteKit serves only ${dir}/src, so a sheet is of a component there; ${relative(top, story)} is outside it.`
    );
  }
  const key = sheetKey(tree.ref.id, dir);
  return {
    key,
    workspace: tree.ref,
    boundary: tree.boundary,
    root,
    dir,
    runs: {
      kind: "sheet",
      design,
      kit,
      runtime,
      toolchain,
    },
    port: sheetPorts(key)[0],
  };
}

/** A sheet's stage's key: its workspace and toolchain root. */
const sheetKey = (workspace: string, dir: string) => `${workspace}:${dir}`;

/** The ports a sheet's stage of key `key` serves on, its key's own first ({@link stagePorts}). */
const sheetPorts = (key: string): readonly [number, ...number[]] =>
  stagePorts(createHash("sha256").update(key).digest().readUInt32BE(0));

/** A preview server's key: its workspace and port, one server per port. */
const serveKey = (workspace: string, port: number) => `${workspace}@${port}`;

/**
 * The stage a preview's server runs as: `cwd` a folder inside its tree's
 * folder (a workspace's clone, a place's stage clone at the place's
 * folder), the command one bounded line; refused with why otherwise.
 */
function servedFor(tree: Tree, serve: ServeSpec): ServedPlace {
  const workspace = tree.ref;
  const command = serve.command.trim();
  if (command.length === 0) {
    throw new StageRefusal(
      `serve.command is the shell command that starts the server, like "bun run dev --port ${serve.port}".`
    );
  }
  const root = resolve(tree.folder, serve.cwd || ".");
  const inside = relative(tree.folder, root);
  if (inside.startsWith("..") || isAbsolute(inside)) {
    throw new StageRefusal(
      `serve.cwd ${serve.cwd} is outside ${workspace.path}: it is a folder inside it, from there.`
    );
  }
  if (!existsSync(root)) {
    throw new StageRefusal(
      `serve.cwd ${inside || "."} isn't a folder in ${workspace.path}.`
    );
  }
  return {
    key: serveKey(workspace.id, serve.port),
    workspace,
    boundary: tree.boundary,
    root,
    dir: inside || ".",
    runs: { kind: "serve", command },
    port: serve.port,
    ports: tree.ports,
  };
}

/** The bridge into the workspace's network the daemon's own looks at a stage go through. */
// @limit measured: 12 hex characters are 48 bits of SHA-256; the stages one machine holds, so two collide after about 2^24 names
const bridgeName = (stage: Stage) =>
  `stage-${createHash("sha256").update(stage.key).digest("hex").slice(0, 12)}`;

/**
 * A stage's request that got no answer at all: its connection refused, or
 * cut before its answer was whole (Bun's fetch: "ECONNRESET: The socket
 * connection was closed unexpectedly"). Its message names the address it
 * went to (`at`), the way there, and the connection's own error (`words`).
 */
class StageUnanswered extends Schema.TaggedError<StageUnanswered>()(
  "StageUnanswered",
  { what: Schema.String, at: Schema.String, words: Schema.String }
) {
  override get message(): string {
    return stageRenderWords.unanswered(this.what, this.at, this.words);
  }
}

/**
 * Calls `alive` each beat a process of `stage`'s own spent CPU time (core
 * `watchCpu`): its executor, and the server it runs in its boundary with
 * all it started (preview-room.ts `stagePids`). A compiling toolchain, a
 * docgen walking every component, is alive while it works.
 */
const watchStage = (
  stage: Stage,
  alive: () => void,
  signal: AbortSignal
): void =>
  watchCpu(
    async () => {
      const executor = stage.child ? spawnedPid(stage.child) : undefined;
      const pids = [
        ...(executor === undefined ? [] : [executor]),
        ...(await stagePids(stage.boundary.id, stage.key)),
      ];
      return new Map(
        await Promise.all(
          pids.map(async (pid) => [pid, (await cpuTimeUsed(pid)) ?? 0] as const)
        )
      );
    },
    alive,
    signal
  );

/**
 * A request to the stage itself, next to it: through the bridge into its
 * boundary's network, or the host's loopback on macOS. `take` reads its
 * answer; a request that got none, or whose answer was cut, fails with
 * {@link StageUnanswered}, `what` naming what it was to do. It waits for as
 * long as the stage shows life (core `boundedWhileLive`): each chunk of its
 * answer, each chunk its process writes, each beat its processes spent CPU
 * time ({@link watchStage}). One quiet for the fleet's quiet spell fails
 * with {@link Unanswered} "timeout"; its process's exit, "dead". It waits
 * for a Vite that is starting its server again, and a read one cut is made
 * again ({@link acrossRestarts}); a write is sent once.
 */
const askStage = <T>(
  stage: Stage,
  ...ask: StageAsk<T>
): Effect.Effect<T, Error | Unanswered> =>
  Effect.acquireUseRelease(
    Effect.sync(() => {
      stage.asked += 1;
    }),
    () => heldAnswer(stage, ...ask),
    () =>
      Effect.sync(() => {
        stage.asked -= 1;
      })
  );

/** What {@link askStage} asks. */
type StageAsk<T> = [
  path: string,
  what: string,
  take: (response: Response, cut: (error: unknown) => never) => Promise<T>,
  body?: object,
];

/** {@link askStage}'s ask itself, of a stage held awake for it. */
const heldAnswer = Effect.fnUntraced(function* <T>(
  stage: Stage,
  ...[path, what, take, body]: StageAsk<T>
): Effect.fn.Return<T, Error | Unanswered> {
  const reached = yield* workspaceReached(
    bridgeName(stage),
    stage.boundary.id,
    stage.port
  );
  const at =
    reached === "host"
      ? stageRenderWords.loopback(stage.port)
      : stageRenderWords.bridged(stage.port, shortId(stage.boundary.id));
  // Its process's exit ends the read, `Gone`; a stage with none yet has no exit to hear.
  const exited = Effect.callback<never, Gone>((resume) => {
    const { child } = stage;
    if (!child) {
      return;
    }
    const exit = () =>
      resume(Effect.fail(new Gone({ what: `the stage at ${at}` })));
    if (child.exitCode !== null || child.signalCode !== null) {
      exit();
      return;
    }
    child.once("exit", exit);
    return Effect.sync(() => child.off("exit", exit));
  });
  const asked = boundedWhileLive((alive) =>
    Effect.raceFirst(
      fromPromise(async (signal) => {
        // An abort is the read's own let-go, which its bound answers.
        const cut = (error: unknown): never => {
          throw signal.aborted
            ? error
            : new StageUnanswered({ what, at, words: causeOf(error) });
        };
        const watching = new AbortController();
        stage.hearers.add(alive);
        watchStage(stage, alive, watching.signal);
        try {
          const { url, via } = serverRequest(reached, stage.port, path);
          const response = await fetchHeard(
            url,
            {
              signal,
              // Never on a kept connection: the host's one thread busy past node's idle limit (a trace of a long page) closes it before it reads what waits on it, 24 of 24 requests cut so, and a write can't be sent again.
              keepalive: false,
              ...(body
                ? {
                    method: "POST",
                    body: JSON.stringify(body),
                    headers: { "content-type": "application/json" },
                  }
                : {}),
              ...via,
            },
            alive
          ).catch(cut);
          return await take(response, cut);
        } finally {
          watching.abort();
          stage.hearers.delete(alive);
        }
      }),
      exited
    )
  );
  return yield* body
    ? Effect.andThen(stage.vite.serving.await, asked)
    : acrossRestarts(stage.vite, asked);
});

/** The refusal in words a stage's failed answer carries (`{ error }`); none when it carries none. */
const refusalIn = (answer: unknown): string | undefined =>
  Predicate.hasProperty(answer, "error") && Predicate.isString(answer.error)
    ? answer.error
    : undefined;

/**
 * The stage's JSON answer to `path`, a refusal in its own words, or that it
 * went quiet or ended before it answered ({@link askStage}).
 */
const answerOf = <T>(
  stage: Stage,
  path: string,
  what: string,
  shape: z.ZodType<T>,
  body?: object
): Effect.Effect<T, Error> =>
  askStage(
    stage,
    path,
    what,
    async (response, cut) => {
      // Its body cut part-way is no answer; a body that is no JSON is the stage's own.
      const answer: unknown = JSON.parse(await response.text().catch(cut));
      if (!response.ok) {
        throw new StageRefusal(
          refusalIn(answer) ??
            `The stage could not ${what} (${response.status}).`
        );
      }
      return shape.parse(answer);
    },
    body
  ).pipe(
    Effect.catchTag("Unanswered", (read) =>
      Effect.fail(
        new Error(
          read.reason === "dead"
            ? stageRenderWords.endedAsked(what)
            : stageRenderWords.stoppedMoving(
                what,
                secondsOf(QUIET_MS),
                secondsOf(read.after)
              )
        )
      )
    )
  );

/** The promise edge of {@link answerOf}, for the stage's exported reads and writes. */
const answered = <T>(
  stage: Stage,
  path: string,
  what: string,
  shape: z.ZodType<T>,
  body?: object
): Promise<T> => runPromise(answerOf(stage, path, what, shape, body));

/** Writes the host into the toolchain root when it is not there as this build has it, git-excluded. */
async function writeHost({
  boundary,
  root,
}: Pick<Stage, "boundary" | "root">): Promise<void> {
  const path = join(relative(boundary.path, root), HOST_DIR);
  try {
    await writeStageHost({ path, root: boundary.path }, HOST_NAME);
  } catch (error) {
    // Left as it is: in a person's own folder such a link may be theirs.
    throw error instanceof NotOwn && error.why === "link"
      ? new StageRefusal(stageBuildWords.hostLinked(path), { cause: error })
      : error;
  }
  await excludeFromCheckout(boundary.path, join(root, ".cawco"));
}

/** Puts a run nobody waits on behind all else, before the line that starts it. */
const LAST_IN_LINE = "renice -n 19 -p $$ >/dev/null\n";

/** The most a run of the stage's host may write: a build names every file it read, and what each story's sheets do to the others. */
const HOST_OUTPUT_LIMIT = 64 * 1024 * 1024;

/**
 * The stage's host run at `place` for one piece of work, `env` saying which,
 * in its boundary and with no server: what it wrote to its stdout, once it
 * ended. In development mode, as a stage is. What it notes on the way goes to
 * the log; one that failed throws its last words.
 */
const hostRun = async (
  place: Omit<StagePlace, "ports"> & { readonly runs: SheetRuns },
  env: Record<string, string>,
  args: string[],
  { before = "", heavy }: { before?: string; heavy?: string } = {}
): Promise<string> => {
  await writeHost(place);
  const [command, own] = hostCommand({ ...place, port: 0 }, place.runs);
  const exported = Object.entries({
    ...own,
    ...env,
    NODE_ENV: "development",
  }).map(([name, value]) => `export ${name}=${shellQuote(value)}\n`);
  const { exitCode, stderr, stdout } = await runHubCommand(
    place.root,
    `${before}${exported.join("")}${command} ${args.map(shellQuote).join(" ")}`,
    null,
    place.boundary,
    { heavy, outputLimit: HOST_OUTPUT_LIMIT }
  );
  if (exitCode !== 0) {
    throw new Error(
      `${sheetWords.toolchains[place.runs.toolchain]} ended (exit code ${exitCode}): ${lastLines(stderr.split("\n").filter(Boolean), 3, " ")}`
    );
  }
  for (const line of stdout.split("\n")) {
    const word = hostWord(line);
    if (word?.cawco === "note") {
      console.warn(
        `[stage] ${shortId(place.workspace.id)} ${place.dir}: ${word.message}`
      );
    }
  }
  return stdout;
};

/** What a project's designs compiled say last (stage-host host.ts `makeCompiles`), after whatever its own plugins print. */
const CompilesAnswerSchema = z.object({ reads: z.array(z.string()) });

/**
 * The components a project's designs reach compiled for every workspace of
 * it (made-store.ts): in the clone the agent cut for that, each toolchain
 * root's states files by its own Vite, with nothing served (stage-host
 * host.ts `makeCompiles`). Only Svelte's compiles are kept, so a root without
 * it is passed over. Answers the files their configs are made of, from the
 * clone's root.
 */
const compileDesigns: CompileDesigns = async (ref, states, out) => {
  const tree = { ref, boundary: ref, folder: ref.path };
  const roots = Map.groupBy(states, (file) =>
    upFrom(dirname(join(ref.path, file)), ref.path).find(toolchainAt)
  );
  const reads: string[] = [];
  for (const [root, files] of roots) {
    if (!(
      root && frameworksOf(dependencyNames(root, ref.path)).includes("svelte")
    )) {
      continue;
    }
    const first = join(ref.path, files[0] ?? "");
    await installProject(
      { boundary: ref, from: root, shownAs: root, design: false },
      true
    );
    const said = await hostRun(
      hostPlaceOf(tree, first),
      { CAWCO_STAGE_COMPILES: "1", [MADE_OUT_ENV]: out },
      files.map((file) => relative(root, join(ref.path, file))),
      { before: LAST_IN_LINE, heavy: `compiling the designs of ${root}` }
    );
    const last = said.trimEnd().split("\n").at(-1) ?? "";
    const made = CompilesAnswerSchema.parse(JSON.parse(last));
    reads.push(...made.reads.map((file) => relative(ref.path, file)));
  }
  return reads;
};

/**
 * Ends a stage's life ({@link Stage.life}): its scope closed, which ends
 * its start under way, its health look, its mirror, its readers and its
 * process group together, the group by {@link endGroup}. Its process is no
 * longer its own from here, so nothing it says or does after reaches the
 * stage.
 */
function kill(stage: Stage): void {
  const { life } = stage;
  stage.life = undefined;
  stage.child = undefined;
  stage.vite.serving.openUnsafe();
  if (life) {
    runFork(Scope.close(life, Exit.void));
  }
}

/**
 * A stage's process group ended: TERM to its executor, which hands it to
 * the command inside the boundary; KILL after {@link KILL_GRACE_MS}. The
 * KILL is a synchronous step on a timer of its own, unref'd: it outlives
 * the life whose close sent the TERM, and keeps no daemon from exiting.
 */
function endGroup(stage: Stage, child: ChildProcess): void {
  const leader = spawnedPid(child);
  // A spawn that made no process: nothing to signal.
  if (leader === undefined) {
    return;
  }
  signalGroup(leader, "SIGTERM");
  setTimeout(() => killLeft(stage, leader), KILL_GRACE_MS).unref();
}

/** The KILL after a stopped stage's grace, to whatever of its group is left; a refusal is said, and nothing is sent. */
function killLeft(stage: Stage, leader: Pid): void {
  try {
    signalGroup(leader, "SIGKILL");
  } catch (error) {
    console.warn(
      `[stage] ${stage.workspace.id} ${stage.root}: what is left of its group was not killed: ${error instanceof Error ? error.message : String(error)}`
    );
  }
}

/**
 * A new life for `stage` ({@link Stage.life}), the one before it ended,
 * and `work` run in it: settles once `work` does; rejects with why when it
 * fails, or when the life was ended first ({@link kill}). Its readers close
 * with it.
 */
function begin(
  stage: Stage,
  work: (life: Scope.Scope) => Effect.Effect<void, Error>
): Promise<void> {
  kill(stage);
  const life = runSync(Scope.make());
  stage.life = life;
  runSync(
    Scope.addFinalizer(
      life,
      Effect.sync(() => closeReaders(stage.key))
    )
  );
  const run = runSync(Effect.forkIn(work(life), life));
  // The promise edge of a stage's start: `ready`, which wake awaits.
  const ready = runPromise(
    Fiber.await(run).pipe(
      Effect.flatMap((exit) =>
        Exit.isFailure(exit) && Cause.hasInterruptsOnly(exit.cause)
          ? Effect.fail(new Error(stage.message ?? "The stage stopped."))
          : exit
      )
    )
  );
  ready.catch(() => undefined);
  return ready;
}

/** The stage ended, or stopped answering, on its own after it served: started again after its restart series's next wait, or in `error` once the series gives up. */
function crashed(stage: Stage, why: string): void {
  kill(stage);
  stage.restarts ??= runSync(Schedule.toStep(backoffSchedule(RESTARTS)));
  const series = stage.restarts;
  const next = runSync(
    series(Date.now(), undefined).pipe(
      Effect.map(([tries, wait]) => ({ tries, wait })),
      Pull.catchDone(() => Effect.succeed(undefined))
    )
  );
  if (!next) {
    stage.restarts = undefined;
    inError(stage, why);
    return;
  }
  console.warn(
    `[stage] ${stage.key}: ${why}; starting it again in ${Math.round(Duration.toMillis(next.wait) / 1000)}s (${next.tries.tries} of ${STAGE_RESTARTS})`
  );
  stage.status = "starting";
  stage.message = why;
  tell(stage);
  stage.ready = begin(stage, (life) =>
    Effect.sleep(next.wait).pipe(Effect.andThen(starting(stage, life)))
  );
}

/**
 * Whether a preview's server is up: something listens on its port
 * (preview-bridge.ts `portServed`). No request reaches the app: asking it
 * for `/` had the dashboard's dev server render its home page at every look,
 * and a look that waited a fixed time on a busy server killed a working one
 * as a crash.
 */
const listens = (stage: Stage): Promise<boolean> =>
  portServed(stage.boundary.id, stage.port);

/**
 * Whether the stage serves: a sheet's host answers {@link HEALTH_PATH} with
 * 200, waited on while it shows life ({@link askStage}); a preview's server
 * listens on its port ({@link listens}: its network's own tables, or a
 * connect the kernel answers at once), however long its pages take.
 * Answered false when nothing listens or the host answered otherwise;
 * unanswered when the host went quiet a spell or ended.
 */
const healthy = (stage: Stage): Effect.Effect<Bounded<boolean>> =>
  (stage.runs.kind === "serve"
    ? fromPromise(() => listens(stage))
    : askStage(stage, HEALTH_PATH, "answer its health", async (response) => {
        await response.body?.cancel();
        return response.ok;
      })
  ).pipe(
    Effect.map((value): Bounded<boolean> => ({ kind: "answered", value })),
    Effect.catch((error) =>
      Effect.succeed<Bounded<boolean>>(
        error instanceof Unanswered
          ? { kind: "unanswered", after: error.after, reason: error.reason }
          : { kind: "answered", value: false }
      )
    )
  );

/**
 * How long a stage runs with no viewer and no use before it sleeps: core's
 * {@link STAGE_IDLE_MS}, unless a probe's scratch fleet names a shorter one
 * in `CAWCO_STAGE_IDLE_MS` (session-sheet watches a stage clone retire once
 * its stage sleeps). Read once, as the daemon starts.
 */
const IDLE_MS = process.env.CAWCO_STAGE_IDLE_MS
  ? Number(process.env.CAWCO_STAGE_IDLE_MS)
  : STAGE_IDLE_MS;

/** What a live stage's health look found: a crash, or a whole look's time live. */
function looked(stage: Stage, look: Bounded<boolean>): void {
  switch (look.kind) {
    case "answered":
      if (look.value) {
        // A whole look's time live: its next crash starts its restarts afresh.
        stage.restarts = undefined;
      } else {
        crashed(
          stage,
          stage.runs.kind === "sheet"
            ? `it stopped answering ${HEALTH_PATH}`
            : `nothing listens on port ${stage.port} any more`
        );
      }
      break;
    case "unanswered":
      // A sheet's host that went quiet a spell, no answer, no output and no
      // CPU time spent, is the crash it watches for, said as silence.
      if (stage.runs.kind === "sheet") {
        crashed(
          stage,
          stageRenderWords.healthQuiet(HEALTH_PATH, secondsOf(QUIET_MS))
        );
      }
      break;
    default:
      unhandled("read", look);
  }
}

/** One health look of a live stage: its sleep when idle, its lockfile's look, then its health ({@link looked}). */
const healthLook = Effect.fnUntraced(function* (stage: Stage) {
  if (stage.status !== "live") {
    return;
  }
  if (!inUse(stage) && Date.now() - stage.lastUse > IDLE_MS) {
    sleep(stage);
    return;
  }
  // A canvas no read has asked for in the stage's idle time is no longer in use: its kept reader closes.
  idleReaders(stage.key, IDLE_MS);
  // A lockfile that could not be read is said, and the health look goes on.
  const moved = yield* fromPromise(() => depsMoved(stage)).pipe(
    Effect.catch((error) =>
      Effect.logWarning(
        `[stage] ${stage.key}: its lockfile was not looked at: ${error.message}`
      ).pipe(Effect.as(false))
    )
  );
  if (moved) {
    if (stage.status === "live") {
      startAgain(stage, REINSTALLING);
    }
    return;
  }
  looked(stage, yield* healthy(stage));
});

/**
 * Its health look, its lockfile's look and its sleep, every
 * {@link STAGE_HEALTH_MS} while it is live: the first a whole spell after
 * it began to serve, each next one a spell after the one before ended. It
 * runs in the stage's life, which ends it.
 */
const watch = (stage: Stage): Effect.Effect<void> =>
  Effect.sleep(Duration.millis(STAGE_HEALTH_MS)).pipe(
    Effect.andThen(
      Effect.repeat(
        healthLook(stage),
        Schedule.spaced(Duration.millis(STAGE_HEALTH_MS))
      )
    ),
    Effect.asVoid
  );

/**
 * A live stage ended, then started again ({@link starting}), `why` its status's
 * message meanwhile: its project moved past its install (a fast-forward or a
 * rebase brought a new lockfile), and the start installs first, so it never
 * serves on the dependencies it had; or its boundary was handed over
 * ({@link moveStages}), and the start runs it in the boundary that runs now.
 */
function startAgain(stage: Stage, why: string): void {
  kill(stage);
  stage.status = "starting";
  stage.restarts = undefined;
  stage.message = why;
  tell(stage);
  stage.ready = begin(stage, (life) => starting(stage, life));
}

/** {@link startAgain}'s message for a stage whose project moved past its install ({@link depsMoved}). */
const REINSTALLING =
  "its dependencies changed: installing, then starting it again";

/**
 * The stages whose executor is among `executors`, each a server of a
 * boundary generation that is no longer current (boundary/servers.ts
 * `moveServers`): each live one started again ({@link startAgain}), at its
 * port, in the generation its boundary runs now (its executor enters the
 * current one), and ended in the older one, which then closes once nothing
 * else runs in it. One still starting finishes first, and is moved at a
 * later look. Answers how many stages they are.
 */
export function moveStages(executors: readonly number[]): number {
  const leaving = new Set(executors);
  let found = 0;
  for (const stage of stages.values()) {
    const executor = stage.child ? spawnedPid(stage.child) : undefined;
    if (executor === undefined || !leaving.has(executor)) {
      continue;
    }
    found += 1;
    if (stage.status === "live") {
      console.info(
        `[stage] ${stage.key}: its boundary was handed over, so it starts again there`
      );
      startAgain(
        stage,
        "its boundary was handed over: starting it again there"
      );
    }
  }
  return found;
}

/** The bridge into a stopped stage's network closed, let go: a close that fails is said, and the next look at the stage opens its own. */
function bridgeLetGo(stage: Stage): void {
  letGo(
    "stage bridge close",
    bridgeClosed(bridgeName(stage)).pipe(
      Effect.catch((error) =>
        Effect.logWarning(
          `[stage] ${stage.key}: its bridge was not closed: ${error.message}`
        )
      )
    )
  );
}

/** Asleep: stopped for want of a viewer, started again on the next use. */
function sleep(stage: Stage): void {
  kill(stage);
  bridgeLetGo(stage);
  stage.status = "asleep";
  stage.slept = true;
  stage.ready = undefined;
  stage.errors = [];
  tell(stage);
}

/** One of the host's words (stage-host/host.ts `say`); null for a line of anyone else's (a config's own console.log). */
const HostWordSchema = z.object({
  cawco: z.string(),
  errors: z.array(StageErrorSchema).optional(),
  files: z.array(z.string()).optional(),
  message: z.string().optional(),
  modules: z.number().optional(),
  ms: z.number().optional(),
  restartsOn: z.array(z.string()).optional(),
});
type HostWord = z.infer<typeof HostWordSchema>;
const hostWord = (line: string): HostWord | null => {
  try {
    const word = HostWordSchema.safeParse(JSON.parse(line));
    return word.success ? word.data : null;
  } catch {
    return null;
  }
};

/**
 * A place's stage (a sheet's, or a preview's server the person and its author
 * are served), while it is live: its clone kept in step with its checkout
 * on each change a watch of the checkout hears (stage-clone.ts
 * `followCheckout`), so the session's edits reach the stage's watcher and an
 * open sheet or page redraws. Ended with the life it is opened in.
 */
const mirrorWhileLive = (
  stage: Stage
): Effect.Effect<void, never, Scope.Scope> =>
  workspaceIdKind(stage.workspace.id) === "place"
    ? Effect.acquireRelease(
        Effect.sync(() => followCheckout(stage.workspace)),
        (unfollow) => Effect.sync(unfollow)
      ).pipe(Effect.asVoid)
    : Effect.void;

/** It serves: `live`, its health look and its mirror started in its life, the hub told. */
const up = Effect.fnUntraced(function* (stage: Stage, life: Scope.Scope) {
  stage.status = "live";
  stage.message = undefined;
  stage.lastUse = Date.now();
  yield* Effect.forkIn(watch(stage), life);
  yield* Scope.provide(mirrorWhileLive(stage), life);
  tell(stage);
});

/** What the host said, kept and told to the hub; whether it said it serves. */
const heard = (stage: Stage, word: HostWord): boolean => {
  if (word.cawco === "ready") {
    stage.restartsOn = word.restartsOn ?? [];
    return true;
  }
  if (word.cawco === "restarting") {
    stage.vite.begun += 1;
    stage.vite.serving.closeUnsafe();
    dropReaders(stage.key);
  }
  if (word.cawco === "restarted") {
    stage.vite.serving.openUnsafe();
  }
  if (word.cawco === "errors") {
    stage.errors = word.errors ?? [];
    tell(stage);
  }
  // It is live as its server listens, and its first page is answered only once its graph is compiled: the time between is said.
  if (word.cawco === "compiling" || word.cawco === "compiled") {
    const page = `the page of ${(word.files ?? []).join(", ")}`;
    console.info(
      word.cawco === "compiling"
        ? `[stage] ${shortId(stage.workspace.id)} ${stage.dir}: compiling ${page}; it is answered once that is done`
        : `[stage] ${shortId(stage.workspace.id)} ${stage.dir}: compiled ${page}, ${word.modules} modules, in ${((word.ms ?? 0) / 1000).toFixed(1)} s`
    );
  }
  return false;
};

/** A process a stage runs: the command the executor runs, and its environment past the boundary's. */
type Spawn = [command: string, env: Record<string, string>];

/** The stage host's command and environment ({@link Spawn}), for a toolchain root. */
const hostCommand = (
  { dir, port, root }: HostPlace,
  runs: SheetRuns
): Spawn => [
  `exec ${shellQuote(runs.runtime)} ${HOST_FILE}`,
  {
    CAWCO_STAGE: "1",
    CAWCO_STAGE_PORT: String(port),
    // Read as it starts: an install may have brought another.
    CAWCO_STAGE_FRAMEWORKS: frameworksOf(
      dependencyNames(root, resolve(root, relative(dir, ".")))
    ).join(","),
    CAWCO_STAGE_DESIGN: runs.design ? "1" : "0",
    CAWCO_STAGE_KIT: runs.kit ? "1" : "0",
    CAWCO_STAGE_TOOLCHAIN: runs.toolchain,
  },
];

/** A preview's server's command and environment ({@link Spawn}): its launch (preview-stamp.ts: CawCo's start of its toolchain, or its own command) with `PORT`. */
const serveCommand = (launch: PreviewLaunch, port: number): Spawn => [
  serveScript(launch.command),
  { ...launch.env, PORT: String(port) },
];

/** Whether the stage's port is free within `waitMs`, asked every {@link LET_GO_POLL_MS}: a server an earlier daemon left lets go of it at its next beat. Something that holds the port and does not answer holds it. */
const portLetGo = (stage: Stage, waitMs: number): Effect.Effect<boolean> =>
  lookUntil(
    {
      every: Duration.millis(LET_GO_POLL_MS),
      deadlineMs: waitMs,
      until: (look: Bounded<boolean>) =>
        look.kind === "answered" && !look.value,
    },
    healthy(stage)
  ).pipe(Effect.map((poll) => poll.kind === "found"));

/** Whether another stage of this daemon serves on `port`, or is starting on it: on macOS, and inside another boundary, every boundary shares one network. */
const stageOn = (port: number, but: Stage): boolean =>
  [...stages.values()].some(
    (stage) =>
      stage !== but &&
      stage.port === port &&
      stage.status !== "asleep" &&
      stage.status !== "error"
  );

/**
 * A sheet's stage put on the first of its ports ({@link sheetPorts}) that
 * nothing else holds; whether one was. The host a failed health look ended
 * (`crashed` → `kill`: its executor's TERM has the boundary's runner TERM the
 * host's group, then KILL it 4 s on, boundary/runner.ts `runnerText`
 * `cancel`) lets go of its port first: a replacement started beside it was
 * refused it until its restarts were spent. What still holds a port after
 * that is another program's (cloudflared's metrics listener takes 20241 on
 * the host's loopback, which a Mac's boundaries share), and stays its own.
 */
const freePort = Effect.fnUntraced(function* (
  stage: Stage
): Effect.fn.Return<boolean, Error> {
  yield* portLetGo(stage, HOST_LET_GO_MS);
  for (const port of sheetPorts(stage.key)) {
    if (stageOn(port, stage)) {
      continue;
    }
    // Said before it is looked at, so a stage starting beside this one passes over it.
    stage.port = port;
    if (!(yield* fromPromise(() => listens(stage)))) {
      return true;
    }
  }
  return false;
});

/** The stage in `error` with why, started again only when someone asks for it ({@link wake}); the hub told. */
function inError(stage: Stage, why: string): void {
  stage.status = "error";
  stage.message = why;
  stage.ready = undefined;
  tell(stage);
}

/**
 * A start that never served (its host said `fatal`, ended, or didn't answer
 * in time): ended, and in `error` with why. It is not started again on its
 * own, since the same start fails the same way (a config that doesn't load,
 * a plugin throwing in `configureServer`, a missing package); the next use
 * starts it ({@link wake}).
 */
function failedStart(stage: Stage, why: string): void {
  kill(stage);
  inError(stage, why);
}

/** A start found its port held, or its install failed: in `error` with why, the hub told, and the start fails with a {@link StageRefusal}. */
const refusedStart = (stage: Stage, why: string): Effect.Effect<never, Error> =>
  Effect.suspend(() => {
    inError(stage, why);
    return Effect.fail(new StageRefusal(why));
  });

/** A server's start until its port listens, asked one look at a time, each {@link SERVE_POLL_MS} after the last; its life's end or its start's deadline ends it first. */
const servesBy = (stage: Stage): Effect.Effect<void> =>
  lookUntil(
    {
      every: Duration.millis(SERVE_POLL_MS),
      until: (look: Bounded<boolean>) => look.kind === "answered" && look.value,
    },
    healthy(stage)
  ).pipe(Effect.asVoid);

/** Whether a stage holds, or is about to hold, its memory: live, or on its way there. */
const holdsMemory = (stage: Stage): boolean =>
  stage.status === "live" ||
  stage.status === "starting" ||
  stage.status === "waking";
/**
 * Memory of stages put to sleep a moment ago that the free figure may not
 * count yet: each until its kill's grace ({@link KILL_GRACE_MS}) and as long
 * again have passed.
 */
let freeing: { bytes: number; until: number }[] = [];

/** How often the live previews are measured ({@link measure}) while any is live. Ours: a minute keeps a figure fresh at one read of the process table. */
const MEASURE_MS = 60_000;

/** The live previews measured ({@link keepMeasuring}), while any is live. */
let measuring = false;

/** The live stages measured once (preview-room.ts `measure`); whether any was live, a failure said. */
const measureLive = Effect.suspend(() => {
  const live = [...stages.values()].filter((stage) => stage.status === "live");
  if (live.length === 0) {
    return Effect.succeed(false);
  }
  return fromPromise(() =>
    measure(
      live.map((stage) => ({
        boundary: stage.boundary.id,
        key: stage.key,
        kind: stage.runs.kind,
      }))
    )
  ).pipe(
    Effect.catch((error) =>
      Effect.logWarning(
        `[stage] the live previews' memory was not measured: ${error.message}`
      )
    ),
    Effect.as(true)
  );
});

/** Measures every live stage each {@link MEASURE_MS}, the first a whole spell from now, until a look finds none live. */
function keepMeasuring(): void {
  if (measuring) {
    return;
  }
  measuring = true;
  runFork(
    Effect.sleep(Duration.millis(MEASURE_MS)).pipe(
      Effect.andThen(
        Effect.repeat(measureLive, {
          schedule: Schedule.spaced(Duration.millis(MEASURE_MS)),
          while: (anyLive) => anyLive,
        })
      ),
      Effect.ensuring(
        Effect.sync(() => {
          measuring = false;
        })
      )
    )
  );
}

/**
 * Room for `stage` to start: while the machine's free memory, less what
 * `stage` is expected to take (preview-room.ts `expectedBytes`), would fall
 * under its margin (`marginOf`), or {@link MAX_LIVE} others are live, the
 * live stage not {@link inUse}, looked at least recently (`lookedAt`), is put
 * to sleep ({@link sleep}), one line each, saying which of the two it was for.
 * A start is never refused: when nothing is left to put to sleep it starts
 * anyway, said.
 */
function roomFor(stage: Stage): void {
  weigh(stage);
  keepMeasuring();
}

/** A preview in a log line: its kind and key, the mark its processes carry (`CAWCO_STAGE_SERVER`). */
const previewName = (stage: Stage): string =>
  `${stage.runs.kind === "sheet" ? "stage" : "server"} ${stage.key}`;

/**
 * Whether a stage has someone: a viewer, whose page would reconnect and wake
 * it again at once, or one who waits on its answer, which its end cuts. On
 * 2026-12-26 twenty stages, each started for a design's build, put one
 * another to sleep in the middle of it, and eight sessions' designs were said
 * not to build.
 */
const inUse = (stage: Stage): boolean => stage.viewers > 0 || stage.asked > 0;

/** {@link roomFor}'s one weighing. */
function weigh(stage: Stage): void {
  let memory: MemoryNow | undefined;
  try {
    memory = memoryNow();
  } catch (error) {
    console.warn(
      `[stage] ${stage.key}: free memory was not read, so only the count of live previews is kept: ${error instanceof Error ? error.message : String(error)}`
    );
  }
  const now = Date.now();
  freeing = freeing.filter((one) => one.until > now);
  const others = [...stages.values()].filter(
    (one) => one !== stage && holdsMemory(one)
  );
  const cost = expectedBytes(stage.key, stage.runs.kind);
  // A stage on its way up has not grown into what it will take yet.
  const coming = others
    .filter((one) => one.status !== "live")
    .reduce((sum, one) => sum + expectedBytes(one.key, one.runs.kind), 0);
  let free = memory
    ? memory.free + freeing.reduce((sum, one) => sum + one.bytes, 0) - coming
    : Number.POSITIVE_INFINITY;
  const margin = memory ? marginOf(memory.total) : 0;
  let live = others.length;
  const short = () => free - cost < margin || live >= MAX_LIVE;
  const sleepers = others
    .filter((one) => one.status === "live" && !inUse(one))
    .sort((a, b) => a.lookedAt - b.lookedAt);
  for (const one of sleepers) {
    if (!short()) {
      return;
    }
    const bytes = lastBytes(one.key) ?? expectedBytes(one.key, one.runs.kind);
    const why =
      live >= MAX_LIVE
        ? `${live} are live and at most ${MAX_LIVE} stay so`
        : "memory is short";
    console.info(
      `[stage] ${previewName(one)} put to sleep for ${previewName(stage)}, as ${why}: it took ${bytesWords(bytes)}, ${memory ? `${bytesWords(free)} free (${memory.source}) of ${bytesWords(memory.total)}, ${bytesWords(margin)} kept free` : "free memory unread"}, ${live} live`
    );
    sleep(one);
    freeing.push({ bytes, until: now + 2 * KILL_GRACE_MS });
    free += bytes;
    live -= 1;
  }
  if (short()) {
    console.warn(
      `[stage] ${previewName(stage)} starts with no live preview left to put to sleep: ${bytesWords(cost)} expected, ${memory ? `${bytesWords(free)} free (${memory.source}), ${bytesWords(margin)} kept free` : "free memory unread"}, ${live} live, ${others.filter(inUse).length} of them in use`
    );
  }
}

/**
 * A stage's process, spawned in its boundary and held by the scope it is
 * opened in (the stage's life): kept as the stage's own while it lasts, its
 * process group ended as the scope closes ({@link endGroup}).
 */
const spawned = (
  stage: Stage,
  exec: string,
  [command, env]: Spawn
): Effect.Effect<ChildProcess, never, Scope.Scope> =>
  Effect.acquireRelease(
    Effect.sync(() => {
      stage.startedAt = Date.now();
      const child = spawn(exec, [command], {
        cwd: stage.root,
        detached: true,
        // The executor enters the boundary in `$PWD`. Its mark goes with it to
        // everything the server starts in there: what of the boundary's work is
        // this server's, which moves with a handover (boundary/servers.ts
        // `serversIn`).
        env: {
          ...hostEnvironment(),
          PWD: stage.root,
          ...env,
          [CAWCO_ENV.stageServer]: stage.key,
        },
        stdio: ["ignore", "pipe", "pipe"],
      });
      stage.child = child;
      // The agent's own, as its landing's commands are: a session's sweep of
      // the workspace (an interrupt, a stop, its items' end) leaves it serving
      // (boundary/work.ts `agentServerStarted`). On Linux its environment names no
      // session; on the Mac, where the sweep reads the workspace's whole work,
      // only this mark spares it. It is the agent's until the process ends.
      const executor = spawnedPid(child);
      if (executor !== undefined) {
        const release = agentServerStarted(stage.boundary.id, executor);
        child.once("exit", release);
        child.once("error", release);
      }
      return child;
    }),
    (child) => Effect.sync(() => endGroup(stage, child))
  );

/** What a stage's process says while its life lasts: that it serves (a sheet's host's `ready`), and why it ended, once it has. */
interface Said {
  /** Why it ended: its host's `fatal`, its last words, or its status. */
  readonly ended: Deferred.Deferred<string>;
  /** Its host said `ready`. */
  readonly ready: Deferred.Deferred<void>;
}

/**
 * The stage's process heard while the scope it is opened in lasts: its
 * words kept to say why it ended, its host's words read ({@link heard}),
 * its end. Its listeners come off as the scope closes, so a process the
 * stage let go of (a restart, a sleep, a stop) is no longer heard: its end
 * is no crash of the one that replaced it.
 */
const hearing = (
  stage: Stage,
  child: ChildProcess
): Effect.Effect<Said, never, Scope.Scope> =>
  Effect.acquireRelease(
    Effect.sync(() => {
      const said: Said = {
        ended: Deferred.makeUnsafe<string>(),
        ready: Deferred.makeUnsafe<void>(),
      };
      const tail = newTail();
      let fatal: string | undefined;
      const keep = (chunk: Buffer) => {
        writeTail(tail, chunk.toString("utf8"), OUTPUT_TAIL_KEPT);
      };
      let partial = "";
      // A server says nothing CawCo reads: its words are kept to say why it
      // ended, and it serves once its port listens.
      const out =
        stage.runs.kind === "serve"
          ? keep
          : (chunk: Buffer) => {
              const lines = (partial + chunk.toString("utf8")).split("\n");
              partial = lines.pop() ?? "";
              for (const line of lines) {
                const word = hostWord(line);
                if (word?.cawco === "fatal") {
                  fatal = word.message;
                } else if (word && heard(stage, word)) {
                  Deferred.doneUnsafe(said.ready, Effect.void);
                }
              }
            };
      const failed = (error: Error) => {
        Deferred.doneUnsafe(said.ended, Effect.succeed(error.message));
      };
      const exited = (code: number | null, ended: NodeJS.Signals | null) => {
        const why =
          fatal ??
          (cutShort(
            lastLines(
              saidTail(tail)
                .split("\n")
                .filter((line) => line.trim()),
              3,
              " "
            ),
            400
          ) ||
            `it ended (${ended ?? `status ${code}`})`);
        Deferred.doneUnsafe(said.ended, Effect.succeed(why));
      };
      // Each chunk it writes is a sign of its life to the reads of it in flight.
      const heardFrom = () => {
        for (const hear of stage.hearers) {
          hear();
        }
      };
      child.stderr?.on("data", keep);
      child.stdout?.on("data", out);
      child.stderr?.on("data", heardFrom);
      child.stdout?.on("data", heardFrom);
      child.on("error", failed);
      child.on("exit", exited);
      return {
        said,
        off: () => {
          child.stderr?.off("data", keep);
          child.stdout?.off("data", out);
          child.stderr?.off("data", heardFrom);
          child.stdout?.off("data", heardFrom);
          child.off("error", failed);
          child.off("exit", exited);
        },
      };
    }),
    ({ off }) => Effect.sync(off)
  ).pipe(Effect.map(({ said }) => said));

/**
 * Starts the stage in its life ({@link begin}): its project installed, its
 * port free, its process spawned; done once it serves (the host says so,
 * or a server's port listens), failed with why it did not. A server whose
 * port already listens is never started: something else serves it. Once it
 * serves, its end is a crash ({@link crashed}); before, a failed start
 * ({@link failedStart}).
 */
const starting = Effect.fnUntraced(function* (
  stage: Stage,
  life: Scope.Scope
): Effect.fn.Return<void, Error> {
  // Every stage starts on its project as its lockfile names it: one whose
  // workspace was fast-forwarded past its install served a 500 on every
  // page (2026-10-29). A place's starts on its checkout as it is now: one
  // woken after its sleep has missed every edit since, and its clone may
  // have retired meanwhile (stage-clone.ts), which this cuts again. An
  // install that fails is the stage's error, in the installer's words.
  const installSaid = yield* fromPromise(async () => {
    // A machine that can't make its workspace says so before anything of it
    // is made, in words that name the preview.
    await refuseShortOfWorkspace("preview", "walls");
    const said = await installFor(stage);
    // Read before its process starts: one that lands after is another, and the stage starts again on it.
    stage.installedOn = await installStanding(projectOf(stage));
    return said;
  }).pipe(Effect.catch((error) => refusedStart(stage, error.message)));
  // Before its port is looked for: which network that is in, the boundary's
  // own or the loopback it shares (macOS, or inside another boundary), is told
  // only while it runs, and a port another program holds there read as free.
  const boundary = yield* fromPromise(() => ensureBoundary(stage.boundary));
  if (stage.runs.kind === "sheet") {
    // What this one compiles for itself, the next workspace finds made; a tune-only one compiles nothing.
    if (stage.runs.toolchain !== "tune") {
      wantMade(stage.boundary.id, compileDesigns);
    }
    yield* fromPromise(() => writeHost(stage));
    if (!(yield* freePort(stage))) {
      return yield* refusedStart(
        stage,
        `every port from ${STAGE_PORTS.first} to ${STAGE_PORTS.last} in this workspace is held by another program, so its host wasn't started. Stop one, then show the canvas again.`
      );
    }
  } else if (!(yield* portLetGo(stage, SERVE_LET_GO_MS))) {
    return yield* refusedStart(
      stage,
      `port ${stage.port} in this workspace is already in use, so something else serves it and \`${stage.runs.command}\` wasn't started. Stop that server, or serve on another port.`
    );
  }
  // A preview's launch (preview-stamp.ts): CawCo's start of its toolchain
  // with Tune's stamp, or its own command, with why. One CawCo can't write
  // is the start's error, never a preview started some other way.
  let command: Spawn;
  const { runs } = stage;
  if (runs.kind === "serve") {
    const launch = yield* fromPromise(() =>
      previewLaunch({
        boundary: stage.boundary.id,
        command: runs.command,
        dir: stage.root,
        port: stage.port,
        stampRoot: servedRoot(stage).root,
      })
    ).pipe(Effect.catch((error) => refusedStart(stage, error.message)));
    stage.start = launch.start;
    stage.unstamped = launch.unstamped ?? null;
    console.info(`[stage] ${previewName(stage)}: ${launch.start.words}`);
    command = serveCommand(launch, stage.port);
  } else {
    const [host, env] = hostCommand(stage, runs);
    command = [host, { ...HOST_RUNTIME_ENV, ...env }];
  }
  roomFor(stage);
  const child = yield* Scope.provide(
    spawned(stage, boundary.exec, command),
    life
  );
  const said = yield* Scope.provide(hearing(stage, child), life);
  const ended = Deferred.await(said.ended);
  const serves =
    stage.runs.kind === "serve" ? servesBy(stage) : Deferred.await(said.ready);
  // Why it did not serve: it ended first, or no answer in time; none once it serves.
  const unserved = yield* boundedRead(
    STAGE_READY_MS,
    Effect.raceFirst(Effect.as(serves, undefined), ended)
  ).pipe(
    Effect.catchTag("Unanswered", () =>
      Effect.succeed(
        `${stage.runs.kind === "sheet" ? sheetWords.toolchains[stage.runs.toolchain] : `port ${stage.port}`} didn't answer within ${STAGE_READY_MS / 1000}s`
      )
    )
  );
  if (unserved !== undefined) {
    const why = installSaid ? `${installSaid}\n${unserved}` : unserved;
    failedStart(stage, why);
    return yield* Effect.fail(new Error(why));
  }
  yield* up(stage, life);
  // Only a stage that served and then ended is started again; one that never served fails the same way again.
  yield* Effect.forkIn(
    ended.pipe(Effect.flatMap((why) => Effect.sync(() => crashed(stage, why)))),
    life
  );
});

/** The stage at `found`'s toolchain root, kept from before or made now; started or woken by `by`, and waited on. */
async function stageAtRoot(found: StagePlace, by: string): Promise<Stage> {
  let stage = stages.get(found.key);
  if (!stage) {
    if (workspaceIdKind(found.workspace.id) === "place") {
      await keepPlace(found.workspace);
    }
    stage = newStage(found);
  }
  await wake(stage, by);
  return stage;
}

/** The stage of toolchain root `root` (absolute, in `tree`), its project installed first; started or woken by `by`, and waited on. */
async function rootStage(tree: Tree, root: string, by: string): Promise<Stage> {
  await installedFor(tree, root);
  // The stage is found from a file of the root: a file in it stands in for a story.
  return stageAtRoot(stageFor(tree, join(root, "package.json"), true), by);
}

/** The stage story file `story` (absolute, in `tree`) runs on, its place's project installed first; started or woken by `by`, and waited on. */
async function storyStage(
  tree: Tree,
  story: string,
  by: string
): Promise<Stage> {
  await installedFor(tree, dirname(story));
  return stageAtRoot(stageFor(tree, story), by);
}

/**
 * The stage a story file runs on, started or woken when it is not live, and
 * waited on: its port, root and state, the sheet as it reads (its stories,
 * args and props) and what it loads ({@link sheetWeight}). An agent's use:
 * its idle time starts again.
 * Refused with why, when the sheet cannot run; and, as a canvas is
 * `opening`, when a states file it names isn't written, or stands where its
 * repository keeps none ({@link placedFirst}).
 */
export async function ensureStage(
  ports: StagePorts,
  workspace: WorkspaceRef,
  file: string,
  /** Every states file of the canvas (from the clone's root), whose report is read; omitted, `file` alone. */
  files: string[] = [file],
  opening = false
): Promise<StageOpened> {
  const tree = await treeOf(workspace, ports);
  const story = storyPath(tree, file);
  const stories = files.map((one) => storyPath(tree, one));
  if (opening) {
    await placedFirst(tree, [story, ...stories]);
  }
  const stage = await storyStage(tree, story, "a sheet's read");
  const rel = relative(stage.root, story);
  const all = stories.map((one) => relative(stage.root, one));
  const [sheet, weight, { errors, ...report }] = await Promise.all([
    answered(
      stage,
      `${STORIES_PATH}?file=${encodeURIComponent(rel)}`,
      `read ${rel}'s stories`,
      SheetReadSchema
    ),
    sheetWeight(stage, rel),
    answered(
      stage,
      `${REPORT_PATH}?${all.map((one) => `file=${encodeURIComponent(one)}`).join("&")}`,
      "read what a browser drew",
      ReportAnswerSchema
    ),
  ]);
  // The host's problems as of this answer (a states file it found missing
  // just now among them), so the state read here says them; its `errors`
  // word on stdout says the same, and may land after.
  if (!Bun.deepEquals(errors, stage.errors)) {
    stage.errors = errors;
    tell(stage);
  }
  return {
    port: stage.port,
    dir: stage.dir,
    file: rel,
    state: stateOf(stage),
    sheet,
    weight,
    report,
  };
}

/**
 * Pages `files` (from the stage's root) of a design folder compiled on its
 * stage as a browser loading them would ask for each module (host.ts
 * `PAGES_PATH`, through Vite's own transform), and the problems the stage
 * keeps after, told as its state is: a compile error is there to read
 * before any browser loaded the page.
 */
async function pagesLooked(
  stage: Stage,
  files: string[],
  moved?: DesignMoved
): Promise<void> {
  const asked: [string, string][] = [
    ...files.map((one): [string, string] => ["file", one]),
    ...(["added", "changed", "removed"] as const).flatMap((kind) =>
      (moved?.[kind] ?? []).map((one): [string, string] => [kind, one])
    ),
  ];
  const { errors } = await answered(
    stage,
    `${PAGES_PATH}?${new URLSearchParams(asked)}`,
    "compile the design's pages",
    PagesLookedSchema
  );
  if (!Bun.deepEquals(errors, stage.errors)) {
    stage.errors = errors;
    tell(stage);
  }
}

/**
 * A design folder's stage (core stage.ts `designOf`), started or woken and
 * waited on, its project installed first: the folder is the toolchain
 * root, and the hub keeps it (stage-design.ts). Its pages `files` (from the
 * folder) are compiled on it ({@link pagesLooked}) before it answers, so
 * its state says each compile error, with the write's moves its Vite has
 * not read ({@link movesUnread}). An agent's use: its idle time starts
 * again. Refused with why, when the folder cannot run.
 */
export async function ensureDesign(
  ports: StagePorts,
  workspace: WorkspaceRef,
  look: DesignLook
): Promise<DesignOpened> {
  const tree = await treeOf(workspace, ports);
  const pages = look.files.map((file) => canvasFile(tree, file));
  writtenFirst(tree, pages);
  // The hub wrote the folder before it asked: a stage spawned from here on reads it as written.
  const asked = Date.now();
  const stage = await rootStage(tree, tree.folder, "a design's read");
  await pagesLooked(
    stage,
    pages.map((page) => relative(stage.root, page)),
    await movesUnread(stage, asked, look.moved)
  );
  return { port: stage.port, dir: stage.dir, state: stateOf(stage) };
}

/**
 * What of the design write's moves `moved` design stage `stage` is told
 * before its pages are looked at (host.ts `toldMoved`), the stage live now:
 *
 * - none when its toolchain was spawned at or after `asked`: the hub wrote
 *   the folder before it asked, so its Vite read every file as written;
 * - none when a move names a file its Vite starts its server again for
 *   (`restartsOn`, its config and env files): told one, Vite closes its
 *   server with every connection on it, the look's own among them, which
 *   reached the daemon as a bare ECONNRESET (build-box, 2026-11-22 12:47: a
 *   new design's `added` named its vite.config.mjs). The stage is started
 *   again here instead, and waited on, and its new Vite reads every file;
 * - else every move, so a write a few milliseconds after the one before
 *   reaches the page as Vite's watcher alone might fold it.
 */
async function movesUnread(
  stage: Stage,
  asked: number,
  moved: DesignMoved | undefined
): Promise<DesignMoved | undefined> {
  if (!moved || stage.startedAt >= asked) {
    return;
  }
  const restarting = [
    ...moved.added,
    ...moved.changed,
    ...moved.removed,
  ].filter((file) => stage.restartsOn.includes(file));
  if (restarting.length === 0) {
    return moved;
  }
  const why = `the design's write moved ${restarting.join(", ")}, which its Vite starts again for: starting it again`;
  console.info(`[stage] ${stage.key}: ${why}`);
  startAgain(stage, why);
  await wake(stage, "a design's read");
}

/** What sheet `rel` (from the stage's root) loads, as its stage's module graph has it; null until a view has loaded it. */
async function sheetWeight(
  stage: Stage,
  rel: string
): Promise<SheetWeight | null> {
  const { weight } = await answered(
    stage,
    `${WEIGHT_PATH}?file=${encodeURIComponent(rel)}`,
    `read what ${rel} loads`,
    z.object({ weight: SheetWeightSchema.nullable() })
  );
  return weight;
}

/**
 * {@link copyBack}; where it refuses, the clone's files are as they were
 * again, and `stage` is told so ({@link pagesLooked}): it wrote them a
 * moment before, and Vite's watcher (chokidar) drops a second change of one
 * file within 50 ms of the first, so the open page would go on drawing what
 * was refused.
 */
const copiedBack = async (
  stage: Stage,
  workspace: WorkspaceRef,
  tree: Tree,
  files: Parameters<typeof copyBack>[2],
  isTuned: boolean
): Promise<void> => {
  try {
    await copyBack(workspace, tree, files, { isTuned });
  } catch (error) {
    if (error instanceof StageRefusal) {
      const changed = files.map(({ at }) => relative(stage.root, at));
      await pagesLooked(stage, [], { added: [], changed, removed: [] }).catch(
        (untold: unknown) =>
          console.warn(
            `[stage] ${stage.dir || "."}: it wasn't told that ${changed.join(", ")} went back: ${failureOf(untold)}`
          )
      );
    }
    throw error;
  }
};

/**
 * A write to a sheet's story file (core `SheetWrite`, `files` from the
 * clone's root; the stage writes the one holding the story it names), made
 * by its stage inside the workspace's boundary: the
 * lines it changed and the sheet as it reads after. The stage's watcher
 * sees the file change, and every page of the sheet redraws. A place's
 * stage writes its clone, and the file is copied to the place's checkout in
 * the same turn as its mirror (stage-clone.ts `copyBack`): the session reads
 * the story file as the sheet shows it, and no mirror undoes the write.
 * The person's panel shows this stage, so the write reaches it through
 * Vite's HMR.
 */
export async function writeSheet(
  ports: StagePorts,
  workspace: WorkspaceRef,
  write: SheetWrite
): Promise<StageWritten> {
  if ("tune" in write) {
    return await keepTune(ports, workspace, write);
  }
  const tree = await treeOf(workspace, ports);
  const stories = write.files.map((file) => storyPath(tree, file));
  const [first] = stories;
  if (first === undefined) {
    throw new StageRefusal("A write names the canvas's states files.");
  }
  const stage = await storyStage(tree, first, "a write");
  const files = stories.map((story) => relative(stage.root, story));
  const written = () =>
    answered(
      stage,
      WRITE_PATH,
      `write ${files.join(", ")}`,
      SheetWrittenSchema,
      { ...write, files }
    );
  const done =
    workspaceIdKind(workspace.id) === "place"
      ? await inCloneTurn(tree.boundary.id, async () => {
          // The one that changed is the one it wrote, whatever it answers.
          const before = await saidBefore(
            tree,
            stories.map((story) => standsAt(tree, story))
          );
          const made = await written();
          await copiedBack(stage, workspace, tree, before, false);
          return made;
        })
      : await written();
  return { ...done, file: join(stage.dir, done.file) };
}

/** A stage's answer to a keep, read by core stage-tune's own reader. */
const TuneWrittenSchema = z.custom<TuneWritten>(
  (value) => tuneWrittenOf(value) !== null,
  "a keep's written changes"
);
/** A stage's answer to a trace, read by core stage-tune's own reader. */
const TuneTracedSchema = z.custom<TuneTraced>(
  (value) => tuneTracedOf(value) !== null,
  "a trace of a tuned element"
);

/**
 * The stage whose toolchain root holds `dir` (from the clone's root: a
 * design graph's stage, a served preview's folder), started or woken, its
 * project installed first: the one that traces and writes Tune's changes
 * there (core stage-tune.ts).
 */
async function tuneStage(tree: Tree, dir: string, by: string): Promise<Stage> {
  const abs = inTree(tree, dir, "Tune writes inside it.");
  await installedFor(tree, abs);
  return await stageAtRoot(
    stageFor(tree, join(abs, "package.json"), true, true),
    by
  );
}

/**
 * A Tune keep (core stage-tune `TuneKeep`) written by the stage of `dir`
 * inside the workspace's boundary, on Save's path: each change written into
 * the source line that sets it, or refused saying why. A place's files are
 * copied to its checkout in the same turn as its mirror, as a story write's
 * is; each file is named from the clone's root.
 */
async function keepTune(
  ports: StagePorts,
  workspace: WorkspaceRef,
  write: Extract<SheetWrite, { tune: unknown }>
): Promise<TuneWritten> {
  const tree = await treeOf(workspace, ports);
  const stage = await tuneStage(tree, write.dir, "a keep");
  const written = () =>
    answered(
      stage,
      WRITE_PATH,
      `keep ${write.tune.changes.length} tuned values`,
      TuneWrittenSchema,
      write
    );
  const done =
    workspaceIdKind(workspace.id) === "place"
      ? await inCloneTurn(tree.boundary.id, async () => {
          const made = await written();
          const files = new Set(made.tuned.map((one) => one.file));
          await copiedBack(
            stage,
            workspace,
            tree,
            [...files].map((file) => ({ at: join(stage.root, file) })),
            true
          );
          return made;
        })
      : await written();
  return {
    ...done,
    tuned: done.tuned.map((one) => ({
      ...one,
      file: join(stage.dir, one.file),
    })),
  };
}

/**
 * One clicked element traced by the stage of `dir` (core stage-tune
 * `TuneAsk`): where each of its values is set in source, the steps, and
 * what each scope writes and moves. The page asks it through the hub on
 * its own origin; the stage is started or woken for it.
 */
export async function traceTune(
  ports: StagePorts,
  workspace: WorkspaceRef,
  dir: string,
  ask: TuneAsk
): Promise<TuneTraced> {
  const tree = await treeOf(workspace, ports);
  const stage = await tuneStage(tree, dir, "a trace");
  used(stage, "a trace");
  return await answered(
    stage,
    TUNE_PATH,
    "trace a tuned element",
    TuneTracedSchema,
    ask
  );
}

/**
 * A canvas of `ask.files` (each from the clone's root) read by the daemon in
 * the machine's own Chromium on its workspace's stage (stage-render.ts),
 * started or woken first: the stage's report once the canvas's kept reader
 * has read the files as they stand, a picture when asked. A use of the
 * stage. Every file must stand on one toolchain root, the one stage a
 * canvas page is served from.
 */
export async function renderStage(
  ports: StagePorts,
  workspace: WorkspaceRef,
  ask: RenderAsk,
  /** Its asker's: aborts once the hub lets the render go, which answers what it drew by then. */
  signal: AbortSignal
): Promise<Rendered> {
  const tree = await treeOf(workspace, ports);
  const stories = ask.files.map((file) => storyPath(tree, file));
  const [first] = stories;
  if (first === undefined) {
    throw new StageRefusal("A render names the states files to draw.");
  }
  const stage = await stageAtRoot(stageFor(tree, first), "a render");
  const files = stories.map((story) => relative(stage.root, story));
  const outside = files.find((file) => file.startsWith(".."));
  if (outside) {
    throw new StageRefusal(
      `${outside} is under another toolchain root than ${stage.dir}: a canvas's states files stand on one stage.`
    );
  }
  // The read's browser views the stage through its listener, never a preview: held awake as a viewer until it answers, or the idle sleep ends the stage under its sweep. Its kept reader between reads is no viewer: the stage sleeps when nobody uses it, and the reader closes with it.
  used(stage, "a render");
  const release = viewing(stage);
  try {
    const reached = await reachWorkspace(
      bridgeName(stage),
      stage.boundary.id,
      stage.port
    );
    return await renderCanvas(
      stage.key,
      reached,
      stage.port,
      { ...ask, files },
      signal,
      stage.vite
    );
  } finally {
    release();
  }
}

/**
 * A served preview's page drawn as its author has it now (core
 * `STAGE_PICTURE`), for the author's `artifact_read` with `png`: the
 * workspace's own server, the one the person is served, started or woken
 * as `artifact_create` starts it ({@link ensureServed}), and its page
 * drawn in the machine's own Chromium through a loopback listener into the
 * workspace's network, as a canvas's render reaches its stage. A use of
 * the server.
 */
export async function drawServed(
  ports: StagePorts,
  workspace: WorkspaceRef,
  ask: ServedPicture,
  /** Its asker's: the hub's let-go stops the picture where it is drawn. */
  signal: AbortSignal
): Promise<{ png: string; cut?: PictureCut }> {
  await ensureServed(ports, workspace, ask.serve, "its author's read");
  const stage = stages.get(serveKey(workspace.id, ask.serve.port));
  if (!stage) {
    throw new StageRefusal(
      `${ask.name}'s server on port ${ask.serve.port} isn't running in ${workspace.path}.`
    );
  }
  const release = viewing(stage);
  let listener: ReturnType<typeof listenerFor> | undefined;
  try {
    const reached = await reachWorkspace(
      bridgeName(stage),
      stage.boundary.id,
      stage.port
    );
    listener = reached === "host" ? undefined : listenerFor(reached);
    return await drawPage(
      listener
        ? `http://127.0.0.1:${listener.port}${ask.path}`
        : serverRequest("host", stage.port, ask.path).url,
      ask.width,
      ask.name,
      signal
    );
  } finally {
    release();
    listener?.stop(true);
  }
}

/** Each canvas's page asked of its stage and not answered yet, by stage and address: a warm-up of it asked meanwhile joins the one walk. */
const warming = makeJoin<string, void, Error>();

/**
 * Canvas `files` (from the stage's root) asked of its stage as the
 * person's panel asks for it: serving it walks and compiles its first
 * section's whole static graph (stage-host host.ts `closureOf`, through
 * Vite's own `warmupRequest`), so the panel's open finds every module
 * transformed. One walk per stage and canvas at a time.
 */
const walkedAsPanel = (
  stage: Stage,
  files: string[]
): Effect.Effect<void, Error> => {
  const path = canvasPath(files, {});
  return warming.run(
    `${stage.key} ${path}`,
    askStage(stage, path, "serve its canvas page", async (response, cut) => {
      try {
        await response.text();
      } catch (error) {
        cut(error);
      }
      if (!response.ok) {
        throw new Error(`its canvas page answered ${response.status}`);
      }
    }).pipe(
      Effect.catchTag("Unanswered", (read) =>
        Effect.fail(
          new Error(
            read.reason === "dead"
              ? stageRenderWords.warmEnded
              : stageRenderWords.warmQuiet(secondsOf(QUIET_MS))
          )
        )
      )
    )
  );
};

/**
 * A stage warmed for a design graph waiting on the person, or as they come
 * to something that opens it (core `StageWarm`): started or woken as {@link ensureStage} starts it, a use,
 * then each canvas walked as the person's panel walks it
 * ({@link walkedAsPanel}). A stage in `error` is started again, as the
 * page's open would start it anyway: the warm-up gives it a head start.
 * Never rejects: one that fails is logged and changes nothing the person
 * sees; the Preview's own open says the stage's state as it always has.
 */
export async function warmStage(
  ports: StagePorts,
  workspace: WorkspaceRef,
  warm: StageWarm
): Promise<void> {
  try {
    const tree = await treeOf(workspace, ports);
    const canvases = warm.canvases.map((files) =>
      files.map((file) => canvasFile(tree, file))
    );
    const first = canvases[0]?.[0];
    if (!first) {
      return;
    }
    if (workspaceIdKind(tree.ref.id) === "design") {
      const stage = await rootStage(tree, tree.folder, warm.by);
      await Promise.all(
        canvases.map((pages) =>
          pagesLooked(
            stage,
            pages.map((page) => relative(stage.root, page))
          )
        )
      );
      return;
    }
    const stage = await storyStage(tree, first, warm.by);
    await runPromise(
      Effect.all(
        canvases.map((stories) =>
          walkedAsPanel(
            stage,
            stories.map((story) => relative(stage.root, story))
          )
        ),
        { concurrency: "unbounded", discard: true }
      )
    );
  } catch (error) {
    console.warn(
      `[stage] ${shortId(workspace.id)}: not warmed for ${warm.by}: ${error instanceof Error ? error.message : String(error)}`
    );
  }
}

/** A design's build that ran and couldn't be made, in its own words: its code's fault, where any other failure came before its code was read. */
class DesignUnbuilt extends StageRefusal {}

/** Each design graph's build asked and not answered yet, by its artifact: a second ask meanwhile joins the one build. */
const buildsRunning = makeJoin<string, StageBuildAnswer, Error>();

/**
 * How many builds run at once on this machine, a stage's own designs' beside
 * one another as different stages' are, each in a process of its own
 * (stage-host host.ts `answerBuild`): one for every 16 GB of its memory
 * (the dashboard's New Session peaked at 1.1 GB, 2026-12-22). A build that
 * stands, and a story's read, take no room here.
 */
const buildRoom = Semaphore.makeUnsafe(
  Math.max(1, Math.floor(totalmem() / (16 * 1024 ** 3)))
);

/** What a design folder's stage answers its build (core `PagesBuildOutput`). */
const PagesBuildOutputSchema: z.ZodType<PagesBuildOutput> = z.object({
  files: z.array(z.string()),
  inputs: z.array(z.string()),
  pages: z.record(z.string(), z.string()),
});

/** What a stage's build answers (core `CanvasBuildOutput`), read as the stage wrote it. */
const CanvasBuildOutputSchema = z.object({
  canvas: BuiltCanvasSchema,
  document: z.string(),
  files: z.array(z.string()),
  inputs: z.array(z.string()),
  page: z.object({
    mount: z.string(),
    anyOrigin: z.boolean().optional(),
    screens: z.array(z.string()),
    seeds: z.array(z.string()),
  }),
  shared: z.array(z.string()),
  sheets: BuiltSheetsSchema,
  stories: z.record(z.string(), z.record(z.string(), z.array(z.string()))),
  widths: z.record(z.string(), z.record(z.string(), z.number())),
});

/**
 * A design graph's build for the views that only show it (core
 * stage-build.ts): the build the hub holds (`have`) still standing when
 * every file it read and, unless only an edit is asked after (`edited`), the
 * host that made it are as they were (stage-build.ts `readsMoved`), read in the folder its session works in
 * with no clone cut and no stage woken; a `look` ends there, saying whether
 * an edit moved one of its files; else the one this machine kept, when it stands; else built
 * now in a process of its own ({@link buildAt}), and kept.
 * Answered as it is kept, whichever of its stories were read yet: the hub
 * asks those a view shows by name (`read`, {@link readNow}), and which of
 * its graph's draw the same whichever stood before (`steady`,
 * {@link steadyNow}).
 * A build that can't be made answers why, in the stage's words.
 */
export async function buildStage(
  ports: StagePorts,
  workspace: WorkspaceRef,
  ask: StageBuild
): Promise<StageBuildAnswer> {
  const failed = (error: unknown): StageBuildAnswer => ({
    failed: error instanceof Error ? error.message : String(error),
    ...(error instanceof DesignUnbuilt ? { inCode: true } : {}),
  });
  const built = (asked: StageBuild) =>
    buildsRunning.runPromise(
      `${workspace.id} ${ask.artifact}${ask.look ? " look" : ""}`,
      () =>
        (asked.look
          ? buildNow(ports, workspace, asked)
          : whileStanding(workspace, () => buildNow(ports, workspace, asked))
        ).catch(failed)
    );
  if (ask.steady) {
    return await steadyNow(ports, workspace, ask).catch(failed);
  }
  if (ask.read) {
    const read = () =>
      buildsRunning.runPromise(
        `${workspace.id} ${ask.artifact} ${ask.have} read ${ask.read?.join(" ")}`,
        () => readNow(ports, workspace, ask).catch(failed)
      );
    return await (ask.quiet ? read() : waitedOn(read));
  }
  if (ask.quiet) {
    return await inTurn(workspace, ask, () => built(ask)).catch(failed);
  }
  return await (ask.look ? built(ask) : waitedOn(() => built(ask)));
}

/**
 * A build nobody waits on (`quiet`), made by `build` in its turn of the
 * machine's heavy-work line (core heavy-slots.ts), behind every check that
 * came before it and ahead of those that come after, its project's install
 * with it. A build a person or an agent asks for meanwhile
 * is made at once, and this one then finds it standing. No turn within the
 * line's longest wait is `busy`: the hub asks again.
 */
const inTurn = async (
  workspace: WorkspaceRef,
  ask: StageBuild,
  build: () => Promise<StageBuildAnswer>
): Promise<StageBuildAnswer> => {
  if (!folderStands(workspace.path)) {
    return treeGone(workspace);
  }
  if ((await stoodNow(workspace, ask)).current) {
    return { fresh: true };
  }
  const lease = await takeSlot(
    machinePlace(),
    `a design's build (${shortId(ask.artifact)})`,
    { say: (line) => console.info(`[heavy-slot] ${line}`) }
  ).catch((error: unknown) => {
    console.info(
      `[stage] ${shortId(ask.artifact)} waits on: ${error instanceof Error ? error.message : String(error)}`
    );
    return null;
  });
  if (!lease) {
    return { busy: true };
  }
  try {
    return await build();
  } finally {
    lease.release();
  }
};

/** Why no build is made of a design whose tree went from this machine. */
const treeGone = (workspace: WorkspaceRef): StageBuildAnswer => ({
  gone: `${workspace.path} is not standing on this machine any more, so its design isn't built again here.`,
});

/** Each boundary's builds under way: its close waits for them ({@link closingStages}). */
const building = new Map<string, Set<Promise<unknown>>>();
/** The boundaries being closed for good: no build starts in one. */
const closing = new Set<string>();

/** The boundary the builds of workspace or place `id` run in: a place's in its stage clone's. */
const buildsIn = (id: string): string =>
  workspaceIdKind(id) === "place" ? stageCloneId(id) : id;

/** `build` run in `workspace`, which is not put away under it; `gone` where it is being put away already. */
const whileStanding = async (
  workspace: WorkspaceRef,
  build: () => Promise<StageBuildAnswer>
): Promise<StageBuildAnswer> => {
  const id = buildsIn(workspace.id);
  if (closing.has(id)) {
    return {
      gone: `${workspace.path} is being put away on this machine, so its design isn't built there now.`,
    };
  }
  const own = building.get(id) ?? new Set();
  building.set(id, own);
  const run = build();
  own.add(run);
  try {
    return await run;
  } finally {
    own.delete(run);
    if (own.size === 0) {
      building.delete(id);
    }
  }
};

/** Whether a workspace's folder `path` is on this machine. */
const folderStands = (path: string): boolean =>
  statSync(path, { throwIfNoEntry: false })?.isDirectory() === true;

/**
 * Where design `ask` is built: its workspace's tree, a place's stage clone
 * cut where none stands, with its project installed; its files there; and a
 * file of it (`at`) its toolchain is found from. A design folder is its own
 * toolchain root, found from a file of it as its stage's is
 * ({@link rootStage}).
 */
const designAt = async (
  ports: StagePorts,
  workspace: WorkspaceRef,
  ask: StageBuild
) => {
  const tree = await treeOf(workspace, ports);
  const pages = workspaceIdKind(workspace.id) === "design";
  const named = ask.files.map((file) =>
    pages ? canvasFile(tree, file) : storyPath(tree, file)
  );
  const [first] = named;
  if (!first) {
    throw new Error("A design graph names no file to build.");
  }
  const at = pages ? join(tree.folder, "package.json") : first;
  await installedFor(tree, dirname(at), ask.quiet);
  return { at, named, pages, tree };
};

/** What a build's process says last (stage-host host.ts `answerBuild`), after whatever its project's own plugins print. */
const BuildAnswerSchema = z.object({
  built: z.unknown().optional(),
  failed: z.string().optional(),
});

/** Design `ask` built at `place` in a process of its own, with no stage started for it, as `schema` reads its answer; one that couldn't be made throws why, in its own words. `quiet`: nobody waits on it. */
const buildAt = async <T>(
  place: Parameters<typeof hostRun>[0],
  ask: CanvasBuildAsk,
  schema: z.ZodType<T>,
  quiet?: boolean
): Promise<T> => {
  const said = await hostRun(
    place,
    { CAWCO_STAGE_BUILD: "1" },
    [JSON.stringify(ask)],
    quiet ? { before: LAST_IN_LINE } : {}
  );
  const last = said.trimEnd().split("\n").at(-1) ?? "";
  const { built, failed } = BuildAnswerSchema.parse(JSON.parse(last));
  if (failed !== undefined) {
    throw new DesignUnbuilt(failed);
  }
  return schema.parse(built);
};

/** How the files design `ask` was last built from here stand now ({@link readsMoved}), none said where it never was; `current`: the build the hub holds is of them as they are, and does for this ask. */
const stoodNow = async (workspace: WorkspaceRef, ask: StageBuild) => {
  const host = await stageHostKey();
  const reads = await buildReads(workspace.id, ask.artifact);
  const moved =
    reads &&
    (await readsMoved(
      workspace.id,
      ask.artifact,
      workspace.path,
      reads,
      ask.files
    ));
  // A turn that moved none of its files leaves it as it was built, by whichever host.
  const stands =
    reads !== null &&
    moved === null &&
    (reads.host === host || ask.edited === true);
  return {
    /** The build the files were last read into; none where nothing here says what any was built from. */
    built: reads?.key ?? null,
    current: stands && reads.key === ask.have,
    host,
    moved,
    /** The key of the build made here of them as they are. */
    standing: stands ? reads.key : null,
  };
};

/** How each design's files were last said to have moved, by its workspace and artifact: a live stage's clone is brought in step once for each ({@link liveInStep}). */
const standsSaid = new Map<string, string>();

/** The clone a live stage of place `workspace` serves from brought in step with its folder now, ahead of its watch: the hub's word of an edit sends an open page to compare itself with that stage, which must have the edit by then. */
async function liveInStep(
  ports: StagePorts,
  workspace: WorkspaceRef
): Promise<void> {
  const served = [...stages.values()].some(
    (one) => one.workspace.id === workspace.id && one.status === "live"
  );
  if (served && workspaceIdKind(workspace.id) === "place") {
    await treeOf(workspace, ports);
  }
}

async function buildNow(
  ports: StagePorts,
  workspace: WorkspaceRef,
  ask: StageBuild
): Promise<StageBuildAnswer> {
  const { path } = workspace;
  if (!folderStands(path)) {
    return treeGone(workspace);
  }
  const {
    built: last,
    current,
    host,
    moved,
    standing,
  } = await stoodNow(workspace, ask);
  if (ask.look) {
    // The hub's build is of the files as they stand only where it is the one they were last read into: a newer one it didn't take, or no word of any, says nothing for it.
    if (moved === null && last !== null && last === ask.have) {
      return { fresh: true };
    }
    const stand = moved ?? (last ? `${BUILT_SINCE}${last}` : UNRECORDED);
    const design = `${workspace.id} ${ask.artifact}`;
    if (standsSaid.get(design) !== stand) {
      await liveInStep(ports, workspace);
      standsSaid.set(design, stand);
    }
    return { moved: stand };
  }
  if (current) {
    return { fresh: true };
  }
  const broken = ask.edited
    ? await failureStands(workspace.id, ask.artifact, path, ask.files)
    : null;
  if (broken !== null) {
    return { failed: broken, inCode: true };
  }
  // From before its tree is brought in step: a file written after may not be what the build reads.
  const since = Date.now();
  const { at, named, pages, tree } = await designAt(ports, workspace, ask);
  const place = hostPlaceOf(tree, at, pages);
  const { root } = place;
  const own = buildPlaceOf(tree, root, ask.artifact);
  const kept = await buildRecord(own);
  if (kept && standing === kept.built.key) {
    return { built: kept.built };
  }
  await ensureBoundary(tree.boundary);
  wantMade(tree.boundary.id, compileDesigns);
  /** The build as its process answers it by `schema`, and how long it took. */
  const asked = async <T>(schema: z.ZodType<T>) => {
    const began = Date.now();
    const output = await buildAt(
      place,
      {
        files: named.map((file) => relative(root, file)),
        name: ask.artifact,
        base: builtFilesBase(ask.artifact),
      },
      schema,
      ask.quiet
    );
    return { ms: Date.now() - began, output };
  };
  const made = await runPromise(
    buildRoom.withPermits(1)(
      Effect.tryPromise({
        try: async () => {
          if (pages) {
            const { ms, output } = await asked(PagesBuildOutputSchema);
            return {
              built: await keepPages(own, host, output, ms),
              inputs: output.inputs,
            };
          }
          const { ms, output } = await asked(CanvasBuildOutputSchema);
          return {
            built: await keepBuild(own, host, output, ms, kept?.built),
            inputs: output.inputs,
          };
        },
        catch: (error) =>
          error instanceof Error ? error : new Error(String(error)),
      })
    )
  ).catch(async (error: unknown) => {
    if (error instanceof DesignUnbuilt) {
      await keepFailure(workspace.id, ask.artifact, {
        files: ask.files,
        since,
        why: error.message,
      });
    }
    throw error;
  });
  const { built, inputs } = made;
  await dropFailure(workspace.id, ask.artifact);
  await keepReads(
    { workspace: workspace.id, artifact: ask.artifact },
    { folder: path, tree: tree.folder },
    { built, files: ask.files, host },
    { inputs, since }
  );
  console.info(
    `[stage] ${shortId(workspace.id)}: built ${ask.artifact} (${ask.files.length} ${pages ? "pages" : "states files"}, ${Object.keys(built.files).length} files) in ${built.ms} ms`
  );
  return { built };
}

/**
 * The build the hub holds (`have`) answered with the stories it asks read
 * at rest (`read`, core stage-build.ts `StageBuild`): each never read before
 * drawn now in the daemon's Chromium (stage-render.ts `measureBuilt`), and
 * what came of it kept. `fresh` where another build stands here by now. One
 * a browser couldn't read is kept as `unreadable`, and is not read again until
 * its next build; one that threw is kept with why, and read again as it is
 * named again; with no browser to read them, none is kept as anything and
 * why is answered, so the next view's ask reads them once one is here.
 */
async function readNow(
  ports: StagePorts,
  workspace: WorkspaceRef,
  ask: StageBuild
): Promise<StageBuildAnswer> {
  const tree = await standingTreeOf(workspace, ports);
  const [first] = ask.files;
  if (!(tree && first)) {
    return treeGone(workspace);
  }
  const { root } = stageFor(tree, storyPath(tree, first));
  const stands = buildPlaceOf(tree, root, ask.artifact);
  const record = await buildRecord(stands);
  if (!record || record.built.key !== ask.have) {
    return { fresh: true };
  }
  const { built } = record;
  // None named is every story to a view, and nothing to a read.
  const asked = ask.read?.length
    ? [
        ...storiesUnread(built, ask.read),
        ...ask.read.filter((ref) => built.threw?.[ref] !== undefined),
      ]
    : [];
  const unread = storiesHeld(built.stories, asked)
    .filter(({ file, story }) => asked.includes(fileStoryRef(file, story)))
    .map(({ file, story }) => ({
      file,
      story,
      width: storyWindow(built.widths?.[file]?.[story]),
    }));
  if (unread.length === 0) {
    return { built };
  }
  // Throws where no browser here could draw them (`buildStage` answers why).
  const measured = await measureBuilt(
    {
      base: builtFilesBase(ask.artifact),
      document: built.document,
      serves: builtServer(stands, built.files),
    },
    unread
  );
  const kept = await keepRead(
    stands,
    built.key,
    unread.map(({ file, story }) => ({
      file,
      story,
      read: measured.get(`${file}\n${story}`) ?? null,
    }))
  );
  return kept ? { built: kept } : { fresh: true };
}

/**
 * The build the hub holds (`have`) answered with which of the stories it
 * asks (`steady`) draw the same whichever of them stood before (stage-steady.ts), each
 * known kept as it is and the rest found in what the machine has to spare
 * (spare-turns.ts). `fresh` where another build stands here by now, or
 * takes its place meanwhile, which ends the walk; `busy` where it had no
 * turn, or runs off its battery with no view of the design open (`quiet`).
 */
async function steadyNow(
  ports: StagePorts,
  workspace: WorkspaceRef,
  ask: StageBuild
): Promise<StageBuildAnswer> {
  const tree = await standingTreeOf(workspace, ports);
  const [first] = ask.files;
  if (!(tree && first)) {
    return treeGone(workspace);
  }
  const { root } = stageFor(tree, storyPath(tree, first));
  const stands = buildPlaceOf(tree, root, ask.artifact);
  const record = await buildRecord(stands);
  if (!record || record.built.key !== ask.have) {
    return { fresh: true };
  }
  const { canvas, key, stories, steady } = record.built;
  const asked = storiesHeld(stories, ask.steady ?? []).map(({ file, story }) =>
    fileStoryRef(file, story)
  );
  if (!canvas || asked.every((ref) => steady?.[ref])) {
    return { built: record.built };
  }
  const build: BuildToWalk = {
    artifact: ask.artifact,
    canvas,
    key,
    serves: builtServer(stands, record.built.files),
  };
  const isWanted = buildStands(stands, key);
  const found = await steadyOf(build, asked, {
    asked: !ask.quiet,
    known: storiesSteady(steady),
    wanted: isWanted,
  });
  if (!found && (await isWanted())) {
    return { busy: true };
  }
  const kept = found && (await keepSteady(stands, key, found));
  return kept ? { built: kept } : { fresh: true };
}

/** Files of a design graph's build `ask.key` the hub doesn't hold yet, read off this machine's copy (stage-build.ts `builtFiles`); none from a tree no longer standing. */
export async function stageBuildFiles(
  ports: StagePorts,
  workspace: WorkspaceRef,
  ask: StageBuildFilesAsk
): Promise<StageBuildFiles> {
  const tree = await standingTreeOf(workspace, ports);
  const [first] = ask.files;
  if (!(first && tree)) {
    return { files: {} };
  }
  const root = buildRootOf(tree, first);
  return {
    files: await builtFiles(
      buildPlaceOf(tree, root, ask.artifact),
      ask.key,
      ask.names
    ),
  };
}

/**
 * Artifact `ask.artifact`'s build removed from this machine as the artifact
 * is deleted (core `STAGE_BUILD_DROP`): read off the tree as it stands, a
 * place's stage clone never cut for it nor any stage woken; nothing to
 * remove where the tree or its toolchain root is gone.
 */
export async function dropStageBuild(
  ports: StagePorts,
  workspace: WorkspaceRef,
  ask: StageBuildDrop
): Promise<StageBuildDropped> {
  const [first] = ask.files;
  await dropReads(workspace.id, ask.artifact);
  const tree = await standingTreeOf(workspace, ports);
  if (!(first && tree)) {
    return { dropped: false };
  }
  try {
    const root = buildRootOf(tree, first);
    return { dropped: await dropBuild(buildPlaceOf(tree, root, ask.artifact)) };
  } catch (error) {
    if (error instanceof StageRefusal) {
      return { dropped: false };
    }
    throw error;
  }
}

/** Where artifact `artifact`'s build at toolchain root `root` of `tree` is made (stage-build.ts). */
const buildPlaceOf = (
  { boundary, ref }: Tree,
  root: string,
  artifact: string
): BuildPlace => ({ artifact, boundary, root, workspace: ref.id });

/** The toolchain root whose stage builds file `file` (from `tree`'s folder): a design folder's is the folder itself. */
const buildRootOf = (tree: Tree, file: string): string =>
  workspaceIdKind(tree.ref.id) === "design"
    ? tree.folder
    : stageFor(tree, storyPath(tree, file), true).root;

/** The tree `workspace` serves from as it stands ({@link treeOf}), a place's stage clone never cut; nothing for one gone. */
const standingTreeOf = async (
  workspace: WorkspaceRef,
  ports: StagePorts
): Promise<Tree | undefined> => {
  switch (workspaceIdKind(workspace.id)) {
    case "place": {
      const clone = await standingCloneOf(workspace);
      return clone && { ref: workspace, ports, ...clone };
    }
    case "design":
    case "clone":
      return statSync(workspace.path, { throwIfNoEntry: false })?.isDirectory()
        ? { ref: workspace, ports, folder: workspace.path, boundary: workspace }
        : undefined;
  }
};

/**
 * The components of `workspace` (design-map/index.ts), read from source in
 * the folder the session works in, which is read and never written: a
 * place's checkout as it stands (no stage clone cut for it), a workspace's
 * clone, a design's folder. No install runs and no stage starts. `dir`
 * (from that folder's root; omitted, the root) inside a toolchain root
 * narrows the map to that root's components under it; one holding toolchain
 * roots answers every root in it. A dir that is neither is refused with the
 * roots the folder has.
 */
export async function stageComponents(
  workspace: WorkspaceRef,
  ask: DesignQuery = {}
): Promise<DesignMap> {
  const top = workspace.path;
  const dir = ask.dir ?? ".";
  const scope = resolve(top, dir);
  const inside = relative(top, scope);
  if (inside.startsWith("..") || isAbsolute(inside)) {
    throw new StageRefusal(
      `${dir} is outside ${top}: name a folder in it, from its root.`
    );
  }
  if (!isFolderIn(top, inside)) {
    throw new StageRefusal(
      `${dir} is no folder in ${top}: name one, from your folder's root.`
    );
  }
  const above = upFrom(scope, top).find(toolchainAt);
  const roots = above
    ? [above]
    : rootsUnder(top, scope).map((one) => join(scope, one));
  if (roots.length === 0) {
    const found = rootsUnder(top);
    throw new StageRefusal(
      found.length > 0
        ? `${dir} holds no Vite, Astro or Nuxt root and is under none; ${top}'s are ${found.join(", ")}: name one as dir, or leave dir out for all of them.`
        : `${top} has no vite.config, astro.config or nuxt.config, so it has no components a sheet shows. ${AS_PAGE}`
    );
  }
  if (ask.component) {
    const file = resolve(top, ask.component);
    const from = relative(top, file);
    if (from.startsWith("..") || !existsSync(file)) {
      throw new StageRefusal(
        `${ask.component} is no file in ${top}: name its file from your folder's root, like apps/web/src/lib/Card.svelte, or call without component for the list.`
      );
    }
  }
  const map = await readDesignMap(
    top,
    roots.flatMap((abs) => {
      const toolchain = toolchainAt(abs);
      return toolchain ? [{ abs, toolchain }] : [];
    }),
    scope,
    ask.component
      ? { ...ask, component: relative(top, resolve(top, ask.component)) }
      : ask
  );
  if (ask.component && map.total === 0) {
    throw new StageRefusal(
      `${ask.component} is no component under ${map.dir}: a component is a .svelte, .vue, .tsx or .jsx file in a toolchain root's source folder, routes left out. Call without component for the list.`
    );
  }
  return map;
}

/** Whether `path`, from the folder `top`, is a folder of it, or a link to one: what leads out is no part of it. */
const isFolderIn = (top: string, path: string): boolean =>
  foundInside(top, path)?.found.isDirectory() === true;

/** The toolchain roots of the folder `from` of `top`, from it, a few folders down: what the map reads and a refusal names. Ours: a monorepo's apps stand near the top. */
function rootsUnder(top: string, from = top, depth = 3): string[] {
  const found: string[] = [];
  const walk = (dir: string, left: number) => {
    if (toolchainAt(dir)) {
      found.push(relative(from, dir) || ".");
    }
    if (left === 0) {
      return;
    }
    let entries: string[] = [];
    try {
      entries = readdirSync(dir).filter(
        (one) => !(one.startsWith(".") || one === "node_modules")
      );
    } catch {
      return;
    }
    for (const entry of entries) {
      const path = join(dir, entry);
      if (isFolderIn(top, relative(top, path))) {
        walk(path, left - 1);
      }
    }
  };
  walk(from, depth);
  return found;
}

/** How long a stage stays unused before its next use is said, with what used it. Ours: a stage that won't sleep says why. */
const QUIET_SAID_MS = 60_000;

/** A use of the stage: its idle time starts again. One after a quiet minute or more is said, with what used it. */
const used = (stage: Stage, by: string): void => {
  const quiet = Date.now() - stage.lastUse;
  if (quiet >= QUIET_SAID_MS) {
    console.info(
      `[stage] ${shortId(stage.workspace.id)} ${stage.dir}: used by ${by} after ${Math.round(quiet / 60_000)} min quiet`
    );
  }
  stage.lastUse = Date.now();
};

/**
 * Starts a stage that is not live (`waking` after sleep), or waits on its
 * start under way; rejects with why it is in `error`. One in `error` starts
 * again only when `restart` (a person's load of its page, an agent's use);
 * otherwise the refusal stands, so a page's background request never undoes
 * the "didn't start" its pane shows.
 */
async function wake(stage: Stage, by: string, restart = true): Promise<void> {
  used(stage, by);
  if (stage.status === "live") {
    // A page's load or an agent's use finds a lockfile that moved since the
    // last look at once; a background request waits for the next look.
    if (!(restart && (await depsMoved(stage)) && stage.status === "live")) {
      return;
    }
    startAgain(stage, REINSTALLING);
  }
  if (stage.status === "error" && !restart) {
    throw new StageRefusal(
      `${stageWords(stage)} didn't start: ${stage.message ?? "it ended."}`
    );
  }
  if (!stage.ready || stage.status === "error" || stage.status === "asleep") {
    stage.status = stage.slept ? "waking" : "starting";
    stage.slept = false;
    stage.restarts = undefined;
    stage.message = undefined;
    tell(stage);
    stage.ready = begin(stage, (life) => starting(stage, life));
  }
  try {
    await stage.ready;
  } catch (error) {
    throw new StageRefusal(
      `${stageWords(stage)} didn't start: ${stage.message ?? (error instanceof Error ? error.message : String(error))}`,
      { cause: error }
    );
  }
}

/**
 * A preview's server (core `ServeSpec`), started or woken and waited on
 * until its port listens: its state. In a workspace, in its clone; in a
 * place, in its stage clone (`stage-clone.ts`), the place kept so a
 * preview's request after a restart finds its folder ({@link wakeSource}).
 * The same port named with another command or folder stops the one running
 * and starts this one. A server that never came up is not kept: the refusal
 * says why, and nothing runs on.
 */
export async function ensureServed(
  ports: StagePorts,
  workspace: WorkspaceRef,
  serve: ServeSpec,
  by = "artifact_create's serve"
): Promise<StageState> {
  if (workspaceIdKind(workspace.id) === "place") {
    await keepPlace(workspace);
  }
  return await servedOn(await treeOf(workspace, ports), serve, by);
}

/** The server `serve` on `tree`, started or woken and waited on ({@link ensureServed}). */
async function servedOn(
  tree: Tree,
  serve: ServeSpec,
  by: string
): Promise<StageState> {
  const found = servedFor(tree, serve);
  let stage = stages.get(found.key);
  if (
    stage?.runs.kind === "serve" &&
    (stage.runs.command !== found.runs.command || stage.dir !== found.dir)
  ) {
    stopOne(stage);
    stage = undefined;
  }
  const fresh = !stage;
  stage ??= newStage(found);
  try {
    await wake(stage, by);
  } catch (error) {
    if (fresh) {
      stopOne(stage);
    }
    throw error;
  }
  return stateOf(stage);
}

/** The stage a preview source names, by its key: a sheet's toolchain root, or the server on its port, in the workspace or place it names; none for any other source. */
const keyOf = (source: PreviewSource): string | null => {
  if (!("port" in source && source.workspace)) {
    return null;
  }
  if (source.stage) {
    return sheetKey(source.workspace, source.stage.dir);
  }
  return source.serve ? serveKey(source.workspace, source.port) : null;
};

/** The port `source` is served on now: its stage's, which moves off one another program holds ({@link freePort}), else the one it names. */
export const servedPort = (
  source: Extract<PreviewSource, { port: number }>
): number => {
  const key = keyOf(source);
  return (key ? stages.get(key)?.port : undefined) ?? source.port;
};

/**
 * The files a served preview's server serves (agent served-stamp.ts): its
 * folder (`serve.cwd`), the root Tune's stage for that folder names places
 * from ({@link tuneStage}), and whether a dev toolchain of a build runs
 * there, whose own updates reach its pages. Null for any other source, and for one
 * whose server this daemon doesn't hold.
 */
export function servedFiles(source: PreviewSource): ServedFiles | null {
  const key = keyOf(source);
  const stage = key ? stages.get(key) : undefined;
  if (stage?.runs.kind !== "serve") {
    return null;
  }
  const { root, toolchain } = servedRoot(stage);
  return {
    folder: stage.root,
    root,
    rebuilt: toolchain !== "tune" || namedIn(root, NO_PLUGIN) !== null,
    unstamped: stage.unstamped ?? null,
  };
}

/** The root Tune's stage for a preview's server's folder names places from ({@link tuneStage}), which its stamp's places are from too, and the toolchain that runs there. */
function servedRoot(stage: Stage): ReturnType<typeof toolchainRoot> {
  const top = resolve(stage.root, relative(stage.dir, "."));
  return toolchainRoot(top, join(stage.root, "package.json"), true);
}

/**
 * A preview's request for a stage's page: the stage woken when it sleeps,
 * and waited on, so a page opened after its stage slept or failed (Try
 * again) loads once it is live. One in `error` starts again only for a
 * page's own load (`navigation`). A stage this daemon does not know (it
 * restarted since, or it was stopped) is found again from the source: the
 * sheet's own file, or the server's command, in its workspace's clone, or
 * in its place's stage clone, cut again from the place's folder when it
 * retired. {@link WorkspaceNotHere} when the workspace is not on this
 * machine (archived): the hub cuts it again (hub design-revive.ts). Nothing
 * for a source no stage serves.
 */
export async function wakeSource(
  ports: StagePorts,
  source: PreviewSource,
  navigation: boolean
): Promise<void> {
  const key = keyOf(source);
  if (!(key && "port" in source && source.workspace)) {
    return;
  }
  const known = stages.get(key);
  if (known) {
    known.lookedAt = Date.now();
    await wake(known, "a preview's request", navigation);
    return;
  }
  const { workspace } = source;
  const ref = await sourceWorkspace(workspace);
  try {
    await startSource(await treeOf(ref, ports), source);
  } catch (error) {
    // Put away as it started: what it says of the folder is of one half gone.
    if (closing.has(workspace) || !folderStands(ref.path)) {
      throw new WorkspaceNotHere(
        `Workspace ${workspace} was put away as its stage started.`,
        { cause: error }
      );
    }
    throw error;
  }
}

/** What serves preview source `source` started in `tree`, and waited on ({@link wakeSource}). */
async function startSource(
  tree: Tree,
  source: Extract<PreviewSource, { port: number }>
): Promise<void> {
  if (source.stage && workspaceIdKind(tree.ref.id) === "design") {
    await rootStage(tree, tree.folder, "a preview's request");
  } else if (source.stage) {
    await storyStage(
      tree,
      storyPath(tree, join(source.stage.dir, source.stage.file)),
      "a preview's request"
    );
  } else if (source.serve) {
    await servedOn(
      tree,
      { ...source.serve, port: source.port },
      "a preview's request"
    );
  }
}

/**
 * Workspace `workspace` on this machine, whole: one being cut is waited for
 * (workspace-cuts.ts). {@link WorkspaceNotHere} when it has no record, when
 * it is being put away ({@link closing}), or when an agent's end cut its cut
 * short (interrupted-cut.ts), which its next cut makes whole.
 */
async function sourceWorkspace(workspace: string): Promise<WorkspaceRef> {
  await cutEnded(workspace);
  const ref = (await workspaceRefs()).find((one) => one.id === workspace);
  if (
    !ref ||
    closing.has(workspace) ||
    (await cutMark(workspace).catch(() => undefined))
  ) {
    throw new WorkspaceNotHere(`No workspace ${workspace} is on this machine.`);
  }
  return ref;
}

/**
 * Whether the stage a preview source names could be woken here, short of
 * waking it: known to this daemon, or its workspace on this machine, or
 * being cut here, to start it in. {@link WorkspaceNotHere} when neither is; nothing for a
 * source no stage serves (agent preview.ts `pinged`).
 */
export async function sourceWakes(source: PreviewSource): Promise<void> {
  const key = keyOf(source);
  if (
    !(key && "port" in source && source.workspace) ||
    stages.has(key) ||
    isBeingCut(source.workspace)
  ) {
    return;
  }
  await sourceWorkspace(source.workspace);
}

/**
 * Whether what a preview source names answers now: its stage live, or no
 * stage serves it. A socket through one that isn't is refused at once
 * while it wakes (core `notUpYet`), never held through the wake.
 */
export function sourceUp(source: PreviewSource): boolean {
  const key = keyOf(source);
  return key === null || stages.get(key)?.status === "live";
}

/**
 * A preview's request through the stage a source names went unanswered:
 * whether the stage has ended. One that stood live is looked at now, as its
 * next health look would ({@link looked}): a server that ended is started
 * again ({@link crashed}) before the request is answered, never at the next
 * beat up to {@link STAGE_HEALTH_MS} later. False for a stage that still
 * serves, and for a source no stage serves (agent preview.ts
 * `afterRestart`).
 */
export async function sourceEnded(source: PreviewSource): Promise<boolean> {
  const key = keyOf(source);
  const stage = key ? stages.get(key) : undefined;
  if (!stage) {
    return false;
  }
  if (stage.status === "live") {
    const look = await runPromise(healthy(stage));
    // One that serves keeps its restarts' count: only a whole look's time
    // live starts it afresh.
    if (stage.status === "live" && !(look.kind === "answered" && look.value)) {
      looked(stage, look);
    }
  }
  return stage.status !== "live";
}

/**
 * `ask`, a preview's request to its server that is safe to send again, over
 * the restarts of a stage's Vite server: sent once it serves, and again
 * where one cut it ({@link acrossRestarts}), so a page its own client
 * reloaded between two restarts loads, where the browser drew its error
 * page and stayed on it. Sent as it is to a server no stage's Vite is.
 */
export function askedAcrossRestarts<T>(
  source: PreviewSource,
  ask: () => Promise<T>
): Promise<T> {
  const key = keyOf(source);
  const stage = key ? stages.get(key) : undefined;
  return stage
    ? runPromise(acrossRestarts(stage.vite, fromPromise(ask)))
    : ask();
}

/** A viewer opened a socket through a preview of a stage: it stays awake until the answer's release. */
export function sourceViewer(source: PreviewSource): () => void {
  const key = keyOf(source);
  const stage = key ? stages.get(key) : undefined;
  return stage ? viewing(stage) : () => undefined;
}

/** A viewer of `stage` (a socket through its preview, a render's browser): it stays awake, its idle time not counted, until the release. */
function viewing(stage: Stage): () => void {
  stage.viewers += 1;
  stage.lastUse = Date.now();
  stage.lookedAt = Date.now();
  // What keeps a stage awake, said as it changes.
  console.info(
    `[stage] ${shortId(stage.workspace.id)} ${stage.dir}: ${stage.viewers} viewer(s)`
  );
  let released = false;
  return () => {
    if (!released) {
      released = true;
      stage.viewers -= 1;
      stage.lastUse = Date.now();
      console.info(
        `[stage] ${shortId(stage.workspace.id)} ${stage.dir}: ${stage.viewers} viewer(s)`
      );
    }
  };
}

/** Ends one stage and forgets it: its process group, its bridge. */
function stopOne(stage: Stage): void {
  kill(stage);
  bridgeLetGo(stage);
  if (stages.get(stage.key) === stage) {
    stages.delete(stage.key);
  }
}

/** Stops every stage of workspace, design or pin `id`: its archive, or it let go. */
function stopStages(id: string): void {
  for (const stage of [...stages.values()]) {
    if (stage.workspace.id === id) {
      stopOne(stage);
    }
  }
}

/**
 * A preview's server stopped once no artifact is served from it (core
 * `STAGE_SERVE_STOP`): the server on `port` of workspace or place
 * `workspace`, ended and forgotten, as the hub asks when the last artifact
 * served from it is deleted or moved off it. Its tree stays: a workspace's
 * clone is its work item's, and a place's stage clone retires by the
 * hub's workspace sweep once nothing runs in it (stage-clone.ts). Answers
 * whether one ran.
 */
export function stopServed(workspace: string, port: number): boolean {
  const stage = stages.get(serveKey(workspace, port));
  if (stage?.runs.kind !== "serve") {
    return false;
  }
  console.info(
    `[stage] ${shortId(workspace)} ${stageWords(stage)}: stopped, as no artifact is served from it now`
  );
  stopOne(stage);
  return true;
}

/**
 * The pins whose files the hub has yet to move into its own keeping, sent
 * as this machine registers and on each of the hub's workspace sweeps (core
 * `STAGE_PINS`): a pin is a copy of a folder preview this machine made
 * before the hub kept each one's files itself (stage-clone.ts `dropPin`),
 * or a tree an earlier build pinned. Every other pin it holds is let go,
 * its stages stopped first. A design whose folder went while this machine
 * was away goes too (stage-design.ts `designsGone`). One whose removal
 * fails is logged and tried again next time, and the rest go on. Answers
 * how many pins went.
 */
export async function keepPins(moving: readonly string[]): Promise<number> {
  const kept = new Set(moving);
  let gone = 0;
  for (const design of await designsGone()) {
    await unpin(design).catch((error: unknown) =>
      console.warn(
        `[stage] design ${shortId(design)}: its folder is gone, and it could not be let go; the next list tries again: ${error instanceof Error ? error.message : String(error)}`
      )
    );
  }
  for (const { pin } of await pinsHeld()) {
    if (kept.has(pin)) {
      continue;
    }
    try {
      stopStages(pin);
      await dropPin(pin);
      gone += 1;
    } catch (error) {
      console.warn(
        `[stage] pin ${shortId(pin)}: the hub keeps its files now, and it could not be let go; the next list tries again: ${error instanceof Error ? error.message : String(error)}`
      );
    }
  }
  return gone;
}

/** Design tree `tree` let go once its artifact is gone (core `STAGE_UNPIN`): every stage running in it stopped, then its stage's own files removed. */
export async function unpin(tree: string): Promise<void> {
  stopStages(tree);
  await dropDesign(tree);
}

/**
 * The daemon's end: every stage is ended. A stage speaks to this daemon alone
 * (its stdout), so none is left running. The next daemon starts none of them
 * as it starts: each starts on its first use, a preview's request, a viewer,
 * an agent's read or the hub's serve call (`wakeSource`, `ensureStage`,
 * `ensureServed`), as a stage asleep does. Starting each that answered at the
 * restart started every pin's server and stage host again at every agent
 * start, 13 times on build-box on 19 Nov, each a load spike of its own.
 */
const endStages = (): void => {
  for (const stage of [...stages.values()]) {
    stopOne(stage);
  }
};

/** Each project's compiles made as its default branch comes in ({@link keepMade}), and {@link endStages} as the agent's layer closes (agent-layer.ts), before the supervisor detaches. */
export const StagesLayer = Layer.effectDiscard(
  Effect.andThen(
    Effect.acquireRelease(
      Effect.sync(() => keepMade(compileDesigns)),
      (letGoOf) => Effect.sync(letGoOf)
    ),
    Effect.addFinalizer(() => Effect.sync(endStages))
  )
);
