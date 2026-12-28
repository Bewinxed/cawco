/**
 * The OpenCode adapter, on OpenCode 2.0 (`@opencode/cli` and
 * `@opencode/client`, both pinned at core `OPENCODE_VERSION`).
 *
 * OpenCode is server-first: a headless `opencode serve` owns its sessions,
 * and the client is a typed Promise API over its HTTP surface and its one
 * event feed. This adapter keeps one server for the machine and one for each
 * CawCo account a session runs on, each under the session keeper (sessiond),
 * each on its own data dir and so its own database (settled #6), each with a
 * password of its own (settled #5). A session is addressed by the server's
 * session id; a spawn creates one, re-opens a stored id (`resume`), or forks
 * one (`resume.fork` / `resume.atMessage`). A session lives in one server's
 * database at a time: one that moves to another account's server is moved
 * there whole, by export and import (settled #7).
 *
 * Every server loads CawCo's v2 plugin (`opencode-plugin.ts`) and takes no
 * session in a location where it has not loaded it (the gate fails closed),
 * and no prompt before the location's MCP servers have connected.
 * One subscription per server generation carries every session's events
 * (`opencode-session.ts` turns them into frames).
 */

import { createHash, randomBytes } from "node:crypto";
import { existsSync, readFileSync, realpathSync } from "node:fs";
import {
  lstat,
  readdir,
  readFile,
  realpath,
  rm,
  stat,
  symlink,
} from "node:fs/promises";
import { hostname } from "node:os";
import { basename, dirname, join, relative } from "node:path";
import { isGone } from "@cawco/core/absent";
import { providersOpenedBy } from "@cawco/core/accounts";
import { type BackoffPolicy, backoffWait } from "@cawco/core/backoff";
import type { RestartHold } from "@cawco/core/binary-updates";
import {
  BEAT_MS,
  type Bounded,
  fetchHeard,
  readWhileLive,
  readWithin,
} from "@cawco/core/bounded";
import { canonicalJson } from "@cawco/core/canonical-json";
import { CAWCO_ENV } from "@cawco/core/cawco-env";
import { detach } from "@cawco/core/detach";
import { backoffSchedule } from "@cawco/core/effect/backoff-schedule";
import {
  boundedRead,
  boundedWhileLive,
  Unanswered as UnansweredRead,
} from "@cawco/core/effect/bounded";
import { type Join, makeJoin } from "@cawco/core/effect/join";
import { lookUntil } from "@cawco/core/effect/poll";
import type {
  FleetHoldings,
  FleetItemState,
  FleetMcpConfig,
  FleetMcpServer,
  FleetSyncReport,
  PlacedFleetConfig,
} from "@cawco/core/fleet";
import { mcpFleetState } from "@cawco/core/fleet";
import { makeFolder } from "@cawco/core/folders";
import type {
  HarnessCapabilities,
  HarnessReport,
  SignInFault,
} from "@cawco/core/harness";
import {
  CUSTODY_HELD,
  cleanStartRefusal,
  offeredMode,
} from "@cawco/core/harness";
import type { ModelInfo } from "@cawco/core/harness/kinds";
import { OPENCODE } from "@cawco/core/harness/opencode";
import {
  opencodeConfigOf,
  opencodeCredentialValue,
  opencodeFleetMcpOf,
  opencodeForkCopiesOf,
  opencodeWordsByKeyOf,
} from "@cawco/core/harness/opencode-wire";
import { isRecord } from "@cawco/core/is-record";
import { makeLock } from "@cawco/core/keyed-lock";
import { LONG_CALL_WALL_MS } from "@cawco/core/long-calls";
import { syncSection } from "@cawco/core/loop-watch";
import { machineLabel } from "@cawco/core/machine-names";
import {
  claudeSkillsDir,
  credentialAccountIds,
} from "@cawco/core/paths/claude";
import { fleetMemoryFile } from "@cawco/core/paths/fleet";
import {
  opencodeAccountHome,
  opencodeDatabases,
  opencodeDataDir,
  opencodeRecordFile,
  opencodeViewHome,
  opencodeViewsDir,
} from "@cawco/core/paths/harnesses";
import { xdgDataHome } from "@cawco/core/paths/roots";
import {
  workspaceScratchDir,
  workspaceSpillDir,
} from "@cawco/core/paths/workspace";
import type { SpawnPayload } from "@cawco/core/protocol";
import { watchTreeCpu } from "@cawco/core/run-captured";
import {
  CONTROL_FOLDER_COMMANDS,
  CONTROL_MODEL_CATALOG,
  type RanConversation,
} from "@cawco/core/session/controls";
import { serverEnvironment } from "@cawco/core/session-env";
import type {
  NeutralSessionInfo,
  SessionMessage,
  StoredRun,
} from "@cawco/core/session-messages";
import type { ProcSpec } from "@cawco/core/sessiond";
import { shortId } from "@cawco/core/short-id";
import { parseRecord, writeStateFile } from "@cawco/core/state-file";
import { ModelInfoSchema, SignInFaultSchema } from "@cawco/core/stored-shapes";
import { HOUR_MS, secondsOf } from "@cawco/core/time";
import type { TranscriptWindow, WindowAsk } from "@cawco/core/transcript-types";
import { unhandled } from "@cawco/core/unhandled";
import { contactWords } from "@cawco/core/words/contact";
import { harnessRefusedWords, harnessWords } from "@cawco/core/words/harness";
import {
  opencodeMoveUnconfirmedSentence,
  opencodeSignInFaultWords,
  personSignInOverSentence,
} from "@cawco/core/words/harness-lines";
import {
  configNotAppliedSentence,
  serverNotAnnouncedSentence,
} from "@cawco/core/words/opencode-waits";
import { stopRefusedWords } from "@cawco/core/words/session-ends";
import type { CommandsEnd } from "@cawco/core/words/work";
import type { WorkspaceRef } from "@cawco/core/workspace/controls";
import type {
  FormInfo,
  IntegrationListOutput,
  SessionInfo,
  SessionMessageAssistantTool,
  SessionMessageInfo,
  V2Event,
} from "@opencode/client";
import {
  Cause,
  Deferred,
  Duration,
  Effect,
  Exit,
  Latch,
  Option,
  Schedule,
  Schema,
  Semaphore,
} from "effect";
import { z } from "zod";
import type {
  OpencodeAccountsHost,
  OpencodeOwnCredential,
} from "../agent-ports";
import { sessionCommandsBelow } from "../boundary/processes";
import { endSessionWork } from "../boundary/work";
import { CHROME_DEVTOOLS } from "../browser/door";
import { textOf } from "../byte-names";
import { toolVersion } from "../capabilities";
import { dropExcluded, excludedIn, gitIn } from "../checkout-exclude";
import {
  type Absence,
  absentAnywhere,
  absentFrom,
  conversationMissing,
  folderShut,
  forgetStoresIn,
  lookAt,
  type NamedStore,
  namedIn,
  notHeld,
  provenAbsent,
  type StartPlace,
  type Store,
} from "../conversation-store";
import {
  every,
  later,
  runFork,
  runPromise,
  runPromiseExit,
  thrownOf,
} from "../daemon-runtime";
import { harnessMcpUrl } from "../delegation";
import { sessionFleetDenials } from "../denied-tools";
import { memoryState, syncMemory } from "../fleet";
import { hookStatesInSet, syncedHarnessSet } from "../fleet-harness-set";
import { apartSignedOut, readFleetMcpSet, signedOutOf } from "../fleet-mcp-set";
import type { FleetPart } from "../fleet-parts";
import { placeSets } from "../fleet-place-set";
import { GATE_FORM_ENV, gateForm, LAUNCH_FLAGS } from "../gate-form";
import { sessionGitEnv } from "../git-credential";
import type {
  Harness,
  HarnessContext,
  HarnessSession,
  ServerCustody,
  ServerStop,
  ServerStopRequest,
  SessionCarry,
  SomeControls,
  StartAsk,
  TranscriptSpan,
} from "../harness";
import {
  HarnessRecoveryRefused,
  noCarry,
  ReattachFailed,
  ReattachSilent,
  SessionAddressRefused,
} from "../harness";
import type { HarnessCli } from "../harness-cli";
import {
  readJson,
  readJsonOrLeave,
  readOwnJson,
  writeJson,
} from "../json-file";
import { KeeperPool } from "../keepers";
import { launchedWith, owedSkills } from "../launch-skills";
import { enterSpawn, inView, overlaySync, viewMember } from "../layer";
import { isMachineAgent } from "../machine-agent";
import { fleetMcpMoved, MCP_CONNECT_MS } from "../mcp-status";
import { gaugeTables } from "../memory";
import { readOwn, takeOwn } from "../own-tree";
import { probeStarted } from "../probe-count";
import { opencodeServerServes } from "../proc-id";
import {
  onAccountCredential,
  opencodeAccountEnv,
  opencodeCredentialsOf,
  opencodeOwnChanges,
  opencodeOwnCredentialRows,
  opencodeOwnIntegrations,
  opencodeOwnSignInTypes,
  readHeld,
} from "../provider-accounts";
import { withAccountReads } from "../provider-usage";
import { asThrown, fromPromise, type Rejected } from "../rejected";
import { fenced } from "../restart";
import { ServersAtRest } from "../session-servers";
import type { ProcessExit, SessiondClient } from "../sessiond-client";
import { listStandIns } from "../stand-ins";
import { OpencodeServerFactsSchema } from "../stored-shapes";
import { storeRead, storeWork } from "../stores/client";
import type { SessionQuery, StoredSession } from "../stores/opencode-reads";
import type { KeptSignIns } from "../stores/opencode-sign-ins";
import { onToolsMoved, toolGate } from "../tools";
import { workspaceRefs } from "../workspace-records";
import { FULL_CAPABILITIES } from "./capabilities";
import {
  dropHarnessUserLayer,
  type FleetSidecar,
  readSidecar,
} from "./fleet-common";
import { neutralSubagentChange } from "./neutral-subagents";
import { type ActivitySnapshot, OpencodeActivity } from "./opencode-activity";
import {
  answerOf,
  assertPluginLoaded,
  at,
  type BackgroundRun,
  backgroundRuns,
  CAWCO_MCP_SERVER,
  endCommands,
  endJobs,
  endRun,
  endRuns,
  errorText,
  heardFetch,
  heldSession,
  holdsCommand,
  type McpNotConnected,
  notAnswered,
  notFound,
  OPENCODE_BIN,
  OPENCODE_SPEC,
  type OpencodeClient,
  opencodeBinary,
  opencodeClient,
  opencodeSlashCommands,
  pluginGone,
  type ServerLife,
  sessionIdOf,
  subagentsRunning,
  unreachable,
  waitForMcp,
} from "./opencode-client";
import { runAbortable } from "./opencode-effect";
import { isExportList, opencodeFolderCarry } from "./opencode-folder";
import {
  catalogLaunchEnv,
  holdsCatalog,
  opencodeModels,
} from "./opencode-models";
import { PERSON_COPY, personSignInsRpc } from "./opencode-person-sign-ins";
import {
  buildPlugin,
  OPENCODE_DIR,
  OPENCODE_FLEET_MCP,
  OPENCODE_QUIET_DIR,
  pluginSource,
  prunePlugins,
  retireV1Plugins,
  writePlugin,
} from "./opencode-plugin";
import {
  CAWCO_ASKS,
  CAWCO_DENIES,
  type OpencodeRule,
  PLAN_EDITS,
} from "./opencode-rules";
import {
  isV1,
  launchOf,
  OpencodeServerOwner,
  readV1Activity,
  type ServerIdentity,
  type ServerLaunch,
  type ServerStart,
  type StrayServer,
  serverLife,
  unrecordedServers,
} from "./opencode-server";
import {
  askOpencode,
  forgetBackground,
  type GateEvent,
  isGate,
  isMessageOf,
  movedAsideBy,
  NO_SESSION,
  NO_WORKFLOW_SKILLS,
  OpencodeSession,
  opencodeCatalog,
  opencodeDenyRules,
  splitModel,
  turnWasOpen,
} from "./opencode-session";
import { type Press, StopPresses } from "./opencode-silence";
import { opensTurn, toTranscript } from "./opencode-transcript";
import { signalOfExit, stderrSaid } from "./process-exit";
import { sessionOpened } from "./session-opened";

/** A reattach's read the server did not answer in time: undecided, so the reattach tries again, within its budget (`#recover`). */
class ReattachUnanswered extends Schema.TaggedError<ReattachUnanswered>()(
  "ReattachUnanswered",
  { message: Schema.String }
) {}

/** A location's release put off: the server runs something there, or the adapter is mid-operation. */
class ReleaseDeferred extends Schema.TaggedError<ReleaseDeferred>()(
  "ReleaseDeferred",
  { directory: Schema.String }
) {}

/** A generation's event feed that did not come up, or came up and dropped: its pump connects again on the house backoff. */
class FeedDown extends Schema.TaggedError<FeedDown>()("FeedDown", {
  generation: Schema.String,
}) {}

interface RecoveryRound {
  attempt: number;
  generations: Promise<ServerIdentity[]>;
  token: object;
}

interface RecoveryWave {
  pending: number;
  round?: RecoveryRound;
}

/** How often a session whose request never arrived looks whether its server ended, and for how long: the 15 s a server is given to end (opencode-server.ts `TERM_GRACE`). Ours. */
const SERVER_LOST_LOOK = { every: 200, deadlineMs: 15_000 } as const;

/** How long a stop gives a server to end what its session runs: half of what the hub waits for a stop's answer (core `QUIET_MS`), so the answer says why. Ours. */
const TURN_END_MS = 15_000;

/** What became of a server's process, in words said after its name. */
const serverEndWords = (end: ProcessExit): string =>
  harnessWords.serverEnded(signalOfExit(end), end.code, stderrSaid(end.stderr));

/** How long a location's plugin list is let rest between two reads when one failed. Ours: a server on this machine answers in milliseconds, or is ending. */
const GATE_LOOK_MS = 250;

/** How long the 1.x cutover waits before it asks a 1.x server still running to retire again. Ours. */
const V1_RETIRE_LOOK_MS = 5000;

/** A config's revision as a status line or a log line names it: the first 8 hex characters of its digest. */
const revisionOf = (hash: string | null | undefined): string | undefined =>
  // @limit measured: 8 hex characters are 32 bits of SHA-256; a revision is named in a status line or a log line, never looked up, so two collide after about 2^16 revisions
  hash?.slice(0, 8);

/** `folder` with its links followed, as OpenCode names a session's; as it was given when it is gone. */
const realFolder = (folder: string): string => {
  try {
    return realpathSync(folder);
  } catch {
    return folder;
  }
};

const OPENCODE_CONFIG = join(OPENCODE_DIR, "opencode.json");
const OPENCODE_SIDECAR = opencodeRecordFile("fleet.json");

/**
 * The fleet's memory, in CawCo's own file (core `fleetMemoryFile`), which
 * each session takes as an instruction entry (opencode-session.ts
 * `instructionEntries`); no `opencode` the person starts reads it.
 */
const OPENCODE_MEMORY = fleetMemoryFile();

/**
 * What earlier versions wrote the fleet's memory and skills into: OpenCode's
 * own global instructions file, which every `opencode` loads ("OpenCode
 * loads the global file followed by every `AGENTS.md` from the current
 * workspace directory toward the home directory",
 * opencode.ai/v2/docs/instructions), and its global skills dir. Taken back
 * out once (fleet-common.ts `dropHarnessUserLayer`).
 */
const USER_LAYER_WRITES = {
  memory: join(OPENCODE_DIR, "AGENTS.md"),
  skills: join(OPENCODE_DIR, "skills"),
};

/**
 * The static policy every server is launched with
 * (`OPENCODE_CONFIG_CONTENT`), in 2.0's native shape: ask before a shell
 * command or an edit (`write` and `patch` ask as `edit`), beside which the
 * person's own rules keep their force (opencode-rules.ts), never run a `wf-*`
 * skill, no built-in web fetch or search: fleet policy is the Firecrawl
 * and Exa MCP servers, and none of the tools that reach other sessions
 * ({@link CAWCO_DENIES}). 2.0 starts from allowing everything and the
 * last rule that matches decides (opencode.ai/v2/docs/permissions).
 *
 * Its `plan` agent, its Plan mode, edits nothing: an agent's own rules come
 * after the configs', CawCo's ask among them, which would have put each edit
 * to the person ({@link PLAN_EDITS}). It runs whatever the fleet's step lists
 * are (core own-tools.ts): 2.0 has no list, and no tool that enters the mode.
 *
 * Its automations are off (`automations`, on by default since 2.4.0): a
 * timer, a cron or a pushed event would start turns in its server that the
 * hub can neither see nor cancel, where a wake a session sets for itself is a
 * wait on a step of its plan (core delegate-types.ts `SCHEDULES_DENIED`). A
 * server whose config has them off never takes the scheduler's lease
 * (core/src/automation.ts), so the person's own `opencode` on the same
 * database goes on running theirs.
 */
const STATIC_POLICY = {
  automations: false,
  permissions: [...CAWCO_ASKS, NO_WORKFLOW_SKILLS, ...CAWCO_DENIES],
  agents: { plan: { permissions: PLAN_EDITS } },
} as const;

/** The launch flag naming the plugin version a server loads. */
const PLUGIN_FLAG = "CAWCO_PLUGIN";
/** The launch flag naming the disk config a server read as it started. */
const CONFIG_FLAG = "CAWCO_CONFIG";

/**
 * What every server is launched with, whatever its account: no self-update
 * under a pinned fleet, no file watcher, and two of its experiments off
 * whatever the person's config or `OPENCODE_FLAGS` says. `full_codemode` lets
 * a program read and write files itself (`Bun.file`, core/src/codemode/bun.ts)
 * and `machines` lets any path name another machine: both act in the server,
 * outside every boundary, with no tool call for CawCo's plugin to judge. The
 * last entry naming a flag decides (core/src/flag/resolve.ts).
 *
 * The watcher: on macOS OpenCode's watcher
 * holds FSEvents streams over each session's dir and its `.git`, and over
 * every dir from the session's up to `/` (read from a server's own
 * FSEventStreamCreate calls, probe-kit `fsevents-scope`), so fseventsd
 * queued it every event on the volume; CawCo reads none of the file events
 * it drives. 2.6.7 reads `filewatcher: !truthy(process.env.
 * OPENCODE_FILEWATCHER_DISABLE ?? process.env.OPENCODE_DISABLE_FILEWATCHER)`
 * (packages/cli/src/server-process.ts). Its file
 * index (fff), which its glob and grep tools search, keeps its own stream
 * over the session's dir.
 */
const SERVER_ENV: Readonly<Record<string, string>> = {
  OPENCODE_DISABLE_AUTOUPDATE: "1",
  OPENCODE_DISABLE_FILEWATCHER: "1",
  OPENCODE_FLAGS: [process.env.OPENCODE_FLAGS, "-full_codemode", "-machines"]
    .filter(Boolean)
    .join(","),
};

/**
 * How one server is launched: `opencode serve` under the keeper, with its
 * launch config, no self-update under a pinned fleet, the model catalog the
 * agent holds (opencode-models.ts), and its sessions' git reaching the hub's
 * remote as each session (git-credential.ts). Its launch
 * flags name the gate form its plugin judges with ({@link gateForm}), the
 * plugin version it loads and the disk config it read: a server started on
 * other flags fails its launch check and is replaced at rest, its sessions
 * moving over as each comes to rest.
 */
const serverLaunch = async (
  config: Record<string, unknown>,
  pluginDir: string,
  diskHash: string | null,
  env: Record<string, string> = {}
): Promise<ServerLaunch> => ({
  spec: {
    command: (await opencodeBinary()) ?? OPENCODE_BIN,
    args: ["serve", "--hostname=127.0.0.1", "--port=0"],
    env: {
      OPENCODE_CONFIG_CONTENT: JSON.stringify(config),
      ...SERVER_ENV,
      ...catalogLaunchEnv(),
      ...sessionGitEnv(),
      ...env,
    },
  },
  flags: {
    [GATE_FORM_ENV]: gateForm("opencode", pluginSource(await buildPlugin())),
    [PLUGIN_FLAG]: pluginDir,
    // @limit measured: 16 hex characters are 64 bits of SHA-256; the configs one machine's server has run, so two collide after about 2^32 names
    [CONFIG_FLAG]: `${diskHash ?? "none"}/${createHash("sha256").update(JSON.stringify(config)).digest("hex").slice(0, 16)}`,
  },
});

/**
 * What a server's start depends on, as it stands now: its launch (binary
 * path, config content and the disk config's hash, environment, an
 * account's credential), and the stamps a launch does not carry: the binary
 * at that path (an upgrade in place), the config file (a touch counts), and
 * the database OpenCode 2.0 keeps its own sign-in in, in that server's data
 * home. A start refused on these is asked again only once one of them
 * changes (OpencodeServerOwner `ServerStart`).
 */
const startInputs = async (launch: ServerLaunch): Promise<string> => {
  const stamp = async (path: string): Promise<string> => {
    const found = await stat(path).catch(() => undefined);
    return found ? `${found.size}:${found.mtimeMs}` : "none";
  };
  const dataHome = launch.spec.env?.XDG_DATA_HOME;
  const data = dataHome ? join(dataHome, "opencode") : opencodeDataDir();
  return JSON.stringify([
    launchOf(launch),
    launch.spec.command,
    await stamp(launch.spec.command),
    await stamp(OPENCODE_CONFIG),
    await stamp(OPENCODE_FLEET_MCP),
    await stamp(join(data, "opencode.db")),
    // A sign-in written since the last checkpoint moves only its log.
    await stamp(join(data, "opencode.db-wal")),
  ]);
};

/**
 * How long an OpenCode server, the machine's or an account's, runs on once
 * no session is on it. Ours: a session at rest is already kept attached for
 * half an hour before it sleeps, so the server is free only once its
 * sessions slept, ended or moved off it; five more minutes cover a session
 * woken or moved straight back, and no longer is memory held for nobody.
 */
const SERVER_IDLE_MS = 5 * 60_000;

/** How often a command that keeps its session on a replaced server is looked for again. Ours: the look reads every folder that server has loaded and the machine's processes, and nobody waits on the session's move. */
const WORK_LOOK_MS = 15_000;
/** How many of a stored session's newest messages are read for the model it last answered on ({@link OpencodeHarness.storedRun}). Ours: a turn's tool calls stand between two answers. */
const STORED_RUN_TAIL = 40;

/**
 * How often the machine is read for CawCo's OpenCode servers that no record
 * names. Ours: one is left only by an agent that ended as it started it, or
 * by a lost record, which the next agent reads for as it starts, and each
 * read lists every process on the machine.
 */
const STRAY_SWEEP_MS = 5 * 60_000;

/**
 * An account's server data dir made ready to start in: its snapshot dir the
 * machine's, where OpenCode keeps each project's undo history, so a
 * session's undo follows it to any server it moves to (settled #7: a
 * modification reverts across servers only with one shared snapshot dir).
 * The account's credential as 1.x kept it there (`auth.json`, written by the
 * agent for 1.x's own sign-in code) is removed: 2.0 takes it through its API
 * ({@link putCredential}), and a database 2.0 makes new
 * never reads that file. A 1.x account server kept no database here; it
 * used the machine's.
 */
const prepareAccountServer = (account: string): Promise<void> =>
  prepareHome(opencodeAccountHome(account));

/**
 * A data home of a server of its own (an account's, a view's) ready for it:
 * its `opencode` dir, owner-only, and no `auth.json` (its credential goes
 * through its API). An account's links the machine's snapshot dir in, so
 * undo follows a session that moves between servers of the person's folders.
 * A view's keeps snapshots of its own (`shared` false): its server sees the
 * folder as the view has it, at the path the person's own servers snapshot
 * it at, and the two trees never share one history.
 */
const prepareHome = async (home: string, shared = true): Promise<void> => {
  const dir = join(home, "opencode");
  await makeFolder(dir, { mode: 0o700 });
  await rm(join(dir, "auth.json"), { force: true });
  if (!shared) {
    return;
  }
  const snapshots = join(opencodeDataDir(), "snapshot");
  await makeFolder(snapshots);
  const link = join(dir, "snapshot");
  const found = await lstat(link).catch(() => undefined);
  if (!found?.isSymbolicLink()) {
    await rm(link, { recursive: true, force: true });
    await symlink(snapshots, link);
  }
};

/** How the homes record names a view's server ({@link homeOf}). */
const VIEW_HOME = "view:";

/**
 * The server whose database holds a session, as the homes record names it:
 * "" the machine's, an account's id for that account's, or `view:<id>` for
 * the server workspace `<id>`'s Linux view runs (`view:<id>/<account>` for
 * its sessions on an account).
 */
const homeOf = (account: string | undefined, view?: string): string => {
  if (view !== undefined) {
    return `${VIEW_HOME}${view}${account === undefined ? "" : `/${account}`}`;
  }
  return account ?? "";
};

/** A homes record's entry read back ({@link homeOf}): its account and view. */
const homeParts = (
  home: string
): { account: string | undefined; view?: string } => {
  if (!home.startsWith(VIEW_HOME)) {
    return { account: home || undefined };
  }
  const [view = "", account] = home.slice(VIEW_HOME.length).split("/");
  return { account, view };
};

/**
 * The slot of a stray whose home can't be told: one of its own, no account's,
 * so no session's stop or start ever asks it, and it is ended once idle as
 * any other retired server is.
 */
const UNPLACED = "unplaced";

/**
 * The home a stray server serves: what its keeper's name for it says
 * ({@link opencodeServerServes}), else the one whose data home it was started
 * on, the machine's, an account's ({@link opencodeAccountHome}) or a view's
 * ({@link opencodeViewHome}). An account or workspace since removed is still
 * its home: nothing is started there, and the server is ended once idle.
 */
const homeOfStray = ({ dataHome, identity }: StrayServer): string => {
  const serves = opencodeServerServes(identity.procId);
  if (serves) {
    return homeOf(serves.account, serves.workspace);
  }
  if (dataHome === undefined || dataHome === xdgDataHome()) {
    return homeOf(undefined);
  }
  const account = basename(dataHome);
  if (dataHome === opencodeAccountHome(account)) {
    return homeOf(account);
  }
  const [view = "", , viewAccount] = relative(
    opencodeViewsDir(),
    dataHome
  ).split("/");
  return dataHome === opencodeViewHome(view, viewAccount)
    ? homeOf(viewAccount, view)
    : homeOf(UNPLACED);
};

/**
 * A view's server's spawn: entered into the workspace's view while it runs
 * (layer.ts `enterSpawn`), so its file tools read and write the folder as
 * the view has it, never the person's folder beneath; on the host while it
 * does not run, a server that only reads or moves the view's sessions, which
 * no session ever runs in ({@link OpencodeHarness.#ensureView}).
 */
const enterView = (view: string, spec: ProcSpec): ProcSpec =>
  viewMember(view) ? enterSpawn(view, spec) : spec;

/** The workspace whose Linux view a session works in, when it is one. */
const viewOf = (ctx: HarnessContext): string | undefined =>
  ctx.workspace && overlaySync(ctx.workspace) ? ctx.workspace : undefined;

/**
 * The hub's MCP server as 2.0 configures a remote server (`mcp.servers.<name>`).
 * `execution` bounds every tool call ("`execution` | 12 hours | Tool calls,
 * prompt retrieval, and resource reads", opencode.ai/v2/docs/mcp-servers), and
 * 2.6.7's client passes it to the MCP SDK's `callTool` without
 * `resetTimeoutOnProgress`, so the hub's progress heartbeat does not extend
 * it. Set to CawCo's long-call wall clock, a call here runs as long as the
 * same call from Claude Code (agent delegation.ts `delegationMcp`).
 */
const cawcoMcp = () => ({
  type: "remote" as const,
  url: harnessMcpUrl("/mcp/cawco"),
  oauth: false as const,
  timeout: { execution: LONG_CALL_WALL_MS },
});

/** How long a fleet report's wait lets the config rest between two looks. Ours. */
const CONFIG_LOOK_MS = 250;

/**
 * How long one session's reattach goes on trying a server it cannot reach
 * (a refused connection, a timeout: a generation restarting) before it is
 * that session's failure. Our call: a server restart takes seconds, and two
 * minutes outlasts it many times over. Never forever: a reattach that never
 * ends holds that session, and once held a whole machine's custody.
 */
const RECOVERY_BUDGET_MS = 120_000;

/** How many questions in a row a server that stands still has left unanswered before it is ended. Ours: a computer's sleep cuts one or two short, never four one after another. */
const SILENT_QUESTIONS = 4;
/**
 * A reattach's tries: from 1 s, doubling to 30 s, for
 * {@link RECOVERY_BUDGET_MS}. The longest wait is our call: a server that
 * has not answered in half a minute is not hurried by a faster ask, and a
 * machine's worth of sessions asking every 5 s kept a loaded machine busy
 * (2026-10-23 20:20, build-box: 369 reattaches, 5,166 retries).
 */
const RECOVERY_TRIES: BackoffPolicy = {
  firstMs: 1000,
  mostMs: 30_000,
  giveUp: { afterMs: RECOVERY_BUDGET_MS },
};

/**
 * A directory's deferred release, tried again: from 30 s, doubling to 10
 * min, ten times; then the location is left loaded until the next release
 * asks for it. Ours: a held turn or a recovery is over in minutes, not
 * seconds.
 */
const DIRECTORY_RELEASES: BackoffPolicy = {
  firstMs: 30_000,
  mostMs: 10 * 60_000,
  giveUp: { afterTries: 10 },
};

/**
 * A server's event feed, opened again after it ended or dropped: from 1 s,
 * doubling to 30 s.
 */
const EVENT_FEED: BackoffPolicy = {
  firstMs: 1000,
  mostMs: 30_000,
  giveUp: {
    never:
      "the event feed is every OpenCode session's only word from its server; it stops when the server does",
  },
};

/**
 * The fingerprint of the machine's `opencode.json`: the whole document,
 * canonical, and the static policy. A running server reloads a changed
 * `opencode.json` in its booted locations itself ({@link syncOpencodeMcp});
 * CawCo still replaces the server on a change, as on a launch-config one,
 * so the generation answering is one whose start was checked against this
 * hash (its `CAWCO_CONFIG` launch flag).
 */
const configHash = (config: unknown): string =>
  createHash("sha256")
    .update(canonicalJson({ config, _policy: STATIC_POLICY }))
    .digest("hex");

/**
 * The fleet servers a generation is launched on ({@link fleetServers}), as a
 * digest: two generations launched with the same one start the same
 * servers in a location, so a reading of one is a reading of the other
 * ({@link OpencodeHarness.#takenReading}).
 */
const fleetDigest = (fleet: Record<string, unknown>): string =>
  // @limit measured: 16 hex characters are 64 bits of SHA-256; the configs one machine's server has run, so two collide after about 2^32 names
  createHash("sha256").update(canonicalJson(fleet)).digest("hex").slice(0, 16);

/**
 * What a status read says of chrome-devtools without reading it. OpenCode
 * reaches it only in a workspace's location, through that workspace's MCP
 * gate, which runs it through the workspace's browser door; the plugin
 * removes it from every other location, whose gate is the folder's, shared
 * by its sessions. The read runs in the machine server's own location,
 * which is no workspace's, so it holds none to read.
 */
const DOOR_ONLY: FleetItemState = {
  state: "applied",
  detail:
    "OpenCode reaches it only in a workspace's location, through that workspace's MCP gate.",
};

/**
 * What a status read says of a fleet server while no OpenCode server runs
 * here: written into the launch config the next one starts on, which
 * connects it then. No server is started to read it.
 */
const UNSERVED: FleetItemState = {
  state: "applied",
  detail:
    "In OpenCode's config here; OpenCode connects it when a session starts.",
};

/**
 * `names` split into those a status read reads and what is said of the
 * rest without starting them: one the hub holds no sign-in for
 * ({@link apartSignedOut}), and chrome-devtools ({@link DOOR_ONLY}).
 */
const apartUnread = async (
  names: string[]
): Promise<{ read: string[]; said: Record<string, FleetItemState> }> => {
  const { read, signedOut } = apartSignedOut(names, await readFleetMcpSet());
  return {
    read: read.filter((name) => name !== CHROME_DEVTOOLS),
    said: {
      ...signedOut,
      ...(read.includes(CHROME_DEVTOOLS)
        ? { [CHROME_DEVTOOLS]: DOOR_ONLY }
        : {}),
    },
  };
};

let quietMade: Promise<void> | null = null;

/**
 * {@link OPENCODE_QUIET_DIR}, made on the first read that goes there: the
 * location a read of a server's own (its config sources, models,
 * integrations) is asked in, which starts no MCP server.
 */
const quietDir = async (): Promise<string> => {
  quietMade ??= makeFolder(OPENCODE_QUIET_DIR).then(
    () => undefined,
    (error: unknown) => {
      quietMade = null;
      throw error;
    }
  );
  await quietMade;
  return OPENCODE_QUIET_DIR;
};

/**
 * The machine's opencode.json's text as OpenCode reads it: `{}` when there
 * is none, as OpenCode starts with no config of the person's (config
 * discovery skips a file not there), else the file's; null when it cannot be
 * read. A fresh machine has none (edge-runner, 2026-11-06: only a 0.x
 * `config.json`), and taking that for a malformed config left its OpenCode
 * converging nothing: every fleet MCP server "OpenCode did not load its new
 * config: malformed config", its account servers never squared.
 */
const readDiskConfig = (): Promise<string | null> =>
  readFile(OPENCODE_CONFIG, "utf8").catch((error: unknown) =>
    isGone(error) ? "{}" : null
  );

/**
 * Every write of the machine's opencode.json goes through here and says who
 * wrote it, so a hash change the watcher reports can be matched to its writer.
 */
const writeOpencodeConfig = async (
  writer: string,
  config: Record<string, unknown>
): Promise<void> => {
  await writeJson(OPENCODE_CONFIG, config);
  console.info(
    `[opencode] config written by ${writer} hash=${revisionOf(configHash(config))}`
  );
};

const OPENCODE_SESSION_ID = /^ses_/u;

/**
 * Every server call keyed by a caller-supplied session key is guarded here, so
 * a CawCo instance id handed over as a key is refused, loudly, and never sent:
 * two sessions once went unrevivable because the hub resumed them under their
 * instance uuids.
 */
const assertOpencodeKey = (key: string, what: string): void => {
  if (!OPENCODE_SESSION_ID.test(key)) {
    throw new Error(
      `${what}: "${key}" is not an opencode session id (they start with "ses_") — this looks like a cawco instance id`
    );
  }
};

/**
 * The port announcement, parsed agent-side: sessiond hands back the child's
 * stdout lines opaque. 2.0.28 prints `server listening on
 * http://127.0.0.1:<port>` on stdout (settled #5), once, at boot.
 */
const SERVER_ANNOUNCEMENT_URL_PATTERN = /on\s+(https?:\/\/[^\s]+)/u;

const parseServerAnnouncement = (line: string): string | undefined =>
  line.startsWith("server listening")
    ? line.match(SERVER_ANNOUNCEMENT_URL_PATTERN)?.[1]
    : undefined;

interface OpencodeServerAttach {
  procId: string;
  sessiond: SessiondClient;
  signal?: AbortSignal;
  spec: ProcSpec;
}

/** Each keeper connection's server attaches in flight, by procId. */
const pendingServerAttachments = new WeakMap<
  SessiondClient,
  Join<string, string, unknown>
>();

/**
 * Puts `opencode serve` under sessiond and returns the URL it announced. One
 * listener per client/procId: concurrent callers share its whole spawn and
 * replay, which goes on while any of them still waits.
 */
const attachOpencodeServer = (
  options: OpencodeServerAttach
): Promise<string> => {
  let attaches = pendingServerAttachments.get(options.sessiond);
  if (!attaches) {
    attaches = makeJoin();
    pendingServerAttachments.set(options.sessiond, attaches);
  }
  // The promise edge of serverAnnounced, shared by procId.
  return runAbortable(
    attaches.run(options.procId, serverAnnounced(options)),
    options.signal
  );
};

/**
 * {@link attachOpencodeServer}: the server spawned unless it runs, and its
 * announce read from its replay, waited on while the child writes or works
 * (core effect/bounded.ts `boundedWhileLive`): each line it writes to the
 * keeper's ring, and each beat its process tree spends CPU time. The child
 * boots through the keeper, on a cold machine maybe, and a wait let go while
 * it still worked would start a second server; its exit ends the wait.
 */
const serverAnnounced = Effect.fnUntraced(function* (
  options: OpencodeServerAttach
) {
  const { procId } = options;
  const client = options.sessiond;
  // Fresh, not the connect-time welcome: this client is long-lived.
  const listed = () =>
    fromPromise(() => client.list()).pipe(
      Effect.map((list) => list.procs.find((proc) => proc.procId === procId))
    );
  const held = yield* listed();
  if (!held?.alive) {
    yield* fromPromise(() => client.spawnProc(procId, options.spec));
  }
  const pid = held?.alive ? held.pid : (yield* listed())?.pid;
  const announced = (alive: () => void) =>
    Effect.callback<string, Error>((resume, signal) => {
      if (pid !== undefined) {
        watchTreeCpu(pid, alive, signal);
      }
      let settled = false;
      let stop: (() => void) | undefined;
      const settle = (answer: Effect.Effect<string, Error>): void => {
        if (settled) {
          return;
        }
        settled = true;
        stop?.();
        resume(answer);
      };
      // From seq 0: the announce line is printed once, at boot, and a returning
      // agent reads it out of the replay ring long after it was written.
      stop = client.subscribe(
        procId,
        {
          line: (event) => {
            alive();
            const url = parseServerAnnouncement(event.data);
            if (url) {
              settle(Effect.succeed(url));
            }
          },
          exit: (code, endedBy, exited, stderr) => {
            if (settled) {
              return;
            }
            // A server that never announced serves nobody: its end is read here.
            client.release(procId, exited);
            settle(
              Effect.fail(
                new Error(
                  `it ${serverEndWords({ code, signal: endedBy, stderr })}`
                )
              )
            );
          },
          // The ring outran the announce line: the URL is unrecoverable from here.
          reset: (nextSeq) =>
            settle(
              Effect.fail(
                new Error(
                  `[opencode] ${procId}'s replay window lost the port announcement (resumes at ${nextSeq})`
                )
              )
            ),
        },
        0
      );
      // A replay that settled it while subscribing leaves its listener here.
      if (settled) {
        stop();
      }
      return Effect.sync(() => {
        settled = true;
        stop?.();
      });
    });
  return yield* boundedWhileLive(announced).pipe(
    Effect.catch((error) =>
      Effect.fail(
        error instanceof UnansweredRead
          ? new Error(
              serverNotAnnouncedSentence(procId, secondsOf(error.after))
            )
          : error
      )
    )
  );
});

/**
 * A fleet MCP definition, in 2.0's `mcp.servers.<name>` shape. Its `timeout`
 * object overrides OpenCode's own (opencode.ai/v2/docs/mcp-servers
 * "Timeouts": `startup` "Transport connection and server initialization" and
 * `catalog` "Listing tools, prompts, resources…", 30 s each by default): a
 * fleet server slower than that read `Request timed out` on every sync. Both
 * get the fleet's connect window ({@link MCP_CONNECT_MS}), the one Claude
 * Code gets, so a slow server reads the same in either harness. A remote
 * one is written without its headers: CawCo's plugin points every fleet
 * server at the location's MCP gate, which adds them (opencode-plugin-module.ts
 * `settleServer`, mcp-host.ts `gateTarget`), so OpenCode holds none.
 */
const toOpencodeMcp = (config: FleetMcpConfig): Record<string, unknown> => {
  // @limit measured: startup and catalog take the fleet's MCP connect window (mcp-status.ts MCP_CONNECT_MS), the one Claude Code gets
  const timeout = { startup: MCP_CONNECT_MS, catalog: MCP_CONNECT_MS };
  return "url" in config
    ? { type: "remote", url: config.url, oauth: false, timeout }
    : {
        type: "local",
        command: [config.command, ...(config.args ?? [])],
        timeout,
        ...(config.env ? { environment: config.env } : {}),
      };
};

/**
 * When CawCo starts again a fleet server OpenCode holds `failed` and does not
 * itself retry. OpenCode 2.6.7 retries a server it holds a tool list of, at
 * the next call, and one it could not reach, up to six times as steps run;
 * a first start that a remote server answered and refused it leaves failed
 * ("would fail the same way again", packages/core/src/mcp/index.ts
 * `failed`). Every fleet server here is remote, its location's MCP gate
 * (opencode-plugin-module.ts `settleServer`), which answers for a server
 * whose process did not start: exactly the one OpenCode gives up on.
 * `failed` carries only the error's words, so a server that will never start
 * reads as one that was slow once, and both are tried again. Ours: the first
 * try 15 s on (a start that timed out on a loaded machine is usually moments
 * from connecting), then each wait doubled up to 5 min.
 */
const MCP_MENDS = { firstMs: 15_000, mostMs: 5 * 60_000 };

/**
 * How many passes read the fleet's servers again after a change left one
 * unsettled. Each read boots the machine server's location and starts every
 * fleet server there, so a server that never starts (the Mac's `xcode`,
 * 2026-10-22) once cost twelve such boots an hour for as long as the agent
 * ran. Ours: five, at 15, 30, 60, 120 and 240 s, under eight minutes, which
 * outlasts a slow start on a loaded machine; then the reading stands until
 * the fleet's servers or the generation change. While a live session runs,
 * passes go on starting the failed servers in its location, which reading
 * never boots.
 */
const MCP_PASS_READS = 5;

/**
 * How long one `connect` of a fleet server may take to answer: OpenCode
 * answers once its start settles, which is bounded by the `startup` and
 * `catalog` timeouts each is written with ({@link toOpencodeMcp}), plus 30 s
 * of CawCo's own margin for a loaded machine, as {@link MCP_CONNECT_MS}'s
 * status read has.
 */
const MCP_START_AGAIN_MS = 2 * MCP_CONNECT_MS + 30_000;

/** A fleet server's reading that is not a lasting verdict: it is read again until it is. */
const unsettledState = (item: FleetItemState): boolean =>
  item.state === "failed" || item.state === "pending";

const recordOf = (value: unknown): Record<string, unknown> =>
  isRecord(value) ? { ...value } : {};

/** The fleet's servers as the last sync wrote them. */
const fleetServers = async (): Promise<Record<string, unknown>> =>
  recordOf(await readOwnJson(OPENCODE_FLEET_MCP, opencodeFleetMcpOf));

/**
 * The fleet's servers written whole to {@link OPENCODE_FLEET_MCP}, which
 * CawCo's plugin adds to each location as it boots, and none of them in
 * `opencode.json`. OpenCode watches its config dirs from every location of
 * every server running and reloads a changed `opencode.json` there (OpenCode's
 * core/config.ts: `watcher.subscribe(target, requestReload)`, then `reload()`
 * publishes `config.updated`, on which config/plugin/mcp.ts reloads MCP;
 * v2.0.29), so a server named there was started in each booted location of
 * each generation, the one being replaced too, beside the new generation's
 * own start. A location takes them once, as it boots: a changed
 * set starts a new generation ({@link OpencodeHarness.#hashConfig}), and
 * that generation alone runs it, each session taking it as it moves there
 * at rest. The person's `opencode.json` is his: CawCo never makes one, and
 * writes his only to take back out a name it once put there, from its
 * `mcp.servers` and 1.x's flat `mcp.<name>` alike, so his own `opencode`
 * loads only what he configured; CawCo's own server is every server's by
 * its launch config. A server that waits on the person's sign-in is left
 * out until it lands, as every harness leaves it out (fleet-mcp-set.ts
 * `loadedMcpAt`).
 */
const syncOpencodeMcp = async (
  desired: readonly FleetMcpServer[],
  managed: string[],
  report: Record<string, FleetItemState>
): Promise<string[]> => {
  const wanted = desired.filter((server) => server.enabled);
  const names = wanted.map((server) => server.name);
  for (const name of managed) {
    if (!names.includes(name)) {
      report[name] = { state: "removed" };
    }
  }
  const stored = await readJsonOrLeave(
    OPENCODE_CONFIG,
    opencodeConfigOf,
    "taking CawCo's servers out of OpenCode's config"
  );
  const mcp = recordOf(stored?.mcp);
  const servers = recordOf(mcp.servers);
  const ours = ["cawco", ...managed, ...names];
  if (stored && ours.some((name) => name in mcp || name in servers)) {
    for (const name of ours) {
      delete mcp[name];
      delete servers[name];
    }
    await writeOpencodeConfig("fleet sync", {
      ...stored,
      mcp: { ...mcp, servers },
    });
  }
  const waits = new Set(signedOutOf(wanted));
  await writeJson(
    OPENCODE_FLEET_MCP,
    Object.fromEntries(
      wanted
        .filter((server) => !waits.has(server.name))
        .map((server) => [server.name, toOpencodeMcp(server.config)])
    )
  );
  return names;
};

/**
 * The placed servers' revision, in a server's config hash for them
 * (OpencodeHarness `#hashConfig`): moved only when a place this machine
 * already had changed its servers.
 */
const OPENCODE_PLACED_REVISION = opencodeRecordFile("placed-mcp.revision");

/**
 * The hash of each place's servers as OpenCode takes them, by its folder,
 * as the last converge of the servers placed them: what the next one tells a
 * place's change by ({@link placedRevisionMoved}). The servers themselves
 * are in each place's file (fleet-place-set.ts), which CawCo's plugin hands
 * a location as it boots (its `placeMcp`).
 */
const OPENCODE_PLACED_SEEN = opencodeRecordFile("placed-mcp.seen.json");

/** Each place's enabled servers in `desired` that wait on no sign-in, as OpenCode takes them, hashed, by its folder. */
const serversByPlace = (
  desired: readonly FleetMcpServer[]
): Record<string, string> => {
  const byPlace = new Map<string, Record<string, unknown>>();
  for (const server of desired) {
    if (server.enabled && server.cwd && signedOutOf([server]).length === 0) {
      byPlace.set(server.cwd, {
        ...byPlace.get(server.cwd),
        [server.name]: toOpencodeMcp(server.config),
      });
    }
  }
  // @limit measured: 16 hex characters are 64 bits of SHA-256; the configs one machine's server has run, so two collide after about 2^32 names
  return Object.fromEntries(
    [...byPlace].map(([cwd, servers]) => [
      cwd,
      createHash("sha256")
        .update(canonicalJson(servers))
        .digest("hex")
        .slice(0, 16),
    ])
  );
};

/**
 * Whether a server must be replaced for places `now` where they were `was`:
 * only when a place whose servers changed (added, edited, removed) holds a
 * directory a live session runs in (`live`). A location takes its place's
 * servers as it boots (the plugin's `placeMcp`), and one no session is in
 * is evicted (`#releaseDirectory`), so a place added (a workspace cut) is
 * taken by the first location there, a place gone (a workspace archived) by
 * none, and neither is a change of any location a server runs: a converge
 * that finds one touches that place alone. A
 * live session's location holds its place's old servers until it boots
 * again, on the server that replaces this one, which it moves to at rest.
 */
const placedRevisionMoved = (
  was: Readonly<Record<string, string>>,
  now: Readonly<Record<string, string>>,
  live: readonly string[]
): boolean =>
  [...new Set([...Object.keys(was), ...Object.keys(now)])].some(
    (cwd) =>
      was[cwd] !== now[cwd] &&
      live.some((dir) => dir === cwd || dir.startsWith(`${cwd}/`))
  );

/**
 * A project's MCP servers at each of its places on this machine
 * (`PlacedFleetConfig.placedMcp`), for OpenCode: each place's file holds
 * them (fleet-place-set.ts), which the plugin hands each location as it
 * boots, and {@link OPENCODE_PLACED_REVISION} moves when a place a live
 * session runs in changed (`live`, its directories:
 * {@link placedRevisionMoved}). Answers each copy's state under
 * `<name>@<place id>`.
 */
const placeOpencodeMcp = async (
  desired: FleetMcpServer[],
  live: readonly string[]
): Promise<Record<string, FleetItemState>> => {
  const was =
    (await readOwnJson(OPENCODE_PLACED_SEEN, opencodeWordsByKeyOf)) ?? {};
  const now = serversByPlace(desired);
  if (placedRevisionMoved(was, now, live)) {
    const revision = await readFile(OPENCODE_PLACED_REVISION, "utf8").catch(
      () => ""
    );
    // @limit measured: 16 hex characters are 64 bits of SHA-256; the configs one machine's server has run, so two collide after about 2^32 names
    await writeStateFile(
      OPENCODE_PLACED_REVISION,
      createHash("sha256")
        .update(`${revision}\u0000${canonicalJson(now)}`)
        .digest("hex")
        .slice(0, 16)
    );
  }
  await writeJson(OPENCODE_PLACED_SEEN, now);
  return Object.fromEntries(
    desired.flatMap(({ enabled, cwd, name, placeId }) =>
      enabled && cwd && placeId
        ? [
            [
              `${name}@${placeId}`,
              existsSync(cwd)
                ? { state: "applied" }
                : {
                    state: "failed",
                    cause: "no-checkout",
                    detail: `${cwd} is not on this machine`,
                  },
            ] satisfies [string, FleetItemState],
          ]
        : []
    )
  );
};

/**
 * The `agents.plan.disabled` CawCo once wrote into the person's
 * `opencode.json` to turn its plan mode off (`ours`, its sidecar says so), taken
 * back out once, with every other key of his `plan` and `agents` kept. A
 * write that fails throws, and the sidecar keeps saying so for the next sync.
 */
const dropPlanAgentEntry = async (ours: boolean): Promise<void> => {
  if (!ours) {
    return;
  }
  const stored = await readJsonOrLeave(
    OPENCODE_CONFIG,
    opencodeConfigOf,
    "putting OpenCode's plan agent back"
  );
  const agents = recordOf(stored?.agents);
  const { disabled, ...planRest } = recordOf(agents.plan);
  if (!stored || disabled !== true) {
    return;
  }
  const { plan: _plan, ...otherAgents } = agents;
  const nextAgents =
    Object.keys(planRest).length > 0
      ? { ...otherAgents, plan: planRest }
      : otherAgents;
  const { agents: _agents, ...rest } = stored;
  await writeOpencodeConfig("fleet sync", {
    ...rest,
    ...(Object.keys(nextAgents).length > 0 ? { agents: nextAgents } : {}),
  });
};

/** A line CawCo's `excludeFromCheckout` added for an `opencode.jsonc` it wrote into a clone, at its root or in a directory inside it. */
const CAWCO_CONFIG_LINE = /^\/(?:.+\/)?opencode\.jsonc$/u;
/** The most such a file of CawCo's holds, by far. */
const CAWCO_CONFIG_MOST = 64 * 1024;

/**
 * Every `opencode.jsonc` CawCo's earlier writers could have left in a
 * workspace's clone, exactly as `writeJson` wrote it: `agent.plan.disable`,
 * an `mcp` holding the fleet's chrome-devtools entry with the scratch as a
 * filesystem root, or the empty `mcp` left once the fleet dropped that
 * server, alone or together, in the order the writes came.
 */
const cawcoSessionConfigs = (
  root: Record<string, unknown> | undefined
): Buffer[] => {
  const agent = { plan: { disable: true } };
  const shapes: Record<string, unknown>[] = [{ agent }];
  for (const mcp of [{}, ...(root ? [{ [CHROME_DEVTOOLS]: root }] : [])]) {
    shapes.push({ mcp }, { agent, mcp }, { mcp, agent });
  }
  return shapes.map((shape) => Buffer.from(JSON.stringify(shape, null, 2)));
};

/** The CawCo-written `opencode.jsonc` files {@link removeCawcoSessionConfigs} removes from one clone, and their exclude lines; how many. */
const removeCawcoSessionConfigsIn = async (
  ref: WorkspaceRef,
  fleet: Record<string, unknown>
): Promise<number> => {
  const lines = await excludedIn(ref.path, CAWCO_CONFIG_LINE);
  if (lines.length === 0) {
    return 0;
  }
  const top = await realpath(ref.path);
  const known = cawcoSessionConfigs(
    fleet.type === "local" && Array.isArray(fleet.command)
      ? {
          ...fleet,
          command: [
            ...fleet.command,
            `--filesystem-root=${workspaceScratchDir(ref.id)}`,
          ],
        }
      : undefined
  );
  const gone: string[] = [];
  for (const line of lines) {
    const inside = textOf(line.slice(1));
    const read = await readOwn(top, inside, CAWCO_CONFIG_MOST).catch(
      () => undefined
    );
    if (
      read &&
      known.some((one) => one.equals(read.bytes)) &&
      (await gitIn(top, ["ls-files", "--error-unmatch", "--", inside])) ===
        undefined
    ) {
      await takeOwn(top, inside);
      gone.push(line);
    }
  }
  if (gone.length > 0) {
    await dropExcluded(ref.path, gone);
    await listStandIns(ref, process.platform === "linux");
  }
  return gone.length;
};

/**
 * At the agent's start: the `opencode.jsonc` files CawCo once wrote into
 * workspace clones, each removed with its `info/exclude` line only when it is
 * byte for byte what CawCo's writer made for that workspace and untracked;
 * every other file is left as it is. Says how many it removed.
 */
export const removeCawcoSessionConfigs = async (): Promise<void> => {
  let removed = 0;
  try {
    const fleet = recordOf(
      recordOf((await readJson(OPENCODE_CONFIG, opencodeConfigOf))?.mcp)[
        CHROME_DEVTOOLS
      ]
    );
    for (const ref of await workspaceRefs()) {
      try {
        removed += await removeCawcoSessionConfigsIn(ref, fleet);
      } catch (error) {
        console.warn(
          `[opencode] workspace ${ref.id}: its clone's opencode.jsonc is left as it is: ${error instanceof Error ? error.message : String(error)}`
        );
      }
    }
  } catch (error) {
    console.warn(
      `[opencode] the opencode.jsonc files CawCo once wrote into clones were not looked for: ${error instanceof Error ? error.message : String(error)}`
    );
  }
  console.log(
    `[opencode] start: removed ${removed} opencode.jsonc file(s) CawCo once wrote into workspace clones`
  );
};

const OPENCODE_CAPABILITIES: HarnessCapabilities = {
  ...FULL_CAPABILITIES,
  // Every shared mode; Claude Code's Auto is not OpenCode's.
  permissionModes: [...OPENCODE.permissionModes],
  tasks: false,
};

/** The scratch tag sidecar — OpenCode sessions have no tag, so CawCo keeps its own. */
const TAGS_PATH = opencodeRecordFile("tags.json");

const readTags = async (): Promise<Record<string, string>> =>
  (await readOwnJson(TAGS_PATH, opencodeWordsByKeyOf)) ?? {};

const writeTag = async (
  sessionId: string,
  tag: string | null
): Promise<void> => {
  const tags = await readTags();
  if (tag === null) {
    delete tags[sessionId];
  } else {
    tags[sessionId] = tag;
  }
  await writeJson(TAGS_PATH, tags);
};

/**
 * Which server's database each OpenCode session is in, by session id: the
 * account whose server holds it, or `""` for the machine's. A session is in
 * one database at a time, and moves with export and import (settled #7). A
 * session this file does not name is in the machine's: every session 1.x
 * stored was in the machine's database, which 2.0 converted in place.
 */
const SESSION_HOMES = opencodeRecordFile("session-homes.json");
/** The messages each fork copied ({@link copiesOf}). */
const FORK_COPIES = opencodeRecordFile("fork-copies.json");

/**
 * How long the session listing of every database is given on the agent's stores
 * thread (stores/opencode-reads.ts), ms: each database is a live OpenCode
 * server's, multi-gigabyte on build-box, read there and never on the loop.
 * One unanswered past it refuses the listing, saying so, rather than
 * listing a database's sessions as none. Our call.
 */
const SESSIONS_READ_MS = 5000;

/**
 * One read of an OpenCode 1.x server ({@link readV1Activity}), said through
 * `say`: false while it is out of reach or runs something, true when it will
 * not say (decided by proof, {@link OpencodeHarness.#v1Idle}), undefined
 * when it runs nothing.
 */
const v1Decision = async (
  identity: ServerIdentity,
  say: (line: string) => void
): Promise<boolean | undefined> => {
  const read = await readV1Activity(identity);
  switch (read.kind) {
    case "unreachable":
      say(`out of reach (${read.reason}); read again later`);
      return false;
    case "unanswered":
      say(`did not answer within ${secondsOf(read.after)} s; read again later`);
      return false;
    case "refused":
      say(
        `will not say what it runs (${read.reason}); no session of this agent is on it, so it is ended`
      );
      return true;
    case "read":
      if (read.running.length > 0) {
        say(
          `runs ${read.running.join(", ")}; ended once that is done, and no OpenCode 2.0 server starts before`
        );
        return false;
      }
      return undefined;
    default:
      unhandled("read", read);
  }
};

/**
 * The root sessions in every OpenCode database on the machine, the
 * machine's server's and each account's, read-only on the stores thread, as
 * the session list reads them: every server's database is read in place, so
 * listing never starts a server (an account's that is not running stays
 * stopped). `query` narrows them to one directory, or names one session,
 * root or not. Each once (a session a move left half-way is in two).
 */
const sessionsOnMachine = async (
  query: SessionQuery
): Promise<StoredSession[]> => {
  const read = await storeRead("opencode.sessions", query, SESSIONS_READ_MS);
  switch (read.kind) {
    case "answered":
      return read.value;
    case "unanswered":
      throw new Error(
        `OpenCode's sessions were not read within ${secondsOf(read.after)} s (${read.reason})`
      );
    default:
      unhandled("read", read);
  }
};

/** Whether `error` is a server's word that it holds no session `sessionKey`, and no OpenCode database on the machine holds it either. */
const isMissing = async (
  sessionKey: string,
  error: unknown
): Promise<boolean> =>
  notFound(error) && (await sessionsOnMachine({ id: sessionKey })).length === 0;

/** The store a server's database is (conversation-store.ts), its folder `root`: the sessions are the database's, so what it holds is read out of that. */
const opencodeStore = (root: string): Store => ({
  harness: "opencode",
  root,
  walk: async () => {
    const shut = await folderShut(root);
    if (shut !== undefined) {
      return { faults: new Map([["", shut]]), held: new Map() };
    }
    try {
      const ids = await storeWork(
        "opencode.heldIds",
        join(root, OPENCODE_DATABASE)
      );
      return { faults: new Map(), held: new Map([["", ids]]) };
    } catch (error) {
      return { faults: new Map([["", errorText(error)]]), held: new Map() };
    }
  },
});

/** What OpenCode calls its database, in its data dir. */
const OPENCODE_DATABASE = "opencode.db";

/** The store of the server of home `home` ({@link homeOf}). */
const storeOfHome = (home: string): Store => {
  const { account, view } = homeParts(home);
  let dir = opencodeDataDir();
  if (view !== undefined) {
    dir = join(opencodeViewHome(view, account), "opencode");
  } else if (account !== undefined) {
    dir = join(opencodeAccountHome(account), "opencode");
  }
  return opencodeStore(dir);
};

/** The store of the server session `sessionKey` ran on. */
const storeOfSession = async (sessionKey: string): Promise<Store> =>
  storeOfHome((await readHomes())[sessionKey] ?? "");

/** Whether session `sessionKey`, which no database here holds, is gone from the server it ran on. */
const opencodeAbsent = async (sessionKey: string): Promise<Absence> =>
  await absentFrom(await storeOfSession(sessionKey), sessionKey);

/**
 * Why a resume, a fork or a send of `sessionKey` failed, from the error its server
 * answered. A server that holds no such session (`notFound`), when no
 * OpenCode database on the machine holds it either ({@link sessionsOnMachine}
 * reads every one by the id, root or not), is the conversation gone from
 * OpenCode's store, or that store not to be read now (conversation-store.ts
 * `conversationMissing`). Any other failure, and a session a
 * database here still holds that its server did not answer for, is `what`
 * with the server's words.
 */
const missingSession = async (
  sessionKey: string,
  error: unknown,
  what: string
): Promise<Error> =>
  (await isMissing(sessionKey, error))
    ? conversationMissing("opencode", await opencodeAbsent(sessionKey))
    : new Error(`${what}: ${errorText(error)}`, { cause: error });

const sessionToInfo = (
  session: StoredSession,
  tag?: string
): NeutralSessionInfo => ({
  sessionId: session.id,
  harness: "opencode",
  ...(session.title ? { customTitle: session.title } : {}),
  lastModified: session.time_updated,
  createdAt: session.time_created,
  ...(session.wrote_at === null ? {} : { wroteAt: session.wrote_at }),
  cwd: session.directory,
  ...(tag ? { tag } : {}),
});

/**
 * The move of `sessionId` from `from`'s server to `to`'s confirmed
 * ({@link OpencodeHarness.#bringHome}): `target`'s export of each session in
 * `sent` holds as many messages as the export that was sent (both are
 * OpenCode's settled messages, the export's own filter). A copy short of it
 * throws, saying so, before the homes record or the source is touched.
 */
/** A session as OpenCode exports it whole: its info and its messages. */
type SessionTransfer = Awaited<ReturnType<OpencodeClient["session"]["export"]>>;

/** A file a move kept of OpenCode's exports, read back as what it wrote (opencode-folder.ts). */
const isTransfers = (value: unknown): value is SessionTransfer[] =>
  isExportList(value);

const confirmMoved = async (
  target: OpencodeClient,
  sent: readonly Awaited<
    ReturnType<OpencodeClient["experimental"]["session"]["export"]>
  >[],
  sessionId: string,
  from: string,
  to: string
): Promise<void> => {
  for (const one of sent) {
    const kept = answerOf(
      await askOpencode((options) =>
        target.experimental.session.export({ sessionID: one.info.id }, options)
      ),
      `the export of ${one.info.id} from ${homeName(to)} server`
    );
    if (kept.messages.length !== one.messages.length) {
      console.warn(
        `[opencode] session ${sessionId}: not moved from ${homeName(from)} server to ${homeName(to)}: ${one.info.id} read back there with ${kept.messages.length} of its ${one.messages.length} message(s); the source keeps it`
      );
      throw new Error(
        opencodeMoveUnconfirmedSentence(
          kept.messages.length,
          one.messages.length
        )
      );
    }
  }
};

/** A session that isn't moved to another server now: work of its runs on the one it is on. It goes on there, and moves once that has ended. */
class StillAtWork extends Schema.TaggedError<StillAtWork>()("StillAtWork", {
  message: Schema.String,
}) {}

/** A session that isn't handed on now: the server it is on didn't answer within its time. */
class ServerSilent extends Schema.TaggedError<ServerSilent>()("ServerSilent", {
  message: Schema.String,
}) {}

/** Refuses the move of session `ids[0]` while a turn of it, or of a subagent of its, `ids`, runs. */
const refuseRunning = async (
  source: OpencodeClient,
  ids: readonly string[]
): Promise<void> => {
  const running = answerOf(
    await askOpencode((options) => source.session.active(options)),
    "which sessions run"
  );
  if (ids.some((id) => id in running)) {
    throw new StillAtWork({
      message: `OpenCode session ${ids[0]} is running on its own server, so it does not move now.`,
    });
  }
};

/** What waits in session `sessionID`'s inbox for its next turn, oldest first. */
const waitingIn = async (client: OpencodeClient, sessionID: string) =>
  answerOf(
    await askOpencode((options) =>
      client.session.inbox.list({ sessionID }, options)
    ),
    `what waits in the inbox of ${sessionID}`
  );

/** Whether anything may wait in session `sessionID`'s inbox, read in the databases so that no server starts for a session nothing waits in. Databases that can't be read leave it to the server. */
const mayWait = async (sessionID: string): Promise<boolean> => {
  try {
    return answerOf(
      await storeRead("opencode.waits", sessionID, SESSIONS_READ_MS),
      `whether anything waits in the inbox of ${sessionID}`
    );
  } catch (error) {
    console.warn(`[opencode] ${errorText(error)}`);
    return true;
  }
};

/** How far session `sessionID` has got on its server: its newest message, and what waits for it. */
const reachOf = async (
  client: OpencodeClient,
  sessionID: string
): Promise<string> =>
  [
    await newestMessage(client, sessionID),
    ...(await waitingIn(client, sessionID)).map(({ id }) => id),
  ].join(" ");

/** Whatever `target` holds of session `sessionID`, gone, its subagent sessions with it. */
const dropCopy = async (
  target: OpencodeClient,
  sessionID: string
): Promise<void> => {
  answerOf(
    await askOpencode(async (options) => {
      try {
        await target.session.remove({ sessionID }, options);
      } catch (error) {
        if (!notFound(error)) {
          throw error;
        }
      }
    }),
    `the removal of the copy of ${sessionID}`
  );
};

/** `sent` made a session of `target`'s. One a move cut half-way left there is made anew, when `sent` has all it holds; any other stands, for {@link confirmMoved} to judge. Whether what is there now is this copy. */
const importWhole = async (
  target: OpencodeClient,
  sent: Awaited<ReturnType<OpencodeClient["experimental"]["session"]["export"]>>
): Promise<boolean> => {
  const { id: sessionID, location } = sent.info;
  const make = async (): Promise<void> => {
    answerOf(
      await askOpencode((options) =>
        target.experimental.session.import(
          {
            info: sent.info,
            messages: sent.messages,
            location: { directory: location.directory },
          },
          options
        )
      ),
      `the import of ${sessionID}`
    );
  };
  try {
    await make();
  } catch (error) {
    if (!errorText(error).startsWith("ConflictError")) {
      throw error;
    }
    const there = answerOf(
      await askOpencode((options) =>
        target.experimental.session.export({ sessionID }, options)
      ),
      `the export of ${sessionID}`
    );
    const whole = new Set(sent.messages.map(({ id }) => id));
    if (!there.messages.every(({ id }) => whole.has(id))) {
      return false;
    }
    await dropCopy(target, sessionID);
    await make();
  }
  return true;
};

/** What waits in session `sessionID`'s inbox put into its copy's, under the same ids, so none is there twice, and running nothing. A compaction or a folder's move that waits is asked of the server, and no words. */
const carryWaiting = async (
  source: OpencodeClient,
  target: OpencodeClient,
  sessionID: string
): Promise<void> => {
  for (const item of await waitingIn(source, sessionID)) {
    const kept = { delivery: item.delivery, id: item.id, resume: false };
    const put = async (options: { signal: AbortSignal }): Promise<void> => {
      switch (item.type) {
        case "user": {
          const { files, ...said } = item.payload;
          await target.session.prompt(
            {
              ...said,
              ...kept,
              sessionID,
              ...(files
                ? {
                    files: files.map(
                      ({ data, description, mention, mime, name }) => ({
                        uri: `data:${mime};base64,${data}`,
                        ...(name === undefined ? {} : { name }),
                        ...(description === undefined ? {} : { description }),
                        ...(mention === undefined ? {} : { mention }),
                      })
                    ),
                  }
                : {}),
            },
            options
          );
          break;
        }
        case "synthetic":
          await target.session.synthetic(
            { ...item.payload, ...kept, sessionID },
            options
          );
          break;
        case "compaction":
        case "move":
          break;
        default:
          unhandled("inbox item", item);
      }
    };
    answerOf(
      await askOpencode(put),
      `the copy of what waits in the inbox of ${sessionID}`
    );
  }
};

/** How often a session that got further while it was copied is copied again. Ours: its commands and subagents have ended, so what is left to reach it is a note of CawCo's, and one more copy takes that along. */
const MOVE_TRIES = 3;

/**
 * Session `sessionId` and its subagent sessions moved from `source`, whose
 * home is `from`, into `target`, whose home is `to`: their ids. One that got
 * further while it was copied is copied again; a turn that began refuses it
 * ({@link StillAtWork}). The last look is followed by the removal and nothing
 * else: OpenCode takes no condition on a removal (2.6.7), so what reaches the
 * session within that one request is lost with the old copy. Nothing CawCo
 * says to it can ({@link OpencodeHarness.#handing}), and what it left running
 * has ended.
 * Whatever stops the move, no part of a copy stays in `target` and the homes
 * record names the source, so the next try begins as this one did.
 */
const moveTree = async (
  source: OpencodeClient,
  target: OpencodeClient,
  sessionId: string,
  from: string,
  to: string,
  /** Whether something said to it is on its way to the source. */
  handing: () => boolean
): Promise<string[]> => {
  const refuseHanding = (): void => {
    if (handing()) {
      throw new StillAtWork({
        message: `OpenCode session ${sessionId} is being sent something on its own server, so it does not move now.`,
      });
    }
  };
  /** The sessions `target` holds this move's copy of, and whether the homes record names it: only that is taken back. */
  let copied: string[] = [];
  let named = false;
  const takeBack = async (): Promise<void> => {
    if (named) {
      await setHome(copied, from);
      named = false;
    }
    if (copied.length > 0) {
      await dropCopy(target, sessionId);
      copied = [];
    }
  };
  const once = async (): Promise<string[] | undefined> => {
    const children = await allSessions(source, { parentID: sessionId });
    const ids = [sessionId, ...children.map(({ id }) => id)];
    const reach = () =>
      Promise.all(ids.map((id) => reachOf(source, id))).then(String);
    refuseHanding();
    await refuseRunning(source, ids);
    const before = await reach();
    const exported = await Promise.all(
      ids.map(async (sessionID) =>
        answerOf(
          await askOpencode((options) =>
            source.experimental.session.export({ sessionID }, options)
          ),
          `the export of ${sessionID}`
        )
      )
    );
    for (const one of exported) {
      if (await importWhole(target, one)) {
        copied = ids;
      }
    }
    await confirmMoved(target, exported, sessionId, from, to);
    for (const id of ids) {
      await carryWaiting(source, target, id);
    }
    await setHome(ids, to);
    named = true;
    if ((await reach()) !== before) {
      return;
    }
    await refuseRunning(source, ids);
    refuseHanding();
    // From here on the copy is the conversation, whatever the removal answers.
    copied = [];
    named = false;
    answerOf(
      await askOpencode((options) =>
        source.session.remove({ sessionID: sessionId }, options)
      ),
      `the removal of ${sessionId}`
    );
    return ids;
  };
  try {
    for (let tries = 0; tries < MOVE_TRIES; tries += 1) {
      const ids = await once();
      if (ids) {
        return ids;
      }
      await takeBack();
    }
  } catch (error) {
    await takeBack().catch((left: unknown) => {
      console.warn(
        `[opencode] session ${sessionId}: part of a copy stays on ${homeName(to)} server, and the next move makes it anew: ${errorText(left)}`
      );
    });
    throw error;
  }
  throw new StillAtWork({
    message: `OpenCode session ${sessionId} was written to each of the ${MOVE_TRIES} times it was copied, so it does not move now.`,
  });
};

/** `none` for a session its server holds no longer; any other failure stands. */
const unlessGone =
  <T>(none: T) =>
  (error: unknown): T => {
    if (notFound(error)) {
      return none;
    }
    throw error;
  };

/** The newest message a server holds of a session, by its id and type; "empty" for a session with none. */
const newestMessage = async (
  client: OpencodeClient,
  sessionID: string
): Promise<string> => {
  const {
    data: [last],
  } = answerOf(
    await askOpencode((options) =>
      client.message.list({ sessionID, order: "desc", limit: 1 }, options)
    ),
    `the last message of ${sessionID}`
  );
  return last ? `${last.id}/${last.type}` : "empty";
};

/** Every page of a server's sessions, root sessions only, filtered as `query` says. */
const allSessions = async (
  client: OpencodeClient,
  query: { directory?: string; parentID?: string }
): Promise<SessionInfo[]> => {
  const sessions: SessionInfo[] = [];
  let cursor: string | undefined;
  do {
    const from = cursor;
    const read = await askOpencode((options) =>
      client.session.list(
        {
          // @limit external: OpenCode's page size for session.list, a list its server pages by a cursor
          limit: 200,
          parentID: query.parentID ?? "null",
          ...(query.directory ? { directory: query.directory } : {}),
          ...(from ? { cursor: from } : {}),
        },
        options
      )
    );
    const page = answerOf(read, "the session list");
    sessions.push(...page.data);
    cursor = page.cursor.next ?? undefined;
  } while (cursor);
  return sessions;
};

/**
 * Every projected message of a session, oldest first. The order goes on the
 * first page only: 2.0.28's cursor carries it, and a page asked with both
 * answers 400 "Cursor cannot be combined with order". A page names a next
 * cursor whenever it holds a message, so the read ends on an empty page.
 */
const allMessages = async (
  client: OpencodeClient,
  sessionID: string
): Promise<SessionMessageInfo[]> => {
  const messages: SessionMessageInfo[] = [];
  let cursor: string | undefined;
  do {
    const from = cursor;
    const read = await askOpencode((options) =>
      client.message.list(
        {
          sessionID,
          // @limit external: OpenCode's page size for session.messages, a list its server pages by a cursor
          limit: 200,
          ...(from ? { cursor: from } : { order: "asc" as const }),
        },
        options
      )
    );
    const page = answerOf(read, `the messages of ${sessionID}`);
    messages.push(...page.data);
    cursor = page.cursor.next ?? undefined;
  } while (cursor);
  return messages;
};

/** A page of a session's messages: from `cursor`, else the first in `order`. */
const messagePage = async (
  client: OpencodeClient,
  sessionID: string,
  order: "asc" | "desc",
  cursor: string | undefined
): Promise<{ data: SessionMessageInfo[]; next: string | undefined }> => {
  const read = await askOpencode((options) =>
    client.message.list(
      {
        sessionID,
        // @limit external: OpenCode's page size for session.messages, a list its server pages by a cursor
        limit: MESSAGE_PAGE,
        ...(cursor ? { cursor } : { order }),
      },
      options
    )
  );
  const page = answerOf(read, `the messages of ${sessionID}`);
  return { data: page.data, next: page.cursor.next ?? undefined };
};

/** Messages a page of a session's history asks its server for. Ours. */
const MESSAGE_PAGE = 100;

/**
 * Where a window of an OpenCode conversation begins or ends, as the hub
 * passes it back: the server's cursor of the page that holds the message
 * (none: the first page in that direction) and the message, which a `before`
 * window ends just before and a `start` window starts at.
 */
const WindowMarkSchema = z.object({
  id: z.string(),
  page: z.string().nullable(),
});
type WindowMark = z.infer<typeof WindowMarkSchema>;

const markOf = (mark: WindowMark): string => `oc:${JSON.stringify(mark)}`;

const readMark = (token: string): WindowMark => {
  if (!token.startsWith("oc:")) {
    throw new Error(`not an OpenCode window cursor: ${token}`);
  }
  return WindowMarkSchema.parse(JSON.parse(token.slice(3)));
};

/** A session's messages from `cursor` on in `order`, each with the cursor of the page it came on. */
async function* messagesFrom(
  client: OpencodeClient,
  sessionID: string,
  order: "asc" | "desc",
  cursor: string | undefined
): AsyncGenerator<{ message: SessionMessageInfo; page: string | null }> {
  let next = cursor;
  for (;;) {
    const page = next ?? null;
    const read = await messagePage(client, sessionID, order, next);
    for (const message of read.data) {
      yield { message, page };
    }
    if (read.data.length === 0 || !read.next) {
      return;
    }
    ({ next } = read);
  }
}

/** A window of messages, oldest first, with its cursors and where a rewind's cut falls in it. */
interface MessageWindow {
  cutAfter?: string;
  messages: SessionMessageInfo[];
  newer: string | null;
  older: string | null;
}

/**
 * A window of a session's messages as it was said, oldest first, read a
 * page at a time from where `ask` names and never the rest: newest first
 * for `end`, `before` and `through` ({@link backwardWindow}), oldest first
 * for `start` ({@link forwardWindow}). A window starts at a message that
 * opens a turn ({@link opensTurn}): OpenCode keeps a call and its result in
 * one message, and a subagent's in its own session, so nothing before such
 * a message is answered after it. A staged rewind hides its boundary
 * message and everything after it (`revert`).
 */
const messageWindow = (
  client: OpencodeClient,
  sessionID: string,
  ask: WindowAsk,
  revert: string | undefined
): Promise<MessageWindow> =>
  "start" in ask
    ? forwardWindow(client, sessionID, ask, revert)
    : backwardWindow(client, sessionID, ask, revert);

/** Whether a read back has reached where its window ends: the mark it ends before, or the entry a cut keeps. */
const reached = (
  sessionID: string,
  message: SessionMessageInfo,
  mark: WindowMark | undefined,
  through: string | undefined
): "mark" | "through" | undefined => {
  if (mark) {
    return message.id === mark.id ? "mark" : undefined;
  }
  return through &&
    toTranscript(sessionID, [message]).some((one) => one.uuid === through)
    ? "through"
    : undefined;
};

/** Where a read back stands: past a staged rewind's hidden messages yet, past its mark or cut yet. */
interface BackState {
  cutAfter?: string;
  hidden: boolean;
  skipping: boolean;
}

/**
 * The messages a read back keeps, newest first: none a staged rewind hides
 * (`revert` and everything after it), and none until its mark (the mark
 * itself left out) or the message holding its cut (kept, the cut noted).
 * `state` says how far it got once the history runs out.
 */
async function* keptBack(
  messages: AsyncIterable<{ message: SessionMessageInfo; page: string | null }>,
  sessionID: string,
  edge: { mark?: WindowMark; through?: string; revert?: string },
  state: BackState
): AsyncGenerator<{ message: SessionMessageInfo; page: string | null }> {
  for await (const one of messages) {
    if (state.hidden) {
      state.hidden = one.message.id !== edge.revert;
      continue;
    }
    const end = state.skipping
      ? reached(sessionID, one.message, edge.mark, edge.through)
      : undefined;
    if (state.skipping && end === undefined) {
      continue;
    }
    state.skipping = false;
    if (end === "through") {
      state.cutAfter = edge.through;
    }
    if (end !== "mark") {
      yield one;
    }
  }
}

/** A window read newest first: the newest, the one before a mark, or the newest of a cut. */
const backwardWindow = async (
  client: OpencodeClient,
  sessionID: string,
  ask: Exclude<WindowAsk, { start: string | null }>,
  revert: string | undefined
): Promise<MessageWindow> => {
  const mark = "before" in ask ? readMark(ask.before) : undefined;
  const through = "through" in ask ? ask.through : undefined;
  const state: BackState = {
    hidden: revert !== undefined && mark === undefined,
    skipping: mark !== undefined || through !== undefined,
  };
  const taken: SessionMessageInfo[] = [];
  const pages = messagesFrom(
    client,
    sessionID,
    "desc",
    mark?.page ?? undefined
  );
  for await (const { message, page } of keptBack(
    pages,
    sessionID,
    { mark, through, revert },
    state
  )) {
    taken.push(message);
    if (taken.length >= ask.limit && opensTurn(message)) {
      return {
        messages: taken.reverse(),
        older: markOf({ id: message.id, page }),
        newer: null,
        ...(state.cutAfter ? { cutAfter: state.cutAfter } : {}),
      };
    }
  }
  // The history ran out: a rewind that names no stored message hides none,
  // a cut that names none cuts nothing, and a mark it no longer holds is gone.
  if (state.hidden) {
    return backwardWindow(client, sessionID, ask, undefined);
  }
  if (state.skipping && mark) {
    throw new Error(`the transcript no longer holds ${mark.id}`);
  }
  if (state.skipping) {
    return backwardWindow(
      client,
      sessionID,
      { end: "newest", limit: ask.limit },
      revert
    );
  }
  return {
    messages: taken.reverse(),
    older: null,
    newer: null,
    ...(state.cutAfter ? { cutAfter: state.cutAfter } : {}),
  };
};

/**
 * A window read oldest first, from the conversation's start or a mark a
 * window before it named, until a staged rewind's boundary. Its `older`
 * names its first message with no page: a read back to it reads from the
 * newest page down.
 */
const forwardWindow = async (
  client: OpencodeClient,
  sessionID: string,
  ask: { limit: number; start: string | null },
  revert: string | undefined
): Promise<MessageWindow> => {
  const mark = ask.start === null ? undefined : readMark(ask.start);
  let skipping = mark !== undefined;
  const taken: SessionMessageInfo[] = [];
  const older = mark ? markOf({ id: mark.id, page: null }) : null;
  for await (const { message, page } of messagesFrom(
    client,
    sessionID,
    "asc",
    mark?.page ?? undefined
  )) {
    skipping = skipping && message.id !== mark?.id;
    if (skipping) {
      continue;
    }
    if (message.id === revert) {
      return { messages: taken, older, newer: null };
    }
    if (taken.length >= ask.limit && opensTurn(message)) {
      return {
        messages: taken,
        older,
        newer: markOf({ id: message.id, page }),
      };
    }
    taken.push(message);
  }
  if (skipping && mark) {
    throw new Error(`the transcript no longer holds ${mark.id}`);
  }
  return { messages: taken, older, newer: null };
};

/** The child session a `subagent` call started, as its metadata names it once the call runs. */
const childSessionOf = ({
  state,
}: SessionMessageAssistantTool): string | undefined => {
  if (state.status === "streaming") {
    return;
  }
  const child = state.metadata?.sessionID;
  return typeof child === "string" ? child : undefined;
};

/**
 * Each subagent the calls among `messages` started, read whole as the
 * session it started is, its entries under the call (`parent_tool_use_id`),
 * in the order the server lists the children.
 */
const subagentEntries = async (
  client: OpencodeClient,
  sessionKey: string,
  messages: readonly SessionMessageInfo[]
): Promise<SessionMessage[]> => {
  const callByChild = new Map<string, string>();
  for (const message of messages) {
    for (const block of message.type === "assistant" ? message.content : []) {
      if (block.type !== "tool" || block.name !== "subagent") {
        continue;
      }
      const child = childSessionOf(block);
      if (child) {
        callByChild.set(child, block.id);
      }
    }
  }
  if (callByChild.size === 0) {
    return [];
  }
  const entries: SessionMessage[] = [];
  for (const child of await allSessions(client, { parentID: sessionKey })) {
    const callID = callByChild.get(child.id);
    if (!callID) {
      continue;
    }
    const childMessages = await allMessages(client, child.id);
    const childEntries = syncSection("OpenCode transcript built", () =>
      toTranscript(child.id, childMessages)
    );
    for (const entry of childEntries) {
      entry.parent_tool_use_id = callID;
    }
    entries.push(...childEntries);
  }
  return entries;
};

/**
 * One OpenCode server's custody and the client adopted for its active
 * generation: the machine's own, which runs every session on no account, or
 * one account's, which runs every session on that account.
 */
interface ServerSlot {
  /** The account whose server this is; undefined for the machine's own. */
  readonly account: string | undefined;
  /** The config, binary and launch its active server was verified on (an account's). */
  applied: string | null;
  client: OpencodeClient | null;
  /** Since when no session has been on its server; null while one is. */
  idleSince: number | null;
  readonly owner: OpencodeServerOwner;
  ready: Promise<OpencodeClient> | null;
  /**
   * While {@link OpencodeHarness.#ensure} or
   * {@link OpencodeHarness.#ensureAccount} starts, boots and verifies the
   * server: its client is already set, but it is not yet the watcher's to
   * replace or retire.
   */
  starting: boolean;
  /**
   * The workspace whose Linux view this server runs in, for its sessions on
   * `account` (or none): its own data home ({@link opencodeViewHome}), which
   * outlives the view, so a workspace cut again reopens its sessions.
   * Undefined for the machine's and an account's, on the host.
   */
  readonly view?: string;
}

/** A view's server slot: one whose workspace it runs in is always named. */
type ViewSlot = ServerSlot & { readonly view: string };

/** Each account's OpenCode models, by OpenCode's provider id, as its own server last listed them. */
const ACCOUNT_CATALOGS = opencodeRecordFile("account-catalogs.json");

/**
 * What the machine's OpenCode says of itself: its models (`GET /api/model`
 * and `/api/model/default`, as {@link opencodeCatalog} reads them) and the
 * providers it can sign in to (`GET /api/integration`). The machine's report
 * and its provider list say these. Read from the machine's server while one
 * runs; with none, from a private server ({@link privateServerRead}) ended
 * as it answers, and only when what they were read on moved
 * ({@link OpencodeServerFacts.inputs}). The daemon looks at the
 * file and reports OpenCode again when it moves.
 */
const OPENCODE_SERVER_FACTS = opencodeRecordFile("server-facts.json");

/** What the machine's OpenCode says of itself: its models and its providers, and what they were read on. */
export interface OpencodeServerFacts {
  /** What they were read on: the machine's launch and its stamps ({@link startInputs}) right after the read. */
  inputs: string;
  models: ModelInfo[];
  providers: { id: string; name: string }[];
}

/** {@link OPENCODE_SERVER_FACTS} as it was written, or undefined when it is not. */
const serverFactsOf = (value: unknown): OpencodeServerFacts | undefined =>
  OpencodeServerFactsSchema.safeParse(value).data;

/**
 * How long one {@link privateServerRead} may take, its server's boot
 * included. Ours: `opencode api --standalone GET /api/model`, a private
 * server's boot and one read, answered in 0.9 s on build-box (2.0.29, a fresh
 * data dir); a cold or loaded machine gets many times that.
 */
const PRIVATE_READ_MS = 30_000;

/**
 * What the machine's OpenCode says of itself ({@link OpencodeServerFacts}) as one
 * server answers at `directory`: its catalog, and the integrations it can
 * sign in to. Every integration comes from a plugin, and since OpenCode 2.2.7
 * `integration.list` answers with what the location has loaded so far (a
 * location just booted lists none: "Clients make sure what they need is
 * loaded before they call", anomalyco/opencode#62796), so it is read once
 * the location's plugins are loaded ({@link assertPluginLoaded}).
 */
const serverFacts = async (
  client: OpencodeClient,
  directory: string,
  life: ServerLife
): Promise<Omit<OpencodeServerFacts, "inputs">> => {
  const [models, listed] = await Promise.all([
    opencodeCatalog(client, directory, life),
    askOpencode(async (options) => {
      await assertPluginLoaded(client, directory, life, options.signal);
      return await client.integration.list(at(directory), options);
    }).then((answer) => answerOf(answer, "its integrations")),
  ]);
  return { models, providers: listed.data };
};

/**
 * `read` against a private server, with no server left running: `launch`'s
 * `opencode serve` started here on a password of its own, in `directory`,
 * read once it says where it listens, and ended when the read settles or
 * {@link PRIVATE_READ_MS} passes. Run on `launch`'s environment, as a server
 * on that launch is (`serverEnvironment`, no `CAWCO_*`), so it reads the same
 * config, catalog and data dir. One server for every read, where `opencode
 * api --standalone` boots one per request and answers before its location's
 * plugins load.
 */
const privateServerRead = async <T>(
  launch: ServerLaunch,
  directory: string,
  read: (client: OpencodeClient, life: ServerLife) => Promise<T>
): Promise<T> => {
  const command = `opencode ${launch.spec.args.join(" ")}`;
  const answered = await readWithin(PRIVATE_READ_MS, async (signal) => {
    const password = randomBytes(24).toString("base64url");
    const server = Bun.spawn([launch.spec.command, ...launch.spec.args], {
      cwd: directory,
      env: {
        ...serverEnvironment(process.env),
        ...launch.spec.env,
        OPENCODE_SERVER_PASSWORD: password,
      },
      stdin: "ignore",
      stdout: "pipe",
      stderr: "ignore",
      signal,
    });
    // Each wait on it hears what it writes after its announce, and its exit.
    const hearing = new Set<() => void>();
    const life: ServerLife = ({ alive, gone }, until) => {
      hearing.add(alive);
      server.exited.then(gone, gone);
      until.addEventListener("abort", () => hearing.delete(alive), {
        once: true,
      });
    };
    try {
      let url: string | undefined;
      let buffered = "";
      const said = server.stdout
        .pipeThrough(new TextDecoderStream())
        [Symbol.asyncIterator]();
      for (let chunk = await said.next(); !chunk.done;) {
        buffered += chunk.value;
        const lines = buffered.split("\n");
        buffered = lines.pop() ?? "";
        url = lines.map(parseServerAnnouncement).find(Boolean);
        if (url) {
          break;
        }
        chunk = await said.next();
      }
      if (!url) {
        throw new Error(
          `\`${command}\` exited ${await server.exited} without saying where it listens`
        );
      }
      // The rest of what it writes, each chunk a sign of life to its waits.
      detach(
        (async () => {
          for (let chunk = await said.next(); !chunk.done;) {
            for (const alive of hearing) {
              alive();
            }
            chunk = await said.next();
          }
        })().catch(() => undefined),
        "privateServerLines"
      );
      return await read(opencodeClient({ url, password }), life);
    } finally {
      server.kill();
      await server.exited;
    }
  });
  switch (answered.kind) {
    case "answered":
      return answered.value;
    case "unanswered":
      throw new Error(
        `\`${command}\` did not answer within ${secondsOf(answered.after)} s`
      );
    default:
      unhandled("read", answered);
  }
};

/** The files OpenCode's report is read from: when one moves, the daemon reports OpenCode again. */
export const OPENCODE_REPORTED_FILES: readonly string[] = [
  OPENCODE_SERVER_FACTS,
  ACCOUNT_CATALOGS,
];

/** The machine's own OpenCode sign-ins their providers last refused, by provider ({@link HarnessReport.signInFaults}), kept across an agent's restart. */
const SIGN_IN_FAULTS = opencodeRecordFile("sign-in-faults.json");

/** How often the machine's own sign-ins are checked when none changed, and the least time between two requests for one key. Ours: an hour, so a check spends at most one request per key an hour. */
const SIGN_IN_CHECK_MS = HOUR_MS;

/** Anthropic's API, where OpenCode's Anthropic provider sends when its config names no other (`@ai-sdk/anthropic`'s default). */
const ANTHROPIC_API = "https://api.anthropic.com/v1";

/**
 * The free, read-only request that says whether a key works with its
 * provider, by the package OpenCode sends its requests through and the base
 * URL it sends them to: Anthropic's list of models (`x-api-key`), or an
 * OpenAI-compatible provider's (a bearer token, at the base URL its config
 * or catalog names). None for any other provider.
 */
const keyCheckRequest = (
  key: string,
  providerPackage: string | undefined,
  baseURL: unknown
): { headers: Record<string, string>; url: string } | undefined => {
  const base = typeof baseURL === "string" && baseURL ? baseURL : undefined;
  if (providerPackage?.endsWith("/anthropic")) {
    return {
      url: `${(base ?? ANTHROPIC_API).replace(TRAILING_SLASH, "")}/models`,
      headers: { "x-api-key": key, "anthropic-version": "2023-06-01" },
    };
  }
  if (providerPackage?.endsWith("/openai-compatible") && base) {
    return {
      url: `${base.replace(TRAILING_SLASH, "")}/models`,
      headers: { authorization: `Bearer ${key}` },
    };
  }
};

const TRAILING_SLASH = /\/+$/u;

/** The integrations OpenCode offers an OAuth method for: those it can sign in to again, rather than take only a key. */
const oauthIntegrationsOf = (listed: IntegrationListOutput): Set<string> =>
  new Set(
    listed.data.flatMap((integration) =>
      integration.methods.some((method) => method.type === "oauth")
        ? [integration.id]
        : []
    )
  );

/** What a check of one of the machine's own sign-ins found: it cannot work (and why), it works, or it cannot tell. */
type SignInVerdict =
  { state: "fault"; why: string } | { state: "works" } | { state: "unknown" };

/**
 * An OAuth sign-in's check, read locally: past its expiry, one OpenCode
 * cannot refresh (its integration has no method for it, or it holds no
 * refresh token) cannot work; one it can refresh, it refreshes as it is used
 * (CawCo never spends a rotating refresh token for it), so this cannot tell.
 * Unexpired, it works when it was signed in again since its fault, else a
 * turn says.
 */
const oauthVerdict = (
  value: Record<string, unknown>,
  refreshable: boolean,
  renewedSince: boolean
): SignInVerdict => {
  const expires = Number(value.expires);
  if (!(Number.isFinite(expires) && expires <= Date.now())) {
    return renewedSince ? { state: "works" } : { state: "unknown" };
  }
  const expired = new Date(expires).toISOString();
  if (!refreshable) {
    return {
      state: "fault",
      why: `its token expired ${expired}`,
    };
  }
  return value.refresh
    ? { state: "unknown" }
    : {
        state: "fault",
        why: `its token expired ${expired} and it holds no refresh token`,
      };
};

/** The id CawCo puts an account's credential on its server under: its own, named for its value. */
const CREDENTIAL_PREFIX = "cred_cawco_";

class OpencodeHarness implements Harness<"opencode"> {
  readonly subagentChange = neutralSubagentChange;

  /** Its sessions live in servers that outlive the agent: everything the agent asks of custody, it asks here. */
  readonly custody: ServerCustody = {
    kind: "server",
    abortSession: (sessionKey, dir) => this.abortSession(sessionKey, dir),
    busyInstances: () => this.busyInstances(),
    serversRunning: () => this.serversRunning(),
    sessionAddresses: () => this.sessionAddresses(),
    sessionPresent: (sessionKey, dir) => this.sessionPresent(sessionKey, dir),
    sessionsOn: (procId) => this.sessionsOn(procId),
    setCustodyReadiness: (read) => this.setCustodyReadiness(read),
    stop: (request) => this.stopServerSession(request),
    unclaimedRunners: (directory, claimed) =>
      this.unclaimedRunners(directory, claimed),
  };
  readonly kind = "opencode" as const;
  /** The OpenCode binary its servers run, its version its `--version`. */
  readonly cli: HarnessCli = {
    find: opencodeBinary,
    missing: undefined,
    version: toolVersion,
  };
  /** Its catalog is its servers' databases, read on the stores thread ({@link listSessions}). */
  readonly catalogFromServer = true;
  /** Its server can refuse to start or start again, and a provider refuse one of the machine's own sign-ins, as its sessions run. */
  readonly authMovesLive = true;
  /** Its `detect` may start its machine's server, so a tool move does not re-read it unasked. */
  readonly detectStartsNothing = false;
  /** No heal control reaches its sessions: their fleet MCP servers are its plugin's, mended by the fleet sync ({@link #mendFleetMcp}). */
  readonly healsFleetMcp = false;
  readonly takesSettingsRows = false;
  /** Its `/compact` runs in its account's server, which holds no epoch to replay. */
  readonly relaunchesOnManualCompact = false;
  readonly capabilities = OPENCODE_CAPABILITIES;

  /** Its sessions keep no account dir: a conversation stays in its account's server (descriptor `accountDir`). */
  carrier(): SessionCarry {
    return noCarry(
      "An OpenCode session keeps no account dir: its conversation stays in its account's server."
    );
  }

  /** It keeps no fleet skill or plugin copy of its own: its launch config names the fleet's places. */
  fleetHoldings(): Promise<FleetHoldings> {
    return Promise.resolve({});
  }
  /** Whether a provider is signed in for it here ({@link #readAuth}); not proven until that is first read. */
  auth: import("@cawco/core/session-messages").AuthState =
    "unreadable-credentials";

  /** {@link auth} read again; a read that fails leaves it as it was. OpenCode's keyless free models are no sign-in. */
  async #readAuth(): Promise<void> {
    try {
      this.auth =
        (await signedInProviders()).size > 0
          ? "authenticated"
          : "unauthenticated";
    } catch (error) {
      console.warn(
        `[opencode] its sign-ins here were not read: ${errorText(error)}`
      );
    }
  }

  /** The machine's keepers as OpenCode's servers reach them. */
  readonly #keepers = new KeeperPool();
  readonly #serverOwner = this.#newOwner(undefined);
  readonly #machine: ServerSlot = {
    account: undefined,
    applied: null,
    client: null,
    idleSince: null,
    owner: this.#serverOwner,
    ready: null,
    starting: false,
  };
  /** Every account's own server this agent keeps or has a record of, by account. */
  readonly #accounts = new Map<string, ServerSlot>();
  /** Every view's server this agent keeps or has a record of, by its home ({@link homeOf}). */
  readonly #views = new Map<string, ViewSlot>();
  #recorded: Promise<void> | null = null;
  /** An account's server being replaced or verified by the config watcher: one at a time. */
  #accountApplying: boolean;
  #accountCatalogs: Record<string, ModelInfo[]> | undefined;
  /** The 1.x servers ended and the 1.x database kept, once, before the first 2.0 server starts. */
  #cutover: Promise<void> | null = null;

  get #client(): OpencodeClient | null {
    return this.#machine.client;
  }
  set #client(client: OpencodeClient | null) {
    this.#machine.client = client;
  }
  get #ready(): Promise<OpencodeClient> | null {
    return this.#machine.ready;
  }
  set #ready(ready: Promise<OpencodeClient> | null) {
    this.#machine.ready = ready;
  }

  #newOwner(account: string | undefined, view?: string): OpencodeServerOwner {
    return new OpencodeServerOwner(
      () => this.sessiond(),
      (epoch) => this.#keepers.byEpoch(epoch),
      (sessiond, procId, spec, signal) =>
        attachOpencodeServer({ sessiond, procId, spec, signal }),
      isMachineAgent,
      (identity) => this.#whyNotIdle(identity),
      account,
      view === undefined
        ? undefined
        : { workspace: view, enter: (spec) => enterView(view, spec) }
    );
  }

  /** The view's server slot for sessions on `account`, made on first use. */
  #viewSlot(view: string, account: string | undefined): ViewSlot {
    const home = homeOf(account, view);
    let slot = this.#views.get(home);
    if (!slot) {
      slot = {
        account,
        view,
        applied: null,
        client: null,
        idleSince: null,
        owner: this.#newOwner(account, view),
        ready: null,
        starting: false,
      };
      this.#views.set(home, slot);
    }
    return slot;
  }

  /** The account's server slot, made on first use. */
  #accountSlot(account: string): ServerSlot {
    let slot = this.#accounts.get(account);
    if (!slot) {
      slot = {
        account,
        applied: null,
        client: null,
        idleSince: null,
        owner: this.#newOwner(account),
        ready: null,
        starting: false,
      };
      this.#accounts.set(account, slot);
    }
    return slot;
  }

  /**
   * The server a session on `account` runs in: in a workspace's Linux view
   * (`view`), that view's own for the account; else the account's own, or
   * the machine's.
   */
  #slotOf(account: string | undefined, view?: string): ServerSlot {
    if (view !== undefined) {
      return this.#viewSlot(view, account);
    }
    return account === undefined ? this.#machine : this.#accountSlot(account);
  }

  #slots(): ServerSlot[] {
    return [this.#machine, ...this.#accounts.values(), ...this.#views.values()];
  }

  /** The slot whose server a generation is (or was). */
  #slotOfGeneration(identity: ServerIdentity): ServerSlot | undefined {
    return this.#slots().find((slot) =>
      slot.owner.generations.some(
        (generation) => generation.procId === identity.procId
      )
    );
  }

  /** Every recorded 2.0 generation of every server, the machine's and each account's. */
  #generations(): ServerIdentity[] {
    return this.#slots()
      .flatMap((slot) => slot.owner.generations)
      .filter((generation) => !isV1(generation));
  }

  /**
   * The accounts' servers an earlier agent left running, from the keeper's
   * records: custody, recovery and every reading of the machine's runners
   * take them in, so none is mistaken for a stranger's.
   */
  #loadRecorded(): Promise<void> {
    this.#recorded ??= (async () => {
      for (const account of await OpencodeServerOwner.recordedAccounts()) {
        this.#accountSlot(account);
      }
      for (const {
        workspace,
        account,
      } of await OpencodeServerOwner.recordedViews()) {
        this.#viewSlot(workspace, account);
      }
      await Promise.all(
        this.#slots().map((slot) => slot.owner.liveGenerations())
      );
      await this.#endDeadServers();
    })().catch((error: unknown) => {
      this.#recorded = null;
      throw error;
    });
    return this.#recorded;
  }

  async #liveGenerations(): Promise<ServerIdentity[]> {
    await this.#loadRecorded();
    return (
      await Promise.all(
        this.#slots().map((slot) => slot.owner.liveGenerations())
      )
    )
      .flat()
      .filter((generation) => !isV1(generation));
  }

  /** Whether any session or subagent of this agent is on a generation of the slot's server. */
  #slotHeld(slot: ServerSlot): boolean {
    // The person's own sign-ins are renewed on the machine's server alone
    // ({@link #freshSignIn}): it stays up while a workspace's session is on
    // them, as each start of it reads all of theirs.
    if (
      slot === this.#machine &&
      [...this.#sessions.values()].some(
        ({ account, view }) => view !== undefined && account === undefined
      )
    ) {
      return true;
    }
    const procIds = new Set(slot.owner.generations.map((g) => g.procId));
    return (
      [...this.#sessionOwners.values()].some((owner) =>
        procIds.has(owner.procId)
      ) ||
      [...this.#children.values()].some((child) =>
        procIds.has(child.identity.procId)
      )
    );
  }
  #verifiedProcId: string | null = null;
  #opening = 0;
  /**
   * MCP mutations running against a server's client (a fleet server's
   * `connect`, {@link #startFailedAt}): a lease, so no cutover closes that
   * client mid-call (e1ce75227) and no location it runs in is evicted
   * ({@link #operationsPending}). Reads are not leased.
   */
  #mutatingMcp = 0;
  /** Fleet syncs running: a pass waits for them ({@link #mendFleetMcp}), an agent restart too ({@link restartHolds}). */
  #syncing = 0;
  /** The locations a release is waiting on, by generation and directory ({@link #releaseDirectory}). */
  readonly #releasing = new Set<string>();
  /**
   * The fleet servers the machine's active generation was launched with
   * ({@link fleetDigest}), known for a generation this agent launched or
   * verified against its own launch; none for one it could not.
   */
  #activeFleet: { fleet: string; procId: string } | null = null;
  /**
   * The last reading that booted a location to read the fleet's servers
   * ({@link #readFleetMcpNow}): the fleet servers of the generation it was
   * read on (null when not known), the servers it read, what each read, and
   * whether each came to a lasting verdict. A sync, a report and a pass find
   * there whether the servers the active generation runs were read already
   * ({@link #takenReading}).
   */
  #fleetMcpRead: {
    fleet: string | null;
    names: ReadonlySet<string>;
    settled: boolean;
    states: Record<string, FleetItemState>;
  } | null = null;
  /** Each fleet server's state as last reported for the machine, by name ({@link #heardFleetMcp}). */
  readonly #fleetMcpReported = new Map<string, FleetItemState["state"]>();
  /** The next pass that reads unsettled fleet servers again ({@link #mendFleetMcp}). */
  #mendTimer: (() => void) | null = null;
  /** Passes in a row that left a fleet server unsettled: the backoff's exponent. */
  #mendAttempt = 0;
  /** Fleet MCP reads and passes, one at a time ({@link #fleetMcpTurn}). */
  readonly #fleetMcpQueue = makeLock();
  readonly #activities = new Map<string, OpencodeActivity>();
  readonly #generationClients = new Map<string, OpencodeClient>();
  readonly #sessionOwners = new Map<string, ServerIdentity>();
  /**
   * The replaced server, by its keeper's name, that a session at rest stays on
   * while work it left behind runs there, by its instance ({@link #migrate}
   * says when): its messages go there meanwhile.
   */
  readonly #staying = new Map<string, string>();
  /**
   * How many things said to a conversation are on their way to its server, by
   * OpenCode's id of it: it goes to no other server meanwhile ({@link
   * #migrate}, {@link #bringHome}), and nothing sets out while it goes.
   * Counted in {@link #handOver} alone.
   */
  readonly #handing = new Map<string, number>();
  /** The stop of a conversation that isn't done, with a person's presses for it, by OpenCode's id of it. It goes once the stop is done, or the session goes on: started again, or sent something. */
  readonly #presses = new Map<string, StopPresses>();
  readonly #pendingSessionAddresses = new Map<
    string,
    import("@cawco/core/protocol").SessionAddress
  >();
  /** Each session's handoff to its server's active generation in flight, by instanceId ({@link #migrate}). */
  readonly #migrations = makeJoin<string, void>();
  /** Each held session's reattach in flight, by instanceId ({@link reattach}). */
  readonly #pendingRecoveries = makeJoin<string, OpencodeSession | undefined>();
  #recoveryWave: RecoveryWave | null = null;
  /** Ends the handoff pass's wait, while one is due. */
  #handoffTimer: (() => void) | null = null;
  #deferredRevision: string | null = null;
  // Keyed by instanceId, not OpenCode's own session id: a resume reuses the
  // same session key, so several live instances can share one OpenCode
  // session id. Event routing, which only has OpenCode's id off the wire,
  // goes through {@link OpencodeHarness.#sessionForSid}.
  readonly #sessions = new Map<string, OpencodeSession>();
  readonly #children = new Map<
    string,
    { parent: OpencodeSession; callID: string; identity: ServerIdentity }
  >();
  #disposed: boolean;
  /**
   * The one subscription loop each server generation has, by the controller
   * that ends it. A loop runs only while it is the one on record here:
   * stopping it ends the loop rather than reconnecting beside its
   * replacement, so no event of a generation arrives twice.
   */
  readonly #pumps = new Map<string, AbortController>();
  /** Each generation's subscription being up, met or failed by its current one ({@link #feedOnce}). */
  readonly #pumpReady = new Map<string, Deferred.Deferred<void, Error>>();
  /** Generations whose subscription is up right now. */
  readonly #pumpConnected = new Set<string>();
  /** Recoveries and reconciles at once: four, the rest waiting their turn in the order they asked ({@link #withRecovery}). */
  readonly #recoverySlots = Semaphore.makeUnsafe(4);
  /** Recoveries and reconciles running or waiting for a slot. */
  #recovering = 0;
  /** Recoveries and reconciles running. */
  #recoveriesRunning = 0;
  #recoveryHighWater = 0;
  /** Each session's reconcile in flight ({@link #reconcile}). */
  readonly #reconcileJobs = makeJoin<string, void>();
  readonly #reconcileAgain = new Set<OpencodeSession>();
  /** Session moves between servers in flight, by OpenCode session id: one at a time each. */
  readonly #moves = makeJoin<string, void>();

  /** What provider accounts reach OpenCode's own sign-ins and servers through (daemon.ts hands it to them). */
  readonly accountsHost: OpencodeAccountsHost;

  constructor() {
    this.#accountApplying = false;
    this.#disposed = false;
    this.#converging = false;
    this.#passReadsSpentSaid = false;
    const reconcileJobs = this.#reconcileJobs;
    gaugeTables("opencode", {
      slots: this.#accounts,
      sessions: this.#sessions,
      children: this.#children,
      activities: this.#activities,
      sessionOwners: this.#sessionOwners,
      generationClients: this.#generationClients,
      pumps: this.#pumps,
      reconcileJobs: {
        get size() {
          return reconcileJobs.keys().length;
        },
      },
    });
    // The machine's tools moved (an install this agent ran, or this adapter
    // finding another version): the next call reads the binary again, not a
    // probe up to 30 s old.
    onToolsMoved(() => {
      this.#versionProbe = null;
    });
    // A credential the agent wrote reaches the account's running server now
    // (2.0 applies a switch from the next request, settled #8).
    onAccountCredential((account) => {
      for (const slot of [
        this.#accounts.get(account),
        ...[...this.#views.values()].filter((one) => one.account === account),
      ]) {
        if (!slot?.client) {
          continue;
        }
        putCredential(account, slot.client).catch((error: unknown) =>
          console.warn(
            `[opencode] ${slotName(slot)} server: account ${account}'s credential did not reach it: ${errorText(error)}`
          )
        );
      }
    });
    this.accountsHost = {
      carryOut: (account) => this.#carryOut(account),
      ownCredentials: () => ownCredentials(),
      removeOwnCredential: async (id) => {
        const client = await this.#ensure();
        answerOf(
          await askOpencode((options) =>
            client.credential.remove({ credentialID: id }, options)
          ),
          `the removal of credential ${id}`
        );
      },
      freshSignIn: (workspace, copy) => this.#freshSignIn(workspace, copy),
    };
  }

  /**
   * Before an account goes from this machine: every root session in its
   * server's database moved to the machine's server with its subagent
   * sessions ({@link #bringHome}), whatever the homes record says, then the
   * account's server ended. A session running there, or a move or an end
   * that fails, throws, and the account stays as it is.
   */
  async #carryOut(account: string): Promise<void> {
    const client = await this.#ensureAccount(account);
    const roots = await allSessions(client, {});
    for (const root of roots) {
      await setHome([root.id], account);
      await this.#bringHome(root.id, "");
    }
    const slot = this.#accountSlot(account);
    slot.client = null;
    slot.ready = null;
    slot.applied = null;
    await slot.owner.endAll();
    console.info(
      `[opencode] account ${account}: ${roots.length} session(s) carried to the machine's server, and its server ended, before the account goes`
    );
  }

  // ---------------------------------------------------- config convergence

  /**
   * State of the config convergence subsystem: the desired and applied
   * hashes of the machine's opencode.json and versions of the binary; only
   * the latest desired revision matters.
   */
  #desiredHash: string | null = null;
  #appliedHash: string | null = null;
  #desiredVersion: string | null = null;
  #appliedVersion: string | null = null;
  #versionProbe: Promise<string> | null = null;
  #versionProbedAt = 0;
  #configState: "idle" | "pending" | "applying" | "applied" | "error" = "idle";
  #configError: string | null = null;
  /** Ends the config watcher, while it watches. */
  #configWatchTimer: (() => void) | null = null;
  #checkingPublication = false;
  #retryConfigAt = 0;
  /** Whether this agent keeps the server converged; see {@link readsThisConfig}. */
  #converging: boolean;

  /** Lock held while a config change is applied: spawns queue behind it. */
  #applyGate: Latch.Latch | null = null;
  readonly #pendingSpawns: {
    started: Deferred.Deferred<HarnessSession, unknown>;
    spec: SpawnPayload;
    ctx: HarnessContext;
  }[] = [];

  /**
   * {@link configHash} of opencode.json as it is on disk now, with the
   * placed servers' revision ({@link OPENCODE_PLACED_REVISION}), the fleet's
   * servers and the held catalog's entries for
   * the providers this machine's servers serve ({@link catalogDigest}).
   * Null when opencode.json is missing or malformed.
   */
  async #hashConfig(): Promise<string | null> {
    const configHashed = await this.#configFileHash();
    if (configHashed === null) {
      return null;
    }
    // The placed servers' revision too: a location takes its place's as it
    // boots, so only a place it had that changed moves it
    // (placedRevisionMoved), never a place added or gone.
    const placed = (
      await readFile(OPENCODE_PLACED_REVISION, "utf8").catch(() => "")
    ).trim();
    // The fleet's servers too: a location takes them as it boots.
    const fleet = await readOwnJson(OPENCODE_FLEET_MCP, opencodeFleetMcpOf);
    // The catalog too: a server reads it only as it starts.
    const catalog = holdsCatalog() ? await catalogDigest() : "";
    if (!(placed || (fleet && Object.keys(fleet).length > 0) || catalog)) {
      return configHashed;
    }
    const hash = createHash("sha256").update(configHashed);
    if (placed) {
      hash.update(`placed:${placed}`);
    }
    if (fleet && Object.keys(fleet).length > 0) {
      hash.update(`fleet:${canonicalJson(fleet)}`);
    }
    return hash.update(catalog).digest("hex");
  }

  /** opencode.json's text when it was last hashed, and its {@link configHash}. */
  #configHashed: { hash: string; text: string } | undefined;

  /**
   * {@link configHash} of opencode.json as it is on disk now, computed again
   * only when its text changed: the watcher asks every 2 s. Null when it is
   * malformed or cannot be read. None there is the person's config being
   * empty, as OpenCode reads it ({@link readDiskConfig}).
   */
  async #configFileHash(): Promise<string | null> {
    const text = await readDiskConfig();
    if (text === null) {
      return null;
    }
    if (this.#configHashed?.text === text) {
      return this.#configHashed.hash;
    }
    let config: unknown;
    try {
      config = JSON.parse(text);
    } catch {
      return null;
    }
    if (!config) {
      return null;
    }
    const hash = configHash(config);
    this.#configHashed = { hash, text };
    return hash;
  }

  /**
   * A new session's first turn runs on the config and catalog as they are
   * now: the held catalog confirmed the source's ({@link opencodeModels}),
   * and the server it opens on started on both, replaced first when it did
   * not (a change the watcher left for the next need, {@link #applyIfNeeded},
   * included). Refused, in words, when either cannot be had.
   */
  async #configCurrent(
    account: string | undefined,
    view?: string
  ): Promise<void> {
    if (!this.#converging) {
      return;
    }
    if (holdsCatalog()) {
      await opencodeModels.current();
    }
    // The machine's server first: an account's launch carries its revision.
    const hash = await this.#hashConfig();
    if (hash !== null && hash !== this.#appliedHash) {
      this.#desiredHash = hash;
      this.#configState = "pending";
    }
    if (this.#configState === "pending") {
      const unsettled = await this.#configSettled();
      if (unsettled) {
        throw new Error(
          `This machine's OpenCode config or model catalog changed and its server has not restarted on it (${unsettled.detail}); nothing was started.`
        );
      }
    }
    let slot: ServerSlot | undefined;
    if (view !== undefined) {
      slot = this.#views.get(homeOf(account, view));
    } else if (account === undefined) {
      return;
    } else {
      slot = this.#accounts.get(account);
    }
    if (!slot?.client) {
      // Its server starts on the current launch (#ensureAccount, #ensureView).
      return;
    }
    const { revision, launch } = await this.#slotRevision(slot);
    if (slot.applied !== revision) {
      await this.#replaceAccount(slot, launch, revision);
    }
  }

  /**
   * The machine's OpenCode, through the catalog's version gate (tools.ts
   * `toolGate`: missing, or not OPENCODE_VERSION, refuses the start in its
   * sentence, with its fix). Read at most every 30 s; upgrading it does not
   * replace sessiond's server.
   */
  #installedVersion(): Promise<string> {
    if (!this.#versionProbe || Date.now() - this.#versionProbedAt >= 30_000) {
      this.#versionProbedAt = Date.now();
      // The server API and the plugin are OPENCODE_VERSION's: no other release starts.
      this.#versionProbe = toolGate(OPENCODE_SPEC).then((gate) => {
        if (gate.refused || !gate.version) {
          throw new Error(gate.words);
        }
        return gate.version;
      });
    }
    return this.#versionProbe;
  }

  /** Watch config every 2s and the installed binary every 30s. */
  #startConfigWatcher(): void {
    if (this.#configWatchTimer) {
      return;
    }
    // Each tick 2 s after the last ended: one tick at a time.
    this.#configWatchTimer = every(
      "opencode config watch",
      2000,
      Effect.promise(() =>
        this.#configTick().catch((error: unknown) =>
          console.warn(`[opencode] convergence probe failed: ${error}`)
        )
      )
    );
  }

  #stopConfigWatcher(): void {
    if (this.#configWatchTimer) {
      this.#configWatchTimer();
      this.#configWatchTimer = null;
    }
  }

  /**
   * One tick of the config watcher: compare desired with applied, and apply
   * as {@link #applyIfNeeded} does; `now` (a fleet sync that moved the
   * fleet's servers) applies whatever runs.
   */
  async #configTick(now = false): Promise<void> {
    if (!((await this.#tendServers()) && this.#converging)) {
      return;
    }
    let needed = now;
    const hash = await this.#hashConfig();
    const version = await this.#installedVersion();
    await this.#upkeep();
    // A keeper handover left the machine's server on the keeper before it:
    // it is replaced at rest as one on another config is.
    if (
      this.#appliedHash !== null &&
      !this.#applyGate &&
      (await this.#serverOwner.onRetiringKeeper())
    ) {
      console.info(
        `[opencode] the machine's server ${this.#serverOwner.active?.procId} runs on a retiring session keeper; a server on the current one takes its sessions as each comes to rest`
      );
      this.#appliedHash = null;
      this.#appliedVersion = null;
      this.#configState = "pending";
      // The retiring keeper ends only once its server is replaced.
      needed = true;
    }
    const versionChanged = version !== this.#desiredVersion;
    this.#desiredVersion = version;
    if (hash === null) {
      if (
        this.#configState !== "error" ||
        this.#configError !== "malformed config"
      ) {
        this.#configState = "error";
        this.#configError = "malformed config";
        console.log(
          JSON.stringify({
            type: "config-convergence",
            state: "error",
            detail: "malformed opencode.json",
            at: Date.now(),
          })
        );
      }
      return;
    }
    if (!this.#client) {
      await this.#convergeWithoutMachine(hash);
      return;
    }
    if (hash === this.#appliedHash && version === this.#appliedVersion) {
      this.#desiredHash = hash;
      if (!this.#applyGate) {
        this.#configState = "applied";
        this.#configError = null;
        await this.#convergeAccounts();
      }
      return;
    }
    if (hash === this.#desiredHash && !versionChanged) {
      if (this.#configState === "pending" || this.#configState === "error") {
        this.#applyIfNeeded(needed);
      }
      return;
    }
    this.#desiredHash = hash;
    this.#configState = "pending";
    this.#configError = null;
    console.log(
      JSON.stringify({
        type: "config-convergence",
        state: "pending",
        detail: `new revision ${revisionOf(hash)}… vs applied ${revisionOf(this.#appliedHash) ?? "unknown"}; binary ${version} vs running ${this.#appliedVersion ?? "unknown"}`,
        at: Date.now(),
      })
    );
    this.#applyIfNeeded(needed);
  }

  /** A converging tick's upkeep before the config is compared: sign-ins, unkept servers, plugins. */
  async #upkeep(): Promise<void> {
    this.#signInChecksDue();
    await this.#leaveUnkept();
    await this.#prunePlugins();
  }

  /**
   * A tick with no machine's server running: the next starts on `hash`, and
   * each account's server running is squared with it now.
   */
  async #convergeWithoutMachine(hash: string): Promise<void> {
    this.#desiredHash = hash;
    if (!this.#applyGate) {
      await this.#convergeAccounts();
    }
  }

  /** The revision an apply was left for the next need on, said once ({@link #applyIfNeeded}). */
  #leftRevision: string | null = null;

  /**
   * A config change is applied now when something needs the machine's
   * server on it (`needed`: a fleet sync that moved the fleet's servers, a
   * session's start, a read of the fleet's servers, a retiring keeper) or
   * anything runs on it: a session or subagent on one of its generations, a
   * start queued or opening, a recovery. Otherwise nothing runs that would
   * take it, and starting a server for it is a server nobody asked for
   * (the catalog's five-minute refresh, a person's `opencode.json` edit, a
   * place added on an idle machine): it waits, `pending`, for the first
   * need ({@link #configSettled}, {@link #configCurrent}) or the first
   * session, whose next tick applies it.
   */
  #applyIfNeeded(needed: boolean): void {
    if (
      needed ||
      this.#slotHeld(this.#machine) ||
      this.#pendingSpawns.length > 0 ||
      this.#opening > 0 ||
      this.#recovering > 0 ||
      this.#pendingRecoveries.keys().length > 0
    ) {
      this.#leftRevision = null;
      detach(this.#attemptConfigApply(), "attemptConfigApply");
      return;
    }
    if (this.#leftRevision !== this.#desiredHash) {
      this.#leftRevision = this.#desiredHash;
      console.log(
        JSON.stringify({
          type: "config-convergence",
          state: "pending",
          detail: `revision ${revisionOf(this.#desiredHash)}… left for the next need: nothing runs on the machine's server ${this.#serverOwner.active?.procId ?? "(none)"}`,
          at: Date.now(),
        })
      );
    }
  }

  /**
   * A server in use whose active generation no keeper holds any more takes no
   * new session: its slot's client is dropped, and while a session is on it
   * the server is ensured again, which retires that generation and starts
   * one on the current keeper. Its sessions keep their own clients and
   * turns; each moves over at rest. With none on it, nothing is started:
   * the next start retires it ({@link OpencodeServerOwner.ensure}), and
   * until then it is ended once idle ({@link #retireIdle}).
   */
  async #leaveUnkept(): Promise<void> {
    for (const slot of this.#slots()) {
      if (!(
        slot.client && (await slot.owner.activeKeeperGone().catch(() => false))
      )) {
        continue;
      }
      const gone = slot.owner.active;
      console.info(
        `[opencode] ${slotName(slot)} server ${gone?.procId}/${gone?.pid}: no keeper holds it; a server on the current keeper takes its new sessions`
      );
      slot.client = null;
      slot.ready = null;
      // A view's starts again when a session there needs it, in its view.
      if (slot.view !== undefined || !this.#slotHeld(slot)) {
        continue;
      }
      await this.#ensureHome(homeOf(slot.account));
    }
  }

  /** When the machine is next read for CawCo servers no record names ({@link #adoptStrays}). */
  #straysDue = 0;
  /** When to look again at the ones the last read passed over (another agent may be starting one); undefined when it passed over none. */
  #straysAgainAt: number | undefined;

  /**
   * CawCo's servers that no record names ({@link unrecordedServers}), each
   * taken into the slot of the home it serves ({@link homeOfStray}), to be
   * retired. Read again {@link STRAY_SWEEP_MS} on, or sooner for one passed
   * over.
   */
  async #adoptStrays(): Promise<void> {
    if (!(await isMachineAgent())) {
      return;
    }
    this.#straysDue = Date.now() + STRAY_SWEEP_MS;
    try {
      const { strays, againAt } = await unrecordedServers(
        cawcoMcp().url,
        () => this.#keepers.held(),
        () =>
          new Set(this.#slots().flatMap((slot) => slot.owner.launching ?? []))
      );
      this.#straysAgainAt = againAt;
      this.#straysDue = Math.min(
        this.#straysDue,
        againAt ?? Number.POSITIVE_INFINITY
      );
      for (const stray of strays) {
        const { account, view } = homeParts(homeOfStray(stray));
        await this.#slotOf(account, view).owner.takeIn(stray.identity);
      }
    } catch (error) {
      console.warn(`[opencode] stray server sweep: ${errorText(error)}`);
    }
  }

  /** Every plugin version no recorded generation was launched on, gone. */
  async #prunePlugins(): Promise<void> {
    if (!this.#pluginDir) {
      return;
    }
    const kept = new Set([this.#pluginDir]);
    for (const slot of this.#slots()) {
      for (const generation of slot.owner.generations) {
        try {
          const flags = LAUNCH_FLAGS.parse(
            JSON.parse(generation.launch ?? "[]")
          );
          const dir = flags.find(([name]) => name === PLUGIN_FLAG)?.[1];
          if (dir) {
            kept.add(dir);
          }
        } catch {
          // A launch that cannot be read names no plugin to keep.
        }
      }
    }
    await prunePlugins(kept);
  }

  /**
   * A server no session has been on for {@link SERVER_IDLE_MS} is retired,
   * the machine's as each account's: it was started for a session, and that
   * need has ended. The next session starts one again.
   */
  async #retireIdle(): Promise<void> {
    const now = Date.now();
    for (const slot of this.#slots()) {
      if (
        !slot.owner.active ||
        this.#slotHeld(slot) ||
        slot.starting ||
        this.#operationsPending() ||
        this.#syncing > 0
      ) {
        slot.idleSince = null;
        continue;
      }
      slot.idleSince ??= now;
      if (now - slot.idleSince < SERVER_IDLE_MS) {
        continue;
      }
      slot.idleSince = null;
      slot.client = null;
      slot.ready = null;
      slot.applied = null;
      console.info(
        `[opencode] ${slotName(slot)} server: no session on it for ${SERVER_IDLE_MS / 60_000} minutes`
      );
      await slot.owner.retireActive();
    }
    await this.#dropGoneViews();
  }

  /**
   * The servers' upkeep on each tick, converging or not: dead servers ended,
   * strays taken in when due ({@link #adoptStrays}), retired generations
   * ended, idle servers retired ({@link #retireIdle}). False once nothing is
   * left to watch: the watcher stops, and the next start ({@link #ensure})
   * starts it again.
   */
  async #tendServers(): Promise<boolean> {
    await this.#endDeadServers();
    await this.#endSilentServers();
    if (Date.now() >= this.#straysDue) {
      await this.#adoptStrays();
    }
    for (const slot of this.#slots()) {
      slot.owner.maintain();
    }
    await this.#retireIdle();
    if (this.#holdsNothing()) {
      this.#stopConfigWatcher();
      return false;
    }
    return true;
  }

  /** Whether no server of this agent's runs or is still to be ended, none is to be looked at again, and nothing is on one or wants one. */
  #holdsNothing(): boolean {
    return (
      this.#straysAgainAt === undefined &&
      this.#slots().every((slot) => slot.owner.holdsNone && !slot.starting) &&
      this.#sessions.size === 0 &&
      this.#syncing === 0 &&
      !this.#operationsPending()
    );
  }

  /**
   * After an agent restart, the servers an earlier agent left running are
   * watched as this agent's own: each is retired once no session is on it
   * ({@link #retireIdle}), with no need to start one first, and so are
   * CawCo's servers no record names ({@link #adoptStrays}).
   * Before this, only a start did, and a server no session asked for again
   * ran on.
   */
  async #watchRecorded(): Promise<void> {
    if (await isMachineAgent()) {
      await keepEverySignIn();
    }
    await this.#loadRecorded();
    await this.#adoptStrays();
    if (!this.#holdsNothing()) {
      this.#startConfigWatcher();
    }
  }

  /** How the account's server is launched: the machine's launch, on the account's data dir and provider settings. */
  async #accountLaunch(account: string): Promise<ServerLaunch> {
    return serverLaunch(
      await this.#launchConfig(),
      await this.#plugin(),
      this.#desiredHash,
      {
        ...opencodeAccountEnv(account),
        XDG_DATA_HOME: opencodeAccountHome(account),
      }
    );
  }

  /** What an account's running server must have been verified on: the machine's binary, and its own launch. */
  async #accountRevision(account: string): Promise<{
    revision: string;
    launch: ServerLaunch;
  }> {
    const launch = await this.#accountLaunch(account);
    return {
      launch,
      revision: `${this.#desiredVersion}/${launchOf(launch)}`,
    };
  }

  /**
   * How a view's server is launched: the machine's launch on the view's own
   * data home ({@link opencodeViewHome}), with its account's provider
   * settings on one, and CawCo's plugin told the workspace it serves
   * (`CAWCO_ENV.viewWorkspace`): views of one folder share its path.
   */
  async #viewLaunch(
    view: string,
    account: string | undefined
  ): Promise<ServerLaunch> {
    return serverLaunch(
      await this.#launchConfig(),
      await this.#plugin(),
      this.#desiredHash,
      {
        ...(account === undefined ? {} : opencodeAccountEnv(account)),
        XDG_DATA_HOME: opencodeViewHome(view, account),
        [CAWCO_ENV.viewWorkspace]: view,
        ...(account === undefined ? { [CAWCO_ENV.personSignIns]: "1" } : {}),
      }
    );
  }

  /** What a slot's running server must have been verified on: an account's ({@link #accountRevision}) or a view's. */
  async #slotRevision(slot: ServerSlot): Promise<{
    revision: string;
    launch: ServerLaunch;
  }> {
    const { account, view } = slot;
    if (view === undefined) {
      if (account === undefined) {
        throw new Error(
          "The machine's server is verified by its own apply, not an account's."
        );
      }
      return await this.#accountRevision(account);
    }
    const launch = await this.#viewLaunch(view, account);
    return {
      launch,
      revision: `${this.#desiredVersion}/${launchOf(launch)}`,
    };
  }

  /** Every running account's server squared with the machine's config and binary, once the machine's own is. */
  async #convergeAccounts(): Promise<void> {
    if (this.#accountApplying || this.#applyGate || fenced()) {
      return;
    }
    this.#accountApplying = true;
    try {
      for (const slot of [
        ...this.#accounts.values(),
        ...this.#views.values(),
      ]) {
        const { account } = slot;
        if (
          slot.starting ||
          !(
            (account || slot.view !== undefined) &&
            slot.owner.active &&
            slot.client
          )
        ) {
          continue;
        }
        const { revision, launch } = await this.#slotRevision(slot);
        if (
          slot.starting ||
          (slot.applied === revision && !(await slot.owner.onRetiringKeeper()))
        ) {
          continue;
        }
        try {
          await this.#replaceAccount(slot, launch, revision);
        } catch (error) {
          console.warn(
            `[opencode] ${slotName(slot)} server was not replaced: ${errorText(error)}; tried again on the next tick`
          );
        }
      }
    } finally {
      this.#accountApplying = false;
    }
  }

  /**
   * A verified candidate for the account's server, published while the
   * incumbent's turns keep running; its sessions are handed over as they come
   * to rest. Both generations run on the account's one database (a second
   * server on it leaves the first one's running turn to finish, observed on
   * 2.0.28).
   */
  /**
   * An account's or a view's server for `launch`: the one its owner keeps
   * when it runs that launch, adopted and given its credential, verified on
   * the machine's binary while the machine's config converges (else the
   * watcher's to replace at rest); otherwise a new one in its place.
   */
  async #adoptOrReplace(
    slot: ServerSlot,
    launch: ServerLaunch,
    revision: string,
    attempt: boolean
  ): Promise<void> {
    const identity = await slot.owner.ensure(launch, {
      inputs: await startInputs(launch),
      attempt,
    });
    if (identity.launch !== launchOf(launch)) {
      await this.#replaceAccount(slot, launch, revision);
      return;
    }
    const adopted = this.#adopt(slot, identity);
    answerOf(
      await askOpencode((options) => adopted.server.info(options)),
      "its server info"
    );
    if (this.#converging) {
      try {
        await this.#verifyApply(
          adopted,
          identity,
          this.#desiredVersion,
          undefined,
          launch
        );
        slot.applied = revision;
      } catch (error) {
        console.info(
          `[opencode] ${slotName(slot)} server is on another binary; the watcher replaces it at rest (${errorText(error)})`
        );
      }
    }
    await putSlotCredential(slot, adopted);
  }

  async #replaceAccount(
    slot: ServerSlot,
    launch: ServerLaunch,
    revision: string
  ): Promise<void> {
    const { account, view } = slot;
    let home: string;
    if (view !== undefined) {
      home = opencodeViewHome(view, account);
    } else if (account === undefined) {
      throw new Error("The machine's server is replaced by its own apply.");
    } else {
      home = opencodeAccountHome(account);
    }
    await prepareHome(home, view === undefined);
    await slot.owner.replace(
      launch,
      async (identity, signal) => {
        const candidate = this.#clientForGeneration(identity);
        await this.#verifyApply(
          candidate,
          identity,
          this.#desiredVersion,
          signal,
          launch
        );
        await putSlotCredential(slot, candidate);
      },
      (identity) => {
        const client = this.#adopt(slot, identity);
        slot.applied = revision;
        detach(this.#handoffIdle().catch(console.warn), "handoffIdle");
        // What it offers, as the catalog it started on says (#catalog): an
        // account's own server alone lists its catalog.
        if (account !== undefined && view === undefined) {
          detach(
            this.#readAccountCatalogSoon(account, client),
            "readAccountCatalogSoon"
          );
        }
      }
    );
  }

  #activity(identity: ServerIdentity): OpencodeActivity {
    const key = `${identity.epoch}/${identity.procId}/${identity.startedAt}`;
    let activity = this.#activities.get(key);
    if (!activity) {
      activity = new OpencodeActivity(key, identity.pid);
      this.#activities.set(key, activity);
    }
    return activity;
  }

  #clientForGeneration(identity: ServerIdentity): OpencodeClient {
    let client = this.#generationClients.get(identity.procId);
    if (!client) {
      if (isV1(identity) || identity.password === undefined) {
        throw new Error(
          "An OpenCode server on this machine is an older version (1.x) that CawCo can't reach. CawCo ends it once nothing runs on it and starts the current version in its place; try again then."
        );
      }
      client = opencodeClient({
        url: identity.url,
        password: identity.password,
      });
      this.#generationClients.set(identity.procId, client);
    }
    return client;
  }

  /**
   * The lines `client`'s generation writes to its keeper's ring, and its
   * exit, as a wait on it hears them (opencode-server.ts `serverLife`); none
   * for a client no recorded generation answers on.
   */
  #lifeOf(client: OpencodeClient): ServerLife {
    const identity = this.#generations().find(
      (generation) => this.#generationClients.get(generation.procId) === client
    );
    return (hear, signal) => {
      if (!identity) {
        return;
      }
      this.#keepers
        .byEpoch(identity.epoch)
        .then((keeper) => {
          if (!keeper) {
            hear.gone();
            return;
          }
          serverLife(
            keeper,
            identity.procId,
            identity.pid,
            false
          )(hear, signal);
        })
        .catch(() => undefined);
    };
  }

  /**
   * The session handed to the active generation of its own server, once it
   * is at rest there. A config change makes a new generation of the same
   * server, on the same database: the session is already there. A session on
   * another home's server (another build ran it there, or it changed its
   * account while a turn began) has its conversation brought home first.
   *
   * While work it left in the background runs on the old server, the session
   * stays there ({@link #staying}), and what it is sent is read there: its
   * end is told on that server alone, and ends with it, as a build half done
   * does. A server at rest is no such work ({@link #worksBehind}). Nothing keeps it on an account it was moved off: a
   * subagent that still runs there is ended, as the move ended its turn.
   *
   * Something on its way to the old server ({@link #handing}) keeps it there
   * for now: it could arrive between the last look at the conversation and
   * its removal, and be gone with it.
   */
  #migrate(session: OpencodeSession): Promise<void> {
    const slot = this.#slotOf(session.account, session.view);
    const target = slot.owner.active;
    const old = this.#sessionOwners.get(session.instanceId);
    const { sessionId } = session;
    if (!(target && old && sessionId) || target.procId === old.procId) {
      return Promise.resolve();
    }
    // biome-ignore lint/complexity/noExcessiveCognitiveComplexity: one handoff transaction verifies old custody, target provenance and attachment stability
    return this.#migrations.runPromise(session.instanceId, async () => {
      const oldClient = this.#clientForGeneration(old);
      const idleOn = async (): Promise<boolean> =>
        (await this.#activity(old).sessionState(oldClient, sessionId)).kind ===
          "decided" && this.#activity(old).state(sessionId) === "idle";
      // Asked within its time, whatever is on its way there: a server that has
      // gone quiet is said to whoever waits, and nothing more is sent to it.
      const asked = await this.#activity(old).sessionState(
        oldClient,
        sessionId
      );
      if (asked.kind !== "decided") {
        console.warn(
          `[opencode] handoff ${session.instanceId}: ${old.procId}/${old.pid} didn't say whether its turn runs: ${asked.reason}`
        );
        throw new ServerSilent({
          message:
            "This message wasn't sent: this session's OpenCode server isn't answering. Send it again later.",
        });
      }
      if (this.#handing.has(sessionId)) {
        return;
      }
      if (this.#activity(old).state(sessionId) !== "idle") {
        throw new Error(
          "This message wasn't sent: this session's OpenCode server is being replaced, and its last turn is still running on the old one. Send it again."
        );
      }
      if (session.turnInFlight) {
        await this.#reconcile(session);
      }
      if (session.turnInFlight) {
        throw new Error(
          "This message wasn't sent: this session's OpenCode server is being replaced, and its last turn is still running on the old one. Send it again."
        );
      }
      const from = this.#slotOfGeneration(old);
      const elsewhere = from !== undefined && from !== slot;
      // What it left running on another account ends as the conversation goes ({@link #bringHome}).
      const leavesAccount = elsewhere && from.account !== slot.account;
      if (
        !leavesAccount &&
        (await this.#worksBehind(session, sessionId, old, elsewhere))
      ) {
        this.#staying.set(session.instanceId, old.procId);
        return;
      }
      const client = this.#clientForGeneration(target);
      // The session's location on the target, ready as a spawn's is before
      // its first prompt: CawCo's plugin loaded there and its MCP servers
      // done connecting. The target boots it on its first request, and a
      // prompt before its servers connect loses their tools for that turn
      // (anomalyco/opencode#54794).
      await assertPluginLoaded(
        client,
        session.directory,
        this.#lifeOf(client),
        this.#lifetimeSignal()
      );
      const unconnected = await waitForMcp(
        client,
        session.directory,
        this.#lifetimeSignal()
      );
      if (!elsewhere) {
        // Both generations read one database: the newest message each sees is
        // the same, or the candidate has not caught up with the incumbent.
        const [before, after] = await Promise.all([
          newestMessage(oldClient, sessionId),
          newestMessage(client, sessionId),
        ]);
        if (before !== after) {
          throw new Error(
            "This message wasn't sent: this session's new OpenCode server hasn't caught up with its last turn yet. Send it again."
          );
        }
      }
      if (!(await idleOn())) {
        throw new Error(
          "This message wasn't sent: this session's OpenCode server is being replaced, and a turn started on the old one. Send it again."
        );
      }
      if (elsewhere) {
        try {
          await this.#carryHome(session, sessionId, oldClient, client);
        } catch (error) {
          if (error instanceof StillAtWork) {
            // A turn began meanwhile: it goes on there, what is sent joins it, and the next look moves it.
            return;
          }
          throw error;
        }
      }
      if (
        this.#sessions.get(session.instanceId) !== session ||
        this.#sessionOwners.get(session.instanceId)?.procId !== old.procId
      ) {
        throw new Error(
          "This message wasn't sent: this session's OpenCode server changed while the message was on its way. Send it again."
        );
      }
      if (slot.owner.active?.procId !== target.procId) {
        throw new Error(
          "This message wasn't sent: this session's OpenCode server changed while the message was on its way. Send it again."
        );
      }
      this.#activity(old).unbind(sessionId, session.instanceId);
      for (const [id, child] of this.#children) {
        if (child.parent === session && child.identity.procId === old.procId) {
          this.#activity(old).unbind(id, session.instanceId);
        }
      }
      this.#sessionOwners.set(session.instanceId, target);
      this.#staying.delete(session.instanceId);
      this.#activity(target).bind(sessionId, session.instanceId);
      session.rebindClient(client);
      console.info(
        `[opencode] handoff ${session.instanceId}: ${old.procId}/${old.pid} → ${target.procId}/${target.pid}`
      );
      await this.#ensurePump(target);
      if (this.#sessions.get(session.instanceId) !== session) {
        throw new Error(
          "This message wasn't sent: this session stopped or restarted while its OpenCode server was being replaced. Send it again."
        );
      }
      await session.mcpUnconnected(unconnected);
    });
  }

  /** Whether a subagent of `sessionId` has a turn running on `identity`, as that server says. */
  async #subagentRuns(
    identity: ServerIdentity,
    sessionId: string
  ): Promise<boolean> {
    const client = this.#clientForGeneration(identity);
    const running = answerOf(
      await askOpencode((options) =>
        subagentsRunning(client, sessionId, options)
      ),
      "which subagents run"
    );
    return running.length > 0;
  }

  /** Each session's servers at rest on the replaced server it stays on ({@link #worksBehind}), with that server's name, and until when its commands there count as work unasked. */
  readonly #resting = new WeakMap<
    OpencodeSession,
    { procId: string; servers: ServersAtRest; worksUntil: number }
  >();

  /**
   * Whether work of `session`'s that would be lost with it runs on `identity`,
   * the server it is to leave: a subagent's turn, or a command that is no
   * server at rest ({@link ServersAtRest}), which is ended with `identity`,
   * and the session told. A workspace's command keeps it only on another home's
   * server: CawCo's plugin holds it inside, and a server goes on with the
   * plugin it started with.
   */
  async #worksBehind(
    session: OpencodeSession,
    sessionId: string,
    identity: ServerIdentity,
    elsewhere: boolean
  ): Promise<boolean> {
    if (await this.#subagentRuns(identity, sessionId)) {
      return true;
    }
    let resting = this.#resting.get(session);
    if (resting?.procId !== identity.procId) {
      resting = {
        procId: identity.procId,
        servers: new ServersAtRest(session.instanceId, identity.pid),
        worksUntil: 0,
      };
      this.#resting.set(session, resting);
    }
    if (Date.now() < resting.worksUntil) {
      return true;
    }
    const runs = await this.#commandsBehind(
      identity,
      sessionId,
      elsewhere ? session.workspace : undefined
    );
    if (runs === 0 || runs <= (await resting.servers.count())) {
      return false;
    }
    resting.worksUntil = Date.now() + WORK_LOOK_MS;
    return true;
  }

  /**
   * How many commands of `sessionId`'s or a subagent's of it run in the
   * background on `identity` ({@link #runsOn}), of which one that names no
   * session may be its: those of `workspace`, when it is named, among them,
   * another workspace's never.
   */
  async #commandsBehind(
    identity: ServerIdentity,
    sessionId: string,
    workspace: string | undefined
  ): Promise<number> {
    const runs = (await this.#runsOn(identity)).filter(
      (run) => run.workspace === undefined || run.workspace === workspace
    );
    if (runs.length === 0) {
      return 0;
    }
    const children = await allSessions(this.#clientForGeneration(identity), {
      parentID: sessionId,
    });
    const own = new Set([sessionId, ...children.map(({ id }) => id)]);
    return runs.filter(
      ({ sessionID }) => sessionID === undefined || own.has(sessionID)
    ).length;
  }

  /**
   * The server session `sessionId` of `workspace`, whose home is `to`, opens
   * on while work it left in the background runs there: one that its home's
   * active one replaced, or one of another home of
   * its account's, where another build ran it and its conversation still is.
   * It goes on from there once that has ended ({@link #migrate}). Nothing for a
   * session that goes to another account.
   */
  async #staysOn(
    sessionId: string,
    to: string,
    workspace: string | undefined
  ): Promise<ServerIdentity | undefined> {
    const home = (await readHomes())[sessionId] ?? "";
    const { account, view } = homeParts(home);
    if (account !== homeParts(to).account) {
      return;
    }
    const slot = this.#slotOf(account, view);
    for (const identity of await slot.owner.liveGenerations()) {
      if (
        !isV1(identity) &&
        identity.procId !== (home === to && slot.owner.active?.procId) &&
        ((await this.#subagentRuns(identity, sessionId)) ||
          (await this.#commandsBehind(
            identity,
            sessionId,
            home === to ? undefined : workspace
          )) > 0)
      ) {
        return identity;
      }
    }
  }

  /**
   * Where session `sessionId` of `workspace`, at rest, opens in `home`: on
   * the server work it left in the background still runs on ({@link
   * #staysOn}), else on the home's active one. Asked once the home has its
   * server: the first start of it after an update puts another in the place
   * of the one the work runs on. Asked again when one took the active one's
   * place meanwhile. One that does later finds the session on it, and its
   * work keeps it there ({@link #migrate}).
   */
  async #opensOn(
    sessionId: string,
    home: string,
    workspace: string | undefined
  ): Promise<{ identity: ServerIdentity; stays: boolean }> {
    const { account, view } = homeParts(home);
    const { owner } = this.#slotOf(account, view);
    await this.#ensureHome(home);
    const { active } = owner;
    if (!active) {
      throw new Error("no OpenCode server is running for it");
    }
    const left = await this.#staysOn(sessionId, home, workspace);
    if (left) {
      return { identity: left, stays: true };
    }
    return owner.active?.procId === active.procId
      ? { identity: active, stays: false }
      : await this.#opensOn(sessionId, home, workspace);
  }

  /**
   * An attached session's conversation brought to its own server's database
   * ({@link #bringHome}), from the server of another home it ran on. One its
   * own server then can't read, or reads empty where it was not, is refused:
   * the session never goes on without its history.
   */
  async #carryHome(
    { account, instanceId, view, workspace }: OpencodeSession,
    sessionId: string,
    from: OpencodeClient,
    to: OpencodeClient
  ): Promise<void> {
    const before = await newestMessage(from, sessionId).catch(
      unlessGone("gone")
    );
    try {
      await this.#bringHome(sessionId, homeOf(account, view), {
        instanceId,
        workspace,
      });
    } catch (error) {
      if (error instanceof StillAtWork) {
        throw error;
      }
      console.warn(
        `[opencode] session ${sessionId} was not brought to ${homeName(homeOf(account, view))}: ${errorText(error)}`
      );
      throw new Error(
        "This message wasn't sent: this conversation couldn't be brought to the session's new OpenCode server. Send it again. If that fails too, stop the session and start it again.",
        { cause: error }
      );
    }
    const after = await newestMessage(to, sessionId).catch(unlessGone("gone"));
    if (after === "gone" || (after === "empty" && before !== "empty")) {
      throw new Error(
        "This message wasn't sent: this session's OpenCode server was replaced, and the new one can't read this conversation. Stop the session and start it again."
      );
    }
  }

  /**
   * `send` made with `session` on the server that what is said to it goes to,
   * its conversation held there meanwhile ({@link #handing}). The hold ends
   * with `send`, however that ends, here and nowhere else: the server has it,
   * refuses it, or is gone, which fails the request. A server that neither
   * answers nor ends keeps it: its conversation can't be read off it then
   * either. A message taken back before it is sent never gets here.
   */
  async #handOver<A>(
    session: OpencodeSession,
    forTurn: boolean,
    send: () => Promise<A>
  ): Promise<A> {
    // What is sent to it takes a stop asked before back.
    this.#presses.delete(session.sessionId ?? "");
    const sessionId = await this.#prepareDispatch(session, forTurn);
    this.#handing.set(sessionId, (this.#handing.get(sessionId) ?? 0) + 1);
    try {
      return await send();
    } finally {
      const others = (this.#handing.get(sessionId) ?? 1) - 1;
      if (others > 0) {
        this.#handing.set(sessionId, others);
      } else {
        this.#handing.delete(sessionId);
      }
    }
  }

  /** `session` brought to the server that what is said to it goes to: OpenCode's id of it, taken by {@link #handOver} at once. */
  async #prepareDispatch(
    session: OpencodeSession,
    forTurn: boolean
  ): Promise<string> {
    if (forTurn) {
      this.#signInsUnrenewed.clear();
    }
    if (this.#applyGate) {
      // The promise edge of the gate.
      await runPromise(this.#applyGate.await);
    }
    const left = this.#sessionOwners.get(session.instanceId);
    // The account's server stopped for being idle, or went down, since the
    // session last ran, or none ran yet as the session was taken back on
    // another home's: it starts, and the session goes to it. A message sent
    // is an explicit attempt, as a session's start is: a start refused
    // earlier is tried again for it (ServerStart).
    if (
      session.account !== undefined ||
      session.view !== undefined ||
      (left &&
        this.#slotOfGeneration(left) !==
          this.#slotOf(session.account, session.view))
    ) {
      await this.#ensureHome(homeOf(session.account, session.view), true);
    }
    // A send into a turn that runs on a server being replaced (an update's
    // new launch) joins it there; the session moves once it is at rest. One
    // that is moving is waited for, a turn begun meanwhile or not.
    const runsOn = this.#sessionOwners.get(session.instanceId);
    if (!(
      runsOn &&
      !this.#migrations.isRunning(session.instanceId) &&
      session.sessionId &&
      session.turnInFlight &&
      this.#activity(runsOn).state(session.sessionId) !== "idle"
    )) {
      await this.#migrate(session);
    }
    if (this.#sessions.get(session.instanceId) !== session) {
      throw new Error(
        "This message wasn't sent: this session stopped or restarted while the message was on its way. Send it again."
      );
    }
    const identity = this.#sessionOwners.get(session.instanceId);
    if (!(identity && session.sessionId)) {
      throw new Error(
        "This message wasn't sent: no OpenCode server holds this session right now. Send it again."
      );
    }
    if (forTurn) {
      this.#activity(identity).observeBusy(session.sessionId);
    }
    return session.sessionId;
  }

  /**
   * The person's sign-ins OpenCode could not renew, by id, each as its row
   * was: none is asked for again before its row changes or a message is sent.
   */
  readonly #signInsUnrenewed = new Map<string, string>();
  /** The person's sign-ins being renewed, by id: a request of another session meanwhile waits for the one under way. */
  readonly #signInRenewals = makeJoin<string, void>();

  /**
   * Workspace `workspace`'s copy `copy` of one of the person's own sign-ins
   * brought up to the person's row, before a model request there uses it
   * (opencode-person-sign-ins.ts). One that is due is renewed first, by
   * OpenCode on the machine's server, which alone has what renews it. Answers
   * why the request can't go out, once the sign-in has run out.
   */
  async #freshSignIn(
    workspace: string,
    copy: string
  ): Promise<string | undefined> {
    const slot = this.#views.get(homeOf(undefined, workspace));
    if (!slot) {
      throw new Error(`no OpenCode server runs workspace ${workspace}`);
    }
    const id = copy.slice(PERSON_COPY.length);
    let { standing } = await keptSignIns(workspace, slot.client);
    let now = standing[copy];
    if (now?.due && this.#signInsUnrenewed.get(id) !== now.mark) {
      await this.#signInRenewals.runPromise(id, () => this.#renewSignIn(id));
      const asked = now.mark;
      ({ standing } = await keptSignIns(workspace, slot.client));
      now = standing[copy];
      if (now?.due) {
        this.#signInsUnrenewed.set(id, asked);
      }
    }
    return now?.over
      ? personSignInOverSentence(
          machineLabel(hostname()),
          opencodeModels.providerName(now.integrationID),
          now.integrationID
        )
      : undefined;
  }

  /** One of the person's own sign-ins, by its id, read by the machine's server as a request of its own reads it, which renews one that is due. A refusal is said, and leaves the row as OpenCode left it. */
  async #renewSignIn(credentialID: string): Promise<void> {
    try {
      const client = await this.#ensure();
      const quiet = await quietDir();
      const { signal } = new AbortController();
      await assertPluginLoaded(client, quiet, this.#lifeOf(client), signal);
      answerOf(
        await askOpencode((options) =>
          client.rpc.call(
            {
              rpcID: personSignInsRpc.id,
              method: "read",
              input: { credentialID },
              ...at(quiet),
            },
            options
          )
        ),
        "a sign-in"
      );
    } catch (error) {
      console.warn(
        `[opencode] one of the person's sign-ins was not renewed: ${errorText(error)}`
      );
    }
  }

  async #handoffIdle(): Promise<void> {
    if (this.#disposed) {
      return;
    }
    /** Bound elsewhere than its own server's active generation. */
    const away = (session: OpencodeSession): ServerIdentity | undefined => {
      const owner = this.#sessionOwners.get(session.instanceId);
      const target = this.#slotOf(session.account, session.view).owner.active;
      return owner && target && owner.procId !== target.procId
        ? owner
        : undefined;
    };
    const idle = [...this.#sessions.values()].filter((session) => {
      const owner = away(session);
      return (
        owner &&
        session.sessionId &&
        this.#activity(owner).state(session.sessionId) === "idle"
      );
    });
    await Promise.all(
      idle.map(async (session) => {
        try {
          await this.#migrate(session);
          session.configGateLifted();
        } catch (error) {
          console.warn(
            `[opencode] handoff ${session.instanceId} deferred: ${errorText(error)}`
          );
          if (error instanceof ServerSilent) {
            session.heldBySilence();
          }
        }
      })
    );
    for (const slot of this.#slots()) {
      slot.owner.maintain();
    }
    if (
      [...this.#sessions.values()].some((session) => away(session)) &&
      !this.#handoffTimer
    ) {
      this.#handoffTimer = later(
        "opencode handoff",
        2000,
        Effect.sync(() => {
          this.#handoffTimer = null;
          this.#handoffIdle().catch(console.warn);
        })
      );
    }
  }

  #custodyReadiness: () => boolean = () => false;

  setCustodyReadiness(read: () => boolean): void {
    this.#custodyReadiness = read;
    this.#watchRecorded().catch((error: unknown) =>
      console.warn(
        `[opencode] the servers an earlier agent left were not read: ${errorText(error)}`
      )
    );
  }

  #operationsPending(): boolean {
    return this.#pendingOperations().length > 0;
  }

  /** The operations still pending against this adapter's servers, in words. */
  #pendingOperations(): string[] {
    return [
      ...(this.#custodyReadiness() ? [] : ["custody not decided"]),
      ...(this.#applyGate === null ? [] : ["a config apply"]),
      ...(this.#pendingSpawns.length > 0
        ? [`${this.#pendingSpawns.length} start(s) queued`]
        : []),
      ...(this.#opening > 0 ? [`${this.#opening} session(s) opening`] : []),
      ...(this.#mutatingMcp > 0 ? ["an MCP change"] : []),
      ...(this.#migrations.keys().length > 0
        ? [`handoff of ${this.#migrations.keys().join(", ")}`]
        : []),
      ...(this.#moves.keys().length > 0
        ? [`move of ${this.#moves.keys().join(", ")}`]
        : []),
      ...(this.#pendingRecoveries.keys().length > 0 || this.#recovering > 0
        ? ["a recovery"]
        : []),
    ];
  }

  /**
   * What an agent restart would cut of this adapter's work: the operations it
   * runs against a server from this process, the starts queued behind a
   * config apply, and the sends it holds that the server has not admitted.
   * The server's own turns are not on it: the server runs under the keeper,
   * and the next agent reads them back.
   */
  restartHolds(): RestartHold[] {
    return [
      {
        reason: "opencode",
        ids: [
          ...(this.#applyGate || this.#checkingPublication
            ? ["config-apply"]
            : []),
          ...Array.from({ length: this.#opening }, (_, n) => `opening:${n}`),
          ...Array.from(
            { length: this.#mutatingMcp },
            (_, n) => `mcp-change:${n}`
          ),
          ...Array.from({ length: this.#syncing }, (_, n) => `fleet-sync:${n}`),
          ...this.#migrations.keys().map((id) => `handoff:${id}`),
          ...this.#moves.keys().map((id) => `move:${id}`),
        ],
      },
      {
        reason: "starting",
        ids: this.#pendingSpawns.map((pending) => pending.spec.instanceId),
      },
      {
        reason: "opencode-send",
        ids: [...this.#sessions.values()]
          .filter((session) => session.unhanded > 0)
          .map((session) => session.instanceId),
      },
    ];
  }

  /** The sessions any generation is running, and whether anything is unknown. */
  // biome-ignore lint/suspicious/useAwait: the Harness contract returns a promise; activity reporting itself is deliberately synchronous
  async busyInstances(): Promise<string[]> {
    const identity = this.#serverOwner.active;
    const generations = this.#generations();
    if (!identity && generations.length === 0) {
      return [];
    }
    const live = new Set(
      generations.map(
        (generation) =>
          `${generation.epoch}/${generation.procId}/${generation.startedAt}`
      )
    );
    for (const [key, retired] of this.#activities) {
      if (!live.has(key)) {
        retired.stop();
        this.#activities.delete(key);
      }
    }
    const snapshots = generations.map((generation) =>
      this.#activity(generation).report(this.#clientForGeneration(generation))
    );
    const operations = this.#operationsPending()
      ? ["opencode:pending-operations"]
      : [];
    return [
      ...new Set([
        ...snapshots.flatMap((snapshot) => snapshot.instances),
        ...operations,
      ]),
    ];
  }

  async #sessionBusy(
    sessionId: string,
    identity: ServerIdentity | undefined
  ): Promise<boolean> {
    if (!identity) {
      return true;
    }
    const observed = await this.#activity(identity).sessionState(
      this.#clientForGeneration(identity),
      sessionId
    );
    return observed.kind !== "decided" || observed.state !== "idle";
  }

  /**
   * Why this exact generation is not idle, in words for the retirement's
   * log line; undefined once two complete reads with a real sampling gap say
   * it runs nothing, no operation is pending and no session is bound to it.
   */
  async #whyNotIdle(identity: ServerIdentity): Promise<string | undefined> {
    if (isV1(identity)) {
      return (await this.#v1Idle(identity))
        ? undefined
        : "the 1.x server runs something or was not read (its own line says which)";
    }
    const pending = (): string | undefined => {
      const operations = this.#pendingOperations();
      return operations.length > 0
        ? `operations pending: ${operations.join(", ")}`
        : undefined;
    };
    const unread = (snapshot: ActivitySnapshot): string | undefined => {
      if (!snapshot.known) {
        return "its activity is not known";
      }
      return snapshot.instances.length > 0
        ? `its activity is busy: ${snapshot.instances.join(", ")}`
        : undefined;
    };
    const before = pending();
    if (before) {
      return before;
    }
    const activity = this.#activity(identity);
    const client = this.#clientForGeneration(identity);
    /**
     * What a session may have left running in its background ({@link
     * #runsOn}). Of one this build started and replaced, only what a session
     * left that hasn't gone on to the one in its place: what one that has left
     * behind ends with it and is told it ({@link #tellLostJobs}).
     */
    const background = async (): Promise<string | undefined> => {
      const replaced =
        this.#slotOfGeneration(identity)?.owner.active !== undefined;
      if (
        replaced &&
        !identity.stray &&
        opencodeServerServes(identity.procId)
      ) {
        const left = await this.#leftWaiting(identity);
        return left > 0
          ? `${left} background command(s) run on it for a session that comes back to them`
          : undefined;
      }
      const runs = await this.#runsOn(identity);
      return runs.length > 0
        ? `${runs.length} background command(s) run on it`
        : undefined;
    };
    const first = await activity.sample(client, true);
    const firstWhy = unread(first) ?? pending() ?? (await background());
    if (firstWhy) {
      return firstWhy;
    }
    await Bun.sleep(2000);
    const second = await activity.sample(client, true);
    const secondWhy = unread(second) ?? (await background());
    if (secondWhy) {
      return secondWhy;
    }
    if (
      this.#slotOfGeneration(identity)?.owner.active?.procId !== identity.procId
    ) {
      await this.#handoffIdle();
      const bound = [...this.#sessionOwners]
        .filter(([, owner]) => owner.procId === identity.procId)
        .map(([instanceId]) => instanceId);
      if (bound.length > 0) {
        return `session(s) still bound to it: ${bound.join(", ")}`;
      }
    }
    if (second.sampledAt < first.sampledAt + 2000) {
      return "its two readings were less than 2 s apart";
    }
    return pending();
  }

  /**
   * THE ONE ANSWER to what runs behind the server `identity`, outside any
   * turn's say: what the server itself says ({@link backgroundRuns}), and the
   * commands of workspaces' sessions, which CawCo's plugin runs there and the
   * server lists nowhere, read off the machine's processes ({@link
   * sessionCommandsBelow}) and so the same for a server any build of CawCo
   * started. Those name their workspace and no session: a server of an
   * account runs the sessions of many. They end with the server, and within
   * ten minutes at most (opencode-plugin-module.ts `runShell`). A server that
   * won't say throws, and nothing is decided.
   */
  async #runsOn(identity: ServerIdentity): Promise<BackgroundRun[]> {
    const client = this.#clientForGeneration(identity);
    const bornMs = await this.#serverOwner.startedAtMs(identity);
    const [said, commands] = await Promise.all([
      askOpencode((options) => backgroundRuns(client, bornMs, options)),
      sessionCommandsBelow(identity.pid),
    ]);
    return [
      ...answerOf(said, "what runs in the background"),
      ...commands.map(({ pid, workspace }) => ({
        id: `pid ${pid}`,
        sessionID: undefined,
        workspace,
      })),
    ];
  }

  /** How many commands outside workspaces run in the background on `identity`, a replaced server, for a session this agent has on no other. */
  async #leftWaiting(identity: ServerIdentity): Promise<number> {
    const client = this.#clientForGeneration(identity);
    const wentOn = async (sessionID: string): Promise<boolean> => {
      for (let id: string | undefined = sessionID; id !== undefined;) {
        for (const [instanceId, session] of this.#sessions) {
          if (session.sessionId === id) {
            return (
              this.#sessionOwners.get(instanceId)?.procId !== identity.procId
            );
          }
        }
        const asked: string = id;
        id = answerOf(
          await askOpencode((options) => heldSession(client, asked, options)),
          `session ${asked}`
        )?.parentID;
      }
      return false;
    };
    const left = await Promise.all(
      (await this.#runsOn(identity)).map(
        async ({ sessionID, workspace }) =>
          workspace === undefined &&
          sessionID !== undefined &&
          !(await wentOn(sessionID))
      )
    );
    return left.filter(Boolean).length;
  }

  /** What each 1.x server was last seen running, so a wait on one is said once per change. */
  readonly #v1Seen = new Map<string, string>();

  /**
   * Whether an OpenCode 1.x server runs nothing: two reads by its own API
   * ({@link readV1Activity}), with a real gap, both of no running session.
   * One out of reach is not decided now (its process gone, its record goes).
   * One that answers but will not say (an HTTP error, a password it was not
   * launched with in its environment) is decided by what holds anyway: no
   * session of this agent is on it — a 2.0 agent attaches none to a 1.x
   * server, and no 1.x generation is one any session reattaches to — so no
   * turn the hub is owed from here runs there. A turn left there would come
   * back to the hub, when its session is next opened on 2.0, as cut with its
   * server, to be taken up again.
   */
  async #v1Idle(identity: ServerIdentity): Promise<boolean> {
    const name = `${identity.procId}/${identity.pid}`;
    const say = (line: string): void => {
      if (this.#v1Seen.get(name) !== line) {
        this.#v1Seen.set(name, line);
        console.info(`[opencode] 1.x server ${name}: ${line}`);
      }
    };
    const first = await v1Decision(identity, say);
    if (first !== undefined) {
      return first;
    }
    await Bun.sleep(2000);
    const second = await v1Decision(identity, say);
    if (second !== undefined) {
      return second;
    }
    say("runs nothing; ended");
    return true;
  }

  #noteDeferred(): void {
    const revision = `${this.#desiredHash}/${this.#desiredVersion}/${this.#serverOwner.active?.procId}`;
    if (this.#deferredRevision === revision) {
      return;
    }
    this.#deferredRevision = revision;
    console.info(
      JSON.stringify({
        type: "config-convergence",
        event: "deferred",
        generation: this.#serverOwner.active?.procId,
        detail: "incumbent has running turns or pending operations",
        at: Date.now(),
      })
    );
  }

  /**
   * Prepare and publish a verified candidate while incumbent turns keep
   * running. New turns use the active generation; existing turns keep their
   * client and subscription until idle handoff, and only then may the owner
   * retire their generation. What only a new server takes is its launch
   * config (`OPENCODE_CONFIG_CONTENT`, read once as it starts), which
   * carries the fleet's MCP servers ({@link syncOpencodeMcp}); a changed
   * `opencode.json` every running server reloads in its booted locations
   * itself, and is replaced the same way ({@link configHash}).
   */
  async #attemptConfigApply(): Promise<void> {
    if (
      this.#applyGate ||
      this.#checkingPublication ||
      Date.now() < this.#retryConfigAt
    ) {
      return;
    }
    if (!this.#client) {
      return;
    }
    if (
      this.#desiredHash === this.#appliedHash &&
      this.#desiredVersion === this.#appliedVersion
    ) {
      this.#configState = "applied";
      return;
    }
    if (fenced()) {
      // The agent is about to restart, and an apply cut half-way leaves two
      // servers to sort out: it waits, and the watcher tries again.
      this.#configState = "pending";
      return;
    }
    this.#checkingPublication = true;
    try {
      const preCheck = await this.#configFileHash();
      if (preCheck === null) {
        this.#configState = "error";
        this.#configError = "malformed config — will not stop working server";
        return;
      }
      if (!this.#serverOwner.active) {
        this.#configState = "pending";
        this.#configError = null;
        this.#noteDeferred();
        return;
      }
      this.#deferredRevision = null;
    } finally {
      this.#checkingPublication = false;
    }

    const gate = Latch.makeUnsafe(false);
    this.#applyGate = gate;
    try {
      if (
        this.#desiredHash === this.#appliedHash &&
        this.#desiredVersion === this.#appliedVersion
      ) {
        this.#configState = "applied";
        return;
      }
      const targetHash = this.#desiredHash;
      const targetVersion = this.#desiredVersion;
      this.#configState = "applying";
      console.log(
        JSON.stringify({
          type: "config-convergence",
          state: "applying",
          detail: `target ${revisionOf(targetHash)}…, binary ${targetVersion}, restarting server`,
          at: Date.now(),
        })
      );
      if ((await this.#hashConfig()) !== targetHash) {
        this.#desiredHash = await this.#hashConfig();
        this.#configState = "pending";
        return;
      }
      const fleet = fleetDigest(await fleetServers());
      const launch = await serverLaunch(
        await this.#launchConfig(),
        await this.#plugin(),
        targetHash
      );
      await this.#serverOwner.replace(
        launch,
        async (identity, signal) => {
          const candidate = this.#clientForGeneration(identity);
          if (!(await readsThisConfig(candidate, signal))) {
            throw new Error("Candidate reads another global config root.");
          }
          await this.#verifyApply(
            candidate,
            identity,
            targetVersion,
            signal,
            launch,
            targetHash
          );
        },
        (identity) => {
          const client = this.#adopt(this.#machine, identity);
          this.#ready = Promise.resolve(client);
          this.#verifiedProcId = identity.procId;
          this.#activeFleet = {
            procId: identity.procId,
            fleet,
          };
          this.#appliedHash = targetHash;
          this.#appliedVersion = targetVersion;
          this.#configError = null;
          detach(this.#handoffIdle().catch(console.warn), "handoffIdle");
          // Its catalog is the new config's.
          this.#readFactsSoon();
          // What was reported of the fleet's servers may have been read on
          // other servers than this generation runs: the pass reads them
          // again unless a reading of the same servers stands (#mendFleetMcp).
          this.#mendLater(true);
        }
      );
      if (
        this.#desiredHash === targetHash &&
        this.#desiredVersion === targetVersion
      ) {
        this.#configState = "applied";
        console.log(
          JSON.stringify({
            type: "config-convergence",
            state: "applied",
            detail: `revision ${revisionOf(targetHash)}… applied via process restart`,
            at: Date.now(),
          })
        );
      } else {
        this.#configState = "pending";
      }
    } catch (error) {
      this.#configState = "error";
      this.#configError = String(error);
      this.#retryConfigAt = Date.now() + 5000;
      console.error(
        `[opencode] config convergence: apply failed: ${String(error)}`
      );
    } finally {
      this.#applyGate = null;
      gate.openUnsafe();
      for (const session of this.#sessions.values()) {
        session.configGateLifted();
      }
      this.#drainPendingSpawns();
    }
  }

  /** Drain queued spawn requests that accumulated while the config gate was held. */
  #drainPendingSpawns(): void {
    const pending = this.#pendingSpawns.splice(0);
    for (const { started, spec, ctx } of pending) {
      this.spawn(spec, ctx).then(
        (session) => Deferred.doneUnsafe(started, Exit.succeed(session)),
        (error: unknown) => Deferred.doneUnsafe(started, Exit.fail(error))
      );
    }
  }

  /**
   * Whether a generation runs what this agent launches now: the launch it was
   * started on (its flags name the plugin version, the gate form, the launch
   * config and the disk config it read as it started), the installed binary
   * (`GET /api/info`), and, for the machine's, a disk config no one changed
   * since. A generation started without these (an older agent's, or one on
   * another credential's provider settings) is restarted.
   */
  async #verifyApply(
    client: OpencodeClient,
    identity: ServerIdentity,
    targetVersion: string | null,
    signal: AbortSignal | undefined,
    launch: ServerLaunch,
    targetHash?: string | null
  ): Promise<void> {
    if (identity.launch !== launchOf(launch)) {
      throw new Error(
        `launch verification failed: started with ${identity.launch ?? "unknown flags"}, launching with ${launchOf(launch)}`
      );
    }
    // Within a cutover, the cutover's own time bounds it.
    const info = signal
      ? await client.server.info({ signal })
      : answerOf(
          await askOpencode((options) => client.server.info(options)),
          "its version"
        );
    if (!targetVersion || info.version !== targetVersion) {
      throw new Error(
        `binary verification failed: running ${info.version}, installed ${targetVersion ?? "unknown"}`
      );
    }
    if (targetHash !== undefined) {
      const diskHash = await this.#hashConfig();
      if (targetHash && diskHash !== targetHash) {
        throw new Error(
          `config verification failed: disk hash ${revisionOf(diskHash) ?? "null"}… differs from target ${revisionOf(targetHash)}… — concurrent modification`
        );
      }
    }
  }

  async detect(): Promise<HarnessReport> {
    probeStarted();
    // The version gate's own word on it: the start's refusal, typed.
    const gate = await toolGate(OPENCODE_SPEC);
    const installed = gate.refused !== "not-installed";
    const { version } = gate;
    // The catalog the machine reports, so a picker lists OpenCode's models
    // with no OpenCode session running ({@link #currentFacts}): no server is
    // started for it that stays. One that cannot be read says why instead.
    const read = installed
      ? await this.#catalog().then(
          (models) => ({ models }),
          (error: unknown) => {
            console.warn(`[opencode] model catalog unavailable: ${error}`);
            return {
              modelsUnread: `OpenCode's server here didn't list its models (${errorText(error)}).`,
            };
          }
        )
      : {};
    if (installed) {
      await this.#readAuth();
    } else {
      this.auth = "unauthenticated";
    }
    // An OpenCode at another version is the machine's word on OpenCode; one
    // not there is no fault.
    const reason =
      (gate.refused === "version" ? gate.words : undefined) ?? this.authReason;
    return {
      harness: "opencode",
      installed,
      ...(version ? { version } : {}),
      auth: this.auth,
      ...(reason ? { authReason: reason } : {}),
      ...(gate.refused ? { refused: gate.refused } : {}),
      capabilities: OPENCODE_CAPABILITIES,
      ...read,
      ...(this.signInFaults.length > 0
        ? { signInFaults: this.signInFaults }
        : {}),
    };
  }

  /** The machine's own sign-ins their providers last refused, read once from {@link SIGN_IN_FAULTS}. */
  #faults: Map<string, SignInFault> | undefined;

  #faultsHeld(): Map<string, SignInFault> {
    if (!this.#faults) {
      let stored: SignInFault[] = [];
      try {
        stored = existsSync(SIGN_IN_FAULTS)
          ? parseRecord(
              SIGN_IN_FAULTS,
              readFileSync(SIGN_IN_FAULTS, "utf8"),
              z.array(SignInFaultSchema)
            )
          : [];
      } catch (error) {
        console.warn(
          `[opencode] ${SIGN_IN_FAULTS} could not be read (${errorText(error)}); no refused sign-in is reported until one is refused again`
        );
      }
      this.#faults = new Map(stored.map((fault) => [fault.provider, fault]));
    }
    return this.#faults;
  }

  /**
   * The machine's own OpenCode sign-ins their providers refused the last
   * time a session here used them: what the machine's report carries
   * ({@link detect}), and the daemon's beat when it moves.
   */
  get signInFaults(): SignInFault[] {
    return [...this.#faultsHeld().values()].sort((a, b) =>
      a.provider.localeCompare(b.provider)
    );
  }

  /**
   * A turn on the machine's server ended on `provider`: refused by it
   * (`refusal`, the provider's words), or answered. A refusal is a sign-in's
   * fault only when the machine's own OpenCode holds a sign-in for that
   * provider (Zen's keyless free tier refusing is no sign-in's); an answer
   * clears the provider's fault. Kept across a restart, said once. A turn
   * refused its model alone (a 403 `permission_error`, core
   * `modelNotEnabled`) never reaches here (opencode-session.ts
   * `session.execution.failed`): it fails that turn, flagged
   * `modelRefused`, and the sign-in stays good. Such a session runs on no
   * CawCo account, so the hub has no account to mark either: nothing is
   * recorded of it.
   */
  #signInOutcome(provider: string, refusal: string | undefined): void {
    if (refusal !== undefined) {
      this.#recordFault(provider, refusal).catch((error: unknown) =>
        console.warn(
          `[opencode] the machine's own ${provider} sign-in's fault was not recorded: ${errorText(error)}`
        )
      );
      return;
    }
    if (!this.#faultsHeld().delete(provider)) {
      return;
    }
    console.info(
      `[opencode] the machine's own ${provider} sign-in answered again`
    );
    this.#saveFaults();
  }

  /** The integrations whose OpenCode offers an OAuth method, as its own list last said (`GET /api/integration`). */
  #oauthIntegrations: Set<string> | undefined;

  /**
   * `provider`'s sign-in recorded as not working, `why`, in core's words
   * with the fix the OpenCode here offers ({@link opencodeSignInFaultWords}):
   * from its integration's methods, and whether the sign-in is an OAuth one.
   */
  async #recordFault(provider: string, why: string): Promise<void> {
    const kind = (await opencodeOwnSignInTypes())[provider];
    if (!kind) {
      return;
    }
    // A turn on the machine's server ended: it runs. Its integrations are
    // read there once; none is started for them.
    const client = this.#client;
    if (!this.#oauthIntegrations && client) {
      const quiet = await quietDir();
      // Its integrations are its plugins': read once they are loaded there
      // (`serverFacts`).
      this.#oauthIntegrations = oauthIntegrationsOf(
        answerOf(
          await askOpencode(async (options) => {
            await assertPluginLoaded(
              client,
              quiet,
              this.#lifeOf(client),
              options.signal
            );
            return await client.integration.list(at(quiet), options);
          }),
          "its integrations"
        )
      );
    }
    const words = opencodeSignInFaultWords(
      machineLabel(hostname()),
      opencodeModels.providerName(provider),
      why,
      {
        integration: provider,
        offersOAuth: this.#oauthIntegrations?.has(provider) ?? false,
        heldOAuth: kind === "oauth",
      }
    );
    const faults = this.#faultsHeld();
    if (faults.get(provider)?.words === words) {
      return;
    }
    faults.set(provider, { provider, words, at: Date.now() });
    console.warn(`[opencode] ${words}`);
    this.#saveFaults();
  }

  #saveFaults(): void {
    writeJson(SIGN_IN_FAULTS, this.signInFaults).catch((error: unknown) =>
      console.warn(
        `[opencode] ${SIGN_IN_FAULTS} was not written: ${errorText(error)}`
      )
    );
  }

  /** When the machine's own sign-ins were last checked, and their rows then: a check is due hourly, or when a row changed. */
  #signInsCheckedAt = 0;
  #signInRows: string | undefined;
  #checkingSignIns: Promise<void> | null = null;
  /** Each key credential's last request, by credential id: its value's hash and when. */
  readonly #keyAsked = new Map<string, { at: number; value: string }>();

  /**
   * The machine's own OpenCode sign-ins checked, before any turn finds them
   * refused: when the agent starts, every {@link SIGN_IN_CHECK_MS}, and when
   * one of them changed (a sign-in, a refresh, a removal). One at a time,
   * the rows read on the stores thread: the tick never waits on them.
   */
  #signInChecksDue(): void {
    // Checked on the machine's server while one runs; none is started for it.
    if (this.#checkingSignIns || !this.#client) {
      return;
    }
    this.#checkingSignIns = this.#checkSignInsIfDue()
      .catch((error: unknown) =>
        console.warn(
          `[opencode] the machine's own sign-ins were not checked: ${errorText(error)}`
        )
      )
      .finally(() => {
        this.#checkingSignIns = null;
      });
  }

  /** The sign-ins' rows read, and checked when one moved or the hour is up; a read the stores thread does not answer waits for a later tick. */
  async #checkSignInsIfDue(): Promise<void> {
    const read = await opencodeOwnChanges();
    if (read.kind === "unanswered") {
      return;
    }
    const rows = JSON.stringify(read.value);
    if (
      rows === this.#signInRows &&
      Date.now() < this.#signInsCheckedAt + SIGN_IN_CHECK_MS
    ) {
      return;
    }
    this.#signInRows = rows;
    this.#signInsCheckedAt = Date.now();
    await this.#checkOwnSignIns();
  }

  /**
   * Each of the machine's own OpenCode sign-ins, as OpenCode would use it
   * (`#signInCheck`): one that cannot work is a fault, in the words a
   * refused turn has; one that works clears its provider's. A provider no
   * sign-in is held for any more has none.
   */
  async #checkOwnSignIns(): Promise<void> {
    // Checked on the machine's server while one runs; none is started for it.
    const client = this.#client;
    if (!client) {
      return;
    }
    const quiet = await quietDir();
    const [own, [integrations, models]] = await Promise.all([
      ownCredentials(),
      // Its integrations are its plugins': read once they are loaded there
      // (`serverFacts`).
      askOpencode(async (options) => {
        await assertPluginLoaded(
          client,
          quiet,
          this.#lifeOf(client),
          options.signal
        );
        return await Promise.all([
          client.integration.list(at(quiet), options),
          client.model.list(at(quiet), options),
        ]);
      }).then((read) => answerOf(read, "its integrations and models")),
    ]);
    const refreshable = new Set(
      integrations.data.flatMap((integration) =>
        integration.methods.flatMap((method) =>
          method.type === "oauth" && method.id
            ? [`${integration.id}/${method.id}`]
            : []
        )
      )
    );
    this.#oauthIntegrations = oauthIntegrationsOf(integrations);
    const changes = await opencodeOwnChanges();
    if (changes.kind === "unanswered") {
      throw new Error(
        `its sign-ins were not read within ${secondsOf(changes.after)} s (${changes.reason})`
      );
    }
    const changed = changes.value;
    const faults = this.#faultsHeld();
    let moved = false;
    for (const provider of [...faults.keys()]) {
      if (!own.some((one) => one.integrationID === provider)) {
        faults.delete(provider);
        moved = true;
      }
    }
    if (moved) {
      this.#saveFaults();
    }
    for (const credential of own) {
      const provider = credential.integrationID;
      const model = models.data.find((one) => one.providerID === provider);
      const verdict = await this.#signInCheck(credential, {
        refreshable: refreshable.has(
          `${provider}/${String(credential.value.methodID ?? "")}`
        ),
        package: model?.package,
        baseURL: model?.settings?.baseURL,
        renewedSince:
          (changed[credential.id] ?? 0) > (faults.get(provider)?.at ?? 0),
      });
      if (verdict.state === "fault") {
        this.#signInOutcome(provider, verdict.why);
      } else if (verdict.state === "works") {
        this.#signInOutcome(provider, undefined);
      }
    }
  }

  /**
   * Whether one of the machine's own sign-ins works, as OpenCode 2.0.28 uses
   * it (`Integration.connection.get`): an OAuth sign-in is refreshed only
   * through its integration's method for it, when it expires within five
   * minutes, else sent as it is; a key is sent as it is.
   *
   * - OAuth, past its expiry, that OpenCode cannot refresh (its integration
   *   has no method for it, as Anthropic's has none in 2.0.28, or it holds
   *   no refresh token): a fault, read locally. Unexpired: it works when it
   *   was signed in again since its fault, else this cannot tell (a turn
   *   says). Refreshable: OpenCode refreshes it as it is used, and CawCo
   *   never spends a rotating refresh token for it.
   * - A key, where its provider has a free read-only list of models
   *   (Anthropic's `/models`, an OpenAI-compatible `/models`): one request,
   *   at most once an {@link SIGN_IN_CHECK_MS} for the same key. A 401 or
   *   403 is a fault in the provider's words, a 2xx works, anything else
   *   cannot tell.
   */
  async #signInCheck(
    credential: OpencodeOwnCredential,
    read: {
      baseURL: unknown;
      package: string | undefined;
      refreshable: boolean;
      renewedSince: boolean;
    }
  ): Promise<SignInVerdict> {
    const { value } = credential;
    if (value.type === "oauth") {
      return oauthVerdict(value, read.refreshable, read.renewedSince);
    }
    if (value.type !== "key" || typeof value.key !== "string") {
      return { state: "unknown" };
    }
    return await this.#keyVerdict(credential.id, value.key, read);
  }

  /** A key's check: one request to its provider's list of models, at most once an {@link SIGN_IN_CHECK_MS} for the same key. */
  async #keyVerdict(
    id: string,
    key: string,
    read: { baseURL: unknown; package: string | undefined }
  ): Promise<SignInVerdict> {
    const request = keyCheckRequest(key, read.package, read.baseURL);
    if (!request) {
      return { state: "unknown" };
    }
    const hash = createHash("sha256").update(key).digest("hex");
    const asked = this.#keyAsked.get(id);
    if (asked?.value === hash && Date.now() < asked.at + SIGN_IN_CHECK_MS) {
      return { state: "unknown" };
    }
    this.#keyAsked.set(id, { at: Date.now(), value: hash });
    let checked: Bounded<{ message: string; ok: boolean; status: number }>;
    try {
      // Waited on while its bytes arrive (core bounded.ts `readWhileLive`).
      checked = await readWhileLive(async (signal, alive) => {
        const response = await fetchHeard(
          request.url,
          { headers: request.headers, signal },
          alive
        );
        if (response.status !== 401 && response.status !== 403) {
          return { ok: response.ok, status: response.status, message: "" };
        }
        const body: unknown = await response.json().catch(() => undefined);
        const error = isRecord(body) ? body.error : undefined;
        return {
          ok: false,
          status: response.status,
          message:
            isRecord(error) && typeof error.message === "string"
              ? error.message
              : "",
        };
      });
    } catch {
      return { state: "unknown" };
    }
    switch (checked.kind) {
      case "unanswered":
        // No answer in time decides nothing about the key.
        return { state: "unknown" };
      case "answered": {
        const { ok, status, message } = checked.value;
        if (ok) {
          return { state: "works" };
        }
        if (status === 401 || status === 403) {
          return {
            state: "fault",
            why: `${status}${message ? ` ${message}` : ""}`,
          };
        }
        return { state: "unknown" };
      }
      default:
        unhandled("read", checked);
    }
  }

  /**
   * Why an OpenCode session cannot start here, while that stands: the start
   * of the machine's server, or an account's, that failed, said as its owner
   * recorded it (ServerStart). The machine's report carries it to the home's
   * word on this machine: {@link detect}, and the daemon's beat whenever it
   * moves, so it goes once a start succeeds.
   */
  get authReason(): string | undefined {
    return (
      this.#slots()
        .map((slot) => slot.owner.refusal)
        .find((refusal) => refusal !== null) ?? undefined
    );
  }

  /** The current keeper's connection for this harness, dialled lazily: where a server starts. */
  sessiond(): Promise<SessiondClient> {
    return this.#keepers.current();
  }

  /**
   * Makes `identity`, the slot's active generation, the server its next
   * sessions talk to: one client for it, cached on the slot. A session on a
   * generation before it keeps that one's client until it moves over at rest
   * ({@link #migrate}), or ends with it ({@link #serverEnded}). A connection failure through this client means
   * the server is gone (crashed, killed): the slot's cached client is dropped
   * there, so the next call starts or finds the server again. An abort this
   * process asked for is not the server going away.
   */
  #adopt(slot: ServerSlot, identity: ServerIdentity): OpencodeClient {
    if (isV1(identity) || identity.password === undefined) {
      throw new Error(
        "An OpenCode server on this machine is an older version (1.x) that CawCo can't reach. CawCo ends it once nothing runs on it and starts the current version in its place; try again then."
      );
    }
    const dropWhenGone = async (
      input: string | URL | Request,
      init?: RequestInit
    ): Promise<Response> => {
      try {
        return await heardFetch(input, init);
      } catch (error) {
        const signal = input instanceof Request ? input.signal : init?.signal;
        if (!signal?.aborted && slot.client === client) {
          slot.client = null;
          slot.ready = null;
        }
        throw error;
      }
    };
    const client = opencodeClient(
      { url: identity.url, password: identity.password },
      Object.assign(dropWhenGone, { preconnect: fetch.preconnect })
    );
    slot.client = client;
    this.#generationClients.set(identity.procId, client);
    this.#ensurePump(identity).catch(console.warn);
    return client;
  }

  /**
   * The cutover from OpenCode 1.x, once per agent, before any 2.0 server
   * starts. Every 1.x server any record or the stray sweep names is retired,
   * each ended once it runs nothing ({@link #v1Idle}): what one writes after
   * 2.0 converts its database never reaches 2.0 (settled #10), and every 1.x
   * server CawCo started, the accounts' too, wrote the machine's database. No
   * turn is cut for it: while one runs, no 2.0 server starts, and the log
   * says which. Then the machine's 1.x database is copied whole beside itself
   * before 2.0 converts it in place.
   */
  #cutoverV1(): Promise<void> {
    this.#cutover ??= (async () => {
      await this.#loadRecorded();
      await this.#adoptStrays();
      // The promise edge of the wait for every 1.x server to have ended:
      // each is asked to retire, and asked again every V1_RETIRE_LOOK_MS
      // while one still runs.
      await runPromise(
        lookUntil(
          {
            every: V1_RETIRE_LOOK_MS,
            until: (left: unknown[]) => left.length === 0,
          },
          fromPromise(() =>
            Promise.all(this.#slots().map((slot) => slot.owner.retireV1()))
          ).pipe(Effect.map((reads) => reads.flat()))
        )
      );
      const backup = await storeWork("opencode.backupV1", xdgDataHome());
      if (backup) {
        console.info(
          `[opencode] ${join(xdgDataHome(), "opencode", "opencode.db")} is OpenCode 1.x's: backed up to ${backup} before OpenCode 2.0 converts it`
        );
      }
      await retireV1Plugins();
    })().catch((error: unknown) => {
      this.#cutover = null;
      throw error;
    });
    return this.#cutover;
  }

  /**
   * What any server's start needs first, the machine's or an account's:
   * OpenCode at its one version (its server API and plugin are what this
   * speaks), the 1.x cutover done ({@link #cutoverV1}), and for the
   * machine's agent the config and binary every server is launched and
   * verified on, with the watcher running that converges each server and
   * retires each once idle. With no machine's server running, the config
   * read now is the one the next start launches on.
   */
  async #prepareStart(): Promise<void> {
    const version = await this.#installedVersion();
    await this.#cutoverV1();
    if (!(await isMachineAgent())) {
      return;
    }
    if (!this.#client) {
      this.#desiredHash = await this.#hashConfig();
      this.#desiredVersion = version;
    }
    this.#converging = true;
    this.#startConfigWatcher();
  }

  /**
   * The machine's server: the one running, or one started now. A start it
   * refused is answered from the owner's record, unless a session is being
   * started or sent a message (`attempt`), which always tries (ServerStart).
   */
  #ensure(attempt = false): Promise<OpencodeClient> {
    if (this.#client) {
      return Promise.resolve(this.#client);
    }
    if (attempt && this.#ready && this.#serverOwner.refusal) {
      // A read answering the standing refusal is in flight: a session's
      // start still tries, once that read has answered.
      return this.#ready.catch(() => this.#ensure(true));
    }
    if (!this.#ready) {
      // A spawn after a dispose is a revival: the adapter is a module
      // singleton, the server it attaches to outlived the teardown.
      this.#disposed = false;
      this.#machine.starting = true;
      this.#ready = (async () => {
        await this.#prepareStart();
        const launch = await serverLaunch(
          await this.#launchConfig(),
          await this.#plugin(),
          await this.#hashConfig()
        );
        // Not a child of this process: the server goes under the keeper, so
        // an agent restart takes no session with it.
        const start: ServerStart = {
          inputs: await startInputs(launch),
          attempt,
        };
        const identity = await this.#serverOwner.ensure(launch, start);
        const client = this.#adopt(this.#machine, identity);
        answerOf(
          await askOpencode((options) => client.server.info(options)),
          "its server info"
        );
        // What it says of itself, kept for the reports.
        this.#readFactsSoon();
        // Convergence keeps the server matching the machine's global config;
        // that is the machine agent's to do ({@link #prepareStart}), and only
        // for a server that reads the config this agent writes.
        if (
          this.#verifiedProcId !== identity.procId &&
          (await isMachineAgent())
        ) {
          this.#converging = await readsThisConfig(client);
        }
        if (this.#converging && this.#verifiedProcId !== identity.procId) {
          const origin = `active generation ${identity.procId}/${identity.pid}`;
          const initialHash = await this.#hashConfig();
          const initialVersion = await this.#installedVersion();
          this.#desiredHash = initialHash;
          this.#desiredVersion = initialVersion;
          this.#appliedHash = null;
          this.#appliedVersion = null;
          this.#configState = "pending";
          if (initialHash) {
            try {
              const fleet = fleetDigest(await fleetServers());
              await this.#verifyApply(
                client,
                identity,
                initialVersion,
                undefined,
                await serverLaunch(
                  await this.#launchConfig(),
                  await this.#plugin(),
                  initialHash
                ),
                initialHash
              );
              this.#appliedHash = initialHash;
              this.#appliedVersion = initialVersion;
              this.#verifiedProcId = identity.procId;
              // Its launch is this agent's own (its flags carry the launch
              // config's hash), so it runs these fleet servers.
              this.#activeFleet = {
                procId: identity.procId,
                fleet,
              };
              this.#configState = "applied";
              console.log(
                JSON.stringify({
                  type: "config-convergence",
                  state: "applied",
                  detail: `${origin}, verified baseline ${revisionOf(initialHash)}…`,
                  at: Date.now(),
                })
              );
            } catch (error) {
              console.log(
                JSON.stringify({
                  type: "config-convergence",
                  state: "pending",
                  detail: `${origin} failed verification, convergence scheduled: ${String(error)}`,
                  at: Date.now(),
                })
              );
            }
          }
        }
        return client;
      })()
        .catch((error) => {
          this.#ready = null;
          throw error;
        })
        .finally(() => {
          this.#machine.starting = false;
        });
    }
    return this.#ready;
  }

  /**
   * The account's own OpenCode server: the one running, or one started now,
   * with the account's credential on it. It needs no machine's server: what
   * every start needs first is {@link #prepareStart}'s. One on another
   * launch is replaced before any session runs in it; one on another binary
   * is the watcher's to replace at rest.
   */
  #ensureAccount(account: string, attempt = false): Promise<OpencodeClient> {
    const slot = this.#accountSlot(account);
    if (slot.client) {
      return Promise.resolve(slot.client);
    }
    if (attempt && slot.ready && slot.owner.refusal) {
      // As in #ensure: a session's start tries once the read in flight answers.
      return slot.ready.catch(() => this.#ensureAccount(account, true));
    }
    return this.#startSlot(slot, async () => {
      const { revision, launch } = await this.#accountRevision(account);
      await prepareAccountServer(account);
      await this.#adoptOrReplace(slot, launch, revision, attempt);
      const { client } = slot;
      if (!client) {
        throw new Error(`Account ${account}'s OpenCode server went away.`);
      }
      console.info(
        `[opencode] account ${account}: its server is ${slot.owner.active?.procId}/${slot.owner.active?.pid}`
      );
      detach(
        this.#readAccountCatalogSoon(account, client),
        "readAccountCatalogSoon"
      );
      return client;
    });
  }

  /**
   * The server of `home` ({@link homeOf}): the machine's, an account's own,
   * or a view's ({@link #ensureView}), the one running or one started now.
   */
  #ensureHome(home: string, attempt = false): Promise<OpencodeClient> {
    const { account, view } = homeParts(home);
    if (view !== undefined) {
      return this.#ensureView(view, account, attempt);
    }
    return account === undefined
      ? this.#ensure(attempt)
      : this.#ensureAccount(account, attempt);
  }

  /**
   * The server workspace `view`'s Linux view runs for its sessions on
   * `account` (none: the machine's own sign-ins), on its own data home
   * ({@link opencodeViewHome}): the one running, or one started now,
   * entered into the view (`enterView`) with CawCo's plugin told its
   * workspace, and with the account's credential on it (the machine's own
   * sign-ins for none). Like an account's it needs no machine's server:
   * what every start needs first is {@link #prepareStart}'s. A
   * generation started on the host while the view did not run (one that read
   * or moved its sessions) runs no session: once the view runs, one is started
   * in it before any session is opened there, and the other is retired. Nothing
   * waits for its end: what asks here is itself what it would be kept for. A
   * workspace without a view of its folder has its server on the host for good
   * ({@link overlaySync}).
   */
  async #ensureView(
    view: string,
    account: string | undefined,
    attempt = false
  ): Promise<OpencodeClient> {
    const slot = this.#viewSlot(view, account);
    const { active } = slot.owner;
    if (
      active &&
      overlaySync(view) &&
      viewMember(view) &&
      !inView(view, active.pid)
    ) {
      slot.client = null;
      slot.ready = null;
      slot.applied = null;
      console.info(
        `[opencode] ${slotName(slot)} server ${active.procId}/${active.pid} ran on the host while the view did not: one in the view takes its sessions`
      );
      await slot.owner.retireActive();
    }
    if (slot.client) {
      return slot.client;
    }
    if (attempt && slot.ready && slot.owner.refusal) {
      return slot.ready.catch(() => this.#ensureView(view, account, true));
    }
    return this.#startSlot(slot, async () => {
      const { revision, launch } = await this.#slotRevision(slot);
      await prepareHome(opencodeViewHome(view, account), false);
      if (account === undefined) {
        // Before the server reads them: one an earlier build put there could be renewed from there.
        await storeWork("opencode.keepSignIns", opencodeViewHome(view));
      }
      await this.#adoptOrReplace(slot, launch, revision, attempt);
      const { client } = slot;
      if (!client) {
        throw new Error(
          `Workspace ${shortId(view)}'s OpenCode server went away.`
        );
      }
      console.info(
        `[opencode] ${slotName(slot)} server is ${slot.owner.active?.procId}/${slot.owner.active?.pid}, ${slot.owner.active && inView(view, slot.owner.active.pid) ? "in its view" : "on the host, its view not running"}`
      );
      return client;
    });
  }

  /**
   * `slot`'s start, once: what every start needs first ({@link
   * #prepareStart}), then `start`. A failed one is forgotten, so the next
   * ask starts again.
   */
  #startSlot(
    slot: ServerSlot,
    start: () => Promise<OpencodeClient>
  ): Promise<OpencodeClient> {
    slot.ready ??= (async () => {
      slot.starting = true;
      await this.#prepareStart();
      return await start();
    })()
      .catch((error: unknown) => {
        slot.ready = null;
        throw error;
      })
      .finally(() => {
        slot.starting = false;
      });
    return slot.ready;
  }

  /** {@link #readAccountCatalog} as a start of the account's server makes it: a failure is said, and the next start reads again. */
  async #readAccountCatalogSoon(
    account: string,
    client: OpencodeClient
  ): Promise<void> {
    try {
      await this.#readAccountCatalog(account, client);
    } catch (error) {
      console.warn(
        `[opencode] account ${account}: its models were not read: ${errorText(error)}`
      );
    }
  }

  #loadAccountCatalogs(): Record<string, ModelInfo[]> {
    this.#accountCatalogs ??= existsSync(ACCOUNT_CATALOGS)
      ? parseRecord(
          ACCOUNT_CATALOGS,
          readFileSync(ACCOUNT_CATALOGS, "utf8"),
          z.record(z.string(), z.array(ModelInfoSchema))
        )
      : {};
    return this.#accountCatalogs;
  }

  /**
   * The models each provider the account opens (core `providersOpenedBy`:
   * an OpenCode Go key, Go's and Zen's) offers it, as its own server lists
   * them, kept for each provider.
   */
  async #readAccountCatalog(
    account: string,
    client: OpencodeClient
  ): Promise<void> {
    const held = readHeld(account);
    if (!held) {
      return;
    }
    const directory = await quietDir();
    const read = await Promise.all(
      providersOpenedBy("opencode", held.provider).map(
        async (provider) =>
          [
            provider,
            (
              await opencodeCatalog(
                client,
                directory,
                this.#lifeOf(client),
                provider
              )
            ).filter((row) => row.value !== "default"),
          ] as const
      )
    );
    const catalogs = {
      ...this.#loadAccountCatalogs(),
      ...Object.fromEntries(read),
    };
    this.#accountCatalogs = catalogs;
    await writeJson(ACCOUNT_CATALOGS, catalogs);
  }

  /** {@link OPENCODE_SERVER_FACTS} as last read or written; null when there is none. */
  #facts: OpencodeServerFacts | null | undefined;
  /** The facts' read in flight: the report and the provider list at one connection share it. */
  #factsRead: Promise<OpencodeServerFacts> | null = null;

  async #keptFacts(): Promise<OpencodeServerFacts | null> {
    if (this.#facts === undefined) {
      this.#facts = await readOwnJson(OPENCODE_SERVER_FACTS, serverFactsOf);
    }
    return this.#facts ?? null;
  }

  /** How the machine's server is launched now: what a one-shot read runs on too. */
  async #machineLaunch(): Promise<ServerLaunch> {
    return await serverLaunch(
      await this.#launchConfig(),
      await this.#plugin(),
      await this.#hashConfig()
    );
  }

  /**
   * What the machine's OpenCode says of itself ({@link OPENCODE_SERVER_FACTS}):
   * read from its server while one runs; with none, the kept facts while
   * what they were read on stands, else read from a private server
   * ({@link privateServerRead}) ended as it answers. Never starts a server
   * that stays. A read that fails throws, saying why.
   */
  #currentFacts(): Promise<OpencodeServerFacts> {
    this.#factsRead ??= this.#readFacts().finally(() => {
      this.#factsRead = null;
    });
    return this.#factsRead;
  }

  /** {@link #currentFacts} as a server's start or publication makes it: a failure is said, and the next read tries again. */
  #readFactsSoon(): void {
    this.#currentFacts().catch((error: unknown) =>
      console.warn(`[opencode] its models were not read: ${errorText(error)}`)
    );
  }

  async #readFacts(): Promise<OpencodeServerFacts> {
    // Only OPENCODE_VERSION is read: its API is what this speaks. The 1.x
    // cutover first, as before any server: 2.0 converts the database it opens.
    await this.#installedVersion();
    await this.#cutoverV1();
    const launch = await this.#machineLaunch();
    const client = this.#client;
    const quiet = await quietDir();
    let read: Omit<OpencodeServerFacts, "inputs">;
    if (client) {
      read = await serverFacts(client, quiet, this.#lifeOf(client));
    } else {
      const kept = await this.#keptFacts();
      if (kept && kept.inputs === (await startInputs(launch))) {
        return kept;
      }
      read = await privateServerRead(launch, quiet, (one, life) =>
        serverFacts(one, quiet, life)
      );
    }
    const facts: OpencodeServerFacts = {
      inputs: await startInputs(launch),
      models: read.models,
      providers: read.providers.map((one) => ({ id: one.id, name: one.name })),
    };
    if (!Bun.deepEquals(facts, await this.#keptFacts())) {
      this.#facts = facts;
      await writeJson(OPENCODE_SERVER_FACTS, facts);
    }
    return facts;
  }

  /**
   * Every model this machine's OpenCode runs: the machine's own
   * ({@link #currentFacts}), and for each provider an account here is of,
   * that provider's as its account's own server last listed them (read as
   * each starts). A provider no account's server has listed yet is listed
   * now ({@link #listAccountsUnlisted}), and the report says it once that
   * server has.
   */
  async #catalog(): Promise<ModelInfo[]> {
    const own = (await this.#currentFacts()).models;
    const accounts = this.#listAccountsUnlisted();
    const cached = this.#loadAccountCatalogs();
    const listedBy = [...accounts].filter((provider) => cached[provider]);
    const provided = (row: ModelInfo): string =>
      row.value.slice(0, row.value.indexOf("/"));
    const models = [
      ...own.filter(
        (row) => row.value === "default" || !listedBy.includes(provided(row))
      ),
      ...listedBy.flatMap((provider) => cached[provider] ?? []),
    ];
    return models.filter(
      (row) =>
        row.value !== "default" ||
        models.some((model) => model.value === row.resolvedModel)
    );
  }

  /**
   * The hub restarted: each location's `cawco` MCP connection is made again
   * (`POST /api/experimental/mcp/cawco/connect`), for every location a live
   * session of this agent runs in, on the server it runs in.
   */
  async hubRestarted(): Promise<void> {
    await Promise.all(
      [...this.#livePlaces().values()].map(async ({ client, directory }) => {
        try {
          answerOf(
            await askOpencode((options) =>
              client.experimental.mcp.connect(
                { server: "cawco", ...at(directory) },
                options
              )
            ),
            "the cawco MCP reconnect"
          );
          console.info(
            `[opencode] ${directory}: cawco MCP reconnected after a hub restart`
          );
        } catch (error) {
          console.info(
            `[opencode] ${directory}: cawco MCP reconnect failed: ${errorText(error)}`
          );
        }
      })
    );
  }

  /**
   * Every provider OpenCode can sign in to (its integrations), by id and
   * name ({@link #currentFacts}). No server is started for it that stays.
   */
  async providerList(): Promise<{ id: string; name: string }[]> {
    // A list that couldn't be read is never empty: with no binary on disk
    // (npm moving it aside, or none ever put on), the machine's report leaves
    // OpenCode's list out and the hub keeps its last (daemon.ts `readPart`).
    if ((await opencodeBinary()) === undefined) {
      throw new Error(harnessRefusedWords.noBinaryUnlisted("OpenCode"));
    }
    return (await this.#currentFacts()).providers;
  }

  /**
   * The accounts on this machine changed (one signed in, keyed, moved in or
   * forgotten). Each running account's server has its credential put on it as
   * it is written; one whose provider settings changed is replaced at rest,
   * and one whose account is gone retires once idle. A provider no account's
   * server has listed is listed now ({@link #listAccountsUnlisted}).
   */
  async accountsChanged(): Promise<void> {
    if ((await opencodeBinary()) !== undefined) {
      this.#listAccountsUnlisted();
      await this.#readAuth();
    }
    if (!this.#client) {
      return;
    }
    await this.#configTick();
  }

  /** The accounts whose server {@link #listAccountsUnlisted} has started or asked, until it has answered. */
  readonly #listing = new Set<string>();

  /**
   * The providers of the accounts held here that run in OpenCode (core
   * `providersOpenedBy`: an Antigravity key's opens none, so no server is
   * started for it), each of whose models no account's server has listed yet ({@link ACCOUNT_CATALOGS}) asked of one
   * of its accounts' servers now: the running one, else one started, which
   * lists them as it starts and retires once idle ({@link SERVER_IDLE_MS}).
   * An account's provider was listed only as a session started its server,
   * and the picker offers only what is listed, so a machine given an
   * account (a fresh one, a key added) never offered its models and none
   * of its sessions started: edge-runner held the fleet's OpenCode Go key
   * and offered OpenCode's free models alone (2026-11-06). A failure is
   * said, and the next report asks again.
   */
  #listAccountsUnlisted(): Set<string> {
    const providers = new Map<string, string>();
    for (const account of credentialAccountIds()) {
      const held = readHeld(account);
      for (const provider of held
        ? providersOpenedBy("opencode", held.provider)
        : []) {
        if (!providers.has(provider)) {
          providers.set(provider, account);
        }
      }
    }
    const cached = this.#loadAccountCatalogs();
    for (const [provider, account] of providers) {
      if (cached[provider] || this.#listing.has(account)) {
        continue;
      }
      this.#listing.add(account);
      const running = this.#accounts.get(account)?.client;
      detach(
        (running
          ? this.#readAccountCatalog(account, running)
          : this.#ensureAccount(account)
        )
          .catch((error: unknown) =>
            console.warn(
              `[opencode] account ${account}: its ${provider} models were not listed: ${errorText(error)}`
            )
          )
          .finally(() => this.#listing.delete(account)),
        "listAccountsUnlisted"
      );
    }
    return new Set(providers.keys());
  }

  /** The plugin version this agent's servers load, written once per process. */
  #pluginDir: string | undefined;
  #pluginWrite: Promise<string> | null = null;

  #plugin(): Promise<string> {
    this.#pluginWrite ??= buildPlugin()
      .then(writePlugin)
      .then((dir) => {
        this.#pluginDir = dir;
        return dir;
      })
      .catch((error: unknown) => {
        this.#pluginWrite = null;
        throw error;
      });
    return this.#pluginWrite;
  }

  /**
   * What this agent's servers launch with: the fleet's static policy, CawCo's
   * plugin and its own hub's MCP server. It is the highest of a server's config documents but managed
   * settings (OpenCode's core/config.ts `load`: `...content, ...managedSettings`),
   * so no project's `opencode.json` undoes it, where a file that
   * `OPENCODE_CONFIG` names is below the project's. It goes in the server's
   * environment, where Linux holds one variable to 131,072 bytes
   * (MAX_ARG_STRLEN), so it holds nothing that grows with the fleet: its
   * MCP servers are the plugin's to add to each location, from the file the
   * fleet sync writes ({@link OPENCODE_FLEET_MCP}).
   */
  async #launchConfig(): Promise<Record<string, unknown>> {
    // A server starts only on the catalog the agent holds, never on one
    // OpenCode would fall back to (its cache, or the binary's own copy).
    if (holdsCatalog()) {
      await opencodeModels.ready();
    }
    const plugin = await this.#plugin();
    await isMachineAgent();
    return {
      ...STATIC_POLICY,
      mcp: {
        servers: { cawco: cawcoMcp() },
      },
      plugins: [{ package: `file://${plugin}` }],
      // The fleet's skills, from CawCo's own dir, which no `opencode` the
      // person starts reads: "Add more local directories or HTTP catalogs
      // with the skills array in any opencode.json or opencode.jsonc"
      // (opencode.ai/docs/skills), and `OPENCODE_CONFIG_CONTENT` is one.
      skills: [claudeSkillsDir()],
    };
  }

  // ------------------------------------------------------------ the pump

  /** Starts the generation's subscription, once; resolves when it is up. */
  #ensurePump(identity: ServerIdentity): Promise<void> {
    if (this.#disposed) {
      return Promise.reject(new Error("OpenCode adapter disposed"));
    }
    const key = identity.procId;
    if (!this.#pumps.has(key)) {
      const owner = new AbortController();
      this.#pumps.set(key, owner);
      detach(this.#pump(identity, owner.signal).catch(console.warn), "pump");
      detach(
        this.#followEnd(identity, owner.signal).catch(console.warn),
        "followEnd"
      );
    }
    // Set by the pump before its first await; none when it ended at once,
    // its server's slot gone.
    const ready = this.#pumpReady.get(key);
    // The promise edge of the generation's readiness.
    return ready ? runPromise(Deferred.await(ready)) : Promise.resolve();
  }

  /**
   * A LOCATION NO ATTACHED SESSION IS IN HOLDS NOTHING. Its loaded services
   * are evicted (`DELETE /api/debug/location`, which ends the location's MCP
   * servers, observed on 2.0.28), so a server does not keep one MCP server
   * set per directory any session ever ran in. Deferred, and tried again,
   * while the adapter is opening, migrating or recovering anything, and while
   * the server runs any session there or cannot say.
   */
  #releaseDirectory(
    directory: string,
    identity: ServerIdentity,
    caller = "directory release"
  ): void {
    // One release of a location at a time: a second asked while one waits
    // is that one.
    const key = `${identity.procId}\u0000${directory}`;
    if (this.#releasing.has(key)) {
      return;
    }
    this.#releasing.add(key);
    const once = fromPromise(() =>
      this.#disposeUnused(directory, identity, caller)
    ).pipe(
      Effect.flatMap((settled) =>
        settled ? Effect.void : Effect.fail(new ReleaseDeferred({ directory }))
      )
    );
    // Let go: tried again while deferred, on DIRECTORY_RELEASES, until the
    // location is settled or the release gives up.
    runFork(
      once.pipe(
        Effect.retryOrElse(
          backoffSchedule(DIRECTORY_RELEASES).pipe(
            Schedule.while(({ input }) => input instanceof ReleaseDeferred)
          ),
          (error, tried) =>
            error instanceof ReleaseDeferred
              ? Effect.logInfo(
                  `[opencode] ${directory}: its location stays loaded after ${tried.tries} deferred releases; the next release asks again`
                )
              : Effect.logWarning(
                  `[opencode] ${directory}: releasing its location failed: ${errorText(error)}`
                )
        ),
        Effect.ensuring(
          Effect.sync(() => {
            this.#releasing.delete(key);
          })
        )
      )
    );
  }

  /** Whether the location is settled: evicted, or in use again and not this call's to evict. */
  async #disposeUnused(
    directory: string,
    identity: ServerIdentity,
    caller: string
  ): Promise<boolean> {
    const used = (): boolean =>
      this.#disposed ||
      !this.#generations().some(
        (generation) => generation.procId === identity.procId
      ) ||
      [...this.#sessions.values()].some(
        (session) =>
          session.directory === directory &&
          this.#sessionOwners.get(session.instanceId)?.procId ===
            identity.procId
      );
    if (used()) {
      return true;
    }
    if (this.#operationsPending()) {
      return false;
    }
    const client = this.#clientForGeneration(identity);
    if (await runningIn(client, directory)) {
      return false;
    }
    if (used() || this.#operationsPending()) {
      return used();
    }
    answerOf(
      await askOpencode((options) =>
        client.debug.location.evict(at(directory), options)
      ),
      `the eviction of ${directory}`
    );
    console.info(
      `[opencode] ${directory}: location evicted by ${caller}, nothing attached and no turn running`
    );
    return true;
  }

  /** Ends every generation's subscription loop; none reconnects. */
  #stopPumps(): void {
    for (const owner of this.#pumps.values()) {
      owner.abort();
    }
    this.#pumps.clear();
    this.#pumpReady.clear();
    this.#pumpConnected.clear();
  }

  /**
   * One server generation's event feed (`GET /api/event`), carrying every
   * location's sessions, routed by session id. The feed is live only, with
   * no replay and no reconnection of its own (opencode.ai/v2/docs/build/client:
   * "Subscriptions are live-only, with no replay or automatic
   * reconnection"): this loop reconnects, and every session on the generation
   * is read back over REST each time it is up again.
   */
  async #pump(identity: ServerIdentity, stopped: AbortSignal): Promise<void> {
    const key = identity.procId;
    const once = fromPromise((signal) =>
      this.#feedOnce(identity, stopped, signal)
    ).pipe(
      Effect.orDie,
      Effect.flatMap((end) =>
        end === "down"
          ? Effect.fail(new FeedDown({ generation: key }))
          : Effect.succeed(end)
      )
    );
    // One series of the house backoff (EVENT_FEED) per feed that was up:
    // reconnects that fail wait longer each time, and a feed that was up
    // and dropped is the next series' first failure, so its first wait
    // comes before the reconnect after it.
    const series = (afterDrop: boolean) => {
      let owed = afterDrop;
      return Effect.suspend(() => {
        if (owed) {
          owed = false;
          return Effect.fail(new FeedDown({ generation: key }));
        }
        return once;
      }).pipe(Effect.retry(backoffSchedule(EVENT_FEED)));
    };
    const feed = Effect.gen(function* () {
      let end = yield* series(false);
      while (end === "dropped") {
        end = yield* series(true);
      }
    });
    try {
      // The promise edge of the feed: it runs until its server's slot is
      // gone, or `stopped` interrupts it.
      const ended = await runPromiseExit(feed, { signal: stopped });
      if (Exit.isFailure(ended) && !Cause.hasInterruptsOnly(ended.cause)) {
        throw thrownOf(ended.cause);
      }
    } finally {
      // A pump stopped leaves the generation's tables to whoever stopped it,
      // and to the pump started after it.
      if (!stopped.aborted) {
        this.#pumps.delete(key);
        this.#pumpReady.delete(key);
        this.#pumpConnected.delete(key);
      }
    }
  }

  /**
   * One subscription to the generation's feed, read to its end: "gone" when
   * the generation's server has no slot any more, "dropped" when the feed
   * was up and then ended or dropped, "down" when it never came up. The
   * generation's readiness is this subscription's: met once its first event
   * comes, failed once it ends without.
   */
  // biome-ignore lint/complexity/noExcessiveCognitiveComplexity: routes every subscribed event to its owning session or child
  async #feedOnce(
    identity: ServerIdentity,
    stopped: AbortSignal,
    signal: AbortSignal
  ): Promise<"down" | "dropped" | "gone"> {
    const key = identity.procId;
    const slot = this.#slotOfGeneration(identity);
    if (!slot) {
      return "gone";
    }
    const ready = Deferred.makeUnsafe<void, Error>();
    this.#pumpReady.set(key, ready);
    // The feed is up when its first event comes, given RECOVERY_TIMEOUT_MS;
    // the signal the read hands it then only ever aborts on `stopped`.
    const connection = new AbortController();
    let connected = false;
    let unavailable = `OpenCode subscription unavailable: ${identity.procId}`;
    try {
      const client = this.#clientForGeneration(identity);
      const first = await askOpencode(async ({ signal: asked }) => {
        const feed = client.event
          .subscribe({
            signal: AbortSignal.any([asked, connection.signal, signal]),
          })
          [Symbol.asyncIterator]();
        return { feed, next: await feed.next() };
      }, signal);
      switch (first.kind) {
        case "unanswered":
          unavailable = `OpenCode subscription unavailable: ${notAnswered("its event feed", first)}`;
          console.warn(`[opencode] ${identity.procId}: ${unavailable}`);
          break;
        case "answered": {
          const { feed } = first.value;
          let { next } = first.value;
          while (!(next.done || stopped.aborted)) {
            if (!connected) {
              connected = true;
              console.info(
                `[opencode] ${identity.procId}/${identity.pid}: subscribe ready`
              );
              Deferred.doneUnsafe(ready, Exit.void);
              this.#pumpConnected.add(key);
              for (const session of this.#sessions.values()) {
                if (
                  this.#sessionOwners.get(session.instanceId)?.procId ===
                  identity.procId
                ) {
                  detach(this.#reconcile(session), "reconcile");
                  detach(
                    this.#lookAtGate(session.directory, identity),
                    "lookAtGate"
                  );
                }
              }
            }
            this.#route(next.value, identity);
            next = await feed.next();
          }
          break;
        }
        default:
          unhandled("read", first);
      }
    } catch {
      // The feed ended or dropped; the pump reconnects unless stopped.
    } finally {
      if (connected && !stopped.aborted) {
        this.#pumpConnected.delete(key);
      }
      connection.abort();
      Deferred.doneUnsafe(ready, Exit.fail(new Error(unavailable)));
    }
    return connected ? "dropped" : "down";
  }

  /**
   * A server's end as its keeper says it, however it ended, followed for as
   * long as its events are ({@link #ensurePump}). One no keeper of this
   * agent holds has nobody to say it: {@link #endDeadServers} finds it.
   */
  async #followEnd(
    identity: ServerIdentity,
    stopped: AbortSignal
  ): Promise<void> {
    const keeper = await this.#keepers.byEpoch(identity.epoch);
    if (!keeper || stopped.aborted) {
      return;
    }
    const stop = keeper.subscribe(identity.procId, {
      exit: (code, signal, _pid, stderr) =>
        this.#serverEnded(identity, { code, signal, stderr }),
    });
    stopped.addEventListener("abort", stop, { once: true });
  }

  /**
   * THE END OF A SERVER IS THE END OF EVERY SESSION ON IT, whatever ended
   * it: killed for its memory, killed by hand, crashed. Its slot lets go of
   * it, so the next start brings one new server up for all of them, and each
   * session ends as it would with a process of its own ({@link
   * OpencodeSession.serverEnded}): the hub hands a cut turn back, and opens
   * any of them again at its next message. A session still opening on it is
   * refused as it is published (`attached`).
   */
  #serverEnded(identity: ServerIdentity, end: ProcessExit): void {
    const { procId } = identity;
    const slot = this.#slotOfGeneration(identity);
    const client = this.#generationClients.get(procId);
    if (slot && client && slot.client === client) {
      slot.client = null;
      slot.ready = null;
      slot.applied = null;
    }
    this.#pumps.get(procId)?.abort();
    this.#pumps.delete(procId);
    this.#pumpReady.delete(procId);
    this.#pumpConnected.delete(procId);
    this.#generationClients.delete(procId);
    if (slot) {
      // Off the record at once, before the sessions let go of their folders in it.
      detach(slot.owner.ended(identity), "opencode server ended");
    }
    // A session that moved on to the server's replacement may have left a command on it.
    for (const session of this.#sessions.values()) {
      if (
        slot === this.#slotOf(session.account, session.view) &&
        this.#sessionOwners.get(session.instanceId)?.procId !== procId &&
        session.commandsBehind.length > 0
      ) {
        detach(this.#reconcile(session), "reconcile");
      }
    }
    const why = new Error(`OpenCode's server ${serverEndWords(end)}`);
    const on = [...this.#sessionOwners].filter(
      ([, owner]) => owner.procId === procId
    );
    if (on.length === 0) {
      console.info(
        `[opencode] ${procId}/${identity.pid}: ${why.message}; no session was on it`
      );
    } else {
      console.warn(
        `[opencode] ${procId}/${identity.pid}: ${why.message}; on it: ${on.map(([instanceId]) => instanceId).join(", ")}`
      );
    }
    for (const [instanceId] of on) {
      const session = this.#sessions.get(instanceId);
      if (session) {
        session.serverEnded(signalOfExit(end), why);
        // One being stopped is told nothing: a word would start it again.
        if (session.leftWork && !this.#presses.has(session.sessionId ?? "")) {
          detach(this.#tellEndedWithServer(session), "tellEndedWithServer");
        }
      } else {
        this.#sessionOwners.delete(instanceId);
      }
    }
  }

  /**
   * `session`, whose server has ended, told what it ran there in the
   * background: asked of its home's next server, which its being told would
   * start anyway, its conversation brought there first where another home has
   * it. Opened again meanwhile, it is told as it is reconciled; one that can't
   * be asked now, at its next start.
   */
  async #tellEndedWithServer(session: OpencodeSession): Promise<void> {
    try {
      const home = homeOf(session.account, session.view);
      const client = await this.#ensureHome(home);
      if (session.sessionId) {
        await this.#bringHome(session.sessionId, home);
      }
      const now = this.#sessions.get(session.instanceId);
      if (!now || now === session) {
        await session.tellEndedWithServer(client);
      }
    } catch (error) {
      console.warn(
        `[opencode] ${session.instanceId}: what its server's end ended in the background was not told: ${errorText(error)}`
      );
    }
  }

  /**
   * Every recorded server whose process is gone and whose end no keeper said,
   * its record let go: as an agent first reads the records, and on every tick
   * of the config watcher. After a reboot the records stand and no server
   * does; one left on record was asked what it runs, never answered, and
   * unknown counts as busy: the computer was kept awake for it, and no
   * session of a living server went to sleep.
   */
  async #endDeadServers(): Promise<void> {
    const dead = await Promise.all(
      this.#slots().map((slot) => slot.owner.deadGenerations())
    );
    for (const identity of dead.flat()) {
      // Its keeper may have said so meanwhile.
      if (this.#slotOfGeneration(identity)) {
        this.#serverEnded(identity, { code: null, signal: null });
      }
    }
  }

  /**
   * Whether the server a session was on (`identity`) ended, asked by a
   * session whose request to it never arrived: a server refuses requests from
   * the moment it ends, before its keeper says so. True once its end is said,
   * false once it answers, or still runs after {@link SERVER_LOST_LOOK}.
   */
  async #serverLost(identity: ServerIdentity): Promise<boolean> {
    const looked = await runPromise(
      lookUntil(
        SERVER_LOST_LOOK,
        fromPromise(async (): Promise<boolean | undefined> => {
          if (
            !this.#generations().some((one) => one.procId === identity.procId)
          ) {
            return true;
          }
          const client = this.#clientForGeneration(identity);
          return await askOpencode((options) =>
            client.server.info(options)
          ).then(
            () => false,
            () => undefined
          );
        })
      )
    );
    return looked.kind === "found" && looked.value;
  }

  /** The sessions of a workspace that run in `directory` on server `identity`. */
  #boundedIn(
    directory: string | undefined,
    identity: ServerIdentity
  ): OpencodeSession[] {
    return this.#sessionsIn(directory, identity).filter(
      ({ bounded }) => bounded
    );
  }

  /**
   * THE GATE HOLDS WHILE A SESSION RUNS, AS IT DOES WHEN ONE STARTS
   * ({@link assertPluginLoaded}). OpenCode says that a location's plugins
   * changed, never which (`plugin.updated`), once the change is whole: until
   * then its list is the one before, and calls wait (2.6.7, its
   * core/src/plugin.ts `activate`). Each time, the list is read, and every
   * session of a workspace there ends unless CawCo's plugin runs
   * ({@link OpencodeSession.unguarded}). A person's session goes on.
   */
  async #holdGate(
    directory: string | undefined,
    identity: ServerIdentity
  ): Promise<void> {
    const held = () => this.#boundedIn(directory, identity).length > 0;
    if (directory === undefined || !held()) {
      return;
    }
    const client = this.#clientForGeneration(identity);
    const why = await runAbortable(
      fromPromise((signal) => pluginGone(client, directory, { signal })).pipe(
        Effect.tapError((error) =>
          Effect.logWarning(
            `[opencode] ${directory}: whether CawCo's plugin runs there was not read, asked again: ${errorText(error)}`
          )
        ),
        Effect.retry(
          Schedule.spaced(GATE_LOOK_MS).pipe(Schedule.while(() => held()))
        )
      ),
      this.#lifetimeSignal()
    );
    if (why !== undefined) {
      await this.#endUnguarded(directory, identity, why);
    }
  }

  /**
   * {@link #holdGate} for what the feed said while it was down, which is not
   * said again. The location may be loading for all this knows, so its
   * plugin is waited for as a start waits. A server that ended meanwhile ends
   * its sessions itself ({@link #serverEnded}).
   */
  async #lookAtGate(
    directory: string,
    identity: ServerIdentity
  ): Promise<void> {
    if (this.#boundedIn(directory, identity).length === 0) {
      return;
    }
    const client = this.#clientForGeneration(identity);
    try {
      await assertPluginLoaded(
        client,
        directory,
        this.#lifeOf(client),
        this.#lifetimeSignal()
      );
    } catch (error) {
      if (this.#pumpConnected.has(identity.procId)) {
        await this.#endUnguarded(directory, identity, errorText(error));
      }
    }
  }

  async #endUnguarded(
    directory: string,
    identity: ServerIdentity,
    why: string
  ): Promise<void> {
    console.warn(
      `[opencode] ${directory}: CawCo's plugin runs there no longer: ${why}`
    );
    await Promise.all(
      this.#boundedIn(directory, identity).map((session) =>
        session.unguarded(
          why,
          [...this.#children].flatMap(([child, { parent }]) =>
            parent === session ? [child] : []
          )
        )
      )
    );
  }

  /** One event of a generation, to the session or subagent it is of, and to the generation's activity. */
  #route(event: V2Event, identity: ServerIdentity): void {
    if (event.type === "plugin.updated") {
      detach(this.#holdGate(event.location?.directory, identity), "holdGate");
      return;
    }
    if (event.type === "session.created") {
      const { parentID } = event.data;
      if (parentID) {
        this.#sessionForSid(parentID, identity)?.handleChildCreated(
          event.data.sessionID,
          event.data.agent,
          event.data.title
        );
      }
      return;
    }
    const sid =
      event.type === "form.created"
        ? event.data.form.sessionID
        : sessionIdOf(event.data);
    if (typeof sid !== "string") {
      return;
    }
    if (sid === NO_SESSION) {
      this.#routeShared(event, identity);
      return;
    }
    const activity = this.#activity(identity);
    if (event.type === "session.execution.started") {
      activity.observeBusy(sid);
    } else if (
      event.type === "session.execution.succeeded" ||
      event.type === "session.execution.failed" ||
      event.type === "session.execution.interrupted"
    ) {
      activity.observeIdle(sid);
    } else if (
      // Input waiting in its inbox is no turn: a quiet note runs nothing, and
      // a prompt's execution says it started.
      event.type !== "session.inbox.enqueued" &&
      event.type.startsWith("session.")
    ) {
      activity.observeProgress(sid);
    }
    const session = this.#sessionForSid(sid, identity);
    if (session) {
      session.handle(event);
      if (
        event.type.startsWith("session.execution.") &&
        event.type !== "session.execution.started"
      ) {
        this.#handoffIdle().catch(console.warn);
      }
      return;
    }
    this.#routeSubagent(event, sid, identity);
  }

  /** The session carried here that subagent `sid` is known to work for. */
  #starterOf(
    sid: string,
    identity: ServerIdentity
  ): OpencodeSession | undefined {
    return [...this.#sessions.values()].findLast(
      (one) =>
        one.started(sid) &&
        this.#sessionOwners.get(one.instanceId)?.procId === identity.procId
    );
  }

  /** One event of a subagent `sid`: its asks go to the session it works for, and what it does to the call that runs it. */
  #routeSubagent(event: V2Event, sid: string, identity: ServerIdentity): void {
    const starter = this.#starterOf(sid, identity);
    if (isGate(event)) {
      if (starter) {
        starter.gate(event);
      } else {
        detach(this.#gateOfUnknown(event, sid, identity), "gateOfUnknown");
      }
      return;
    }
    if (
      event.type === "session.execution.succeeded" ||
      event.type === "session.execution.failed" ||
      event.type === "session.execution.interrupted"
    ) {
      starter?.runEnded(sid);
    }
    const child = this.#children.get(sid);
    if (child && child.identity.procId === identity.procId) {
      child.parent.handleChild(event, child.callID);
    }
  }

  /** An ask of a session nothing here has named: a subagent from before this agent started, taken up again, which no event announces. Its server says whose it is. */
  async #gateOfUnknown(
    event: GateEvent,
    sid: string,
    identity: ServerIdentity
  ): Promise<void> {
    const client = this.#clientForGeneration(identity);
    const asker = answerOf(
      await askOpencode((options) => heldSession(client, sid, options)),
      `whose subagent ${sid} is`
    );
    const starter =
      asker?.parentID && this.#sessionForSid(asker.parentID, identity);
    if (starter) {
      starter.handleChildCreated(sid, asker.agent, asker.title);
      starter.gate(event);
    }
  }

  /** An event of a form filed under no session ({@link NO_SESSION}): put to one in its folder, or let go wherever it was put. */
  #routeShared(event: V2Event, identity: ServerIdentity): void {
    if (event.type === "form.created") {
      const here = this.#sessionsIn(event.location?.directory, identity);
      this.#putForm(event.data.form, here, here.at(-1));
    } else if (
      event.type === "form.replied" ||
      event.type === "form.cancelled"
    ) {
      for (const session of this.#sessions.values()) {
        session.formSettled(
          event.data.id,
          event.type === "form.cancelled" ? "cancelled" : "answered"
        );
      }
    }
  }

  /**
   * A form an MCP server asked of the folder's sessions `here`, put to the
   * person in one of them: the one the hub already holds the ask of, else
   * the last started with a call running, as the server asks in a call it
   * can't name, else `otherwise`. One already put stays where it is.
   */
  #putForm(
    form: FormInfo,
    here: readonly OpencodeSession[],
    otherwise?: OpencodeSession
  ): void {
    if (here.some((one) => one.holdsForm(form.id))) {
      return;
    }
    const session =
      here.find((one) => one.askedForm(form.id)) ??
      here.findLast((one) => one.callsRunning) ??
      otherwise;
    session?.takeForm(form);
  }

  /** The sessions here on server `identity` that run in `directory`, first started first. */
  #sessionsIn(
    directory: string | undefined,
    identity: ServerIdentity
  ): OpencodeSession[] {
    return [...this.#sessions.values()].filter(
      (one) =>
        this.#sessionOwners.get(one.instanceId)?.procId === identity.procId &&
        directory !== undefined &&
        realFolder(one.directory) === realFolder(directory)
    );
  }

  /**
   * OpenCode's own session id, off an event, back to one of ours on that
   * generation. When several share it (a resume), the most recently spawned
   * one wins: Map iteration is insertion order.
   */
  #sessionForSid(
    sid: string,
    identity: ServerIdentity
  ): OpencodeSession | undefined {
    let found: OpencodeSession | undefined;
    for (const session of this.#sessions.values()) {
      if (
        session.sessionId === sid &&
        this.#sessionOwners.get(session.instanceId)?.procId === identity.procId
      ) {
        found = session;
      }
    }
    return found;
  }

  async #withRecovery<T>(work: () => Promise<T>): Promise<T> {
    this.#recovering += 1;
    try {
      // The promise edge of the slots: a slot freed goes to the first
      // waiting, so a newcomer never takes it from a recovery that waited.
      return await runPromise(
        this.#recoverySlots.withPermit(
          Effect.suspend(() => {
            this.#recoveriesRunning += 1;
            if (this.#recoveriesRunning > this.#recoveryHighWater) {
              this.#recoveryHighWater = this.#recoveriesRunning;
              return Effect.logInfo(
                `[opencode] recovery concurrency high-water ${this.#recoveryHighWater}`
              ).pipe(Effect.andThen(fromPromise(work)));
            }
            return fromPromise(work);
          }).pipe(
            Effect.ensuring(
              Effect.sync(() => {
                this.#recoveriesRunning -= 1;
              })
            )
          )
        )
      );
    } finally {
      this.#recovering -= 1;
    }
  }

  /**
   * The session's state read back after its feed was away: one run at a
   * time. A caller while one runs shares it, and one more run follows it,
   * for what the caller came to read may have come after the run read it.
   */
  #reconcile(session: OpencodeSession): Promise<void> {
    if (this.#reconcileJobs.isRunning(session.instanceId)) {
      this.#reconcileAgain.add(session);
      return this.#reconcileJobs.runPromise(session.instanceId, () =>
        Promise.resolve()
      );
    }
    const job = this.#reconcileJobs.runPromise(session.instanceId, () =>
      this.#withRecovery(async () => {
        if (this.#sessions.get(session.instanceId) !== session) {
          return;
        }
        // The jobs that ended while nothing was subscribed go first: a missed
        // turn's end, read next, says what still runs.
        try {
          await session.reconcileBackground();
          await this.#tellLostJobs(session);
        } catch (error) {
          console.warn(
            `[opencode] ${session.instanceId}: its background jobs were not reconciled: ${errorText(error)}`
          );
        }
        await Promise.all([
          session.watchResumedTurn(),
          session.reconcileGates(),
        ]);
      })
    );
    // The rerun follows once the run is no longer in flight.
    detach(
      job
        .catch(() => undefined)
        .then(() => {
          if (
            this.#reconcileAgain.delete(session) &&
            this.#sessions.get(session.instanceId) === session
          ) {
            detach(this.#reconcile(session), "reconcile");
          }
        }),
      "reconcile rerun"
    );
    return job;
  }

  /**
   * `session` told of each command and subagent it left running that no server
   * of its holds any more, its end unsaid by OpenCode ({@link
   * OpencodeSession.jobsLost}): its server was replaced, or ended while
   * this agent was away. A command that has ended and is still held is
   * OpenCode's to tell, and one moved aside its server's plugin's, for as
   * long as that server runs. A server that won't say fails this, and nothing
   * is told: the next reconcile asks again. An account it was moved off is
   * none of its servers' ({@link #bringHome}).
   */
  async #tellLostJobs(session: OpencodeSession): Promise<void> {
    const { sessionId, commandsBehind, subagentsBehind } = session;
    if (!(sessionId && session.leftWork)) {
      return;
    }
    const held = new Set<string>();
    const servers = await this.#serversOf(sessionId, session.instanceId);
    for (const identity of servers) {
      const client = this.#clientForGeneration(identity);
      for (const { id } of await this.#runsOn(identity)) {
        held.add(id);
      }
      for (const { id, server } of commandsBehind) {
        if (
          server === undefined &&
          !held.has(id) &&
          answerOf(
            await askOpencode((options) =>
              holdsCommand(client, id, session.directory, options)
            ),
            `whether it holds command ${id}`
          )
        ) {
          held.add(id);
        }
      }
      const running =
        subagentsBehind.length > 0
          ? answerOf(
              await askOpencode((options) => client.session.active(options)),
              "which sessions run"
            )
          : {};
      for (const id of Object.keys(running)) {
        held.add(id);
      }
    }
    // Each server one still runs on is followed to its end, which is that
    // command's: after an agent restart nothing else follows a replaced one.
    for (const identity of servers) {
      if (commandsBehind.some(({ server }) => server === identity.procId)) {
        detach(this.#ensurePump(identity).catch(console.warn), "ensurePump");
      }
    }
    // One that ended between the two looks has its end in the history now.
    await session.reconcileBackground();
    const its = new Set(servers.map(({ procId }) => procId));
    await session.jobsLost(
      [
        ...commandsBehind
          .filter(({ id, server }) =>
            server === undefined ? !held.has(id) : !its.has(server)
          )
          .map(({ job }) => job),
        ...subagentsBehind
          .filter((id) => !held.has(id))
          .map((id) => `subagent:${id}`),
      ].filter((job) => session.counts(job)),
      "either"
    );
  }

  /**
   * The servers that can hold `sessionKey` or run its turn, and no others:
   * every generation still running of the home whose database it is in (one
   * replaced runs its last turns on), and of the server this agent has it on
   * as `instanceId`. A server with no record is none of them: a session is
   * opened only on one its record names.
   */
  async #serversOf(
    sessionKey: string,
    instanceId?: string
  ): Promise<ServerIdentity[]> {
    await this.#loadRecorded();
    const { account, view } = homeParts((await readHomes())[sessionKey] ?? "");
    const on = instanceId ? this.#sessionOwners.get(instanceId) : undefined;
    const slots = new Set([
      this.#slotOf(account, view),
      on && this.#slotOfGeneration(on),
    ]);
    const live = await Promise.all(
      [...slots].map((slot) => slot?.owner.liveGenerations() ?? [])
    );
    return live.flat().filter((generation) => !isV1(generation));
  }

  /**
   * `sessionKey`'s turn interrupted on each of `servers`, then all it runs
   * there ended and waited for ({@link endRuns}). Its own turn goes first: a
   * subagent that takes long to end never leaves it running. One server that
   * can't be read keeps none of the others from it, and then fails this, in
   * the words its row says it in, as one does that isn't done in time
   * ({@link TURN_END_MS}): the next try interrupts again.
   */
  async #endTurn(
    sessionKey: string,
    servers: readonly ServerIdentity[]
  ): Promise<void> {
    const refusals = await Promise.all(
      servers.map(async (identity) => {
        const client = this.#clientForGeneration(identity);
        let heard = false;
        const end = async (): Promise<void> => {
          const running = answerOf(
            await askOpencode((options) => client.session.active(options)),
            "which sessions run"
          );
          heard = true;
          // It answers: the presses on its silence are over.
          this.#presses.set(sessionKey, new StopPresses());
          if (sessionKey in running) {
            answerOf(
              await askOpencode((options) =>
                client.session.interrupt({ sessionID: sessionKey }, options)
              ),
              `the interrupt of ${sessionKey}`
            );
          }
          await endRuns(client, sessionKey);
          await this.#endLeft(identity, sessionKey, "stopped");
          forgetBackground(sessionKey);
        };
        // The promise edge of the end, given its time.
        const ended = await runPromiseExit(
          fromPromise(end).pipe(Effect.timeoutOption(TURN_END_MS))
        );
        if (Exit.isSuccess(ended) && Option.isSome(ended.value)) {
          return;
        }
        const why = Exit.isFailure(ended)
          ? errorText(thrownOf(ended.cause))
          : `not done within ${secondsOf(TURN_END_MS)} s`;
        console.warn(
          `[opencode] ${identity.procId}/${identity.pid}: the end of ${sessionKey} there: ${why}`
        );
        if (!heard) {
          return await this.#stopOnSilent(sessionKey, identity);
        }
        return Exit.isSuccess(ended)
          ? stopRefusedWords.turnRuns(OPENCODE_SPEC.name)
          : stopRefusedWords.unread(OPENCODE_SPEC.name);
      })
    );
    const refused = refusals.find((refusal) => refusal !== undefined);
    if (refused !== undefined) {
      throw new Error(refused);
    }
  }

  /** The commands `sessionId` left running on `identity` ended ({@link endCommands}). */
  async #endLeft(
    identity: ServerIdentity,
    sessionId: string,
    why: CommandsEnd
  ): Promise<void> {
    await endCommands(
      this.#clientForGeneration(identity),
      await this.#serverOwner.startedAtMs(identity),
      sessionId,
      why,
      movedAsideBy(sessionId, identity.procId)
    );
  }

  /**
   * The sends of `sessionKey` the hub says were not read as it was stopped
   * (`unread`, by uuid), taken out of its inbox. OpenCode's interrupt leaves
   * them there, and so does a server's end, and the next turn read them all
   * the same, beside the same words sent again. Whatever else waits stays for
   * that turn: a note, or words typed in OpenCode itself, which nobody says
   * were not read. One that can't be taken out refuses the stop, and the hub's
   * next try takes it out; where no server starts, nothing can, and the stop
   * stands.
   */
  async #dropUnread(
    sessionKey: string,
    unread: readonly string[]
  ): Promise<void> {
    if (unread.length === 0 || !(await mayWait(sessionKey))) {
      return;
    }
    let client: OpencodeClient;
    try {
      client = await this.#homeClient(sessionKey);
    } catch (error) {
      console.warn(
        `[opencode] ${sessionKey}: what it was stopped before it read stays in its inbox, as no server starts: ${errorText(error)}`
      );
      return;
    }
    for (const { id } of await waitingIn(client, sessionKey)) {
      if (unread.some((uuid) => isMessageOf(id, uuid))) {
        answerOf(
          await askOpencode((options) =>
            client.session.inbox.cancel(
              { sessionID: sessionKey, inboxID: id },
              options
            )
          ),
          `the end of message ${id} in the inbox of ${sessionKey}`
        );
      }
    }
  }

  /**
   * What becomes of the stop of `sessionKey` on `identity`, which didn't
   * answer it: undefined once that server is ended, else why it isn't, in the
   * row's words. A person's press ends one that stands still. One that runs
   * may answer yet, and work of the others on it with it: that takes a press
   * that answers those words ({@link StopPresses}). The hub's own next tries
   * press nothing.
   */
  async #stopOnSilent(
    sessionKey: string,
    identity: ServerIdentity
  ): Promise<string | undefined> {
    const presses = this.#presses.get(sessionKey);
    const { name } = OPENCODE_SPEC;
    const { silence } = this.#activity(identity);
    if (!(silence && presses?.any)) {
      return stopRefusedWords.unread(name);
    }
    if (silence.standing === "disk") {
      return stopRefusedWords.onDisk(name);
    }
    if (silence.standing === "busy" && !presses.answered) {
      presses.said();
      return stopRefusedWords.silent(name);
    }
    await this.#endSilent(identity, "a person stopped a session on it");
    return undefined;
  }

  /**
   * Ends a server that answers nobody. Its sessions go the way of one that
   * crashed ({@link #serverEnded}): a cut turn is handed back, each is told
   * what ended with it, and what they were sent goes to the next server.
   */
  async #endSilent(identity: ServerIdentity, why: string): Promise<void> {
    const slot = this.#slotOfGeneration(identity);
    const { silence } = this.#activity(identity);
    if (!(slot && silence)) {
      return;
    }
    console.warn(
      `[opencode] ${identity.procId}/${identity.pid}: it left ${silence.asked} question(s) in a row unanswered for ${Math.round(silence.forMs / 1000)} s (${silence.standing}); ended, as ${why}`
    );
    await slot.owner.kill(identity);
    await this.#endDeadServers();
  }

  /** Ends each server that can hold `sessionKey` and stands still, answering nobody ({@link #endSilent}): whether it ended one. */
  async #endStanding(sessionKey: string | undefined): Promise<boolean> {
    let ended = false;
    for (const identity of sessionKey
      ? await this.#serversOf(sessionKey)
      : []) {
      const { silence } = this.#activity(identity);
      if (silence?.standing === "still" && silence.asked >= SILENT_QUESTIONS) {
        await this.#endSilent(identity, "it stands still");
        ended = true;
      }
    }
    return ended;
  }

  /** Every server that has stood still and answered nobody for as long as a reattach waits on one, ended ({@link #endSilent}); any other silent one asked again. One that runs is left alone: it may only be slow. */
  async #endSilentServers(): Promise<void> {
    for (const identity of this.#generations()) {
      const activity = this.#activity(identity);
      const { silence } = activity;
      if (!silence || isV1(identity)) {
        continue;
      }
      if (
        silence.standing === "still" &&
        silence.asked >= SILENT_QUESTIONS &&
        silence.forMs >= RECOVERY_BUDGET_MS
      ) {
        await this.#endSilent(identity, "it stands still").catch(
          (error: unknown) => console.warn(`[opencode] ${errorText(error)}`)
        );
      } else {
        detach(activity.sample(this.#clientForGeneration(identity)), "sample");
      }
    }
  }

  /** Interrupts `sessionKey` where it runs, and proves it stopped; false when it runs nowhere. */
  async abortSession(sessionKey: string, _dir: string): Promise<boolean> {
    // Never start a server to discard a turn that might already be gone.
    const readings = await Promise.all(
      (await this.#serversOf(sessionKey)).map(async (identity) => {
        const reader = this.#clientForGeneration(identity);
        const running = answerOf(
          await askOpencode((options) => reader.session.active(options)),
          "which sessions run"
        );
        return { client: reader, running: sessionKey in running };
      })
    );
    const client = readings.find(({ running }) => running)?.client;
    if (!client) {
      return false;
    }
    await endRun(client, sessionKey);
    return true;
  }

  /** See {@link ServerCustody.stop}. */
  async stopServerSession({
    claimed,
    directory,
    forget,
    instanceId,
    key,
    press,
    sharedElsewhere,
    unread,
  }: ServerStopRequest): Promise<ServerStop> {
    if (!directory) {
      throw new Error(
        "OpenCode end requires the row's conversation and directory."
      );
    }
    if (key) {
      const shared = claimed.includes(key) || sharedElsewhere(key);
      await this.endSession(
        key,
        directory,
        instanceId,
        shared ? [...claimed, key] : claimed,
        forget,
        press,
        unread
      );
      return {
        ended: {
          harness: this.kind,
          sessionId: key,
          resourcesClosed: true,
          ...(shared ? { reason: "conversation held by another row" } : {}),
        },
        sharedConversation: shared,
      };
    }
    const reading = await this.unclaimedRunners(directory, claimed);
    if (reading.count > 0) {
      return {
        waiting: stopRefusedWords.unclaimed(OPENCODE_SPEC.name),
      };
    }
    return {
      ended: {
        harness: this.kind,
        resourcesClosed: true,
        reason: `no unclaimed runner in ${directory} at ${new Date(reading.readStartedAt).toISOString()}`,
      },
      sharedConversation: false,
    };
  }

  async endSession(
    sessionKey: string,
    dir: string,
    instanceId?: string,
    claimed: readonly string[] = [],
    forget = false,
    press?: Press,
    unread: readonly string[] = []
  ): Promise<void> {
    if (
      claimed.includes(sessionKey) ||
      [...this.#sessions].some(
        ([id, session]) => id !== instanceId && session.sessionId === sessionKey
      ) ||
      [...this.#pendingSessionAddresses].some(
        ([id, address]) => id !== instanceId && address.sessionId === sessionKey
      )
    ) {
      // Drop only this instance's routing; the turn, handles and location belong to the other.
      if (instanceId) {
        const owner = this.#sessionOwners.get(instanceId);
        this.#sessions.delete(instanceId);
        this.#sessionOwners.delete(instanceId);
        if (owner) {
          this.#activity(owner).unbind(sessionKey, instanceId);
        }
      }
      return;
    }
    const servers = await this.#serversOf(sessionKey, instanceId);
    const presses = this.#presses.get(sessionKey) ?? new StopPresses();
    this.#presses.set(sessionKey, presses);
    if (press) {
      presses.press(press);
    }
    // Its turn is over on each before anything it holds goes.
    await this.#endTurn(sessionKey, servers);
    this.#presses.delete(sessionKey);
    const held = instanceId ? this.#sessions.get(instanceId) : undefined;
    if (held?.sessionId === sessionKey) {
      await held.dispose();
    }
    // One forgotten is never opened again, so nothing reads what waits in it.
    if (!forget) {
      await this.#dropUnread(sessionKey, unread);
    }
    // The location is the remaining sessions'; released only by its last. One
    // that can't go now is asked again on its own time: the session has ended.
    for (const identity of servers) {
      const settled = await this.#disposeUnused(
        dir,
        identity,
        "a session's end"
      ).catch(() => false);
      if (!settled) {
        this.#releaseDirectory(dir, identity);
      }
    }
    // Nothing reattaches it, so nothing reads its jobs again.
    if (forget) {
      forgetBackground(sessionKey);
    }
  }

  async sessionPresent(
    sessionKey: string,
    _directory: string
  ): Promise<boolean> {
    const readings = await Promise.all(
      (await this.#serversOf(sessionKey)).map(async (identity) => {
        const client = this.#clientForGeneration(identity);
        try {
          answerOf(
            await askOpencode((options) =>
              client.session.get({ sessionID: sessionKey }, options)
            ),
            `session ${sessionKey}`
          );
          return true;
        } catch (error) {
          if (notFound(error)) {
            return false;
          }
          throw new Error(
            `OpenCode session reading is incomplete: ${errorText(error)}`,
            { cause: error }
          );
        }
      })
    );
    if (this.#moves.isRunning(sessionKey)) {
      throw new Error("OpenCode ownership changed during its session reading.");
    }
    return readings.some(Boolean);
  }

  /**
   * Whether a recorded generation of any of this agent's servers still runs,
   * by its OS identity: a server whose keeper was killed under it runs on,
   * and so does every turn in it.
   */
  async serversRunning(): Promise<boolean> {
    return (await this.#liveGenerations()).length > 0;
  }

  sessionsOn(procId: string): string[] {
    return [...this.#sessionOwners]
      .filter(([, owner]) => owner.procId === procId)
      .map(([instanceId]) => instanceId);
  }

  sessionAddresses(): import("@cawco/core/protocol").SessionAddress[] {
    const addresses = new Map(this.#pendingSessionAddresses);
    for (const [instanceId, session] of this.#sessions) {
      if (session.sessionId) {
        addresses.set(instanceId, { instanceId, sessionId: session.sessionId });
      }
    }
    return [...addresses.values()];
  }

  async unclaimedRunners(
    directory: string,
    claimed: readonly string[]
  ): Promise<{ count: number; readStartedAt: number }> {
    const readStartedAt = Date.now();
    const generations = await this.#liveGenerations();
    const known = new Set(claimed);
    const unclaimed = new Set<string>();
    await Promise.all(
      generations.map(async (identity) => {
        const client = this.#clientForGeneration(identity);
        const sessions = answerOf(
          await askOpencode(async (options) => {
            const running = Object.keys(
              await client.session.active(options)
            ).filter((id) => !known.has(id));
            return await Promise.all(
              running.map((sessionID) =>
                client.session.get({ sessionID }, options)
              )
            );
          }),
          "which sessions run"
        );
        for (const session of sessions) {
          if (session.location.directory === directory) {
            unclaimed.add(session.id);
          }
        }
      })
    );
    return { count: unclaimed.size, readStartedAt };
  }

  /** A register may recover every held session, but must never spawn new work. */
  reattach(
    spec: SpawnPayload,
    ctx: HarnessContext
  ): Promise<OpencodeSession | undefined> {
    const existing = this.#sessions.get(ctx.instanceId);
    if (existing) {
      return Promise.resolve(existing);
    }
    return this.#pendingRecoveries.runPromise(ctx.instanceId, () => {
      const wave: RecoveryWave = this.#recoveryWave ?? { pending: 0 };
      this.#recoveryWave = wave;
      wave.pending += 1;
      return this.#recover(spec, withAccountReads(spec, ctx), wave).finally(
        () => {
          wave.pending -= 1;
          if (wave.pending === 0 && this.#recoveryWave === wave) {
            this.#recoveryWave = null;
          }
        }
      );
    });
  }

  /**
   * A held session taken back from the server generation running it, or
   * opened on its account's server when none runs its turn. Each attempt is
   * {@link #reattachOnce} on a round of its own, its every request bounded by
   * `RECOVERY_TIMEOUT_MS`. A server that answers for the session with an
   * error refuses it at once. One out of reach, or one that does not answer
   * in time ({@link ReattachUnanswered}), is tried again after
   * its wait ({@link RECOVERY_TRIES}), until {@link RECOVERY_BUDGET_MS}:
   * then the reattach fails in its
   * own words, and the session is settled asleep (session.ts: unavailable),
   * its sends owed to its next start, which asks OpenCode again whether it
   * runs it. Never retried for good: 369 sessions asked OpenCode every 5 s
   * for an hour that it never answered (2026-10-23, build-box).
   */
  async #recover(
    spec: SpawnPayload,
    ctx: HarnessContext,
    wave: RecoveryWave
  ): Promise<OpencodeSession | undefined> {
    // One try, on the round of its attempt: the wave's recoveries on the
    // same attempt share one round, and so one read of each generation.
    const once = Effect.gen({ self: this }, function* () {
      if (this.#disposed) {
        return;
      }
      const { attempt: tried } = yield* Schedule.CurrentMetadata;
      if (wave.round?.attempt !== tried) {
        wave.round = {
          attempt: tried,
          token: {},
          generations: this.#liveGenerations(),
        };
      }
      const { round } = wave;
      return yield* fromPromise(() =>
        this.#reattachOnce(spec, ctx, round)
      ).pipe(
        Effect.tapError((error) =>
          error.cause instanceof ReattachFailed
            ? fromPromise(() => this.#decideFailed(spec)).pipe(Effect.ignore)
            : Effect.void
        )
      );
    });
    // A refusal or a reattach that failed is final; anything else is tried
    // again on RECOVERY_TRIES, each wait said.
    const final = (error: unknown): boolean => {
      const cause = asThrown(error);
      return (
        cause instanceof HarnessRecoveryRefused ||
        cause instanceof SessionAddressRefused ||
        cause instanceof ReattachFailed
      );
    };
    const retries = backoffSchedule(RECOVERY_TRIES).pipe(
      Schedule.while(({ input }) => !final(input)),
      Schedule.tap(({ input, output, duration }) =>
        Effect.logWarning(
          `[opencode] recovery ${ctx.instanceId} waiting; retry ${output.tries} in ${Duration.toMillis(duration)}ms: ${errorText(input)}`
        )
      )
    );
    const tries = once.pipe(
      Effect.retryOrElse(
        retries,
        (error, tried): Effect.Effect<never, Rejected | ReattachFailed> =>
          final(error)
            ? Effect.fail(error)
            : Effect.gen({ self: this }, function* () {
                yield* fromPromise(() => this.#decideFailed(spec)).pipe(
                  Effect.ignore
                );
                yield* Effect.logWarning(
                  `[opencode] recovery ${ctx.instanceId} gave up after ${tried.tries} tries in ${Math.round(tried.failingMs / 1000)} s, past its ${RECOVERY_BUDGET_MS / 1000} s: ${errorText(error.cause)}`
                );
                if (error.cause instanceof ReattachUnanswered) {
                  return yield* Effect.fail(
                    new ReattachSilent(
                      `${contactWords.reattachSilent(RECOVERY_BUDGET_MS / 1000)} (${errorText(error.cause)}). ${contactWords.reattachSilentNext}`,
                      { cause: error.cause }
                    )
                  );
                }
                return yield* Effect.fail(
                  new ReattachFailed(
                    `CawCo couldn't take this session back after a restart: OpenCode didn't answer within ${RECOVERY_BUDGET_MS / 1000} s (${errorText(error.cause)}). Start it again.`,
                    { cause: error.cause }
                  )
                );
              })
      )
    );
    try {
      // The promise edge of the reattach's tries.
      return await runPromise(tries);
    } catch (thrown) {
      if (!(asThrown(thrown) instanceof ReattachSilent)) {
        throw thrown;
      }
      if (await this.#endStanding(spec.resume?.sessionKey)) {
        // The server that answered nobody is gone, and the next one is asked.
        return await runPromise(tries);
      }
      ctx.frame({
        type: "system",
        subtype: "provider_stalled",
        uuid: crypto.randomUUID(),
        session_id: spec.resume?.sessionKey,
        content:
          "OpenCode's server isn't answering, so this session didn't start. What was sent here waits for its next start.",
      });
      throw thrown;
    }
  }

  /** A reattach that ended failed is decided in every generation it was looked for in. */
  async #decideFailed(spec: SpawnPayload): Promise<void> {
    const key = spec.resume?.sessionKey;
    if (!key) {
      return;
    }
    for (const generation of await this.#serversOf(key)) {
      this.#activity(generation).observeFailed(key);
    }
  }

  /**
   * The server generation running session `key`'s turn, of those that can
   * hold it ({@link #serversOf}); undefined once each said it runs none. One
   * that refuses the question refuses the session; one out of reach, or
   * silent, leaves it undecided, and no other session with it.
   */
  async #runnerOf(
    key: string,
    token: object
  ): Promise<ServerIdentity | undefined> {
    const states = await Promise.all(
      (await this.#serversOf(key)).map(async (identity) => ({
        identity,
        state: await this.#activity(identity).sessionState(
          this.#clientForGeneration(identity),
          key,
          token
        ),
      }))
    );
    const busy = states.filter(
      ({ state }) => state.kind === "decided" && state.state === "busy"
    );
    if (busy.length > 1) {
      throw new HarnessRecoveryRefused(
        `CawCo didn't take this session back after a restart: its conversation is running on ${busy.length} OpenCode servers at once, and CawCo stops none of them by itself. Stop the session, then start it again.`
      );
    }
    const [runner] = busy;
    if (runner) {
      return runner.identity;
    }
    for (const { state } of states) {
      if (state.kind === "refused") {
        throw new ReattachFailed(
          `CawCo couldn't take this session back after a restart: its OpenCode server refused it (${state.reason}). Start it again.`
        );
      }
    }
    for (const { identity, state } of states) {
      if (state.kind === "unreachable") {
        throw new Error(`its OpenCode server isn't reachable: ${state.reason}`);
      }
      if (state.kind === "unanswered") {
        throw new ReattachUnanswered({
          message: `OpenCode generation ${identity.procId} has not said whether it runs ${key}: ${state.reason}`,
        });
      }
    }
    return undefined;
  }

  async #reattachOnce(
    spec: SpawnPayload,
    ctx: HarnessContext,
    round: RecoveryRound
  ): Promise<OpencodeSession | undefined> {
    // Wait out publication before resolving custody across generations.
    while (this.#applyGate) {
      // The promise edge of the gate.
      await runPromise(this.#applyGate.await);
    }
    const { resume } = spec;
    if (!(resume && (await round.generations).length > 0)) {
      return;
    }
    // Asked before it takes its turn below: a silent server keeps its own
    // sessions waiting here, and none of the others' turns.
    const runner = await this.#runnerOf(resume.sessionKey, round.token);
    const inspects =
      spec.reattachOnly === "busy" || spec.reattachOnly === "inspect";
    const account = spec.accountDir?.accountId;
    const home = homeOf(account, viewOf(ctx));
    const rests =
      runner || inspects
        ? undefined
        : await this.#opensOn(resume.sessionKey, home, ctx.workspace);
    // biome-ignore lint/complexity/noExcessiveCognitiveComplexity: custody check, inspection-only policy and cancellation belong to one recovery transaction
    return this.#withRecovery(async () => {
      // A turn running anywhere is reattached where it runs. At rest, the
      // session opens in the server of the account it runs on now (moved
      // there first when its database is another server's), or where a
      // work it left in the background still runs.
      const identity = runner ?? rests?.identity;
      if (!identity) {
        return;
      }
      if (rests && !rests.stays) {
        await this.#bringHome(resume.sessionKey, home, ctx);
      }
      const running = runner !== undefined;
      const server = this.#clientForGeneration(identity);
      let read: Bounded<SessionInfo>;
      try {
        read = await askOpencode((options) =>
          server.session.get({ sessionID: resume.sessionKey }, options)
        );
      } catch (error) {
        if (notFound(error)) {
          return;
        }
        if (unreachable(error)) {
          throw error;
        }
        throw new ReattachFailed(
          `CawCo couldn't take this session back after a restart: its OpenCode server refused it (${errorText(error)}). Start it again.`,
          { cause: error }
        );
      }
      let session: SessionInfo;
      switch (read.kind) {
        case "answered":
          session = read.value;
          break;
        case "unanswered":
          throw new ReattachUnanswered({
            message: notAnswered(`session ${resume.sessionKey}`, read),
          });
        default:
          unhandled("read", read);
      }
      const activity = this.#activity(identity);
      activity.bind(resume.sessionKey, ctx.instanceId);
      if (inspects) {
        if (!running) {
          return;
        }
        if (spec.reattachOnly === "inspect") {
          // Not a session frame through ctx.frame: that folds a pulse and would
          // turn this safety inspection into fresh activity on the old row.
          ctx.emit({
            verb: "frames",
            machineId: "",
            instanceId: ctx.instanceId,
            payload: {
              kind: "frame",
              instanceId: ctx.instanceId,
              harness: "opencode",
              message: { type: "system", subtype: CUSTODY_HELD },
            },
          });
          return;
        }
      }
      // Not `spawn`: that queues behind an apply gate, and an apply that
      // started while this recovery held its slot waits for the slot.
      const opened = await this.#open(spec, ctx, {
        client: server,
        session,
        running,
        identity,
      });
      if (running) {
        opened.reattachedMidTurn();
        console.info(
          `[opencode] recovery ${ctx.instanceId}: reattached running turn ${resume.sessionKey} on ${identity.procId}/${identity.pid}`
        );
      }
      return opened;
    });
  }

  /**
   * OpenCode saves a tool output it cuts in its server's data dir, every
   * session's together ("[lines … of M cut (…); full output saved to
   * <file>]", 2.6.7), and its `read` cuts each line at 2000 characters, so the model
   * reads a long one by the shell. CawCo's plugin cuts a workspace
   * session's output itself, saving it whole in the session's own folder
   * and naming it there (opencode-plugin.ts `cutInto`).
   */
  // biome-ignore lint/suspicious/useAwait: implements Harness.spill's Promise contract
  async spill(
    spec: SpawnPayload,
    _cwd: string,
    workspace: string
  ): Promise<{ dir: string; spec: SpawnPayload }> {
    return { dir: workspaceSpillDir(workspace, spec.instanceId), spec };
  }

  async storesOf(ran: readonly RanConversation[]): Promise<NamedStore[]> {
    const homes = await readHomes();
    return namedIn(ran, ({ sessionId }) => storeOfHome(homes[sessionId] ?? ""));
  }

  /** The database of the server its conversation is on; a new one's, its account's, but in a workspace, whose server is known only as it starts. */
  async startsIn(ask: StartAsk): Promise<StartPlace | undefined> {
    if (ask.resume) {
      return { store: await storeOfSession(ask.resume.sessionKey) };
    }
    return ask.workspace
      ? undefined
      : { store: storeOfHome(homeOf(ask.accountDir?.accountId)) };
  }

  spawn(spec: SpawnPayload, ctx: HarnessContext): Promise<HarnessSession> {
    // A clean start is refused, never started half clean: the hub refuses
    // it first (`settleMode`), and a spawn from anywhere else is too.
    const unclean = spec.clean ? cleanStartRefusal("opencode") : undefined;
    if (unclean) {
      return Promise.reject(new Error(unclean));
    }
    // Config convergence gate: a spawn during a reload is delivered when it lifts.
    if (this.#applyGate) {
      const started = Deferred.makeUnsafe<HarnessSession, unknown>();
      this.#pendingSpawns.push({ started, spec, ctx });
      // The promise edge of the queued start.
      return runPromise(Deferred.await(started));
    }
    this.#opening += 1;
    return this.#spawnResolved(spec, withAccountReads(spec, ctx)).finally(
      () => {
        this.#opening -= 1;
      }
    );
  }

  async #spawnResolved(
    spec: SpawnPayload,
    ctx: HarnessContext
  ): Promise<OpencodeSession> {
    // A session started is an explicit attempt: a server start refused
    // earlier is tried again for it, once, before anything reads the
    // refusal (ServerStart). Every other read answers with the refusal.
    const account = spec.accountDir?.accountId;
    const view = viewOf(ctx);
    const home = homeOf(account, view);
    if (
      this.#serverOwner.refusal ||
      (home !== "" && this.#slotOf(account, view).owner.refusal)
    ) {
      await this.#ensureHome(home, true);
    }
    if (spec.resume && !spec.resume.fork) {
      const recovered = await this.reattach(spec, ctx);
      if (recovered) {
        return recovered;
      }
    }
    if (!spec.resume) {
      await this.#ensureHome(home, true);
      await this.#configCurrent(account, view);
    }
    return this.#open(spec, ctx);
  }

  /** The server whose database holds `sessionId`, started if it is not running. */
  async #homeClient(sessionId: string): Promise<OpencodeClient> {
    return await this.#ensureHome((await readHomes())[sessionId] ?? "");
  }

  /**
   * Each view's server whose workspace has no layer on this machine any
   * more (archived) and whose home no session's record names: its servers
   * ended, its record and its data home gone ({@link opencodeViewHome}).
   * One a session still names stays, so that session reads and goes on
   * where it is: a workspace cut again reopens it.
   */
  async #dropGoneViews(): Promise<void> {
    const named = new Set(Object.values(await readHomes()));
    for (const [home, slot] of [...this.#views]) {
      const { view } = slot;
      if (
        overlaySync(view) ||
        slot.starting ||
        this.#slotHeld(slot) ||
        [...named].some(
          (each) => each === home || homeParts(each).view === view
        )
      ) {
        continue;
      }
      try {
        await slot.owner.endAll();
        await slot.owner.forget();
      } catch (error) {
        console.warn(
          `[opencode] ${slotName(slot)} server: not let go of yet: ${errorText(error)}`
        );
        continue;
      }
      this.#views.delete(home);
      if (![...this.#views.values()].some((one) => one.view === view)) {
        const gone = join(opencodeViewsDir(), view);
        await rm(gone, { recursive: true, force: true });
        await forgetStoresIn(gone);
      }
      console.info(
        `[opencode] workspace ${shortId(view)}: archived, and no session is in its view's server's database: that server's record and data home are gone`
      );
    }
  }

  /**
   * The session moved into the database of `to`'s server ({@link homeOf}:
   * the machine's, an account's, a view's) when another's holds it:
   * exported whole from the server that holds it (a view's that does not
   * run started on the host for it, `enterView`), imported into the target
   * at its own location (2.0's import keeps every id and ignores the
   * location the session carries, settled #7), its subagent sessions after
   * it, then removed from the server it left once the target's export of
   * each holds as many messages as the one sent; a copy short of that
   * leaves the source and the homes record as they were. Undo follows it between the
   * person's folders' servers, which keep their snapshots in the machine's
   * one dir; a view's keeps its own (`prepareHome`).
   *
   * NOTHING SAID TO IT, OR BY IT, IS LEFT BEHIND ({@link moveTree}): what
   * waits in its inbox for its next turn goes with it, which no export holds
   * (CawCo's quiet notes, which the hub has as read), and it is looked at
   * once more before the removal. On the way to another account what it left
   * running ends first, with no note, as the end of one starts a turn, and
   * the removal would end it anyway; within its account whoever asks has seen
   * that nothing runs ({@link #runsBehind}). A workspace's command, which the removal
   * doesn't reach, ends after it (`worker`): its end told on the server left
   * would start a turn there. The session is told of each on the server it
   * goes to ({@link #tellLostJobs}).
   */
  async #bringHome(
    sessionId: string,
    to: string,
    worker?: { instanceId: string; workspace?: string | undefined }
  ): Promise<void> {
    const home = (await readHomes())[sessionId] ?? "";
    if (home === to) {
      return;
    }
    return this.#moves.runPromise(sessionId, async () => {
      const ask = async <T>(
        what: string,
        read: (options: { signal: AbortSignal }) => Promise<T>
      ): Promise<T> => answerOf(await askOpencode(read), what);
      const source = await this.#ensureHome(home);
      const target = await this.#ensureHome(to);
      const leavesAccount = homeParts(home).account !== homeParts(to).account;
      const held = await ask(`session ${sessionId}`, (options) =>
        heldSession(source, sessionId, options)
      );
      if (!held) {
        // Not where the record says: it is already wherever it is.
        return;
      }
      await refuseRunning(source, [sessionId]);
      if (leavesAccount) {
        await ask("the end of what it left running", (options) =>
          endJobs(source, sessionId, options)
        );
      }
      const moved = await moveTree(source, target, sessionId, home, to, () =>
        this.#handing.has(sessionId)
      );
      console.info(
        `[opencode] session ${sessionId} moved from ${homeName(home)} server to ${homeName(to)}, with ${moved.length - 1} subagent session(s)`
      );
      if (worker?.workspace && leavesAccount) {
        await endSessionWork([worker.instanceId], worker.workspace, "moved");
      }
    });
  }

  /**
   * What a move of a project's folder asks of this machine's OpenCode
   * sessions (agent folder-carry.ts): a session and its subagent sessions
   * re-pointed at the new folder in the server that holds them; exported
   * whole, for another machine; imported at the new folder, each read back
   * to as many messages as were sent; and removed once carried away.
   */
  readonly folders = {
    move: (sessionId: string, directory: string): Promise<void> =>
      this.#moveFolder(sessionId, directory),
    exportTree: (sessionId: string): Promise<SessionTransfer[]> =>
      this.#exportTree(sessionId),
    importTree: (
      sent: readonly SessionTransfer[],
      directory: string,
      home?: string
    ): Promise<void> => this.#importTree(sent, directory, home),
    removeTree: (sessionId: string): Promise<void> =>
      this.#removeSessionTree(sessionId),
    homeOf: async (sessionId: string): Promise<string> =>
      (await readHomes())[sessionId] ?? "",
  };
  readonly folderCarry = opencodeFolderCarry(this.folders, isTransfers);

  /**
   * OpenCode's own move of a session's folder, for it and each subagent
   * session, once the old folder is gone: recorded at once, no turn run
   * (OpenCode 2.3.0, proven by run in the carry proof of 2026-11-18).
   */
  async #moveFolder(sessionId: string, directory: string): Promise<void> {
    const client = await this.#homeClient(sessionId);
    const children = await allSessions(client, { parentID: sessionId });
    for (const id of [sessionId, ...children.map((child) => child.id)]) {
      answerOf(
        await askOpencode((options) =>
          client.session.move(
            { sessionID: id, directory, delivery: "queue" },
            options
          )
        ),
        `the move of ${id} to ${directory}`
      );
    }
  }

  /** A session and its subagent sessions, exported whole from the server that holds them. */
  async #exportTree(sessionId: string): Promise<SessionTransfer[]> {
    const client = await this.#homeClient(sessionId);
    const ask = async <T>(
      what: string,
      read: (options: { signal: AbortSignal }) => Promise<T>
    ): Promise<T> => answerOf(await askOpencode(read), what);
    const root = await ask(`the export of ${sessionId}`, (options) =>
      client.experimental.session.export({ sessionID: sessionId }, options)
    );
    const children = await allSessions(client, { parentID: sessionId });
    const rest = await Promise.all(
      children.map((child) =>
        ask(`the export of ${child.id}`, (options) =>
          client.experimental.session.export({ sessionID: child.id }, options)
        )
      )
    );
    return [root, ...rest];
  }

  /**
   * Sessions exported elsewhere imported into `home`'s server (the
   * machine's when none is named) at `directory`, each read back to as many
   * messages as were sent before its home is recorded. An import a run cut
   * half-way already made is the same session (409).
   */
  async #importTree(
    sent: readonly SessionTransfer[],
    directory: string,
    home = ""
  ): Promise<void> {
    const target = await this.#ensureHome(home);
    for (const one of sent) {
      try {
        answerOf(
          await askOpencode((options) =>
            target.experimental.session.import(
              {
                info: one.info,
                messages: one.messages,
                location: { directory },
              },
              options
            )
          ),
          `the import of ${one.info.id}`
        );
      } catch (error) {
        if (errorText(error).startsWith("ConflictError")) {
          continue;
        }
        throw error;
      }
    }
    const rootId = sent[0]?.info.id ?? "";
    await confirmMoved(target, sent, rootId, home, home);
    await setHome(
      sent.map((one) => one.info.id),
      home
    );
  }

  /** A session removed from the server that holds it, once it was carried away. */
  async #removeSessionTree(sessionId: string): Promise<void> {
    const client = await this.#homeClient(sessionId);
    answerOf(
      await askOpencode((options) =>
        client.session.remove({ sessionID: sessionId }, options)
      ),
      `the removal of ${sessionId}`
    );
  }

  // biome-ignore lint/complexity/noExcessiveCognitiveComplexity: creates/resumes/forks a session across three branches, then wires the session up
  async #open(
    spec: SpawnPayload,
    ctx: HarnessContext,
    existing?: {
      client: OpencodeClient;
      session: SessionInfo;
      running: boolean;
      identity: ServerIdentity;
    }
  ): Promise<OpencodeSession> {
    // The account a session runs on is the server it runs in: the account's
    // own, with that account's credential; on no account, the machine's. In
    // a workspace's Linux view (layer.ts), a mount namespace its processes
    // enter, it runs in the view's own server for that account, entered into
    // the view, whose file tools read and write the folder as the view has
    // it (#ensureView).
    const account = spec.accountDir?.accountId;
    const view = viewOf(ctx);
    const home = homeOf(account, view);
    const slot = this.#slotOf(account, view);
    const client = existing?.client ?? (await this.#ensureHome(home));
    const identity = existing?.identity ?? slot.owner.active;
    if (!identity) {
      throw new Error(
        "This session didn't start: OpenCode's server on this machine isn't running. Start it again to try the server again."
      );
    }
    if (existing?.running && spec.resume?.atMessage && !spec.resume.fork) {
      throw new Error("OpenCode cannot rewind a running incumbent turn.");
    }
    // The fleet's baseline, the delegate type's and the spawn's own denials,
    // as session rules.
    const deniedRules: OpencodeRule[] = opencodeDenyRules([
      ...(await sessionFleetDenials()),
      ...(spec.denyTools ?? []),
    ]);
    // The location's readiness, awaited at the first dispatch, never at
    // publication: CawCo's plugin loaded there (the gate, failing closed),
    // CawCo's MCP server connected, and no other server still connecting (a
    // prompt before then loses the tools of a server still connecting,
    // anomalyco/opencode#54794). It answers the servers that did not connect,
    // which the session says once.
    const ready: Promise<McpNotConnected[]> = existing?.running
      ? Promise.resolve([])
      : (async () => {
          // Each wait has its own deadline, which says what it waited for.
          await assertPluginLoaded(
            client,
            ctx.cwd,
            this.#lifeOf(client),
            this.#lifetimeSignal()
          );
          return await waitForMcp(client, ctx.cwd, this.#lifetimeSignal());
        })();
    ready.catch(() => undefined);
    let sessionId: string;
    const modelRef = spec.model ? splitModel(spec.model) : undefined;
    const model = modelRef?.providerID
      ? {
          providerID: modelRef.providerID,
          id: modelRef.id,
          ...(spec.effort ? { variant: spec.effort } : {}),
        }
      : undefined;
    const agent = spec.permissionMode === "plan" ? "plan" : "build";
    let applied: { model?: string; agent?: string; rules?: string } = {};
    const ask = async <T>(
      what: string,
      read: (options: { signal: AbortSignal }) => Promise<T>
    ): Promise<T> => answerOf(await askOpencode(read), what);
    // OpenCode records a move at once when nothing of the session runs or its
    // old folder is gone (`session.move`, @opencode/client 2.6.7). One under
    // way takes it at its next step (`steer`) or its next turn (`queue`).
    const toItsFolder = async (
      { id, location }: SessionInfo,
      delivery: "queue" | "steer"
    ): Promise<void> => {
      const was = location.directory;
      if (realFolder(was) === realFolder(ctx.cwd)) {
        return;
      }
      await ask(`the move of session ${id} to ${ctx.cwd}`, (options) =>
        client.session.move(
          { sessionID: id, directory: ctx.cwd, delivery },
          options
        )
      );
      console.info(`[opencode] session ${id} moved from ${was} to ${ctx.cwd}`);
    };
    if (existing) {
      sessionId = existing.session.id;
      // A workspace's session works in its workspace alone.
      if (ctx.workspace !== undefined) {
        await toItsFolder(existing.session, "steer").catch((error: unknown) =>
          // It runs nothing until its next start, which moves it.
          console.warn(
            `[opencode] ${ctx.instanceId}: not moved to its workspace: ${errorText(error)}`
          )
        );
      }
      applied = {
        ...(existing.session.model
          ? { model: JSON.stringify(existing.session.model) }
          : {}),
        ...(existing.session.agent ? { agent: existing.session.agent } : {}),
        ...(existing.session.permissions
          ? { rules: JSON.stringify(existing.session.permissions) }
          : {}),
      };
    } else if (spec.resume?.fork) {
      assertOpencodeKey(spec.resume.sessionKey, "fork");
      const source = await this.#homeClient(spec.resume.sessionKey);
      const { sessionKey, atMessage } = spec.resume;
      let forked: SessionInfo;
      try {
        forked = await ask(`the fork of ${sessionKey}`, (options) =>
          source.session.fork(
            {
              sessionID: sessionKey,
              ...(atMessage ? { before: atMessage } : {}),
            },
            options
          )
        );
      } catch (error) {
        throw await missingSession(
          sessionKey,
          error,
          `opencode has no session ${sessionKey} to fork`
        );
      }
      sessionId = forked.id;
      // Noted now: its origin may be rewound or deleted before anyone reads it.
      await copiesOf(sessionId, true);
      await setHome(
        [sessionId],
        (await readHomes())[spec.resume.sessionKey] ?? ""
      );
      await this.#bringHome(sessionId, home);
    } else if (spec.resume) {
      // Re-open: a session persists in its server's database, so resuming is
      // addressing the id again — but only an id a server here holds. A key
      // nobody holds is refused loudly rather than addressed blindly.
      assertOpencodeKey(spec.resume.sessionKey, "resume");
      const { sessionKey } = spec.resume;
      await this.#bringHome(sessionKey, home, ctx);
      let found: Bounded<SessionInfo>;
      try {
        found = await askOpencode((options) =>
          client.session.get({ sessionID: sessionKey }, options)
        );
      } catch (error) {
        throw await missingSession(
          sessionKey,
          error,
          `opencode has no session ${sessionKey} to resume`
        );
      }
      switch (found.kind) {
        case "answered":
          break;
        case "unanswered":
          // Not "no such session": it did not say.
          throw new Error(
            notAnswered(`session ${sessionKey} to resume`, found)
          );
        default:
          unhandled("read", found);
      }
      sessionId = sessionKey;
      // Its project's folder was pointed elsewhere (Locate folder, hub
      // project-locate.ts): the session goes on in the folder it runs in now.
      await toItsFolder(found.value, "queue");
    } else {
      // Its permission set is put before its first turn, whole, with what it
      // needs then (a fenced session's fence reads the location's MCP servers).
      const created = await ask("a new session", (options) =>
        client.session.create(
          {
            location: { directory: ctx.cwd },
            agent,
            ...(model ? { model } : {}),
          },
          options
        )
      );
      sessionId = created.id;
      applied = {
        agent,
        ...(model ? { model: JSON.stringify(model) } : {}),
      };
      await setHome([sessionId], home);
    }
    if (!ctx.recordSessionAddress) {
      throw new Error(
        "OpenCode work requires the hub's session-address acknowledgement."
      );
    }
    this.#pendingSessionAddresses.set(ctx.instanceId, {
      instanceId: ctx.instanceId,
      sessionId,
    });
    try {
      await ctx.recordSessionAddress(sessionId);
    } finally {
      this.#pendingSessionAddresses.delete(ctx.instanceId);
    }
    if (spec.resume?.atMessage && !spec.resume.fork) {
      // Rewind: 2.0 stages the boundary, puts the files back as they were
      // before it, and commits it (settled #7: undo needs the shared
      // snapshot dir a move keeps).
      assertOpencodeKey(sessionId, "revert");
      const { atMessage } = spec.resume;
      try {
        await ask("the rewind", (options) =>
          client.session.revert.stage(
            { sessionID: sessionId, messageID: atMessage, files: true },
            options
          )
        );
        await ask("the rewind", (options) =>
          client.session.revert.commit({ sessionID: sessionId }, options)
        );
      } catch (error) {
        throw new Error(
          `opencode could not rewind to that message: ${errorText(error)}`,
          { cause: error }
        );
      }
    }

    // What its inbox kept through the server before this one: a send handed
    // over again goes in as the message it is there.
    const inbox =
      spec.resume && !spec.resume.fork
        ? (
            await ask(`what session ${sessionId} has not read`, (options) =>
              client.session.inbox.list({ sessionID: sessionId }, options)
            )
          ).map((item) => item.id)
        : [];

    // A fenced session reaches CawCo's server alone; one with a starting set,
    // its set's servers and CawCo's, and its set's skills alone.
    const onlyServers =
      spec.fence === true
        ? [CAWCO_MCP_SERVER]
        : spec.startingSet && [...spec.startingSet.servers, CAWCO_MCP_SERVER];
    let session!: OpencodeSession;
    session = new OpencodeSession({
      instanceId: ctx.instanceId,
      ctx,
      client,
      sessionId,
      directory: ctx.cwd,
      model: spec.model,
      permissionMode: offeredMode(spec.permissionMode, "opencode"),
      effort: spec.effort,
      mayStart: spec.mayStart,
      instructions: spec.instructions,
      deniedRules,
      account,
      view,
      ...(onlyServers ? { onlyServers } : {}),
      ...(spec.startingSet ? { onlySkills: spec.startingSet.skills } : {}),
      applied,
      ready,
      // Skills load natively, each as a message of its own, at its first
      // dispatch: before that, the session is not yet published.
      skills: existing
        ? owedSkills(ctx.instanceId)
        : launchedWith(ctx.instanceId, spec.skills),
      // Only the machine's server sends with the machine's own sign-ins; an
      // account's runs on the account, whose faults stand on its own row.
      turnOutcome: (provider, refusal) => {
        if (account === undefined) {
          this.#signInOutcome(provider, refusal);
        }
      },
      registerChild: (childId, callID) => {
        const owner = this.#sessionOwners.get(ctx.instanceId) ?? identity;
        this.#activity(owner).bind(childId, ctx.instanceId);
        this.#children.set(childId, {
          parent: session,
          callID,
          identity: owner,
        });
      },
      // Read as it is taken back: one with a call running, or that the hub
      // holds the ask in; a later session's look takes one neither fits.
      sharedForms: (forms) => {
        const on = this.#sessionOwners.get(ctx.instanceId);
        if (on) {
          const here = this.#sessionsIn(ctx.cwd, on);
          for (const form of forms) {
            this.#putForm(form, here);
          }
        }
      },
      onRelease: () => {
        const held = this.#sessionOwners.get(ctx.instanceId) ?? identity;
        if (this.#sessions.get(ctx.instanceId) === session) {
          this.#sessions.delete(ctx.instanceId);
          const owner = this.#sessionOwners.get(ctx.instanceId);
          if (owner) {
            this.#activity(owner).unbind(sessionId, ctx.instanceId);
          }
          this.#sessionOwners.delete(ctx.instanceId);
          this.#staying.delete(ctx.instanceId);
        }
        for (const [childId, entry] of this.#children) {
          if (entry.parent === session) {
            this.#activity(entry.identity).unbind(childId, ctx.instanceId);
            this.#children.delete(childId);
          }
        }
        this.#releaseDirectory(ctx.cwd, held);
      },
      // A config being applied holds every send. A session still on a
      // retiring server is held only for a send that would start a turn
      // there: one into its running turn starts none, so the session still
      // comes to rest and moves, and it is read at the turn's next step. A
      // turn that ends between that check and the admission is a turn
      // started there, which the server's retirement waits out. One that
      // stays there for work it left behind (#staying) holds nothing, nor
      // one on another home's server while its own has none: its send starts
      // that one.
      isConfigGateHeld: (joinsTurn) => {
        if (this.#applyGate !== null) {
          return true;
        }
        const on = this.#sessionOwners.get(ctx.instanceId);
        const to = slot.owner.active;
        if (joinsTurn || on?.procId === to?.procId) {
          return false;
        }
        if (on && !to && this.#slotOfGeneration(on) !== slot) {
          return false;
        }
        return !on || on.procId !== this.#staying.get(ctx.instanceId);
      },
      readActivity: () =>
        this.#sessionBusy(sessionId, this.#sessionOwners.get(ctx.instanceId)),
      lifeOf: (serving) => this.#lifeOf(serving),
      inbox,
      missing: (error) =>
        missingSession(
          sessionId,
          error,
          `OpenCode refused session ${sessionId}`
        ),
      serverLost: () =>
        this.#serverLost(this.#sessionOwners.get(ctx.instanceId) ?? identity),
      server: () => this.#sessionOwners.get(ctx.instanceId) ?? identity,
      endLeft: (why) =>
        this.#endLeft(
          this.#sessionOwners.get(ctx.instanceId) ?? identity,
          sessionId,
          why
        ),
      handOver: (forTurn, send) => this.#handOver(session, forTurn, send),
    });
    this.#sessionOwners.set(ctx.instanceId, identity);
    // A session an earlier agent left mid-turn: the hub still waits on that
    // turn's end, which the reconcile after its subscription comes up pays.
    if (spec.resume && !spec.resume.fork && turnWasOpen(sessionId)) {
      session.inheritOpenTurn();
    }
    // Its jobs in the background run on in the server; their ends wake it.
    if (spec.resume && !spec.resume.fork) {
      session.inheritBackground();
    }
    if (spec.reattachOnly === true) {
      session.sleepAfterRecovery();
    }
    session.attached = () => {
      // Publishing a handle retains its captured generation, even if a newer
      // active generation was published while this attachment was prepared.
      const owner = this.#sessionOwners.get(ctx.instanceId);
      if (!owner) {
        throw new Error(
          "This session stopped: its OpenCode server went away as the session started. Start it again; what you sent and it hadn't read waits for it."
        );
      }
      session.rebindClient(this.#clientForGeneration(owner));
      this.#sessions.set(ctx.instanceId, session);
      // Started again, whatever stop was asked of it before.
      this.#presses.delete(sessionId);
      this.#activity(owner).bind(sessionId, ctx.instanceId);
      if (owner.procId !== slot.owner.active?.procId) {
        this.#handoffIdle().catch(console.warn);
      }
      sessionOpened(ctx, (message) => ctx.frame(message), sessionId, {
        cwd: ctx.cwd,
        model: spec.model,
        permissionMode: spec.permissionMode,
      });
      session.sayEffort();
      detach(
        session
          .supportedCommands()
          .then((commands) => {
            if (commands.length) {
              ctx.frame({
                type: "system",
                subtype: "commands_changed",
                session_id: sessionId,
                commands,
              });
            }
          })
          .catch((error: unknown) =>
            console.warn(`[opencode] command list: ${String(error)}`)
          ),
        "session"
      );
      // A resumed session may already be mid-turn on the server, or holding
      // an open permission or form; nothing else would ever tell this process
      // so. One snapshot per session, after its generation's subscription is
      // up: a subscription that comes up after this line reconciles every
      // session it holds, this one included, so only one already up does here.
      detach(
        this.#ensurePump(owner).catch((error: unknown) =>
          console.warn(String(error))
        ),
        "ensurePump"
      );
      if (this.#pumpConnected.has(owner.procId)) {
        detach(this.#reconcile(session), "reconcile");
      }
    };
    return session;
  }

  /** The adapter's lifetime: a wait it bounds ends when the adapter is disposed. */
  #lifetime = new AbortController();
  #lifetimeSignal(): AbortSignal {
    return this.#lifetime.signal;
  }

  /**
   * The sessions OpenCode holds on this machine, root sessions only: every
   * server's database, the machine's and each account's, read in place
   * ({@link sessionsOnMachine}), so no server is started to list them, and
   * none needs OpenCode's binary: the databases are read whether or not it is
   * on disk now (npm moves it aside for the half minute an update takes, and
   * a listing then that said none told the hub every session was gone). A
   * 1.x database 2.0 has not converted yet holds no 2.0 sessions table, and
   * lists none until a session's server converts it.
   */
  async listSessions(dir?: string): Promise<NeutralSessionInfo[]> {
    const tags = await readTags();
    if (!dir) {
      for (const database of opencodeDatabases()) {
        await lookAt(opencodeStore(dirname(database)));
      }
    }
    return (await sessionsOnMachine(dir ? { directory: dir } : {})).map(
      (session) => sessionToInfo(session, tags[session.id])
    );
  }

  /**
   * What the stored session ran with: the model of its newest answer, the
   * one record of a run OpenCode's database keeps. It records no permission
   * mode, so the session starts in `default`.
   */
  async storedRun(sessionKey: string, dir?: string): Promise<StoredRun> {
    const messages = await this.getSessionMessages(
      sessionKey,
      dir,
      STORED_RUN_TAIL
    );
    let model: string | undefined;
    for (const { type, message } of messages) {
      const said =
        type === "assistant" && isRecord(message) ? message.model : undefined;
      if (typeof said === "string" && said) {
        model = said;
      }
    }
    return {
      permissionMode: { from: "default", value: "default" },
      ...(model ? { model: { from: "transcript", value: model } } : {}),
    };
  }

  async getSessionInfo(
    sessionKey: string,
    _dir?: string
  ): Promise<NeutralSessionInfo | null> {
    // Read in the databases, binary or not ({@link listSessions}). A
    // read-only lookup: a key that cannot be an OpenCode session answers
    // "not held" rather than being sent.
    if (!OPENCODE_SESSION_ID.test(sessionKey)) {
      return null;
    }
    const [session] = await sessionsOnMachine({ id: sessionKey });
    return session
      ? sessionToInfo(session, (await readTags())[sessionKey])
      : notHeld("opencode", await opencodeAbsent(sessionKey));
  }

  /**
   * The session's transcript from its server's projected history
   * ({@link toTranscript}), with the sends admitted and not yet read after
   * it, and each subagent's transcript under the `subagent` call that
   * started it (the call's `metadata.sessionID`).
   *
   * Every span is the same read: OpenCode keeps each message of a session
   * after a compaction (its `compaction` message stands where it ran, and
   * the server leaves the earlier messages out only of what the model reads
   * next), and a session never branches (a fork is a session of its own), so
   * its message list is the conversation as it was said and every message it
   * stored. A staged rewind's hidden messages are none of them.
   */
  async getSessionMessages(
    sessionKey: string,
    _dir?: string,
    tail?: number,
    _span?: TranscriptSpan
  ): Promise<SessionMessage[]> {
    // A tail is the newest window's end; anything else is every message.
    if (tail) {
      const window = await this.readTranscriptWindow(sessionKey, undefined, {
        end: "newest",
        limit: tail,
      });
      return window.entries.slice(-tail);
    }
    return (
      await this.#transcript(
        sessionKey,
        async (client, revert) => {
          let messages = await allMessages(client, sessionKey);
          const index = revert
            ? messages.findIndex((message) => message.id === revert)
            : -1;
          if (index >= 0) {
            messages = messages.slice(0, index);
          }
          return { messages, older: null, newer: null };
        },
        true
      )
    ).entries;
  }

  /**
   * A window of the session's messages ({@link messageWindow}) as transcript
   * entries: its waiting sends after the newest, and each subagent its calls
   * started, read whole after the window's own entries, as the session it
   * started is.
   */
  async readTranscriptWindow(
    sessionKey: string,
    _dir: string | undefined,
    ask: WindowAsk
  ): Promise<TranscriptWindow> {
    return await this.#transcript(
      sessionKey,
      async (client, revert) => {
        const window = await messageWindow(client, sessionKey, ask, revert);
        return window;
      },
      "end" in ask || "through" in ask
    );
  }

  /**
   * The transcript entries of the messages `read` picks: the session looked
   * up, its rewind point handed to `read`, its waiting sends after them when
   * `newest`, and the subagents their calls started.
   */
  async #transcript(
    sessionKey: string,
    read: (
      client: OpencodeClient,
      revert: string | undefined
    ) => Promise<MessageWindow>,
    newest: boolean
  ): Promise<TranscriptWindow> {
    // OpenCode's conversation is read only through its server, which runs
    // its binary: with none on disk (npm moves it aside while it updates it,
    // 32 s in the host run of 2026-11-14) the conversation can't be read,
    // which is a failed read with why, never an empty one. Answered empty,
    // the hub kept "Nothing has been said here yet" as the conversation
    // until it restarted, while OpenCode's store held every message.
    if ((await opencodeBinary()) === undefined) {
      throw new Error(harnessRefusedWords.noBinaryUnread("OpenCode"));
    }
    assertOpencodeKey(sessionKey, "getSessionMessages");
    const client = await this.#homeClient(sessionKey);
    let info: SessionInfo;
    try {
      info = answerOf(
        await askOpencode((options) =>
          client.session.get({ sessionID: sessionKey }, options)
        ),
        `session ${sessionKey}`
      );
    } catch (error) {
      if (notFound(error)) {
        return { entries: [], older: null, newer: null };
      }
      throw error;
    }
    const window = await read(client, info.revert?.messageID);
    const { messages } = window;
    const waiting = newest
      ? answerOf(
          await askOpencode((options) =>
            client.session.inbox.list({ sessionID: sessionKey }, options)
          ),
          `the waiting sends of ${sessionKey}`
        )
      : [];
    const copies = await copiesOf(sessionKey, info.fork !== undefined);
    let entries = syncSection("OpenCode transcript built", () =>
      toTranscript(sessionKey, messages, waiting, copies)
    );
    const cut = window.cutAfter
      ? entries.findIndex((entry) => entry.uuid === window.cutAfter)
      : -1;
    if (cut >= 0) {
      entries = entries.slice(0, cut + 1);
    }
    entries.push(...(await subagentEntries(client, sessionKey, messages)));
    return { entries, older: window.older, newer: window.newer };
  }

  async renameSession(
    sessionKey: string,
    title: string,
    _dir?: string
  ): Promise<void> {
    // Renamed only through OpenCode's server: with no binary on disk, nothing
    // was renamed, which is said, never answered as done.
    if ((await opencodeBinary()) === undefined) {
      throw new Error(
        harnessRefusedWords.noBinaryUndone(
          "OpenCode",
          "this conversation wasn't renamed"
        )
      );
    }
    assertOpencodeKey(sessionKey, "renameSession");
    await (
      await this.#homeClient(sessionKey)
    ).session.update({
      sessionID: sessionKey,
      title,
    });
  }

  async tagSession(
    sessionKey: string,
    tag: string | null,
    _dir?: string
  ): Promise<void> {
    assertOpencodeKey(sessionKey, "tagSession");
    await writeTag(sessionKey, tag);
  }

  async deleteSession(sessionKey: string, _dir?: string): Promise<void> {
    // Deleted only through OpenCode's server: with no binary on disk, nothing
    // was deleted, which is said, never answered as done.
    if ((await opencodeBinary()) === undefined) {
      throw new Error(
        harnessRefusedWords.noBinaryUndone(
          "OpenCode",
          "this conversation wasn't deleted"
        )
      );
    }
    assertOpencodeKey(sessionKey, "deleteSession");
    const client = await this.#homeClient(sessionKey);
    try {
      await client.session.remove({ sessionID: sessionKey });
    } catch (error) {
      if (!(await isMissing(sessionKey, error))) {
        throw error;
      }
      provenAbsent("opencode", await opencodeAbsent(sessionKey));
    }
    provenAbsent("opencode", await absentAnywhere("opencode", sessionKey));
    forgetBackground(sessionKey);
    await forgetCopies(sessionKey);
  }

  /** The machine-scoped controls OpenCode's harness answers. */
  readonly machineControls: SomeControls = {
    [CONTROL_MODEL_CATALOG]: () => this.#catalog(),
    // The machine's own server's reading of the folder's lists: commands
    // and skills are read from the folder and the machine's config, which
    // every server here shares.
    [CONTROL_FOLDER_COMMANDS]: async (cwd) =>
      this.#ensure().then((client) =>
        opencodeSlashCommands(client, cwd, this.#lifeOf(client))
      ),
  };

  /**
   * Tear down the AGENT SIDE. The servers are deliberately left running: they
   * are the keeper's children, they own the machine's live sessions, and a
   * rebuilt supervisor finds them again through their records.
   */
  // biome-ignore lint/suspicious/useAwait: implements Harness.dispose's Promise<void> contract; this teardown is synchronous
  async dispose(): Promise<void> {
    this.#disposed = true;
    this.#converging = false;
    this.#lifetime.abort();
    this.#lifetime = new AbortController();
    this.#stopConfigWatcher();
    for (const activity of this.#activities.values()) {
      activity.stop();
    }
    this.#handoffTimer?.();
    this.#handoffTimer = null;
    this.#mendTimer?.();
    this.#mendTimer = null;
    this.#stopPumps();
    this.#keepers.close();
    for (const slot of this.#slots()) {
      slot.client = null;
      slot.ready = null;
    }
  }

  /** OpenCode's global config dir, where its `opencode.json` is (the fleet's sidecar is CawCo's own, core `opencodeRecordFile`). */
  fleetHome() {
    return OPENCODE_DIR;
  }

  async syncFleet(
    config: PlacedFleetConfig,
    parts: ReadonlySet<FleetPart>
  ): Promise<FleetSyncReport> {
    this.#syncing += 1;
    try {
      return await this.#syncFleet(config, parts);
    } finally {
      this.#syncing -= 1;
    }
  }

  /**
   * The parts of one fleet sync OpenCode has (fleet-parts.ts): its servers
   * (`mcp`), its memory file (`memory`) and its word on the hooks it runs
   * (`hooks`); a sync of no part of them writes nothing here.
   */
  async #syncFleet(
    config: PlacedFleetConfig,
    parts: ReadonlySet<FleetPart>
  ): Promise<FleetSyncReport> {
    const read = await readSidecar(OPENCODE_SIDECAR);
    // What an earlier version wrote into OpenCode's own config dir comes
    // out first, until it has.
    const sidecar: FleetSidecar = {
      ...read,
      userLayer: read.userLayer
        ? await dropHarnessUserLayer(read.userLayer, USER_LAYER_WRITES)
        : undefined,
    };
    const report: FleetSyncReport = {
      mcp: {},
      marketplaces: {},
      plugins: {},
      skills: {},
      // CawCo's plugin runs the fleet's hooks from the harness set, which
      // Claude Code's converge writes: their states are read from it once
      // every harness's converge has ended (`fleetHooks`).
      at: Date.now(),
    };
    const memory = parts.has("memory")
      ? await syncMemory(OPENCODE_MEMORY, config.memory, sidecar.memory, report)
      : sidecar.memory;
    if (!parts.has("mcp")) {
      if (parts.has("memory")) {
        await writeJson(OPENCODE_SIDECAR, {
          ...sidecar,
          memory,
        } satisfies FleetSidecar);
      }
      return report;
    }
    report.mcp = await this.#syncFleetMcp(config, sidecar, memory);
    return report;
  }

  /**
   * One fleet sync's servers, applied as far as it changed what OpenCode
   * runs: the fleet's servers as a server's launch takes them are compared
   * before and after the write. Only a change there is a need: the machine's
   * server is replaced on it now, whatever runs, and its servers read on the
   * new one. A project's placed copies go to the locations its live sessions
   * run in, and replace no server; a sync that changed none of the fleet's
   * servers reads none of them again ({@link #readFleetMcp}).
   */
  async #syncFleetMcp(
    config: PlacedFleetConfig,
    sidecar: FleetSidecar,
    memory: string | undefined
  ): Promise<FleetSyncReport["mcp"]> {
    const states: FleetSyncReport["mcp"] = {};
    const serversBefore = canonicalJson(
      await readOwnJson(OPENCODE_FLEET_MCP, opencodeFleetMcpOf)
    );
    const mcp = await syncOpencodeMcp(config.mcp, sidecar.mcp ?? [], states);
    await dropPlanAgentEntry(sidecar.planAgentDisabled === true);
    // Before the poke below: a placement that changed where a live session
    // runs replaces the server as opencode.json changing does (`#hashConfig`).
    const placed = await placeOpencodeMcp(
      config.placedMcp,
      [...this.#sessions.values()].map((session) => session.directory)
    );
    await writeJson(OPENCODE_SIDECAR, {
      skills: sidecar.skills,
      mcp,
      ...(memory ? { memory } : {}),
      ...(sidecar.userLayer ? { userLayer: sidecar.userLayer } : {}),
      userLayerMoved: true,
    } satisfies FleetSidecar);
    if (!(await runsHere())) {
      // Its files are written, for the OpenCode put on later; with none
      // that CawCo runs here there is no server to start or read, so the
      // sync stops at them rather than failing every item of the pass.
      return {};
    }
    const serversMoved =
      canonicalJson(
        await readOwnJson(OPENCODE_FLEET_MCP, opencodeFleetMcpOf)
      ) !== serversBefore;
    // Poke the watcher now rather than up to 2 s later.
    await this.#configTick(serversMoved);
    // What follows talks to the server on the servers just written, never
    // to the one it replaces. With none running, nothing is started for it:
    // the next server starts on them ({@link #readFleetMcpNow}).
    const unsettled = serversMoved ? await this.#configSettled() : undefined;
    if (unsettled) {
      const { read, said } = await apartUnread(mcp);
      const pending = {
        ...said,
        ...Object.fromEntries(read.map((name) => [name, unsettled])),
      };
      this.#heardFleetMcp(pending, "report");
      return { ...states, ...placed, ...pending };
    }
    // A fleet server OpenCode holds failed where a live session runs is
    // started again now, not at the next pass. One the hub holds no sign-in
    // for is not: its proxy answers 503 until the sign-in, and the hub's sync
    // after it, with the mark dropped, is the one that starts it again in
    // every location a live session runs in. A location booted on the config
    // just written holds every fleet server already, in its launch config;
    // one still connecting is left to connect.
    await this.#fleetMcpTurn(() => this.#startFailed(mcp));
    return {
      ...states,
      ...placed,
      ...(await this.#readFleetMcp(mcp, "fresh")),
    };
  }

  /** Each fleet hook as CawCo's plugin runs it: from the harness set and the places' files, as last written; what it cannot run, unsupported. */
  async fleetHooks(): Promise<Record<string, FleetItemState>> {
    return hookStatesInSet(
      "opencode",
      await syncedHarnessSet(),
      await placeSets()
    );
  }

  async fleetStatus(): Promise<FleetSyncReport> {
    const sidecar = await readSidecar(OPENCODE_SIDECAR);
    const report: FleetSyncReport = {
      mcp: (await runsHere())
        ? await this.#readFleetMcp(sidecar.mcp ?? [], "latest")
        : {},
      marketplaces: {},
      plugins: {},
      skills: {},
      hooks: await this.fleetHooks(),
      at: Date.now(),
    };
    if (sidecar.memory !== undefined) {
      report.memory = await memoryState(OPENCODE_MEMORY, sidecar.memory);
    }
    return report;
  }

  /**
   * Undefined once the machine's server runs the config last written, else
   * why not, as the report's state. A write's apply starts a moment after the
   * tick that saw it (`#configTick` does not wait on `#attemptConfigApply`),
   * and until it publishes, the server answering is the one on the old config:
   * read then, the report named what that server had (a fleet server "not
   * reported", or still connecting) and stayed so, as nothing reports again.
   * 2.0's apply no longer waits for sessions to go idle, so the wait lasts
   * a candidate's announce, its plugin's load and its verification, each
   * waited on while the candidate shows life: an apply in flight is this
   * wait's life, and it ends. One that does not begin within the fleet's
   * quiet spell (a retry not yet due, a fence) leaves the report pending.
   * An agent that does not converge the config (not the machine's) has
   * nothing to wait for. A caller here needs the config: an apply the
   * watcher left for the next need ({@link #applyIfNeeded}) starts now.
   */
  async #configSettled(): Promise<FleetItemState | undefined> {
    // With no server running there is nothing to settle: the next one starts
    // on the config as written.
    if (!(this.#converging && this.#client)) {
      return;
    }
    // One look: an apply still owed is started, one running is waited out,
    // and the state it left is the answer once it is applied or failed.
    const look = (alive: () => void) =>
      Effect.gen({ self: this }, function* () {
        if (this.#configState === "pending" && !this.#applyGate) {
          this.#applyIfNeeded(true);
        }
        const gate = this.#applyGate;
        if (gate) {
          // Alive each beat while the apply runs, and once more as it ends.
          yield* Effect.raceFirst(
            gate.await,
            Effect.forever(
              Effect.sync(alive).pipe(Effect.andThen(Effect.sleep(BEAT_MS)))
            )
          );
          alive();
          return;
        }
        if (this.#configState === "applied") {
          return { state: undefined };
        }
        if (this.#configState === "error") {
          return {
            state: {
              state: "failed",
              cause: "unknown",
              detail: `OpenCode did not load its new config: ${this.#configError ?? "the apply failed"}`,
            } satisfies FleetItemState,
          };
        }
      });
    // The promise edge of the wait, waited on while an apply runs.
    return await runPromise(
      boundedWhileLive((alive) =>
        lookUntil({ every: CONFIG_LOOK_MS }, look(alive))
      ).pipe(
        Effect.map((looked) =>
          looked.kind === "found" ? looked.value.state : undefined
        ),
        Effect.catch((error) =>
          error instanceof UnansweredRead
            ? // Not begun in time is not failed: the report says it is pending.
              Effect.succeed<FleetItemState>({
                state: "pending",
                detail: configNotAppliedSentence(secondsOf(error.after)),
              })
            : Effect.fail(error)
        )
      )
    );
  }

  /** Runs `work` once every fleet MCP read and pass before it has ended. */
  #fleetMcpTurn<T>(work: () => Promise<T>): Promise<T> {
    return this.#fleetMcpQueue.run(work);
  }

  /**
   * The last reading, when it read the servers the active generation runs
   * ({@link #activeFleet}) and each of `names`. Reading them again would
   * boot the machine server's location and start every fleet server there
   * for the verdict already read: a generation that replaced another on the
   * same servers (a catalog or `opencode.json` change) runs them as the
   * last one did.
   */
  #takenReading(names: readonly string[]) {
    const taken = this.#fleetMcpRead;
    const active = this.#activeFleet;
    return taken &&
      active &&
      taken.fleet === active.fleet &&
      active.procId === this.#serverOwner.active?.procId &&
      names.every((name) => taken.names.has(name))
      ? taken
      : undefined;
  }

  /**
   * The fleet servers' states on the machine's active generation, as a
   * report says them, one read at a time. The last reading of the servers
   * the active generation runs ({@link #takenReading}) is said again rather
   * than read: by `fresh` (a sync) when every server in it settled, and by
   * `latest` (a status report) whatever it read, since a pass reads an
   * unsettled one again on its own schedule and asks for the report that
   * says it ({@link fleetMcpMoved}). Anything else is read now
   * ({@link #readFleetMcpNow}).
   */
  #readFleetMcp(
    names: string[],
    use: "fresh" | "latest"
  ): Promise<FleetSyncReport["mcp"]> {
    return this.#fleetMcpTurn(async () => {
      const { read, said } = await apartUnread(names);
      const taken = this.#takenReading(read);
      if (taken && (use === "latest" || taken.settled)) {
        const states = {
          ...said,
          ...Object.fromEntries(
            read.map((name): [string, FleetItemState] => [
              name,
              taken.states[name],
            ])
          ),
        };
        this.#heardFleetMcp(states, "report");
        return states;
      }
      return await this.#readFleetMcpNow(names, "report");
    });
  }

  /**
   * What `states` says against what was last reported. A report's reading
   * is recorded as reported. A pass's that differs from it is news the hub
   * has not had: the agent sends it a report ({@link fleetMcpMoved}), which
   * says this reading, and this answers true. Any reading not a lasting
   * verdict (failed, or still pending) has the next pass scheduled; one
   * where every server settled ends the backoff.
   */
  #heardFleetMcp(
    states: Record<string, FleetItemState>,
    by: "report" | "pass"
  ): boolean {
    const entries = Object.entries(states);
    const moved =
      by === "pass" &&
      entries.some(
        ([name, item]) => this.#fleetMcpReported.get(name) !== item.state
      );
    if (by === "report") {
      this.#fleetMcpReported.clear();
      for (const [name, item] of entries) {
        this.#fleetMcpReported.set(name, item.state);
      }
    }
    const unsettled = entries.filter(([, item]) => unsettledState(item));
    if (unsettled.length > 0) {
      console.info(
        `[opencode] fleet MCP read again later: ${unsettled.map(([name, item]) => `${name} ${item.state} (${item.detail ?? "no detail"})`).join("; ")}`
      );
      this.#mendLater();
    } else {
      this.#mendAttempt = 0;
    }
    if (moved) {
      fleetMcpMoved();
    }
    return moved;
  }

  /** Whether the end of the passes' reads was said for the backoff running now ({@link #mendLater}). */
  #passReadsSpentSaid: boolean;

  /**
   * Schedules the next pass ({@link #mendFleetMcp}): `restart` from the first
   * wait, else after the backoff's next one ({@link MCP_MENDS}). A
   * pass already scheduled stands unless restarted. Once
   * {@link MCP_PASS_READS} passes have read, a pass is scheduled only while
   * a live session runs here, whose location it starts the failed servers
   * in without reading: the verdict stands until the fleet's servers or the
   * generation change.
   */
  #mendLater(restart = false): void {
    if (this.#disposed || !this.#converging) {
      return;
    }
    if (restart) {
      this.#mendAttempt = 0;
      this.#passReadsSpentSaid = false;
      this.#mendTimer?.();
      this.#mendTimer = null;
    }
    if (this.#mendTimer) {
      return;
    }
    if (this.#mendAttempt >= MCP_PASS_READS && this.#livePlaces().size === 0) {
      if (!this.#passReadsSpentSaid) {
        this.#passReadsSpentSaid = true;
        console.info(
          `[opencode] fleet MCP pass: ${MCP_PASS_READS} passes read a fleet server unsettled and no session runs here; its reading stands until the fleet's servers or OpenCode's generation change`
        );
      }
      return;
    }
    // Its own end: MCP_PASS_READS passes, then only while a session runs here.
    const wait = backoffWait(MCP_MENDS, this.#mendAttempt + 1);
    this.#mendAttempt += 1;
    this.#mendTimer = later(
      "opencode fleet MCP pass",
      wait,
      Effect.sync(() => {
        this.#mendTimer = null;
        this.#fleetMcpTurn(() => this.#mendFleetMcp()).catch((error: unknown) =>
          console.warn(`[opencode] fleet MCP pass: ${errorText(error)}`)
        );
      })
    );
  }

  /**
   * One pass over the fleet's servers on this machine: each OpenCode holds
   * failed where a live session runs is started again ({@link #startFailed}),
   * then the machine's reading is taken as a report's is, against the
   * generation serving now. A fleet sync running reads and reports them
   * itself: the pass waits for it. Servers read already, each to a lasting
   * verdict, on a generation that runs them as the active one does
   * ({@link #takenReading}: the sync's own read after the publication its
   * change made, or a generation replaced on the catalog alone), leave the
   * pass nothing to mend or report: it reads nothing, so the location is not
   * booted again for the same reading. Past {@link MCP_PASS_READS} reads,
   * a pass only starts failed servers where live sessions run.
   */
  async #mendFleetMcp(): Promise<void> {
    if (this.#disposed || !this.#converging) {
      return;
    }
    if (!this.#client) {
      // No server runs here: nothing to mend, and none is started for it.
      this.#mendAttempt = 0;
      return;
    }
    if (this.#syncing > 0) {
      this.#mendAttempt = Math.max(0, this.#mendAttempt - 1);
      this.#mendLater();
      return;
    }
    const names = (await readSidecar(OPENCODE_SIDECAR)).mcp ?? [];
    if (names.length === 0) {
      this.#mendAttempt = 0;
      return;
    }
    if (this.#takenReading((await apartUnread(names)).read)?.settled) {
      console.info(
        `[opencode] fleet MCP pass: generation ${this.#serverOwner.active?.procId} runs the fleet servers read already, every one settled: nothing read`
      );
      this.#mendAttempt = 0;
      return;
    }
    await this.#startFailed(names);
    if (this.#mendAttempt > MCP_PASS_READS) {
      this.#mendLater();
      return;
    }
    await this.#readFleetMcpNow(names, "pass");
  }

  /**
   * The locations live sessions run in here, each on the generation serving
   * its session, by generation and directory.
   */
  #livePlaces(): Map<string, { client: OpencodeClient; directory: string }> {
    const places = new Map<
      string,
      { client: OpencodeClient; directory: string }
    >();
    for (const session of this.#sessions.values()) {
      const owner = this.#sessionOwners.get(session.instanceId);
      if (owner && !isV1(owner) && owner.password !== undefined) {
        places.set(`${owner.procId}\u0000${session.directory}`, {
          client: this.#clientForGeneration(owner),
          directory: session.directory,
        });
      }
    }
    return places;
  }

  /**
   * Starts again each of `names` that OpenCode holds failed in each location
   * a live session runs in, on the generation serving that session, so the
   * session gains its tools (OpenCode publishes them as the server
   * connects). A location's MCP servers are its own, so each is started
   * where it failed. The machine server's own location is not asked: a list
   * there boots it, starting every fleet server, and its reading
   * ({@link #readFleetMcpNow}) boots it fresh on the servers it runs. A
   * place that does not answer its list is left to the next pass. A server
   * the hub holds no sign-in for is started nowhere ({@link apartSignedOut}):
   * with none other, no location is asked anything.
   */
  async #startFailed(all: string[]): Promise<void> {
    const names = apartSignedOut(all, await readFleetMcpSet()).read;
    if (names.length === 0) {
      return;
    }
    for (const { client, directory } of this.#livePlaces().values()) {
      await this.#startFailedAt(client, directory, names);
    }
  }

  /** {@link #startFailed} in one live session's location. */
  async #startFailedAt(
    client: OpencodeClient,
    directory: string,
    names: string[]
  ): Promise<void> {
    const where = at(directory);
    const place = directory;
    const listed = await askOpencode((options) =>
      client.mcp.list(where, options)
    );
    if (listed.kind !== "answered") {
      console.warn(
        `[opencode] fleet MCP pass: ${notAnswered(`its MCP list at ${place}`, listed)}`
      );
      return;
    }
    const failed = listed.value.data.flatMap((server) =>
      names.includes(server.name) && server.status.status === "failed"
        ? [{ name: server.name, error: server.status.error }]
        : []
    );
    for (const { name, error } of failed) {
      // The call holds the client: leased, as e1ce75227 leased the sync's.
      this.#mutatingMcp += 1;
      const started = await readWithin(MCP_START_AGAIN_MS, (signal) =>
        client.experimental.mcp.connect({ server: name, ...where }, { signal })
      )
        .then(
          (read) =>
            read.kind === "answered"
              ? "settled"
              : notAnswered("the start", read),
          (thrown: unknown) => errorText(thrown)
        )
        .finally(() => {
          this.#mutatingMcp -= 1;
        });
      console.info(
        `[opencode] ${name} at ${place}: OpenCode held it failed (${error}); started again: ${started}`
      );
    }
  }

  /**
   * The fleet servers' states on the machine's active generation, read on
   * the location of its own directory once none is still connecting
   * ({@link settledMcpList}), each in OpenCode's own words. A server
   * OpenCode holds failed is said so, with the pass that starts it again
   * ({@link #heardFleetMcp}). The location is borrowed for the read: the
   * read boots it when none runs, and it is released after, as a session's
   * directory is ({@link #releaseDirectory}), so no copy of the fleet's
   * servers runs on in it for nobody. A server the hub holds no sign-in for
   * needs one, read from nothing ({@link apartSignedOut}): with none other,
   * no location boots. The reading is kept with the fleet servers of the
   * generation it was read on ({@link #takenReading}), for the reports and
   * passes after it.
   */
  async #readFleetMcpNow(
    all: string[],
    by: "report" | "pass"
  ): Promise<FleetSyncReport["mcp"]> {
    if (all.length === 0) {
      return {};
    }
    const { read: names, said } = await apartUnread(all);
    if (!this.#client) {
      // No server runs here, and none is started to read them: each is said
      // as the last reading of these servers said it, else as written.
      const states = { ...said, ...(await this.#unservedFleetMcp(names)) };
      this.#heardFleetMcp(states, by);
      return states;
    }
    const { states: live, read } =
      names.length > 0 ? await this.#readLiveFleetMcp(names) : { states: {} };
    if (read) {
      this.#releaseDirectory(read.directory, read.identity, "fleet MCP status");
    }
    if (names.length > 0) {
      // A read that took no reading (it threw, or the config had not
      // settled) leaves the servers unread: the pass it asks for reads.
      const active = this.#activeFleet;
      this.#fleetMcpRead = read
        ? {
            fleet:
              active?.procId === read.identity.procId ? active.fleet : null,
            names: new Set(names),
            settled: !Object.values(live).some(unsettledState),
            states: live,
          }
        : null;
    }
    const states = { ...said, ...live };
    this.#heardFleetMcp(states, by);
    return states;
  }

  /**
   * The fleet servers' states with no server running here: each as the last
   * reading said it when that reading was of the servers the launch config
   * runs now ({@link fleetDigest}), else {@link UNSERVED}.
   */
  async #unservedFleetMcp(
    names: string[]
  ): Promise<Record<string, FleetItemState>> {
    const taken = this.#fleetMcpRead;
    const fleet = fleetDigest(await fleetServers());
    return Object.fromEntries(
      names.map((name) => [
        name,
        (taken?.fleet === fleet && taken.names.has(name)
          ? taken.states[name]
          : undefined) ?? UNSERVED,
      ])
    );
  }

  /** {@link #readFleetMcpNow}'s read of `names`, and the location it borrowed for it, for the release. */
  async #readLiveFleetMcp(names: string[]): Promise<{
    states: Record<string, FleetItemState>;
    read?: { directory: string; identity: ServerIdentity };
  }> {
    try {
      const unsettled = await this.#configSettled();
      if (unsettled) {
        return {
          states: Object.fromEntries(names.map((name) => [name, unsettled])),
        };
      }
      // The server serving now: a settle that replaced it published another.
      const client = this.#client;
      const identity = this.#serverOwner.active;
      if (!(client && identity)) {
        throw new Error(
          "OpenCode's server here ended before its MCP servers were read."
        );
      }
      // The server's own directory: a read there boots its location, which
      // may also hold live sessions. Its release shares the location
      // release's attachment and running checks.
      const listed = await settledMcpList(client, names);
      const byName = new Map(
        listed.data.map((server) => [server.name, server.status] as const)
      );
      return {
        read: { directory: listed.location.directory, identity },
        states: Object.fromEntries(
          names.map((name) => {
            const status = byName.get(name);
            const item = mcpFleetState(
              status
                ? {
                    status: status.status,
                    ...("error" in status ? { error: status.error } : {}),
                  }
                : undefined
            );
            return [
              name,
              status?.status === "failed"
                ? {
                    ...item,
                    detail: `${item.detail} (OpenCode does not start a failed server again; CawCo does, until it connects)`,
                  }
                : item,
            ];
          })
        ),
      };
    } catch (error) {
      const failed: FleetItemState = {
        state: "failed",
        cause: "unknown",
        detail: String(error),
      };
      return {
        states: Object.fromEntries(names.map((name) => [name, failed])),
      };
    }
  }
}

/**
 * The person's own sign-ins as the server of workspace `workspace` has them,
 * its copies brought up to theirs (stores/opencode-sign-ins.ts), one it has
 * none of yet put on it through `client`, and how each stands.
 */
async function keptSignIns(
  workspace: string,
  client: OpencodeClient | null
): Promise<KeptSignIns> {
  const kept = await storeWork(
    "opencode.keepSignIns",
    opencodeViewHome(workspace)
  );
  if (client) {
    for (const { id, integrationID, value } of kept.missing) {
      await askOpencode((options) =>
        client.credential.create(
          {
            id,
            integrationID,
            label: `The person's own sign-in, for workspace ${shortId(workspace)}`,
            value: opencodeCredentialValue(value),
            activate: true,
          },
          options
        )
      )
        .then((put) => answerOf(put, "a sign-in of the person's"))
        .catch((error: unknown) => {
          // Another request put it there meanwhile: 409, the same copy.
          if (!errorText(error).startsWith("ConflictError")) {
            throw error;
          }
        });
    }
  }
  return kept;
}

/** The copies in every workspace's data home brought up to the person's sign-ins as the agent starts, before any server there is asked for one. */
async function keepEverySignIn(): Promise<void> {
  const workspaces = await readdir(opencodeViewsDir()).catch(
    (): string[] => []
  );
  for (const workspace of workspaces) {
    try {
      await storeWork("opencode.keepSignIns", opencodeViewHome(workspace));
    } catch (error) {
      console.warn(
        `[opencode] workspace ${shortId(workspace)}: the person's sign-ins there were not looked at: ${errorText(error)}`
      );
    }
  }
}

/** The credential a server of its own runs on: an account's, or, on a workspace's server for no account, the person's own sign-ins ({@link keptSignIns}). */
async function putSlotCredential(
  slot: ServerSlot,
  client: OpencodeClient
): Promise<void> {
  if (slot.account !== undefined) {
    await putCredential(slot.account, client);
  } else if (slot.view !== undefined) {
    await keptSignIns(slot.view, client);
  }
}

/** Records that `sessionId` (and its children) is in the database of `home`'s server ({@link homeOf}). */
async function setHome(sessionIds: string[], home: string): Promise<void> {
  const homes = await readHomes();
  for (const id of sessionIds) {
    homes[id] = home;
  }
  await writeJson(SESSION_HOMES, homes);
}

// ----------------------------------------------------- session homes
async function readHomes(): Promise<Record<string, string>> {
  return (await readOwnJson(SESSION_HOMES, opencodeWordsByKeyOf)) ?? {};
}

// ----------------------------------------------------- fork copies
const readCopies = async (): Promise<Record<string, Record<string, string>>> =>
  (await readOwnJson(FORK_COPIES, opencodeForkCopiesOf)) ?? {};

/** Changes to {@link FORK_COPIES}, one at a time: each reads the record and writes it whole. */
const copiesWrites = makeLock();

/**
 * Which message each message fork `sessionId` copied was first stored as, for
 * the hub knows a send by that id: read off OpenCode's databases
 * (opencode-reads.ts `forkCopies`) as the fork is made and noted for good, or
 * at the first read of a fork from before that. A fork of a fork copied its
 * origin's copies, so each is followed to the message first sent. Its
 * history reads without them when they can't be read.
 */
async function copiesOf(
  sessionId: string,
  fork: boolean
): Promise<Record<string, string>> {
  try {
    const noted = (await readCopies())[sessionId];
    if (noted || !fork) {
      return noted ?? {};
    }
    const read = answerOf(
      await storeRead("opencode.forkCopies", sessionId, SESSIONS_READ_MS),
      `the messages fork ${sessionId} copied`
    );
    if (!read) {
      return {};
    }
    const before = await copiesOf(read.of, true);
    const copies = Object.fromEntries(
      Object.entries(read.copies).map(([copy, original]) => [
        copy,
        before[original] ?? original,
      ])
    );
    // None found is not noted: an origin on its way between two servers is
    // in neither for a moment.
    if (Object.keys(copies).length > 0) {
      await copiesWrites.run(async () => {
        await writeJson(FORK_COPIES, {
          ...(await readCopies()),
          [sessionId]: copies,
        });
      });
    }
    return copies;
  } catch (error) {
    console.warn(
      `[opencode] ${sessionId}: its origin's messages were not found, so they read as the fork's own: ${errorText(error)}`
    );
    return {};
  }
}

/** A deleted fork's note, dropped. */
const forgetCopies = (sessionId: string): Promise<void> =>
  copiesWrites.run(async () => {
    const { [sessionId]: dropped, ...left } = await readCopies();
    if (dropped) {
      await writeJson(FORK_COPIES, left);
    }
  });

/**
 * An OpenCode CawCo runs is here (tools.ts `toolGate`). One missing, or at
 * another version, is said where it blocks (the machine's harness block),
 * once; the fleet's sync and reads leave its server alone, so its refusal
 * never fails the items every other harness converged
 * (edge-runner, 2026-10-23: 141 of 141 "not set up", each with
 * "OpenCode isn't installed on this machine").
 */
async function runsHere(): Promise<boolean> {
  return !(await toolGate(OPENCODE_SPEC)).refused;
}

/** How long a fleet read lets a location's MCP list rest between two reads while a server there is still connecting. Ours. */
const MCP_LIST_LOOK_MS = 250;

/**
 * The server's MCP list once none of `names` is still `pending`: 2.0
 * connects a location's servers after it answers, so a read right after a
 * boot names them connecting. Bounded by the startup timeout each fleet
 * server is written with ({@link MCP_CONNECT_MS}, toOpencodeMcp) and 30 s
 * more for a cold machine (CawCo's own margin), so OpenCode's own verdict
 * on a server is what is read, never a cut-off of ours. The wait is one
 * read given that time; when it ends, the last list the server gave is
 * what it said, and none at all is said as not answered.
 */
async function settledMcpList(client: OpencodeClient, names: string[]) {
  let last: Awaited<ReturnType<OpencodeClient["mcp"]["list"]>> | undefined;
  const look = fromPromise((signal) => client.mcp.list({}, { signal })).pipe(
    Effect.tap((listed) =>
      Effect.sync(() => {
        last = listed;
      })
    )
  );
  const settled = (listed: NonNullable<typeof last>): boolean =>
    !names.some((name) => {
      const server = listed.data.find((one) => one.name === name);
      return !server || server.status.status === "pending";
    });
  // The promise edge of the wait, one bounded read.
  return await runPromise(
    boundedRead(
      MCP_CONNECT_MS + 30_000,
      lookUntil({ every: MCP_LIST_LOOK_MS, until: settled }, look)
    ).pipe(
      Effect.map((looked) =>
        looked.kind === "found" ? looked.value : looked.last
      ),
      Effect.catch((error) => {
        if (!(error instanceof UnansweredRead)) {
          return Effect.fail(error);
        }
        if (last) {
          return Effect.succeed(last);
        }
        return Effect.fail(
          new Error(
            notAnswered("its MCP server list", {
              kind: "unanswered",
              after: error.after,
              reason: error.reason,
            })
          )
        );
      })
    )
  );
}

/** A home in words, for the log ({@link homeOf}). */
function homeName(home: string): string {
  const { account, view } = homeParts(home);
  if (view !== undefined) {
    return `workspace ${shortId(view)}'s view's`;
  }
  return account === undefined ? "the machine's" : `account ${account}'s`;
}

/** Whether the server runs any session in `directory` now; a read not answered is the caller's error, never "no". */
async function runningIn(
  client: OpencodeClient,
  directory: string
): Promise<boolean> {
  const sessions = answerOf(
    await askOpencode(async (options) => {
      const running = Object.keys(await client.session.active(options));
      return await Promise.all(
        running.map((sessionID) => client.session.get({ sessionID }, options))
      );
    }),
    `which sessions run in ${directory}`
  );
  return sessions.some((session) => session.location.directory === directory);
}

/**
 * The account's credentials on its server, and no other of CawCo's: one
 * under each OpenCode provider it opens ({@link opencodeCredentialsOf}),
 * each put under an id named for its value (`POST /api/credential`, then
 * `/activate`, which applies from the next request), and every earlier one
 * removed. CawCo keeps refreshing the account (pi-ai, 15 minutes ahead of
 * expiry) and puts each new token on the server from outside, as here: a
 * refresh in the server emits nothing a caller could follow (settled #8),
 * and the marker in the refresh token's place keeps OpenCode from spending
 * a rotating one. An account that holds nothing has nothing on its server.
 */
async function putCredential(
  account: string,
  client: OpencodeClient
): Promise<void> {
  const held = readHeld(account);
  const wanted = (held ? opencodeCredentialsOf(held) : []).map(
    (credential) => ({
      credential,
      // @limit measured: 16 hex characters are 64 bits of SHA-256; the credentials one machine's server has held, so two collide after about 2^32 names
      id: `${CREDENTIAL_PREFIX}${createHash("sha256").update(JSON.stringify(credential)).digest("hex").slice(0, 16)}`,
    })
  );
  const ids = new Set(wanted.map((one) => one.id));
  const put = await askOpencode(async (options) => {
    const stored = await client.credential.list(options);
    for (const { credential, id } of wanted) {
      if (!stored.some((entry) => entry.id === id)) {
        await client.credential.create(
          {
            id,
            integrationID: credential.integrationID,
            label: `CawCo account ${account}`,
            value: opencodeCredentialValue(credential.value),
            activate: true,
          },
          options
        );
      }
      await client.credential.activate({ credentialID: id }, options);
    }
    await Promise.all(
      stored
        .filter(
          (entry) =>
            entry.id.startsWith(CREDENTIAL_PREFIX) && !ids.has(entry.id)
        )
        .map((entry) =>
          client.credential.remove({ credentialID: entry.id }, options)
        )
    );
  });
  answerOf(put, `account ${account}'s credential`);
}

/**
 * The providers OpenCode is signed in to on this machine: each CawCo
 * account's here, each the machine's own OpenCode is signed in to, and
 * each whose key is in the environment.
 */
async function signedInProviders(): Promise<Set<string>> {
  await opencodeModels.ready();
  const providers = new Set<string>();
  for (const account of credentialAccountIds()) {
    const held = readHeld(account);
    for (const provider of held
      ? providersOpenedBy("opencode", held.provider)
      : []) {
      providers.add(provider);
    }
  }
  for (const integration of await opencodeOwnIntegrations()) {
    providers.add(integration);
  }
  for (const keyed of opencodeModels.providersKeyedIn(process.env)) {
    providers.add(keyed);
  }
  return providers;
}

/**
 * The held catalog's fingerprint over the providers this machine's
 * servers can send a request to: Zen's (`opencode`, keyless) and each
 * signed in here ({@link signedInProviders}). A change to any other
 * provider's entry replaces no server.
 */
async function catalogDigest(): Promise<string> {
  return opencodeModels.digest(
    new Set(["opencode", ...(await signedInProviders())])
  );
}

/**
 * Whether the server reads the OpenCode config this agent writes, in the
 * server's own words: `GET /api/config` names each config dir it loaded
 * (`{type: "directory", path}`). Asked in the quiet location, where it
 * starts no MCP server ({@link OPENCODE_QUIET_DIR}).
 */
async function readsThisConfig(
  client: OpencodeClient,
  signal?: AbortSignal
): Promise<boolean> {
  const quiet = at(await quietDir());
  const sources = answerOf(
    await askOpencode((options) => client.config.get(quiet, options), signal),
    "which config it reads"
  );
  const dirs = sources.flatMap((source) =>
    source.type === "directory" ? [source.path] : []
  );
  if (dirs.includes(OPENCODE_DIR)) {
    return true;
  }
  console.log(
    JSON.stringify({
      type: "config-convergence",
      state: "idle",
      detail: `server reads ${dirs.join(", ") || "no config dir"}, this agent writes ${OPENCODE_DIR}; not converging it`,
      at: Date.now(),
    })
  );
  return false;
}

/**
 * OpenCode's own sign-ins on this machine: the credential each provider
 * uses on the machine's server, its active one per integration, read from
 * the machine's database in place ({@link opencodeOwnCredentialRows}), so
 * the hub's read of them at each connection starts no server. CawCo's own
 * (`cred_cawco_…`) are on account servers only, and never listed.
 */
async function ownCredentials(): Promise<OpencodeOwnCredential[]> {
  return (await opencodeOwnCredentialRows()).filter(
    (entry) => !entry.id.startsWith(CREDENTIAL_PREFIX)
  );
}

/** A slot's server in words, for the log. */
function slotName(slot: ServerSlot): string {
  if (slot.view !== undefined) {
    return `workspace ${shortId(slot.view)}'s view's`;
  }
  return slot.account === undefined
    ? "the machine's"
    : `account ${slot.account}'s`;
}

const harness = new OpencodeHarness();
export const opencodeHarness: Harness<"opencode"> = harness;
export const opencodeAccounts = harness.accountsHost;
