/**
 * Owns every live session on this machine — across every harness — and pumps
 * their neutral frames at the hub. Harness-agnostic: the git worktrees, side
 * spin-offs, busy tracking, bootstrap clone and the routing live here; the actual
 * sessions are {@link HarnessSession}s produced by the adapters in
 * `./harnesses`. Nothing here interprets a harness's own event — frames go out
 * as neutral messages, with the harness's `raw` event riding along.
 */

import { hostname } from "node:os";
import { dirname } from "node:path";
import { isGone } from "@cawco/core/absent";
import { RESOLVE_PERMISSION, WITHDRAW_PERMISSION } from "@cawco/core/ask-tools";
import type { AskAnswer } from "@cawco/core/asks";
import {
  mergeHolds,
  RESTART_HOLD_MS,
  type RestartHold,
  waitingWords,
} from "@cawco/core/binary-updates";
import { type Bounded, readWithin } from "@cawco/core/bounded";
import { SignInPageMoved } from "@cawco/core/browser";
import { CANVAS_SCREEN_CLOSE, CANVAS_SCREEN_OPEN } from "@cawco/core/canvas";
import { CAWCO_ENV, readEnv } from "@cawco/core/cawco-env";
import type { CutCommand } from "@cawco/core/commands/controls";
import { CONTROL_RUN_COMMAND } from "@cawco/core/commands/controls";
import {
  CONTROL_READ_CONTINUATION,
  readContinuation,
} from "@cawco/core/continuation-read";
import { isControlOf } from "@cawco/core/control-args";
import type {
  AddressedControl,
  Control,
  ControlArgs,
  ControlName,
  ControlResult,
} from "@cawco/core/control-table";
import { SHELL_TOOLS } from "@cawco/core/delegate-types";
import { detach } from "@cawco/core/detach";
import { lookUntil } from "@cawco/core/effect/poll";
import type { MachineInbound, MachineSend } from "@cawco/core/envelopes";
import {
  FLEET_DELTA,
  FLEET_STATUS,
  type SessionInstruction,
} from "@cawco/core/fleet";
import {
  CONTROL_PAUSE_FOR_MOVE,
  type PausedForMove,
} from "@cawco/core/folder-move";
import { makeFolder, rootScratch } from "@cawco/core/folders";
import type {
  AsleepFrame,
  CatalogMovedFrame,
  ControlRefusal,
  FramePayload,
  HarnessFailed,
  HarnessUnanswered,
} from "@cawco/core/frames";
import { folderGateId } from "@cawco/core/gateway-paths";
import type { AgentBusyReport, AgentNotice } from "@cawco/core/harness";
import {
  ACCOUNT_READ,
  BOUNDARY_RELAUNCH,
  CLI_OUTDATED,
  COMPACT_RELAUNCH,
  CONTAINERS_ENDED,
  CONTAINERS_UNTRACKED,
  CONTROL_FORGET_CREDENTIALS,
  CREDENTIAL_RELAUNCH,
  END_UNHEARD,
  isQuietNote,
  LEAK_ENDED,
  LEAK_FOUND,
  type LeakFound,
  LIMIT_REACHED,
  type LimitHolder,
  OTHERS_FOLDER,
  RATE_LIMIT_READ,
  ROOM_HELD,
  SESSION_DIR_READ,
} from "@cawco/core/harness";
import type { HarnessKind } from "@cawco/core/harness/kinds";
import { descriptorOf } from "@cawco/core/harness/kinds";
import {
  harnessesWith,
  type KeeperHarnessKind,
  traitsOf,
} from "@cawco/core/harness/traits";
import { GENERATE_IMAGE } from "@cawco/core/image-generation";
import { ownFolderLine, remindedContent } from "@cawco/core/injected";
import { isRecord } from "@cawco/core/is-record";
import { makeKeyedLock } from "@cawco/core/keyed-lock";
import { inFlight } from "@cawco/core/loop-watch";
import type { InboundRefusal } from "@cawco/core/machine-inbound";
import { machineLabel } from "@cawco/core/machine-names";
import { sessionScratchDir } from "@cawco/core/paths/workspace";
import {
  PREVIEW_START,
  PREVIEW_STOP,
  PreviewStartDown,
} from "@cawco/core/preview/protocol";
import { processArgs } from "@cawco/core/process-identity";
import type {
  FsPayload,
  HeartbeatAckPayload,
  IngestMark,
  LaunchGrant,
  SendPayload,
  SessionAddress,
  SpawnPayload,
  StopPayload,
} from "@cawco/core/protocol";
import {
  AGENT_BUSY,
  isGitUrl,
  repoIdentity,
  repoLeaf,
} from "@cawco/core/protocol";
import { type FailureKind, lastErrorKindOf } from "@cawco/core/relaunch";
import { SAFE_GIT, SAFE_GIT_SHELL } from "@cawco/core/safe-git";
import type {
  CarrySessionOutcome,
  CarrySessionRequest,
  EndedTask,
  GitChanges,
  HearsOf,
  RanConversation,
  WorkInFlight,
} from "@cawco/core/session/controls";
import {
  type CatalogDir,
  CONTROL_ABANDON,
  CONTROL_ACKNOWLEDGE_ADDRESS,
  CONTROL_CARRY_SESSIONS,
  CONTROL_FOLDER_CHANGED,
  CONTROL_FOLDER_FILE_SIDES,
  CONTROL_FOLDER_FILES,
  CONTROL_FOLDER_PATCH,
  CONTROL_FOLDER_WORK,
  CONTROL_GET_SESSION_INFO,
  CONTROL_GET_SESSION_MESSAGES,
  CONTROL_GIT_CHANGES,
  CONTROL_INTERRUPT,
  CONTROL_LIST_SESSIONS,
  CONTROL_QUERIES,
  CONTROL_READ_SESSION_CONTEXT,
  CONTROL_READ_TRANSCRIPT_WINDOW,
  CONTROL_RELOAD_PLUGINS,
  CONTROL_RENAME_SESSION,
  CONTROL_RESTLESS,
  CONTROL_SET_PERMISSION_MODE,
  CONTROL_SLEEP,
  CONTROL_SPIN_OFF_HELD,
  CONTROL_STORED_RUN,
  CONTROL_TAG_SESSION,
  CONTROL_WITHDRAW_SEND,
  CONTROL_WORK_IN_FLIGHT,
  DELETE_SESSION,
  type SessionListAsk,
} from "@cawco/core/session/controls";
import type {
  NeutralMessage,
  NeutralResultMessage,
  NeutralSessionInfo,
  SentMessage,
} from "@cawco/core/session-messages";
import {
  cacheMeasured,
  callsSaid,
  MESSAGES_HELD,
  MESSAGES_READ,
  MESSAGES_STORED,
  REPEATED_FAILURE,
  REPEATED_FAILURE_LIMIT,
} from "@cawco/core/session-messages";
import {
  SESSIOND_PROCESS_LIMIT,
  type SessiondLimit,
} from "@cawco/core/sessiond";
import { shellQuote } from "@cawco/core/shell-quote";
import { shortId } from "@cawco/core/short-id";
import { showsTurn } from "@cawco/core/shows-turn";
import { isDamagedRecord } from "@cawco/core/state-file";
import type { FrameProvenance, RegisterAckPayload } from "@cawco/core/stream";
import { alreadyIngested, resumeCursor } from "@cawco/core/stream";
import { deriveTitleFromFirstMessage } from "@cawco/core/title";
import { INSTALL_TOOL, LIST_TOOLS, type ToolStatus } from "@cawco/core/tools";
import { saidIn } from "@cawco/core/transcript-rules";
import { TURN_BEGIN_MS } from "@cawco/core/turn-cuts";
import { unhandled } from "@cawco/core/unhandled";
import { fleetRulesWords } from "@cawco/core/words/fleet-rules";
import { folderViewWords } from "@cawco/core/words/folder-view";
import { goesOnWords } from "@cawco/core/words/goes-on";
import { harnessWords } from "@cawco/core/words/harness";
import {
  END_UNHEARD_WORDS,
  limitSentence,
  roomHeldSentence,
} from "@cawco/core/words/harness-lines";
import { lastLines } from "@cawco/core/words/helpers";
import { ownConfigWords } from "@cawco/core/words/own-config";
import { restartHoldWords } from "@cawco/core/words/restart-hold";
import { stopRefusedWords } from "@cawco/core/words/session-ends";
import { processLimitSentence } from "@cawco/core/words/sessiond";
import { spawnWords } from "@cawco/core/words/spawn";
import { turnWords } from "@cawco/core/words/turns";
import { workWords } from "@cawco/core/words/work";
import type { SessionWorkplace } from "@cawco/core/workspace/controls";
import {
  CONTROL_WORKSPACE_WORK_END,
  CutCommitGone,
  CutNever,
  type OwnFolderPointed,
  type OwnFolderRetire,
  type OwnFolderRetired,
  type WorkspaceRef,
} from "@cawco/core/workspace/controls";
import {
  Context,
  Deferred,
  Effect,
  Exit,
  Layer,
  Schedule,
  Schema,
  Semaphore,
} from "effect";
import type { AgentPorts } from "./agent-ports";
import { answerWithFiles, withFiles } from "./attachments";
import { boundaryFor } from "./boundary/control";
import { hookArmed, refuseGone } from "./boundary/ensure";
import { sandboxOf } from "./boundary/sandboxes";
import type { Boundary } from "./boundary/state";
import { endSessionWork } from "./boundary/work";
import { closeBrowserDoor, forgetBrowserDoor } from "./browser/door";
import { closeCanvasScreen, openCanvasScreen } from "./canvas-screen";
import {
  type MovedTranscript,
  onCatalogMoved,
  readMoved,
} from "./catalog-index";
import {
  type ControlAnswer,
  type ControlLane,
  HARNESS_LANES,
  imageLane,
  type MachineControl,
  type MachineControls,
  workspaceLaneOf,
} from "./control-lanes";
import {
  deleteOwed,
  hearsOf,
  nameStores,
  noteDeleted,
  refuseShut,
  StoreUnread,
  startWaits,
} from "./conversation-store";
import { DaemonLinks } from "./daemon-links";
import { every, runPromise, runSync } from "./daemon-runtime";
import { reportDamaged } from "./damaged-records";
import { startUnwritten } from "./disk-full";
import { forgetFirstSession } from "./first-session";
import { FleetConverger } from "./fleet-converger";
import {
  folderChanged,
  folderFileSides,
  folderFiles,
  folderPatch,
  folderWork,
} from "./folder-changes";
import type { FrameSink } from "./frame-sink";
import { runFs } from "./fs";
import { gitLive, hostGit } from "./git/run";
import type {
  CarryHost,
  Harness,
  HarnessContext,
  HarnessSession,
  KeeperHarness,
  ServerHarness,
  SessionCarry,
  Takes,
  TranscriptSpan,
  TurnExtras,
} from "./harness";
import {
  HarnessRecoveryRefused,
  HeldProcessRefused,
  isKeeperHarness,
  isServerHarness,
  ReattachFailed,
  ReattachSilent,
  runControl,
  type ServerStopRequest,
  SessionAddressRefused,
} from "./harness";
import {
  installCredential,
  installOf,
  verifyHeldCredential,
} from "./harnesses/credential-controls";
import { Harnesses, type HarnessRegistry } from "./harnesses/service";
import { hostScratchReady } from "./host-scratch";
import { folderTurn, runHubCommand } from "./hub-command";
import { hubTakes, noteHubTakes } from "./hub-takes";
import { generateImage } from "./image-generation";
import { lookAtInstructions } from "./instruction-looks";
import { isDirectory } from "./is-directory";
import {
  type HeldProc,
  KeeperPool,
  type KeeperReading,
  withKeepers,
} from "./keepers";
import { endsOutright, KeptJobs, leftAsEnded } from "./kept-jobs";
import { forgetLaunchSkills, skillsRead } from "./launch-skills";
import { freshenView, ViewRefused } from "./layer";
import { endsWithSession, watchLeaks } from "./leak-watch";
import { createLeftRunning } from "./left-running";
import { LiveSessions } from "./live-sessions";
import { measureMemoryRoom } from "./machine-room";
import { type GateHome, type GateMember, mcpGateOf, mcpHost } from "./mcp-host";
import { retireInstalls } from "./mcp-install";
import { onFleetMcpMoved } from "./mcp-status";
import { gaugeGroup, gaugeTables } from "./memory";
import { noticeMessage } from "./notices";
import { onTrial } from "./on-trial";
import { noteTurnOpen, noteTurnOver } from "./open-turns";
import { Outbox } from "./outbox";
import { OwnFolders } from "./own-folders";
import { startPreview, stopPreview } from "./preview";
import { parseProcId, sessionOfProc } from "./proc-id";
import {
  forgetRevoked,
  rememberCredential,
  sessionCredentialOf,
} from "./redaction";
import { fromPromise, Rejected } from "./rejected";
import { removeTree } from "./remove-tree";
import {
  arrive,
  arriveStart,
  cutStartOver,
  holdNamed,
  keepAnswer,
  nameHeld,
  startLaunches,
} from "./request-record";
import { fenced, throughFence } from "./restart";
import { ranIn } from "./seen-folders";
import {
  beginEnding,
  containersEndedWords,
  containersUntrackedWords,
  endSessionContainers,
  finishEnding,
  openContainerDoors,
  sessionsOwedEnding,
} from "./session-containers";
import {
  type CredentialHolder,
  credentialEnv,
  freshCredential,
  holdCredential,
  letCredentialGo,
  replaceCredential,
  startedWay,
} from "./session-credential";
import { errorText, warn } from "./session-log";
import { hostGitProblem, isOthersFolder } from "./session-made";
import { sessionServers } from "./session-servers";
import {
  endProc,
  type KeeperRefused,
  keeperLimits,
  procEpoch,
} from "./sessiond-client";
import { SpinOffs } from "./spin-offs";
import {
  folderGone,
  mayMake,
  PlaceAway,
  refuseAwayCopy,
  refuseClosed,
  refuseMissing,
} from "./start-folder";
import {
  dropStartedWith,
  keepStartedWith,
  startedOtherwise,
  startsWith,
} from "./started-with";
import { StreamsSoFar } from "./stream-so-far";
import { endSaid, type TakeBack, takeBackFrom } from "./take-back";
import {
  forgetTaken,
  hasTaken,
  hasTakenAny,
  noteTaken,
  takenBy,
} from "./taken-sends";
import { installTool, probeTools } from "./tools";
import { beingCutIn, cutEnded } from "./workspace-cuts";
import { cloneRemoved, workspaceHolding } from "./workspace-records";

/** Every harness whose sessions live in a server that outlives the agent. */
const serverAdapters = (registry: HarnessRegistry): ServerHarness[] =>
  registry.all().filter(isServerHarness);

/** The sessions those servers say are running: their own word on their turns ({@link ServerCustody.busyInstances}). */
const serverBusyInstances = async (
  registry: HarnessRegistry
): Promise<string[]> =>
  (
    await Promise.all(
      serverAdapters(registry).map((adapter) => adapter.custody.busyInstances())
    )
  ).flat();

/** A send handed to its session here and not yet read ({@link SessionSupervisor} `#handed`). */
interface HandedSend {
  goesWith?: string;
  note?: { extras: TurnExtras; message: SentMessage };
  payload: SendPayload;
  storedAs?: string;
}

/** CawCo's reminder tags, which a note's own words may carry (the hub's presence line). */
const REMINDER_TAGS = /<\/?system-reminder>\n?/gu;

/** A quiet note's words as one reminder block holds them, which holds no other. */
const reminderWords = (content: SentMessage["message"]["content"]): string =>
  (typeof content === "string"
    ? content
    : content
        .flatMap((block) => (block.type === "text" ? [block.text] : []))
        .join("\n")
  )
    .replaceAll(REMINDER_TAGS, "")
    .trim();

/**
 * A surviving child one reattach has claimed, and what it decided about it.
 * `spec` is the spawn the hub sent for its session (server.ts `restore`),
 * whole: an attach runs under every option its launch ran under, from that
 * one source ({@link SessionSupervisor.#sessionContext}, the adapter's
 * `adopt`).
 */
/** What the hub said of a session taken back (its register ack, or the restore that names it). */
interface HubsWord {
  /** Its mark in the session's output, when it has one. */
  ingested: IngestMark | undefined;
  /** It never heard the session's turn end. */
  turnOpen: boolean;
}

interface Claimed {
  proc: { epoch: string; head: number; pid: number };
  /** Whether its turn was running when its ring was read. */
  running: boolean;
  spec: SpawnPayload;
}

/**
 * Whether a frame is an account reading: those name the launch that read
 * them, so the hub keeps each for the account that launch runs on and drops
 * one from a process its row has since replaced.
 */
/**
 * A main-thread message's shell calls, kept in `running` by tool use until
 * their results; answers whether one started.
 */
/** Why a stop ended a wait, in the words its `abort` was handed. */
const shellCallsOf = (
  message: NeutralMessage,
  running: Map<string, string>
): boolean => {
  if ("parent_tool_use_id" in message && message.parent_tool_use_id) {
    return false;
  }
  let started = false;
  for (const { id, input, name } of callsSaid(message)) {
    const command =
      SHELL_TOOLS.has(name) && isRecord(input) ? input.command : undefined;
    if (typeof command === "string") {
      running.set(id, command);
      started = true;
    }
  }
  if (message.type === "user" && Array.isArray(message.message.content)) {
    for (const block of message.message.content) {
      if (block.type === "tool_result") {
        running.delete(block.tool_use_id);
      }
    }
  }
  return started;
};

/**
 * Where a session runs, as its last start or attach set it: its harness, and,
 * when its commands run in a workspace's boundary, the boundary's pid, the
 * workspace, the policy its harness's reads are judged by, and its folder.
 */
interface Placed {
  boundaryPid?: number;
  cwd?: string;
  harness: HarnessKind;
  policy?: string;
  workspace?: string;
}

/**
 * Why `refusing` (a launch, a turn) of a bounded session is refused, in one
 * sentence, while an instruction file its harness reads from the clone
 * leads to a file the workspace does not read (core workspace-judge.ts
 * `judgeInstructions`), looked at from now on (instruction-looks.ts);
 * nothing when none does. A session outside any boundary is not judged.
 */
const instructionsRefused = async (
  placed: Placed | undefined,
  refusing: string
): Promise<string | undefined> => {
  if (!(placed?.policy && placed.cwd)) {
    return;
  }
  const verdict = await lookAtInstructions({
    policy: placed.policy,
    harness: placed.harness,
    cwd: placed.cwd,
    refusing,
  });
  return verdict.ok ? undefined : verdict.reason;
};

/** Refuses a message to a session whose workspace was closed under it. */
const refuseLost = async (placed: Placed | undefined): Promise<void> => {
  if (placed?.workspace && placed.cwd && (await cloneRemoved(placed.cwd))) {
    throw new Error(spawnWords.workspaceFolderLost(placed.cwd));
  }
};

/**
 * A frame that speaks for the session's account, which the hub takes only
 * from the launch it names (its `processGeneration`): a read of the account
 * (its catalog, its limits, its session's dir), or Claude Code's error in
 * the model's place, which the hub reads for a refusal of the account (hub
 * ask-routing.ts `settleRefusal`, which settles nothing for a frame naming no
 * launch). Without the error here, no refusal was ever settled: on
 * 2026-11-04 an account Anthropic refused (`oauth_org_not_allowed`) stayed
 * signed in, sessions were carried onto it, and a delegate's item failed.
 */
const speaksForAccount = (message: NeutralMessage): boolean =>
  (message.type === "system" &&
    (message.subtype === ACCOUNT_READ ||
      message.subtype === RATE_LIMIT_READ ||
      message.subtype === SESSION_DIR_READ)) ||
  (message.type === "assistant" &&
    !message.parent_tool_use_id &&
    message.error !== undefined);

/** How often a start waiting for memory measures the room again. Ours: the readings span 10 s, and a start held a few seconds past the room's return costs nothing. */
const ROOM_POLL_MS = 3000;

/**
 * What the runtime itself holds in `session`'s process that a stop would
 * lose ({@link HarnessSession.holding}); for a move's stop, then the work it
 * holds for later (`later`, {@link HarnessSession.heldForLater}), last, so
 * `later` means nothing else keeps it and a move may end it.
 */
const heldBy = (
  session: HarnessSession,
  forMove: boolean
): { why: string; later?: true } | undefined => {
  const held = session.holding(forMove);
  if (held) {
    return { why: held };
  }
  const later = forMove ? session.heldForLater() : [];
  return later.length > 0
    ? { why: waitingWords(later), later: true }
    : undefined;
};

/**
 * `work`, handed the cut a stop makes of it, held in `cuts` under
 * `instanceId` while it runs ({@link SessionSupervisor.dispatch}): the cut
 * fails with its words once it is made, and `work` waits on it where it can
 * be cut. A later one under the same id takes the place; each lets go only
 * of its own.
 */
const cuttableWhere = <A, E>(
  cuts: Map<string, Deferred.Deferred<never, Error>>,
  instanceId: string,
  work: (cut: Effect.Effect<never, Error>) => Effect.Effect<A, E>
): Effect.Effect<A, E> =>
  Effect.acquireUseRelease(
    Effect.sync(() => {
      const cutBy = Deferred.makeUnsafe<never, Error>();
      cuts.set(instanceId, cutBy);
      return cutBy;
    }),
    (cutBy) => work(Deferred.await(cutBy)),
    (cutBy) =>
      Effect.sync(() => {
        if (cuts.get(instanceId) === cutBy) {
          cuts.delete(instanceId);
        }
      })
  );

/** `wait` as one a stop can cut ({@link cuttableWhere}): the cut interrupts it and fails it with the cut's words. */
const cuttable = <A, E>(
  cuts: Map<string, Deferred.Deferred<never, Error>>,
  instanceId: string,
  wait: Effect.Effect<A, E>
): Effect.Effect<A, E | Error> =>
  cuttableWhere(cuts, instanceId, (cut) => Effect.raceFirst(wait, cut));

/** Cuts the wait `cutBy` holds ({@link cuttable}), with `why`. */
const cutWait = (
  cutBy: Deferred.Deferred<never, Error> | undefined,
  why: string
): void => {
  if (cutBy) {
    Deferred.doneUnsafe(cutBy, Exit.fail(new Error(why)));
  }
};

/** Read-only custody probes can be abandoned; an adoption keeps its claim until it settles. */
const custodyProbe = <T>(
  read: Promise<T>,
  signal?: AbortSignal
): Promise<T> => {
  if (!signal) {
    return read;
  }
  // The promise edge of the read raced against the abort, which fails it
  // with the abort's reason.
  const aborted = Effect.callback<never, unknown>((resume) => {
    if (signal.aborted) {
      resume(Effect.fail(signal.reason));
      return;
    }
    const cancel = () => resume(Effect.fail(signal.reason));
    signal.addEventListener("abort", cancel, { once: true });
    return Effect.sync(() => signal.removeEventListener("abort", cancel));
  });
  return runPromise(
    Effect.raceFirst(
      fromPromise(() => read),
      aborted
    )
  );
};

/**
 * How long one harness's session catalog may take within a machine's
 * listing: under the dashboard's 15s wait for the whole answer
 * (`CONTROL_TIMEOUT_MS`), so the harnesses that answered still reach it.
 */
const HARNESS_LISTING_MS = 10_000;

/** How often a start that waits for a turn's end looks at it ({@link SessionSupervisor.#turnEnded}). */
const TURN_END_LOOK_MS = 250;

/** How often an interrupt that waits for a turn to begin looks at it ({@link SessionSupervisor.#turnBegun}): well inside a model's first answer, so no command of the turn runs. */
const TURN_BEGIN_LOOK_MS = 20;

/**
 * A listed session with its first prompt as a title
 * ({@link NeutralSessionInfo.firstTitle}), derived once here so no reader
 * parses the prompt. Its summary keeps its words alone: Claude Code's is the
 * conversation's last message as stored where it wrote none, CawCo's reminder
 * in it and cut short (core `saidIn`).
 */
const titled = ({
  summary,
  ...info
}: NeutralSessionInfo): NeutralSessionInfo => {
  const firstTitle = info.firstPrompt
    ? deriveTitleFromFirstMessage(info.firstPrompt)
    : "";
  const said = summary ? saidIn(summary).trim() : "";
  return {
    ...info,
    ...(said ? { summary: said } : {}),
    ...(firstTitle ? { firstTitle } : {}),
  };
};

/** A call for a session this agent runs no process for: a control refusal of kind `not-running`. */
class NotRunning extends Schema.TaggedError<NotRunning>()("NotRunning", {
  instanceId: Schema.String,
}) {
  override get message(): string {
    return `no session ${this.instanceId}`;
  }
}

/** The line a session is told as it starts in a folder that another session made (core words/own-config.ts). */
const OTHERS_FOLDER_TOLD: SessionInstruction = {
  content: ownConfigWords.othersFolder,
  path: "this-folder.md",
};

/** Refuses a start in a folder that another session made on a harness that can't leave out the config there: one that can't start clean reads the folder's whatever it is told (descriptor `cleanStartRefused`). */
const refuseOthersFolder = (harness: HarnessKind): void => {
  const { cleanStartRefused, words } = descriptorOf(harness);
  if (cleanStartRefused !== null) {
    throw new Error(ownConfigWords.othersFolderRefused(words.name));
  }
};

/** Why a control was refused, typed (core frames.ts `ControlRefusal`), `message` its words. */
const refusalOf = (error: unknown, message: string): ControlRefusal => {
  if (error instanceof NotRunning) {
    return { kind: "not-running", message };
  }
  if (error instanceof CutCommitGone) {
    return { kind: "commit-gone", message };
  }
  if (error instanceof SignInPageMoved) {
    return { kind: "page-moved", landed: error.landed, message };
  }
  if (error instanceof StoreUnread) {
    return {
      kind: "store-unread",
      message,
      store:
        error.store === undefined
          ? null
          : { harness: error.harness, root: error.store },
    };
  }
  return {
    kind: "unknown",
    message,
    ...(error instanceof PreviewStartDown ? { down: error.down } : {}),
    ...(error instanceof PlaceAway ? { away: true } : {}),
    ...(error instanceof CutNever ? { final: true } : {}),
  };
};

/** How many requests the hub let go before they began here are kept, to refuse each as it begins. */
const LET_GO_KEPT = 256;

/** The end of a command's output: enough to name what happened, not a wall of it. */
const TAIL_LINES = 4;

const tail = (output: string): string =>
  lastLines(output.trim().split("\n"), TAIL_LINES, "\n");

/**
 * How long a session stays at rest before its processes are stopped: no turn
 * running, nothing it asked still open, nothing it runs in the background,
 * nothing it scheduled. Ours: half an hour is past any pause inside a piece of
 * work, and short enough that a day's finished sessions do not add up. A
 * session's harness, its MCP servers and their browsers stayed up for as long
 * as sessiond did; with about a dozen sessions working, 103 harness processes
 * and 136 MCP server sets were alive when the machine ran out of memory
 * (2026-10-04).
 */
const IDLE_SLEEP_MS = 30 * 60_000;

/** How often the sessions at rest are looked at. Ours: a minute is as fine as half an hour is read. */
const IDLE_SWEEP_MS = 60_000;

/**
 * {@link CONTROL_GIT_CHANGES}: exactly two read-only git commands in `cwd`.
 * `git status` refusing (exit 128: no work tree here) answers `{ repo: false }`;
 * a call that ran out or failed any other way answers `{ repo: "unread" }`.
 * In a workspace's clone, and in what its session made elsewhere
 * (workspace-records.ts `madeBy`), they run inside its boundary, as every git
 * call there does (`safe-git.ts`): its config and hooks are the workspace's to
 * write, and `git status` runs what they name (an fsmonitor, a filter). A
 * place is a person's own folder, whose protected config its boundary
 * cannot write (core workspace-policy.ts): there they run on the host.
 */
const gitChanges = async (dir: string, since: string): Promise<GitChanges> => {
  const workspace = await workspaceHolding(dir);
  const problem = workspace ? undefined : await hostGitProblem(dir);
  if (problem) {
    throw new Error(`git did not run in ${dir}: ${problem}`);
  }
  const git = async (args: string) =>
    workspace
      ? await runHubCommand(
          dir,
          `${SAFE_GIT_SHELL}git ${args}`,
          undefined,
          workspace
        )
      : await runHubCommand(dir, `${SAFE_GIT} ${args}`, undefined);
  const status = await git("status --porcelain");
  if (status.exitCode === GIT_NOT_A_REPO) {
    return { repo: false };
  }
  if (status.exitCode !== 0) {
    return unreadGit("status", status.exitCode);
  }
  const log = await git(
    `log --since=${shellQuote(since)} --name-status ${shellQuote("--format=%h %s")}`
  );
  if (log.exitCode !== 0) {
    return unreadGit("log", log.exitCode);
  }
  return {
    repo: true,
    status: status.stdout,
    log: log.stdout,
  };
};

/** git's own exit code for "not a git repository". */
const GIT_NOT_A_REPO = 128;

/** The exit code a command stopped for going quiet ends with (hub-command.ts). */
const COMMAND_TIMED_OUT = 124;

/** {@link gitChanges}' answer for a git call that ran out or failed in a way that does not say there is no repository. */
const unreadGit = (
  command: "status" | "log",
  exitCode: number
): GitChanges => ({
  repo: "unread",
  command,
  exitCode,
  ...(exitCode === COMMAND_TIMED_OUT ? { quiet: true as const } : {}),
});

/** A reason's own full stop, dropped where a sentence carries on after it. */
const FINAL_STOP = /\.$/u;

/** The machine-scoped session-catalog controls, routed to a harness. */
const CATALOG_METHODS = [
  CONTROL_LIST_SESSIONS,
  CONTROL_GET_SESSION_INFO,
  CONTROL_STORED_RUN,
  CONTROL_GET_SESSION_MESSAGES,
  CONTROL_READ_TRANSCRIPT_WINDOW,
  CONTROL_READ_CONTINUATION,
  CONTROL_RENAME_SESSION,
  CONTROL_TAG_SESSION,
  DELETE_SESSION,
] as const;

/** A session-catalog control ({@link CATALOG_METHODS}). */
type CatalogMethod = (typeof CATALOG_METHODS)[number];

/** Catalog control `K`'s handler: its arguments, run by the harness that keeps the conversation, answering the table's result. */
type CatalogControl<K extends CatalogMethod> = (
  adapter: Harness,
  ...args: ControlArgs<K>
) => Promise<ControlResult<K>>;

/** Every catalog control's handler, each under its own name. */
type CatalogControls = { [K in CatalogMethod]: CatalogControl<K> };

/**
 * The catalog controls that only read a stored conversation. Each waits for
 * a change of the same conversation already on its way (a rename, a tag, a
 * delete) and for nothing else: never for another read, of it or of any
 * other session, so a read of a transcript of hundreds of megabytes holds up
 * no other reader ({@link SessionSupervisor.dispatch}).
 */
const CATALOG_READS = [
  CONTROL_LIST_SESSIONS,
  CONTROL_GET_SESSION_INFO,
  CONTROL_STORED_RUN,
  CONTROL_GET_SESSION_MESSAGES,
  CONTROL_READ_TRANSCRIPT_WINDOW,
  CONTROL_READ_CONTINUATION,
  CONTROL_READ_SESSION_CONTEXT,
] as const;

/** Stored transcripts read at once ({@link SessionSupervisor.#transcriptRead}). Ours: the hub's settle reads ask four of a machine at once (server.ts `SETTLE_READS_PER_MACHINE`); a page's and Find's reads take the rest. */
const TRANSCRIPT_READS_AT_ONCE = 8;

/** How long the transcripts stay still before the hub is told they moved ({@link SessionSupervisor.#catalogMoved}). */
const CATALOG_QUIET_MS = 2000;
/** The longest moving transcripts go untold ({@link SessionSupervisor.#catalogMoved}). */
const CATALOG_TOLD_MS = 10_000;

/** A catalog read that took this long or longer says so in the log, with what it read. */
const CATALOG_SLOW_MS = 1000;

/** A catalog read that was slow, said in the log with what it read; nothing for a quick one. */
const catalogRead = (at: number, what: string): void => {
  const took = Date.now() - at;
  if (took >= CATALOG_SLOW_MS) {
    console.info(`[catalog] ${what}, read in ${took} ms`);
  }
};

/** The lane a catalog control takes: its conversation's, by its session key; the whole catalog's for a listing. */
const catalogLane = (
  control: Control<(typeof CATALOG_METHODS | typeof CATALOG_READS)[number]>
): string =>
  control.method === CONTROL_LIST_SESSIONS
    ? "catalog:list"
    : `catalog:${control.args[0]}`;

/**
 * The catalog's directory argument, whichever convention carried it: new
 * callers send a plain string, while dashboards and pre-rework callers send
 * the SDK's `{ dir }` options object. A mixed-age fleet speaks both, so both
 * are heard; anything else means no directory was named.
 */
const dirOf = (arg: CatalogDir | undefined): string | undefined =>
  typeof arg === "string" ? arg : (arg?.dir ?? undefined);

/**
 * Every stored conversation this machine could pick back up, with the moment
 * each one last changed. The mtime is the whole reason this carries more than
 * ids: the hub's `updatedAt` is the only per-session timestamp anywhere in the
 * fleet, nothing writes it while a session is talking, and so a row that has
 * been asleep since Tuesday can only say when the *bookkeeping* last touched
 * it. The catalog knows when the session itself last moved; sending it is what
 * lets a rail draw ages that differ from each other.
 *
 * `from` picks the catalogs: `disk`, the ones read from files, which the
 * register carries; `server`, the ones read from a harness's servers'
 * databases ({@link Harness.catalogFromServer}), read after the register
 * because that read can be slow. The hub judges no row by a server's catalog
 * (OpenCode's rows resume whatever it lists), so the register's is complete
 * without it.
 */
const resumableSessions = async (
  registry: HarnessRegistry,
  from: "disk" | "server"
): Promise<{ lastModified: number; sessionId: string }[] | undefined> => {
  const found: { lastModified: number; sessionId: string }[] = [];
  let sawAny = false;
  for (const adapter of registry
    .all()
    .filter((one) => one.catalogFromServer === (from === "server"))) {
    try {
      for (const info of await adapter.listSessions()) {
        found.push({
          sessionId: info.sessionId,
          lastModified: info.lastModified,
        });
      }
      sawAny = true;
    } catch (error) {
      warn(`could not read ${adapter.kind}'s session catalog: ${error}`);
      // A partial cross-harness catalog cannot prove that a conversation is gone.
      return undefined;
    }
  }
  return sawAny ? found : undefined;
};

/**
 * Owns every live session on this machine and pumps their messages at the hub.
 */
/** What the supervisor sends through, or hands to the work it starts: a command's queue, a preview's stage and browser. */
type SupervisorPorts = Pick<
  AgentPorts,
  | "borrowAsk"
  | "browsers"
  | "commandQueue"
  | "emit"
  | "inOwnFolder"
  | "machineId"
  | "stage"
  | "stageClone"
>;

/** The id every beat names `envelope` by while this machine holds it (request-record.ts `holdNamed`): a stop's request id, a send's uuid. */
const beatNameOf = (envelope: MachineInbound): string | undefined => {
  if (envelope.verb === "stop") {
    return envelope.payload.requestId;
  }
  if (envelope.verb === "send") {
    return envelope.payload.message.uuid;
  }
  return undefined;
};

/** An MCP gate a session holds, with the folder of one that is no workspace's. */
interface SessionGate {
  readonly home?: GateHome;
  readonly id: string;
}

/**
 * A session's MCP gate (mcp-gate.ts), which relays CawCo's server and each
 * remote fleet server with their headers and starts each fleet server with a
 * command at its first call, chrome-devtools through the gate id's browser
 * door: `workspace`'s, the one the session works in, else its own, in its
 * folder: the session's, or the folder's when one server of its harness
 * runs a folder's MCP servers for all its sessions (core `mcpPerFolder`). A
 * fenced session takes no fleet server: its gate is its own, with no folder,
 * which relays CawCo's server alone.
 */
const gateOf = (
  spec: SpawnPayload,
  workdir: string,
  workspace: string | undefined
): SessionGate => {
  if (spec.fence) {
    return { id: spec.instanceId };
  }
  if (workspace) {
    return { id: workspace };
  }
  return {
    id: traitsOf(spec.harness).mcpPerFolder
      ? folderGateId(workdir)
      : spec.instanceId,
    home: {
      path: workdir,
      ...(spec.projectId ? { projectId: spec.projectId } : {}),
    },
  };
};

/** What a session's process holds here while it runs, let go as it ends (`#letHoldGo`). */
interface ProcessHold {
  readonly credential: CredentialHolder;
  readonly gate: string;
  readonly member: GateMember;
}

export class SessionSupervisor {
  #stopSequence = 0;

  get stopSequence(): number {
    return this.#stopSequence;
  }

  resetStopSequence(): void {
    this.#stopSequence = 0;
  }

  receivedStop(sequence: number): void {
    this.#stopSequence = Math.max(this.#stopSequence, sequence);
  }
  #custodyState: AgentBusyReport["recovery"] = "recovering";
  #custodyError: string | undefined;
  #custodyEpoch = 0;
  /** The sessions whose custody is not decided yet, each let go as its own harness settles it. */
  #custodyInstances = new Set<string>();
  /**
   * The harness each undecided session's custody waits on, from the register
   * ack on ({@link custodyUnits}). Undefined before it: until the hub has
   * answered, no harness's custody is known.
   */
  #custodyHarnesses: Map<string, HarnessKind> | undefined;

  readonly #ports: SupervisorPorts;
  /** The harnesses its sessions run on ({@link Harnesses}). */
  readonly #harnesses: HarnessRegistry;

  constructor(ports: SupervisorPorts, harnesses: HarnessRegistry) {
    this.#ports = ports;
    this.#harnesses = harnesses;
    this.#kept = new KeptJobs(this.#keepers, (instanceId, notice) =>
      this.#sayToSession(
        instanceId,
        notice,
        this.#placed.get(instanceId)?.harness
      )
    );
    const host: CarryHost = {
      adopting: (instanceId) => this.#adopting.has(instanceId),
      awakeForMove: (instanceId, session) =>
        this.#awakeForMove(instanceId, session),
      drop: (instanceId, how) => this.#live.drop(instanceId, how),
      keep: (instanceId, takes) => this.#keep(instanceId, takes, "moved"),
      queued: (instanceId) => this.#queues.isBusy(instanceId),
      running: (instanceId) => this.#live.sessions.get(instanceId),
      takes: (instanceId, session) => this.#kept.takes(instanceId, session),
    };
    this.#carriers = new Map(
      harnesses.all().map((adapter) => [adapter.kind, adapter.carrier(host)])
    );
    const queues = this.#queues;
    // Each send handed to a process and not yet read is named on every
    // beat: the hub waits on it while the process holds it.
    nameHeld(() =>
      [...this.#handed.values()].flatMap((handed) => [...handed.keys()])
    );
    gaugeTables("supervisor", {
      asleep: this.#asleep,
      handed: this.#handed,
      queues: {
        get size() {
          return queues.busy().length;
        },
      },
      resumable: this.#resumable,
      ingested: this.#ingested,
      openAsks: this.#openAsks,
      unheardSettles: this.#unheardSettles,
      titles: this.#titles,
      failures: this.#failures,
      generations: this.#generations,
      placed: this.#placed,
    });
    // Each live session's own tables, summed by name across sessions.
    gaugeGroup("session", () => {
      const totals: Record<string, number> = {};
      for (const session of this.#live.sessions.values()) {
        for (const [name, size] of Object.entries(session.tables())) {
          totals[name] = (totals[name] ?? 0) + size;
        }
      }
      return totals;
    });
    for (const adapter of serverAdapters(this.#harnesses)) {
      adapter.custody.setCustodyReadiness(() =>
        this.harnessCustodyReady(adapter.kind)
      );
    }
    onFleetMcpMoved(() => this.#fleet.reportFleet());
    onCatalogMoved((moved) => this.#catalogMoved(moved));
    keeperLimits.on("limit", (message) => this.#limitReached(message));
    watchLeaks({
      targetOf: (procId, pid) => {
        const touched = this.#touched(procId, pid);
        return {
          ...touched,
          leftWords: new Map(
            touched.instanceIds.flatMap((instanceId) => {
              const harness = this.#placed.get(instanceId)?.harness;
              const words = harness && this.#harnesses.of(harness)?.leftBehind;
              return words ? [[instanceId, words] as const] : [];
            })
          ),
        };
      },
      sandboxOf,
      tell: (instanceId, id, content, found) =>
        this.#leakFound(instanceId, id, content, found),
      ended: (instanceIds, id) => this.#leakEnded(instanceIds, id),
    });
    every(
      "idle sweep",
      IDLE_SWEEP_MS,
      Effect.promise(() =>
        this.#sweepIdle().catch((error: unknown) =>
          warn(`the idle sweep failed: ${error}`)
        )
      )
    );
  }

  async removedSessionCustody(
    rows: { id: string; sessionId: string | null; cwd: string }[],
    claimed: string[]
  ): Promise<{ id: string; present: boolean | null }[]> {
    const server = serverAdapters(this.#harnesses)[0]?.custody;
    return await Promise.all(
      rows.map(async (row) => {
        try {
          if (row.sessionId) {
            if (!server) {
              throw new Error("No complete server-session reading available.");
            }
            return {
              id: row.id,
              present: await server.sessionPresent(row.sessionId, row.cwd),
            };
          }
          if (!server) {
            throw new Error("No complete runner reading available.");
          }
          const reading = await server.unclaimedRunners(row.cwd, claimed);
          return { id: row.id, present: reading.count === 0 ? false : null };
        } catch {
          return { id: row.id, present: null };
        }
      })
    );
  }
  /** The sessions this agent carries now, and their pulse (live-sessions.ts). */
  readonly #live = new LiveSessions({
    adopting: (instanceId) => this.#adopting.has(instanceId),
    sink: (frame) => this.sink(frame),
    ended: (instanceId) => this.#processEnded(instanceId),
    forget: (instanceId) => this.#forgetProcess(instanceId),
  });
  /** Each harness's carry of its sessions between accounts ({@link Harness.carrier}). */
  readonly #carriers: ReadonlyMap<HarnessKind, SessionCarry>;

  /** The stored sessions a register names, read from `from` ({@link resumableSessions}). */
  async resumableSessions(
    from: "disk" | "server"
  ): ReturnType<typeof resumableSessions> {
    if (from === "disk") {
      await this.#deleteOwed();
    }
    return await resumableSessions(this.#harnesses, from);
  }

  /** What the person deleted of a store they had given up, deleted from it where it is back (conversation-store.ts), before anything lists it. */
  async #deleteOwed(): Promise<void> {
    for (const adapter of this.#harnesses.all()) {
      await deleteOwed(adapter.kind, async ({ accountId, dir, id }) => {
        await adapter.deleteSession(id, dir, accountId);
        await this.#transcriptDeleted(id);
      }).catch((error: unknown) =>
        warn(
          `what was deleted of ${adapter.kind}'s stores while they were away was not looked for: ${errorText(error)}`
        )
      );
    }
  }

  /**
   * Carries sessions between accounts ({@link CONTROL_CARRY_SESSIONS}), each
   * by its harness's own carrier; a hub from before requests named one asks
   * only of Claude's.
   */
  async carrySessions(
    requests: CarrySessionRequest[]
  ): Promise<Record<string, CarrySessionOutcome>> {
    const by = Map.groupBy(requests, (one) => one.harness ?? "claude");
    const outcomes = await Promise.all(
      [...by].map(([harness, asked]) => {
        const carrier = this.#carriers.get(harness);
        if (!carrier) {
          throw new Error(`no ${harness} adapter runs here`);
        }
        return carrier.carrySessions(asked);
      })
    );
    return Object.assign({}, ...outcomes);
  }
  /** The sessions this daemon put to sleep, until their next start ({@link sleep}). */
  readonly #asleep = new Set<string>();
  /** Each session's shell calls running now, by tool use: their commands, off its own frames ({@link #noteShell}). */
  readonly #shells = new Map<string, Map<string, string>>();
  /** Each session's command trees, recorded as they start, ended when its harness process dies (left-running.ts). */
  readonly #leftRunning = createLeftRunning();
  /** When each press of Stop still waiting its turn reached here, ms, by its request. */
  readonly #pressed = new Map<string, number>();
  /** What sessions left running that goes on without their process (kept-jobs.ts). */
  readonly #kept: KeptJobs;
  readonly #generations = new Map<string, string>();
  /** Whether the hub knows {@link CREDENTIAL_RELAUNCH}: one that doesn't is never sent it. THE OLD WAY's (session-credential.ts). */
  #hubTakesCredentialAsk: RegisterAckPayload["takesCredentialRelaunch"];
  /** The sessions whose process can't be read for how it was started, said once each. THE OLD WAY's (session-credential.ts). */
  readonly #unreadWay = new WeakSet<HarnessSession>();
  /** What each session's process holds, the last one it had. */
  readonly #holds = new Map<string, ProcessHold>();
  /**
   * Each session's harness, and the pid and workspace of the boundary its
   * commands run in when it has one, as its last start or attach set them:
   * how a keeper child's limit finds the sessions it touched
   * ({@link #limitReached}), and which boundaries a carried session holds
   * ({@link boundedWorkspaces}).
   */
  readonly #placed = new Map<string, Placed>();

  /** Where each session whose last start or takeover carried no word works, as its folder was read then ({@link #placeOf}), as the hub is told it. */
  readonly #workplacesRead = new Map<
    string,
    Extract<FramePayload, { kind: "session_workplace" }>
  >();

  /**
   * The workspaces whose boundary a carried session's commands run in, of
   * every harness: each holds its boundary up while it is carried, asleep it
   * holds nothing (boundary/looks.ts `watchQuietBoundaries`). A CLI adopted from
   * the agent before is held there by its process (boundary/holding.ts `attachedIn`).
   */
  boundedWorkspaces(): string[] {
    return [...this.#live.sessions.keys()].flatMap((instanceId) => {
      const workspace = this.#placed.get(instanceId)?.workspace;
      return workspace ? [workspace] : [];
    });
  }
  readonly #addressWaiting = new Map<
    string,
    {
      sessionId: string;
      generation: string;
      ack: Deferred.Deferred<void, SessionAddressRefused>;
    }
  >();
  readonly #addressAcknowledged = new Map<
    string,
    { sessionId: string; generation: string }
  >();
  readonly #addressCancelled = new Set<string>();
  readonly #failures = new Map<string, string>();
  /** Each spawned session's title, as its spawn named it: what a failure that names the session calls it. */
  readonly #titles = new Map<string, string>();
  /** The sessions started for a work item, whose folder an older hub does not wait for ({@link #saidToHub}). */
  readonly #atWork = new Set<string>();
  /** Spawn failures the sink could not send, until a connection takes them. */
  readonly #unsentFailures = new Map<string, () => Parameters<FrameSink>[0]>();
  /**
   * Sessions whose process the keeper refused its input ({@link KeeperRefused}),
   * until their next start: the failure that refusal is says why, so the
   * harness letting go of what it was handed fails nothing ({@link #reject}).
   */
  readonly #keeperRefused = new Map<string, KeeperRefused>();
  /**
   * Each session's sends handed to its process and not yet read, whole, by
   * uuid: what goes back to the hub when that process goes away
   * ({@link #handBack}). `storedAs` is the id the harness said it keeps the
   * send under ({@link MESSAGES_STORED}), which its read may name instead.
   * `note` is CawCo's quiet note as it will go in, while it still waits here
   * for the session to come to rest ({@link #storeNotes}) or for the send it
   * goes with (`goesWith`, {@link #carryNotes}).
   */
  readonly #handed = new Map<string, Map<string, HandedSend>>();
  /**
   * What the hub is told of a process going away and the sends it handed
   * back, in order, while no connection takes it: said on the next one.
   */
  readonly #unsentGone: Parameters<FrameSink>[0][] = [];
  /**
   * The sessions whose custody is still being decided: a start or a reattach
   * in flight, by instance id, until it has attached or ended. Each runs in
   * its session's queue ({@link #queues}), so no two of one session run at
   * once.
   */
  readonly #adopting = new Set<string>();
  /**
   * Each held child taken into custody and not yet attached, or a reattach
   * start in flight, by instance id: what a stop for it cuts short
   * ({@link dispatch}), so the stop behind it in the session's queue ends the
   * child rather than wait on an answer it may never give.
   */
  readonly #attaching = new Map<string, AbortController>();
  /**
   * Each start waiting for the machine's memory ({@link #roomForStart}), by
   * instance id: a stop for it ends the wait ({@link dispatch}).
   */
  readonly #roomWaits = new Map<string, Deferred.Deferred<never, Error>>();
  /**
   * Each start that replaces a process still in its turn, waiting for that
   * turn to end ({@link #turnEnded}), by instance id. While it waits, a
   * control for the session (an answer to its ask, the person's interrupt)
   * goes to the running process at once rather than queue behind it, and a
   * stop ends the wait: the start is dropped ({@link dispatch}).
   */
  readonly #relaunchWaits = new Map<string, Deferred.Deferred<never, Error>>();
  /**
   * The message that opens each session's next turn, by uuid: handed to its
   * harness at rest, until its model answers. It opens it still while it is
   * unread ({@link #handed}): until then no turn runs for an interrupt to cut
   * ({@link #turnBegun}).
   */
  readonly #opening = new Map<string, string>();
  /** How many stops are on their way to each session, from their arrival until each has run ({@link dispatch}): an interrupt ahead of one waits for no turn to begin ({@link #turnBegun}). Counted, as a person presses Stop again while the last one still runs. */
  readonly #stopsComing = new Map<string, number>();
  /**
   * The sessions whose waiting start was a rewind when a stop ended the wait,
   * until that stop has run: the process it ends still holds the turns taken
   * away, so what was sent since goes back to the hub, never to it
   * ({@link #noProcessFor}). The hub keeps the rewind for the next start.
   */
  readonly #rewindsStopped = new Set<string>();
  /** The keepers a start's room is read under: the current one names where its children start ({@link #roomForStart}). */
  readonly #keepers = new KeeperPool();
  /** The machine's fleet convergence, which reads the live sessions only to tell one to heal (fleet-converger.ts). */
  readonly #fleet = new FleetConverger({
    sessions: this.#live.sessions,
    cwdOf: (instanceId) => this.#resumable.get(instanceId)?.cwd,
    emit: (envelope) => this.emit(envelope),
  });

  /** The transcripts that moved since the last report ({@link #catalogMoved}), by session. */
  readonly #movedSessions = new Map<string, MovedTranscript>();
  #movedTimer: ReturnType<typeof setTimeout> | undefined;
  /** When the first move not yet told was heard. */
  #movedSince = 0;

  /**
   * Tells the hub the stored transcripts that moved, each as it reads now
   * (core `CatalogMovedFrame`): once they have been still for {@link
   * CATALOG_QUIET_MS}, and at least every {@link CATALOG_TOLD_MS} while they
   * keep moving: a turn writes its transcript line by line, and the hub
   * needs one word for the lot. The hub keeps them in its copy of this
   * machine's catalog, so a move never costs it a listing of the whole
   * machine.
   */
  #catalogMoved(moved: MovedTranscript): void {
    if (this.#movedSessions.size === 0) {
      this.#movedSince = Date.now();
    }
    this.#movedSessions.set(moved.sessionId, moved);
    clearTimeout(this.#movedTimer);
    const wait = Math.min(
      CATALOG_QUIET_MS,
      this.#movedSince + CATALOG_TOLD_MS - Date.now()
    );
    this.#movedTimer = setTimeout(
      () => {
        const told = [...this.#movedSessions.values()];
        this.#movedSessions.clear();
        detach(
          readMoved(told).then(({ infos, removed }) => {
            this.emit({
              verb: "frames",
              machineId: "",
              payload: {
                kind: "catalog_moved",
                moved: infos.map(titled),
                removed,
              } satisfies CatalogMovedFrame,
            });
          }),
          "read the moved transcripts"
        );
      },
      Math.max(0, wait)
    );
    this.#movedTimer.unref?.();
  }

  /** The machine's fleet convergence (fleet-converger.ts): the daemon's register reads what it holds, a workspace's cut places its rows. */
  get fleet(): FleetConverger {
    return this.#fleet;
  }
  /**
   * The held children taken into custody whose turn is not decided yet: busy
   * until it is, as unknown is ({@link busyNow}).
   */
  readonly #turnPending = new Set<string>();
  /** The folder of its own each session cut from a repository runs in (own-folders.ts). */
  readonly #ownFolders = new OwnFolders({
    sink: (frame) => this.sink(frame),
    placeRows: (cwd, projectId) => this.fleet.placeClone(cwd, projectId),
    runs: (instanceId) =>
      this.#live.sessions.has(instanceId) || this.#adopting.has(instanceId),
    endsWith: endsWithSession,
  });
  /** The spin-offs running here and their transcripts (spin-offs.ts). */
  readonly #spinOffs = new SpinOffs({
    transcriptDeleted: (sessionId) => this.#transcriptDeleted(sessionId),
  });
  /** One turn at a time per instance (or lane), so envelopes about it are handled in arrival order. */
  readonly #queues = makeKeyedLock<string>();

  /** Transcript reads running now ({@link TRANSCRIPT_READS_AT_ONCE} at most), and those waiting their turn, first come first served. */
  readonly #transcriptReads = Semaphore.makeUnsafe(TRANSCRIPT_READS_AT_ONCE);

  /**
   * One stored transcript's read, {@link TRANSCRIPT_READS_AT_ONCE} at a
   * time. Each read's parse is a few milliseconds of the loop, and reads
   * that finish together run back to back before any timer: 128 at once
   * held the agent's loop a second (agent-loop probe, 2026-10-24). One long
   * read takes one turn, so it holds up no more than that.
   */
  #transcriptRead<T>(read: () => Promise<T>): Promise<T> {
    // The promise edge of a read in its turn; it settles as `read` does.
    return runPromise(this.#transcriptReads.withPermit(fromPromise(read)));
  }
  /** Attached sessions whose CLI runs a boundary hook that fails open, until the relaunch that replaces it ({@link BOUNDARY_RELAUNCH}). */
  readonly #failOpen = new Set<string>();
  /** Claude processes that ran a manual `/compact`, until the relaunch that replaces them ({@link COMPACT_RELAUNCH}). */
  readonly #compactedHere = new WeakSet<HarnessSession>();
  /**
   * Each session's run of identical failed turns since its last send: the
   * failure's words and how many times in a row ({@link #watchFailure}).
   */
  readonly #failureRun = new Map<string, { words: string; count: number }>();
  /**
   * Claude sessions whose last keep-alive read under 90% of its prompt from
   * the cache: measured, never predicted from a file written. No further
   * keep-alive goes to one until a real turn's result shows its cache again.
   */
  readonly #cacheCold = new Set<string>();
  readonly #imageRequests = new Map<string, string>();

  /**
   * THE AGENT'S HALF OF THE INGEST LEDGER (design §7).
   *
   * `#line` is the sessiond line the frame now being emitted was derived from,
   * stamped by whoever read it off the ring (the adapter calls `ctx.line(...)`
   * immediately before `ctx.frame(...)`) and consumed by the very next frame.
   * A frame nobody stamped carries no provenance and is forwarded as it always
   * was — opencode and every path that does not read a ring.
   *
   * `#ingested` is the hub's OWN mark for an instance, learned from the
   * register ack. The rule it enforces is one line long and is the whole
   * at-most-once guarantee on this side: forward only a line strictly above
   * the mark the hub itself named, under the epoch the hub named it in.
   */
  readonly #line = new Map<string, FrameProvenance>();
  readonly #ingested = new Map<string, IngestMark>();
  /** The asks the hub holds open of each session taken back, as it named them (core `RegisterAckPayload.parkedAsks`). */
  readonly #parkedAsks = new Map<string, readonly string[]>();
  /** Resume coordinates survive inspection even when custody is not adopted. */
  readonly #resumable = new Map<
    string,
    { adapter: Harness; sessionKey: string; cwd: string }
  >();

  /**
   * EVERY MACHINE-SCOPED CONTROL, DECLARED ONCE WITH ITS LANE: what it runs,
   * and the queue it waits in ({@link dispatch}); one that names no lane
   * waits behind its own kind (`machine:<method>`). The supervisor declares
   * its own here, the daemon the rest as it starts ({@link declareControl},
   * {@link declareRead}). A session's own controls go to its process
   * ({@link #call}), and the session catalog's to the harness it names.
   */
  readonly #controls: MachineControls = {
    // A generation runs in this process, so a restart cuts it: none starts behind a raised fence.
    // A slow image request must not block machine busy probes or other
    // controls.
    [GENERATE_IMAGE]: {
      lane: imageLane,
      call: (_instanceId, cwd, input, bound, project) =>
        generateImage(this.#ports, cwd, input, bound ?? null, project ?? null),
    },
    [PREVIEW_START]: {
      call: (options) => startPreview(options, this.#ports),
    },
    [PREVIEW_STOP]: {
      call: (options) => stopPreview(options),
    },
    // A canvas no person's screen shows, drawn by this machine's Chromium (canvas-screen.ts).
    [CANVAS_SCREEN_OPEN]: {
      call: (options) => openCanvasScreen(options),
    },
    [CANVAS_SCREEN_CLOSE]: {
      call: (options) => closeCanvasScreen(options),
    },
    [AGENT_BUSY]: { call: () => this.busyNow() },
    [CONTROL_ABANDON]: {
      call: (requestId) => this.#abandon(requestId),
    },
    [CONTROL_RESTLESS]: { call: (ids) => this.#restless(ids) },
    // The hub revoked these credentials: they grant nothing now.
    [CONTROL_FORGET_CREDENTIALS]: {
      call: (ids) => ({ forgotten: forgetRevoked(ids) }),
    },
    // Each carry in a lane of its own: one session's carry never waits on
    // another's. A second carry of a conversation one is still carrying is
    // refused with that reason (store-carry.ts `carrySessions`).
    [CONTROL_CARRY_SESSIONS]: {
      lane: (control) => `carry:${control.requestId}`,
      call: (requests) => this.carrySessions(requests),
    },
    [CONTROL_SPIN_OFF_HELD]: {
      call: (instanceId) => this.#ownFolders.held(instanceId),
    },
    [CONTROL_GIT_CHANGES]: {
      call: (dir, since) => gitChanges(dir, since),
    },
    [CONTROL_FOLDER_CHANGED]: { call: (dir) => folderChanged(dir) },
    [CONTROL_FOLDER_FILES]: { call: (dir) => folderFiles(dir) },
    [CONTROL_FOLDER_WORK]: { call: (dirs, files) => folderWork(dirs, files) },
    // The person opened its Changes: a retired folder stands again for it, as for a design.
    [CONTROL_FOLDER_PATCH]: {
      call: (dir) => this.#ownFolders.within(dir, () => folderPatch(dir)),
    },
    [CONTROL_FOLDER_FILE_SIDES]: {
      call: (dir, base, path, from) => folderFileSides(dir, base, path, from),
    },
    [LIST_TOOLS]: { call: () => probeTools() },
    // Each ask in a lane of its own, never queued behind another: a second
    // ask of the same tool while its install runs joins it (tools.ts
    // `installTool`), where queued it ran a second install once the first
    // ended (host run 49045442, two dashboards pressing at once).
    [INSTALL_TOOL]: {
      call: (...args) => this.#installTool(...args),
      lane: (control) => `install:${control.requestId}`,
    },
    // A delta, held as it arrived and kept on disk (#holdDelta): answered
    // at once with the generation kept (ACK; READY for a welcome), its
    // policy and items applied after (#writePolicy, #convergeSoon), each
    // said as it moves. Only the machine's agent holds the hub's link, and
    // so only it is sent one.
    // Deltas in a lane of their own, in the order they came: an answer
    // (ACK means kept on disk) never waits behind the machine's other
    // controls, as a just-started agent's welcome waited 14 to 51 s
    // behind its start-up work (2026-10-25 17:39-17:43).
    [FLEET_DELTA]: {
      lane: () => "fleet",
      call: (delta) => this.#fleet.answerDelta(delta),
    },
    [FLEET_STATUS]: { call: () => this.#fleet.status() },
  };

  /**
   * Declares machine-scoped control `name` ({@link #controls}), callable
   * without an instanceId, waiting in `lane` when it names one.
   */
  declareControl<K extends ControlName>(
    name: K,
    call: (...args: ControlArgs<K>) => ControlAnswer<K>,
    lane?: ControlLane<K>
  ): void {
    this.#declare(name, { call, ...(lane ? { lane } : {}) });
  }

  /**
   * The machine controls whose work runs in this process, so a restart would
   * cut it: each one the hub sends while a restart's fence stands is held
   * until the fence falls ({@link #heldThroughFence}). A generation and a
   * canvas drawn here are two; the daemon declares the rest
   * ({@link declareFencedControl}, {@link declareFencedRead}).
   */
  readonly #fencedControls = new Set<ControlName>([
    GENERATE_IMAGE,
    CANVAS_SCREEN_OPEN,
  ]);

  /** {@link declareControl} for a control a restart would cut: held behind a raised fence, never started there. */
  declareFencedControl<K extends ControlName>(
    name: K,
    call: (...args: ControlArgs<K>) => ControlAnswer<K>,
    lane?: ControlLane<K>
  ): void {
    this.#fencedControls.add(name);
    this.declareControl(name, call, lane);
  }

  /** {@link declareRead} for a read a restart would cut: held behind a raised fence, never started there. */
  declareFencedRead<K extends ControlName>(
    name: K,
    read: (signal: AbortSignal, ...args: ControlArgs<K>) => ControlAnswer<K>
  ): void {
    this.#fencedControls.add(name);
    this.declareRead(name, read);
  }

  /** Control `name` declared as `control`, in its own place of {@link #controls}. */
  #declare<K extends ControlName>(name: K, control: MachineControl<K>): void {
    // This signature holds `control` to `name`. A write through a generic
    // key to the mapped type expands it over every control (TS2590: a union
    // too complex to represent), so it is said as the one entry it adds.
    Object.assign(this.#controls, { [name]: control });
  }

  /**
   * Declares a machine-scoped read the hub may stop waiting for
   * ({@link CONTROL_ABANDON}): it runs in a lane of its own and is handed a
   * signal that aborts when the hub says it let its request go. A read
   * the hub may let go runs beside every other: one search never waits on
   * another, nor the hub's word that it let one go on it.
   */
  declareRead<K extends ControlName>(
    name: K,
    read: (signal: AbortSignal, ...args: ControlArgs<K>) => ControlAnswer<K>
  ): void {
    this.#declare(name, {
      lane: (control) => `read:${control.requestId}`,
      read,
    });
  }

  /** Each abandonable read running, by the hub's request id. */
  readonly #reads = new Map<string, AbortController>();
  /** Requests the hub let go before they began here, oldest first: each refused as it begins. */
  readonly #letGo = new Set<string>();

  /** `read`, stopped when the hub lets `requestId` go. */
  async #abandonableRead<K extends ControlName>(
    read: (signal: AbortSignal, ...args: ControlArgs<K>) => ControlAnswer<K>,
    requestId: string | undefined,
    args: ControlArgs<K>
  ): Promise<ControlResult<K>> {
    if (requestId && this.#letGo.delete(requestId)) {
      throw new Error("the hub let this read go before it began");
    }
    const stop = new AbortController();
    if (requestId) {
      this.#reads.set(requestId, stop);
    }
    try {
      return await read(stop.signal, ...args);
    } finally {
      if (requestId) {
        this.#reads.delete(requestId);
      }
    }
  }

  /** The hub let read `requestId` go: stopped where it runs, or refused when it begins. */
  #abandon(requestId: string): { stopped: boolean } {
    const read = this.#reads.get(requestId);
    if (read) {
      read.abort(new Error("the hub stopped waiting for it"));
      return { stopped: true };
    }
    this.#letGo.add(requestId);
    if (this.#letGo.size > LET_GO_KEPT) {
      const oldest = this.#letGo.values().next().value;
      if (oldest !== undefined) {
        this.#letGo.delete(oldest);
      }
    }
    return { stopped: false };
  }

  /** What a deleted transcript's words are forgotten by: the transcript index (daemon.ts). */
  #transcriptDeleted: (sessionId: string) => Promise<void> = () =>
    Promise.resolve();
  /** The conversations deleted here since the agent started, by session id. */
  readonly #deleted = new Set<string>();

  /** Tells the transcript index each transcript this machine deletes, so a purge leaves no words behind. */
  onTranscriptDeleted(forget: (sessionId: string) => Promise<void>): void {
    this.#transcriptDeleted = forget;
  }

  /**
   * Re-pointed at each hub connection; says whether the frame went out. Frames
   * produced while the hub is away are dropped; the hub replays what a session
   * is still blocked on by calling `control reinitialize` after it reconnects,
   * and a spawn's failure is replayed from here ({@link replaySpawnFailures}).
   * Every request's answer is kept as it goes, sent or not (request-record.ts),
   * for the hub that sends the request again once it is back.
   */
  get sink(): FrameSink {
    return this.#answering;
  }
  set sink(to: FrameSink) {
    this.#sinkTo = to;
  }
  #sinkTo: FrameSink = () => false;
  readonly #answering: FrameSink = (frame) => {
    if (frame.kind === "control_result") {
      keepAnswer(frame);
    }
    return this.#sinkTo(frame);
  };
  /** Puts an arbitrary envelope on the daemon's hub socket (hand-offs). */
  emit = (envelope: MachineSend): void => this.#ports.emit(envelope);
  /**
   * Asks the hub what a launch starting now runs on ({@link LaunchGrant}),
   * through whichever connection is up; the daemon's to fill in. Settles,
   * granted or refused, within the custody bound.
   */
  launchGrant: (
    payload: SpawnPayload,
    workplace?: SessionWorkplace
  ) => Promise<LaunchGrant> = () =>
    Promise.resolve({
      refusal: "This machine's agent has no hub to ask for the launch.",
    });
  /** Re-probes this machine's harnesses and tools and reports them on a beat, so a changed auth state reaches the fleet. */
  reannounce: () => void = () => {
    // replaced once the daemon has a hub connection to reannounce onto
  };

  /**
   * Every permission ask still waiting for an answer, by requestId — the frame
   * body exactly as it was sunk. A hub that was away when one was asked never
   * heard it, while this daemon holds the callback: the session would block
   * on an answer nobody can send. Replayed after every registration
   * (replayOpenAsks); the hub re-parks and re-notifies only what it does not
   * already know.
   */
  readonly #openAsks = new Map<string, Parameters<FrameSink>[0]>();
  /**
   * The asks that ended while no hub was listening, by requestId: the hub
   * keeps what it parked across its own restart, so an end it never heard
   * would leave the ask on every screen. Said after the next registration.
   */
  readonly #unheardSettles = new Map<string, Parameters<FrameSink>[0]>();

  /** The reply each session is writing, whole so far ({@link StreamsSoFar}). */
  readonly #streams = new StreamsSoFar();

  /**
   * Every frame a session writes, kept until the hub says it took it
   * ({@link Outbox}). Handed to whatever socket {@link sink} is now.
   */
  readonly #outbox = new Outbox(
    (frame) => this.sink(frame),
    (line) => console.info(`[agent] ${line}`)
  );

  /**
   * A register was acknowledged — called by the daemon from its ack, ahead
   * of anything that ack sets off. What each session is owed goes again
   * ({@link Outbox.linkUp}), then each session's reply so far: what streamed
   * while no hub listened was dropped, and a hub that started since would
   * draw a running reply from its middle. And where each session this agent
   * read works ({@link #placeOf}): the hub it told may have gone before it
   * kept that, or been one from before it keeps any.
   */
  linkUp(ack: RegisterAckPayload): void {
    this.#hubTakesCredentialAsk = ack.takesCredentialRelaunch;
    noteHubTakes(ack);
    for (const read of this.#workplacesRead.values()) {
      this.sink(read);
    }
    this.#outbox.linkUp(
      { delivered: ack.delivered ?? {}, hubEpoch: ack.hubEpoch },
      () => {
        for (const frame of this.#streams.frames()) {
          this.sink({ kind: "frame", ...frame });
        }
      }
    );
  }

  /** The hub socket is gone: frames wait in the outbox for the next register. */
  linkDown(): void {
    this.#outbox.linkDown();
  }

  /** A heartbeat's ack: what the hub took of each session, which the outbox lets go. */
  acknowledged(ack: HeartbeatAckPayload): void {
    this.#outbox.acknowledged(ack.delivered);
  }

  /** Re-sinks every unresolved ask, and every ask's end the hub missed — called by the daemon after register. */
  replayOpenAsks(): void {
    for (const [requestId, body] of this.#unheardSettles) {
      if (this.sink(body)) {
        this.#unheardSettles.delete(requestId);
      }
    }
    for (const body of this.#openAsks.values()) {
      this.sink(body);
    }
  }

  /** The requests held now ({@link #heldUntil}), by id: one the hub sends again meanwhile is held once. */
  readonly #heldRequests = new Set<string>();

  /**
   * Request `requestId` held until `over`, then `go`. It is not recorded as
   * running while held (request-record.ts `arrive`), so when this process
   * ends meanwhile the hub sends it again to the next agent, which runs it
   * once; and it is named on every beat ({@link holdNamed}), so the hub waits
   * on it rather than finding it silent.
   */
  #heldUntil<T>(
    requestId: string,
    over: () => Promise<T>,
    go: (ended: T) => Promise<void> | void
  ): Promise<void> {
    if (this.#heldRequests.has(requestId)) {
      return Promise.resolve();
    }
    this.#heldRequests.add(requestId);
    const named = holdNamed(requestId);
    return over().then((ended) => {
      named();
      this.#heldRequests.delete(requestId);
      return go(ended);
    });
  }

  /**
   * A request for work a restart would cut ({@link #fencedControls}), sent
   * while a restart's fence stands: held until the fence falls, then
   * dispatched as it came. Past {@link RESTART_HOLD_MS} it is answered that
   * it never started.
   */
  #heldThroughFence(
    envelope: MachineInbound,
    requestId: string
  ): Promise<void> {
    const until = Date.now() + RESTART_HOLD_MS;
    const over = () => throughFence(until);
    return this.#heldUntil(requestId, over, (open) => {
      if (open) {
        return this.dispatch(envelope);
      }
      this.sink({
        kind: "control_result",
        requestId,
        ok: false,
        error: restartHoldWords.outlasted(Math.round(RESTART_HOLD_MS / 60_000)),
      });
    });
  }

  /**
   * The workspace being cut now that a request reads or writes the folder of
   * (workspace-cuts.ts): one machine-scoped, or of a file. None for what
   * stands in that workspace's own lane, its cut's and its archive's, behind
   * the cut already; nor for a stored conversation's, whose folder only says
   * which one it is.
   */
  #cutBefore(envelope: MachineInbound): string | undefined {
    if (envelope.verb === "fs") {
      return beingCutIn([envelope.payload.path]);
    }
    if (
      envelope.verb !== "control" ||
      envelope.instanceId ||
      isControlOf(CATALOG_METHODS, envelope.payload)
    ) {
      return;
    }
    const { args, method, requestId } = envelope.payload;
    const cut = beingCutIn(args);
    return cut !== undefined &&
      this.#laneOf(method, args, requestId) === workspaceLaneOf(cut)
      ? undefined
      : cut;
  }

  /** Settles once the envelope has been handled, success or failure alike. */
  // biome-ignore lint/complexity/noExcessiveCognitiveComplexity: address ACK bypasses the queue waiting on that same ACK
  dispatch(envelope: MachineInbound): Promise<void> {
    // A control was read once, where it reached the machine (core
    // machine-inbound.ts): its name the table's, its arguments its own.
    const control = envelope.verb === "control" ? envelope.payload : undefined;
    if (control?.method === CONTROL_ACKNOWLEDGE_ADDRESS) {
      const id = envelope.instanceId ?? control.instanceId ?? "";
      const pending = this.#addressWaiting.get(id);
      const [sessionId, generation, acknowledged] = control.args;
      if (
        pending &&
        pending.sessionId === sessionId &&
        pending.generation === generation
      ) {
        if (acknowledged) {
          this.#addressAcknowledged.set(id, {
            sessionId: pending.sessionId,
            generation: pending.generation,
          });
          Deferred.doneUnsafe(pending.ack, Exit.void);
        } else {
          this.#addressCancelled.add(id);
          Deferred.doneUnsafe(
            pending.ack,
            Exit.fail(
              new SessionAddressRefused(
                "The session ended before its address was acknowledged."
              )
            )
          );
        }
      }
      return Promise.resolve();
    }
    // A request the hub sent again, under the id it went under before
    // (request-record.ts): never run twice.
    const requestId =
      envelope.verb === "control" ||
      envelope.verb === "spawn" ||
      envelope.verb === "fs"
        ? envelope.payload.requestId
        : undefined;
    if (requestId !== undefined) {
      if (control && this.#fencedControls.has(control.method) && fenced()) {
        return this.#heldThroughFence(envelope, requestId);
      }
      const cut = this.#cutBefore(envelope);
      if (cut !== undefined) {
        return this.#heldUntil(
          requestId,
          () => cutEnded(cut),
          () => this.dispatch(envelope)
        );
      }
      const seen =
        envelope.verb === "spawn"
          ? arriveStart(requestId, envelope.payload.instanceId)
          : arrive(requestId);
      if (seen !== "run") {
        if (seen !== "running") {
          this.sink(seen);
        }
        return Promise.resolve();
      }
    }
    if (control?.method === FLEET_DELTA) {
      this.#fleet.takeDelta(control.requestId, control.args[0]);
    }
    const image =
      control?.method === GENERATE_IMAGE
        ? { requestId: control.requestId, instanceId: control.args[0] }
        : undefined;
    const imageRequest = image?.requestId;
    let key = envelope.instanceId ?? "";
    // A slow image request must not block machine busy probes or other
    // controls. Nor may a command the hub runs (a landing's git, up
    // to an hour): commands in one directory run one after another, and
    // nothing else waits for them. Each control's lane is declared with it
    // ({@link #controls}).
    const lane =
      control && this.#laneOf(control.method, control.args, control.requestId);
    if (lane !== undefined) {
      key = lane;
    } else if (
      control &&
      !envelope.instanceId &&
      isControlOf(CATALOG_METHODS, control)
    ) {
      // A stored conversation's own lane: its changes keep their order, and
      // one session's catalog never waits on another's.
      key = catalogLane(control);
    } else if (control && !envelope.instanceId) {
      // Fleet convergence cannot serialize unrelated machine controls behind
      // its HTTP probes. Mutations of the same kind still retain their order.
      key = `machine:${control.method}`;
    }
    if (image) {
      this.#imageRequests.set(image.requestId, image.instanceId);
    }
    // A stop for a session being attached does not wait on its child's
    // answer: the attach lets go, and the stop behind it ends the child.
    if (envelope.verb === "stop") {
      const stopping = envelope.instanceId ?? envelope.payload.instanceId;
      const { requestId: press } = envelope.payload;
      // The hub sends a press again while it waits for its answer (session-lifecycle.ts `sendStop`): it was pressed when it first came.
      if (press !== undefined && !this.#pressed.has(press)) {
        this.#pressed.set(press, Date.now());
      }
      this.#attaching
        .get(stopping)
        ?.abort(new Error("The session was stopped before it was attached."));
      cutWait(
        this.#roomWaits.get(stopping),
        "The session was stopped while its start waited."
      );
      cutWait(
        this.#relaunchWaits.get(stopping),
        "The session was stopped while its start again waited for its turn to end, so it was not started again."
      );
      this.#stopsComing.set(
        stopping,
        (this.#stopsComing.get(stopping) ?? 0) + 1
      );
    }
    // The session's turn runs on while a start that replaces it waits for
    // the turn's end ({@link #turnEnded}): what the turn needs from here (an
    // answer to its ask, the person's interrupt) reaches it now.
    if (
      control &&
      key === envelope.instanceId &&
      this.#relaunchWaits.has(key)
    ) {
      return this.#route(envelope).catch((error: unknown) => {
        warn(`${envelope.verb} failed: ${error}`);
      });
    }
    // A question about the session waits for what is already on its way —
    // the spawn that makes the session, a send before it — but nothing waits
    // for its answer: a send behind one sat here until it came back.
    if (
      control &&
      (CONTROL_QUERIES.has(control.method) ||
        (!envelope.instanceId && isControlOf(CATALOG_READS, control)))
    ) {
      // #control sinks its own answer, success or failure. What is on its
      // way is waited for by an empty turn of its own behind it; with
      // nothing on its way, none is taken, so a question never reads as
      // something on its way to the session.
      const behind = this.#queues.isBusy(key)
        ? this.#queues.run(key, () => Promise.resolve())
        : Promise.resolve();
      const transcript =
        control.method === "getSessionMessages" ||
        control.method === CONTROL_READ_TRANSCRIPT_WINDOW;
      return inFlight(
        transcript ? "transcript reads" : `${control.method} reads`,
        transcript
          ? behind.then(() => this.#transcriptRead(() => this.#route(envelope)))
          : behind.then(() => this.#route(envelope))
      );
    }
    // A command behind another in its folder says so as it queues (folderTurn).
    const folder =
      control?.method === CONTROL_RUN_COMMAND
        ? folderTurn(control.args, this.#queues.isBusy(key), this.#ports)
        : undefined;
    // A stop and a send are named on every beat from their arrival to their
    // turn's end (request-record.ts `holdNamed`), so the hub waits on each
    // while it is here; a send handed and not yet read stays named after
    // (`nameHeld`, {@link #handed}).
    const named = beatNameOf(envelope);
    const release = named === undefined ? undefined : holdNamed(named);
    // Its failure is said and its folder let go inside its own turn, before
    // the next envelope's begins.
    const turn = this.#queues.run(key, async () => {
      try {
        folder?.start();
        await this.#route(envelope);
      } catch (error) {
        warn(`${envelope.verb} failed: ${error}`);
        // A route failure otherwise reads as delivered silence: spawn answers
        // through #fail and control through its own timeout, but a send or a
        // stop has no ack — without this the reader waits on work that died.
        // A send that could not be handed over is that send's failure, never
        // the session's.
        if (envelope.instanceId && envelope.verb === "send") {
          this.#reject(
            envelope.instanceId,
            envelope.payload.message.uuid,
            error
          );
        } else if (envelope.instanceId && envelope.verb === "stop") {
          this.sink({
            kind: "error",
            instanceId: envelope.instanceId,
            verb: envelope.verb,
            message: error instanceof Error ? error.message : String(error),
          });
        }
      } finally {
        folder?.end();
        release?.();
        if (envelope.verb === "stop") {
          this.#stopRan(envelope.instanceId ?? envelope.payload.instanceId);
        }
      }
    });
    const queue =
      envelope.verb === "spawn"
        ? inFlight(
            envelope.payload.reattachOnly ? "reattaches" : "starts",
            turn
          )
        : turn;
    if (imageRequest) {
      detach(
        queue.then(() => this.#imageRequests.delete(imageRequest)),
        "then"
      );
    }
    return queue;
  }

  /** One of the stops on their way to session `instanceId` has run ({@link #stopsComing}). */
  #stopRan(instanceId: string): void {
    const left = (this.#stopsComing.get(instanceId) ?? 1) - 1;
    if (left > 0) {
      this.#stopsComing.set(instanceId, left);
    } else {
      this.#stopsComing.delete(instanceId);
    }
  }

  /** The sessions running right now — what `register` reconciles the hub against. */
  get instanceIds(): string[] {
    return [...this.#live.sessions.keys()];
  }

  get sessionAddresses(): SessionAddress[] {
    const addresses = new Map<string, SessionAddress>();
    for (const [instanceId, session] of this.#live.sessions) {
      if (traitsOf(session.harness).custody === "server" && session.sessionId) {
        addresses.set(instanceId, {
          instanceId,
          sessionId: session.sessionId,
          processGeneration: this.#generations.get(instanceId),
        });
      }
    }
    for (const [instanceId, pending] of this.#addressWaiting) {
      addresses.set(instanceId, {
        instanceId,
        sessionId: pending.sessionId,
        processGeneration: pending.generation,
      });
    }
    for (const address of serverAdapters(this.#harnesses).flatMap((adapter) =>
      adapter.custody.sessionAddresses()
    )) {
      addresses.set(address.instanceId, {
        ...address,
        processGeneration: this.#generations.get(address.instanceId),
      });
    }
    return [...addresses.values()];
  }

  replaySessionAddresses(): void {
    for (const address of this.sessionAddresses) {
      if (address.processGeneration) {
        this.sink({
          kind: "session_address",
          ...address,
          processGeneration: address.processGeneration,
        });
      }
    }
  }

  /** Custody includes in-flight session operations so a late spawn cannot become ownerless. */
  get custodyInstanceIds(): string[] {
    return [
      ...new Set([
        ...this.#live.sessions.keys(),
        ...this.#adopting.keys(),
        ...this.#queues.busy().filter((key) => key && !key.includes(":")),
      ]),
    ];
  }

  get custodyReady(): boolean {
    return this.#custodyState === "ready";
  }

  /**
   * Whether `harness`'s custody is decided: the machine's is, or the register
   * ack has named what each harness takes back and none of it is this
   * harness's still. What waits on one harness's sessions (OpenCode's ending
   * and runner readings) waits on that harness alone, never on another's
   * reattach.
   */
  harnessCustodyReady(harness: HarnessKind): boolean {
    if (this.custodyReady) {
      return true;
    }
    const undecided = this.#custodyHarnesses;
    return (
      this.#custodyState === "recovering" &&
      undecided !== undefined &&
      ![...undecided.values()].includes(harness)
    );
  }

  beginCustody(instanceIds: readonly string[]): number {
    this.#custodyState = "recovering";
    this.#custodyError = undefined;
    this.#custodyInstances = new Set(instanceIds);
    this.#custodyHarnesses = undefined;
    this.#custodyEpoch += 1;
    return this.#custodyEpoch;
  }

  /**
   * What the register ack hands this epoch to take back: each session the
   * hub named, by the harness that reattaches it. From here a harness's
   * custody is decided once none of its sessions is left.
   */
  custodyUnits(epoch: number, units: ReadonlyMap<string, HarnessKind>): void {
    if (epoch !== this.#custodyEpoch) {
      return;
    }
    this.#custodyHarnesses = new Map(units);
    this.#custodyInstances = new Set(units.keys());
  }

  /** One session's custody decided (attached, refused, absent or settled unattached): it is no longer waited on. */
  custodySettled(epoch: number, instanceId: string): void {
    if (epoch !== this.#custodyEpoch) {
      return;
    }
    this.#custodyInstances.delete(instanceId);
    this.#custodyHarnesses?.delete(instanceId);
  }

  /** Whether custody is ready now: false when a newer epoch began. */
  completeCustody(epoch: number): boolean {
    if (epoch !== this.#custodyEpoch) {
      return false;
    }
    this.#custodyState = "ready";
    this.#custodyError = undefined;
    this.#custodyInstances.clear();
    this.#custodyHarnesses = new Map();
    return true;
  }

  /**
   * The hub connection ended. Custody goes back to recovering under a new
   * epoch, naming the sessions held now, until the next connection's register
   * decides it: so the epoch that ended, completed or still recovering, can
   * neither complete nor fail any more. Not a failure: recovering holds every
   * idle-gated operation as failed did, and a recovery on the next connection
   * that does not complete is reported then (`failCustody`).
   */
  loseCustody(): void {
    this.beginCustody([
      ...new Set([...this.#custodyInstances, ...this.custodyInstanceIds]),
    ]);
  }

  /**
   * A recovery that could not be decided: the register went unanswered. Said
   * to every session it named and in the log, and idle-gated operations stay
   * held; the register is sent again on the same connection (daemon.ts
   * `registrationExpired`). Only for the epoch in progress: one that
   * completed was recovered, and losing the connection after that begins a
   * new one (`loseCustody`). A harness whose reattach fails or runs out of
   * time is not this: it settles its own sessions and custody goes on
   * (daemon.ts `takeCustody`).
   */
  failCustody(epoch: number, problem: unknown): void {
    if (epoch !== this.#custodyEpoch || this.#custodyState === "ready") {
      return;
    }
    this.#custodyState = "failed";
    this.#custodyError =
      problem instanceof Error ? problem.message : String(problem);
    const message = `Machine custody recovery failed: ${this.#custodyError.replace(FINAL_STOP, "")}. The register is sent again while connected; idle-gated operations remain held.`;
    const ids = [...this.#custodyInstances];
    for (const instanceId of ids) {
      this.sink({ kind: "error", instanceId, verb: "register", message });
    }
    if (ids.length === 0) {
      this.sink({ kind: "error", verb: "register", message });
    }
    warn(message);
  }

  /**
   * The sessions mid-turn right now, every harness's: a turn this agent
   * started and has not seen end, a held child's turn not decided yet, and
   * OpenCode's own word on its turns ({@link Harness.busyInstances}). What
   * {@link busyNow} reports, and what the agent's hold on idle sleep counts
   * (awake.ts).
   */
  async turnsRunning(): Promise<string[]> {
    const serverBusy = await serverBusyInstances(this.#harnesses);
    return [
      ...new Set([
        ...this.#live
          .turnsRunning()
          .filter(
            (id) =>
              traitsOf(this.#live.sessions.get(id)?.harness).custody !==
              "server"
          ),
        ...this.#turnPending,
        ...serverBusy,
      ]),
    ];
  }

  /**
   * The sessions mid-turn right now ({@link turnsRunning}), with undecided
   * custody counted busy: the answer {@link AGENT_BUSY} gives over the wire, for the hub's keep-alive and
   * for a restart of the session keeper, which kills the turns. An agent
   * restart reads {@link restartHolds} instead: the keeper runs a turn on
   * through one.
   */
  async busyNow(): Promise<AgentBusyReport> {
    // Recovery must defer retirement, not the machine control reply. A hold
    // can outlast the hub's five-second RPC window; unknown is honestly busy.
    const ready = this.custodyReady;
    const recovery = ready
      ? []
      : [...this.#custodyInstances, `agent:recovery-${this.#custodyState}`];
    const instances = [
      ...new Set([
        ...(await this.turnsRunning()),
        ...recovery,
        ...this.#imageRequests.values(),
      ]),
    ];
    return {
      busy: instances.length,
      instances,
      ready,
      recovery: this.#custodyState,
      ...(this.#custodyError ? { error: this.#custodyError } : {}),
    };
  }

  /**
   * What an agent restart would cut that only the supervisor can see; what
   * runs elsewhere in this process holds for itself (`restart.ts`). A running
   * turn is not on it, nor an ask waiting for its answer: the keeper holds the
   * child, and the next agent attaches to it and parks the ask again.
   *
   * - custody not decided yet: a restart now starts the takeover over;
   * - a session start, or a reattach, in flight;
   * - an image generation, a workspace being cut and a command the hub asked
   *   for, each of which runs in this process (their queues name them);
   * - each harness's own operations ({@link Harness.restartHolds}).
   */
  restartHolds(): RestartHold[] {
    const queued = (prefix: string): string[] =>
      this.#queues
        .busy()
        .filter((key) => key.startsWith(prefix))
        .map((key) => key.slice(prefix.length));
    return mergeHolds(
      this.custodyReady
        ? [
            {
              reason: "starting",
              ids: [
                ...new Set([
                  ...this.#adopting.keys(),
                  ...this.#attaching.keys(),
                ]),
              ],
            },
          ]
        : [
            {
              reason: "custody",
              ids: [...this.#custodyInstances, `machine:${this.#custodyState}`],
            },
          ],
      [
        { reason: "image", ids: [...this.#imageRequests.keys()] },
        { reason: "workspace", ids: queued("workspace:") },
        { reason: "command", ids: queued("command:") },
      ],
      ...this.#harnesses.all().map((adapter) => adapter.restartHolds())
    );
  }

  /**
   * The carried sessions the hub wants kept awake, as its last heartbeat ack
   * listed them (`HeartbeatAckPayload.keepAwake`): what only the hub knows of
   * and only the session's process can serve, today a keep-alive's pings.
   * Not known until a hub has said, and no session sleeps before then.
   */
  #keptAwake: ReadonlySet<string> | undefined;

  /** The hub's heartbeat ack: the whole list, replacing the last. */
  keepAwake(ids: readonly string[]): void {
    this.#keptAwake = new Set(ids);
  }

  /**
   * A session taken over from the agent before this one has been at rest
   * since it last wrote, not since this agent met it, and its harness's own
   * catalog dates that. Counted from the meeting instead, every agent restart
   * (which every deploy is) would start each idle session's half hour again.
   */
  async #dateActivity(
    instanceId: string,
    adapter: Harness,
    session: HarnessSession,
    cwd: string
  ): Promise<void> {
    const met = Date.now();
    this.#live.activeAt(instanceId, met);
    if (!session.sessionId) {
      return;
    }
    const info = await adapter
      .getSessionInfo(session.sessionId, cwd)
      .catch(() => undefined);
    // Unless it has done something since, or is no longer this session.
    if (
      info?.lastModified &&
      this.#live.sessions.get(instanceId) === session &&
      this.#live.lastActive(instanceId) === met
    ) {
      this.#live.activeAt(instanceId, Math.min(met, info.lastModified));
    }
  }

  /**
   * Why a carried session cannot be put to sleep now, in words; nothing when
   * it is at rest. THE list of what stopping its processes would lose:
   *
   *  - a turn that is running, a send still on its way into one included (a
   *    harness is busy from the moment it is handed a send);
   *  - an ask or a permission it parked: the answer goes to the process that
   *    asked, and no other;
   *  - a subagent, a background command, a monitor or a workflow it started
   *    and that is still running;
   *  - a prompt cache the hub's keep-alive is pinging to keep warm: a ping is
   *    a turn of this process, and the hub sends none to a sleeping session
   *    ({@link keepAwake});
   *  - a conversation not named yet: a session that has never taken a turn
   *    has nothing to wake from. A move takes one all the same, as the hub
   *    starts one nobody wrote in from nothing (core `relaunchOf`).
   *
   * `serverBusy` is opencode's own word on its turns ({@link Harness.busyInstances}),
   * which no local set can stand in for; a sweep reads it once for every
   * session it looks at.
   *
   * `unsure` marks the answers that are not the session doing or holding
   * anything, only this daemon unable to tell yet: its custody still being
   * decided, opencode's server not saying. They keep it up for now and leave
   * its rest counted from where it was.
   */
  async #awake(
    instanceId: string,
    session: HarnessSession,
    {
      serverBusy,
      keepAliveAside = false,
      forMove = false,
    }: {
      serverBusy?: string[];
      /** The hub's keep-alive is left out: {@link CONTROL_RESTLESS} asks for the rest alone. */
      keepAliveAside?: boolean;
      /** A move's stop: what its resume on the new account brings back is not counted ({@link HarnessSession.holding}). */
      forMove?: boolean;
    } = {}
  ): Promise<{ why: string; unsure?: true; later?: true } | undefined> {
    if (this.#adopting.has(instanceId)) {
      return { why: "its custody is still being decided", unsure: true };
    }
    for (const ask of this.#openAsks.values()) {
      if ("instanceId" in ask && ask.instanceId === instanceId) {
        return { why: "an ask is waiting for its answer" };
      }
    }
    if (this.#live.turnRunning(instanceId)) {
      return { why: "a turn is running" };
    }
    if (this.#live.subagentsRunning(instanceId) > 0) {
      return { why: "a subagent is running" };
    }
    if (!(session.sessionId || forMove)) {
      return { why: "it has no conversation to wake from yet" };
    }
    if (!(keepAliveAside || this.#keptAwake)) {
      return {
        why: "the hub has not yet said which sessions it keeps awake",
        unsure: true,
      };
    }
    if (!keepAliveAside && this.#keptAwake?.has(instanceId)) {
      return { why: "the hub is keeping its prompt cache warm" };
    }
    const held = heldBy(session, forMove);
    if (held) {
      return held;
    }
    if (traitsOf(session.harness).custody === "server") {
      const busy = serverBusy ?? (await serverBusyInstances(this.#harnesses));
      if (busy.includes(instanceId)) {
        return {
          why: `the ${session.harness} server reports its turn running`,
        };
      }
      // `<harness>:…` is its server's activity not known, or an operation of
      // the adapter's own in flight: no word on this session either way.
      if (busy.some((id) => id.startsWith(`${session.harness}:`))) {
        return {
          why: `the ${session.harness} server cannot say whether a turn is running`,
          unsure: true,
        };
      }
    }
    return undefined;
  }

  /**
   * Why a carried session's process cannot be ended for a move now
   * ({@link #awake}): the hub's keep-alive left out, and what its resume on
   * the new account brings back not counted.
   */
  #awakeForMove(
    instanceId: string,
    session: HarnessSession
  ): Promise<{ why: string; unsure?: true; later?: true } | undefined> {
    return this.#awake(instanceId, session, {
      keepAliveAside: true,
      forMove: true,
    });
  }

  /**
   * Whether `instanceId`'s process holds a turn now: one running (a send on
   * its way into it included, as a harness is busy from the moment it is
   * handed one) or an ask it parked, whose answer goes to this process alone.
   */
  #inTurn(instanceId: string): boolean {
    if (this.#live.turnRunning(instanceId)) {
      return true;
    }
    for (const ask of this.#openAsks.values()) {
      if ("instanceId" in ask && ask.instanceId === instanceId) {
        return true;
      }
    }
    return false;
  }

  /**
   * Waits for `running`'s turn to end before a start that replaces its
   * process ({@link #spawnClaimed}): a relaunch for a mode, an account move
   * or a hook never cuts a turn, whatever it was running. Nothing is sent to
   * the process meanwhile (what is sent waits behind the start, for the
   * process it starts), but what the turn needs from here reaches it
   * ({@link #relaunchWaits}). Answers `stopped`, in words, when a stop ended
   * the wait; nothing once the turn has ended or the process is gone.
   */
  #turnEnded(
    instanceId: string,
    running: HarnessSession
  ): Promise<{ stopped?: string }> {
    if (!this.#inTurn(instanceId)) {
      return Promise.resolve({});
    }
    const since = Date.now();
    console.info(turnWords.relaunchWaits(instanceId));
    // Looked at now and every TURN_END_LOOK_MS after, until the turn has
    // ended or the process is gone; a stop cuts it ({@link dispatch}).
    const ended = lookUntil(
      { every: TURN_END_LOOK_MS, until: (inTurn: boolean) => !inTurn },
      Effect.sync(
        () =>
          this.#live.sessions.get(instanceId) === running &&
          this.#inTurn(instanceId)
      )
    ).pipe(
      Effect.andThen(
        Effect.suspend(() =>
          Effect.logInfo(
            turnWords.turnEnded(
              instanceId,
              Math.round((Date.now() - since) / 1000)
            )
          )
        )
      ),
      Effect.as({})
    );
    // The promise edge of the wait, cut short by a stop.
    return runPromise(
      cuttable(this.#relaunchWaits, instanceId, ended).pipe(
        Effect.catch((stopped) => Effect.succeed({ stopped: stopped.message }))
      )
    );
  }

  /**
   * Waits until `session` has begun the turn of the message it was handed at
   * rest ({@link #opening}), for the interrupt behind that message to cut:
   * one that comes first cuts nothing, on any harness, and the message then
   * runs to its end. Claude Code even reads an interrupt sent in the same
   * instant ahead of the message (2.1.358, against a mock API: the command
   * ran 3 times of 3, and 0 of 12 once the interrupt waited for the CLI's
   * `started`). At once with no such message: nothing was sent, or a turn
   * runs already, which a later message only joins. False when none has begun
   * and a stop is on its way to the session, which ends that turn itself;
   * throws once {@link TURN_BEGIN_MS} pass with none begun.
   */
  async #turnBegun(
    instanceId: string,
    session: HarnessSession
  ): Promise<boolean> {
    const opens = (): boolean => {
      const uuid = this.#opening.get(instanceId);
      return (
        uuid !== undefined &&
        this.#live.sessions.get(instanceId) === session &&
        this.#handed.get(instanceId)?.has(uuid) === true
      );
    };
    // The promise edge of the wait.
    const waited = await runPromise(
      lookUntil(
        {
          every: TURN_BEGIN_LOOK_MS,
          until: (waits: boolean) => !waits,
          deadlineMs: TURN_BEGIN_MS,
        },
        Effect.sync(() => opens() && !this.#stopsComing.has(instanceId))
      )
    );
    if (waited.kind === "deadline") {
      throw new Error(
        harnessWords.turnNotBegun(
          session.harness,
          Math.round(waited.after / 1000)
        )
      );
    }
    return !opens();
  }

  /**
   * What `takes` says session `instanceId` left running goes on without its
   * process, which this agent is about to end (`how`), as `to`'s
   * (kept-jobs.ts): or this throws, and nothing of it changed.
   */
  async #keep(
    instanceId: string,
    takes: Takes,
    how: "continued" | "moved" | "restarted",
    to = instanceId
  ): Promise<void> {
    const goesOn = await this.#kept.keep(instanceId, takes, {
      how,
      to,
      workspace: this.#placed.get(instanceId)?.workspace,
    });
    // Nor does its harness process's end end it here (left-running.ts).
    this.#leftRunning.goesOn(instanceId, goesOn);
  }

  /**
   * PUTS A SESSION TO SLEEP when it is at rest ({@link #awake}): everything
   * it runs is stopped — the harness, the MCP servers it started and their
   * browsers, through the adapter's own stop — and the hub is told, which
   * files the row `sleeping`. Its conversation stays where its harness stores
   * it, and the hub's wake starts it again from there on its next message.
   *
   * Run on the session's own queue, behind whatever was already on its way to
   * it and ahead of whatever follows, so it is decided against the sends that
   * came before and the ones after find it asleep. A send the hub sent before
   * it heard finds no process and goes back to the hub ({@link #send}), which
   * owes it to the process its wake starts.
   *
   * `retire`: its process runs an old version ({@link #retire}), so the
   * hub's keep-alive is left out, as {@link CONTROL_RESTLESS} leaves it: a
   * ping is no work of the session's, and the cache it keeps warm is the old
   * binary's.
   *
   * What its commands left behind (`nohup`, `setsid`) goes on while it
   * sleeps ({@link #keep}); one that would end with the process keeps the
   * session up, as a background command does.
   */
  async sleep(
    instanceId: string,
    retire = false
  ): Promise<{ asleep: boolean; awake?: string }> {
    const session = this.#live.sessions.get(instanceId);
    if (!session) {
      return { asleep: this.#asleep.has(instanceId) };
    }
    const awake = await this.#awake(instanceId, session, {
      keepAliveAside: retire,
    });
    if (awake) {
      return { asleep: false, awake: awake.why };
    }
    const takes = await this.#kept.takes(instanceId, session);
    if (takes.ends) {
      return { asleep: false, awake: takes.ends };
    }
    await this.#keep(instanceId, takes, "restarted");
    const left = await this.#endAtRest(instanceId, session);
    if (left) {
      return { asleep: false, awake: left };
    }
    runSync(
      Effect.logInfo(
        `put ${instanceId} to sleep: at rest, its ${session.harness} processes are stopped${retire ? ", for they ran an old version and its next start runs this machine's" : ""}`
      )
    );
    return { asleep: true };
  }

  /**
   * ENDS A SESSION'S PROCESS FOR A MOVE OF ITS FOLDER (core
   * `CONTROL_PAUSE_FOR_MOVE`), between turns: as a sleep ends it, with what
   * it left running (a background command, a monitor, a process a command
   * left behind, one that went on from an earlier process of it) ended too
   * and answered, for it is tied to the folder that moves. A reply under way (a turn, an ask waiting, a subagent) keeps it,
   * and the move waits; the person can interrupt it. A session with no
   * process here is paused.
   *
   * Run on the session's own queue, as {@link sleep} is: what was sent
   * before it has been handed over and counts as a turn, and a send behind it
   * finds no process and goes back to the hub, which holds it until the move
   * has started the session again.
   */
  async pauseForMove(instanceId: string): Promise<PausedForMove> {
    const session = this.#live.sessions.get(instanceId);
    if (!session) {
      return { paused: true };
    }
    const awake = await this.#awakeForMove(instanceId, session);
    if (awake && !awake.later) {
      return { paused: false, replying: true, why: awake.why };
    }
    const tasks = await this.#endedByFolderMove(instanceId, session);
    const left = await this.#endAtRest(instanceId, session);
    if (left) {
      return { paused: false, replying: false, why: left };
    }
    tasks.push(...(await this.#kept.end(instanceId)));
    if (awake?.later) {
      await this.#endWork(instanceId, "moved");
    }
    console.info(
      `[folder-move] ${instanceId}: its ${session.harness} process ended between turns for a move of its folder${tasks.length > 0 ? `, ending ${tasks.length} background task(s)` : ""}`
    );
    return tasks.length > 0
      ? { paused: true, ended: { tasks } }
      : { paused: true };
  }

  /** What a move of its folder ends with session `instanceId`'s process, read before it ends: its background tasks, and each process its commands left behind, by its pid. */
  async #endedByFolderMove(
    instanceId: string,
    session: HarnessSession
  ): Promise<EndedTask[]> {
    const held = session.heldForLater().flatMap((hold) => hold.ids);
    const tasks =
      held.length > 0 ? (await session.endedForMove(held)).tasks : [];
    const { endsLeft, goesOn } = await this.#kept.takes(instanceId, session);
    const behind = await leftAsEnded(
      goesOn.filter((one) => !("taskId" in one))
    );
    return [...tasks, ...endsLeft, ...behind];
  }

  /**
   * Ends a session's process at rest, as a sleep ends it, and files it
   * asleep: undefined once it has, else why it still runs (its process
   * outlived its kill, and the hub hears that).
   */
  async #endAtRest(
    instanceId: string,
    session: HarnessSession
  ): Promise<string | undefined> {
    const processGeneration = this.#generations.get(instanceId);
    // Carried, and listed on every beat, until it has stopped: a beat that no
    // longer listed it first would have the hub settle it as ended.
    this.#live.stopsHere(session);
    await session.stop();
    // Asleep only once no keeper holds its process, as a stop says `stopped`
    // only then ({@link #stop}). `session.stop()` closes the CLI's stdin and
    // its `Query`, and the SDK's own SIGTERM and SIGKILL for a child still
    // there come on unref'd timers 2 s and 7 s on, in this process: an agent
    // restarted inside them left a CLI the hub had filed asleep, which no
    // custody names again, running in its workspace's clone; the hub then
    // closed that workspace under it (build-box, 2026-10-18).
    const left = await endHeld(instanceId).then(
      () => undefined,
      (error: unknown) =>
        error instanceof Error ? error : new Error(String(error))
    );
    this.#live.drop(instanceId, { why: "slept" });
    if (left) {
      // Still running past its kill: not asleep, and the hub hears why.
      this.#fail(instanceId, left, processGeneration);
      return left.message;
    }
    this.#asleep.add(instanceId);
    this.#gone(instanceId, processGeneration);
  }

  /** The {@link CLI_OUTDATED} lines said, by their uuid: each once. */
  readonly #outdatedSaid = new Set<string>();

  /**
   * RETIRES A PROCESS ON AN OLD VERSION ({@link HarnessSession.outdated}):
   * put to sleep the moment it is at rest ({@link sleep} with `retire`),
   * never mid-turn, whatever its idle time; its next message wakes it on the
   * machine's version. Not at rest, it is tried again on the next sweep, and
   * its row is told once ({@link CLI_OUTDATED}). On the session's own queue,
   * as the idle sleep is.
   */
  #retire(
    instanceId: string,
    session: HarnessSession,
    outdated: { uuid: string; words: string }
  ): void {
    this.#queues
      .run(instanceId, async () => {
        const slept = await this.sleep(instanceId, true);
        // Asleep now, or no longer carried here: nothing runs the old one.
        if (!slept.awake || this.#outdatedSaid.has(outdated.uuid)) {
          return;
        }
        this.#outdatedSaid.add(outdated.uuid);
        runSync(
          Effect.logInfo(
            `${instanceId}: ${outdated.words} Not yet: ${slept.awake}.`
          )
        );
        this.#sayToSession(
          instanceId,
          {
            subtype: CLI_OUTDATED,
            uuid: outdated.uuid,
            session_id: session.sessionId ?? "",
            content: outdated.words,
          },
          session.harness
        );
      })
      .catch((error: unknown) =>
        warn(
          `putting ${instanceId} to sleep for its old version failed: ${error}`
        )
      );
  }

  /**
   * The sessions among `ids` that are not at rest, each with why
   * ({@link CONTROL_RESTLESS}): {@link #awake}'s test with the hub's
   * keep-alive left out, and a session with a spawn or a send still on its
   * way to it counted as not at rest too. One this machine neither carries
   * nor has anything on its way to is at rest. Stops nothing.
   */
  async #restless(ids: string[]): Promise<Record<string, string>> {
    const restless: Record<string, string> = {};
    const serverBusy = await serverBusyInstances(this.#harnesses);
    for (const instanceId of ids) {
      if (this.#queues.isBusy(instanceId)) {
        restless[instanceId] = "something sent to it is still on its way";
        continue;
      }
      if (this.#adopting.has(instanceId)) {
        restless[instanceId] = "its custody is still being decided";
        continue;
      }
      const session = this.#live.sessions.get(instanceId);
      if (!session) {
        continue;
      }
      const awake = await this.#awake(instanceId, session, {
        serverBusy,
        keepAliveAside: true,
      });
      if (awake) {
        restless[instanceId] = awake.why;
      }
    }
    return restless;
  }

  /**
   * Every carried session at rest for {@link IDLE_SLEEP_MS} is put to sleep,
   * and every one whose process runs an old version as soon as it is at rest
   * ({@link #retire}).
   */
  async #sweepIdle(): Promise<void> {
    const carried = [...this.#live.sessions];
    detach(this.#fleet.lookAtRules(), "lookAtRules");
    if (this.#custodyState === "ready") {
      await dropStartedWith((instanceId) =>
        this.#live.sessions.has(instanceId)
      );
    }
    if (carried.length === 0) {
      return;
    }
    const serverBusy = await serverBusyInstances(this.#harnesses);
    const now = Date.now();
    for (const [instanceId, session] of carried) {
      const outdated =
        (await session.outdated()) ??
        (await startedOtherwise(instanceId, {
          denials: !session.takesDenials,
          extensions: session.loadsExtensions === true,
          ...(session.controls[CONTROL_RELOAD_PLUGINS]
            ? {
                reload: () =>
                  runControl(session.controls, CONTROL_RELOAD_PLUGINS, []),
              }
            : {}),
        }).catch((error: unknown) =>
          warn(
            `what ${instanceId} was started with was not read: ${errorText(error)}`
          )
        ));
      if (outdated) {
        this.#retire(instanceId, session, outdated);
        continue;
      }
      const awake = await this.#awake(instanceId, session, { serverBusy });
      if (awake) {
        if (!awake.unsure) {
          this.#live.touch(instanceId);
        }
        continue;
      }
      if (now - (this.#live.lastActive(instanceId) ?? now) < IDLE_SLEEP_MS) {
        continue;
      }
      this.#queues
        .run(instanceId, async () => {
          await this.sleep(instanceId);
        })
        .catch((error: unknown) =>
          warn(`putting ${instanceId} to sleep failed: ${error}`)
        );
    }
  }

  /**
   * `instanceId`'s process has ended or is being ended ({@link
   * LiveSessions.drop}), or never came to be: what it held is let go. A
   * session of a harness whose sessions share one process ends so too, asleep
   * or stopped, while that process runs on.
   */
  #processEnded(instanceId: string): void {
    const hold = this.#holds.get(instanceId);
    if (hold) {
      this.#letHoldGo(hold);
    }
  }

  /**
   * What a session's process held, let go: the file it read its credential
   * from, once the hub has revoked that, and its MCP gate, whose processes
   * end with the last session that holds it. The pages of the gate's browser
   * door close then too, kept to open again as a session comes back; those of
   * a session in a workspace close with its boundary (boundary/stop.ts).
   */
  #letHoldGo({ credential, gate, member }: ProcessHold): void {
    letCredentialGo(credential);
    const ended = mcpHost.leaveGate(gate, member);
    if (credential.workspace === undefined) {
      for (const id of ended) {
        closeBrowserDoor(id);
      }
    }
  }

  /**
   * What the supervisor itself holds of a process that is gone, dropped with
   * it ({@link LiveSessions.drop}). Not its preview: a relaunch comes
   * through here too, and the session it continues still has the preview
   * open. The hub owns that lifetime and ends it on an explicit close or a
   * stop.
   */
  #forgetProcess(instanceId: string): void {
    this.#opening.delete(instanceId);
    this.#cacheCold.delete(instanceId);
    this.#failureRun.delete(instanceId);
    this.#line.delete(instanceId);
    this.#streams.forget(instanceId);
    // The process this mark counted in is over — a relaunch or a death.
    // Whatever produces frames next is not replaying the hub's own past.
    this.#ingested.delete(instanceId);
    this.#parkedAsks.delete(instanceId);
    for (const [requestId, ask] of this.#openAsks) {
      if ("instanceId" in ask && ask.instanceId === instanceId) {
        this.#openAsks.delete(requestId);
      }
    }
    // A fleet MCP install no row names any more may have waited on this
    // session's process alone (mcp-install.ts).
    retireInstalls(() => this.instanceIds).catch((error: unknown) =>
      warn(`retiring old fleet MCP installs failed: ${errorText(error)}`)
    );
  }

  /**
   * Let go of every session without ending one.
   *
   * This used to stop them, and stopping is not what a restart wants: `stop()`
   * ends the child's stdin, and a claude that loses stdin exits. The children
   * live in sessiond's cgroup rather than this daemon's precisely so a restart
   * can be free, and a daemon that killed them on the way out spent that for
   * nothing — the deploy path restarts this process on every push to main.
   *
   * So only this daemon's bookkeeping is dropped. The procs stay where they
   * are, and the next daemon adopts them through {@link takeHeld}, which
   * is the hand-back this detach exists to leave possible.
   *
   * An operator ending a session still goes through `stop`, and sessiond going
   * down still takes its children with it. Neither is a restart.
   */
  detach(): void {
    for (const instanceId of [...this.#live.sessions.keys()]) {
      this.#live.drop(instanceId, { why: "detached" });
    }
  }

  /** The lane control `method` is declared with reads its own arguments for its key ({@link ControlLane}); none, the default's. */
  #laneOf<K extends ControlName>(
    method: K,
    args: ControlArgs<K>,
    requestId: string
  ): string | undefined {
    const lane = this.#controls[method]?.lane ?? HARNESS_LANES[method];
    return lane?.({ args, requestId });
  }

  /**
   * A message the hub sent this machine, refused as it arrived (core
   * machine-inbound.ts `readMachineInbound`): a control that named its
   * request is answered with its refusal under it; a start, a send, a stop
   * or a file request with an error frame naming its verb, as one that
   * failed is; anything else is said in the log alone. Nothing of it ran.
   */
  refuse(read: InboundRefusal): void {
    const { error, instanceId, requestId, verb } = read;
    if (verb === "control" && requestId !== undefined) {
      this.sink({
        kind: "control_result",
        instanceId,
        requestId,
        ok: false,
        error,
        refusal: { kind: "unknown", message: error },
      });
      return;
    }
    warn(error);
    if (
      verb === "spawn" ||
      verb === "send" ||
      verb === "stop" ||
      verb === "fs"
    ) {
      this.sink({ kind: "error", instanceId, requestId, verb, message: error });
    }
  }

  /** `envelope` run as its verb says ({@link dispatch}). */
  #route(envelope: MachineInbound): Promise<void> {
    switch (envelope.verb) {
      case "spawn":
        return this.#spawn(envelope.payload);
      case "send":
        return this.#sendOrWords(envelope.payload);
      case "stop":
        return this.#stop(envelope.payload);
      case "control":
        return this.#control(envelope.payload);
      case "fs":
        return this.#fs(envelope.payload);
      case "admission":
      case "frames":
      case "heartbeat":
      case "launch":
      case "register":
        break;
    }
    return Promise.resolve();
  }

  #recoveryUnavailable(payload: SpawnPayload, reason: string): void {
    if (payload.reattachOnly) {
      this.sink({
        kind: "recovery_unavailable",
        instanceId: payload.instanceId,
        processGeneration: payload.processGeneration,
        reason,
      });
    }
  }

  /**
   * A launch waits here until every file of the fleet's rules reads whole on
   * its machine (fleet-converger.ts `rules`): it never starts without the
   * fleet's hooks and denied tools. While the hub has yet to send them, the
   * session's transcript says once why it waits, as for the machine's room
   * ({@link #roomForStart}), and a stop ends the wait the same way. Then for
   * each row that reaches it in `cwd` and the hub can't open, where this
   * machine has no copy of it (fleet-unopened.ts): once it is settled and in
   * force here, the start goes on.
   */
  async #rulesForStart(
    instanceId: string,
    harness: HarnessKind,
    cwd: string | undefined
  ): Promise<void> {
    const { owed, whole } = this.#fleet.rules();
    if (owed) {
      console.info(
        `[session] ${instanceId}: start waits for the fleet's rules`
      );
      this.#sayWaiting(instanceId, harness, fleetRulesWords.startWaits(owed));
    }
    const asked = Effect.sync(() => this.#fleet.rules()).pipe(
      Effect.repeat(Schedule.spaced(ROOM_POLL_MS))
    );
    await runPromise(
      cuttable(
        this.#roomWaits,
        instanceId,
        Effect.raceFirst(
          fromPromise(() => whole),
          asked
        )
      )
    );
    const why = cwd && (await this.#fleet.rowsOwed(harness, cwd));
    if (!(cwd && why)) {
      return;
    }
    console.info(`[session] ${instanceId}: ${why}`);
    this.#sayWaiting(instanceId, harness, fleetRulesWords.startWaits(why));
    await runPromise(
      cuttable(
        this.#roomWaits,
        instanceId,
        fromPromise(() => this.#fleet.rowsOwed(harness, cwd)).pipe(
          Effect.repeat({
            schedule: Schedule.spaced(ROOM_POLL_MS),
            until: (still) => still === undefined && !this.#fleet.converging(),
          })
        )
      )
    );
  }

  /** Why `instanceId`'s start waits, in its transcript ({@link ROOM_HELD}). */
  #sayWaiting(instanceId: string, harness: HarnessKind, content: string): void {
    this.sink({
      kind: "frame",
      instanceId,
      harness,
      message: noticeMessage({
        subtype: ROOM_HELD,
        uuid: `room-${crypto.randomUUID()}`,
        timestamp: new Date().toISOString(),
        content,
      }),
    });
  }

  /**
   * A launch waits here while its machine's room on memory fails (agent
   * machine-room.ts `measureMemoryRoom`: Linux's memory available and the
   * room under the memory limit above the cgroup the current keeper starts
   * its children in, as its welcome names it; the Mac's pressure level),
   * measured again every {@link ROOM_POLL_MS}. Never refused: the session's
   * transcript says once why it waits, in the machine's readings
   * ({@link ROOM_HELD}), and the hub waits on its start as long as that line
   * stands. A stop ends the wait ({@link dispatch}). A keeper that cannot be
   * reached fails the start, as its spawn would.
   */
  async #roomForStart(instanceId: string, harness: HarnessKind): Promise<void> {
    const measure = async () =>
      measureMemoryRoom(
        process.platform === "linux"
          ? (await this.#keepers.current()).cgroup
          : undefined
      );
    const room = await measure();
    if (room.ok) {
      return;
    }
    const began = Date.now();
    console.info(`[session] ${instanceId}: start waits: ${room.words}`);
    this.#sayWaiting(instanceId, harness, roomHeldSentence(room.words));
    // Measured every ROOM_POLL_MS after the last measure ended, until there
    // is room; a stop cuts it, and the start fails with the stop's words.
    const roomMade = Effect.sleep(ROOM_POLL_MS).pipe(
      Effect.andThen(fromPromise(measure)),
      Effect.repeat({ until: (measured) => measured.ok })
    );
    await runPromise(cuttable(this.#roomWaits, instanceId, roomMade));
    console.info(
      `[session] ${instanceId}: starts after ${Math.round((Date.now() - began) / 1000)} s waiting for memory`
    );
  }

  /**
   * A launch's boundary, waited for while its workspace's view can't be
   * mounted for something that passes (layer.ts {@link ViewRefused}): the
   * view it had last is still closing, or its machine is short of memory for
   * a moment. Its first ask tries for some seconds itself. After that the
   * session's transcript says once why it waits, as for the machine's room
   * ({@link #roomForStart}), what it was sent stays its own, and a stop ends
   * the wait between two asks, never an ask under way. A view that can't be mounted for good fails the
   * start, said once.
   */
  async #boundaryForStart(
    instanceId: string,
    harness: HarnessKind,
    bounded: () => Promise<Boundary | undefined>
  ): Promise<Boundary | undefined> {
    const passes = (error: Error): error is Rejected =>
      error instanceof Rejected &&
      error.cause instanceof ViewRefused &&
      error.cause.passes;
    let said = false;
    const sayOnce = (why: string) =>
      Effect.sync(() => {
        if (said) {
          return;
        }
        said = true;
        console.info(`[session] ${instanceId}: start waits: ${why}`);
        this.#sayWaiting(instanceId, harness, folderViewWords.startWaits(why));
      });
    return await runPromise(
      cuttableWhere(this.#roomWaits, instanceId, (cut) =>
        fromPromise(bounded).pipe(
          Effect.tapError((error) =>
            passes(error)
              ? sayOnce(error.message).pipe(
                  Effect.andThen(
                    Effect.raceFirst(Effect.sleep(ROOM_POLL_MS), cut)
                  )
                )
              : Effect.void
          ),
          Effect.retry({ while: passes })
        )
      )
    );
  }

  /**
   * What a launch runs on, asked of the hub as its process is about to start
   * ({@link launchGrant}): its credential, minted now, and its account. A
   * launch held on its way (custody, an update, its queue) so never runs on
   * a credential the hub has since replaced. A refusal is the start's
   * failure, in the hub's sentence, and the throw says it once. Where the
   * session was read to work goes with the ask (core `LaunchAsk.workplace`).
   */
  async #granted(
    payload: SpawnPayload
  ): Promise<Exclude<LaunchGrant, { refusal: string }>> {
    const grant = await this.launchGrant(
      payload,
      this.#workplacesRead.get(payload.instanceId)?.workplace
    );
    if ("refusal" in grant) {
      throw new Error(grant.refusal);
    }
    // Known before the process can print it: nothing it sends carries it.
    rememberCredential(payload.instanceId, grant.sessionCredential);
    return grant;
  }

  /**
   * WHAT AN ATTACHED CHILD MUST ANSWER GOES AHEAD OF WHAT IS SENT TO IT, NOT
   * AHEAD OF ITS ATTACH. The child is published the moment its `Query` is on
   * it: a live process, this session's, running, its turn under way. Its
   * stored mode and its credential are then asked of it, from the job that
   * attached it at the head of its session's queue, so every send behind
   * that job reaches the child only once it is in its mode and its
   * credential is proved. The child answers when it can: Claude Code reads
   * its input while a tool runs, but answers its control requests one at a
   * time, behind the `initialize` every attach sends first, which waits on
   * the session's start and its command listing (CLI 2.1.296, `YL`); a
   * child that answered nothing for minutes (c56c678f on a Mac at load
   * 150-650, 2026-10-13) once left its session unattached and unowned.
   *
   * A harness that can read the credential its held process carries says
   * it, so this agent redacts it too (a pi host's was recorded when this
   * agent installed it). A child refused here (no credential) is stopped,
   * and that is its failure. One whose process ended meanwhile was said by
   * its closing; a stop cut it short and says itself.
   */
  async #settleAttached(
    instanceId: string,
    session: HarnessSession,
    adapter: Harness,
    mode: SpawnPayload["permissionMode"],
    processGeneration: string | undefined,
    stopped: AbortSignal | undefined
  ): Promise<void> {
    try {
      let refused = false;
      await this.#answers(
        session,
        (async () => {
          await applyStoredPermissionMode(session, mode);
          const held = await verifyHeldCredential(session);
          if (held.credential) {
            rememberCredential(instanceId, held.credential);
          }
          ({ refused } = held);
        })(),
        stopped
      );
      // Refused by the hub: the harness stopped it and said why.
      if (refused) {
        return;
      }
      console.info(
        `[custody] ${instanceId}: answered after its attach: ${mode === undefined ? "no stored mode" : `in its stored mode (${mode})`}, its credential proved`
      );
      this.#fleet.healFleetMcp([{ instanceId, mcp: true, settings: true }]);
    } catch (problem) {
      if (stopped?.aborted || this.#live.sessions.get(instanceId) !== session) {
        return;
      }
      // Its process ending refuses what it was asked: its closing says so.
      const alive = isKeeperHarness(adapter)
        ? await adapter.custody
            .candidates()
            .then(({ procs }) =>
              procs.some(
                (held) =>
                  held.alive &&
                  sessionOfProc(held.procId)?.instanceId === instanceId
              )
            )
            .catch(() => undefined)
        : undefined;
      if (alive === false || this.#live.sessions.get(instanceId) !== session) {
        return;
      }
      this.#live.drop(instanceId, { why: "unverified", ended: session });
      // biome-ignore lint/suspicious/noEmptyBlockStatements: best effort — the refusal below is the outcome either way
      await session.stop().catch(() => {});
      this.#fail(
        instanceId,
        new HeldProcessRefused(
          `The session's CawCo MCP credential could not be verified after the agent attached to it, so it was stopped: ${errorText(problem)}`,
          { cause: problem }
        ),
        processGeneration
      );
    }
  }

  /**
   * Whether a spawn for a session this agent already carries is a recovery of
   * that very process, which is kept: recovery delivery and the register ack
   * may name the same attachment (shared by Claude adoption, pi resume and
   * OpenCode reattach). A spawn that says it relaunches (a move to another
   * account) replaces the process instead.
   */
  /** A session saying its CLI runs a boundary hook that fails open ({@link BOUNDARY_RELAUNCH}), kept for the relaunch that replaces it. */
  #noteFailOpen(instanceId: string, message: NeutralMessage): void {
    if (message.type === "system" && message.subtype === BOUNDARY_RELAUNCH) {
      this.#failOpen.add(instanceId);
    }
  }

  /** A Claude process's manual `/compact` boundary: that process is replaced at rest ({@link COMPACT_RELAUNCH}). */
  #noteCompact(
    kind: HarnessKind,
    session: HarnessSession | null,
    message: NeutralMessage
  ): void {
    if (
      this.#harnesses.of(kind)?.relaunchesOnManualCompact &&
      session &&
      message.type === "system" &&
      message.subtype === "compact_boundary" &&
      message.compact_metadata?.trigger === "manual"
    ) {
      this.#compactedHere.add(session);
    }
  }

  /**
   * At a turn's end of a Claude process that ran a manual `/compact`: asks
   * the hub to relaunch it onto its conversation ({@link COMPACT_RELAUNCH})
   * when it is at rest by the test a move's stop takes (store-carry.ts `#stopForCarry`:
   * no turn, no ask, no send on its way, nothing its resume would not bring
   * back). Not at rest, it is asked again at its next turn's end.
   */
  async #askCompactRelaunch(
    instanceId: string,
    session: HarnessSession | null
  ): Promise<void> {
    if (
      !(session && this.#compactedHere.has(session)) ||
      this.#live.sessions.get(instanceId) !== session
    ) {
      return;
    }
    const awake = await this.#awakeForMove(instanceId, session);
    if (awake || this.#queues.isBusy(instanceId)) {
      console.info(
        `[compact] ${instanceId}: its process ran a manual /compact; it is replaced at a later turn's end, not now: ${awake?.why ?? "something sent to it is still on its way"}`
      );
      return;
    }
    console.info(
      `[compact] ${instanceId}: its process ran a manual /compact and is at rest; the hub is asked to relaunch it`
    );
    this.#outbox.frame({
      kind: "frame",
      instanceId,
      harness: session.harness,
      message: { type: "system", subtype: COMPACT_RELAUNCH },
    });
  }

  /**
   * At a turn's end of a session on THE OLD WAY (session-credential.ts),
   * once no build that needs it can come back: asks the hub to relaunch it
   * ({@link CREDENTIAL_RELAUNCH}) when nothing runs in its process that its
   * end would take: no turn, ask, subagent or background command, and no
   * command it left behind or that runs on without it. Otherwise it is asked
   * again at its next turn's end.
   */
  async #askCredentialRelaunch(
    instanceId: string,
    session: HarnessSession | null
  ): Promise<void> {
    if (
      !session ||
      this.#live.sessions.get(instanceId) !== session ||
      onTrial()
    ) {
      return;
    }
    if (session.nameCredentialFile) {
      session.nameCredentialFile();
      return;
    }
    const pid = this.#hubTakesCredentialAsk
      ? await session.processId()
      : undefined;
    const way = pid === undefined ? "new" : await startedWay(pid);
    if (way === "unread" && !this.#unreadWay.has(session)) {
      this.#unreadWay.add(session);
      console.info(
        `[credential] ${instanceId}: how its process was started can't be read, so if it was before its credential had a file, it stays that way until it is next started`
      );
    }
    if (way !== "old") {
      return;
    }
    const awake = await this.#awake(instanceId, session, {
      keepAliveAside: true,
    });
    const { endsLeft, endsTasks, goesOn } = await this.#kept.takes(
      instanceId,
      session
    );
    if (
      awake ||
      endsLeft.length + endsTasks.length + goesOn.length > 0 ||
      this.#kept.tasksOf(instanceId) > 0 ||
      this.#queues.isBusy(instanceId)
    ) {
      console.info(
        `[credential] ${instanceId}: its process was started before its credential had a file; it is replaced at a later turn's end, not now: ${awake?.why ?? "something it started still runs, or something sent to it is on its way"}`
      );
      return;
    }
    console.info(
      `[credential] ${instanceId}: its process was started before its credential had a file and is at rest; the hub is asked to relaunch it`
    );
    this.#outbox.frame({
      kind: "frame",
      instanceId,
      harness: session.harness,
      message: { type: "system", subtype: CREDENTIAL_RELAUNCH },
    });
  }

  #reuseRecovery(payload: SpawnPayload): boolean {
    const { instanceId, requestId: ack } = payload;
    if (
      (payload.reattachOnly || payload.resume) &&
      !payload.resume?.atMessage &&
      !payload.relaunch &&
      this.#live.sessions.has(instanceId)
    ) {
      if (ack) {
        this.sink({
          kind: "control_result",
          instanceId,
          requestId: ack,
          ok: true,
        });
      }
      return true;
    }
    return false;
  }

  /**
   * A spawn runs once its session's earlier start or attach has ended, never
   * beside it: that would put a second process, or a second `Query` on the
   * child being attached, beside one that may yet finish. The earlier one is
   * ahead of it in the session's queue ({@link dispatch},
   * {@link #holdChild}) and ends as its child answers, ends or is stopped, so
   * this one then meets the truth: the session carried (a recovery of it is
   * taken as done), or not, and it runs.
   */
  async #spawn(payload: SpawnPayload): Promise<void> {
    const id = payload.instanceId;
    if (this.#reuseRecovery(payload)) {
      return;
    }
    // Claimed before the first await: its custody is being decided from here.
    this.#adopting.add(id);
    cutStartOver(id);
    // A start that attaches to a held child is cut short by a stop, as a
    // custody attach is.
    // A custody attach queued behind it keeps the one it holds.
    const attach =
      (payload.reattachOnly || payload.resume) && !this.#attaching.has(id)
        ? new AbortController()
        : undefined;
    if (attach) {
      this.#attaching.set(id, attach);
    }
    try {
      await this.#spawnClaimed(payload, attach?.signal);
    } finally {
      if (attach && this.#attaching.get(id) === attach) {
        this.#attaching.delete(id);
      }
      this.#adopting.delete(id);
    }
  }

  /**
   * The processes a start again ends ({@link #stopForRestart}). One that ends
   * its background commands as it stops lists none by then, and that list is
   * what the hub tells the session of: it is kept from the hub.
   */
  readonly #replaced = new WeakSet<HarnessSession>();

  /** A keep-alive ping in flight for the session is over once `message` says that it read anything else. */
  #endPing(instanceId: string, message: NeutralMessage): void {
    const ping = this.#live.keepAlivePing(instanceId);
    if (
      ping &&
      message.type === "system" &&
      message.subtype === MESSAGES_READ &&
      message.read?.some((id) => id !== ping)
    ) {
      this.#live.keepAliveEnded(instanceId);
    }
  }

  /** Whether `message` is the list of background commands `session` gives as a start again ends them ({@link #replaced}). */
  #emptied(session: HarnessSession | null, message: NeutralMessage): boolean {
    return (
      session !== null &&
      this.#replaced.has(session) &&
      message.type === "system" &&
      message.subtype === "background_tasks_changed"
    );
  }

  /**
   * Ends the process a start again of session `instanceId` replaces, what it
   * left running going on without it ({@link #keep}). What can't go on ends,
   * and the hub tells the session of each (cut-turns.ts `tellCutTasks`).
   */
  async #stopForRestart(
    instanceId: string,
    running: HarnessSession
  ): Promise<void> {
    let outright = false;
    try {
      const takes = await this.#kept.takes(instanceId, running);
      await this.#keep(instanceId, takes, "restarted");
      outright = endsOutright(takes);
    } catch (error) {
      warn(
        `${instanceId}: it starts again, and what it left running could not be left running without its process: ${errorText(error)}`
      );
    }
    this.#replaced.add(running);
    await running.stop(outright);
  }

  // biome-ignore lint/complexity/noExcessiveCognitiveComplexity: one claimed spawn owns preparation, address acknowledgement, publication and refusal cleanup
  async #spawnClaimed(
    payload: SpawnPayload,
    stopped?: AbortSignal
  ): Promise<void> {
    const { instanceId, cwd, harness: kind, scratch, requestId: ack } = payload;
    // A start again: what its last process was refused is over, and the
    // sends kept for it come from the hub behind this spawn.
    this.#keeperRefused.delete(instanceId);
    if (payload.processGeneration) {
      this.#generations.set(instanceId, payload.processGeneration);
    }
    if (payload.title) {
      this.#titles.set(instanceId, payload.title);
    }
    if (payload.workspace || payload.hostScratch) {
      this.#atWork.add(instanceId);
    } else {
      this.#atWork.delete(instanceId);
    }
    if (!kind) {
      throw new Error(
        "A start names the harness it runs on; this one named none."
      );
    }
    // A launch runs on the model the hub named (hub start-models.ts), never
    // on `default`, which is no model named; a reattach launches nothing,
    // and its process runs on what it runs on.
    if (!(
      payload.reattachOnly ||
      (payload.model && payload.model !== "default")
    )) {
      throw new Error(spawnWords.startModel.unnamedAtMachine);
    }
    const adapter = adapterFor(this.#harnesses, kind);
    if (payload.resume && !payload.resume.fork) {
      this.#resumable.set(instanceId, {
        adapter,
        sessionKey: payload.resume.sessionKey,
        cwd,
      });
    }
    // Whether this launch let go of its session's process or asked for a new
    // one, and the session that came of it: what a failure ends
    // ({@link #endLaunched}).
    let launching = false;
    let launched: HarnessSession | undefined;
    try {
      if (payload.scratchWorktree) {
        await this.#ownFolders.recorded(instanceId, payload.scratchWorktree, {
          launches: !payload.reattachOnly,
          processGeneration: payload.processGeneration,
          projectId: payload.projectId,
        });
      } else if (!(payload.reattachOnly || payload.ownFolder)) {
        await this.#ownFolders.visited(instanceId, cwd);
      }
      let workdir = await folderFor(payload, (asked) =>
        this.#ownFolders.cut(instanceId, {
          cwd: asked,
          from: payload.ownFolder?.from,
          processGeneration: payload.processGeneration,
          projectId: payload.projectId,
          told: !payload.clean,
          unsaved: payload.ownFolder?.unsaved === true,
        })
      );
      if (workdir === undefined) {
        this.#recoveryUnavailable(
          payload,
          "The recovery directory is no longer available."
        );
        return;
      }
      if (payload.resume && !this.#live.sessions.has(instanceId)) {
        // A resume can also arrive after a failed custody attachment. Read
        // sessiond and join adoption before allowing the normal absent-process
        // spawn; an attachment failure never authorises replacing a held child.
        if (isKeeperHarness(adapter)) {
          const welcome = await adapter.custody.candidates();
          const proc = welcome.procs.find(
            (held) =>
              held.alive &&
              sessionOfProc(held.procId)?.instanceId === instanceId
          );
          if (proc) {
            const running = await adapter.custody.turnRunning(
              instanceId,
              proc.head,
              payload.resume.sessionKey
            );
            this.#parkedAsks.set(instanceId, payload.parkedAsks ?? []);
            await this.#adoptClaimed(
              adapter,
              {
                spec: { ...payload, cwd: workdir },
                proc,
                running,
              },
              {
                ingested: payload.ingested ?? this.#ingested.get(instanceId),
                turnOpen: payload.turnOpen === true,
              },
              stopped
            );
          }
        }
        if (this.#reuseRecovery(payload)) {
          return;
        }
      }
      // Every launch after the first goes back to the session's own folder.
      workdir = this.#ownFolders.folder(instanceId)?.dir ?? workdir;

      this.#spinOffs.spawned(instanceId, {
        dir: workdir,
        harness: adapter.kind,
        scratch: !!scratch,
      });

      // A spawn for an instance already running is a relaunch: replace the
      // process under the same id, settling the old one first, once its turn
      // has ended. A process is never ended mid-turn for a start again (a
      // mode, an account move, a hook), whoever asked for it.
      let running = this.#live.sessions.get(instanceId);
      if (running) {
        if (this.#reuseRecovery(payload)) {
          return;
        }
        const ended = await this.#turnEnded(instanceId, running);
        if (ended.stopped) {
          console.info(`[session] ${instanceId}: ${ended.stopped}`);
          if (payload.resume?.atMessage) {
            this.#rewindsStopped.add(instanceId);
          }
          if (ack) {
            this.sink({
              kind: "control_result",
              instanceId,
              requestId: ack,
              ok: false,
              error: ended.stopped,
            });
          }
          return;
        }
        running = this.#live.sessions.get(instanceId);
      }
      if (running) {
        // Ended by this daemon: its end is no failure ({@link LiveSessions.stopsHere}).
        this.#live.drop(instanceId, { why: "relaunched", ended: running });
        launching = !payload.reattachOnly;
        if (launching) {
          startLaunches(ack);
        }
        await this.#stopForRestart(instanceId, running);
      }
      // What the process this replaces was handed and never read goes back to
      // the hub, which hands it to this one behind its start.
      this.#handBack(instanceId);

      if (payload.ingested) {
        this.#ingested.set(instanceId, payload.ingested);
      }
      // A launch waits for the machine's memory before anything of it
      // starts, its grant included; a reattach starts nothing.
      if (!payload.reattachOnly) {
        await this.#rulesForStart(
          instanceId,
          kind,
          // A fenced session takes none of the fleet's settings.
          payload.fence ? undefined : workdir
        );
        await this.#roomForStart(instanceId, kind);
      }
      // Read before the grant is asked, which takes the reading to the hub.
      const place = await this.#placeOf(payload, workdir);
      const othersFolder = await isOthersFolder(workdir);
      if (othersFolder && !payload.reattachOnly) {
        refuseOthersFolder(adapter.kind);
      }
      // A launch runs on what the hub grants it now, as its process starts,
      // and on nothing it was sent ({@link #granted}). A reattach launches
      // nothing: its process holds its credential, and runs where it runs.
      const grant = payload.reattachOnly
        ? undefined
        : await this.#granted(payload);
      // Its scoped memory documents are the grant's alone, whatever the
      // spawn carried.
      const spec: SpawnPayload = grant
        ? {
            ...payload,
            accountDir: grant.accountDir,
            homeLoginMove: grant.homeLoginMove,
            instructions: othersFolder
              ? [...(grant.instructions ?? []), OTHERS_FOLDER_TOLD]
              : grant.instructions,
          }
        : payload;
      if (!spec.reattachOnly) {
        const at = await adapter.startsIn({ ...spec, cwd: workdir });
        if (at) {
          await refuseShut(at, spec.resume?.sessionKey);
        }
      }
      // A launch in a workspace keeps the tool results its harness saves in
      // a folder of its own, which its boundary reads (`Harness.spill`); a
      // reattach launches nothing, and its folder is read already. A harness
      // that keeps no such folder (descriptor `spills`) is asked for none.
      const spill =
        place && !spec.reattachOnly && descriptorOf(adapter.kind).spills
          ? await adapter.spill(spec, workdir, place.id)
          : undefined;
      const holder: { session: HarnessSession | null } = { session: null };
      // A work item's session runs every shell command inside its workspace's
      // boundary, and does not start without one: the refusal is the spawn's.
      // A Claude session's account goes with it: the boundary reads that
      // account's user layer by the paths the session is given.
      const { boundary, ctx } = await this.#sessionContext(
        spec,
        workdir,
        adapter,
        holder,
        { othersFolder, place },
        !!spec.reattachOnly,
        spill?.dir,
        grant?.sessionCredential
      );
      launching = !spec.reattachOnly;

      if (spec.resume) {
        this.#resumable.set(instanceId, {
          adapter,
          sessionKey: spec.resume.sessionKey,
          cwd: workdir,
        });
      } else {
        this.#resumable.delete(instanceId);
      }
      this.#failures.delete(instanceId);
      this.#unsentFailures.delete(instanceId);
      // A launch reads its harness's instruction files: none may lead out
      // of what the workspace reads. A reattach reads none.
      if (!spec.reattachOnly) {
        const refusal = await instructionsRefused(
          this.#placed.get(instanceId),
          "this launch"
        );
        if (refusal) {
          throw new Error(refusal);
        }
      }
      if (launching) {
        startLaunches(ack);
        this.#startsAnew(instanceId);
      }
      const started = launching
        ? await startsWith(workdir, spec.clean === true)
        : undefined;
      const session = spec.reattachOnly
        ? await adapter.reattach(spec, ctx)
        : await adapter.spawn(spill?.spec ?? spec, ctx);
      if (!session) {
        this.#processEnded(instanceId);
        this.#recoveryUnavailable(
          spec,
          "The harness found no live session to reattach."
        );
        return;
      }
      holder.session = session;
      launched = launching ? session : undefined;
      // A launch is in its mode and holds its credential before it is
      // published; a reattach is published at once, and its held child
      // answers behind that ({@link #settleAttached}).
      if (grant) {
        await applyStoredPermissionMode(session, spec.permissionMode);
        await admit(session, { credential: grant.sessionCredential });
      }
      // Refused its input while it was starting: it is not a session to
      // hand work to, and the refusal has said so.
      const refused = this.#keeperRefused.get(instanceId);
      if (refused) {
        throw refused;
      }
      this.#live.carry(instanceId, session);
      if (started) {
        await keepStartedWith(instanceId, started);
      }
      if (boundary && this.#failOpen.delete(instanceId)) {
        console.info(
          `boundary: relaunched ${instanceId} onto the fail-closed hook`
        );
      }
      session.attached();
      if (payload.reattachOnly) {
        detach(
          this.#dateActivity(instanceId, adapter, session, workdir),
          "dateActivity"
        );
      } else {
        this.#live.activeAt(instanceId, Date.now());
      }
      this.#asleep.delete(instanceId);
      // A reattach that met a running turn said so before there was a session
      // to carry the pulse ({@link LiveSessions.emitPulse} drops it): said now.
      if (this.#live.turnRunning(instanceId)) {
        this.#live.emitPulse(instanceId, true);
      }
      // The session is in place. Worth saying out loud for a relaunch, whose
      // caller has nothing else to wait on.
      if (ack) {
        this.sink({
          kind: "control_result",
          instanceId,
          requestId: ack,
          ok: true,
        });
      }
      if (spec.reattachOnly) {
        this.#adopting.delete(instanceId);
        await this.#settleAttached(
          instanceId,
          session,
          adapter,
          spec.permissionMode,
          spec.processGeneration,
          stopped
        );
      }
    } catch (error) {
      // A stop cut the attach short: the stop behind it ends the child and
      // says so.
      if (stopped?.aborted) {
        console.info(
          `[session] ${instanceId}: its attach let go for a stop: ${error instanceof Error ? error.message : String(error)}`
        );
        if (ack) {
          this.sink({
            kind: "control_result",
            instanceId,
            requestId: ack,
            ok: false,
            error: "The session was stopped before it was attached.",
          });
        }
        return;
      }
      const cancelled = this.#addressCancelled.delete(instanceId);
      if (cancelled) {
        return;
      }
      if (error instanceof HarnessRecoveryRefused) {
        // Known surviving custody is reported even for inspection-only recovery.
        // It is neither a dead conversation nor permission to replace a runner.
        this.#failures.set(instanceId, error.message);
        warn(`custody ${instanceId} refused: ${error.message}`);
        this.sink({
          kind: "error",
          instanceId,
          processGeneration: payload.processGeneration,
          verb: "register",
          message: error.message,
        });
        if (ack) {
          this.sink({
            kind: "control_result",
            instanceId,
            requestId: ack,
            ok: false,
            error: error.message,
          });
        }
        return;
      }
      // A held session its harness could not take back (its server refused
      // it, or stayed out of reach past its budget) is settled as
      // unavailable: the hub owes its sends at once, and its next start is a
      // start of its own. A start that ends so falls through and fails once,
      // below, but for one whose server answered nobody: that refused nothing,
      // and what it was sent is owed too.
      if (
        error instanceof ReattachSilent ||
        (error instanceof ReattachFailed && payload.reattachOnly === true)
      ) {
        this.#failures.set(instanceId, error.message);
        warn(`custody ${instanceId} settled unattached: ${error.message}`);
        this.#processEnded(instanceId);
        this.sink({
          kind: "recovery_unavailable",
          instanceId,
          processGeneration: payload.processGeneration,
          reason: error.message,
        });
        if (ack) {
          this.sink({
            kind: "control_result",
            instanceId,
            requestId: ack,
            ok: false,
            error: error.message,
          });
        }
        return;
      }
      // A probe that found nothing to attach says nothing to the hub, but
      // why it found nothing goes in the journal; a held process refused at
      // attach was stopped, and that is its failure.
      if (payload.reattachOnly && !(error instanceof HeldProcessRefused)) {
        warn(
          `reattach ${instanceId} found nothing: ${error instanceof Error ? error.message : String(error)}`
        );
        return;
      }
      // The keeper refused its process its input: the refusal failed the
      // session and kept its sends ({@link #refusedInput}); its caller hears it.
      const refusal = this.#keeperRefused.get(instanceId);
      if (refusal) {
        if (ack) {
          this.sink({
            kind: "control_result",
            instanceId,
            requestId: ack,
            ok: false,
            error: refusal.message,
          });
        }
        return;
      }
      const failed =
        error instanceof StoreUnread
          ? startWaits(error.harness, error.why)
          : ((await startUnwritten(error)) ?? error);
      const message = failed instanceof Error ? failed.message : String(failed);
      // The journal too: the row's `error` and the control result both leave
      // this process, and a diagnosis on the machine itself was once blind to
      // why a resume died.
      warn(`spawn ${instanceId} failed: ${errorText(error)}`);
      if (launching) {
        await this.#endLaunched(instanceId, launched);
      }
      if (ack) {
        this.sink({
          kind: "control_result",
          instanceId,
          requestId: ack,
          ok: false,
          error: message,
        });
      }
      this.#fail(
        instanceId,
        failed,
        payload.processGeneration,
        this.#live.sessions.has(instanceId)
      );
    }
  }

  /**
   * What a launch that failed had started, ended before the hub hears it
   * failed, as every failed session's process is ({@link #endFailed}): its
   * harness's session `launched`, when it came up (refused its mode or its
   * credential), and any child a keeper holds for it. Left running, no one
   * drove it, and what the session was sent waited beside a live process.
   */
  async #endLaunched(
    instanceId: string,
    launched: HarnessSession | undefined
  ): Promise<void> {
    if (launched && this.#live.sessions.get(instanceId) === launched) {
      this.#live.drop(instanceId, { why: "refused", ended: launched });
    }
    try {
      await launched?.stop();
      await endHeld(instanceId);
      // Failed before there was a session, nothing says it closed.
      this.#processEnded(instanceId);
    } catch (problem) {
      warn(
        `${instanceId}: its process could not be ended after its start failed: ${errorText(problem)}`
      );
    }
  }

  /**
   * The workspace the session of `spec` works in, or none: the hub's word, a
   * launch's and a takeover's alike, whatever stands at its folder now. A
   * spawn with no word (the session's first start, a session or a hub from
   * before the hub kept it) has its folder read, `folder` as it is launched
   * or was: inside a workspace's clone, or among what its session made
   * elsewhere (workspace-records.ts `madeBy`), it is that workspace's,
   * anywhere else it is in none, a place (a person's own folder) among them, and the hub is
   * told, to say it from then on (core `SessionWorkplace`). A folder that
   * can't be read whole throws: that is never none. A workspace being cut is
   * waited for: nothing starts in one that isn't whole (workspace-cuts.ts).
   */
  async #placeOf(
    { instanceId, processGeneration, workplace, workspace }: SpawnPayload,
    folder: string
  ): Promise<WorkspaceRef | undefined> {
    this.#workplacesRead.delete(instanceId);
    const named = workspace ?? workplace?.workspace;
    if (named) {
      await cutEnded(named.id);
      return named;
    }
    if (workplace) {
      return;
    }
    const held = await workspaceHolding(folder);
    if (processGeneration) {
      const read = {
        kind: "session_workplace" as const,
        instanceId,
        processGeneration,
        workplace: { workspace: held ?? null },
      };
      this.#workplacesRead.set(instanceId, read);
      this.sink(read);
    }
    return held;
  }

  /**
   * Where a session runs ({@link #placeOf}), and the context it runs with:
   * its workspace's boundary and its browser's door. One reading
   * for a launch and for a child taken back after an agent restart
   * ({@link #adoptClaimed}), so a session taken back is bounded as it was
   * launched. `recovery`: a child taken back, not a launch. `spill` is a
   * launch's own folder (`Harness.spill`); a launch passes the credential
   * its grant gave, and an attach none (its process proves its own).
   */
  async #sessionContext(
    spec: SpawnPayload,
    workdir: string,
    adapter: Harness,
    holder: { session: HarnessSession | null },
    {
      othersFolder,
      place,
    }: { othersFolder: boolean; place: WorkspaceRef | undefined },
    recovery: boolean,
    spill?: string,
    sessionCredential?: string
  ): Promise<{ boundary: Boundary | undefined; ctx: HarnessContext }> {
    // A work item's spawn names its workspace and its project, the
    // workspace's: its boundary reads that project's folder.
    const bounded = () =>
      boundaryFor(
        place,
        traitsOf(spec.harness).accountDir
          ? (spec.accountDir?.accountId ?? spec.homeLoginMove?.accountId)
          : undefined,
        spec.workspace ? spec.projectId : undefined,
        spill,
        adapter.kind
      );
    const boundary = await (recovery
      ? bounded()
      : this.#boundaryForStart(spec.instanceId, adapter.kind, bounded));
    // Its doors to the machine's container runtimes (session-containers.ts),
    // so what its work starts stops with it. A workspace's boundary reaches
    // no runtime at all: a bounded session gets none. Doors that did not
    // open leave the session without them, and it is told so.
    let shut: string | undefined;
    const doors = boundary
      ? undefined
      : await openContainerDoors(spec.instanceId).catch((error: unknown) => {
          shut = errorText(error);
          warn(
            `${spec.instanceId}: its doors to the container runtimes did not open, so containers it starts are not stopped with it: ${shut}`
          );
          return { env: {}, untracked: [] };
        });
    const containerEnv = doors?.env;
    // A host-scope delegate's own scratch dir, its commands' `TMPDIR`
    // (host-scratch.ts): made on each spawn, after a settle removed it too.
    const hostTmp =
      !boundary && spec.hostScratch
        ? await hostScratchReady(spec.hostScratch)
        : undefined;
    // Its own scratch dir, where what it was handed landed, when it has one
    // (inputs.ts `inputsHome`): opened again with the session.
    rootScratch(sessionScratchDir(spec.instanceId));
    // A runtime it reaches with no door: it is told once, as it launches.
    const untracked = containersUntrackedWords(doors?.untracked ?? [], shut);
    if (untracked && !recovery) {
      this.#sayToSession(
        spec.instanceId,
        {
          subtype: CONTAINERS_UNTRACKED,
          uuid: `containers-untracked-${spec.instanceId}`,
          content: untracked,
        },
        adapter.kind
      );
    }
    // The person reads in its transcript why it has none of what is there.
    if (othersFolder && !recovery) {
      this.#sayToSession(
        spec.instanceId,
        {
          subtype: OTHERS_FOLDER,
          uuid: `others-folder-${spec.instanceId}`,
          content: ownConfigWords.othersFolder,
        },
        adapter.kind
      );
    }
    const ctx = this.#context(
      spec.instanceId,
      workdir,
      adapter,
      holder,
      spec.processGeneration,
      boundary && place ? { boundary, workspace: place.id } : undefined,
      sessionCredential,
      recovery,
      gateOf(spec, workdir, place?.id),
      {
        ...(containerEnv ? { containerEnv } : {}),
        ...(hostTmp ? { hostTmp } : {}),
        ...(othersFolder ? { othersFolder: true } : {}),
      }
    );
    return { boundary, ctx };
  }

  /**
   * The supervisor's side of one session, built once and shared by both ways a
   * session can arrive: a fresh {@link #spawn}, and a {@link reattach} that
   * attaches to a child which outlived the agent. Shared deliberately —
   * two copies of this wiring is two places for the pulse, the busy set and
   * the frame routing to drift apart.
   */
  #context(
    instanceId: string,
    workdir: string,
    adapter: Harness,
    holder: { session: HarnessSession | null },
    processGeneration: string | undefined,
    bounded: { boundary: Boundary; workspace: string } | undefined,
    sessionCredential: string | undefined,
    recovery: boolean,
    gate: SessionGate,
    told: Pick<HarnessContext, "containerEnv" | "hostTmp" | "othersFolder">
  ): HarnessContext {
    const boundary = bounded?.boundary;
    if (!processGeneration) {
      throw new Error("The hub did not supply this process's generation.");
    }
    // Every session reaches its MCP servers through its gate (mcp-gate.ts),
    // held while this process runs, which its token opens till then: the
    // gate's own processes end with the last one that holds it.
    const member: GateMember = {
      instanceId,
      key: `${instanceId}:${processGeneration}`,
    };
    mcpHost.joinGate(gate.id, member, gate.home);
    this.#generations.set(instanceId, processGeneration);
    this.#placed.set(instanceId, {
      harness: adapter.kind,
      ...(boundary && bounded
        ? {
            boundaryPid: boundary.pid,
            workspace: bounded.workspace,
            policy: boundary.policy,
            cwd: workdir,
          }
        : {}),
    });
    const launchOf = (message: NeutralMessage) =>
      speaksForAccount(message) ? { processGeneration } : {};
    // Whether the session is still being taken back: until its process is in
    // `holder`, a failure is of the attach, which the hub tries again. From
    // then on it is the session's own, as a started one's is.
    const takingBack = () => recovery && !holder.session;
    const credentialHolder: CredentialHolder = {
      generation: processGeneration,
      instanceId,
      ...(bounded ? { workspace: bounded.workspace } : {}),
    };
    const hold: ProcessHold = {
      credential: credentialHolder,
      gate: gate.id,
      member,
    };
    // A process of the session before this one, whose end was never heard here.
    const earlier = this.#holds.get(instanceId);
    if (earlier && earlier.credential.generation !== processGeneration) {
      this.#letHoldGo(earlier);
    }
    this.#holds.set(instanceId, hold);
    if (sessionCredential) {
      freshCredential(credentialHolder);
    }
    holdCredential(credentialHolder);
    return {
      othersInWorkspace: () =>
        this.#othersIn(bounded?.workspace, [
          instanceId,
          ...this.#kept.formerOf(instanceId),
        ]),
      recordSessionAddress: (sessionId) => {
        const known = this.#addressAcknowledged.get(instanceId);
        if (
          known?.sessionId === sessionId &&
          known.generation === processGeneration
        ) {
          return Promise.resolve();
        }
        const previous = this.#addressWaiting.get(instanceId);
        if (
          previous?.sessionId === sessionId &&
          previous.generation === processGeneration
        ) {
          // The promise edge of the wait for the hub's acknowledgement.
          return runPromise(Deferred.await(previous.ack));
        }
        const pending = {
          sessionId,
          generation: processGeneration,
          ack: Deferred.makeUnsafe<void, SessionAddressRefused>(),
        };
        this.#addressWaiting.set(instanceId, pending);
        this.sink({
          kind: "session_address",
          instanceId,
          sessionId,
          processGeneration,
        });
        // The promise edge of the wait for the hub's acknowledgement.
        return runPromise(
          Deferred.await(pending.ack).pipe(
            Effect.ensuring(
              Effect.sync(() => {
                if (this.#addressWaiting.get(instanceId) === pending) {
                  this.#addressWaiting.delete(instanceId);
                }
              })
            )
          )
        );
      },
      instanceId,
      cwd: workdir,
      ...(bounded ? bounded : {}),
      ...(this.#ingested.get(instanceId)
        ? { ingested: this.#ingested.get(instanceId) }
        : {}),
      ...(recovery ? { parkedAsks: this.#parkedAsks.get(instanceId) } : {}),
      ...(sessionCredential ? { sessionCredential } : {}),
      credentialEnv: (credential) =>
        credentialEnv(credentialHolder, credential),
      ...told,
      mcpGate: mcpGateOf(gate.id, member),
      /**
       * The sessiond line the NEXT frame is derived from. Optional on purpose:
       * an adapter that does not read its frames off a ring never calls it,
       * and the supervisor's behaviour is then exactly what it always was.
       */
      line: (srcEpoch: string, srcSeq: number) => {
        this.#line.set(instanceId, { srcEpoch, srcSeq });
      },
      frame: (message) => {
        this.#noteShell(instanceId, holder, message);
        this.#noteFailOpen(instanceId, message);
        this.#noteCompact(adapter.kind, holder.session, message);
        this.#noteTurn(instanceId, message, {
          processGeneration,
          sessionId: holder.session?.sessionId ?? undefined,
        });
        this.#noteRead(instanceId, message);
        this.#noteAnswer(instanceId, message);
        this.#endPing(instanceId, message);
        const keepAlive = this.#live.keepAlivePing(instanceId) !== undefined;
        this.#countGoingOn(instanceId, message);
        this.#observeCacheFrame(instanceId, adapter.kind, message, keepAlive);
        if (keepAlive) {
          message.keepAlive = true;
        }
        const src = this.#line.get(instanceId);
        this.#line.delete(instanceId);
        if (message.type === "result" && !keepAlive) {
          this.#spinOffs.tagQuest(instanceId, adapter);
        }
        // Folded before the forward decision: the pulse is local state being
        // rebuilt from a replay, and a line the hub already has still tells
        // this agent what its own session is doing.
        if (!keepAlive) {
          this.#live.foldPulse(instanceId, adapter, message);
          this.#streams.note(instanceId, adapter.kind, message);
        }
        // AT MOST ONCE. The hub's mark is the hub's word, so a line at or below
        // it has already become a frame there — replaying it would double what
        // a dashboard shows. Above it, or under a different epoch, or with no
        // provenance at all: forwarded.
        if (
          alreadyIngested(this.#ingested.get(instanceId), src) ||
          this.#emptied(holder.session, message)
        ) {
          return;
        }
        // Through the outbox: kept until the hub says it took it, and sent
        // again if the link drops first (outbox.ts).
        this.#outbox.frame({
          kind: "frame",
          instanceId,
          harness: adapter.kind,
          ...(keepAlive ? { keepAlive: true } : {}),
          message,
          ...(src ?? {}),
          ...launchOf(message),
        });
        if (message.type === "result") {
          this.#live.keepAliveEnded(instanceId);
          if (!keepAlive) {
            this.#watchFailure(instanceId, adapter.kind, message, holder);
            this.#askCompactRelaunch(instanceId, holder.session).catch(
              (error: unknown) =>
                warn(
                  `asking ${instanceId}'s relaunch after its /compact failed: ${error}`
                )
            );
            this.#askCredentialRelaunch(instanceId, holder.session).catch(
              (error: unknown) =>
                warn(
                  `asking ${instanceId}'s relaunch onto its credential's file failed: ${error}`
                )
            );
          }
        }
      },
      permission: (request) => {
        if (this.#openAsks.has(request.requestId)) {
          return;
        }
        this.#live.permissionParked(instanceId);
        const body = {
          kind: "permission_request" as const,
          instanceId,
          harness: adapter.kind,
          ...request,
          processGeneration,
        };
        this.#openAsks.set(request.requestId, body);
        this.sink(body);
      },
      permissionResolved: (requestId, outcome, answer) =>
        this.#settleAsk(
          instanceId,
          requestId,
          outcome,
          false,
          answer,
          takingBack()
        ),
      busy: (active) => {
        if (active) {
          this.#live.turnStarted(instanceId);
        } else {
          this.#live.turnEnded(instanceId);
          this.#storeNotes(instanceId);
        }
        // A keep-alive ping is the hub's maintenance, not the session doing
        // anything: its rest is still counted from its own last turn.
        if (this.#live.keepAlivePing(instanceId) === undefined) {
          this.#live.touch(instanceId);
        }
        this.#live.emitPulse(instanceId, true);
      },
      session: (sessionId) =>
        this.#spinOffs.noteQuestSession(instanceId, sessionId, adapter.kind),
      failed: (error) => {
        // A process this daemon ended (a sleep, a stop, a relaunch, a move)
        // ends as that stop says, whatever its harness made of it.
        if (holder.session && this.#live.stoppedHere(holder.session)) {
          this.#endedHere(instanceId, error);
          return;
        }
        if (takingBack()) {
          this.#failures.set(instanceId, String(error));
          return;
        }
        // Its process may still run: its harness's stream failed, not the
        // CLI. Ended here, as a stop ends it, before the hub hears the
        // failure: a failed row holds no workspace (workspaces.ts `holdsOf`),
        // and a CLI left running in one was closed under ({@link #endFailed}).
        if (holder.session) {
          this.#live.stopsHere(holder.session);
        }
        this.#endFailed(instanceId, error, processGeneration);
      },
      died: (signal, error, cut) => {
        const { session } = holder;
        if (session && this.#live.stoppedHere(session)) {
          this.#endedHere(instanceId, error);
          return;
        }
        // The process this runs now, one an earlier agent started and this one
        // took back among them, killed by nothing of this daemon's: the hub
        // starts it again with its turn. One killed before it was this
        // daemon's to run died as a failure does.
        if (!session || this.#live.sessions.get(instanceId) !== session) {
          if (takingBack()) {
            this.#failures.set(instanceId, String(error));
          } else {
            this.#fail(instanceId, error, processGeneration);
          }
          return;
        }
        this.#live.drop(instanceId, { why: "died" });
        this.#gone(instanceId, processGeneration, {
          ...(signal ? { signal } : {}),
          error: signal
            ? `its process was ended by ${signal} from outside CawCo`
            : errorText(error),
          // The commands it cut, with what they printed when its harness
          // kept that (Claude Code), else as its tool calls named them: the
          // hub says each one interrupted in the turn it hands back.
          ...(() => {
            const tracked = this.#cutShells(instanceId);
            const said = cut?.length ? cut : tracked;
            return said.length > 0 ? { cut: said } : {};
          })(),
        });
      },
      leaves: async () => {
        const { session } = holder;
        const takes = session && (await this.#kept.takes(instanceId, session));
        return async () => {
          if (takes) {
            await this.#keep(instanceId, takes, "restarted");
          }
        };
      },
      // Refused for good (its boundary hook, its credential, rules it did not
      // take), its process reaped: no longer one this daemon carries, from
      // now, not once its `Query` has closed. A beat that still listed it
      // read it running again over its failure.
      refused: (error) => {
        const { session } = holder;
        if (session && this.#live.sessions.get(instanceId) === session) {
          this.#live.drop(instanceId, { why: "refused", ended: session });
        }
        this.#fail(instanceId, error, processGeneration);
      },
      keeperRefused: (error) =>
        this.#refusedInput(instanceId, error, processGeneration),
      rejected: (uuid, error) => this.#reject(instanceId, uuid, error),
      emit: (envelope) => this.emit(envelope),
      closed: () => {
        // One never carried here, an attach whose process ended among them, is
        // never dropped.
        this.#letHoldGo(hold);
        // A dead process is never going to answer anything it asked.
        for (const [requestId, body] of this.#openAsks) {
          if (
            "instanceId" in body &&
            body.instanceId === instanceId &&
            body.processGeneration === processGeneration
          ) {
            this.#settleAsk(instanceId, requestId, "cancelled", true);
          }
        }
        if (
          holder.session &&
          this.#live.sessions.get(instanceId) === holder.session
        ) {
          this.#live.drop(instanceId, { why: "closed" });
          // Its process went away of its own accord: a failure has said so
          // (`#fail`), and anything else is the session at rest, its next
          // message waking it ({@link #gone}). One this daemon is stopping
          // (a sleep, a stop) is said by the one stopping it.
          if (this.#live.stoppedHere(holder.session)) {
            return;
          }
          if (this.#failures.has(instanceId)) {
            this.#handBack(instanceId);
          } else {
            this.#gone(instanceId, processGeneration);
          }
        }
      },
    };
  }

  /**
   * A session that fails the same way {@link REPEATED_FAILURE_LIMIT} times in
   * a row, with no send in between, is looping on its own — opencode
   * compacting, continuing and overflowing again, unattended, until someone
   * noticed. Its turn is stopped and the transcript says why, in the
   * failure's own words; the failures themselves are already rows of their
   * own. Any other ending, and any send, starts the count again.
   */
  #watchFailure(
    instanceId: string,
    harness: HarnessKind,
    result: NeutralResultMessage,
    holder: { session: HarnessSession | null }
  ): void {
    if (!result.is_error) {
      this.#failureRun.delete(instanceId);
      return;
    }
    const words = result.errors?.length
      ? result.errors.join("\n")
      : (result.result ?? result.subtype);
    const prior = this.#failureRun.get(instanceId);
    const count = prior?.words === words ? prior.count + 1 : 1;
    if (count < REPEATED_FAILURE_LIMIT) {
      this.#failureRun.set(instanceId, { words, count });
      return;
    }
    this.#failureRun.delete(instanceId);
    console.warn(
      `[agent] ${instanceId}: stopped after ${count} identical failures: ${words}`
    );
    this.sink({
      kind: "frame",
      instanceId,
      harness,
      message: {
        type: "system",
        subtype: REPEATED_FAILURE,
        uuid: crypto.randomUUID(),
        timestamp: new Date().toISOString(),
        ...(result.session_id ? { session_id: result.session_id } : {}),
        content: words,
      },
    });
    const { session } = holder;
    session
      ?.interrupt()
      .then(() => session.noteStopped(words))
      .catch((error: unknown) => {
        console.warn(
          `[agent] ${instanceId}: stopping its repeated failure failed: ${String(error)}`
        );
      });
  }

  /**
   * A session's cache state as its requests measured it: a keep-alive that
   * read under 90% of its prompt from the cache leaves it cold (a changed
   * prefix: 2026-10-04 a ping re-read 26,234 tokens and rewrote 40,941); a
   * real turn's result, whose requests wrote whatever they missed, leaves it
   * warm; a turn whose requests the provider never served leaves it as it was
   * (core `cacheMeasured`).
   */
  #observeCacheFrame(
    instanceId: string,
    harness: HarnessKind,
    message: NeutralMessage,
    keepAlive: boolean
  ): void {
    if (!traitsOf(harness).reportsCacheUse || message.type !== "result") {
      return;
    }
    const measured = cacheMeasured(message);
    if (keepAlive && measured === "miss") {
      this.#cacheCold.add(instanceId);
    } else if (!keepAlive && measured) {
      this.#cacheCold.delete(instanceId);
    }
  }

  /**
   * A HELD CHILD IS THIS AGENT'S FROM THE MOMENT IT IS TAKEN, AND STAYS SO
   * UNTIL IT IS ATTACHED OR ENDS. Its attach (deciding its turn, putting a
   * `Query` on it, its credential and mode) is the first thing in its
   * session's queue ({@link dispatch}), so everything sent to the session
   * meanwhile waits behind it, in order, and nothing of any other session
   * does. It waits as long as the child takes to answer: a child mid-tool on
   * a loaded machine, or stopped by a signal, is still the session's process.
   * Its turn counts as busy until it is decided ({@link #turnPending}), and
   * the hub reads it held and in flight (`pending`), so it attaches nothing
   * beside it. It ends when the child answers (attached), ends (let go: the
   * session is at rest, its next message starting it), or is stopped (the
   * stop behind it ends the child).
   *
   * The custody bound once ended it instead: four Claude children on a Mac
   * at load 150-650 did not answer within 90 s of an agent restart, were "let
   * go undecided" while their claims stayed held, and every send to them
   * came back unread for 40 minutes (2026-10-13).
   */
  #holdChild(
    adapter: KeeperHarness,
    spec: SpawnPayload,
    proc: Claimed["proc"],
    told: HubsWord
  ): void {
    const { instanceId } = spec;
    const stop = new AbortController();
    this.#attaching.set(instanceId, stop);
    this.#turnPending.add(instanceId);
    // Its failure is said and its marks dropped inside its own turn: a start
    // behind it reads #attaching.
    this.#queues.run(instanceId, async () => {
      try {
        await this.#attachHeld(adapter, spec, proc, told, stop.signal);
      } catch (problem) {
        warn(`custody ${instanceId}: its attach failed: ${errorText(problem)}`);
      } finally {
        this.#turnPending.delete(instanceId);
        if (this.#attaching.get(instanceId) === stop) {
          this.#attaching.delete(instanceId);
        }
      }
    });
  }

  /** {@link #holdChild}'s attach, run from the session's queue. */
  async #attachHeld(
    adapter: KeeperHarness,
    spec: SpawnPayload,
    proc: Claimed["proc"],
    told: HubsWord,
    stopped: AbortSignal
  ): Promise<void> {
    const { instanceId } = spec;
    // Started or attached by what ran ahead of it in the queue.
    if (this.#live.sessions.has(instanceId)) {
      return;
    }
    this.#adopting.add(instanceId);
    try {
      const running = await custodyProbe(
        adapter.custody.turnRunning(
          instanceId,
          proc.head,
          spec.resume?.sessionKey
        ),
        stopped
      );
      this.#turnPending.delete(instanceId);
      if (running) {
        this.#live.turnStarted(instanceId);
        // The hub forgot this session's pulse at the register: the rail's
        // Working list hears it from here, not once it is attached.
        this.#live.emitPulse(instanceId, true);
      }
      await this.#adoptClaimed(adapter, { spec, proc, running }, told, stopped);
    } catch (problem) {
      if (
        !this.#live.sessions.has(instanceId) &&
        this.#live.turnEnded(instanceId)
      ) {
        this.#live.emitPulse(instanceId, true);
      }
      await this.#heldNotAttached(adapter, spec, proc, problem, stopped);
    } finally {
      this.#adopting.delete(instanceId);
    }
  }

  /**
   * A held child whose attach ended without attaching it, settled to what is
   * true of it: stopped (the stop behind it says so), ended (the session is
   * at rest, its next message starting it), refused at attach (it was
   * stopped: that is its failure), or alive and not attached (the hub
   * attaches it again from its own reading).
   */
  async #heldNotAttached(
    adapter: KeeperHarness,
    spec: SpawnPayload,
    proc: Claimed["proc"],
    problem: unknown,
    stopped: AbortSignal
  ): Promise<void> {
    const { instanceId, processGeneration } = spec;
    if (stopped.aborted) {
      console.info(
        `[custody] ${instanceId}: its attach let go for a stop: ${errorText(problem)}`
      );
      return;
    }
    const alive = await adapter.custody.candidates().then(
      ({ procs }) =>
        procs.some(
          (held) =>
            held.alive &&
            held.pid === proc.pid &&
            sessionOfProc(held.procId)?.instanceId === instanceId
        ),
      () => undefined
    );
    if (alive === false) {
      warn(
        `custody ${instanceId}: its process ${proc.pid} ended before it was attached; let go (${errorText(problem)})`
      );
      this.#gone(instanceId, processGeneration);
      return;
    }
    // A child refused at attach (its credential, its boundary hook) was
    // stopped: an end, not a recovery the hub retries.
    if (problem instanceof HeldProcessRefused) {
      this.#fail(instanceId, problem, processGeneration);
      return;
    }
    warn(`custody ${instanceId}: held, not attached: ${errorText(problem)}`);
    this.#sessionRecoveryFailed(instanceId, problem, processGeneration);
  }

  #sessionRecoveryFailed(
    instanceId: string,
    problem: unknown,
    _processGeneration?: string
  ): void {
    // The hub retries kept custody from fresh readings; failure is not an end decision.
    this.#failures.set(instanceId, String(problem));
  }

  /**
   * What an attached child must answer before what is sent to it goes to
   * it, waited for until it is answered or the child ends (its `Query` then
   * refuses every request it left open). `stopped` cuts it short: the
   * `Query` lets go of the child, its closing says nothing (the stop does),
   * and the stop behind it ends the child.
   */
  async #answers(
    session: HarnessSession,
    answered: Promise<void>,
    stopped: AbortSignal | undefined
  ): Promise<void> {
    try {
      await custodyProbe(answered, stopped);
    } catch (problem) {
      if (stopped?.aborted) {
        this.#live.stopsHere(session);
        // biome-ignore lint/suspicious/noEmptyBlockStatements: best effort — the stop behind it ends the child either way
        await session.dispose().catch(() => {});
      }
      throw problem;
    }
  }

  /** {@link #attachHeld}'s attach of one held child, its turn decided. */
  async #adoptClaimed(
    adapter: KeeperHarness,
    { spec, proc, running }: Claimed,
    told: HubsWord,
    stopped?: AbortSignal
  ): Promise<void> {
    if (!(await isDirectory(spec.cwd))) {
      this.#recoveryUnavailable(
        { ...spec, harness: adapter.kind, reattachOnly: true },
        "The recovery directory is no longer available."
      );
      return;
    }
    // THE HONEST-LOSS RULE (design §7). A mark in THIS child's sequence space
    // — its keeper's current boot and this process — is a cursor: replay
    // exactly the gap the hub named. Anything else is replayed as NOTHING and
    // followed from head: a mark from a keeper that has since restarted
    // names lines that no longer exist, and one from an earlier process
    // under the same id names another ring. Disk transcripts cover the
    // middle, and a turn the hub still waits on is ended (take-back.ts).
    const mark = told.ingested;
    const epoch = procEpoch(proc.epoch, proc.pid);
    const cursor = resumeCursor(epoch, mark);
    if (cursor !== undefined && mark) {
      this.#ingested.set(spec.instanceId, mark);
    } else {
      this.#ingested.delete(spec.instanceId);
    }
    const { lastEnd } = adapter.custody;
    const { afterSeq, end } = lastEnd
      ? await takeBackFrom(
          { mark: cursor, turnOpen: told.turnOpen },
          running,
          `${epoch}-${proc.head}`,
          () => lastEnd(spec.instanceId, proc.head)
        )
      : { afterSeq: cursor };
    // A held CLI in a workspace is attached only once that workspace's hook
    // is in this build's form, which the agent writes as it starts; others'
    // are not waited for.
    const place = await this.#placeOf(spec, spec.cwd);
    if (place) {
      await custodyProbe(hookArmed(place.id), stopped);
    }
    const holder: { session: HarnessSession | null } = { session: null };
    // Placed and bounded as its launch was, from the same spawn.
    const { ctx } = await this.#sessionContext(
      spec,
      spec.cwd,
      adapter,
      holder,
      { othersFolder: await isOthersFolder(spec.cwd), place },
      true
    );
    // Read off its keeper, never asked of the child: this ends.
    const session = await adapter.custody.adopt(spec, ctx, {
      ...(afterSeq === undefined ? {} : { afterSeq }),
      head: proc.head,
      turnOpen: told.turnOpen,
      turnRunning: running,
    });
    holder.session = session;
    // Attached: the live child is this session's process from here, running.
    this.#live.carry(spec.instanceId, session);
    const call = session.callRunning?.();
    if (call) {
      this.#live.callRunning(spec.instanceId, call);
    }
    detach(
      this.#dateActivity(spec.instanceId, adapter, session, spec.cwd),
      "dateActivity"
    );
    session.attached();
    if (end) {
      this.#sayEnd(spec.instanceId, adapter.kind, ctx, end);
    }
    if (this.#live.turnRunning(spec.instanceId)) {
      this.#live.emitPulse(spec.instanceId, true);
    }
    this.#adopting.delete(spec.instanceId);
    console.info(turnWords.attached(spec.instanceId));
    // Asked of the child, which answers when it can, ahead of what is sent
    // to it ({@link #settleAttached}).
    await this.#settleAttached(
      spec.instanceId,
      session,
      adapter,
      spec.permissionMode,
      spec.processGeneration,
      stopped
    );
  }

  /** The end of a turn the hub waits for and its process will not say again (take-back.ts): with the line that says so, when nothing has it any more. */
  #sayEnd(
    instanceId: string,
    kind: HarnessKind,
    ctx: HarnessContext,
    { isKnown, uuid }: NonNullable<TakeBack["end"]>
  ): void {
    if (!isKnown) {
      this.#sayToSession(
        instanceId,
        { subtype: END_UNHEARD, uuid, content: END_UNHEARD_WORDS },
        kind
      );
    }
    warn(
      `custody ${instanceId}: its turn ended while the hub and this agent were away; ${isKnown ? "its end is said again" : "its keeper no longer holds the end, so one is said in its place"}`
    );
    ctx.frame(endSaid(uuid));
  }

  /**
   * REATTACH (design §4.1, §7), one harness's sessions, as the register ack
   * hands them over (step 4). The agent has restarted; sessiond is still
   * holding the children. Each one the caller names is attached to at once: a
   * full SDK `Query` on the same process, whether it is idle, mid-turn or
   * running background work. No relaunch, so nothing it runs is cut off.
   *
   * The `Query` reads from the hub's own ingest mark (§7's ledger, off the
   * ack), so what the child wrote while no agent was reading reaches the hub
   * exactly once. No mark, or one from another process, follows from head:
   * the honest-loss rule, which replays nothing rather than double what
   * history shows, but for the end of a turn the hub still waits on.
   *
   * Three steps, and only the middle one decides what busy questions hear:
   *  1. CLAIM every row sessiond is holding, without yielding.
   *  2. DECIDE whether each claimed child is mid-turn, all at once, off the
   *     runtime ({@link KeeperCustody.turnRunning}). A running turn is in
   *     `#busy` from then on — attached or not yet.
   *  3. ATTACH them one at a time. On build-box this took 23 s for 138 rows
   *     (2026-10-01), and a busy answer that waited for it, or read `#busy`
   *     before it reached a working row, read 0 while two sessions worked.
   *
   * Which keeper holds each row is the handover's to decide (core
   * handover.ts, the daemon's `takeCustody`), from each keeper's own word
   * read through {@link custodyReader}; this takes one held child the moment
   * that is decided ({@link takeHeld}). What waits on one session waits for
   * that alone, never for the rows after it or another harness.
   */
  custodyReader(kind: KeeperHarnessKind):
    | {
        keepers: () => Promise<string[]>;
        read: (keeper: string) => Promise<KeeperReading>;
      }
    | undefined {
    const adoption = adoptionOf(this.#harnesses, kind);
    return adoption
      ? {
          keepers: () => adoption.custody.keepers(),
          read: (keeper) => adoption.custody.reading(keeper),
        }
      : undefined;
  }

  /**
   * ONE OWNER PER CHILD, ONE QUERY ON IT. One held child taken into custody,
   * the moment the handover decides which keeper holds it: already carried
   * here (`attached`), or held from now on and attached as it answers
   * (`held`, {@link #holdChild}). A hub reconnect while a child is still
   * being attached hands it over again; a second adopt put a second `Query`
   * on the child, whose subscribe took over the first's listener while both
   * had initialised the CLI. A child already carried, being attached, or
   * being started is this daemon's already. Nothing here yields, so no other
   * reattach takes a row between its check and its hold.
   */
  takeHeld(
    kind: KeeperHarnessKind,
    ack: RegisterAckPayload,
    spec: SpawnPayload,
    proc: Claimed["proc"]
  ): "attached" | "held" {
    const adoption = adoptionOf(this.#harnesses, kind);
    if (!adoption) {
      throw new Error(`${kind} keeps no children on sessiond to take back`);
    }
    if (spec.keepAliveTurn) {
      this.#live.keepAliveStarted(spec.instanceId, spec.keepAliveTurn);
    }
    if (this.#live.sessions.has(spec.instanceId)) {
      return "attached";
    }
    if (!(
      this.#adopting.has(spec.instanceId) ||
      this.#attaching.has(spec.instanceId)
    )) {
      this.#parkedAsks.set(
        spec.instanceId,
        ack.parkedAsks?.[spec.instanceId] ?? []
      );
      this.#holdChild(adoption, spec, proc, {
        ingested: ack.ingested[spec.instanceId],
        turnOpen: ack.turnsOpen?.includes(spec.instanceId) ?? false,
      });
    }
    return "held";
  }

  /**
   * A session that never started, or stopped without being asked to. One the
   * session keeper refused at the machine's process limit is said in the
   * sentence a person reads, naming the machine and the session; the keeper's
   * own words about which limit stay in the agent's log.
   */
  /**
   * A KEEPER'S CHILD REACHED ITS LIMIT, AND THE SESSIONS IT TOUCHED ARE TOLD.
   * The child is a session's own process (its procId names the session), a
   * workspace's boundary (every session whose commands run in it, by its
   * pid), or OpenCode's server (every session it holds). Each gets the line in
   * its transcript ({@link LIMIT_REACHED}), which the hub keeps on its row; a
   * child no session runs in (a judge) is said in this agent's log alone.
   */
  #limitReached(message: SessiondLimit): void {
    const { holder, instanceIds } = this.#touched(message.procId, message.pid);
    const content = limitSentence(holder, message.limit, message.max);
    warn(
      `${message.procId}: ${content} (${message.group}, ${message.limit} ${message.count}; told ${instanceIds.length ? instanceIds.join(", ") : "no session"})`
    );
    // In order with what else is owed the hub, and on the next connection
    // when this one is down ({@link #sayGone}).
    for (const instanceId of instanceIds) {
      this.#sayToSession(
        instanceId,
        {
          subtype: LIMIT_REACHED,
          uuid: `limit-${message.group}-${message.limit}-${message.count}`,
          content,
        },
        this.#placed.get(instanceId)?.harness ??
          sessionOfProc(message.procId)?.kind
      );
    }
  }

  /**
   * The sessions keeper child `procId` (its process `pid`) runs: a session's
   * own process its own (its procId names it), a workspace's boundary every
   * session whose commands run in it (by its pid), OpenCode's server every
   * session it holds; a judge none. With what the child is to them, and the
   * workspace a boundary is.
   */
  #touched(
    procId: string,
    pid: number
  ): { holder: LimitHolder; instanceIds: string[]; workspace?: string } {
    const proc = parseProcId(procId);
    if ("instanceId" in proc) {
      return { holder: "session", instanceIds: [proc.instanceId] };
    }
    switch (proc.kind) {
      case "job":
        return { holder: "session", instanceIds: [proc.session] };
      case "boundary": {
        const placed = [...this.#placed].filter(
          ([, one]) => one.boundaryPid === pid
        );
        const workspace = placed.find(([, one]) => one.workspace)?.[1]
          .workspace;
        return {
          holder: "workspace",
          instanceIds: placed.map(([instanceId]) => instanceId),
          ...(workspace ? { workspace } : {}),
        };
      }
      case "opencode-server":
        return {
          holder: "opencode-server",
          instanceIds: serverAdapters(this.#harnesses).flatMap((adapter) =>
            adapter.custody.sessionsOn(procId)
          ),
        };
      case "judge":
        return { holder: "session", instanceIds: [] };
    }
  }

  /**
   * SOMETHING A SESSION STARTED LEAKS, AND THE SESSIONS IT TOUCHED ARE TOLD
   * (leak-watch.ts): each gets the agent's frame ({@link LEAK_FOUND}), which
   * the hub sends it as its own word. In order with what else is owed the
   * hub, and on the next connection when this one is down.
   */
  #leakFound(
    instanceId: string,
    id: string,
    content: string,
    found: LeakFound
  ): void {
    this.#sayToSession(
      instanceId,
      { subtype: LEAK_FOUND, uuid: id, content, leak: found },
      this.#placed.get(instanceId)?.harness
    );
  }

  /**
   * A leak told before has ended (leak-watch.ts): each session it was told
   * to gets the agent's frame ({@link LEAK_ENDED}), by the leak's id, and the
   * hub marks the notice it sent ended. Owed as {@link #leakFound}'s are.
   */
  #leakEnded(instanceIds: string[], id: string): void {
    for (const instanceId of instanceIds) {
      this.#sayToSession(
        instanceId,
        { subtype: LEAK_ENDED, uuid: id },
        this.#placed.get(instanceId)?.harness
      );
    }
  }

  /**
   * Session `instanceId`'s ending, as {@link beginEnding} wrote it down,
   * done (session-containers.ts `finishEnding`): the pods and containers it
   * named stopped, and removed unless named, and the hub told what was done
   * ({@link CONTAINERS_ENDED}), which tells the session that delegated it,
   * else the session: `told`, the one that ended, when `instanceId` is one
   * that went on as it. One that fails stays written down for the next
   * agent's start, and is said.
   */
  #endContainers(
    instanceId: string,
    harness: HarnessKind | undefined,
    told = instanceId
  ): void {
    finishEnding(instanceId)
      .then((ended) => {
        const content = containersEndedWords(ended);
        if (!content) {
          return;
        }
        console.info(`[containers] ${instanceId}: ${content}`);
        this.#sayToSession(
          told,
          {
            subtype: CONTAINERS_ENDED,
            uuid: `containers-ended-${instanceId}-${Date.now()}`,
            content,
          },
          harness
        );
      })
      .catch((error: unknown) =>
        warn(
          `${instanceId}: it ended, but the containers it started could not be read, so they were not stopped: ${errorText(error)}`
        )
      );
  }

  /** As the hub welcomes this agent: which of its sessions are at work ({@link LiveSessions.sayAtWork}). */
  sayAtWork(): void {
    this.#live.sayAtWork();
  }

  /**
   * As the hub welcomes this agent: the containers owed an ending
   * ({@link sessionsOwedEnding}) ended. Of a session whose ending an earlier
   * agent wrote down and did not finish, as its stop would have; of one the
   * hub no longer has on this machine (`instances`), nor one that went on
   * from it (`former`), only said in the log, as nobody is there to tell.
   */
  sweepContainers(welcome: RegisterAckPayload): void {
    sessionsOwedEnding([...welcome.instances, ...(welcome.former ?? [])])
      .then(async ({ gone, unfinished }) => {
        for (const instanceId of unfinished) {
          this.#endContainers(
            instanceId,
            this.#placed.get(instanceId)?.harness
          );
        }
        await Promise.all(
          gone.map(async (instanceId) => {
            const content = containersEndedWords(
              await endSessionContainers(instanceId)
            );
            console.info(
              `[containers] ${instanceId}, a session this hub no longer has: ${content ?? "nothing was there"}`
            );
          })
        );
      })
      .catch((error: unknown) =>
        warn(
          `the containers of ended sessions could not be read as the hub welcomed this agent: ${errorText(error)}`
        )
      );
  }

  /**
   * As the hub welcomes this agent: A PROCESS NOBODY ANSWERS FOR ENDS. The
   * keepers may hold one of a session the hub has no row of on this machine
   * (`instances`): no custody takes it back, nothing stops it, and the keeper
   * holding it never retires (the Mac, 2026-11-07: one held a Claude process
   * for 18 days).
   *
   * THE HUB'S WORD ALONE NEVER ENDS ONE. A hub restored from a backup has no
   * row of a session made since, nor has another hub this machine joined, and
   * either would name a live session gone. So all of this holds too, and what
   * misses any of it is left and said in the log:
   * - its workspace was removed here ({@link cloneRemoved}): the hub that ran
   *   it closed it, whatever the hub answering now remembers;
   * - it was started for the hub this agent serves, by its own environment;
   * - it is between turns, and this agent neither carries it nor is deciding
   *   its custody.
   * Its conversation stays where its harness stores it.
   */
  sweepUnanswered(welcome: RegisterAckPayload): void {
    this.#kept
      .endStopped(
        (welcome.ended ?? []).filter(
          (id) =>
            !(
              this.#live.sessions.has(id) ||
              this.#adopting.has(id) ||
              this.#queues.isBusy(id)
            )
        )
      )
      .then((left) => {
        for (const id of left) {
          console.info(
            `[agent] ${id} was stopped while an agent that didn't know what it left running ran here: that is ended now`
          );
        }
      })
      .catch((error: unknown) =>
        warn(
          `what stopped sessions left running could not be ended as the hub welcomed this agent: ${errorText(error)}`
        )
      );
    const known = new Set(welcome.instances);
    this.#keepers
      .held()
      .then((held) =>
        Promise.all(
          held.map(async (proc) => {
            const named = parseProcId(proc.procId);
            const id =
              named.kind === "job"
                ? named.session
                : sessionOfProc(proc.procId)?.instanceId;
            if (!(proc.alive && id) || known.has(id)) {
              return;
            }
            const stays = await this.#answeredFor(id, proc);
            if (stays) {
              console.info(
                `[agent] ${proc.procId} (${proc.pid}) is of a session this hub has no record of, and is left running: ${stays}`
              );
              return;
            }
            await (named.kind === "job"
              ? this.#kept.end(id)
              : endHeld(id, proc.pid));
            proc.client.release(proc.procId, proc.pid);
            console.info(
              `[agent] ${proc.procId} (${proc.pid}) is ended: this hub has no record of its session, and its workspace ${proc.cwd} was closed and removed`
            );
          })
        )
      )
      .catch((error: unknown) =>
        warn(
          `the processes of sessions this hub has no record of could not be read as it welcomed this agent, so none is ended: ${errorText(error)}`
        )
      );
  }

  /** Why held process `proc` of session `id`, which the hub has no row of, may still be somebody's ({@link sweepUnanswered}); undefined when it is nobody's. */
  async #answeredFor(id: string, proc: HeldProc): Promise<string | undefined> {
    if (
      this.#live.sessions.has(id) ||
      this.#adopting.has(id) ||
      this.#queues.isBusy(id)
    ) {
      return "this agent has it";
    }
    if (!(proc.cwd && (await cloneRemoved(proc.cwd)))) {
      return `its folder ${proc.cwd ?? "is not known"} was not a workspace closed here`;
    }
    const hub = `${CAWCO_ENV.hubUrl}=`;
    const startedFor = (await processArgs(proc.pid))?.env
      ?.find((variable) => variable.startsWith(hub))
      ?.slice(hub.length);
    if (!startedFor || startedFor !== readEnv(CAWCO_ENV.hubUrl)) {
      return `it was started for ${startedFor ? `the hub at ${startedFor}` : "a hub it doesn't name"}`;
    }
    const kind = sessionOfProc(proc.procId)?.kind;
    const running =
      kind &&
      (await adoptionOf(this.#harnesses, kind)?.custody.turnRunning(
        id,
        proc.head
      ));
    return running ? "its turn is running" : undefined;
  }

  /**
   * The keeper refused this session's process its input. Said here with the
   * session and the keeper's reason; the session fails with it, as a start
   * that failed does, and is no longer one this daemon hands work to. What it
   * was handed and has not read goes back to the hub whole, as every failed
   * process's does ({@link #fail}).
   */
  #refusedInput(
    instanceId: string,
    error: KeeperRefused,
    processGeneration?: string
  ): void {
    if (this.#keeperRefused.has(instanceId)) {
      return;
    }
    warn(`${instanceId}: ${error.reason} (${error.procId})`);
    this.#keeperRefused.set(instanceId, error);
    this.#live.drop(instanceId, { why: "input-refused" });
    // The keeper refused its input, not its life: the process may run on,
    // driven by nothing. It alone is ended, by its pid ({@link
    // KeeperRefused.pid}), before the hub hears the failure. A refusal that
    // names no pid came from a keeper that could not list its child, and
    // ends nothing: the id alone may name the session's next process.
    if (error.pid === undefined) {
      this.#fail(instanceId, error, processGeneration);
      return;
    }
    this.#endFailed(instanceId, error, processGeneration, error.pid);
  }

  /**
   * A FAILED SESSION LEAVES NO PROCESS RUNNING. Its keeper's child (only the
   * one of `pid`, when given) is ended and waited out ({@link endHeld}),
   * then the hub hears the failure ({@link #fail}). The hub files the row
   * failed and holds its workspace no longer (workspaces.ts `holdsOf`), and
   * nothing ends a CLI left running there: no custody names a failed session
   * again. One that outlives its kill is said beside the failure.
   */
  #endFailed(
    instanceId: string,
    error: unknown,
    processGeneration: string | undefined,
    pid?: number
  ): void {
    endHeld(instanceId, pid)
      .catch((problem: unknown) =>
        warn(
          `${instanceId}: its process could not be ended after its failure: ${errorText(problem)}`
        )
      )
      .finally(() => this.#fail(instanceId, error, processGeneration));
  }

  /** What session `instanceId`'s view of its folder shows, read again before its turn (layer.ts `freshenView`); one that can't be is said, and the turn goes on. */
  async #freshenFolder(instanceId: string): Promise<void> {
    const workspace = this.#placed.get(instanceId)?.workspace;
    if (!workspace) {
      return;
    }
    try {
      await freshenView(workspace);
    } catch (error) {
      warn(`${instanceId}: ${folderViewWords.failed(errorText(error))}`);
    }
  }

  /** A send handed to its harness, whole as the hub sent it, until the harness reads it. */
  #noteHanded(payload: SendPayload, storedAs?: string): void {
    const handed =
      this.#handed.get(payload.instanceId) ?? new Map<string, HandedSend>();
    handed.set(payload.message.uuid, {
      payload,
      ...(storedAs === undefined ? {} : { storedAs }),
    });
    this.#handed.set(payload.instanceId, handed);
  }

  /**
   * The quiet notes that wait here for session `instanceId`, handed to its
   * harness to store, in the order sent. Only at rest, with no send left
   * that starts its next turn: into a running turn, or behind a send still
   * queued, Codex and OpenCode run the model once more for one, and Claude
   * Code drops it (each measured: Codex 0.169.0, OpenCode 2.3.0, agent SDK
   * 0.3.337). Asked again as each turn ends and each send is read, refused
   * or withdrawn. Each stays handed until its harness says it is stored, so
   * a process that goes first hands it back ({@link #handBack}).
   */
  #storeNotes(instanceId: string): void {
    const session = this.#live.sessions.get(instanceId);
    const sends = [...(this.#handed.get(instanceId)?.values() ?? [])];
    if (
      !(session && this.#keepsNotes(instanceId, session)) ||
      this.#live.turnRunning(instanceId) ||
      sends.some((send) => !isQuietNote(send.payload.message))
    ) {
      return;
    }
    for (const send of sends) {
      const { note } = send;
      if (note) {
        send.note = undefined;
        session.send(note.message, note.extras);
      }
    }
  }

  /**
   * Whether the harness stores a quiet note at rest (core descriptor.ts
   * `quietNotes`): one that stores a conversation only with its first
   * message would lose a note before it with its process.
   */
  #keepsNotes(instanceId: string, session: HarnessSession): boolean {
    const { quietNotes } = traitsOf(session.harness);
    return (
      quietNotes === "stored" ||
      (quietNotes === "stored-once-written" && hasTakenAny(instanceId))
    );
  }

  /**
   * `message` with the quiet notes that wait here for session `instanceId`
   * after its words, on a harness that stores none now
   * ({@link #keepsNotes}): in one reminder block, as the hub's own words to the
   * agent go, so a command stays one and the sender's bubble is their words.
   * Each is read when `message` is ({@link #noteRead}), and goes with the
   * next send when this one is refused.
   */
  #carryNotes(
    instanceId: string,
    session: HarnessSession,
    message: SentMessage
  ): SentMessage {
    if (this.#keepsNotes(instanceId, session)) {
      return message;
    }
    const handed = this.#handed.get(instanceId);
    const lines: string[] = [];
    for (const send of handed?.values() ?? []) {
      if (send.note && !(send.goesWith && handed?.has(send.goesWith))) {
        send.goesWith = message.uuid;
        lines.push(reminderWords(send.note.message.message.content));
      }
    }
    return lines.length === 0
      ? message
      : {
          ...message,
          message: {
            ...message.message,
            content: remindedContent(message.message.content, lines),
          },
        };
  }

  /** Send `uuid`, handed to the session's harness, opens its next turn when it is at rest ({@link #opening}). A keep-alive ping is no turn of the session's: what comes behind it opens one. */
  #noteOpening(instanceId: string, uuid: string): void {
    if (
      !this.#live.turnRunning(instanceId) ||
      this.#live.keepAlivePing(instanceId) !== undefined
    ) {
      this.#opening.set(instanceId, uuid);
    }
  }

  /**
   * The session's model answers, so a turn runs for an interrupt to cut, one
   * the harness began on its own included, which the message handed at rest
   * joins and may read much later ({@link #opening}). A keep-alive ping's
   * answer is no such turn.
   */
  #noteAnswer(instanceId: string, message: NeutralMessage): void {
    if (
      (message.type === "assistant" || message.type === "stream_event") &&
      !message.parent_tool_use_id &&
      this.#live.keepAlivePing(instanceId) === undefined
    ) {
      this.#opening.delete(instanceId);
    }
  }

  /**
   * The turn the session is in, kept as it opens and taken away as it ends
   * (open-turns.ts), ahead of the read it opens on ({@link #noteRead}): by
   * the frames the hub opens and closes it by. A keep-alive ping is none of
   * its own, nor is a quiet note read at rest, for which no harness says it
   * is busy.
   */
  #noteTurn(
    instanceId: string,
    message: NeutralMessage,
    turn: Parameters<typeof noteTurnOpen>[1]
  ): void {
    if (message.type === "result") {
      noteTurnOver(instanceId);
    } else if (
      this.#live.keepAlivePing(instanceId) === undefined &&
      (showsTurn(message) ||
        (message.type === "system" &&
          message.subtype === MESSAGES_READ &&
          this.#live.turnRunning(instanceId)))
    ) {
      noteTurnOpen(instanceId, turn);
    }
  }

  /**
   * The sends a harness says it read are taken ({@link noteTaken}), kept
   * before the frame that says so goes on to the hub, and no longer any
   * hand-back's ({@link #handBack}). A read names each send by its uuid, or
   * by the id the harness said it stores it under (opencode's message id,
   * said in {@link MESSAGES_STORED} as the send is admitted), as the hub's
   * own read of the same frame does. The quiet notes a read send carried
   * ({@link #carryNotes}) are read with it, and named in the same frame ahead
   * of it, as they were sent, so each stands above it in the transcript.
   */
  #noteRead(instanceId: string, message: NeutralMessage): void {
    if (
      message.type !== "system" ||
      (message.subtype !== MESSAGES_STORED && message.subtype !== MESSAGES_READ)
    ) {
      return;
    }
    const handed =
      this.#handed.get(instanceId) ?? new Map<string, HandedSend>();
    for (const [uuid, storedAs] of Object.entries(message.storedAs ?? {})) {
      const send = handed.get(uuid);
      if (send) {
        send.storedAs = storedAs;
      }
    }
    if (message.subtype !== MESSAGES_READ) {
      return;
    }
    const { taken, carried } = this.#takeRead(handed, message.read ?? []);
    if (carried.length > 0) {
      message.read = [...carried, ...(message.read ?? [])];
    }
    skillsRead(instanceId, taken);
    try {
      noteTaken(instanceId, taken);
    } catch (error) {
      // Its sends are refused while the record is damaged ({@link #send}).
      warn(
        `${instanceId}: the sends it read could not be kept as taken: ${errorText(error)}`
      );
      if (isDamagedRecord(error)) {
        reportDamaged(error).catch(() => undefined);
      }
    }
    this.#storeNotes(instanceId);
  }

  /**
   * The sends of `handed` that `read` names, off it: each by its uuid, or the
   * id it is stored under, and with them the quiet notes they `carried`
   * ({@link #carryNotes}). An id that names none here is taken as it is.
   */
  #takeRead(
    handed: Map<string, HandedSend>,
    read: readonly string[]
  ): { carried: string[]; taken: string[] } {
    const named = read.flatMap((id) => {
      const uuids = handed.has(id)
        ? [id]
        : [...handed]
            .filter(([, send]) => send.storedAs === id)
            .map(([uuid]) => uuid);
      return uuids.length > 0 ? uuids : [id];
    });
    const carried = [...handed].flatMap(([uuid, send]) =>
      send.goesWith && named.includes(send.goesWith) ? [uuid] : []
    );
    const taken = [...named, ...carried];
    for (const uuid of taken) {
      handed.delete(uuid);
    }
    return { carried, taken };
  }

  /** What each session had taken before its process was last started here: such a send handed over again went with a process that is gone ({@link TakenSendFrame.cut}). */
  readonly #takenBefore = new Map<string, readonly string[]>();

  /** A process of the session starts now: a turn it was in is over, which the hub that asked for this start has heard of, and what it had taken another process took. */
  #startsAnew(instanceId: string): void {
    noteTurnOver(instanceId);
    try {
      this.#takenBefore.set(instanceId, takenBy(instanceId));
    } catch (error) {
      // Its sends are refused while the record is damaged ({@link #handedBefore}).
      if (!isDamagedRecord(error)) {
        throw error;
      }
      this.#takenBefore.delete(instanceId);
    }
  }

  /**
   * A send its session has had already, handed over again (a hub that never
   * heard the read, or owed it again on a read it could not make): no turn
   * starts on it. Taken ({@link hasTaken}): the hub hears it was read, and
   * reads it so with no turn to follow. Still held by the process it was
   * handed to ({@link #handed}): the hub hears that process holds it, and it
   * goes back under this hand-off if the process goes before reading it. A
   * quiet note that still waits here is no process's yet, so none is said to
   * hold it: every beat names it (`nameHeld`), and an agent started in this
   * one's place, which holds nothing of it, is handed it again. True when it was settled so. With the record damaged the send is
   * refused, with the file and why: whether its session had it is not known.
   */
  #handedBefore(payload: SendPayload): boolean {
    const { instanceId, message } = payload;
    let taken: boolean;
    try {
      taken = hasTaken(instanceId, message.uuid);
    } catch (error) {
      if (!isDamagedRecord(error)) {
        throw error;
      }
      reportDamaged(error).catch(() => undefined);
      this.sink({
        kind: "rejected",
        instanceId,
        uuid: message.uuid,
        error: error.message,
      });
      return true;
    }
    if (taken) {
      console.info(
        `[session] ${instanceId}: send ${message.uuid} handed over again, taken already: no turn`
      );
      this.#sayGone({
        kind: "taken_send",
        instanceId,
        uuid: message.uuid,
        ...(this.#takenBefore.get(instanceId)?.includes(message.uuid)
          ? { cut: true }
          : {}),
      });
      return true;
    }
    const held = this.#handed.get(instanceId)?.get(message.uuid);
    const session = this.#live.sessions.get(instanceId);
    if (!(held && session)) {
      return false;
    }
    console.info(
      `[session] ${instanceId}: send ${message.uuid} handed over again, its process holds it: no turn`
    );
    held.payload = payload;
    if (held.note) {
      return true;
    }
    this.#outbox.frame({
      kind: "frame",
      instanceId,
      harness: session.harness,
      message: { type: "system", subtype: MESSAGES_HELD, held: [message.uuid] },
    });
    return true;
  }

  /**
   * A send no process took, back to the hub whole under the hand-off it came
   * with: the hub owes it to the session's next process.
   */
  #holdSend(payload: SendPayload): void {
    console.info(
      `[session] ${payload.instanceId}: send ${payload.message.uuid} handed back: no process took it`
    );
    this.#sayGone({
      kind: "held_send",
      instanceId: payload.instanceId,
      send: payload,
    });
  }

  /**
   * A send that finds no process for its session (asleep, exited, failed,
   * never started here) goes back to the hub ({@link #holdSend}), which owes
   * it to the session's next process. A keep-alive ping is refused instead:
   * nothing starts a session to keep its cache warm. True when it was settled
   * so.
   */
  #noProcessFor(payload: SendPayload, keepAlive: boolean): boolean {
    const { instanceId } = payload;
    if (
      this.#live.sessions.has(instanceId) &&
      !this.#rewindsStopped.has(instanceId)
    ) {
      return false;
    }
    if (keepAlive) {
      this.sink({
        kind: "rejected",
        instanceId,
        uuid: payload.message.uuid,
        error: "This session is not live, and a keep-alive ping wakes nothing.",
      });
      return true;
    }
    this.#holdSend(payload);
    return true;
  }

  /**
   * What the session's process was handed and never read, back to the hub
   * whole, once that process is gone ({@link #holdSend}).
   */
  #handBack(instanceId: string): void {
    for (const { payload } of this.#handed.get(instanceId)?.values() ?? []) {
      this.#holdSend(payload);
    }
    this.#handed.delete(instanceId);
  }

  /**
   * The session's process went away and nothing failed: the hub files it
   * asleep, its next message waking it, and is handed back what that process
   * never read, which wakes it now. `died`: a signal killed it, or it ended
   * by itself under its turn, and the hub starts it again with the turn it
   * cut.
   */
  /**
   * The session's shell calls, off its own frames: each one running is kept
   * by its tool use ({@link #shells}) until its result, and the tree its
   * command runs in is recorded under its harness process
   * (left-running.ts). An OpenCode turn found cut by its server's stop, as
   * this agent takes its session back, carries the commands it was running
   * (`cut`), and is that process gone.
   */
  #noteShell(
    instanceId: string,
    holder: { session: HarnessSession | null },
    message: NeutralMessage
  ): void {
    const running = this.#shells.get(instanceId) ?? new Map<string, string>();
    this.#shells.set(instanceId, running);
    if (message.type === "result") {
      if (message.serverStopped) {
        if (running.size > 0) {
          message.cut = [...running.values()].map((command) => ({
            command,
            output: "",
            unkept: true,
          }));
        }
        this.#leftGone(instanceId);
      }
      running.clear();
      this.#leftRunning.commandsEnded(instanceId);
      return;
    }
    if (shellCallsOf(message, running)) {
      this.#recordShell(instanceId, holder);
    } else if (running.size === 0) {
      this.#leftRunning.commandsEnded(instanceId);
    }
  }

  /** What went on without an earlier process of the session (kept-jobs.ts) wakes it as its own background tasks do: counted with them on its turn's result. */
  #countGoingOn(instanceId: string, message: NeutralMessage): void {
    const goingOn =
      message.type === "result" ? this.#kept.tasksOf(instanceId) : 0;
    if (message.type === "result" && goingOn > 0) {
      message.wakes = {
        background: (message.wakes?.background ?? 0) + goingOn,
      };
    }
  }

  /** The tree a session's command runs in, recorded under its harness process (left-running.ts). */
  #recordShell(
    instanceId: string,
    holder: { session: HarnessSession | null }
  ): void {
    holder.session
      ?.processId()
      .then((pid) => {
        if (pid !== undefined) {
          this.#leftRunning.commandStarted(instanceId, pid);
        }
      })
      .catch((error: unknown) =>
        warn(
          `${instanceId}: its harness process could not be read for its command: ${errorText(error)}`
        )
      );
  }

  /**
   * The shell commands session `instanceId` was running when its process
   * died, off its own tool calls ({@link #shells}): what its harness keeps no
   * output of says so (core `CutCommand` with no `output`).
   */
  #cutShells(instanceId: string): CutCommand[] {
    const running = this.#shells.get(instanceId);
    this.#shells.delete(instanceId);
    return [...(running?.values() ?? [])].map((command) => ({
      command,
      output: "",
      unkept: true as const,
    }));
  }

  /** The session's harness process went: what its commands left running ends (left-running.ts). */
  #leftGone(instanceId: string): void {
    this.#leftRunning
      .processGone(instanceId)
      .catch((error: unknown) =>
        warn(
          `${instanceId}: what its dead harness process left running could not be read, so it was not ended: ${errorText(error)}`
        )
      );
  }

  #gone(
    instanceId: string,
    processGeneration: string | undefined,
    died?: NonNullable<AsleepFrame["died"]>
  ): void {
    this.#leftGone(instanceId);
    this.#sayGone({
      kind: "asleep",
      instanceId,
      processGeneration,
      ...(died ? { died } : {}),
    });
    this.#handBack(instanceId);
  }

  /**
   * CawCo's own word to session `instanceId`'s transcript ({@link AgentNotice}),
   * in order with what else is owed the hub ({@link #sayGone}). Its frame
   * names `harness`, the session's as its caller knows it. A notice of the
   * machine's about a session this agent knows no harness of (a keeper's
   * limit, a leak, the containers of a session the hub welcomed this agent
   * with) still names one, as every frame does: `claude`, which the hub's
   * reading of a notice by its subtype never looks at.
   */
  #sayToSession(
    instanceId: string,
    notice: AgentNotice,
    harness: HarnessKind | undefined
  ): void {
    this.#sayGone({
      kind: "frame",
      instanceId,
      harness: harness ?? "claude",
      message: noticeMessage(notice),
    });
  }

  /** One word of a process gone or a send handed back or taken already, in order, now or on the next connection. */
  #sayGone(frame: Parameters<FrameSink>[0]): void {
    if (this.#unsentGone.length > 0 || !this.sink(frame)) {
      this.#unsentGone.push(frame);
    }
  }

  /**
   * A process this daemon ended itself ({@link LiveSessions.stopsHere}) has gone: whoever
   * ended it says so (the hub for a stop or a move, a sleep for itself), so
   * its harness's word on the way out is only logged, never a failure.
   */
  #endedHere(instanceId: string, error: unknown): void {
    this.#leftGone(instanceId);
    console.info(
      `[session] ${instanceId}: its process ended as this agent stopped it (${error instanceof Error ? error.message : String(error)}); not a failure`
    );
  }

  /**
   * A failure of session `instanceId` as the hub keeps what the session was
   * sent for it. One from before it waited for a store, or for the folder of a
   * work item (hub-takes.ts), takes those kinds for no kind and fails every
   * message: it is told `not-written`, which it keeps them for, and the reader
   * that a message is what starts the session again.
   */
  #saidToHub(
    instanceId: string,
    kind: FailureKind | undefined,
    message: string
  ): { lastErrorKind?: FailureKind; message: string } {
    const waits =
      kind === "store-unread" ||
      (kind === "folder-gone" && this.#atWork.has(instanceId));
    if (waits && !hubTakes().waits) {
      return {
        lastErrorKind: "not-written",
        message: goesOnWords.olderHub(message),
      };
    }
    return { message, ...(kind ? { lastErrorKind: kind } : {}) };
  }

  /**
   * A session that failed, said to the hub with why. `goesOn`: only a start
   * of it did, before it replaced the process the session runs, which keeps
   * what it was handed and takes what comes.
   */
  #fail(
    instanceId: string,
    error: unknown,
    processGeneration?: string,
    goesOn = false
  ): void {
    if (!goesOn) {
      this.#leftGone(instanceId);
    }
    // Its process was refused its input, and that said why it failed
    // ({@link #refusedInput}): the harness's stream ending on it is the same
    // failure, said once.
    const refusal = this.#keeperRefused.get(instanceId);
    if (refusal && error !== refusal) {
      console.info(
        `[session] ${instanceId}: after its refusal: ${error instanceof Error ? error.message : String(error)}`
      );
      return;
    }
    // A record it needed is damaged: the machine's list says so on its next
    // beat, with the file, beside this session's own failure.
    if (isDamagedRecord(error)) {
      reportDamaged(error).catch(() => undefined);
    }
    // An Error with no message still names its kind: String() gives "TypeError".
    const said = (error instanceof Error && error.message) || String(error);
    const title = this.#titles.get(instanceId);
    const message = said.includes(`${SESSIOND_PROCESS_LIMIT}:`)
      ? processLimitSentence(
          machineLabel(hostname()),
          title ? `"${title}"` : "this session"
        )
      : said;
    if (message !== said) {
      warn(`${instanceId}: ${said}`);
    }
    if (!goesOn) {
      this.#failures.set(instanceId, message);
    }
    // Worded as it goes: the hub that takes it may be another by then.
    const frame = () => ({
      kind: "error" as const,
      instanceId,
      processGeneration,
      verb: "spawn" as const,
      ...this.#saidToHub(instanceId, lastErrorKindOf(error), message),
      ...(goesOn ? { running: true as const } : {}),
    });
    // The hub fails the row and its work item on this frame alone. One that
    // could not go out now goes out on the next connection.
    if (this.sink(frame())) {
      this.#unsentFailures.delete(instanceId);
    } else {
      this.#unsentFailures.set(instanceId, frame);
    }
    // Behind the failure, so the hub has filed it failed when they arrive:
    // what the failed process never read waits for the session's next start.
    if (!goesOn) {
      this.#handBack(instanceId);
    }
  }

  /**
   * The spawn failures no hub has heard, said on a new connection right after
   * its register. The hub ignores one whose process generation it has since
   * replaced.
   */
  replaySpawnFailures(): void {
    for (const [instanceId, frame] of this.#unsentFailures) {
      if (this.sink(frame())) {
        this.#unsentFailures.delete(instanceId);
      }
    }
    // The processes gone and sends handed back meanwhile, behind the failures.
    while (this.#unsentGone.length && this.sink(this.#unsentGone[0])) {
      this.#unsentGone.shift();
    }
  }

  /**
   * One send its harness refused. A live process refusing it fails it, and
   * the session goes on. A process gone (exited, failed, refused by the
   * keeper) letting go of what it was handed is no refusal: that send goes
   * back to the hub for the session's next process, or already has.
   */
  #reject(instanceId: string, uuid: string, error: unknown): void {
    const said = error instanceof Error ? error.message : String(error);
    if (
      !this.#live.sessions.has(instanceId) ||
      this.#keeperRefused.has(instanceId)
    ) {
      const handed = this.#handed.get(instanceId)?.get(uuid)?.payload;
      this.#handed.get(instanceId)?.delete(uuid);
      console.info(
        `[session] ${instanceId}: send ${uuid} let go by a process that is gone, not failed: ${said}`
      );
      if (handed) {
        this.#holdSend(handed);
      }
      return;
    }
    this.#handed.get(instanceId)?.delete(uuid);
    this.sink({
      kind: "rejected",
      instanceId,
      uuid,
      error: error instanceof Error ? error.message : String(error),
    });
    this.#storeNotes(instanceId);
  }

  /** A send, or the words alone of one its process holds; `heldAs` stays here, so one handed back to the hub goes to its next process as any send. */
  #sendOrWords({ heldAs, ...payload }: SendPayload): Promise<void> {
    return heldAs === undefined
      ? this.#send(payload)
      : this.#takeWords(payload, heldAs);
  }

  /** The words of a send its process holds unread already, under `heldAs` (core `SendPayload.heldAs`): kept as any send handed here is, starting nothing. */
  async #takeWords(payload: SendPayload, heldAs: string): Promise<void> {
    const { images, instanceId } = payload;
    // Taken since it was asked for, or its process is gone.
    if (this.#handedBefore(payload) || this.#noProcessFor(payload, false)) {
      return;
    }
    this.#noteHanded(payload, heldAs);
    this.#noteOpening(instanceId, payload.message.uuid);
    const { message, texts } = await withFiles(
      instanceId,
      payload.message,
      payload.attachments
    );
    this.#live.sessions
      .get(instanceId)
      ?.takeWords?.(heldAs, message, { attachments: texts, images });
  }

  /** Throws why a keep-alive ping is refused now: a cache it would not warm, a harness with none, or a session that is not idle. */
  #refuseKeepAlive(instanceId: string, session: HarnessSession): void {
    if (this.#cacheCold.has(instanceId)) {
      throw new Error(
        "Keep-alive refused: the last keep-alive missed the prompt cache; a real turn must refresh it."
      );
    }
    if (!traitsOf(session.harness).reportsCacheUse) {
      throw new Error(
        `${harnessWords.keepAliveIsFor(
          harnessesWith((traits) => traits.reportsCacheUse)
        )}.`
      );
    }
    if (
      this.#live.turnRunning(instanceId) ||
      [...this.#openAsks.values()].some(
        (ask) => "instanceId" in ask && ask.instanceId === instanceId
      )
    ) {
      throw new Error(harnessWords.keepAliveNotIdle(session.harness));
    }
  }

  async #send(payload: SendPayload): Promise<void> {
    const { instanceId, images } = payload;
    const keepAlive =
      payload.message.origin.kind === "system" &&
      payload.message.origin.name === "keepalive";
    // Ahead of everything: a send its session took already wakes nothing.
    if (this.#handedBefore(payload) || this.#noProcessFor(payload, keepAlive)) {
      return;
    }
    // Files go onto this machine before any harness sees the turn, which
    // names each by its path; a file that cannot be fetched fails the send.
    const carried = await withFiles(
      instanceId,
      payload.message,
      payload.attachments
    );
    const attachments = carried.texts;
    let { message } = carried;
    // What its folder was cut from, beside its first words and never among
    // them: a command stays one, and the person's bubble is their words.
    const cut = keepAlive
      ? undefined
      : await this.#ownFolders.untold(instanceId);
    if (cut) {
      message = {
        ...message,
        message: {
          ...message.message,
          content: remindedContent(message.message.content, [
            ownFolderLine(cut),
          ]),
        },
      };
    }
    await this.#freshenFolder(instanceId);
    await refuseLost(this.#placed.get(instanceId));
    // A turn sends what its harness read of its instruction files, which a
    // command may have linked out of the workspace since the last one. A
    // quiet note starts no turn.
    const refusal = isQuietNote(message)
      ? undefined
      : await instructionsRefused(this.#placed.get(instanceId), "this turn");
    // Its process may have gone while the files were fetched or judged: the
    // send is then the next process's, refused or not.
    if (this.#noProcessFor(payload, keepAlive)) {
      return;
    }
    const session = this.#live.sessions.get(instanceId);
    if (!session) {
      return;
    }
    if (refusal) {
      throw new Error(refusal);
    }
    if (cut) {
      await this.#ownFolders.told(instanceId);
    }
    if (isQuietNote(message)) {
      this.#noteHanded(payload);
      const send = this.#handed.get(instanceId)?.get(message.uuid);
      if (send) {
        send.note = { message, extras: { attachments, images } };
      }
      this.#storeNotes(instanceId);
      return;
    }
    if (keepAlive) {
      this.#refuseKeepAlive(instanceId, session);
      this.#live.keepAliveStarted(instanceId, message.uuid);
    } else {
      this.#live.touch(instanceId);
      // A send is the reader trying again: whatever failed before it is not
      // the session looping on its own.
      this.#failureRun.delete(instanceId);
      this.#noteHanded(payload);
      message = this.#carryNotes(instanceId, session, message);
      this.#noteOpening(instanceId, message.uuid);
    }
    session.send(message, { attachments, images });
  }

  /**
   * Ends everything session `instanceId` left running in a workspace
   * (boundary/work.ts {@link endSessionWork}): an interrupt or a stop of it, a
   * move that ends its background tasks with its process
   * (store-carry.ts `#stopForCarry`), or the settle of a workspace whose items have
   * all ended ({@link endFinishedWork}), leaves nothing of its running, on
   * every harness, what went on without its process among it (kept-jobs.ts;
   * for an interrupt the commands it was waiting on alone). Its workspace is `named` when the hub names it, else the one
   * its last start or attach here ran it in, none included, else, for one
   * this agent never had, the one whose clone holds its directory (`cwd` as
   * its stop names it): what ends is the session's own alone, by its id.
   * Said in the log; a reading that fails is said, and the interrupt or stop
   * goes on.
   */
  async #endWork(
    instanceId: string,
    why: "interrupted" | "stopped" | "finished" | "moved",
    cwd?: string,
    named?: string
  ): Promise<void> {
    try {
      const placed = this.#placed.get(instanceId);
      const dir = cwd ?? this.#resumable.get(instanceId)?.cwd;
      const read = async () =>
        dir ? (await workspaceHolding(dir))?.id : undefined;
      const workspace = named ?? (placed ? placed.workspace : await read());
      // Stopped before its first launch: the session id its workspace's cut
      // minted for it goes with it, never another's (first-session.ts).
      if (why === "stopped" && workspace) {
        await forgetFirstSession(workspace, instanceId);
      }
      await this.#kept.end(
        instanceId,
        why === "interrupted" ? "tasks" : undefined
      );
      if (why === "finished") {
        await this.#live.sessions.get(instanceId)?.endBackground?.();
      }
      const names = [instanceId, ...this.#kept.formerOf(instanceId)];
      const { ended, left } = await endSessionWork(
        names,
        workspace,
        why,
        this.#othersIn(workspace, names)
      );
      if (ended.length > 0) {
        console.info(
          `[agent] ${workWords.workEnded(instanceId, why, ended, left)}`
        );
      }
    } catch (error) {
      warn(
        `${instanceId}: ${why}, but what it left running in its workspace could not be read, so it was not ended: ${errorText(error)}`
      );
    }
  }

  /** Whether a session by none of `names` has work in workspace `workspace` now: its process runs, or jobs of it were kept past it. */
  #othersIn(workspace: string | undefined, names: readonly string[]): boolean {
    return [...this.#placed].some(
      ([id, placed]) =>
        workspace !== undefined &&
        placed.workspace === workspace &&
        !names.includes(id) &&
        (this.#live.sessions.has(id) || this.#kept.keeps(id))
    );
  }

  /**
   * What the sessions `instanceIds` of workspace `workspace`'s ended items
   * left running there ends ({@link #endWork}, `finished`), the hub's word as
   * it settles the workspace (core {@link CONTROL_WORKSPACE_WORK_END}). Each
   * runs in its session's lane, so a send or control the hub sent that
   * session before it is handled first, and one after it waits for it.
   */
  endFinishedWork(
    workspace: string,
    instanceIds: readonly string[]
  ): Promise<void> {
    return Promise.all(
      instanceIds.map((instanceId) =>
        this.#queues.run(instanceId, () =>
          this.#endWork(instanceId, "finished", undefined, workspace)
        )
      )
    ).then(() => undefined);
  }

  /** How many of the commands session `instanceId` runs are servers ({@link sessionServers}). */
  async servers(instanceId: string): Promise<number> {
    const session = this.#live.sessions.get(instanceId);
    return await sessionServers(instanceId, await session?.processId());
  }

  /** {@link CONTROL_OWN_FOLDER_REST} and {@link CONTROL_OWN_FOLDER_RETIRE} (own-folders.ts `retire`). */
  retireOwnFolder(asked: OwnFolderRetire): Promise<OwnFolderRetired> {
    return this.#ownFolders.retire(asked);
  }

  /** What a removal of a session's own folder was deleting as this agent's last process ended, deleted (own-folders.ts `sweep`). */
  sweepOwnFolders(): Promise<void> {
    return this.#ownFolders.sweep();
  }

  /** {@link CONTROL_OWN_FOLDERS_POINT} (own-folders.ts `point`). */
  pointOwnFolders(folders: readonly OwnFolderPointed[]): Promise<void> {
    return this.#ownFolders.point(folders);
  }

  /** `work` on what is at `path`, a session's own folder it is in standing for it (own-folders.ts `within`). */
  inOwnFolder<T>(path: string, work: () => Promise<T>): Promise<T> {
    return this.#ownFolders.within(path, work);
  }

  /**
   * Session `instanceId` goes on as `to`, a new session on this machine, and
   * its own process ends: what it left running is `to`'s from here, and goes
   * on ({@link #keep}). Whether its process is to be ended outright
   * (kept-jobs.ts `endsOutright`).
   */
  async #leaveTo(
    instanceId: string,
    session: HarnessSession | undefined,
    to: string
  ): Promise<boolean> {
    try {
      const takes = session
        ? await this.#kept.takes(instanceId, session)
        : { endsLeft: [], endsTasks: [], goesOn: [] };
      await this.#keep(instanceId, takes, "continued", to);
      return endsOutright(takes);
    } catch (error) {
      warn(
        `${instanceId} goes on as ${to}, and what it left running could not go on with it: ${errorText(error)}`
      );
      return false;
    }
  }

  // biome-ignore lint/complexity/noExcessiveCognitiveComplexity: one stop settles carried, sessiond-held and discarded custody with the same receipt
  async #stop({
    instanceId,
    discard,
    requestId,
    processGeneration: namedGeneration,
    harness,
    sessionId,
    cwd,
    claimedSessionIds = [],
    forget,
    goesOnAs,
    unread = [],
  }: StopPayload): Promise<void> {
    const stopStartedAt = Date.now();
    const press = this.#pressOf(requestId);
    const processGeneration =
      namedGeneration ?? this.#generations.get(instanceId);
    // A stop is a decision about the session: the hub fails what it was sent
    // and never read as it hears this said `stopped`.
    this.#asleep.delete(instanceId);
    try {
      const session = this.#live.sessions.get(instanceId);
      if (session) {
        this.#live.stopsHere(session);
      }
      const kind = harness;
      let ended: Extract<FramePayload, { kind: "stopped" }>["ended"];
      let sharedConversation = false;
      const custody = this.#harnesses.of(kind)?.custody;
      if (custody?.kind === "server") {
        const stopped = await custody.stop({
          claimed: claimedSessionIds,
          directory: cwd ?? this.#resumable.get(instanceId)?.cwd,
          forget: forget === true,
          instanceId,
          key: sessionId ?? session?.sessionId,
          press,
          unread,
          sharedElsewhere: (key) =>
            [...this.#live.sessions].some(
              ([id, held]) =>
                id !== instanceId &&
                held.harness === kind &&
                held.sessionId === key
            ) ||
            [...this.#resumable].some(
              ([id, held]) =>
                id !== instanceId &&
                held.adapter.kind === kind &&
                held.sessionKey === key
            ),
        });
        if (stopped.waiting !== undefined) {
          this.sink({
            kind: "error",
            verb: "stop",
            instanceId,
            processGeneration,
            message: stopped.waiting,
          });
          if (requestId) {
            this.sink({
              kind: "control_result",
              instanceId,
              requestId,
              ok: false,
              error: stopped.waiting,
            });
          }
          return;
        }
        ({ ended, sharedConversation } = stopped);
        this.#live.drop(instanceId, { why: "stopped" });
      } else if (session) {
        // Carried, and listed on every beat, until the stop is over: a stop
        // waits for the turn it interrupts, and a beat that no longer listed
        // the session meanwhile had the hub settle it as ended — what it was
        // holding failed "ended" before this said "stopped".
        const outright = goesOnAs
          ? await this.#leaveTo(instanceId, session, goesOnAs)
          : false;
        await this.#live.drop(instanceId, {
          why: "stopping",
          listedWhile: () => session.stop(outright),
        });
      } else if (goesOnAs) {
        await this.#leaveTo(instanceId, undefined, goesOnAs);
      }
      if (custody?.kind !== "server") {
        await endHeld(instanceId);
        ended = { harness: kind, resourcesClosed: true };
      }
      // Its process is gone, and sessiond swept what it started on the host;
      // what its commands left inside its workspace's boundary goes too,
      // unless it goes on as another session, whose work that is now.
      const ends = goesOnAs
        ? []
        : [instanceId, ...this.#kept.formerOf(instanceId)];
      if (!goesOnAs) {
        await this.#endWork(instanceId, "stopped", cwd);
        await this.#kept.forgetFormer(instanceId);
      }
      // And every pod and container its work started (session-containers.ts),
      // and the work of each session that went on as it, whose name theirs
      // still carry: their ids written down first so an agent that stops
      // midway ends those, and only those, as it starts again. The stop is
      // not held for their stop timeouts, nor failed when they cannot be
      // read. One that goes on as another session leaves its own running, as
      // that session's.
      for (const id of ends) {
        await beginEnding(id).then(
          () => this.#endContainers(id, kind, instanceId),
          (error: unknown) =>
            warn(
              `${instanceId}: it ended, but the containers it started could not be read, so they were not stopped: ${errorText(error)}`
            )
        );
      }
      this.#resumable.delete(instanceId);
      this.#workplacesRead.delete(instanceId);
      this.#handed.delete(instanceId);
      forgetTaken(instanceId);
      this.#takenBefore.delete(instanceId);
      noteTurnOver(instanceId);
      forgetLaunchSkills(instanceId);
      if (
        discard &&
        !sharedConversation &&
        !(sessionId && claimedSessionIds.includes(sessionId))
      ) {
        await this.#spinOffs.discard(
          instanceId,
          sessionId && cwd ? { dir: cwd, sessionId, harness } : undefined
        );
      }
      // The hub forgets the session once this stop is confirmed: nothing
      // can reattach it, so its own browser door goes now.
      if (forget) {
        await forgetBrowserDoor(instanceId);
        // And its own inputs folder, a session with no work item's
        // (inputs.ts `inputsHome`): nothing hands it files again. One that
        // goes on as another leaves it, as that one's words name what is
        // there; it goes with that one (inputs.ts `sweepInputs`).
        if (!goesOnAs) {
          await removeTree(sessionScratchDir(instanceId));
        }
      }
      runSync(
        Effect.logInfo(
          `[agent] stop session=${instanceId} request=${requestId ?? "none"} outcome=runner-gone elapsedMs=${Date.now() - stopStartedAt}`
        )
      );
      this.sink({
        kind: "stopped",
        instanceId,
        discard: discard === true,
        processGeneration,
        ...(ended ? { ended } : {}),
      });
      if (requestId) {
        this.sink({ kind: "control_result", instanceId, requestId, ok: true });
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      warn(
        `[agent] stop session=${instanceId} request=${requestId ?? "none"} outcome=failed elapsedMs=${Date.now() - stopStartedAt}: ${message}`
      );
      if (requestId) {
        this.sink({
          kind: "control_result",
          instanceId,
          requestId,
          ok: false,
          error: message,
        });
      }
      // Whoever asked, or nobody: the session's row says why, on every client.
      this.sink({
        kind: "error",
        instanceId,
        processGeneration,
        verb: "stop",
        message,
      });
    } finally {
      this.#rewindsStopped.delete(instanceId);
    }
  }

  async #fs(payload: FsPayload): Promise<void> {
    const { requestId } = payload;
    try {
      this.sink({
        kind: "control_result",
        requestId,
        ok: true,
        result: await runFs(payload),
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.sink({
        kind: "control_result",
        requestId,
        ok: false,
        // Its `ENOENT:` prefix is what the dashboard reads a folder that
        // isn't there by (stores/machines.ts `saysMissing`).
        error: message,
        refusal: {
          kind: isGone(error) ? "missing" : "unknown",
          message,
        },
      });
    }
  }

  async #control(control: AddressedControl): Promise<void> {
    const { instanceId, requestId } = control;
    // A delta's policy, written as it arrived: its answer waits on it, and
    // one that could not write it is refused in those words (NACK).
    const held = this.#fleet.denialsFor(requestId);
    const denials = control.method === FLEET_DELTA ? held : undefined;
    try {
      if (control.method === CONTROL_LIST_SESSIONS) {
        await this.#deleteOwed();
        const { sessions, unanswered, failed } = await listSessions(
          this.#harnesses,
          control.args[0]
        );
        this.sink({
          kind: "control_result",
          instanceId,
          requestId,
          ok: true,
          result: sessions,
          ...(unanswered.length > 0 ? { unanswered } : {}),
          ...(failed.length > 0 ? { failed } : {}),
        });
        return;
      }
      await denials;
      // An interrupted session is idle: nothing it started in its workspace
      // runs on, to end later and wake it, whether or not its process was
      // there to hear the interrupt.
      const result = await this.#call(control).finally(() =>
        control.method === CONTROL_INTERRUPT && instanceId
          ? this.#endWork(instanceId, "interrupted")
          : undefined
      );
      this.sink({
        kind: "control_result",
        instanceId,
        requestId,
        ok: true,
        // A mode's receipt is the harness's answer once it applied it; the
        // hub persists it for both socket controls and REST changes.
        result: this.fleet.answerWithoutSecrets(control.method, result),
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.sink({
        kind: "control_result",
        instanceId,
        requestId,
        ok: false,
        error: message,
        refusal: refusalOf(error, message),
      });
    }
  }

  /** Declared control `method` run with its own arguments ({@link #controls}); undefined when none is declared under it. */
  #runDeclared<K extends ControlName>(
    method: K,
    args: ControlArgs<K>,
    requestId: string
  ): Promise<unknown> | undefined {
    const declared = this.#controls[method];
    if (!declared) {
      return undefined;
    }
    return "read" in declared
      ? this.#abandonableRead(declared.read, requestId, args)
      : Promise.resolve(declared.call(...args));
  }

  /**
   * Each catalog control ({@link CATALOG_METHODS}), run by the harness that
   * keeps its conversation, answering what the control table says it
   * answers: a handler that could answer nothing where the table reads a
   * value fails to type.
   */
  readonly #catalogs: CatalogControls = {
    [CONTROL_GET_SESSION_INFO]: async (adapter, key, dir) => {
      const info = await adapter.getSessionInfo(key, dirOf(dir));
      return info ? titled(info) : null;
    },
    [CONTROL_STORED_RUN]: (adapter, key, dir) =>
      adapter.storedRun(key, dirOf(dir)),
    [CONTROL_READ_TRANSCRIPT_WINDOW]: async (
      adapter,
      key,
      { dir, window: asked }
    ) => {
      const at = Date.now();
      const window = await adapter.readTranscriptWindow(key, dir, asked);
      catalogRead(
        at,
        `readTranscriptWindow ${adapter.kind} ${shortId(key)} ${JSON.stringify(asked)}: ${window.entries.length} message(s)`
      );
      return window;
    },
    [CONTROL_GET_SESSION_MESSAGES]: async (adapter, key, options) => {
      const at = Date.now();
      // `whole`: every message stored; else the active chain.
      const span: TranscriptSpan = options?.whole ? "whole" : "chain";
      const messages = await adapter.getSessionMessages(
        key,
        options?.dir,
        options?.tail,
        span
      );
      catalogRead(
        at,
        `getSessionMessages ${adapter.kind} ${shortId(key)}${span === "chain" ? "" : ` ${span}`}${options?.tail ? ` tail ${options.tail}` : ""}: ${messages.length} message(s)`
      );
      return messages;
    },
    [CONTROL_READ_CONTINUATION]: async (adapter, key, options) => {
      const at = Date.now();
      const [live, whole] = await Promise.all([
        adapter.getSessionMessages(key, options?.dir),
        adapter.getSessionMessages(key, options?.dir, undefined, "whole"),
      ]);
      const read = readContinuation(live, whole, options?.askers ?? []);
      console.info(
        `[catalog] readContinuation ${adapter.kind} ${shortId(key)}: ${whole.length} stored message(s), ${read.entries.scope} in its live scope, answered ${JSON.stringify(read).length} characters in ${Date.now() - at} ms`
      );
      return read;
    },
    [CONTROL_RENAME_SESSION]: (adapter, key, title, dir) =>
      adapter.renameSession(key, title, dirOf(dir)),
    [CONTROL_TAG_SESSION]: async (adapter, key, tag, dir) => {
      await adapter.tagSession(key, tag, dirOf(dir));
      this.#spinOffs.closeTagging(key);
    },
    [DELETE_SESSION]: async (adapter, key, dir, accountId) => {
      try {
        await adapter.deleteSession(key, dirOf(dir), accountId);
      } catch (error) {
        // Asked again of one deleted here, its answer late: a store with
        // nothing left in it can't say that it is not there.
        if (!(error instanceof StoreUnread && this.#deleted.has(key))) {
          throw error;
        }
      }
      await noteDeleted(adapter.kind, { accountId, dir: dirOf(dir), id: key });
      this.#deleted.add(key);
      await this.#transcriptDeleted(key);
    },
    // Answered whole, with the harnesses it left out ({@link #control}).
    [CONTROL_LIST_SESSIONS]: () =>
      Promise.reject(
        new Error(`${CONTROL_LIST_SESSIONS} is answered by the machine`)
      ),
  };

  /** The hub names every conversation it has of this machine ({@link CONTROL_NAME_CONVERSATIONS}): each harness's held against its stores by itself, and one that fails is said, and named again at the next. */
  async nameConversations(ran: readonly RanConversation[]): Promise<void> {
    for (const adapter of this.#harnesses.all()) {
      try {
        const stores = await adapter.storesOf(
          ran.filter(({ harness }) => harness === adapter.kind)
        );
        if (stores) {
          await nameStores(adapter.kind, stores);
        }
      } catch (error) {
        warn(
          `what ran on ${adapter.kind} here is not held against its stores yet: ${errorText(error)}`
        );
      }
    }
  }

  /** Whether a start of the session `ask` names would hear of its conversation now ({@link CONTROL_HEARS_OF}). */
  async hearsOf(ask: HearsOf): Promise<boolean> {
    const { accountId, cwd, harness, sessionId } = ask;
    const at = await adapterFor(this.#harnesses, harness).startsIn({
      cwd,
      ...(sessionId === null ? {} : { resume: { sessionKey: sessionId } }),
      ...(accountId === null ? {} : { accountDir: { accountId } }),
    });
    return at === undefined || (await hearsOf(at, sessionId));
  }

  /** Catalog control `method` run by `adapter` with its own arguments ({@link #catalogs}). */
  #catalog<K extends CatalogMethod>(
    method: K,
    args: ControlArgs<K>,
    adapter: Harness
  ): Promise<ControlResult<K>> {
    const run: CatalogControl<K> = this.#catalogs[method];
    return run(adapter, ...args);
  }

  async #call(control: AddressedControl): Promise<unknown> {
    const { instanceId, harness: kind } = control;
    if (instanceId === undefined) {
      const declared = this.#runDeclared(
        control.method,
        control.args,
        control.requestId
      );
      if (declared) {
        return await declared;
      }
      if (isControlOf(CATALOG_METHODS, control)) {
        if (!kind) {
          throw new Error(
            `${control.method} names no harness: a session key is one harness's`
          );
        }
        return await this.#catalog(
          control.method,
          control.args,
          adapterFor(this.#harnesses, kind)
        );
      }
      return await this.#harnessControl(control.method, control.args, kind);
    }
    return await this.#sessionCall(control, instanceId);
  }

  /**
   * A machine-scoped control only one harness knows ({@link
   * Harness.machineControls}): run by the named harness's, else by the first
   * harness that has one; refused when none does.
   */
  #harnessControl<K extends ControlName>(
    method: K,
    args: ControlArgs<K>,
    kind: HarnessKind | undefined
  ): Promise<ControlResult<K>> {
    const named = kind ? [adapterFor(this.#harnesses, kind)] : [];
    const owner = [...named, ...this.#harnesses.all()].find(
      (adapter) => adapter.machineControls[method]
    );
    return runControl(owner?.machineControls ?? {}, method, args);
  }

  /** A control of live session `instanceId`: the supervisor's own of it, else its process's ({@link HarnessSession.controls}). */
  async #sessionCall(
    control: AddressedControl,
    instanceId: string
  ): Promise<unknown> {
    if (control.method === RESOLVE_PERMISSION) {
      const [askId, answer] = control.args;
      const told = await answerWithFiles(instanceId, answer);
      this.#session(instanceId).resolvePermission(askId, told);
      this.#settleAsk(instanceId, askId);
      return undefined;
    }
    if (control.method === WITHDRAW_PERMISSION) {
      const [askId, reason] = control.args;
      this.#session(instanceId).withdrawPermission(askId, reason);
      this.#settleAsk(instanceId, askId, "cancelled");
      return undefined;
    }
    if (control.method === CONTROL_SLEEP) {
      return await this.sleep(instanceId);
    }
    if (control.method === CONTROL_PAUSE_FOR_MOVE) {
      return await this.pauseForMove(instanceId);
    }
    if (control.method === CONTROL_WORK_IN_FLIGHT) {
      return this.#workInFlight(instanceId, control.args[0] === true);
    }
    const session = this.#session(instanceId);
    if (
      control.method === CONTROL_INTERRUPT &&
      !(await this.#turnBegun(instanceId, session))
    ) {
      return undefined;
    }
    if (control.method === CONTROL_WITHDRAW_SEND) {
      const [uuid] = control.args;
      const handed = this.#handed.get(instanceId);
      const send = handed?.get(uuid);
      // A quiet note that still waits here never reached the harness.
      if (send?.note && !(send.goesWith && handed?.has(send.goesWith))) {
        handed?.delete(uuid);
        return "withdrawn";
      }
      if (!traitsOf(session.harness).queuesSends) {
        return "started";
      }
    }
    const run = () =>
      runControl(session.controls, control.method, control.args);
    const installing = installOf(control);
    const answer = await (installing
      ? this.#installing(instanceId, installing, run)
      : run());
    // Taken back, it starts no turn: the quiet notes behind it may go in.
    if (control.method === CONTROL_WITHDRAW_SEND && answer === "withdrawn") {
      this.#handed.get(instanceId)?.delete(control.args[0]);
      this.#storeNotes(instanceId);
    }
    return answer;
  }

  /**
   * `install`, of `credential` the hub gives a live session in place of the
   * one it has, with the file its commands read theirs from
   * (session-credential.ts `replaceCredential`) and what its MCP gate sends:
   * both have the new one before the process is asked, as the hub takes it by
   * then, and the old one again when it is refused. A second one waits in the
   * session's queue ({@link dispatch}), so it begins once the first, which the
   * hub revoked as it minted the second, has put everything back.
   */
  async #installing<Answer>(
    instanceId: string,
    credential: string,
    install: () => Promise<Answer>
  ): Promise<Answer> {
    const holder = this.#holds.get(instanceId)?.credential;
    const known = async () => {
      const before = sessionCredentialOf(instanceId);
      rememberCredential(instanceId, credential);
      try {
        return await install();
      } catch (error) {
        // A start meanwhile gave the session one of its own: that stays.
        const now = sessionCredentialOf(instanceId) ?? credential;
        if (before !== undefined && now === credential) {
          rememberCredential(instanceId, before);
        }
        throw error;
      }
    };
    return await (holder
      ? replaceCredential(holder, credential, known)
      : known());
  }

  /** {@link installTool} of the tool the hub names, as it asked. */
  async #installTool(
    ...[id, version, newest, automatic, startedBy]: ControlArgs<
      typeof INSTALL_TOOL
    >
  ): Promise<ToolStatus> {
    // The policy's pin, the newest release the hub sends a tool it keeps
    // current to reach, whether the hub sent it to keep it current rather
    // than a press (hub tool-releases.ts), and who started it (a hub too
    // old to say: a press unless automatic); JSON says an absent one as null.
    const said =
      startedBy === "cawco" || startedBy === "person" ? startedBy : undefined;
    const installed = await installTool(id, version ?? undefined, {
      ...(newest ? { newest } : {}),
      automatic: automatic === true,
      startedBy: said ?? (automatic === true ? "cawco" : "person"),
    });
    // A harness CLI installed here converges what the machine holds of
    // the fleet, as every harness already here did.
    if (this.#harnesses.all().some((adapter) => adapter.kind === id)) {
      this.#fleet.reconverge();
    }
    return installed;
  }

  /**
   * What `instanceId`'s process holds for later that ending it would lose
   * ({@link CONTROL_WORK_IN_FLIGHT}): null with no process here, or none
   * held. `leaves`: whoever asks leaves running what can go on without it,
   * so only what can't is in flight.
   */
  async #workInFlight(
    instanceId: string,
    leaves: boolean
  ): Promise<WorkInFlight | null> {
    const session = this.#live.sessions.get(instanceId);
    if (!session) {
      return null;
    }
    const later = session.heldForLater();
    // Nothing of a server's session goes on without that server's hold of it.
    const why =
      leaves && traitsOf(session.harness).custody === "keeper"
        ? (await this.#kept.takes(instanceId, session)).ends
        : later.length > 0 && waitingWords(later);
    return why ? { why, since: session.heldSince() ?? null } : null;
  }

  /** The press of Stop that asked `requestId`, by when it reached here and not when its turn came: one pressed while another stop of the session ran waited behind it. */
  #pressOf(requestId: string | undefined): ServerStopRequest["press"] {
    if (requestId === undefined) {
      return;
    }
    const at = this.#pressed.get(requestId) ?? Date.now();
    this.#pressed.delete(requestId);
    return { at, id: requestId };
  }

  #session(instanceId: string): HarnessSession {
    const session = this.#live.sessions.get(instanceId);
    if (!session) {
      throw new NotRunning({ instanceId });
    }
    return session;
  }

  #settleAsk(
    instanceId: string,
    requestId: string,
    outcome: "answered" | "cancelled" = "answered",
    processEnded = false,
    /** Who answered it, when its harness says (Full Send). */
    answer?: AskAnswer,
    /**
     * Said as the session is taken back, before it is attached: an ask the
     * agent before this one raised is on the hub alone, which settles it
     * where it is this session's.
     */
    takenBack = false
  ): void {
    const ask = this.#openAsks.get(requestId);
    if (
      ask ? !("instanceId" in ask) || ask.instanceId !== instanceId : !takenBack
    ) {
      return;
    }
    this.#openAsks.delete(requestId);
    // The hub parks every ask until it hears it is over; an ask the harness
    // settled itself would otherwise stay on every board. A hub that is away
    // hears it once it is back (replayOpenAsks).
    const settled = {
      kind: "permission_settled" as const,
      instanceId,
      requestId,
      processGeneration:
        ask?.processGeneration ?? this.#generations.get(instanceId),
      outcome,
      ...(processEnded ? { processEnded } : {}),
      ...(answer ? { answer } : {}),
    };
    if (!this.sink(settled)) {
      this.#unheardSettles.set(requestId, settled);
    }
    if (ask) {
      this.#live.askSettled(instanceId);
    }
  }
}

/**
 * The directory a spawn runs in: the folder of its own `cut` makes a session
 * that starts in a repository, else the one its spawn names, made only for a
 * session's first launch (start-folder.ts). Undefined for a probe that has
 * nothing to find; a throw for a spawn that has nowhere to run.
 */
async function workdirFor(
  payload: SpawnPayload,
  cut: (asked: string) => Promise<string | undefined>
): Promise<string | undefined> {
  const { bootstrap, ownFolder, place, reattachOnly } = payload;
  const workspace = payload.workspace ?? payload.workplace?.workspace;
  // Every folder a spawn names is a MachinePath: the hub settled it.
  const asked = bootstrap ? await cloneRepo(bootstrap) : payload.cwd;
  const named = !(bootstrap || reattachOnly || workspace);
  // A project checkout's folder is the person's, never made by a start once
  // it has stood there.
  if (named && place && !(await isDirectory(place))) {
    throw folderGone(spawnWords.placeMissing(place));
  }
  const makes = mayMake(payload);
  // Before a folder is cut for it: a folder that is gone inside another
  // repository would be cut from that one.
  if (named) {
    await (makes ? refuseClosed(asked) : refuseMissing(asked));
  }
  const own = ownFolder && !reattachOnly ? await cut(asked) : undefined;
  const workdir = own ?? asked;
  if (named && makes && !own) {
    await makeFolder(workdir);
  }
  if (await isDirectory(workdir)) {
    return workdir;
  }
  // A probe for a turn a lost handle may still be running finds nothing
  // where there is no directory, and says nothing, as it does when the
  // server holds no such turn: the hub left the row's history alone until
  // something was found, and a probe is not a spawn to fail.
  if (reattachOnly) {
    return undefined;
  }
  // Refused as its boundary refuses it, before the start gets that far.
  if (payload.workspace && !(await isDirectory(payload.workspace.path))) {
    await refuseAwayCopy(payload.workspace.path);
    return await refuseGone(payload.workspace);
  }
  if (workspace && !(await isDirectory(workspace.path))) {
    throw folderGone(spawnWords.workspaceFolderGone(workspace.path));
  }
  throw folderGone(spawnWords.folderGone(workdir));
}

/** {@link workdirFor}, the folder of the session's own choosing kept as one it ran in (seen-folders.ts {@link ranIn}): what CawCo cut for it is no disk of the person's. */
async function folderFor(
  payload: SpawnPayload,
  cut: (asked: string) => Promise<string | undefined>
): Promise<string | undefined> {
  const workdir = await workdirFor(payload, cut);
  const cawcos =
    payload.workspace ??
    payload.workplace?.workspace ??
    payload.scratchWorktree;
  if (workdir === payload.cwd && !(payload.reattachOnly || cawcos)) {
    await ranIn(workdir);
  }
  const copy = payload.workspace ?? payload.scratchWorktree;
  if (workdir !== undefined && copy) {
    // What holds the copies may be a disk of its own (start-folder.ts `copyAway`).
    await ranIn(dirname(copy.path));
  }
  return workdir;
}

/** The harness, when it keeps its children on sessiond ({@link KeeperCustody}). */
function adoptionOf(
  registry: HarnessRegistry,
  kind: HarnessKind
): KeeperHarness | undefined {
  const adapter = adapterFor(registry, kind);
  return isKeeperHarness(adapter) ? adapter : undefined;
}

/**
 * The stored sessions of every harness, merged and newest-first. Every
 * harness is asked at once, and each has {@link HARNESS_LISTING_MS} to
 * answer: one whose server is slow to answer or to fail (OpenCode waits
 * 30s for its server's first line) is left out of this answer, as one that
 * fails is, rather than holding every other harness's sessions past the
 * reader's own wait (the dashboard's 15s), which lost the whole catalog.
 * Each one left out is said beside the answer (`unanswered`, `failed`),
 * never read as having none.
 */
async function listSessions(
  registry: HarnessRegistry,
  options: SessionListAsk | null = null
): Promise<{
  sessions: NeutralSessionInfo[];
  unanswered: HarnessUnanswered[];
  failed: HarnessFailed[];
}> {
  const unanswered: HarnessUnanswered[] = [];
  const failed: HarnessFailed[] = [];
  const listed = await Promise.all(
    registry.all().map(async (adapter) => {
      let read: Bounded<NeutralSessionInfo[]>;
      try {
        read = await readWithin(HARNESS_LISTING_MS, () =>
          adapter.listSessions(options?.dir)
        );
      } catch (error) {
        warn(`listSessions on ${adapter.kind} failed: ${error}`);
        failed.push({ harness: adapter.kind, error: errorText(error) });
        return [];
      }
      switch (read.kind) {
        case "answered":
          return read.value;
        case "unanswered":
          // Said beside the answer (`unanswered`), never read as having none.
          warn(
            `${adapter.kind} did not list its sessions within ${HARNESS_LISTING_MS / 1000} s; it is left out of this answer`
          );
          unanswered.push({
            harness: adapter.kind,
            after: HARNESS_LISTING_MS,
          });
          return [];
        default:
          unhandled("read", read);
      }
    })
  );
  const all = listed.flat();
  all.sort((a, b) => (b.lastModified ?? 0) - (a.lastModified ?? 0));
  return {
    sessions: (options?.limit ? all.slice(0, options.limit) : all).map(titled),
    unanswered,
    failed,
  };
}

/**
 * `repo`, a git URL on any host, cloned by plain git with the machine's own
 * git credential, whatever host it names; anything else is refused.
 */
async function cloneRepo({
  repo,
  baseDir,
}: NonNullable<SpawnPayload["bootstrap"]>): Promise<string> {
  if (!isGitUrl(repo)) {
    throw new Error(
      `${repo} is not a git URL: name the repository by its clone URL (https://, ssh:// or git@host:path)`
    );
  }
  // A MachinePath from the hub: absolute, no trailing slash.
  const parent = baseDir;
  const target = `${parent === "/" ? "" : parent}/${repoLeaf(repo)}`;

  if (await isDirectory(target)) {
    const origin = await hostGit(target, ["remote", "get-url", "origin"]);
    if (
      origin.exitCode !== 0 ||
      repoIdentity(origin.text()) !== repoIdentity(repo)
    ) {
      throw new Error(
        `bootstrap target exists and is not the requested repo: ${target}`
      );
    }
    return target;
  }

  await makeFolder(parent);
  await gitLive()(
    parent,
    "clone",
    "--single-branch",
    "--",
    repo.trim(),
    target
  ).catch((error: unknown) => {
    throw new Error(
      `Could not clone ${repo}: ${tail(error instanceof Error ? error.message : String(error))}`,
      { cause: error }
    );
  });
  return target;
}

function adapterFor(registry: HarnessRegistry, kind: HarnessKind): Harness {
  const adapter = registry.of(kind);
  if (!adapter) {
    throw new Error(`no harness adapter for ${kind}`);
  }
  return adapter;
}

/**
 * Ends the instance's children on every keeper that holds one, the current
 * or a retiring one, and waits until each has gone; with `pid`, only the
 * child of that pid, so a process started since under the same id is left.
 */
function endHeld(instanceId: string, pid?: number): Promise<boolean> {
  return withKeepers(async (keepers) => {
    const children = keepers.flatMap(({ client }) =>
      client.procs
        .filter(
          (proc) =>
            proc.alive &&
            (pid === undefined || proc.pid === pid) &&
            sessionOfProc(proc.procId)?.instanceId === instanceId
        )
        .map((proc) => ({ client, child: proc }))
    );
    await Promise.all(
      children.map(async ({ client, child }) => {
        await endProc(client, child.procId);
        // Listed now and every 100 ms after, for 10 s at most, until it is gone.
        const gone = await runPromise(
          lookUntil(
            {
              every: 100,
              deadlineMs: 10_000,
              until: (alive: boolean) => !alive,
            },
            client.listed().pipe(
              Effect.map(({ procs }) =>
                procs.some((proc) => proc.pid === child.pid && proc.alive)
              ),
              Effect.orDie
            )
          )
        );
        if (gone.kind === "deadline") {
          warn(
            `sessiond process ${child.pid} for ${instanceId} did not exit after its stop`
          );
          throw new Error(stopRefusedWords.processRuns);
        }
      })
    );
    return children.length > 0;
  });
}

/** A session's stored mode, asked of its process before anything is sent to it. */
async function applyStoredPermissionMode(
  session: HarnessSession,
  mode: SpawnPayload["permissionMode"]
): Promise<void> {
  if (mode !== undefined) {
    await runControl(session.controls, CONTROL_SET_PERMISSION_MODE, [mode]);
  }
}

/**
 * THE CREDENTIAL GATE OF A LAUNCH, for every harness. A process this agent
 * launched is published only once it has installed the credential the hub
 * granted as it started ({@link #granted}) and the hub has acknowledged it.
 * Nothing has been sent to it yet, so one that cannot is stopped before its
 * first turn (`#endLaunched`), and the throw is its spawn's failure with the
 * reason. A child
 * this agent attached to proves the credential it already holds after it
 * is published ({@link #settleAttached}).
 */
async function admit(
  session: HarnessSession,
  launched: { credential: string }
): Promise<void> {
  try {
    // Remembered for redaction as it was granted ({@link #granted}).
    await installCredential(session, launched.credential);
  } catch (problem) {
    throw new HeldProcessRefused(
      `The session's CawCo MCP credential could not be installed, so it was stopped before its first turn: ${errorText(problem)}`,
      { cause: problem }
    );
  }
}

/** The machine's one session supervisor ({@link SessionSupervisor}). */
export class Supervisor extends Context.Service<
  Supervisor,
  SessionSupervisor
>()("Supervisor") {}

/**
 * The supervisor, made as the agent's layer is built (agent-layer.ts) and
 * outliving every connection: a hub restart must not kill running sessions.
 * Released after every service built on it, it detaches rather than drains:
 * the sessions outlive this daemon in sessiond, and the next one reattaches
 * to them ({@link SessionSupervisor.detach}).
 */
export const SupervisorLayer = Layer.effect(Supervisor)(
  Effect.gen(function* () {
    const { ports, supervising } = yield* DaemonLinks;
    const harnesses = yield* Harnesses;
    return yield* Effect.acquireRelease(
      Effect.sync(() => {
        const created = new SessionSupervisor(ports, harnesses);
        // What a restart would cut is the supervisor's to say from here on
        // (restart.ts); the updater and `cawco service restart` read it.
        supervising.current = created;
        return created;
      }),
      (running) =>
        Effect.logInfo(
          `detaching ${running.instanceIds.length} session(s)`
        ).pipe(
          Effect.andThen(
            Effect.sync(() => {
              running.detach();
              supervising.current = undefined;
            })
          )
        )
    );
  })
);
