import { unwatchFile, watchFile } from "node:fs";
import { readFile, rm } from "node:fs/promises";
import { arch, homedir, hostname, networkInterfaces, platform } from "node:os";
import { dirname, join } from "node:path";
import type { MachineProviderLists } from "@cawco/core/accounts";
import {
  CONTROL_ACCOUNT_LENT,
  CONTROL_BEGIN_AGY_LOGIN,
  CONTROL_BEGIN_CODEX_LOGIN,
  CONTROL_BEGIN_PROVIDER_LOGIN,
  CONTROL_BORROW_ACCOUNT,
  CONTROL_COMPLETE_AGY_LOGIN,
  CONTROL_COMPLETE_CODEX_LOGIN,
  CONTROL_COMPLETE_PROVIDER_LOGIN,
  CONTROL_CONNECT_AGY,
  CONTROL_FORGET_CODEX_LOGIN,
  CONTROL_FORGET_PROVIDER_ACCOUNT,
  CONTROL_JOIN_PROVIDER_ACCOUNT,
  CONTROL_LEND_ACCOUNT,
  CONTROL_MOVE_HOME_CREDENTIAL,
  CONTROL_READ_ACCOUNT_USAGE,
  CONTROL_READ_HOME_CREDENTIALS,
  CONTROL_SET_PROVIDER_KEY,
  UNLOCK_KEYCHAIN,
} from "@cawco/core/accounts/controls";
import { ARTIFACT_PICTURE } from "@cawco/core/artifact-picture";
import { type Bounded, QUIET_MS, readWithin } from "@cawco/core/bounded";
import {
  BROWSER_HANDBACK,
  BROWSER_INJECT_ADVERT,
  BROWSER_LISTEN,
  BROWSER_PAGE,
  BROWSER_PASSKEY_ANSWER,
  BROWSER_PASSKEY_REFUSE,
  BROWSER_REMOVE,
  BROWSER_ROWS,
  BROWSER_SHIELD,
  BROWSER_SIGN_IN_READ,
  BROWSER_SIGN_INS,
  BROWSER_START,
  BROWSER_STOP,
  BROWSER_VIEWER_TOKEN,
  BROWSER_VIEWERS,
  PASSKEY_ADVERT_MAX_AGE_MS,
  PASSKEY_SCAN_START,
  PASSKEY_SCAN_STOP,
} from "@cawco/core/browser";
import { PROBE_CAPABILITIES } from "@cawco/core/capabilities";
import { CAWCO_ENV } from "@cawco/core/cawco-env";
import { timerMs } from "@cawco/core/clock";
import {
  CONTROL_CANCEL_COMMAND,
  CONTROL_RUN_COMMAND,
} from "@cawco/core/commands/controls";
import {
  CONTROL_GH_ACCOUNTS,
  CONTROL_GH_REPO,
  CONTROL_GH_REPOS,
  CONTROL_GH_TOKEN,
} from "@cawco/core/connections";
import { detach } from "@cawco/core/detach";
import { boundedRead, boundedWhileLive } from "@cawco/core/effect/bounded";
import { lookUntil } from "@cawco/core/effect/poll";
import { ARTIFACT_FIND } from "@cawco/core/element-asks";
import type {
  DaemonFrame,
  MachineIdentity,
  MachineInbound,
  MachineSend,
  RegisterPayload,
} from "@cawco/core/envelopes";
import { sayFetchCap } from "@cawco/core/fetch-cap";
import {
  CONTROL_FOLDER_MOVE_COPY,
  CONTROL_FOLDER_MOVE_DROP,
  CONTROL_FOLDER_MOVE_PLACE,
  CONTROL_FOLDER_MOVE_READ,
  CONTROL_FOLDER_MOVE_REMOVE,
  CONTROL_FOLDER_MOVE_RENAME,
  CONTROL_FOLDER_SESSIONS_CARRY,
} from "@cawco/core/folder-move";
import { keepFoldersPrivate } from "@cawco/core/folders";
import { CONTROL_FORGE_READ } from "@cawco/core/forge-read";
import { CONTROL_JUDGE_FORGE_TOOL } from "@cawco/core/forge-tools";
import { CONTROL_GIT_POST } from "@cawco/core/git-post";
import {
  type HandoverCommand,
  type HandoverEvent,
  type HandoverState,
  step as handoverStep,
  initialHandover,
  type KeeperWord,
  REGISTER_ACK_MS,
} from "@cawco/core/handover";
import type { MachineHarnessReport } from "@cawco/core/harness";
import { MACHINE_PART_MS } from "@cawco/core/harness";
import { harnessName } from "@cawco/core/harness/kinds";
import {
  KEEPER_HARNESSES,
  type KeeperHarnessKind,
  traitsOf,
} from "@cawco/core/harness/traits";
import { crashOnBrokenLaw, invariant } from "@cawco/core/invariant";
import { machineEndpoint } from "@cawco/core/keepers";
import { makeLock } from "@cawco/core/keyed-lock";
import { capLaunchdLogs, sweepLaunchdLogs } from "@cawco/core/launchd";
import { endProcess } from "@cawco/core/listeners";
import { createLoopProfiler, loopMinute } from "@cawco/core/loop-profile";
import { phase, syncSection, watchLoop } from "@cawco/core/loop-watch";
import { readConfig, writeConfig } from "@cawco/core/machine-config";
import { machineId } from "@cawco/core/machine-id";
import {
  type InboundRefusal,
  readMachineInbound,
} from "@cawco/core/machine-inbound";
import {
  machineKeyPath,
  machineRefusalPath,
  readMachineKey,
  socketProof,
  writeMachineKeySync,
  writeMachineRefusal,
} from "@cawco/core/machine-key";
import {
  CONTROL_MOVE_CANCEL,
  CONTROL_MOVE_CLONE,
  CONTROL_MOVE_INSPECT,
  CONTROL_MOVE_LFS,
  CONTROL_MOVE_PREPARE,
  CONTROL_MOVE_REMOTE_CREDENTIAL,
  CONTROL_MOVE_SNAPSHOT,
} from "@cawco/core/move";
import type { MachineActivity } from "@cawco/core/notifications";
import { isOneOf } from "@cawco/core/one-of";
import { CONTROL_TRUST_ORIGIN } from "@cawco/core/origin-trust";
import { accountStoreIds, userLayerPath } from "@cawco/core/paths/claude";
import { cawcoDataDir } from "@cawco/core/paths/roots";
import { CAWCO_HUB_PORT } from "@cawco/core/ports";
import type {
  AdmissionPayload,
  HeartbeatPayload,
  LaunchGrant,
  NamedSpawn,
  SessionCustody,
  SpawnPayload,
} from "@cawco/core/protocol";
import {
  CANCEL_BINARY_UPDATE,
  CONFIGURE_BINARY_UPDATES,
  UPDATE_CAWCO,
} from "@cawco/core/protocol";
import {
  CONTROL_ACKNOWLEDGE_ADDRESS,
  CONTROL_COMMIT_MAKERS,
  CONTROL_GIVE_UP_STORE,
  CONTROL_HEARS_OF,
  CONTROL_NAME_CONVERSATIONS,
  CONTROL_QUERY_TRANSCRIPTS,
  CONTROL_SEARCH_TRANSCRIPTS,
  CONTROL_TRANSCRIPT_PLACES,
  CONTROL_TRANSCRIPT_TURNS,
  REMOVED_SESSION_CUSTODY,
  SESSION_CUSTODY,
} from "@cawco/core/session/controls";
import type { AuthState } from "@cawco/core/session-messages";
import { sweepDeadShortLinks } from "@cawco/core/sessiond";
import {
  STAGE_COMPONENTS,
  STAGE_DESIGN,
  STAGE_ENSURE,
  STAGE_PICTURE,
  STAGE_PINS,
  STAGE_RENDER,
  STAGE_SERVE,
  STAGE_SERVE_STOP,
  STAGE_UNPIN,
  STAGE_WARM,
  STAGE_WRITE,
} from "@cawco/core/stage";
import {
  STAGE_BUILD,
  STAGE_BUILD_DROP,
  STAGE_BUILD_FILES,
} from "@cawco/core/stage-build";
import { STAGE_TUNE } from "@cawco/core/stage-tune";
import { writeStateFile } from "@cawco/core/state-file";
import type { RegisterAckPayload } from "@cawco/core/stream";
import {
  RELAY_CERTIFY,
  RELAY_PROVE,
  RELAY_REMOVE,
  RELAY_RENEW,
  RELAY_RUNTIME,
  RELAY_START,
  RELAY_STOP,
} from "@cawco/core/stream-relay";
import { secondsOf } from "@cawco/core/time";
import { unhandled } from "@cawco/core/unhandled";
import { announcingParts, clientLine } from "@cawco/core/wire";
import type { SessionWorkplace } from "@cawco/core/workspace/controls";
import {
  CONTROL_CLONE_HOLDING,
  CONTROL_FOLDER_LOOK,
  CONTROL_FOLDER_STATE,
  CONTROL_FOLDERS_STAND,
  CONTROL_HOST_OUTPUTS,
  CONTROL_HOST_SCRATCH_REMOVE,
  CONTROL_INPUTS_ADMIT,
  CONTROL_INPUTS_CLEAR,
  CONTROL_INPUTS_COPY,
  CONTROL_INPUTS_LIST,
  CONTROL_INPUTS_READ,
  CONTROL_INPUTS_ROOM,
  CONTROL_INPUTS_WRITE,
  CONTROL_MOCKS_PLACE,
  CONTROL_OUTPUT_READ,
  CONTROL_OUTPUTS_CARRY,
  CONTROL_OWN_FOLDER_REST,
  CONTROL_OWN_FOLDER_RETIRE,
  CONTROL_OWN_FOLDERS_POINT,
  CONTROL_PLACE_PUSH,
  CONTROL_PLACE_REPO,
  CONTROL_REMOVE_FOLDER,
  CONTROL_REMOVE_FOLDER_REFUSAL,
  CONTROL_REPO_ROOT,
  CONTROL_SESSION_SERVERS,
  CONTROL_WORKSPACE_ARCHIVE,
  CONTROL_WORKSPACE_AT,
  CONTROL_WORKSPACE_BOUNDARY,
  CONTROL_WORKSPACE_BUNDLE,
  CONTROL_WORKSPACE_CHANGES,
  CONTROL_WORKSPACE_CLONES,
  CONTROL_WORKSPACE_CREATE,
  CONTROL_WORKSPACE_DISCARD,
  CONTROL_WORKSPACE_FOLDERS,
  CONTROL_WORKSPACE_LAND,
  CONTROL_WORKSPACE_ORIGIN,
  CONTROL_WORKSPACE_OUTPUTS,
  CONTROL_WORKSPACE_PUT_AWAY,
  CONTROL_WORKSPACE_SAVE,
  CONTROL_WORKSPACE_WORK_END,
} from "@cawco/core/workspace/controls";
import { hostJavaHome, workspaceNeeds } from "@cawco/core/workspace-needs";
import { setSectionMarker } from "@cawco/jsonl-parser";
import { namedAndMore } from "@cawco/providers/names";
import { getAgentDir } from "@earendil-works/pi-coding-agent";
import {
  Cause,
  Context,
  Data,
  Deferred,
  Duration,
  Effect,
  Exit,
  Fiber,
  FiberHandle,
  Layer,
  Schedule,
} from "effect";
import { forgetUnknownAccounts } from "./account-sweep";
import { accountAway, claudeAuthNote, onSigninsChanged } from "./accounts";
import { type Activity, desktopReadable, watchActivity } from "./activity";
import { AgentLayer } from "./agent-layer";
import type { AgentPorts } from "./agent-ports";
import { recordAgentState } from "./agent-state";
import { drawArtifact, findInArtifact } from "./artifact-picture";
import { archiveAsked } from "./asked-archive";
import { unlockKeychain } from "./auth";
import { keepAwakeWhileWorking } from "./awake";
import {
  type BinaryUpdater,
  BinaryUpdates,
  latestBinaryUpdate,
} from "./binary-update";
import { rearmHooks, settleGonePlaces } from "./boundary/control";
import { checkBoundaryHost, sayWorkspaceNeeds } from "./boundary/decisions";
import { liveWorkItems } from "./boundary/holding";
import {
  hostWorkspaceNeeds,
  keepLookingWhileRefused,
  onViewMoved,
} from "./boundary/host-needs";
import { accountsChangedHere, watchQuietBoundaries } from "./boundary/looks";
import { moveServersWith } from "./boundary/servers";
import {
  browserFrame,
  removeBrowser,
  startBrowser,
  stopBrowser,
  viewerSession,
} from "./browser/browsers";
import { sweepBrowserDoors } from "./browser/door";
import { PasskeyCapture, Passkeys } from "./browser/passkey-capture";
import { passkeyInjector, vhciAvailable } from "./browser/passkey-inject";
import {
  certifyRelay,
  relayReachChanged,
  relayRuntimeRead,
  removeRelay,
  renewRelay,
  startRelay,
  stopRelay,
  watchRelay,
} from "./browser/relay";
import { proveRelay } from "./browser/relay-reach";
import {
  answerPasskey,
  askedPage,
  browserViewers,
  carrySignIns,
  handBackBrowser,
  heardPasskeyAdvert,
  refusePasskey,
  replayPasskeys,
  shieldBrowser,
} from "./browser/shield";
import { readForHub } from "./browser/sign-in-browsers";
import { buildInfo } from "./build";
import {
  commandLane,
  folderMoveDropLane,
  folderMoveLane,
  folderMoveReadLane,
  moveLane,
  signinWaitLane,
  stageBuildAskLane,
  stageBuildLane,
  stageLane,
  workspaceCreateLane,
  workspaceLane,
} from "./control-lanes";
import { giveUp } from "./conversation-store";
import { DaemonLinks } from "./daemon-links";
import {
  DaemonRuntimeLayer,
  runFork,
  runPromise,
  runSync,
  thrownOf,
} from "./daemon-runtime";
import { damagedRecords, sweepRecords } from "./damaged-records";
import { trustOrigin } from "./default-branch";
import { dropWrittenDenials } from "./denied-tools";
import { hubIdAt, rediscoverHub, toHttpBase, toWsUrl } from "./discovery";
import { noteEndAsked } from "./end-asked";
import { placedCopiesIn } from "./fleet";
import { moveLegacyFleetSidecar } from "./fleet-sidecar-move";
import { carryConversations } from "./folder-carry";
import {
  folderMoveCopy,
  folderMoveDrop,
  folderMovePlace,
  folderMoveRead,
  folderMoveRemove,
  folderMoveRename,
} from "./folder-move";
import { judgedTool } from "./forge-judge";
import { forgeRead, gitPost } from "./forges/forge";
import { folderState } from "./fs";
import { setHubCredential } from "./git/hub-credential";
import { setHubGitOrigins } from "./git-credential";
import { type Harness, isServerHarness } from "./harness";
import { moveHarnessRecords } from "./harness-records-move";
import { harness, harnesses } from "./harnesses";
import {
  beginAgyLogin,
  completeAgyLogin,
  connectAgy,
  endAgySignins,
  machineProviderAccountReports,
} from "./harnesses/agy-signin";
import { transcriptIndexes } from "./harnesses/claude-transcript";
import {
  beginCodexLogin,
  codexSignedInAccounts,
  completeCodexLogin,
  forgetCodexLogin,
  keyCodexHome,
} from "./harnesses/codex-home";
import {
  OPENCODE_REPORTED_FILES,
  opencodeAccounts,
  removeCawcoSessionConfigs,
} from "./harnesses/opencode";
import { PI_AUTH_CHECK_INTERVAL_MS } from "./harnesses/pi-auth";
import { moveHookFields } from "./hook-fields-move";
import { ghAccounts, ghAccountToken, ghRepo, ghRepos } from "./host-gh";
import {
  carryOutputs,
  hostOutputs,
  outputRead,
  removeHostScratch,
} from "./host-scratch";
import { cancelCommand, runFollowedCommand } from "./hub-command";
import { serveHubCredential } from "./hub-git";
import { hubDropped, hubHeard } from "./hub-heard";
import { carryHub, followHub } from "./hub-loopback";
import { keepHubPreviews } from "./hub-previews";
import { recordJoinedHub, setConnectedHub } from "./hub-proof";
import {
  admitInputs,
  clearInputs,
  copyInputs,
  listInputs,
  readInputs,
  roomInputs,
  savePicture,
  sweepInputs,
  writeInputs,
} from "./inputs";
import { type HeldProc, type KeeperReading, withKeepers } from "./keepers";
import { endOrphanedSignIns, endSignIns } from "./login";
import { holdHubLink, isMachineAgent } from "./machine-agent";
import { probeMachineCapabilities } from "./machine-capabilities";
import { MEMORY_LOG_INTERVAL_MS, memoryLine } from "./memory";
import { placeMocks } from "./mocks-place";
import {
  moveCancel,
  moveClone,
  moveInspect,
  moveLfs,
  movePrepare,
  moveRemoteCredential,
  moveSnapshot,
} from "./move";
import { keepOfficeTools } from "./office/tools";
import { turnsLeftOpen } from "./open-turns";
import { placePush } from "./place-push";
import { placeRepo } from "./place-repo";
import { changedOrigins } from "./pool-trust";
import { listenBrowsers, previewNetworks, servingPreviews } from "./preview";
import { keepPrivatePlaces } from "./private-files";
import { probesStarted } from "./probe-count";
import { parseProcId, procIdFor, sessionOfProc } from "./proc-id";
import {
  accountLent,
  beginProviderLogin,
  borrowAccount,
  completeProviderLogin,
  dropOpencodeMarkers,
  endProviderSignIns,
  forgetProviderAccount,
  freshenEvery,
  homeStoresStamp,
  joinProviderAccount,
  lendAccount,
  moveHomeCredential,
  piProviders,
  readHomeCredentials,
  setProviderKey,
} from "./provider-accounts";
import {
  dueProviderAccounts,
  machineGoKey,
  readAccountUsage,
} from "./provider-usage";
import {
  forgetRevoked,
  outbound,
  redactConsole,
  storedHashes,
  sweepLeftCredentials,
} from "./redaction";
import { fromPromise, Rejected } from "./rejected";
import { removalRefusal, removeFolder } from "./remove-folder";
import { repoRoot } from "./repo-top";
import { cutStartOver, cutStarts, runningIds } from "./request-record";
import {
  moveOpencodeAccountHomes,
  moveRedactionStores,
} from "./runtime-dir-move";
import { TranscriptSearch } from "./search";
import { folderStands, foldersStand, sameFolderAs } from "./seen-folders";
import { type SessionSupervisor, Supervisor } from "./session";
import { type SessiondClient, setSessionLimits } from "./sessiond-client";
import { waitedOn } from "./spare-turns";
import {
  buildStage,
  closingStages,
  drawServed,
  dropStageBuild,
  ensureDesign,
  ensureServed,
  ensureStage,
  keepPins,
  moveStages,
  renderStage,
  stageBuildFiles,
  stageComponents,
  stagesHeld,
  stopServed,
  traceTune,
  unpin,
  warmStage,
  writeSheet,
} from "./stage";
import { endToolSignins } from "./tool-signin";
import {
  COPY_LOOK_MS,
  lookAtCopies,
  onNeedsAnswered,
  onToolsMoved,
  probeTools,
} from "./tools";
import { refreshMachinePrices } from "./usage/kept-rates";
import { fetchOpenCodeGoLimits } from "./usage/opencode-go";
import { UsageScans } from "./usage/scans";
import {
  clearUnfinished,
  clearUnmarkedHusks,
  createWorkspace,
  discardWorkspace,
  poolHeldClones,
  putAwayWorkspace,
  workspaceAt,
  workspaceBoundary,
  workspaceBundle,
  workspaceChanges,
  workspaceFolders,
  workspaceLand,
  workspaceOrigin,
  workspaceOutputs,
  worktreeFolders,
} from "./workspace";
import { workspaceHolding } from "./workspace-records";

/** How often the machine's interfaces are compared, for a network change (our call: a minute's stale address is a minute's wrong relay candidate). */
const NETWORK_CHECK_MS = 30_000;

/** The hub's session limits, said to every keeper, which starts each child under them from here; said in the log once each time they change. */
const takeSessionLimits = (
  limits: import("@cawco/core/protocol").SessionLimits | undefined
): void => {
  if (!setSessionLimits(limits)) {
    return;
  }
  const said = [
    limits?.memoryPercent === undefined
      ? "memory unlimited"
      : `memory ${limits.memoryPercent}% of this machine's RAM`,
    limits?.cpuPercent === undefined
      ? "CPU unlimited"
      : `CPU ${limits.cpuPercent}% of its cores`,
  ].join(", ");
  console.info(
    `[sessiond] session limits from the hub: ${said}, for each process started from now`
  );
  detach(
    recordAgentState("sessionLimits", {
      cpuPercent: limits?.cpuPercent ?? null,
      memoryPercent: limits?.memoryPercent ?? null,
    }),
    "session limits record"
  );
};

const DEFAULT_HUB_URL = `ws://localhost:${CAWCO_HUB_PORT}/ws`;
const HEARTBEAT_INTERVAL = Duration.seconds(15);

/**
 * This machine's desktop as the person uses it (activity.ts), read only
 * while the person has said yes to this machine's report (the hub's
 * `reportActivity` on each beat's answer): on every beat, and a beat of its
 * own on each change, on whichever connection is up. Nothing is read before
 * the yes, and the reading stops the moment it is turned off.
 */
let machineActivity: Activity | undefined;
/** The reading on its way to starting, so one yes starts one reader. */
let activityStarting: Promise<void> | undefined;
const activityHeard = new Set<(activity: MachineActivity) => void>();

/** The hub's word on this machine's report: on starts the reading, off stops it. */
const reportActivity = (on: boolean): void => {
  if (!on) {
    activityStarting = undefined;
    machineActivity?.stop();
    machineActivity = undefined;
    return;
  }
  if (machineActivity || activityStarting) {
    return;
  }
  const starting = watchActivity()
    .then((activity) => {
      if (activityStarting !== starting) {
        // Turned off while it started.
        activity.stop();
        return;
      }
      activityStarting = undefined;
      machineActivity = activity;
      activity.onChange((now) => {
        for (const tell of activityHeard) {
          tell(now);
        }
      });
    })
    .catch((error: unknown) => {
      activityStarting = undefined;
      console.warn(
        `[activity] this machine's desktop is not read: ${error instanceof Error ? error.message : String(error)}`
      );
    });
  activityStarting = starting;
};
/** The beat's `activity`, while the desktop is read. */
const activityNow = (): { activity?: MachineActivity } => {
  const activity = machineActivity?.now();
  return activity ? { activity } : {};
};
/**
 * How long after a ping the hub has to be heard from before that ping counts
 * as unanswered: a whole beat's interval. The link is dropped as dead only
 * when two pings in a row go unanswered, about 30 s of silence, so a hub
 * whose thread is held for a while is not taken for gone.
 */
const HUB_SILENT_MS = 15_000;
const USAGE_INTERVAL = Duration.seconds(60);
const MEMORY_LOG_INTERVAL = Duration.millis(MEMORY_LOG_INTERVAL_MS);
/**
 * A minute's CPU of every thread of the agent, as a share of one core, from
 * which it profiles itself (core loop-profile.ts). The agent's invariant is a
 * small fraction of a core on a machine with ordinary work; on 2026-11-19
 * build-box's ran at 90 to 150% all day, 71% of it kernel time on Bun's pool
 * threads. Ours: half a core is past any ordinary minute.
 */
const AGENT_BUSY_PERCENT = 50;
/**
 * How often every CawCo account dir's `auth status` is read again: a minute,
 * read through the clock the update's timed steps read (core clock.ts), so
 * the stage 2 proof waits on these reads at the pace it runs the update.
 */
const CLAUDE_LOGIN_CHECK_INTERVAL_MS = timerMs(60_000);
/** How long a harness whose model list could not be read is let rest before it is read again. Ours: whoever was refused a start on it is told to try again in a few minutes (core words/spawn.ts `unread`). */
const MODELS_AGAIN_MS = 60_000;
/**
 * How often each of pi's settings, models and sign-in files, and the files
 * OpenCode's report is read from, is looked at (a stat) for a change. Ours: a change reaches the hub within this and the
 * report's one-second settle, as a dir watch's did within the settle alone.
 */
const PI_FILE_LOOK_MS = 2000;
/** How often every provider account's OAuth sign-in is checked for a refresh it needs. */
const ACCOUNT_REFRESH_INTERVAL = Duration.seconds(60);

/**
 * The launches this agent has asked its hub what to run on ({@link
 * LaunchGrant}), until each is answered. They outlive a connection: one asked
 * while the hub is away, or whose answer went with a dropped connection, is
 * asked again on the next connection once it has registered. It waits on
 * the hub however long that takes, and says so once a quiet spell
 * ({@link awaitGrant}) passes unanswered: the hub answers every grant, a
 * refusal with its reason.
 */
class LaunchAsks {
  readonly #machineId: string;
  readonly #pending = new Map<
    string,
    { envelope: MachineSend<"launch">; settle: (grant: LaunchGrant) => void }
  >();
  #send: ((envelope: MachineSend) => void) | undefined;

  constructor(machine: string) {
    this.#machineId = machine;
  }

  ask(
    payload: SpawnPayload,
    workplace?: SessionWorkplace
  ): Promise<LaunchGrant> {
    const { instanceId, processGeneration } = payload;
    if (!processGeneration) {
      return Promise.resolve({
        refusal: "The hub sent this launch no process generation.",
      });
    }
    const requestId = crypto.randomUUID();
    const envelope: MachineSend<"launch"> = {
      verb: "launch",
      machineId: this.#machineId,
      instanceId,
      requestId,
      payload: { processGeneration, ...(workplace ? { workplace } : {}) },
    };
    const granted = Deferred.makeUnsafe<LaunchGrant>();
    const settle = (grant: LaunchGrant) => {
      this.#pending.delete(requestId);
      Deferred.doneUnsafe(granted, Exit.succeed(grant));
    };
    this.#pending.set(requestId, { envelope, settle });
    this.#send?.(envelope);
    // The promise edge of the wait for the hub's grant.
    return runPromise(awaitGrant(instanceId, Deferred.await(granted)));
  }

  /** A connection registered: every ask not yet answered goes on it, and every one after. */
  connected(carry: (envelope: MachineSend) => void): void {
    this.#send = carry;
    for (const { envelope } of this.#pending.values()) {
      carry(envelope);
    }
  }

  /** That connection ended: what is asked from here waits for the next. */
  disconnected(carry: (envelope: MachineSend) => void): void {
    if (this.#send === carry) {
      this.#send = undefined;
    }
  }

  /** The hub's answer to an ask that did not read as a grant ({@link readMachineInbound}): the ask settled refused with why; whether it was one. */
  unread(refusal: InboundRefusal): boolean {
    const pending =
      refusal.verb === "launch" && refusal.requestId
        ? this.#pending.get(refusal.requestId)
        : undefined;
    pending?.settle({ refusal: refusal.error });
    return pending !== undefined;
  }

  /** The hub's answer to an ask, settled; whether `envelope` was one. */
  answer(envelope: MachineInbound): boolean {
    if (envelope.verb !== "launch") {
      return false;
    }
    const pending = envelope.requestId
      ? this.#pending.get(envelope.requestId)
      : undefined;
    pending?.settle(envelope.payload);
    return true;
  }
}

/**
 * The hub's grant for a launch, however long it takes: the hub answers
 * every grant, a refusal with its reason (987bb9cc0), and the ask goes again
 * on each connection the agent registers, so the wait is on the hub's link.
 * A launch it has not answered for the fleet's quiet spell (core bounded.ts
 * `QUIET_MS`) keeps waiting, said once, never refused for the wait.
 */
const awaitGrant = (
  instanceId: string,
  granted: Effect.Effect<LaunchGrant>
): Effect.Effect<LaunchGrant> =>
  boundedWhileLive(() => granted).pipe(
    Effect.catchTag("Unanswered", (unanswered) =>
      Effect.logInfo(
        `[agent] ${instanceId}: the hub did not answer for this launch's credential within ${secondsOf(unanswered.after)} s; still waiting for the hub's credential`
      ).pipe(Effect.andThen(granted))
    )
  );

/** The words of an error a log line says, its name when it carries no message. */
const errorWords = (error: unknown): string =>
  error instanceof Error ? error.message || error.name : String(error);

/** A keeper's reading as one harness's custody reads it: the sessions whose children of that harness it holds alive. */
const custodyWord = (
  kind: KeeperHarnessKind,
  reading: KeeperReading
): KeeperWord =>
  reading.kind === "listed"
    ? {
        kind: "listed",
        alive: reading.procs.flatMap((proc) => {
          const id = parseProcId(proc.procId);
          return proc.alive && id.kind === kind ? [id.instanceId] : [];
        }),
      }
    : reading;

/** Every harness, told the machine's provider accounts changed ({@link Harness.accountsChanged}). */
const tellAccountsChanged = (): void => {
  for (const adapter of harnesses()) {
    adapter
      .accountsChanged()
      .catch((error: unknown) =>
        console.warn(
          `[accounts] ${harnessName(adapter.kind)} did not take the accounts' change: ${errorWords(error)}`
        )
      );
  }
};

/**
 * Called whenever this machine's provider accounts changed; the connection
 * fills it in, so the hub hears it and OpenCode takes it: with the home
 * stores' fingerprint when the caller has just read it, else read anew.
 */
let providerAccountsChanged: (homeStores?: string) => void =
  tellAccountsChanged;

/**
 * The providers an account can be for here, as each harness lists them,
 * each read on its own ({@link readPart}): one that could not be read is
 * left out and named in the log, and the hub keeps its last list. Read
 * together, OpenCode's server not answering (a machine whose agent does not
 * own it) left pi's providers out of every beat too.
 */
const machineProviders = async (): Promise<
  MachineProviderLists | undefined
> => {
  const [pi, opencode] = await Promise.all([
    readPart("pi's providers", piProviders),
    readPart("OpenCode's providers", async () => {
      const adapter = harness("opencode");
      return adapter ? await adapter.providerList() : [];
    }),
  ]);
  if (!(pi || opencode)) {
    return undefined;
  }
  return { ...(pi ? { pi } : {}), ...(opencode ? { opencode } : {}) };
};

/**
 * One part of what the machine reports, read on its own: what it read, or
 * undefined when it was not read (no answer in {@link MACHINE_PART_MS}, or a failure),
 * said once under the part's name. Undefined is never sent as an empty part:
 * the part is left out, the hub keeps its last copy, and it is read again
 * on the next beat. One part failing, or never answering, never keeps the
 * others from being sent.
 */
const readPart = async <T>(
  part: string,
  read: () => Promise<T>
): Promise<T | undefined> => {
  let answer: Bounded<T>;
  try {
    answer = await readWithin(MACHINE_PART_MS, () => read());
  } catch (error) {
    console.warn(`[agent] ${part} could not be read: ${errorWords(error)}`);
    return;
  }
  switch (answer.kind) {
    case "answered":
      return answer.value;
    case "unanswered":
      console.warn(
        `[agent] ${part} was not read within ${MACHINE_PART_MS / 1000} s; the hub keeps its last copy, and it is read again on the next beat`
      );
      return;
    default:
      unhandled("read", answer);
  }
};

/** Whether this process has said what its first Claude report found ({@link noteClaudeAuth}). */
let claudeAuthNoted = false;

/** Whether this process has sent a register yet ({@link firstRegisterSpawnedNothing}). */
let registeredOnce = false;

/**
 * Law `register-spawned-nothing` (core invariant.ts), at the register call
 * site: this process's first register is sent before any harness probe has
 * started (probe-count.ts), so a machine whose harness CLIs answer slowly
 * still reads online at once (ea944761a). Later registers (a reconnect, a
 * retry) follow the first connection's own probes, and are not its case.
 *
 * Born red, once: ea944761a^ (2d7526fae) with this check and the counter laid
 * on it, `cawco up` to a scratch hub on loopback exited 70 with "[law] Law
 * broken: register-spawned-nothing. An agent's first register is sent
 * before any harness probe has started. 2 harness probes had started before
 * this process's first register to ws://127.0.0.1:34561/ws." This tree, the
 * same run: "registered with ws://127.0.0.1:34561/ws", no law.
 */
const firstRegisterSpawnedNothing = (url: string): void => {
  if (registeredOnce) {
    return;
  }
  invariant(
    probesStarted() === 0,
    "register-spawned-nothing",
    () =>
      `${probesStarted()} harness probes had started before this process's first register to ${url}.`
  );
  registeredOnce = true;
};

/**
 * The machine's word on Claude, said once per process, from the first Claude
 * report that settles it: nothing while an account is signed in, else the
 * sentence pointing at Configure → Accounts. A report whose dirs gave no
 * answer settles nothing (`auth` absent), and the next one is read for it.
 * It used to be read before the agent started, which made the start wait on
 * `claude auth status` for every account.
 */
const noteClaudeAuth = (auth: AuthState | undefined): void => {
  if (claudeAuthNoted || auth === undefined) {
    return;
  }
  claudeAuthNoted = true;
  const note = claudeAuthNote(auth);
  if (note) {
    runSync(Effect.logWarning(note));
  }
};

/** A harness's report, read on its own ({@link readPart}). */
const readHarness = (
  adapter: Harness
): Promise<MachineHarnessReport | undefined> =>
  readPart(`the ${adapter.kind} harness's report`, () => adapter.detect());

/**
 * OpenCode's report and the providers it can sign in to are what it last
 * said of itself, kept in files (opencode.ts `OPENCODE_REPORTED_FILES`)
 * that a running server, a one-shot read or an account server's start
 * writes. Each file is looked at by its stat, as pi's are ({@link PI_FILE_LOOK_MS}),
 * and when one moves both are read again and sent on `socket`, the report
 * kept with `keep`. Answers the watch's stop.
 */
const watchOpencodeReport = (
  socket: WebSocket,
  machine: string,
  instances: () => string[],
  keep: (report: MachineHarnessReport) => void
): (() => void) => {
  const adapter = harness("opencode");
  if (!adapter) {
    return () => undefined;
  }
  const report = async (): Promise<void> => {
    const [read, providers] = await Promise.all([
      readHarness(adapter),
      machineProviders(),
    ]);
    if (read) {
      keep(read);
    }
    if ((read || providers) && socket.readyState === WebSocket.OPEN) {
      send(socket, {
        verb: "heartbeat",
        machineId: machine,
        payload: {
          at: Date.now(),
          instances: instances(),
          working: runningIds(),
          ...(read ? { harnesses: [read] } : {}),
          ...(providers ? { providers } : {}),
        } satisfies HeartbeatPayload,
      });
    }
  };
  // A burst of writes is read once, a second on.
  let soon: ReturnType<typeof setTimeout> | undefined;
  const reportSoon = (): void => {
    clearTimeout(soon);
    soon = setTimeout(() => {
      report().catch((error: unknown) =>
        console.warn(`[opencode] report failed: ${errorWords(error)}`)
      );
    }, 1000);
  };
  for (const file of OPENCODE_REPORTED_FILES) {
    watchFile(
      file,
      { interval: PI_FILE_LOOK_MS, persistent: false },
      reportSoon
    );
  }
  return () => {
    clearTimeout(soon);
    for (const file of OPENCODE_REPORTED_FILES) {
      unwatchFile(file, reportSoon);
    }
  };
};

/** The provider-account controls, each telling the machine's harnesses when the accounts moved. */
const registerProviderAccounts = (
  supervisor: SessionSupervisor,
  ports: AgentPorts
): void => {
  const changing =
    <T>(work: () => Promise<T>) =>
    async (): Promise<T> => {
      const result = await work();
      providerAccountsChanged();
      return result;
    };
  supervisor.declareControl(CONTROL_BEGIN_PROVIDER_LOGIN, beginProviderLogin);
  supervisor.declareControl(
    CONTROL_COMPLETE_PROVIDER_LOGIN,
    async (code, id, expected) => {
      const result = await completeProviderLogin(code, id, expected ?? null);
      if (result.state === "signed-in" || result.state === "mismatch") {
        providerAccountsChanged();
      }
      return result;
    },
    signinWaitLane
  );
  supervisor.declareControl(
    CONTROL_SET_PROVIDER_KEY,
    (id, provider, key, expected) =>
      changing(async () => {
        const result = await setProviderKey(
          id,
          provider,
          key,
          expected ?? null
        );
        // An OpenAI key runs Codex too: Codex keeps it in the account's
        // Codex home, where Codex is installed (codex-home.ts).
        if (result.state === "signed-in") {
          await keyCodexHome(id, provider, key);
        }
        return result;
      })()
  );
  supervisor.declareControl(CONTROL_BEGIN_CODEX_LOGIN, (id, here) =>
    beginCodexLogin(id, here)
  );
  // An Antigravity account's sign-in, into its agy home here
  // (harnesses/agy-signin.ts).
  supervisor.declareControl(CONTROL_BEGIN_AGY_LOGIN, beginAgyLogin);
  supervisor.declareControl(CONTROL_COMPLETE_AGY_LOGIN, (pasted, id) =>
    changing(() => completeAgyLogin(pasted, id))()
  );
  supervisor.declareControl(CONTROL_CONNECT_AGY, (id, record, key, expected) =>
    changing(() => connectAgy(id, record, key, expected ?? null))()
  );
  supervisor.declareControl(
    CONTROL_COMPLETE_CODEX_LOGIN,
    (id) => changing(() => completeCodexLogin(id))(),
    signinWaitLane
  );
  supervisor.declareControl(CONTROL_FORGET_CODEX_LOGIN, (id) =>
    changing(async () => {
      await forgetCodexLogin(id);
      return { forgotten: true };
    })()
  );
  supervisor.declareControl(CONTROL_FORGET_PROVIDER_ACCOUNT, (id) =>
    changing(async () => {
      await forgetProviderAccount(id, ports);
      return { forgotten: true };
    })()
  );
  supervisor.declareControl(
    CONTROL_READ_ACCOUNT_USAGE,
    async (id) => (await readAccountUsage(id, ports)) ?? null
  );
  supervisor.declareControl(CONTROL_READ_HOME_CREDENTIALS, () =>
    readHomeCredentials(ports)
  );
  supervisor.declareControl(
    CONTROL_JOIN_PROVIDER_ACCOUNT,
    (from, into, expected) =>
      changing(() => joinProviderAccount(from, into, expected, ports))()
  );
  supervisor.declareControl(
    CONTROL_MOVE_HOME_CREDENTIAL,
    (id, store, storeProvider, expected) =>
      changing(() =>
        moveHomeCredential(id, ports, store, storeProvider, expected)
      )()
  );
  supervisor.declareControl(CONTROL_LEND_ACCOUNT, (id) =>
    lendAccount(id, ports)
  );
  supervisor.declareControl(
    CONTROL_BORROW_ACCOUNT,
    (id, lender, lent, store, storeProvider, expected) =>
      changing(() =>
        borrowAccount(id, ports, lender, lent, store, storeProvider, expected)
      )()
  );
  supervisor.declareControl(
    CONTROL_ACCOUNT_LENT,
    (requestId, answer, accountId) =>
      accountLent(requestId, answer, accountId ?? undefined)
  );
};

class ConnectionLost extends Data.TaggedError("ConnectionLost")<{
  readonly url: string;
  readonly reason: string;
}> {}

/**
 * How often a daemon knocks while its hub is coming back from a restart, and
 * how many knocks it spends before deciding the outage is real.
 *
 * A deploy that reaches the hub's code restarts it, and a
 * restarted hub starts with an empty registry, which is the only place
 * `online` is read from: every machine reads offline until its daemon registers again. Measured
 * here, the hub is listening again 0.42–0.54s after systemd stops it (journal,
 * `Stopping` to `listening on`, 12 deploy restarts). The first attempt after a
 * connection ends always finds the port closed, and when the series started at
 * 1s the second attempt came 0.8–1.2s later (jittered), so every deploy showed
 * healthy machines as offline for another 0.3–0.8s of pure waiting after the
 * hub was already listening. A 50ms knock means the daemon is back within
 * 50ms of the hub. 40 knocks (2s) give a slow boot nearly four times the
 * slowest measured restart before the series backs off.
 */
const RESTART_KNOCK = Duration.millis(50);
const RESTART_KNOCKS = 40;
const RESTART_WINDOW_MS = Duration.toMillis(RESTART_KNOCK) * RESTART_KNOCKS;

/**
 * One retry series: a 50ms knock for 2s ({@link RESTART_KNOCK}), then 1s, 2s,
 * 4s … capped at 30s, all jittered so a fleet never retries in lockstep.
 *
 * A schedule carries its exponent in its own state, and that state lives for
 * exactly as long as the `Effect.retry` that stepped it. Because `attach` never
 * succeeds on its own — see {@link closed} — a single `retry` around it would be
 * ONE series for the whole life of the process: the exponent accumulates across
 * every outage the daemon ever survived, saturates past the cap within the
 * first few, and `Schedule.min` then hands back 30s forever. Measured in
 * production: the first reconnect after hours of healthy uptime cost 26–32s,
 * and every send and spawn aimed at this machine was refused with `machine <id>
 * is not connected` for the whole of it.
 *
 * {@link reconnecting} is what keeps this honest — it ends the series once a
 * connection has actually been healthy, so the next outage steps a schedule
 * that starts again at the knock.
 */
const reconnect = Schedule.concat(
  Schedule.spaced(RESTART_KNOCK).pipe(Schedule.upTo({ times: RESTART_KNOCKS })),
  Schedule.min([
    Schedule.exponential(Duration.seconds(1)),
    Schedule.spaced(Duration.seconds(30)),
  ])
).pipe(Schedule.jittered);

/**
 * How often a daemon backed off past this asks its hub's `/health` whether
 * it answers again, through every wait of the series longer than it.
 *
 * The backoff above spares a hub that is down or refusing this daemon; it
 * also kept a daemon away for up to 30 s after its hub came back from an
 * outage past the knock window (measured 2026-10-24 on a scratch fleet, its
 * hub down 65 s: the daemon registered 19–30 s after the hub answered). A
 * `/health` that did
 * not answer during a wait and then answers ends that wait at once; one that
 * answered from the start (a hub up, refusing or dropping this daemon's
 * socket) never does, so a flap still pays the whole backoff. A down hub
 * gets one refused connection a second. Ours: one second, the series' own
 * first step.
 */
const HUB_PROBE = Duration.seconds(1);

/**
 * How long a connection must stand before losing it counts as a fresh outage
 * rather than another failure in a failing series.
 *
 * Ours, because: nothing in the protocol declares a connection healthy — there
 * is no register ack — so the only evidence available is that the socket stayed
 * open. 60s is two heartbeats (HEARTBEAT_INTERVAL is 15s) plus room for the
 * register's harness and tool probes, which spawn processes and take real time;
 * a hub that was going to reject or drop this daemon has done it well inside
 * that. Below it we are looking at a genuine flap — a hub that is crash-looping
 * or a network that will not hold — and backing off is the right answer. Above
 * it the previous series has nothing left to say about the next outage.
 *
 * Effect 4's `Schedule` has no `resetAfter`/`resetWhen` (they are 3.x only, and
 * the 3.x copies in node_modules belong to other packages), so the reset is the
 * loop in {@link reconnecting} rather than a schedule combinator.
 */
const HEALTHY_CONNECTION = Duration.seconds(60);

/**
 * How many consecutive failures against the pinned URL, and how much wall
 * time they must span, before the daemon stops trusting that URL and re-runs
 * discovery instead of just retrying it — only for a daemon started with
 * `rediscover` (a hub `cawco up` discovered). A hub the operator named
 * (`--hub`, `CAWCO_HUB_URL`) is retried forever and never swapped.
 *
 * Both ours, chosen together: 5 failures is inside one retry series (past the
 * point where a flap is still plausibly transient) but comfortably short of
 * the count a genuine multi-minute network blip would rack up on its own — and
 * {@link HEALTHY_CONNECTION} is what keeps a hub restart from ever reaching
 * either number, since a restart's reconnect ends the series (and resets the
 * failure count with it) the moment it goes healthy. 2 minutes is there so a
 * burst of near-instant failures (a hub that is up but refusing connections,
 * failing in milliseconds) still has to *last*, not just *count*, before the
 * daemon concludes the URL itself is gone rather than the hub being briefly
 * unwell at it.
 */
const REDISCOVERY_FAILURE_COUNT = 5;
const REDISCOVERY_FAILURE_WINDOW = Duration.minutes(2);

/**
 * Connect, and keep connecting — forever, and with a backoff that means it.
 *
 * `session` is handed a `markLive` it calls at the moment the connection is
 * genuinely up (for the daemon: socket open and the register sent). It never
 * succeeds; it fails when the connection goes away.
 *
 * Each pass through the outer loop builds its own `Effect.retry`, and therefore
 * its own schedule state. A failure that arrives before the connection was ever
 * live, or less than `healthyAfter` after it went live, stays inside that retry
 * and pays the growing backoff. A failure after a healthy stretch ENDS the
 * series by succeeding, and the loop re-enters with a schedule that starts over
 * at the knock.
 *
 * The loop deliberately contains nothing but the connection: the supervisor and
 * the scanner are built by the caller, outside it, and stay built across every
 * reconnect.
 *
 * `rediscover`, when given, adds a side channel that composes with the above
 * rather than replacing any of it: a failure counter and its first-failure
 * timestamp live for the life of one series (the same lifetime `Schedule`'s
 * own backoff state has), incrementing on every failure regardless of how the
 * backoff or the healthy-check settle it. Once the counter and the span both
 * cross the configured threshold, `onTrigger` is awaited — inline, before the
 * schedule's next attempt — and then the counter resets so the next window
 * starts clean. A series that ends by going healthy gets a fresh counter the
 * same way it gets a fresh schedule, because {@link reconnecting} builds a new
 * `series` value (and therefore a new closure) every time {@link
 * Effect.forever} re-enters it.
 */
/** What threw, as the reconnect's line says it: its stack, else its words. */
const threw = (thrown: unknown): string =>
  thrown instanceof Error ? (thrown.stack ?? thrown.message) : String(thrown);

const reconnecting = <E extends { readonly reason: string }, R>(
  session: (markLive: () => void) => Effect.Effect<never, E | Rejected, R>,
  /** The failure a connection that threw ends in, said as `reason`. */
  failed: (reason: string) => E,
  options?: {
    readonly healthyAfter?: Duration.Duration;
    readonly schedule?: typeof reconnect;
    readonly now?: () => number;
    /** Whether the hub answers now ({@link HUB_PROBE}): a wait it did not answer through ends at its first answer. */
    readonly hubAnswers?: () => Effect.Effect<boolean>;
    readonly rediscover?: {
      readonly failureCount?: number;
      readonly window?: Duration.Duration;
      readonly onTrigger: () => Effect.Effect<void>;
    };
  }
) => {
  const healthyAfter = Duration.toMillis(
    options?.healthyAfter ?? HEALTHY_CONNECTION
  );
  const now = options?.now ?? (() => Date.now());
  const rediscover = options?.rediscover;
  const failureThreshold =
    rediscover?.failureCount ?? REDISCOVERY_FAILURE_COUNT;
  const failureWindow = Duration.toMillis(
    rediscover?.window ?? REDISCOVERY_FAILURE_WINDOW
  );

  const hubAnswers = options?.hubAnswers;
  /**
   * One wait of the series, `delay` long: waited here, asking the hub every
   * {@link HUB_PROBE} when it is longer than that, and ended at the hub's
   * first answer after one it did not give. Hands the retry no delay of its
   * own once it has waited.
   */
  const waitOut = (
    delay: Duration.Duration
  ): Effect.Effect<Duration.Duration> => {
    const ms = Duration.toMillis(delay);
    if (!hubAnswers || ms <= Duration.toMillis(HUB_PROBE)) {
      return Effect.succeed(delay);
    }
    return Effect.gen(function* () {
      const end = now() + ms;
      let missed = false;
      while (now() < end) {
        const answers = yield* hubAnswers();
        if (answers && missed) {
          yield* Effect.logInfo(
            "the hub answers again — reconnecting before the backoff ends"
          );
          return Duration.zero;
        }
        missed ||= !answers;
        yield* Effect.sleep(
          Duration.millis(
            Math.max(0, Math.min(Duration.toMillis(HUB_PROBE), end - now()))
          )
        );
      }
      return Duration.zero;
    });
  };

  const buildSeries = () => {
    // Series-scoped, not attempt-scoped: unlike `liveAt` below, this must
    // survive across the retries `Effect.retry` runs within one series, so it
    // lives in this closure rather than inside the `Effect.suspend` thunk that
    // `Effect.retry` re-invokes on every attempt.
    let failures = 0;
    let firstFailureAt: number | undefined;
    // The last reason this series logged, and when. A hub restart fails the
    // knock about ten times inside half a second; one line per reason says
    // as much, and a reason repeated after a knock window has passed (a real
    // outage backing off) is logged again, as every attempt used to be.
    let said: { at: number; reason: string } | undefined;

    return Effect.suspend(() => {
      // Per-pass, and read only after the failure that ends the pass — nothing
      // else can observe it, so a plain binding is the whole of the state.
      let liveAt: number | undefined;
      return session(() => {
        liveAt = now();
      }).pipe(
        // A throw while a connection is set up or runs (a defect: a system
        // call refused, a bug) ends that connection, never the loop: it is
        // said with what threw, and the series reconnects as from any
        // failure. Retried only as failures are, a defect ended the loop and
        // left the agent running with no hub link and nothing more said (run
        // A, 2026-10-15, after an EMFILE from a file watch).
        // A promise of its own that rejected ends it the same way.
        Effect.catchIf(
          (error): error is Rejected => error instanceof Rejected,
          ({ cause }) =>
            Effect.fail(failed(`the hub connection threw: ${threw(cause)}`))
        ),
        Effect.catchDefect((defect) =>
          Effect.fail(failed(`the hub connection threw: ${threw(defect)}`))
        ),
        Effect.tapError((error) => {
          const at = now();
          if (
            said?.reason === error.reason &&
            at - said.at <= RESTART_WINDOW_MS
          ) {
            return Effect.void;
          }
          said = { at, reason: error.reason };
          return Effect.logWarning(`${error.reason} — reconnecting`);
        }),
        Effect.tapError(() => {
          if (!rediscover) {
            return Effect.void;
          }
          const at = now();
          failures += 1;
          firstFailureAt ??= at;
          if (
            failures < failureThreshold ||
            at - firstFailureAt < failureWindow
          ) {
            return Effect.void;
          }
          failures = 0;
          firstFailureAt = undefined;
          return rediscover.onTrigger();
        }),
        Effect.catch((error: E) =>
          liveAt !== undefined && now() - liveAt >= healthyAfter
            ? Effect.void
            : Effect.fail(error)
        )
      );
    }).pipe(
      Effect.retry(
        (options?.schedule ?? reconnect).pipe(
          Schedule.modifyDelay(({ duration }) => waitOut(duration))
        )
      )
    );
  };
  return Effect.forever(Effect.suspend(buildSeries));
};

const closeReason = (event: CloseEvent): string =>
  event.reason || `close code ${event.code}`;

/**
 * The connections the hub said it holds until the person admits this
 * machine, or its SSH add proves its key (hub hub-auth.ts `hold`): they end
 * by the hub's close, or by this agent's once it is admitted.
 */
const heldSockets = new WeakSet<WebSocket>();

/**
 * The one way anything leaves for the hub: no session credential does
 * ({@link outbound}), and nothing holds this loop. The hub's server offers
 * permessage-deflate to every socket, so this client deflates each `send()`
 * synchronously, ~15 ms per MB: a 45 MB transcript reply held the loop for
 * ~0.7 s, with every keeper dial, heartbeat and timer behind it. Through the
 * socket's line (`@cawco/core/wire`) a long message goes as parts, one per
 * turn of the loop, in order, never dropped.
 */
const send = (socket: WebSocket, envelope: MachineSend): void => {
  // A connection the hub holds (`admission` `waiting`) carries a register and
  // nothing else: every other frame on it the hub refuses ("register first").
  if (heldSockets.has(socket) && envelope.verb !== "register") {
    return;
  }
  const line = clientLine(socket);
  for (const message of outbound(envelope)) {
    line.sendPieces(message.pieces, message.chars, envelope);
  }
};

/**
 * The hub connection the agent's own frames leave on ({@link AgentPorts}):
 * the latest `attach` opened. With none open (before the first, or one that
 * closed) a frame is dropped.
 */
class HubLine {
  #open: { machine: string; socket: WebSocket } | undefined;

  /** A connection opened, of `machine`: frames leave on it from here. */
  use(socket: WebSocket, machine: string): void {
    this.#open = { socket, machine };
  }

  send(envelope: MachineSend): void {
    if (this.#open?.socket.readyState !== WebSocket.OPEN) {
      return;
    }
    send(this.#open.socket, {
      ...envelope,
      machineId: envelope.machineId || this.#open.machine,
    });
  }
}

/** The hub's first frame on a connection: what its register proves this machine's key against. */
interface Challenge {
  hubId: string;
  nonce: string;
}

/** A frame off the socket as the hub's challenge, or undefined for any other. */
const challengeIn = (data: unknown): Challenge | undefined => {
  let frame: unknown;
  try {
    frame = JSON.parse(String(data));
  } catch {
    return;
  }
  const read = readMachineInbound(frame);
  return read.ok &&
    read.envelope.verb === "admission" &&
    read.envelope.payload.kind === "challenge"
    ? { nonce: read.envelope.payload.nonce, hubId: read.envelope.payload.hubId }
    : undefined;
};

/**
 * Succeeds with an open socket and the hub's challenge, its first frame;
 * fails if the socket closes, or is not answered, before both. The listener
 * goes on as the socket is made: the challenge can arrive before anything
 * else here would listen for it.
 */
const open = (url: string) =>
  Effect.suspend(() => {
    // Says this agent reads parts; without it the hub sends whole messages,
    // as to an agent on the build before (`WIRE_PARTS_PARAM`).
    const socket = new WebSocket(announcingParts(url));
    let opened = false;
    let challenge: Challenge | undefined;
    const onMessage = (event: MessageEvent) => {
      challenge ??= challengeIn(event.data);
    };
    // On as the socket is made, so a challenge before the wait is kept.
    socket.addEventListener("message", onMessage);
    const challenged = Effect.callback<Challenge, ConnectionLost>((resume) => {
      const settle = () => {
        socket.removeEventListener("open", onOpen);
        socket.removeEventListener("close", onClose);
        socket.removeEventListener("message", onReady);
        socket.removeEventListener("message", onMessage);
      };
      const ready = () => {
        if (opened && challenge) {
          settle();
          resume(Effect.succeed(challenge));
        }
      };
      const onOpen = () => {
        opened = true;
        ready();
      };
      const onReady = () => ready();
      const onClose = (event: CloseEvent) => {
        settle();
        resume(
          Effect.fail(new ConnectionLost({ url, reason: closeReason(event) }))
        );
      };
      socket.addEventListener("open", onOpen, { once: true });
      socket.addEventListener("close", onClose, { once: true });
      socket.addEventListener("message", onReady);
      ready();
      return Effect.sync(settle);
    });
    // A dial the far end accepted but never answers (a hub whose loop is
    // wedged, a middlebox holding the connection, another process on the
    // hub's port) fires neither `open` nor `close`: a link that says nothing
    // for the quiet spell is dead, from its first frame on, as it is after
    // (two unanswered pings), and the reconnect below runs.
    return boundedRead(QUIET_MS, challenged).pipe(
      Effect.map((read) => ({ socket, challenge: read })),
      Effect.catchTag("Unanswered", () =>
        Effect.fail(
          new ConnectionLost({
            url,
            reason: opened
              ? `the hub sent no challenge within ${secondsOf(QUIET_MS)} s of the connection`
              : `the hub did not answer the connection within ${secondsOf(QUIET_MS)} s`,
          })
        )
      ),
      // Unanswered or interrupted, the socket goes; closed, it has gone.
      Effect.onExit((exit) =>
        Exit.isSuccess(exit) ? Effect.void : Effect.sync(() => socket.close())
      )
    );
  });

/**
 * The key this machine held when the person refused it (`key` undefined: it
 * held none), from that refusal until it holds another: its connections
 * wait for one rather than knock again ({@link awaitNewKey}).
 */
let refusedWith: { key: string | undefined } | undefined;

/** How often a refused machine reads its key file for a new key. Our choice. */
const NEW_KEY_POLL_MS = 5000;

/**
 * After the person refused this machine, its next connection waits until
 * it holds a key other than the one it was refused with: one an SSH add of
 * it from the hub's dashboard writes (hub ssh-tunnels.ts `admit`). A new
 * install restarts the agent, which starts unrefused. The hub refuses a
 * refused machine's register by itself too (hub-auth.ts `refusals`); this
 * is the machine's side, so it stops knocking at all.
 */
const awaitNewKey = Effect.gen(function* () {
  const refused = refusedWith;
  if (!refused) {
    return false;
  }
  // Read now and every NEW_KEY_POLL_MS after, until the key is another.
  yield* lookUntil(
    {
      every: NEW_KEY_POLL_MS,
      until: (key: string | undefined) => key !== refused.key,
    },
    Effect.sync(readMachineKey)
  );
  refusedWith = undefined;
  return true;
});

/**
 * The register's answer to the hub's challenge: `HMAC(machineKey, nonce ‖
 * hubId ‖ machineId)` (core machine-key.ts), when the person admitted this
 * machine; nothing before then. The key itself never leaves the machine.
 */
const keyProof = (
  challenge: Challenge,
  machine: string
): { proof?: string } => {
  const key = readMachineKey();
  return key
    ? { proof: socketProof(key, challenge.nonce, challenge.hubId, machine) }
    : {};
};

const connection = (url: string) =>
  Effect.acquireRelease(open(url), ({ socket }) =>
    Effect.sync(() => socket.close())
  );

/** Never succeeds — it fails when the hub goes away, which is what drives the retry. */
const closed = (socket: WebSocket, url: string) =>
  Effect.callback<never, ConnectionLost>((resume) => {
    // The state is read before the event is waited for, because between `open`
    // dropping its own close listener and this one going on, `attach` registers:
    // it reads custody from the keepers and the catalogs from disk, which takes
    // real time. A hub that goes away inside that window fires `close` at nobody
    // — and a listener added afterwards waits for an event that has already
    // been and gone. That wait is silent and permanent: `send` on a dead socket
    // throws nothing, so the register is logged as if it landed, no
    // `ConnectionLost` is ever raised, and the retry below never gets its turn.
    // The daemon keeps its sessions and looks healthy while the hub stops
    // hearing from it altogether.
    if (
      socket.readyState === WebSocket.CLOSING ||
      socket.readyState === WebSocket.CLOSED
    ) {
      resume(
        Effect.fail(
          new ConnectionLost({ url, reason: "closed while registering" })
        )
      );
      return;
    }
    const onClose = (event: CloseEvent) =>
      resume(
        Effect.fail(new ConnectionLost({ url, reason: closeReason(event) }))
      );
    socket.addEventListener("close", onClose, { once: true });
    return Effect.sync(() => socket.removeEventListener("close", onClose));
  });

/** A start held for the register's ack, its harness one whose keeper may hold it ({@link adoptable}). */
type HeldSpawn = MachineInbound<"spawn"> & { payload: NamedSpawn };

/**
 * A hub restore this daemon could take custody of instead of re-spawning.
 *
 * Claude and pi adopt sessiond-held processes (see `session.ts`'s `reattach`); a spawn that
 * has to clone a repository or cut a worktree first is not a session that
 * already exists to be adopted — both go straight to the supervisor.
 */
const adoptable = (payload: SpawnPayload): payload is NamedSpawn =>
  payload.instanceId.length > 0 &&
  payload.cwd.length > 0 &&
  KEEPER_HARNESSES.some((kind) => kind === payload.harness) &&
  payload.bootstrap === undefined &&
  payload.scratch === undefined;

/** A live child of a keeper's, by the connection to that keeper. */
interface HeldChild {
  client: SessiondClient;
  procId: string;
}

/**
 * `held` without the processes of the starts this agent's last process was
 * cut in (request-record.ts `cutStarts`), which are ended: taken back, one
 * failed its session for the credential it never got. The hub sends such a
 * start again, and it makes its process anew.
 */
const withoutCutStarts = async (held: HeldChild[]): Promise<HeldChild[]> => {
  const cut = cutStarts();
  if (cut.size === 0) {
    return held;
  }
  const left = await Promise.all(
    held.map(async (child) => {
      const { client, procId } = child;
      const instanceId = sessionOfProc(procId)?.instanceId;
      if (instanceId === undefined || !cut.has(instanceId)) {
        return [child];
      }
      runSync(
        Effect.logInfo(
          `${procId}: its start was cut before it was made whole; ended, for the start to go again`
        )
      );
      await client.signal(procId, "SIGKILL");
      cutStartOver(instanceId);
      return [];
    })
  );
  return left.flat();
};

/**
 * What the register says about this machine's sessions: what every keeper is
 * still holding, the current one and any retiring one. Every keeper that
 * runs must answer, or what it holds would be read as nothing (keepers.ts
 * `withKeepers`). Where none runs, nothing is held, and the next start
 * brings one up (sessiond-client.ts `ensureSessiond`). Until 2026-12-26 that
 * read as a keeper that does not answer, and where only a start brings one
 * up, the start waited for the keeper that waited for a start.
 */
const readCustody = async (
  stopSequence = 0,
  pending: string[] = []
): Promise<SessionCustody> => {
  const readStartedAt = Date.now();
  try {
    return await withKeepers(async (keepers) => {
      const live = keepers.flatMap(({ client }) =>
        client.procs
          .filter((proc) => proc.alive)
          .map(({ procId }) => ({ client, procId }))
      );
      const held = await withoutCutStarts(live);
      return {
        state: "available" as const,
        readStartedAt,
        stopSequence,
        pending,
        instances: [
          ...new Set(
            held.flatMap((proc) => {
              const session = sessionOfProc(proc.procId);
              return session ? [session.instanceId] : [];
            })
          ),
        ],
        // A server a keeper holds, or one of this agent's that runs on with
        // its keeper gone: either holds its sessions' turns.
        opencode:
          held.some(
            (proc) => parseProcId(proc.procId).kind === "opencode-server"
          ) ||
          (
            await Promise.all(
              harnesses()
                .filter(isServerHarness)
                .map((adapter) => adapter.custody.serversRunning())
            )
          ).includes(true),
      };
    });
  } catch (error) {
    runSync(Effect.logWarning(`session custody unavailable: ${String(error)}`));
    return { state: "unavailable", error: String(error) };
  }
};

/**
 * Every register, once the sessions it took custody of are attached: when
 * the hub is another process than the one this machine last registered with
 * (its `hubEpoch`, kept on disk so a restarted agent still knows), the hub
 * restarted, and each harness makes again the connections to it that do not
 * come back by themselves ({@link Harness.hubRestarted}).
 */
const reconnectAfterHubRestart = async (
  url: string,
  ack: RegisterAckPayload
): Promise<void> => {
  const epoch = ack.hubEpoch;
  const file = join(
    dirname(machineEndpoint()),
    `hub-epoch-${new URL(url).host.replaceAll(":", "_")}`
  );
  const last = await readFile(file, "utf8").catch(() => undefined);
  if (last === epoch) {
    return;
  }
  // No record is a hub this machine has not seen since this was kept: it
  // reconnects too; with no live session that is nothing.
  await writeStateFile(file, epoch);
  await Promise.all(
    harnesses().map((adapter) =>
      adapter
        .hubRestarted()
        .catch((error: unknown) =>
          runSync(
            Effect.logWarning(
              `${adapter.kind}: reconnecting to the restarted hub failed: ${String(error)}`
            )
          )
        )
    )
  );
};

/**
 * The register's sessions: custody, and the catalogs read from disk. Never a
 * harness's server catalog, whose read starts the server (a cold OpenCode
 * kept a first register waiting 72s); that one follows on a beat
 * ({@link reportServedCatalog}). Custody is read first all the same, so an
 * OpenCode server that beat starts is never taken for one that survived.
 */
const readSessions = async (supervisor: SessionSupervisor) => {
  const custody = await readCustody();
  const catalog = await supervisor.resumableSessions("disk");
  return { custody, catalog };
};

/**
 * The catalogs a harness's server answers, read once a connection has
 * registered, and their dates sent on a beat of their own. A read that fails
 * is logged and sends nothing: the hub judges no row by this catalog.
 */
const reportServedCatalog = async (
  socket: WebSocket,
  machine: string,
  supervisor: SessionSupervisor
): Promise<void> => {
  const catalog = await supervisor.resumableSessions("server");
  if (!catalog || socket.readyState !== WebSocket.OPEN) {
    return;
  }
  send(socket, {
    verb: "heartbeat",
    machineId: machine,
    payload: {
      at: Date.now(),
      instances: supervisor.instanceIds,
      working: runningIds(),
      resumableAt: Object.fromEntries(
        catalog.map((entry) => [entry.sessionId, entry.lastModified])
      ),
    } satisfies HeartbeatPayload,
  });
};

/**
 * The sessions half of the register, read when an attempt starts rather than
 * after its socket opens, and shared by every attempt inside one knock window.
 *
 * The catalog is the slow part of a register: listing 757 claude conversations
 * took 315–380ms here, and the register cannot go out without it. Read after
 * the socket opened, it was the last thing keeping a healthy machine offline
 * after a hub restart (0.39–0.41s in restart runs against a local hub). Started
 * when the attempt starts, it runs while the hub is still booting. The knocks
 * after it reuse that one read instead of starting their own, so it is at most
 * one knock window (2s) old when a register carries it. The register used to
 * wait about that long on the harness probes after this same read, so it is no
 * staler than it was.
 */
const sessionsReader = (supervisor: SessionSupervisor) => {
  let latest: { at: number; read: ReturnType<typeof readSessions> } | undefined;
  return () => {
    const now = Date.now();
    if (!latest || now - latest.at > RESTART_WINDOW_MS) {
      latest = { at: now, read: readSessions(supervisor) };
    }
    return latest.read;
  };
};

const attach = (
  scanner: UsageScans,
  supervisor: SessionSupervisor,
  /** The updater, told of each register ({@link BinaryUpdater.hubRegistered}). */
  updater: BinaryUpdater,
  identity: MachineIdentity,
  url: string,
  sessions: () => ReturnType<typeof readSessions>,
  /** What launches ask the hub as they start; this connection carries them once registered. */
  launchAsks: LaunchAsks,
  /** What the agent sends through, and the line its frames leave on: this connection from here. */
  ports: AgentPorts,
  hubLine: HubLine,
  /**
   * Called once the socket is open and the register has gone out — the moment
   * this connection counts as up. {@link reconnecting} reads it to tell a
   * healthy connection that later died from one that never stood at all; a hub
   * that vanishes while the register is read never marks it, and so is
   * correctly treated as a flap.
   */
  markLive: () => void = () => {
    // no-op: the caller only wants the promotion when it cares to observe it
  }
) =>
  Effect.gen(function* () {
    // Started before the socket, so it runs while the hub is still booting:
    // see {@link sessionsReader}.
    if (yield* awaitNewKey) {
      yield* Effect.logInfo(
        "[admission] this machine holds a new key: connecting again"
      );
    }
    const reading = sessions();
    const { socket, challenge } = yield* connection(url);
    // Every frame from here on is kept until the socket's line reads them
    // (below): the hub answers the register within milliseconds, and its
    // answer to a register it holds (`admission` `waiting`) came while this
    // connection was still setting up, with nothing listening. Dropped, the
    // agent never knew it waited, heartbeated into "register first" refusals,
    // and on Admit wrote its key and stayed on the held socket (cloud-runner,
    // nightly 4839).
    const early: string[] = [];
    const keepEarly = (event: MessageEvent): void => {
      early.push(String(event.data));
    };
    socket.addEventListener("message", keepEarly);
    // The hub this socket reached, by its own word: what this machine's HTTP
    // proofs name (hub-proof.ts).
    setConnectedHub(challenge.hubId);
    yield* recordJoinedHub(url, challenge.hubId);
    // This process holds the machine's hub link: it is the machine's agent
    // (machine-agent.ts).
    holdHubLink();
    supervisor.resetStopSequence();
    process.env[CAWCO_ENV.hubUrl] = url;
    const { catalog } = yield* fromPromise(() => reading);
    // Catalog reads may be cached across reconnects; process absence may not.
    const custody = yield* fromPromise(() =>
      readCustody(supervisor.stopSequence, supervisor.custodyInstanceIds)
    );
    const build = yield* fromPromise(() => buildInfo());
    const machineAgent = yield* fromPromise(isMachineAgent);
    // The id this machine registered as with this hub last, when it was
    // another: the hub moves what it held for it to this one.
    const registeredAs = (yield* fromPromise(() => readConfig()))?.registeredAs;
    const formerMachineId =
      registeredAs?.hubId === challenge.hubId &&
      registeredAs.machineId !== identity.machineId
        ? registeredAs.machineId
        : undefined;
    // What it holds of the fleet, read back from disk before it says so.
    yield* fromPromise(() => supervisor.fleet.fleetLoaded());
    const registerPayload = (
      snapshot: Awaited<ReturnType<typeof readSessions>>
    ): RegisterPayload => ({
      ...identity,
      ...keyProof(challenge, identity.machineId),
      ...(formerMachineId ? { formerMachineId } : {}),
      ...(machineAgent ? { accountStores: accountStoreIds() } : {}),
      ...(supervisor.fleet.fleetHeld()
        ? { fleetHeld: supervisor.fleet.fleetHeld() }
        : {}),
      sessionAddresses: supervisor.sessionAddresses,
      turnsLeftOpen: turnsLeftOpen(),
      instances: supervisor.instanceIds,
      previews: servingPreviews(),
      relaysHubPreviews: true,
      custody: snapshot.custody,
      harnessKinds: harnesses().map((adapter) => adapter.kind),
      credentialHashes: storedHashes(),
      ...(snapshot.catalog
        ? {
            resumable: snapshot.catalog.map((entry) => entry.sessionId),
            resumableAt: Object.fromEntries(
              snapshot.catalog.map((entry) => [
                entry.sessionId,
                entry.lastModified,
              ])
            ),
          }
        : {}),
      build,
      ...(latestBinaryUpdate() ? { binaryUpdate: latestBinaryUpdate() } : {}),
    });
    let payload = registerPayload({ custody, catalog });
    /**
     * This connection's half of the handover (core handover.ts): its link,
     * and the custody its register hands back. The connection only turns its
     * socket, its keepers' words and its timers into the reducer's events,
     * and runs what comes back.
     */
    let handover: HandoverState = initialHandover();
    const agentStep = (event: HandoverEvent): HandoverCommand[] => {
      const stepped = handoverStep(handover, event);
      handover = stepped.state;
      return stepped.commands;
    };
    // NO BUSY ANSWER BEFORE CUSTODY HAS SAID. From the register until the
    // sessions this connection takes custody of have each said whether their
    // turn is running (`takeCustody` below), a busy question waits: before
    // then an empty busy set means nothing has been read yet, and a restarted
    // agent read `0` for 23 s while two sessions worked (2026-10-01). Let go
    // when custody is handed over, or when the connection ends without it.
    let custodyEpoch = supervisor.beginCustody(
      payload.custody.state === "available" ? payload.custody.instances : []
    );
    let recoveryController: AbortController | undefined;
    /**
     * The wait for a register's ack, or a lapsed register's pause: one at a
     * time, in the connection's scope, so its end interrupts it; the ack
     * interrupts it too ({@link endRegistrationWait}).
     */
    const registrationWait = yield* FiberHandle.make<void>();
    const waitForRegistration = yield* FiberHandle.runtime(registrationWait)();
    const endRegistrationWait = (): void => {
      runFork(FiberHandle.clear(registrationWait));
    };
    /** The register goes out, and its ack is waited for {@link REGISTER_ACK_MS}. */
    const sendRegister = (): void => {
      send(socket, {
        verb: "register",
        machineId: identity.machineId,
        payload,
      });
      waitForRegistration(
        Effect.sleep(REGISTER_ACK_MS).pipe(
          Effect.andThen(
            Effect.sync(() => obeyLink(agentStep({ kind: "register-expired" })))
          )
        )
      );
    };
    /**
     * What the handover decides of a register past its first (core
     * handover.ts `register-expired`, `register-due`): one whose ack did not
     * come lapses, failing the custody that waited on it, and after its pause
     * what the agent holds is read fresh and the step says whether it goes
     * again. No register leaves this connection but by a step's command.
     */
    const obeyLink = (commands: HandoverCommand[]): void => {
      for (const command of commands) {
        if (command.kind === "register-lapsed") {
          supervisor.failCustody(
            custodyEpoch,
            new Error(
              `Registration did not provide a custody decision within ${REGISTER_ACK_MS / 1000} seconds`
            )
          );
          waitForRegistration(
            Effect.sleep(command.retryIn).pipe(
              Effect.andThen(fromPromise(() => readSessions(supervisor))),
              Effect.andThen((snapshot) =>
                Effect.sync(() => {
                  payload = registerPayload(snapshot);
                  obeyLink(agentStep({ kind: "register-due" }));
                })
              ),
              Effect.catch((error) =>
                Effect.logWarning(
                  "a lapsed register's sessions could not be read again",
                  error.cause
                )
              )
            )
          );
        } else if (command.kind === "register") {
          custodyEpoch = supervisor.beginCustody(
            payload.custody.state === "available"
              ? payload.custody.instances
              : []
          );
          sendRegister();
        }
      }
    };
    /** This connection's way to ask the hub what a launch runs on, once it has registered. */
    const askHub = (envelope: MachineSend): void => {
      if (socket.readyState === WebSocket.OPEN) {
        send(socket, envelope);
      }
    };
    socket.addEventListener(
      "close",
      () => {
        launchAsks.disconnected(askHub);
        hubDropped();
        // Frames wait in the outbox for the next register.
        supervisor.linkDown();
        supervisor.resetStopSequence();
        endRegistrationWait();
        // A new epoch first, so the aborted attempt's failure is for an epoch
        // that has ended and says nothing.
        supervisor.loseCustody();
        recoveryController?.abort(new Error("Custody connection was lost."));
        agentStep({ kind: "link-lost" });
        runSync(
          Effect.logInfo(
            "hub connection lost: custody is recovered on the next register"
          )
        );
      },
      { once: true }
    );

    // What the machine can do goes out once its probes finish, on a beat of
    // its own, and not inside the register (below, the link's first command).
    // The probes spawn processes (claude's starts a real Claude Code to ask
    // for the account), and a register that waited for them kept this machine
    // out of the hub's registry, and so reading offline, for most of the
    // 2.7–3.2s the journal showed between `Connection ended` and `registered
    // with` on every hub restart. Nothing up to the register starts one.
    let reportedHarnesses: MachineHarnessReport[] = [];
    /** Whether this connection's harnesses have been read once ({@link supervisor.reannounce}). */
    let announced = false;
    let lastPiCheck = Date.now();
    const pi = harness("pi");
    let reportedProviderAccounts = machineProviderAccountReports();
    let reportedCodexAccounts = codexSignedInAccounts();
    /** The fingerprint of pi's and OpenCode's own stores this connection last sent; undefined until one is read. */
    let reportedHomeStores: string | undefined;
    /** `part` sent on a beat of its own when the link is open; the hub keeps what it leaves out. */
    const beat = (part: Partial<HeartbeatPayload>): void => {
      if (socket.readyState === WebSocket.OPEN) {
        send(socket, {
          verb: "heartbeat",
          machineId: identity.machineId,
          payload: {
            at: Date.now(),
            instances: supervisor.instanceIds,
            working: runningIds(),
            ...part,
          } satisfies HeartbeatPayload,
        });
      }
    };
    /** `report` in place of the one of its harness this connection last read, or beside the others. */
    const keepReport = (report: MachineHarnessReport): void => {
      // A machine with no Claude Code has its sentence in the report's
      // `authReason`, not the one about its accounts' sign-ins.
      if (traitsOf(report.harness).accountDir && report.installed) {
        noteClaudeAuth(report.auth);
      }
      reportedHarnesses = [
        ...reportedHarnesses.filter((one) => one.harness !== report.harness),
        report,
      ];
    };
    /**
     * pi's report read again and sent: its catalog and its resolution of
     * `default` and bare ids follow the machine's accounts and pi's own
     * settings, models and sign-ins, so placement reads them as they are.
     */
    const reportPi = async (): Promise<void> => {
      if (!pi) {
        return;
      }
      lastPiCheck = Date.now();
      keepReport(await pi.detect());
      beat({ harnesses: reportedHarnesses });
    };
    // A burst of changes (a write and its rename) is read once, a second on.
    let piSoon: ReturnType<typeof setTimeout> | undefined;
    const reportPiSoon = (): void => {
      clearTimeout(piSoon);
      piSoon = setTimeout(() => {
        reportPi().catch((error: unknown) =>
          console.warn(
            `[pi] report failed: ${error instanceof Error ? error.message : String(error)}`
          )
        );
      }, 1000);
    };
    // pi's three files, each looked at by its stat every PI_FILE_LOOK_MS, not
    // its dir watched: on macOS a dir's watch is an FSEvents stream over the
    // whole tree, and pi's `sessions/` under it is written on every turn,
    // each write queued by fseventsd for this agent. A look sees each file
    // made, rewritten in place (pi's own `writeFileSync`, auth-storage.js and
    // settings-manager.js), replaced by an editor's rename or deleted, and
    // holds no FSEvents stream and no inotify watch (so no EMFILE either).
    const piFiles = ["settings.json", "models.json", "auth.json"].map((name) =>
      join(getAgentDir(), name)
    );
    for (const file of piFiles) {
      watchFile(
        file,
        { interval: PI_FILE_LOOK_MS, persistent: false },
        reportPiSoon
      );
    }
    // OpenCode's report and its providers, sent again whenever what its
    // servers last said of themselves moves (`watchOpencodeReport`).
    const stopOpencodeWatch = watchOpencodeReport(
      socket,
      identity.machineId,
      () => supervisor.instanceIds,
      keepReport
    );
    // The machine's capabilities read again and sent; what it can hold of a
    // delegate's workspace is logged where that has changed.
    const reportCapabilities = (): void => {
      readPart("the machine's capabilities", probeMachineCapabilities)
        .then((machineCapabilities) => {
          if (!machineCapabilities) {
            return;
          }
          const workspace = machineCapabilities.items.find(
            (item) => item.id === "workspace"
          );
          if (workspace) {
            sayWorkspaceNeeds(workspace);
          }
          beat({ machineCapabilities });
        })
        .catch(() => undefined);
    };
    // The machine's network changed (an interface's address came or went):
    // its capabilities read again, so the public address its router maps it
    // to (STUN, browser/relay-reach.ts) follows the network it is on, and a
    // live stream relay here tells its own addresses again (its reach).
    const interfacesNow = (): string =>
      Object.values(networkInterfaces())
        .flatMap((addresses) => addresses ?? [])
        .map((one) => one.address)
        .sort()
        .join(",");
    // On the same beat, what a workspace lacks here (workspace-needs.ts): a
    // tool the person installs, or takes away, reaches the machine's row
    // within a beat, not at the next reconnect.
    const needsNow = (): string =>
      (workspaceNeeds().missing ?? []).map((tool) => tool.command).join(",");
    let network = interfacesNow();
    let needs = needsNow();
    const networkWatch = setInterval(() => {
      const now = interfacesNow();
      const lacking = needsNow();
      if (now === network && lacking === needs) {
        return;
      }
      const moved = now !== network;
      network = now;
      needs = lacking;
      if (moved) {
        relayReachChanged(ports).catch((error: unknown) =>
          console.warn(
            `[relay] its addresses were not told again: ${error instanceof Error ? error.message : String(error)}`
          )
        );
      }
      reportCapabilities();
    }, NETWORK_CHECK_MS);
    yield* Effect.addFinalizer(() =>
      Effect.sync(() => {
        clearTimeout(piSoon);
        for (const file of piFiles) {
          unwatchFile(file, reportPiSoon);
        }
        stopOpencodeWatch();
        clearInterval(networkWatch);
      })
    );
    // Each part goes on its own beat as soon as it is read (`readPart`), so
    // no part waits on another: Claude's sign-ins reach the hub when Claude's
    // report is read, whatever OpenCode's server or the tool probes are
    // doing. A part that could not be read, or was not read in time, is left
    // out, and the hub keeps what it last read of it: a harness left out of
    // `harnesses` keeps its last report there (`mergeAgentHarnesses`),
    // absent `tools` merge nothing, and a harness absent from `providers`
    // leaves its last list (`machineProviders`).
    supervisor.reannounce = () => {
      detach(
        (async () => {
          reportedProviderAccounts = machineProviderAccountReports();
          reportedCodexAccounts = codexSignedInAccounts();
          reportedHomeStores = (await homeStoresStamp()) ?? reportedHomeStores;
          beat({
            ...(latestBinaryUpdate()
              ? { binaryUpdate: latestBinaryUpdate() }
              : {}),
            providerAccounts: reportedProviderAccounts,
            codexAccounts: reportedCodexAccounts,
            ...(reportedHomeStores ? { homeStores: reportedHomeStores } : {}),
          });
          await Promise.all([
            ...harnesses().map(async (adapter) => {
              const report = await readHarness(adapter);
              if (report) {
                keepReport(report);
                beat({ harnesses: [report] });
              }
            }),
            (async () => {
              const machineCapabilities = await readPart(
                "the machine's capabilities",
                probeMachineCapabilities
              );
              if (machineCapabilities) {
                beat({ machineCapabilities });
              }
            })(),
            (async () => {
              const tools = await readPart("tools", probeTools);
              if (tools) {
                beat({ tools });
              }
            })(),
            (async () => {
              const providers = await machineProviders();
              if (providers) {
                beat({ providers });
              }
            })(),
          ]);
          // Every part answered or ran out: the cadence below reads again what is missing.
          announced = true;
        })().catch((error: unknown) =>
          console.warn(
            `[agent] the machine's report could not be sent: ${errorWords(error)}`
          )
        ),
        "work"
      );
    };
    // An account signed in, keyed, moved in or forgotten here: the hub hears
    // it on the next beat, and each account's OpenCode server is squared with
    // its credential.
    providerAccountsChanged = (homeStores?: string) => {
      reportedProviderAccounts = machineProviderAccountReports();
      reportedCodexAccounts = codexSignedInAccounts();
      reportedHomeStores = homeStores ?? reportedHomeStores;
      beat({
        providerAccounts: reportedProviderAccounts,
        codexAccounts: reportedCodexAccounts,
        ...(reportedHomeStores ? { homeStores: reportedHomeStores } : {}),
      });
      tellAccountsChanged();
      reportPiSoon();
      if (homeStores === undefined) {
        // The stores read again, off the loop: the next beat carries it.
        homeStoresStamp()
          .then((stamp) => {
            reportedHomeStores = stamp ?? reportedHomeStores;
          })
          .catch(() => undefined);
      }
    };
    // An install this agent ran, or a harness finding its binary at another
    // version than it last did (tools.ts `toolsMoved`): the tools are probed
    // again and sent now, not at the next connect, and so is the report of
    // each harness whose word on its version gate (`refused`) may be what
    // just moved: Claude's always (its `detect` starts nothing), and any
    // other whose last report was refused, which an install pressed in the
    // dashboard is there to clear. An OpenCode that runs is read again when
    // what it last said of itself moves (`watchOpencodeReport`). A burst is
    // read once, a second on.
    let toolsSoon: ReturnType<typeof setTimeout> | undefined;
    const reportTools = async (): Promise<void> => {
      const again = harnesses().filter(
        (adapter) =>
          adapter.detectStartsNothing ||
          reportedHarnesses.some(
            (report) => report.harness === adapter.kind && report.refused
          )
      );
      const [tools, ...reports] = await Promise.all([
        readPart("tools", probeTools),
        ...again.map(readHarness),
      ]);
      const read = reports.filter(
        (report): report is MachineHarnessReport => report !== undefined
      );
      for (const report of read) {
        keepReport(report);
      }
      if (tools || read.length > 0) {
        beat({
          ...(tools ? { tools } : {}),
          ...(read.length > 0 ? { harnesses: read } : {}),
        });
      }
    };
    const stopToolsWatch = onToolsMoved(() => {
      clearTimeout(toolsSoon);
      toolsSoon = setTimeout(() => {
        reportTools().catch((error: unknown) =>
          console.warn(
            `[agent] the tools could not be read again: ${errorWords(error)}`
          )
        );
      }, 1000);
    });
    // A need's probe the capabilities did not wait on (tools.ts
    // `needUnmet`) answered otherwise than what was known: the install
    // advice they carry is read again and sent.
    const stopNeedsWatch = onNeedsAnswered(reportCapabilities);
    // A view tried again answered otherwise (boundary/host-needs.ts), at a
    // delegate's start or an explicit probe: the machine's row follows.
    const stopViewWatch = onViewMoved(reportCapabilities);
    yield* Effect.addFinalizer(() =>
      Effect.sync(() => {
        clearTimeout(toolsSoon);
        stopToolsWatch();
        stopNeedsWatch();
        stopViewWatch();
      })
    );
    // The link's commands, in the handover's order: the register, then the
    // probes (core handover.ts `link-open`, ea944761a).
    for (const command of agentStep({ kind: "link-open" })) {
      if (command.kind === "register") {
        firstRegisterSpawnedNothing(url);
        sendRegister();
        phase("registered, taking custody back");
        yield* Effect.logInfo(`registered with ${url}`);
        markLive();
        reportServedCatalog(socket, identity.machineId, supervisor).catch(
          (error: unknown) =>
            runSync(
              Effect.logWarning(`server catalog not reported: ${String(error)}`)
            )
        );
      } else if (command.kind === "announce") {
        supervisor.reannounce();
      }
    }

    // pi's own word on its sign-in (pi-auth.ts), read again on a schedule
    // beside the looks at its files. The initial detect already read it.
    yield* Effect.forkScoped(
      Effect.repeat(
        Effect.promise(async () => {
          if (Date.now() - lastPiCheck < PI_AUTH_CHECK_INTERVAL_MS) {
            return;
          }
          // A read that fails is said and tried again next time, never the end of the checks.
          await readPart("the pi harness's report", reportPi);
        }),
        Schedule.spaced(Duration.millis(PI_AUTH_CHECK_INTERVAL_MS))
      )
    );

    /**
     * Claude's report read again whole (harnesses/claude.ts `detect`: its
     * sign-ins, its version and the machine's word on Claude), when anything
     * in it moved since the last one this connection sent: a login gone, a
     * keychain locked or unlocked under the agent, Claude Code installed,
     * gone from PATH or updated, or its version answered after the read
     * that announced the machine stopped waiting for it (claude-version.ts:
     * the read runs on to its answer). A report that kept the fields of an
     * earlier read said "hasn't said its version yet" until the agent
     * reconnected. Nothing when there is nothing new to send, or the read
     * failed (said by `readPart`).
     */
    const rereadClaude = async (): Promise<
      MachineHarnessReport | undefined
    > => {
      const claude = harness("claude");
      const report = claude ? await readHarness(claude) : undefined;
      const old = reportedHarnesses.find((one) => one.harness === claude?.kind);
      return report && old && Bun.deepEquals(report, old) ? undefined : report;
    };
    /** Claude's report sent when {@link rereadClaude} finds it moved. */
    const sendClaudeIfMoved = async (): Promise<void> => {
      const claude = await rereadClaude();
      if (!claude) {
        return;
      }
      keepReport(claude);
      beat({ harnesses: reportedHarnesses });
    };

    /** Claude's report sent again where an account whose folder it says is away is there now. */
    const sendAccountsBack = async (): Promise<void> => {
      const away = reportedHarnesses.flatMap(
        (report) => report.awayAccounts ?? []
      );
      const why = await Promise.all(away.map(accountAway));
      if (why.includes(undefined)) {
        await sendClaudeIfMoved();
      }
    };
    /** One such read at a time: many sessions wait for one disk. */
    const accountsBack = makeLock();
    // The hub starts the session on a yes, on the account its machine last
    // said it can run on: that word goes ahead of this one, on the same
    // socket, or the session leaves an account that is back.
    supervisor.declareControl(CONTROL_HEARS_OF, async (ask) => {
      const hears = await supervisor.hearsOf(ask);
      if (hears) {
        await accountsBack.run(sendAccountsBack);
      }
      return hears;
    });

    /**
     * The machine's login keychain unlocked with the password the reader
     * typed in the dashboard (auth.ts `unlockKeychain`), then Claude's report
     * read again and sent at once: the hub's row moves on this answer (the
     * machine's menu stops offering Unlock), not at the agent's next connect.
     * Answers the machine's word on Claude, which the dashboard's step says.
     */
    supervisor.declareControl(UNLOCK_KEYCHAIN, async (password) => {
      await unlockKeychain(password);
      const claude = harness("claude");
      if (!claude) {
        throw new Error(
          "The keychain unlocked, but this machine has no Claude harness to read its logins."
        );
      }
      const report = await claude.detect();
      keepReport(report);
      beat({ harnesses: [report] });
      return report.auth ?? null;
    });

    // Each harness whose model list could not be read (its report's
    // `modelsUnread`) is read again until it is: nothing starts on it
    // meanwhile, and its machine alone can read it.
    const rereadUnlisted = async (): Promise<void> => {
      const unlisted = new Set(
        reportedHarnesses
          .filter((report) => report.modelsUnread !== undefined)
          .map((report) => report.harness)
      );
      await Promise.all(
        harnesses()
          .filter((adapter) => unlisted.has(adapter.kind))
          .map(async (adapter) => {
            const report = await readHarness(adapter);
            if (report) {
              keepReport(report);
              beat({ harnesses: [report] });
            }
          })
      );
    };
    yield* Effect.forkScoped(
      Effect.repeat(
        Effect.promise(rereadUnlisted),
        Schedule.spaced(Duration.millis(MODELS_AGAIN_MS))
      )
    );

    // Who each account dir is signed in as, read again on a cadence
    // (`claude auth status`): an account signed out or switched under a
    // connected machine moves its sign-in at the hub within a minute, not at
    // the machine's next connect. `auth status` can refresh the dir's token
    // as it reads, and one ended mid-refresh signed accounts out until
    // Claude Code 2.1.301 (CHANGELOG: "Fixed sign-in refresh timeouts and
    // unexpected sign-outs after a short command such as `claude auth
    // status` or `claude plugin list` exited in the middle of a token
    // refresh"), so it runs on nothing older (claude-version.ts
    // `claudeToStart`).
    yield* Effect.forkScoped(
      Effect.repeat(
        fromPromise(async () => {
          // A login made, refreshed or moved in pi's or OpenCode's own store
          // reaches the hub too, which moves it into an account.
          const homeStores = await homeStoresStamp();
          if (
            !(
              Bun.deepEquals(
                machineProviderAccountReports(),
                reportedProviderAccounts
              ) &&
              Bun.deepEquals(codexSignedInAccounts(), reportedCodexAccounts)
            ) ||
            (homeStores !== undefined && homeStores !== reportedHomeStores)
          ) {
            providerAccountsChanged(homeStores);
          }
          if (announced) {
            await sendClaudeIfMoved();
          }
        }),
        Schedule.spaced(Duration.millis(CLAUDE_LOGIN_CHECK_INTERVAL_MS))
      )
    );
    // Each tool's copy looked at against its last probe (tools.ts
    // `lookAtCopies`): one the person put on by hand is probed and reported
    // within a minute, so the hub never sends CawCo's update to a copy on a
    // fact about whose it is that has gone stale.
    yield* Effect.forkScoped(
      Effect.repeat(
        Effect.promise(() =>
          announced ? lookAtCopies().catch(() => undefined) : Promise.resolve()
        ),
        Schedule.spaced(Duration.millis(COPY_LOOK_MS))
      )
    );

    // A spawn also checks pi's sign-in, and any OpenCode call can find its
    // server refusing to start or starting again, or a turn find one of the
    // machine's own OpenCode sign-ins refused or answering again: a changed
    // word on either goes out on the next heartbeat, the other harnesses'
    // reports kept.
    const authed = harnesses().filter((adapter) => adapter.authMovesLive);
    const changedAuth = (): MachineHarnessReport[] | undefined => {
      const moved = authed.filter((adapter) => {
        const old = reportedHarnesses.find(
          (report) => report.harness === adapter.kind
        );
        return (
          old !== undefined &&
          (old.auth !== adapter.auth ||
            old.authReason !== adapter.authReason ||
            !Bun.deepEquals(old.signInFaults ?? [], adapter.signInFaults))
        );
      });
      if (moved.length === 0) {
        return undefined;
      }
      reportedHarnesses = reportedHarnesses.map((report) => {
        const adapter = moved.find((one) => one.kind === report.harness);
        if (!adapter) {
          return report;
        }
        const {
          authReason: _oldReason,
          signInFaults: _oldFaults,
          ...rest
        } = report;
        return {
          ...rest,
          auth: adapter.auth,
          ...(adapter.authReason ? { authReason: adapter.authReason } : {}),
          ...(adapter.signInFaults.length
            ? { signInFaults: adapter.signInFaults }
            : {}),
        };
      });
      return reportedHarnesses;
    };

    // From here the agent's own frames and the envelopes a harness builds
    // itself (opencode's custody inspection frame) leave on this socket;
    // hand-offs and spawns go through the hub's MCP, never this socket.
    hubLine.use(socket, identity.machineId);

    supervisor.sink = (frame) => {
      if (socket.readyState !== WebSocket.OPEN) {
        return false;
      }
      // Usage frames originate at the hub, never at a
      // daemon; machine-scoped control replies do travel through this sink,
      // without an instanceId. A move's progress, a command's slot wait, a
      // stage's and the browsers' frames go out on `emit`; the hub's
      // browser list goes hub → screens only.
      if (
        frame.kind === "usage" ||
        frame.kind === "fleet_mcp" ||
        frame.kind === "moves" ||
        frame.kind === "installs" ||
        frame.kind === "move_progress" ||
        frame.kind === "folder_move_progress" ||
        frame.kind === "workspace_cut" ||
        frame.kind === "command_queue" ||
        frame.kind === "stage" ||
        frame.kind === "stages" ||
        frame.kind === "browsers" ||
        frame.kind === "browser_handback" ||
        frame.kind === "browser_list" ||
        frame.kind === "passkey_qr" ||
        frame.kind === "passkey_status" ||
        frame.kind === "passkey_advert" ||
        frame.kind === "stream_relay" ||
        frame.kind === "stage-clone" ||
        frame.kind === "catalog_moved"
      ) {
        return false;
      }
      send(socket, {
        verb: "frames",
        machineId: identity.machineId,
        instanceId: frame.instanceId,
        requestId: "requestId" in frame ? frame.requestId : undefined,
        payload: frame,
      });
      return true;
    };
    // A hub that restarted while a session sat on a permission ask has
    // forgotten the question; the callback is still parked here. Replay every
    // unresolved ask so the hub can re-park it — it re-notifies only what it
    // does not already know.
    //
    // AFTER THE SINK, NOT AFTER THE REGISTER. The replay goes out through
    // `supervisor.sink`, and until the assignment above that field still holds
    // the CLOSED socket of the connection that just died — on the first
    // connection, the no-op it is born with. Replaying any earlier therefore
    // sank every parked ask into nothing, which is how a session blocked on a
    // question outlived the hub that could have answered it: the daemon held
    // the callback, the hub had forgotten the request, and no dashboard could
    // see one to answer. The register is already on the wire above and the
    // socket preserves that order, so the hub still reads the register first.
    supervisor.replayOpenAsks();
    supervisor.replaySessionAddresses();
    supervisor.replaySpawnFailures();
    replayPasskeys();
    /**
     * CUSTODY OFF THE REGISTER ACK (design §7, step 4).
     *
     * A daemon that just restarted holds no sessions, so the hub's answer to
     * its register is: the ledger it has ingested of them (the ack), preceded
     * by a `spawn` for each session it thinks should be running again. Those
     * spawns are the ONLY place this process learns a surviving child's
     * directory and conversation — sessiond hands back procIds and ring heads,
     * never a cwd — so they are held here until the ack arrives rather than
     * dispatched straight into a fresh process.
     *
     * On the ack the supervisor is asked to attach to them instead: whatever
     * sessiond is still holding gets a `Query` on its existing pipe and ring,
     * and every spawn it did NOT attach to is dispatched exactly as it would
     * have been. So a machine with no sessiond children behaves precisely as it
     * did before this wiring, and one that has them keeps their processes.
     *
     * The window is this connection's first register ack and nothing else: an
     * operator's spawn, a delegate's, and every later `reannounce` ack go
     * straight through.
     */
    const heldSpawns: HeldSpawn[] = [];
    /**
     * WHAT IS SENT TO A SESSION WHILE ITS CUSTODY IS TAKEN WAITS FOR IT, AND
     * FOR NOTHING ELSE.
     *
     * A held spawn names a session this daemon is about to attach to or start,
     * and until that settles the supervisor holds nothing under its id. A send
     * the hub routed meanwhile (a delegate's report to its parent, an
     * operator's message) failed `no session` and was dropped, though the
     * session was attached seconds later: 19:48:13 send failed, 19:48:29
     * attached. So every envelope for a held session waits here, in order,
     * and goes to the supervisor once that session's own custody is decided
     * ({@link release}). It used to wait for the whole machine's: one OpenCode
     * server answering HTTP 500 to every request held every Claude wake on
     * build-box for 4.5 hours (2026-10-10).
     */
    const undecided = new Map<string, MachineInbound[]>();
    /** One session's custody is decided: what waited for it goes to the supervisor, in order. */
    const release = (instanceId: string): void => {
      const waiting = undecided.get(instanceId);
      if (!waiting) {
        return;
      }
      undecided.delete(instanceId);
      for (const envelope of waiting) {
        supervisor.dispatch(envelope);
      }
    };
    /**
     * The restores the hub sent ahead of its ack that go straight to the
     * supervisor rather than wait here: a held opencode session's reattach,
     * which asks its server whether its turn is running before it is handed
     * back. Busy answers wait for them as they wait for claude's: OpenCode
     * counts every recovery still pending as busy (`busyInstances`).
     *
     * EACH IS ITS OWN SESSION'S, AND NOTHING ELSE WAITS ON IT. Custody's
     * completion, the spawns it dispatches and every other session's
     * envelopes go on without them: one reattach that never ended (a server
     * answering 500 for one directory, retried as unreachable) once held every
     * attempt of a machine's custody past its 120 seconds for 4.5 hours, and no
     * Claude session there could start (build-box, 2026-10-10). A session's own
     * envelopes go to the supervisor behind its reattach, which runs one
     * session's envelopes in order; a reattach that fails is settled
     * unavailable there, its sends owed (`recovery_unavailable`).
     */
    const reattaching: MachineInbound<"spawn">[] = [];
    supervisor.declareControl(SESSION_CUSTODY, async () => ({
      custody: await readCustody(supervisor.stopSequence, [
        ...supervisor.custodyInstanceIds,
        ...undecided.keys(),
      ]),
      attached: supervisor.instanceIds,
    }));
    supervisor.declareControl(REMOVED_SESSION_CUSTODY, (rows, claimed) =>
      supervisor.removedSessionCustody(rows, claimed)
    );

    /**
     * THE CUSTODY TRANSACTION, AS THE HANDOVER DECIDES IT (core handover.ts).
     * What sessiond hands back is taken by one unit per harness, Claude's
     * held children in one and pi's in another. Each keeper there is read for
     * its own word, the reducer decides each session from those words, and
     * this runs what it decides: a child a keeper holds is taken into custody
     * the moment it is known ({@link SessionSupervisor.takeHeld}), its attach
     * the first thing in its session's queue however long the child takes to
     * answer; a session no keeper holds, once every keeper has listed or
     * ended, starts afresh; each is let go ({@link release}) as it is decided.
     * A session whose keeper has not answered is neither: it waits for that
     * keeper's word or its end, asked again while it could not be read, and
     * once its keepers are quiet for a spell the wait is said, never ended (an
     * unanswered keeper never reads as holding nothing: 2026-10-16, the
     * keeper of the build before answered past 2 s and its sessions were
     * started afresh). Custody is complete once every session is decided. An
     * OpenCode reattach is no unit of it: it is its own session's
     * ({@link reattaching}).
     */
    const takeCustody = (
      ack: RegisterAckPayload,
      spawns: HeldSpawn[]
    ): void => {
      endRegistrationWait();
      const units = new Map(
        spawns.map((envelope) => [
          envelope.payload.instanceId,
          envelope.payload.harness,
        ])
      );
      custodyEpoch = supervisor.beginCustody([...units.keys()]);
      const epoch = custodyEpoch;
      supervisor.custodyUnits(epoch, units);
      // Dispatched once, for this connection, and never awaited: each
      // reattach ends as its own session's attach or failure, and what
      // waited for that session goes behind it ({@link reattaching}).
      for (const envelope of reattaching.splice(0)) {
        supervisor.dispatch(envelope);
        release(envelope.payload.instanceId);
      }
      const takeover = new AbortController();
      recoveryController = takeover;
      /** The connection ended: the next register's custody decides instead. */
      const ended = (): boolean =>
        takeover.signal.aborted || socket.readyState !== WebSocket.OPEN;
      const byId = new Map(
        spawns.map((envelope) => [envelope.payload.instanceId, envelope])
      );
      /** Each keeper's listing of each harness's children, this custody: what a `hold` takes. */
      const listings = new Map<string, HeldProc[]>();
      const listed = (unit: string, keeper: string): string =>
        `${unit}\0${keeper}`;
      const adopted: string[] = [];

      /** One step of this custody, its commands run in order; nothing once its connection has ended. */
      const custodyStep = (event: HandoverEvent): void => {
        if (ended()) {
          return;
        }
        for (const command of agentStep(event)) {
          obeyCustody(command);
        }
      };
      /** A keeper of a harness that keeps children, read for its word on them. */
      const readKeeper = (
        command: Extract<HandoverCommand, { kind: "read-keeper" }>
      ): void => {
        const kind = command.unit;
        if (!isOneOf(KEEPER_HARNESSES, kind)) {
          return;
        }
        supervisor
          .custodyReader(kind)
          ?.read(command.keeper)
          .then((answer) => {
            if (answer.kind === "listed") {
              listings.set(listed(command.unit, command.keeper), answer.procs);
            }
            custodyStep({
              kind: "keeper-word",
              epoch: command.epoch,
              unit: command.unit,
              keeper: command.keeper,
              word: custodyWord(kind, answer),
              now: Date.now(),
            });
          })
          .catch((problem: unknown) => supervisor.failCustody(epoch, problem));
      };
      /** A held spawn whose child its keeper listed alive, taken into custody. */
      const hold = (
        command: Extract<HandoverCommand, { kind: "hold" }>
      ): void => {
        const kind = command.unit;
        const envelope = byId.get(command.id);
        if (!(envelope && isOneOf(KEEPER_HARNESSES, kind))) {
          return;
        }
        const proc = listings
          .get(listed(kind, command.keeper))
          ?.find(
            (one) => one.alive && one.procId === procIdFor(kind, command.id)
          );
        if (proc) {
          supervisor.takeHeld(kind, ack, envelope.payload, proc);
          adopted.push(command.id);
        }
      };
      const obeyCustody = (command: HandoverCommand): void => {
        switch (command.kind) {
          case "read-keeper":
            readKeeper(command);
            return;
          case "hold":
            hold(command);
            return;
          case "start": {
            // A held spawn whose session has no child to take back starts
            // one, ahead of what waited for it.
            const envelope = byId.get(command.id);
            if (envelope) {
              supervisor.dispatch(envelope);
            }
            return;
          }
          case "settle":
            supervisor.custodySettled(epoch, command.id);
            release(command.id);
            return;
          case "say":
            runFork(
              command.level === "warn"
                ? Effect.logWarning(command.words)
                : Effect.logInfo(command.words)
            );
            return;
          case "wake": {
            const { at } = command;
            setTimeout(
              () =>
                custodyStep({ kind: "tick", now: Math.max(Date.now(), at) }),
              Math.max(0, at - Date.now())
            );
            return;
          }
          case "custody-complete":
            complete().catch((problem: unknown) =>
              supervisor.failCustody(epoch, problem)
            );
            return;
          case "announce":
          case "arm-listed":
          case "arm-read":
          case "arm":
          case "fail-owed":
          case "park":
          case "publish":
          case "register-lapsed":
          case "register":
          case "release-owed":
          case "send-verdict":
            return;
        }
      };

      const custodyRecovered = () => {
        if (adopted.length > 0) {
          runSync(
            Effect.logInfo(
              `took custody of ${adopted.length} surviving session(s), each attached as it answers: ${adopted.join(", ")}`
            )
          );
        }
        if (supervisor.completeCustody(epoch)) {
          phase("running");
          runSync(
            Effect.logInfo(
              `custody recovered: ${supervisor.instanceIds.length} session(s) attached, ${adopted.length} taken back this time`
            )
          );
          sweepLeftCredentials();
        }
        detach(reconnectAfterHubRestart(url, ack), "reconnectAfterHubRestart");
      };

      /** Every unit settled: the machine's custody, read fresh, is complete. */
      const complete = async (): Promise<void> => {
        if (ended()) {
          return;
        }
        const freshCustody = await readCustody(supervisor.stopSequence, [
          ...supervisor.custodyInstanceIds,
          ...undecided.keys(),
        ]);
        if (ended()) {
          return;
        }
        send(socket, {
          verb: "heartbeat",
          machineId: identity.machineId,
          payload: {
            at: Date.now(),
            instances: supervisor.instanceIds,
            working: runningIds(),
            custody: freshCustody,
            custodyComplete: true,
          } satisfies HeartbeatPayload,
        });
        custodyRecovered();
      };

      // One unit per harness whose children sessiond keeps, each read from
      // the keepers there now; no control reply waits for the transaction. A
      // harness that keeps none has no keeper to ask, and its rows start.
      detach(
        Promise.all(
          KEEPER_HARNESSES.flatMap((kind) => {
            const mine = spawns.filter(
              (envelope) => envelope.payload.harness === kind
            );
            if (mine.length === 0) {
              return [];
            }
            return [
              (async () => ({
                unit: kind,
                keepers:
                  (await supervisor.custodyReader(kind)?.keepers()) ?? [],
                rows: mine.map((envelope) => ({
                  id: envelope.payload.instanceId,
                  fresh: !envelope.payload.reattachOnly,
                })),
              }))(),
            ];
          })
        )
          .then((begun) =>
            custodyStep({
              kind: "custody-begin",
              epoch,
              units: begun,
              now: Date.now(),
            })
          )
          .catch((problem: unknown) => supervisor.failCustody(epoch, problem)),
        "all"
      );
    };

    /** Keeps the hub's words for refusing this machine, for an install that waits to join (CLI await-joined.ts `awaitJoined`). */
    const keepRefusal = (message: string): void => {
      writeMachineRefusal(message).catch((error: unknown) =>
        runSync(
          Effect.logError(
            `[admission] the refusal could not be written to ${machineRefusalPath()}: ${error instanceof Error ? error.message : String(error)}`
          )
        )
      );
    };

    /**
     * The hub refused a frame this daemon sent and says why: logged, since a
     * `frames` envelope is never work for the supervisor. Whether it was one.
     * Of a register, it is this machine it won't take: another CawCo on the
     * computer joined as it, or its key is lost. It goes on asking, since the
     * person may remove that machine and admit this one.
     */
    const refusedByHub = (envelope: MachineInbound): boolean => {
      if (envelope.verb !== "frames") {
        return false;
      }
      runSync(
        Effect.logWarning(
          `hub refused a frame from this machine: ${envelope.payload.message}`
        )
      );
      if (envelope.payload.verb === "register") {
        keepRefusal(envelope.payload.message);
      }
      return true;
    };

    /** A stop is logged and its sequence noted the moment it arrives, before it is routed. */
    const receiveStop = (envelope: MachineInbound): void => {
      if (envelope.verb !== "stop") {
        return;
      }
      const stop = envelope.payload;
      runSync(
        Effect.logInfo(
          `[agent] stop session=${stop.instanceId} request=${stop.requestId ?? "none"} machine=${identity.machineId} outcome=received elapsedMs=0`
        )
      );
      supervisor.receivedStop(stop.stopSequence ?? 0);
    };

    /**
     * The machine agent forgets the stores its hub named as no account of
     * its own, and then carries each Claude session the hub named into the
     * dir its row says (its sessions' data, once the stores that go have
     * carried theirs out).
     */
    const sweepAccounts = (ack: RegisterAckPayload): void => {
      if (!machineAgent) {
        return;
      }
      const unknown = ack.unknownAccounts ?? [];
      const named = ack.sessions ?? [];
      (async () => {
        if (unknown.length > 0) {
          await forgetUnknownAccounts(unknown, ports);
          providerAccountsChanged();
        }
        if (named.length > 0) {
          const outcomes = Object.values(await supervisor.carrySessions(named));
          const moved = outcomes.filter(
            (one) => one.state === "carried" && one.entries > 0
          ).length;
          const failed = outcomes.filter((one) => one.state === "failed");
          console.info(
            `[claude] ${moved} of ${named.length} session(s) carried into the dir their row names; ${outcomes.filter((one) => one.state === "live").length} left running${
              failed.length > 0
                ? `; ${failed.length} failed: ${namedAndMore(failed.map((one) => (one.state === "failed" ? one.error : "")))}`
                : ""
            }`
          );
        }
      })().catch((error: unknown) =>
        console.warn(
          `[accounts] the start's account sweep failed: ${error instanceof Error ? error.message : String(error)}`
        )
      );
    };

    /**
     * The hub took this machine as `identity.machineId`: kept as the id a
     * later register under another names as its former one.
     */
    const recordRegistered = (): void => {
      if (
        registeredAs?.hubId === challenge.hubId &&
        registeredAs.machineId === identity.machineId
      ) {
        return;
      }
      writeConfig({
        registeredAs: { hubId: challenge.hubId, machineId: identity.machineId },
      }).catch((error: unknown) =>
        console.warn(
          `[agent] could not record the id this machine registered as: ${error instanceof Error ? error.message : String(error)}`
        )
      );
    };

    /** What arrives ahead of the register ack: custody, taken on the ack. Whether it was taken. */
    const beforeAck = (envelope: MachineInbound): boolean => {
      if (envelope.verb === "register") {
        const ack = envelope.payload;
        agentStep({ kind: "register-ack" });
        recordRegistered();
        // A machine waiting for its hub's build looks again: the hub may
        // have restarted into it (binary-update.ts `hubRegistered`).
        updater.hubRegistered();
        // What each session is owed goes first, ahead of anything this ack
        // sets off: every frame the hub has not taken, then each running
        // reply so far (outbox.ts).
        supervisor.linkUp(ack);
        // Where each account's sign-in stands now, behind those: a turn's
        // refusal sent again signs its account out on the hub, whatever has
        // become of the sign-in since.
        send(socket, {
          verb: "usage",
          machineId: identity.machineId,
          payload: {
            codexAccounts: codexSignedInAccounts(),
            signins: machineProviderAccountReports(),
          },
        });
        // Every stage held now: a frame dropped while no connection was open is said again, and one not named is over.
        send(socket, {
          verb: "frames",
          machineId: identity.machineId,
          payload: stagesHeld(),
        });
        takeSessionLimits(ack.sessionLimits);
        // localhost on this computer is the hub this connection reached.
        carryHub(
          url,
          { dashboard: ack.dashboardPorts, previews: ack.previewPorts },
          { hostsHub: ack.hostsHub, sshForward: ack.sshForward === true },
          ack.tailnetHttps
        );
        // The hub's own preview origins, which this machine's workspaces
        // reach through their relays from the host (hub-previews.ts).
        keepHubPreviews(ack.previewOrigins, ack.hostsHub).catch(
          (error: unknown) =>
            console.warn(
              `[agent] the hub's preview origins were not kept, so this machine's workspaces reach none: ${error instanceof Error ? error.message : String(error)}`
            )
        );
        // What the hub no longer honours of what the register named leaves
        // the redaction store: it grants nothing, so nothing it shows leaks.
        forgetRevoked(ack.revokedCredentials ?? []);
        // This connection's credential for the hub's git remote, in memory only.
        setHubCredential(identity.machineId, ack.machineCredential);
        // Every address the hub's git remote answers at: a clone made by
        // another machine names the hub as that machine reached it.
        setHubGitOrigins(ack.gitOrigins);
        // Registered: launches ask on this connection from here, the held
        // spawns below among them, and what went unanswered before goes now.
        launchAsks.connected(askHub);
        const spawns = heldSpawns.splice(0);
        takeCustody(ack, spawns);
        supervisor.sayAtWork();
        sweepAccounts(ack);
        // The welcome read whole: the doors of sessions it no longer has go.
        sweepBrowserDoors(ack);
        // And the files other sessions handed them.
        sweepInputs(ack);
        // And the containers of sessions that ended while no agent was here.
        supervisor.sweepContainers(ack);
        // And the processes the keepers hold of sessions nobody has.
        supervisor.sweepUnanswered(ack);
        return true;
      }
      if (envelope.verb !== "spawn") {
        return false;
      }
      const spawn = envelope.payload;
      const serverSpawn = traitsOf(spawn.harness).custody === "server";
      const { instanceId } = spawn;
      if (adoptable(spawn)) {
        heldSpawns.push({ ...envelope, payload: spawn });
        undecided.set(instanceId, undecided.get(instanceId) ?? []);
        return true;
      }
      if (spawn.reattachOnly || serverSpawn) {
        reattaching.push(envelope);
        if (instanceId) {
          undecided.set(instanceId, undecided.get(instanceId) ?? []);
        }
        return true;
      }
      return false;
    };

    /** An envelope for a session whose custody is not decided waits for it; whether this one does. */
    const waitsForCustody = (envelope: MachineInbound): boolean => {
      const waiting = envelope.instanceId
        ? undecided.get(envelope.instanceId)
        : undefined;
      if (!waiting) {
        return false;
      }
      // A resume behind the ACK must join adoption too: the candidate read
      // yields before #adopting claims rows, so dispatching it here can
      // replace the very sessiond child this connection is taking over.
      waiting.push(envelope);
      return true;
    };

    /**
     * The hub's word on this machine's admission (hub hub-auth.ts). Waiting:
     * the hub requires paired devices and holds this connection until the
     * person admits the machine; nothing more is sent on it meanwhile.
     * Admitted: the key, kept beside `config.json`; a waiting connection
     * then ends, and the next one proves the key. Refused: the person's
     * answer, kept for this machine's install, which waits on it (CLI
     * binary-install.ts `awaitJoined`); the hub closes the connection next.
     */
    const admission = (said: AdmissionPayload): void => {
      if (said.kind === "waiting") {
        heldSockets.add(socket);
        runSync(Effect.logWarning(`[admission] ${said.message}`));
        return;
      }
      if (said.kind === "refused") {
        refusedWith = { key: readMachineKey() };
        runSync(
          Effect.logWarning(
            `[admission] ${said.message} This machine connects again once it is given a key: add it over SSH from the hub's dashboard, or install it again.`
          )
        );
        keepRefusal(said.message);
        return;
      }
      if (said.kind !== "admitted") {
        return;
      }
      // Written before anything else is read off the socket: the hub closes
      // a waiting connection right after it admits it (server.ts
      // `holdWaiting`), and the next connection proves this key.
      try {
        writeMachineKeySync(said.key);
      } catch (error) {
        runSync(
          Effect.logError(
            `[admission] the key could not be written to ${machineKeyPath()}: ${error instanceof Error ? error.message : String(error)}`
          )
        );
        return;
      }
      runSync(
        Effect.logInfo(
          `[admission] admitted: this machine's key is kept at ${machineKeyPath()}`
        )
      );
      if (heldSockets.has(socket) && socket.readyState === WebSocket.OPEN) {
        socket.close(
          4000,
          "admitted: connecting again with this machine's key"
        );
      }
    };

    const onEnvelope = (envelope: MachineInbound): void => {
      if (launchAsks.answer(envelope) || refusedByHub(envelope)) {
        return;
      }
      receiveStop(envelope);
      if (
        envelope.verb === "control" &&
        envelope.payload.method === CONTROL_ACKNOWLEDGE_ADDRESS
      ) {
        supervisor.dispatch(envelope);
        return;
      }
      // Ahead of the register's ack: custody, taken on the ack.
      if (handover.link.kind === "registering" && beforeAck(envelope)) {
        return;
      }
      // The hub's answer to a beat: the sessions it keeps awake.
      if (envelope.verb === "heartbeat") {
        const ack = envelope.payload;
        supervisor.keepAwake(ack.keepAwake);
        liveWorkItems(ack.liveWorkspaces);
        // Once the hub has said which workspaces are live: the clones cuts of
        // an earlier build left behind are cleared (workspace.ts). Once per
        // agent; it never throws.
        clearUnmarkedHusks();
        takeSessionLimits(ack.sessionLimits);
        followHub(ack.tailnetHttps);
        reportActivity(ack.reportActivity === true);
        supervisor.acknowledged(ack);
        return;
      }
      if (!waitsForCustody(envelope)) {
        supervisor.dispatch(envelope);
      }
    };
    // Every frame is read in order through the socket's line, a part's worth
    // per turn of the loop; a message too long for one frame arrives as parts.
    const line = clientLine(socket);
    // The hub's word on this machine's admission is its own ({@link admission}).
    // Each message is read once, here, by its verb (core
    // machine-inbound.ts): one that is not the hub's is refused, and its
    // caller answered when it named its request.
    line.listen((message) => {
      const read = readMachineInbound(message);
      if (!read.ok) {
        if (!launchAsks.unread(read)) {
          supervisor.refuse(read);
        }
        return;
      }
      const { envelope } = read;
      if (envelope.verb === "admission") {
        admission(envelope.payload);
      } else {
        onEnvelope(envelope);
      }
    });
    // When anything last came from the hub, a frame or a pong: what the
    // link's deadline reads.
    let lastHeard = Date.now();
    socket.removeEventListener("message", keepEarly);
    for (const data of early.splice(0)) {
      line.receive(data);
    }
    socket.addEventListener("message", (event) => {
      lastHeard = Date.now();
      hubHeard();
      line.receive(String(event.data));
    });
    socket.addEventListener("pong", () => {
      lastHeard = Date.now();
      hubHeard();
    });

    // THE LINK'S DEADLINE. A socket on a network that went away (Wi-Fi, a
    // laptop that slept) reads open and delivers nothing, for as long as the
    // system lets it: with nothing heard {@link HUB_SILENT_MS} after a ping,
    // and nothing after the ping before it either, it is dropped as dead,
    // the reconnect below runs, and the outbox sends again what the hub did
    // not take.
    //
    // A ping, not the heartbeat: the beat is a message, and it was queued in
    // this socket's outbox behind everything sent before it, and its answer
    // in the hub's behind everything sent to this machine (the beat now goes
    // in the outbox's urgent lane, wire.ts `laneOf`, still behind the other
    // urgent messages and the hub's read of them). While workspaces were
    // made and landed the queues held more than 15 s of sending, and a live
    // link was dropped as dead every minute or two (2026-10-19: "hub link
    // silent 15100 ms after a heartbeat", each request on it failing as
    // "Completion is unknown"). A ping is a control frame: it waits behind
    // at most the outbox's high water in the socket's own buffer, never the
    // queue (Bun's client `ping()` and `pong` event,
    // https://bun.com/docs/runtime/http/websockets).
    //
    // Its pong is not sent ahead of the hub's work: Bun's server answers it
    // from the same event loop that runs the hub's JavaScript, so while a
    // handler or a timer holds that thread, no socket is read and no pong
    // goes out. One unanswered ping is a busy hub as often as a dead link
    // (2026-11-19: the hub's thread held 10–27 s by its reads, and the link
    // to it on the same machine dropped six times in 80 minutes), so the
    // link is dropped only when the ping after it goes unanswered too.
    //
    // When the first of two pings in a row went unanswered, while nothing
    // has been heard since: unset while the hub answers.
    let silentSince: number | undefined;
    const ping = setInterval(() => {
      if (socket.readyState !== WebSocket.OPEN) {
        return;
      }
      const asked = Date.now();
      socket.ping();
      setTimeout(() => {
        if (socket.readyState !== WebSocket.OPEN) {
          return;
        }
        if (lastHeard >= asked) {
          silentSince = undefined;
          return;
        }
        if (silentSince === undefined || lastHeard >= silentSince) {
          silentSince = asked;
          runSync(
            Effect.logInfo(
              `hub link silent ${Date.now() - asked} ms after a ping: dropping it if the next ping goes unanswered too`
            )
          );
          return;
        }
        runSync(
          Effect.logWarning(
            `hub link silent ${Date.now() - silentSince} ms across two pings: dropping it as dead`
          )
        );
        // Not `close()`: its handshake waits on the peer that went silent.
        socket.terminate();
      }, HUB_SILENT_MS);
    }, Duration.toMillis(HEARTBEAT_INTERVAL));
    socket.addEventListener("close", () => clearInterval(ping), {
      once: true,
    });

    yield* Effect.forkScoped(
      Effect.repeat(
        fromPromise(async () => {
          // `instances` rides every beat (not just register) so the hub can
          // reconcile session truth continuously — see HeartbeatPayload.
          // `binaryUpdate` rides it for the same reason: it is a live fact
          // that changes without anybody reconnecting.
          const part = {
            changedOrigins: await changedOrigins(),
            damagedRecords: await damagedRecords(),
            sessionAddresses: supervisor.sessionAddresses,
            custody: await readCustody(supervisor.stopSequence, [
              ...supervisor.custodyInstanceIds,
              ...undecided.keys(),
            ]),
            ...(changedAuth() ? { harnesses: reportedHarnesses } : {}),
            ...(latestBinaryUpdate()
              ? { binaryUpdate: latestBinaryUpdate() }
              : {}),
            ...activityNow(),
            activityReadable: desktopReadable(),
          } satisfies Partial<HeartbeatPayload>;
          // A connection waiting to be admitted says nothing more until it is
          // (`send`).
          beat(part);
        }),
        Schedule.spaced(HEARTBEAT_INTERVAL)
      )
    );

    // The desktop's change of state goes at once, on a beat of its own.
    const tellActivity = (activity: MachineActivity): void => {
      beat({ activity });
    };
    activityHeard.add(tellActivity);
    socket.addEventListener("close", () => activityHeard.delete(tellActivity), {
      once: true,
    });

    // Usage, cost & limits (USAGE-SPEC.md §5): scan the machine's transcripts
    // and opencode DB, then report absolute bucket totals with OpenCode Go's
    // windows. A scan failure must never kill the daemon — it hosts the user's
    // live sessions — so the whole tick is caught and logged.
    yield* Effect.forkScoped(
      Effect.repeat(
        Effect.gen(function* () {
          const buckets = yield* scanner.scan(Date.now());
          // The machine's OpenCode Go windows, from its Go account's key, and
          // every metered account's windows (Claude's, ChatGPT's, OpenCode
          // Go's), each every 5 minutes.
          const openCodeGo = yield* fromPromise(() =>
            fetchOpenCodeGoLimits(machineGoKey())
          );
          const accounts = yield* dueProviderAccounts(ports);
          send(socket, {
            verb: "usage",
            machineId: identity.machineId,
            payload: { buckets, openCodeGo, accounts },
          });
        }).pipe(
          Effect.catch((error) =>
            Effect.logWarning(`usage scan failed: ${error.message}`)
          ),
          Effect.catchDefect((error) =>
            Effect.logWarning(
              `usage scan failed: ${error instanceof Error ? error.message : String(error)}`
            )
          )
        ),
        Schedule.spaced(USAGE_INTERVAL)
      )
    );

    // No periodic Claude Code login probe. It cost far more than it was worth:
    // a probe that starts a real `query()` is a Claude Code process that
    // reads the credentials and may refresh them. Refresh tokens rotate, so a
    // probe that refreshes invalidates the token every other process on this
    // machine is holding — measured: 38 live processes against 10 sessions,
    // with the credentials file rewritten seconds earlier, and sessions dying
    // of "OAuth session expired and could not be refreshed".
    //
    // Claude Code auth is read once at start. The authoritative signal was never this
    // probe anyway: a session that cannot answer says so in its own turn,
    // where it is unambiguous and costs nothing to learn.

    // A command the hub ran over this connection runs on when it ends: the
    // hub holds the request and sends it again on the next register, and
    // its answer, kept as it goes (request-record.ts), answers it then.
    return yield* closed(socket, url);
  });

/** How often the agent looks at the size of every CawCo job's log on macOS (our call). */
const LAUNCHD_LOG_CARE_MS = 5 * 60_000;

/**
 * Every CawCo job's log in `~/Library/Logs` within its cap (core launchd.ts
 * `capLaunchdLogs`), and at `start` first each one whose service CawCo no
 * longer has removed (`sweepLaunchdLogs`). Never rejects: what fails is said,
 * and the next look tries again.
 */
const careForLaunchdLogs = async (start: boolean): Promise<void> => {
  try {
    if (start) {
      const swept = await sweepLaunchdLogs();
      if (swept.length > 0) {
        console.info(
          `[agent] removed ${swept.length} log(s) of services CawCo no longer has: ${swept.join(", ")}`
        );
      }
    }
    for (const path of await capLaunchdLogs()) {
      console.info(`[agent] ${path} passed its cap; it is in ${path}.1 now`);
    }
  } catch (error) {
    console.warn(
      `[agent] the service logs could not be looked after: ${error instanceof Error ? error.message : String(error)}`
    );
  }
};

/**
 * Runs until interrupted: connect, register, heartbeat, reconnect on loss.
 * Nothing on the way to the first register starts a harness's CLI: each
 * harness's report follows it on a beat of its own (`reannounce`).
 *
 * `rediscover` says whether the hub URL was discovered rather than named. Only
 * then may a sustained reconnect failure re-run discovery and repin; a named
 * hub is retried with the usual backoff forever.
 */
const startDaemon = (rediscover = false) =>
  Effect.gen(function* () {
    // First, so it is released last: from here the clock's waits hold the
    // process no longer, and at the scope's close, once every other release
    // has run, what was let go is interrupted and every wait still held is
    // cleared (daemon-runtime.ts).
    yield* Layer.build(DaemonRuntimeLayer);
    // Every record read once, before anything reads one: what a crash left
    // damaged is in the log and on the first beat now, not at the next spawn.
    yield* Effect.promise(() =>
      sweepRecords().catch((error: unknown) =>
        console.warn(
          `[records] the start-up sweep could not finish: ${error instanceof Error ? error.message : String(error)}`
        )
      )
    );
    // Before any create: each layer its last process left unmade, and each
    // cut it left under way that holds only what that cut wrote, is cleared
    // (workspace.ts). Begun, not awaited: every create waits for it, nothing
    // else does.
    clearUnfinished();
    // Then each clone cut before object pools, with nothing running in it,
    // borrows from its origin's pool (workspace.ts). Begun, not awaited:
    // nothing waits for it; a boundary's cold start converts its own clone.
    poolHeldClones();
    // First: CLIs already running read their workspace's hook on every shell
    // call, and one an earlier build wrote runs what this build no longer has.
    // Begun, not awaited: registration and custody go on meanwhile, and each
    // session waits for its own workspace's hook alone before it is adopted
    // or launched (boundary/ensure.ts `hookArmed`).
    rearmHooks().catch((error: unknown) =>
      console.warn(
        `[workspace] boundary hooks could not be written again: ${error instanceof Error ? error.message : String(error)}`
      )
    );
    // Each place whose folder is gone, with nothing of it running, is
    // settled: its records go, and nothing starts its boundary again.
    // Begun, not awaited; it never throws.
    settleGonePlaces();
    detach(checkBoundaryHost(), "work");
    // macOS: this agent's short names in the socket root for a workspace's
    // scratch dir that is gone; nothing else.
    const deadLinks = sweepDeadShortLinks();
    if (deadLinks.length > 0) {
      yield* Effect.logInfo(
        `[agent] removed ${deadLinks.length} short name(s) of scratch dirs that are gone: ${deadLinks.join(", ")}`
      );
    }
    // macOS: launchd appends each job's output to its own file, which nothing
    // else bounds (Linux's units log to journald, which keeps itself within
    // its limits). A log whose service CawCo no longer has goes at start, and
    // each live one is capped now and on a timer (core launchd.ts).
    if (process.platform === "darwin") {
      yield* fromPromise(() => careForLaunchdLogs(true));
      // Each LAUNCHD_LOG_CARE_MS after the last ended, the first a whole
      // wait after the one above; one that fails is said, and the next goes on.
      yield* Effect.forkScoped(
        Effect.sleep(LAUNCHD_LOG_CARE_MS).pipe(
          Effect.andThen(
            fromPromise(() => careForLaunchdLogs(false)).pipe(
              Effect.catch((error) =>
                Effect.logWarning(
                  "the launchd logs were not cared for",
                  error.cause
                )
              )
            )
          ),
          Effect.forever
        )
      );
    }
    const url = process.env[CAWCO_ENV.hubUrl] ?? DEFAULT_HUB_URL;
    // Re-pinned by the rediscovery trigger below (discovered hubs only), read fresh by every attempt
    // `reconnecting` makes — see its own doc for why a plain closure variable
    // is enough: each attempt calls `session` anew, in the same tick that
    // reads this.
    let hubUrl = url;
    const machineIdValue = yield* fromPromise(() => machineId());
    // What the modules send through, built before any of them starts; every
    // frame leaves on the hub connection that is up (`HubLine`).
    const hubLine = new HubLine();
    const framed = (frame: DaemonFrame): void =>
      hubLine.send({ verb: "frames", machineId: "", payload: frame });
    // The supervisor, from when its layer makes it until it detaches: what
    // the gateway and the updater ask what a restart would cut read it
    // (restart.ts), and so does `cawco service restart` through the gateway.
    const supervising: DaemonLinks["Service"]["supervising"] = {
      current: undefined,
    };
    const ports: AgentPorts = {
      borrowAsk: framed,
      browsers: framed,
      commandQueue: framed,
      emit: (envelope) => hubLine.send(envelope),
      inOwnFolder: (path, work) =>
        supervising.current?.inOwnFolder(path, work) ?? work(),
      machineId: machineIdValue,
      moveProgress: framed,
      folderMoveProgress: framed,
      workspaceCut: framed,
      opencodeAccounts,
      passkeyQr: framed,
      passkeyStatus: framed,
      relay: framed,
      shield: framed,
      stage: framed,
      stageClone: framed,
    };
    // Every service that holds live state, built once in this scope and
    // released as it closes, in the order agent-layer.ts gives: the MCP
    // gateway, the hub's loopback, the env, the supervisor (which outlives
    // every connection: a hub restart must not kill running sessions), the
    // updater, the keeper's watch, transcript search, passkeys, browsers.
    const services = yield* Layer.build(
      AgentLayer.pipe(
        Layer.provide(
          Layer.succeed(DaemonLinks)({
            machineId: machineIdValue,
            hubUrl: url,
            hubNow: () => hubUrl,
            ports,
            frame: framed,
            supervising,
          })
        )
      )
    );
    const supervisor = Context.get(services, Supervisor);
    const updater = Context.get(services, BinaryUpdates);
    const search = Context.get(services, TranscriptSearch);
    const passkeyCapture = Context.get(services, Passkeys);
    // The sessions this daemon spawns carry the deny list in their own
    // options, and only they: what an earlier version wrote into the
    // person's own settings goes, once.
    const denied = yield* fromPromise(() => dropWrittenDenials());
    if (denied.state === "dropped") {
      yield* Effect.logInfo(
        `took CawCo's denied tools out of ${userLayerPath("settings.json")}: ${denied.names.join(", ")}`
      );
    } else if (denied.state === "failed") {
      yield* Effect.logWarning(denied.detail);
    }
    // Size the transcript line indexes from machine config (if set).
    const machineConfig = yield* fromPromise(() => readConfig());
    if (machineConfig?.transcriptCacheMb) {
      transcriptIndexes.configureBudget(
        machineConfig.transcriptCacheMb * 1024 * 1024
      );
    }
    const identity: MachineIdentity = {
      machineId: machineIdValue,
      home: homedir(),
      hostname: hostname(),
      os: `${platform()}-${arch()}`,
    };

    // A workspace's boundary runs only while something holds it: a carried
    // session bounded there, a preview of a port in it (and, read by
    // boundary/ itself, an attached CLI, a command in flight, a live work
    // item the hub names on each beat). One quiet for a while closes, and its
    // next command starts it again. A place's sheet holds its stage clone's.
    watchQuietBoundaries({
      sessions: () => supervisor.boundedWorkspaces(),
      previews: previewNetworks,
    });
    // While a turn, a hub command, a boundary's command or a run a session
    // left working is live here, the OS does not idle-sleep this machine
    // (awake.ts).
    keepAwakeWhileWorking(() => supervisor.turnsRunning());
    // A sign-in moves what a workspace's policy denies: every boundary is
    // checked for a narrowed access at once (boundary/looks.ts `recheckNarrowed`).
    onSigninsChanged(accountsChangedHere);

    // The usage scanner outlives connections too: its store (usage.db) is the
    // machine's, so a reconnect picks up where the last scan stopped.
    const scanner = yield* Effect.sync(() => new UsageScans());
    // A person asking for this probe may have just put the machine right
    // (boundary/host-needs.ts): its view is tried again first.
    supervisor.declareControl(PROBE_CAPABILITIES, async () => {
      await hostWorkspaceNeeds({ again: true });
      return probeMachineCapabilities();
    });
    // CawCo's Office tools: set up now, on the house backoff until ready,
    // then upgraded to Paper's newest releases each day (office/tools.ts).
    yield* Effect.forkScoped(keepOfficeTools);
    // A refused workspace view is looked at again by itself, so the machine's
    // row turns once the person has put it right (boundary/host-needs.ts).
    yield* Effect.forkScoped(keepLookingWhileRefused);

    // The updater's controls (binary-update.ts `BinaryUpdatesLayer`).
    supervisor.declareControl(UPDATE_CAWCO, (command) =>
      updater.installNow(command ?? {})
    );
    supervisor.declareControl(CONFIGURE_BINARY_UPDATES, () =>
      updater.configure()
    );
    supervisor.declareControl(CANCEL_BINARY_UPDATE, () => updater.cancel());

    // Provider accounts: their controls, the agent's own refresh of every
    // OAuth sign-in (the store's only writer, which also writes each
    // account's OpenCode store), the refresh pi sessions ask for, and
    // OpenCode's own store cleared of the markers CawCo kept there before.
    registerProviderAccounts(supervisor, ports);
    yield* dropOpencodeMarkers().pipe(
      Effect.catch((error) =>
        Effect.logWarning(
          `[accounts] OpenCode's own store kept CawCo's old markers: ${String(error.cause)}`
        )
      )
    );
    yield* Effect.forkScoped(
      Effect.repeat(
        freshenEvery(ports),
        Schedule.spaced(ACCOUNT_REFRESH_INTERVAL)
      )
    );

    // The rates this loop prices OpenCode's and Codex's live turns at, and
    // keeps for pi's and Antigravity's hosts; the stores thread's usage scan
    // refreshes its own (usage/scanner.ts).
    yield* Effect.forkScoped(
      Effect.repeat(
        fromPromise(refreshMachinePrices).pipe(
          Effect.catch((error) =>
            Effect.logWarning(
              `[usage] the machine's model prices were not kept for its sessions: ${error.message}`
            )
          )
        ),
        Schedule.spaced(Duration.minutes(1))
      )
    );

    // A deleted transcript's words leave the index with it (a purge).
    supervisor.onTranscriptDeleted((sessionId) => search.forget(sessionId));
    // The agent's memory, by what holds it (memory.ts): once its first usage
    // scan and search sync have ended, and on its own clock from the start, so
    // an agent that never reaches its hub still says it.
    const logMemory = Effect.suspend(() =>
      Effect.logInfo(syncSection("memory line (heap walk)", memoryLine))
    );
    yield* Effect.forkScoped(
      fromPromise(() => Promise.all([scanner.scanned, search.synced])).pipe(
        Effect.andThen(logMemory)
      )
    );
    yield* Effect.forkScoped(
      Effect.sleep(MEMORY_LOG_INTERVAL).pipe(
        Effect.andThen(
          Effect.repeat(logMemory, Schedule.spaced(MEMORY_LOG_INTERVAL))
        )
      )
    );
    // A command runs as this process's child, so a restart kills it: none starts behind a raised fence.
    supervisor.declareFencedControl(
      CONTROL_RUN_COMMAND,
      (cwd, cmd, timeoutMs, workspace, run) =>
        runFollowedCommand(cwd, cmd, timeoutMs, workspace, run, ports),
      commandLane
    );
    // A cancel ends a command already running, so it is taken behind a raised fence too.
    supervisor.declareControl(CONTROL_CANCEL_COMMAND, async (runId) =>
      cancelCommand(runId)
    );
    // A workspace is cut in this process, so a restart would cut it too: none starts behind a raised fence.
    supervisor.declareFencedControl(
      CONTROL_WORKSPACE_CREATE,
      (cwd, id, projectId, account, at, first, begins) =>
        createWorkspace(
          {
            gettingStores: (workspaceId) =>
              ports.workspaceCut({
                kind: "workspace_cut",
                step: "stores",
                workspaceId,
              }),
            placeRows: (path, project) =>
              supervisor.fleet.placeClone(path, project),
          },
          cwd,
          id,
          projectId,
          account,
          at,
          first,
          begins
        ),
      workspaceCreateLane
    );
    // A place's first commit writes its folder: none starts behind a raised fence.
    supervisor.declareFencedControl(CONTROL_PLACE_REPO, (path) =>
      placeRepo(path)
    );
    // A folder of a project deleted for good, held to this machine's floor
    // (remove-folder.ts) after the hub held it to the project's places.
    supervisor.declareFencedControl(CONTROL_REMOVE_FOLDER, (asked) =>
      removeFolder(asked)
    );
    // The same rule asked before a delete's first removal runs: read only.
    supervisor.declareControl(
      CONTROL_REMOVE_FOLDER_REFUSAL,
      async (asked) => (await removalRefusal(asked)) ?? null
    );
    // Whether each checkout's folder stands, read at the register; each
    // one standing is recorded as seen there (seen-folders.ts).
    supervisor.declareControl(CONTROL_FOLDERS_STAND, (paths) =>
      foldersStand(paths)
    );
    // What a new session's folder is to its start: read only.
    supervisor.declareControl(CONTROL_FOLDER_STATE, (path) =>
      folderState(path)
    );
    // What this machine can tell of a folder a checkout is to point at: read only.
    supervisor.declareControl(
      CONTROL_FOLDER_LOOK,
      async ({ path, placeId, was }) => {
        const stands = await folderStands(path);
        return {
          stands,
          sameFolder: stands ? await sameFolderAs(path, was) : null,
          placed: stands ? await placedCopiesIn(placeId, path) : false,
        };
      }
    );
    // The checkout a folder is in, as a workspace cut there reads it: read only.
    supervisor.declareControl(CONTROL_REPO_ROOT, (path) => repoRoot(path));
    // The workspace whose session made a folder, which no session runs in outside its boundary: read only.
    supervisor.declareControl(
      CONTROL_CLONE_HOLDING,
      async (path) => (await workspaceHolding(path)) ?? null
    );
    // A place published to GitHub goes through the hub's remote first.
    supervisor.declareFencedControl(
      CONTROL_PLACE_PUSH,
      (path, projectId, dryRun) => placePush(path, projectId, dryRun)
    );
    supervisor.declareControl(CONTROL_WORKSPACE_BOUNDARY, workspaceBoundary);
    // An archive ends the workspace's stage first: nothing of it is left to
    // serve. A place's stage clone waits for its stage to sleep (stage.ts
    // `closingStages`).
    supervisor.declareControl(
      CONTROL_WORKSPACE_ARCHIVE,
      (asked) => closingStages(asked, archiveAsked),
      workspaceLane
    );
    // A closing workspace's `$TMPDIR/outputs/`, listed on this host with its
    // boundary killed first, before the hub archives it.
    supervisor.declareControl(
      CONTROL_WORKSPACE_OUTPUTS,
      workspaceOutputs,
      workspaceLane
    );
    // Either's files, read one a call, or carried when the project's folder
    // does not take them (host-scratch.ts).
    supervisor.declareControl(CONTROL_OUTPUT_READ, outputRead, workspaceLane);
    supervisor.declareControl(
      CONTROL_OUTPUTS_CARRY,
      carryOutputs,
      workspaceLane
    );
    // A host-scope delegate's `$TMPDIR/outputs/`, listed as it stands, and
    // its scratch dir removed once those are kept (host-scratch.ts).
    supervisor.declareControl(CONTROL_HOST_OUTPUTS, hostOutputs, workspaceLane);
    supervisor.declareControl(
      CONTROL_HOST_SCRATCH_REMOVE,
      removeHostScratch,
      workspaceLane
    );
    // A session's own folder at rest, holding nothing: removed, and cut
    // again as its session next starts (own-folders.ts).
    supervisor.declareControl(CONTROL_OWN_FOLDER_REST, (asked) =>
      supervisor.retireOwnFolder(asked)
    );
    supervisor.declareControl(CONTROL_OWN_FOLDER_RETIRE, (asked) =>
      supervisor.retireOwnFolder(asked)
    );
    // Begun, not awaited: nothing waits for it, and it never rejects.
    supervisor.sweepOwnFolders();
    // A project's folder moved here: its sessions' folders are cut from it there now.
    supervisor.declareControl(CONTROL_OWN_FOLDERS_POINT, (folders) =>
      supervisor.pointOwnFolders(folders)
    );
    // The hub's sweep: which folders under ~/.worktrees stand, so an
    // archived workspace whose clone is still there is closed again.
    supervisor.declareControl(CONTROL_WORKSPACE_CLONES, worktreeFolders);
    // The same sweep: what an archived workspace still has here by its id.
    supervisor.declareControl(CONTROL_WORKSPACE_FOLDERS, workspaceFolders);
    // A finished turn's push: which of the session's commands only serve.
    supervisor.declareControl(CONTROL_SESSION_SERVERS, (instanceId) =>
      supervisor.servers(instanceId)
    );
    // An archive whose unlanded work a person let go: a carry first.
    supervisor.declareControl(
      CONTROL_WORKSPACE_DISCARD,
      (asked) => closingStages(asked, discardWorkspace),
      workspaceLane
    );
    // The same of one nobody let go: it goes only if it can be made again.
    supervisor.declareControl(
      CONTROL_WORKSPACE_PUT_AWAY,
      (asked) => closingStages(asked, putAwayWorkspace),
      workspaceLane
    );
    // A workspace whose items have all ended: what their sessions left
    // running in its boundary ends, the boundary and the sessions running on
    // (hub workspaces.ts `settle`).
    supervisor.declareControl(
      CONTROL_WORKSPACE_WORK_END,
      ({ id, instanceIds }) => supervisor.endFinishedWork(id, instanceIds),
      workspaceLane
    );
    // The hub's gh connections (hub connections.ts): the accounts this
    // machine's gh is signed in to, and one account's token, read each time.
    supervisor.declareControl(CONTROL_GH_ACCOUNTS, () => ghAccounts());
    supervisor.declareControl(CONTROL_GH_TOKEN, ghAccountToken);
    // The New session form's repository picker: what this machine's gh sees.
    supervisor.declareControl(CONTROL_GH_REPOS, () => ghRepos());
    // One pasted URL's repository: each in a lane of its own, so a page
    // slow to answer never holds the next paste behind it.
    supervisor.declareControl(
      CONTROL_GH_REPO,
      ghRepo,
      (control) => `${CONTROL_GH_REPO}:${control.requestId}`
    );
    // A session's forge write, or a landing's pull or merge request
    // (forges/forge.ts): made here with this machine's own sign-in.
    supervisor.declareControl(CONTROL_GIT_POST, gitPost);
    // A forge connection's tool call that puts commits on a branch, judged
    // before the hub makes it (forge-judge.ts): each in a lane of its own.
    supervisor.declareControl(
      CONTROL_JUDGE_FORGE_TOOL,
      judgedTool,
      (control) => `${CONTROL_JUDGE_FORGE_TOOL}:${control.requestId}`
    );
    // A pull request or an issue as its forge says it now, and which forge a
    // repository is on (forges/forge.ts): read here with this machine's own
    // sign-in.
    supervisor.declareControl(CONTROL_FORGE_READ, forgeRead);
    // A project's browser (browser/browsers.ts): started or woken on its
    // machine's host, stopped, removed; the whole list told on each change.
    supervisor.declareFencedControl(BROWSER_START, (args) =>
      startBrowser(ports, args)
    );
    supervisor.declareControl(BROWSER_STOP, async ({ key }) =>
      stopBrowser(ports, key)
    );
    supervisor.declareControl(BROWSER_REMOVE, async ({ key }) =>
      removeBrowser(ports, key)
    );
    // The person takes a browser over privately and hands it back
    // (browser/shield.ts); a take-over with no view for two minutes is
    // handed back here, and the hub told.
    supervisor.declareFencedControl(BROWSER_SHIELD, (args) =>
      shieldBrowser(ports, args)
    );
    supervisor.declareControl(BROWSER_HANDBACK, async ({ key }) =>
      handBackBrowser(ports, key)
    );
    // A sign-in given to every project (browser/sign-in-browsers.ts): read
    // from the browser it was made in, and taken or given up by each other.
    supervisor.declareControl(BROWSER_SIGN_IN_READ, async ({ key }) =>
      readForHub(ports, key)
    );
    supervisor.declareControl(BROWSER_SIGN_INS, async (args) =>
      carrySignIns(ports, args)
    );
    // A browser ask as it parks: the asking door's page on the asked origin,
    // which a take-over brings to the front (browser/shield.ts).
    supervisor.declareControl(BROWSER_PAGE, askedPage);
    // The person's view of a browser, through the hub (hub
    // browser-routes.ts): the machine's one browser listener, and a neko
    // session of its own for each viewer.
    supervisor.declareControl(BROWSER_LISTEN, async (args) =>
      listenBrowsers(args, ports)
    );
    supervisor.declareControl(BROWSER_VIEWER_TOKEN, async ({ key }) =>
      viewerSession(ports, key)
    );
    // The machine's browsers whole, as its records hold them: what the hub
    // reads as the machine registers (its take-overs are the machine's own).
    supervisor.declareControl(BROWSER_ROWS, () => browserFrame(ports));
    supervisor.declareControl(BROWSER_VIEWERS, ({ count, key }) => {
      browserViewers(key, count);
      console.info(
        `[browser] ${key}: the hub counts ${count} view${count === 1 ? "" : "s"}`
      );
      return Promise.resolve(true);
    });
    // ── Passkey proximity relay ────────────────────────────────────────
    // Inject side: receives relayed BLE adverts from the hub. One the
    // take-over's passkey bridge is waiting for goes to it, which meets the
    // phone on the caBLE tunnel (passkey-bridge.ts); any other is written
    // into the machine's virtual HCI adapter so Chromium's caBLE discovery
    // sees it (passkey-inject.ts). A browser container's start brings the
    // adapter up (container-host.ts); an advert brings it up again if it was
    // lost.
    supervisor.declareControl(BROWSER_INJECT_ADVERT, async (args) => {
      const { key, serviceData, capturedAt, sourceMachineId } = args;

      // Drop stale adverts.
      if (Date.now() - capturedAt > PASSKEY_ADVERT_MAX_AGE_MS) {
        return true;
      }
      const data = Buffer.from(serviceData, "base64");
      if (await heardPasskeyAdvert(key, data)) {
        return true;
      }
      // Heard on this machine's own radio: its Chromium hears it there too.
      if (sourceMachineId === machineIdValue) {
        return true;
      }
      if (!vhciAvailable()) {
        throw new Error(
          "Passkey relay needs the hci_vhci kernel module. Run: sudo modprobe hci_vhci"
        );
      }
      await passkeyInjector.inject(data);
      console.info(`[passkey] injected advert for ${key} (${data.length}B)`);
      return true;
    });

    supervisor.declareControl(BROWSER_PASSKEY_ANSWER, async (args) => {
      await answerPasskey(args);
      return true;
    });

    supervisor.declareControl(BROWSER_PASSKEY_REFUSE, async ({ key }) => {
      await refusePasskey(key);
      return true;
    });

    // Capture side: scan for the phone's FIDO BLE advert while the hub
    // asks (passkey-capture.ts `PasskeysLayer`).
    supervisor.declareControl(PASSKEY_SCAN_START, async ({ key }) => {
      if (!(await PasskeyCapture.available())) {
        throw new Error("No BLE scanner available on this machine");
      }
      await passkeyCapture.start(key);
      console.info(`[passkey] BLE scan started for ${key}`);
      return true;
    });
    supervisor.declareControl(PASSKEY_SCAN_STOP, ({ key }) => {
      passkeyCapture.stop(key);
      console.info(`[passkey] BLE scan stopped for ${key}`);
      return Promise.resolve(true);
    });
    // The fleet's stream relay, when this machine runs it (browser/relay.ts):
    // started, stopped, its certificate renewed; read back from its container.
    supervisor.declareFencedControl(RELAY_START, async (args) =>
      startRelay(ports, args)
    );
    supervisor.declareControl(RELAY_STOP, () => stopRelay(ports));
    supervisor.declareControl(RELAY_REMOVE, () => removeRelay(ports));
    supervisor.declareControl(RELAY_RENEW, (args) => renewRelay(ports, args));
    // The relay's journey (hub relay-journey.ts): its certificate issued, the
    // runtime read, and a binding from here through it.
    supervisor.declareControl(RELAY_CERTIFY, certifyRelay);
    supervisor.declareControl(RELAY_RUNTIME, () => relayRuntimeRead());
    supervisor.declareControl(RELAY_PROVE, ({ urls }) => proveRelay(urls));
    yield* Effect.forkScoped(
      Effect.promise(() =>
        watchRelay(ports).catch((error: unknown) =>
          console.warn(`[relay] not read back: ${String(error)}`)
        )
      )
    );
    // Live components: a workspace's stage, started or woken, and a sheet's stories (stage.ts).
    // A stage starts on its first use, never at this start (stage.ts `endStages`);
    // one in a boundary that is handed over starts again in the new one (stage.ts `moveStages`).
    moveServersWith(moveStages);
    // A design folder's stage, started or woken, its pages compiled (stage.ts `ensureDesign`).
    supervisor.declareFencedControl(
      STAGE_DESIGN,
      (ref, look) => waitedOn(() => ensureDesign(ports, ref, look)),
      stageLane("design")
    );
    // A canvas's first states file, and (`{ file, files }`) every states file whose report it reads; `opening` as the canvas is made.
    supervisor.declareFencedControl(
      STAGE_ENSURE,
      (ref, named) =>
        waitedOn(() =>
          typeof named === "string"
            ? ensureStage(ports, ref, named)
            : ensureStage(
                ports,
                ref,
                String(named.file),
                named.files,
                named.opening === true
              )
        ),
      stageLane("ensure")
    );
    // A design graph built for the views that only show it, or its build said to stand (stage.ts `buildStage`); and files of that build the hub doesn't hold yet.
    supervisor.declareFencedControl(
      STAGE_BUILD,
      (ref, ask) => buildStage(ports, ref, ask),
      stageBuildAskLane
    );
    supervisor.declareFencedControl(
      STAGE_BUILD_FILES,
      (ref, ask) => stageBuildFiles(ports, ref, ask),
      stageBuildLane
    );
    // A deleted design graph's build removed from this machine, never waking a stage (stage.ts `dropStageBuild`).
    supervisor.declareFencedControl(
      STAGE_BUILD_DROP,
      (ref, ask) => dropStageBuild(ports, ref, ask),
      stageBuildLane
    );
    // A stage warmed for a design graph the person is to open: answered at once, the warm-up run after and never failing (stage.ts `warmStage`).
    supervisor.declareFencedControl(STAGE_WARM, (ref, warm) => {
      warmStage(ports, ref, warm);
      return Promise.resolve();
    });
    // A sheet's story file written by its stage: a story's args, a story added, duplicated, removed or moved, the person's and the agent's alike.
    supervisor.declareFencedControl(
      STAGE_WRITE,
      (ref, write) => writeSheet(ports, ref, write),
      stageLane("write")
    );
    // A clicked element traced by its workspace's stage for Tune: where each value is set, its steps, and what each scope writes.
    supervisor.declareFencedControl(
      STAGE_TUNE,
      (ref, dir, ask) => traceTune(ports, ref, dir, ask),
      stageLane("tune")
    );
    // The pins whose files the hub has yet to move in, as this machine registers and on each sweep: every other one let go.
    supervisor.declareControl(STAGE_PINS, keepPins);
    // A served preview's page as its author has it, drawn on its workspace's
    // own server; let go where it runs once the hub lets it go.
    supervisor.declareFencedRead(STAGE_PICTURE, (signal, ref, ask) =>
      waitedOn(() => drawServed(ports, ref, ask, signal))
    );
    // A preview or a page drawn as the panel draws it, for artifact_read's
    // png (artifact-picture.ts); let go where it runs once the hub lets it go.
    supervisor.declareFencedRead(ARTIFACT_PICTURE, (signal, options) =>
      waitedOn(() => drawArtifact(options, signal))
    );
    // The elements an agent asks about, looked for on the page as the panel
    // draws it (artifact-picture.ts); let go once the hub lets it go.
    supervisor.declareFencedRead(ARTIFACT_FIND, (signal, ask) =>
      findInArtifact(ask, signal)
    );
    // A design folder's tree whose artifact is gone, let go.
    supervisor.declareControl(STAGE_UNPIN, unpin);
    // A canvas drawn by the daemon's own Chromium when no panel has drawn it
    // (stage-render.ts); let go where it runs once the hub lets it go, which
    // answers what it drew by then.
    supervisor.declareFencedRead(STAGE_RENDER, (signal, ref, ask) =>
      waitedOn(() => renderStage(ports, ref, ask, signal))
    );
    // A workspace's components, read from its source (design-map), no stage started.
    supervisor.declareFencedControl(
      STAGE_COMPONENTS,
      (ref, query) => stageComponents(ref, query ?? {}),
      stageLane("components")
    );
    // A preview's server, started or woken and kept up in its workspace or place (stage.ts): the one the person is served.
    supervisor.declareFencedControl(
      STAGE_SERVE,
      (ref, serve) => waitedOn(() => ensureServed(ports, ref, serve)),
      stageLane("serve")
    );
    // A preview's server no artifact is served from any more, stopped.
    supervisor.declareControl(STAGE_SERVE_STOP, (workspace, port) =>
      Promise.resolve(stopServed(workspace, port))
    );
    // A check that names another machine: the commit leaves here, and arrives there.
    supervisor.declareControl(
      CONTROL_WORKSPACE_BUNDLE,
      workspaceBundle,
      workspaceLane
    );
    // A folder workspace's landing: its change set read, then put into its
    // folder by this agent, outside every wall.
    supervisor.declareFencedControl(CONTROL_WORKSPACE_CHANGES, (ref) =>
      workspaceChanges(ref)
    );
    // Before a live workspace's unlanded commits are read, origin's branches.
    supervisor.declareControl(CONTROL_WORKSPACE_ORIGIN, (ref) =>
      workspaceOrigin(ref)
    );
    supervisor.declareFencedControl(CONTROL_WORKSPACE_LAND, workspaceLand);
    supervisor.declareFencedControl(
      CONTROL_WORKSPACE_AT,
      (ref, base, at, from) => workspaceAt(ref, base, at, from),
      workspaceLane
    );
    // Host checks are gone (2026-10-16): the checkouts a crashed run of one
    // left under ~/.cawco/host-checks go, as the agent's start once cleared them.
    yield* Effect.promise(() =>
      rm(join(homedir(), ".cawco", "host-checks"), {
        recursive: true,
        force: true,
      }).catch((error: unknown) =>
        console.warn(
          `[agent] ~/.cawco/host-checks was not removed: ${String(error)}`
        )
      )
    );
    // A delegate's inputs: read here for a parent here, written here into a workspace here.
    supervisor.declareControl(CONTROL_INPUTS_ADMIT, admitInputs);
    supervisor.declareControl(CONTROL_INPUTS_COPY, copyInputs);
    supervisor.declareControl(CONTROL_INPUTS_LIST, listInputs);
    supervisor.declareControl(CONTROL_INPUTS_READ, readInputs);
    supervisor.declareControl(CONTROL_INPUTS_ROOM, roomInputs);
    supervisor.declareControl(CONTROL_INPUTS_WRITE, writeInputs);
    supervisor.declareControl(CONTROL_INPUTS_CLEAR, clearInputs);
    // A picture artifact_read drew, kept in a workspace here by the same writer.
    supervisor.declareControl(CONTROL_WORKSPACE_SAVE, savePicture);
    // Story files in a checkout no workspace holds.
    supervisor.declareControl(CONTROL_MOCKS_PLACE, placeMocks);
    // A project move's steps (move.ts). Each runs as this process's child, so
    // none starts behind a raised fence: held until it falls (`declareFencedControl`).
    supervisor.declareControl(CONTROL_MOVE_INSPECT, moveInspect);
    supervisor.declareControl(
      CONTROL_MOVE_REMOTE_CREDENTIAL,
      moveRemoteCredential
    );
    supervisor.declareFencedControl(
      CONTROL_MOVE_PREPARE,
      movePrepare,
      moveLane
    );
    supervisor.declareFencedControl(
      CONTROL_MOVE_SNAPSHOT,
      moveSnapshot,
      moveLane
    );
    supervisor.declareFencedControl(
      CONTROL_MOVE_CLONE,
      (request) => moveClone(request, ports),
      moveLane
    );
    supervisor.declareFencedControl(
      CONTROL_MOVE_LFS,
      (request) => moveLfs(request, ports),
      moveLane
    );
    supervisor.declareControl(CONTROL_MOVE_CANCEL, moveCancel);
    // A project's folder moved, files and all (folder-move.ts, folder-carry.ts).
    supervisor.declareControl(
      CONTROL_FOLDER_MOVE_READ,
      folderMoveRead,
      folderMoveReadLane
    );
    supervisor.declareFencedControl(
      CONTROL_FOLDER_MOVE_RENAME,
      folderMoveRename,
      folderMoveLane
    );
    supervisor.declareFencedControl(
      CONTROL_FOLDER_MOVE_COPY,
      (ask) => folderMoveCopy(ask, ports.folderMoveProgress),
      folderMoveLane
    );
    supervisor.declareFencedControl(
      CONTROL_FOLDER_MOVE_PLACE,
      folderMovePlace,
      folderMoveLane
    );
    supervisor.declareFencedControl(
      CONTROL_FOLDER_MOVE_REMOVE,
      (ask) => folderMoveRemove(ask, ports.folderMoveProgress),
      folderMoveLane
    );
    supervisor.declareControl(CONTROL_GIVE_UP_STORE, giveUp);
    supervisor.declareControl(CONTROL_TRUST_ORIGIN, trustOrigin);
    supervisor.declareControl(CONTROL_NAME_CONVERSATIONS, (ran) =>
      supervisor.nameConversations(ran)
    );
    supervisor.declareControl(
      CONTROL_FOLDER_MOVE_DROP,
      folderMoveDrop,
      folderMoveDropLane
    );
    supervisor.declareFencedControl(
      CONTROL_FOLDER_SESSIONS_CARRY,
      carryConversations,
      folderMoveLane
    );
    // Stopped where they run once the hub lets them go (CONTROL_ABANDON).
    supervisor.declareRead(
      CONTROL_SEARCH_TRANSCRIPTS,
      (signal, query, options) => search.search(query, options, signal)
    );
    supervisor.declareRead(CONTROL_TRANSCRIPT_TURNS, (signal, query) =>
      search.turns(query, signal)
    );
    supervisor.declareRead(CONTROL_TRANSCRIPT_PLACES, (signal, query) =>
      search.places(query, signal)
    );
    supervisor.declareRead(CONTROL_COMMIT_MAKERS, (signal, ask) =>
      search.commitMakers(ask, signal)
    );
    supervisor.declareRead(CONTROL_QUERY_TRANSCRIPTS, (signal, ask) =>
      search.query(ask, signal)
    );

    phase("connecting");
    yield* Effect.logInfo(
      `cawco agent ${identity.machineId} connecting to ${url}`
    );
    const sessions = sessionsReader(supervisor);
    // A launch asks for its credential and account as it starts; the asks
    // outlive any one connection, as the supervisor does.
    const launchAsks = new LaunchAsks(identity.machineId);
    supervisor.launchGrant = (payload, workplace) =>
      launchAsks.ask(payload, workplace);
    // The connection — and only the connection — is what the loop re-enters.
    // The supervisor above it keeps its sessions and the scanner keeps its
    // dedup set across every reconnect; an interrupt still unwinds through this
    // to the supervisor's release, so a signalled daemon drains between turns.
    yield* reconnecting(
      (markLive) =>
        Effect.scoped(
          attach(
            scanner,
            supervisor,
            updater,
            identity,
            hubUrl,
            sessions,
            launchAsks,
            ports,
            hubLine,
            markLive
          )
        ),
      (reason) => new ConnectionLost({ url: hubUrl, reason }),
      {
        hubAnswers: () =>
          fromPromise(async () => {
            const base = toHttpBase(hubUrl);
            if (!base) {
              return false;
            }
            const read = await hubIdAt(base);
            return read.kind === "answered" && read.value !== undefined;
          }).pipe(
            // A probe that threw is no answer: the wait goes on.
            Effect.orElseSucceed(() => false)
          ),
        ...(rediscover && {
          rediscover: {
            onTrigger: () =>
              fromPromise(async () => {
                const winner = await rediscoverHub({
                  log: (line) => runSync(Effect.logInfo(line)),
                });
                if (winner) {
                  hubUrl = toWsUrl(winner);
                }
              }).pipe(
                // A rediscovery attempt that throws (a probe rejecting oddly, a
                // malformed tailscale JSON) must never take the reconnect loop
                // down with it — worst case is the pinned URL simply stays put
                // and the backoff series it was already running continues.
                Effect.catch((error) =>
                  Effect.logWarning(
                    `rediscovery failed: ${String(error.cause)}`
                  )
                )
              ),
          },
        }),
      }
    );
  }).pipe(Effect.scoped);

/**
 * Runs {@link startDaemon} until the process is signalled — how a daemon
 * normally ends, on a deliberate restart or a machine going down. Interrupting
 * the fiber runs the supervisor's drain first, so the sessions it owns stop
 * between turns instead of mid-tool. A second signal arrives with the handler
 * already gone, and kills the daemon the usual way.
 */
export const runDaemon = (rediscover = false): void => {
  // The redaction store still in the runtime dir, a tmpfs every reboot
  // empties, moved to disk before the first line is redacted, which reads
  // it (runtime-dir-move.ts). One that cannot move fails the start.
  moveRedactionStores();
  // No log line prints a session credential.
  redactConsole();
  // CawCo's own folders are this user's alone, an install made under a
  // looser umask included (core folders.ts).
  keepFoldersPrivate((line) => console.info(line));
  // The folders of its private files are there before a workspace that hides
  // them is started (private-files.ts).
  keepPrivatePlaces();
  // A stall of its loop names what held it (loop-watch.ts), the transcript
  // index's steps among what it can name. A run of holds, or a busy minute
  // (every thread's: its file reads run on Bun's pool threads), profiles its
  // main thread into its data dir, as SIGUSR2 does on the owner's ask, and a
  // line a minute says its CPU and reads (core loop-profile.ts).
  const profiler = createLoopProfiler({
    who: "agent",
    dir: cawcoDataDir(),
    sleep: (ms) => Bun.sleep(ms),
    busyProcessPercent: AGENT_BUSY_PERCENT,
  });
  watchLoop((line) => console.warn(line), { held: profiler.held });
  loopMinute({
    who: "agent",
    profiler,
    every: (_name, ms, run) => {
      const timer = setInterval(run, ms);
      timer.unref();
      return () => clearInterval(timer);
    },
  });
  process.on("SIGUSR2", () => {
    detach(profiler.take("the owner asked (SIGUSR2)"), "agent CPU profile");
  });
  // Started without the fetch cap (by hand): the streams it relays can hold
  // its own reads of the hub back, and it says so (core fetch-cap.ts).
  sayFetchCap("agent");
  setSectionMarker(syncSection);
  // A broken law crashes the agent (core invariant.ts): sessiond keeps the
  // sessions' processes across its restart.
  crashOnBrokenLaw((code) => process.exit(code));
  // The JDK every workspace's Maestro runs on, looked for once (core
  // workspace-needs.ts `hostJavaHome`).
  hostJavaHome();
  const daemon = runFork(
    // First, the agent's claim to its sockets: one that finds another live
    // agent's there fails the start below, having touched nothing of its
    // (hub-git.ts). Held until everything after it has ended.
    serveHubCredential.pipe(
      // A daemon before this one that was killed or crashed left its logins
      // waiting; nothing else could ever end them. Ended before the daemon
      // starts, so no login of this one is mistaken for one of those.
      Effect.andThen(endOrphanedSignIns()),
      // Never rejects: what it cannot judge it leaves and says.
      Effect.andThen(fromPromise(() => removeCawcoSessionConfigs())),
      // Before anything can start a harness server: each account's OpenCode
      // data home still in the runtime dir, a tmpfs every reboot empties,
      // moved to disk (runtime-dir-move.ts). One that cannot move fails the
      // start below, and its service manager starts the agent again.
      Effect.andThen(moveOpencodeAccountHomes),
      // Before anything can start a session: the machine's copies of the
      // fleet's hooks in the shape their readers read (hook-fields-move.ts),
      // so no session starts without them. One that cannot be written fails
      // the start below.
      Effect.andThen(moveHookFields()),
      // Before anything reads a harness record, and before the fold below
      // writes the Claude Code sidecar: CawCo's records that earlier versions
      // kept in the person's agent config dirs moved into its data dir
      // (harness-records-move.ts). One that cannot be moved fails the start
      // below.
      Effect.andThen(moveHarnessRecords()),
      // Before anything can sync the fleet: the sidecar the agent kept before
      // CawCo was named CawCo folded into the current one
      // (fleet-sidecar-move.ts), so only the current one is ever read. One
      // that cannot be written fails the start below.
      Effect.andThen(moveLegacyFleetSidecar()),
      Effect.andThen(startDaemon(rediscover)),
      Effect.scoped,
      // Any failure of the start, a step's rejection or a defect alike.
      Effect.catchCause((cause) => {
        if (Cause.hasInterruptsOnly(cause)) {
          return Effect.failCause(cause);
        }
        const error = thrownOf(cause);
        return Effect.logError(
          `[daemon] ${error instanceof Error ? error.message : String(error)}`
        ).pipe(
          // Ended here, not left to end: work begun before the failure keeps
          // the process up with no hub connection, and its service manager
          // starts it again only once it ends. On 2026-10-26 one whose
          // gateway could not listen stayed up, never registering, until its
          // rig gave up two minutes later.
          Effect.andThen(Effect.sync(() => process.exit(1)))
        );
      })
    )
  );
  const drain = (signal: NodeJS.Signals): void => {
    process.off(signal, drain);
    noteEndAsked();
    detach(
      runPromise(Fiber.interrupt(daemon)).then(() => process.exit(0)),
      "runPromise"
    );
  };
  process.on("SIGINT", drain).on("SIGTERM", drain);
  // However the daemon ends, a `claude auth login` it holds ends with it.
  process.on("exit", () => {
    endSignIns();
    endProviderSignIns();
    endToolSignins();
    endAgySignins();
  });
  // Said, then ended: a throw nothing caught may be a listener's error
  // event, and an agent that carried on past one stayed up without serving
  // it (core listeners.ts). Its service manager starts it again.
  process.on("unhandledRejection", (reason: unknown) =>
    endProcess("[daemon] unhandledRejection", reason)
  );
  process.on("uncaughtException", (reason: Error) =>
    endProcess("[daemon] uncaughtException", reason)
  );
};
