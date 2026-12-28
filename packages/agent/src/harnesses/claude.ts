/**
 * The Claude Code adapter.
 *
 * The original harness — everything cawco did before harnesses existed ran on
 * it, so this file is the quarry the other adapters are measured against. It
 * spawns `@anthropic-ai/claude-agent-sdk`'s `query()`, feeds it an
 * `AsyncIterable` prompt, parks `canUseTool` under the SDK's `requestId`, and
 * translates SDK messages into the neutral spine. The translation is a re-tag:
 * the neutral types mirror the SDK's field names, so a message crosses the wire
 * with its `raw` self attached and nothing lost.
 */

import type { UUID } from "node:crypto";
import type { Dirent } from "node:fs";
import {
  access,
  appendFile,
  open,
  readdir,
  readFile,
  realpath,
  rm,
  stat,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import {
  getSessionInfo,
  type HookInput,
  listSessions,
  type McpServerConfig,
  type McpServerStatus,
  type PermissionResult,
  type PermissionUpdate,
  type Query,
  query,
  renameSession,
  type SDKMessage,
  type SDKMessageOrigin,
  type SDKResultMessage,
  type SDKSessionInfo,
  type SDKUserMessage,
  type Options as SdkOptions,
  type SessionStore,
  type SessionStoreEntry,
  type Settings,
  type SyncHookJSONOutput,
  type TerminalReason,
  tagSession,
} from "@anthropic-ai/claude-agent-sdk";
import { errnoCode, isGone } from "@cawco/core/absent";
import { atProviderLimit, identityOf } from "@cawco/core/accounts";
import {
  CONTROL_BEGIN_ACCOUNT_LOGIN,
  CONTROL_CHECK_ACCOUNT,
  CONTROL_COMPLETE_ACCOUNT_LOGIN,
  CONTROL_FORGET_ACCOUNT,
  CONTROL_JOIN_ACCOUNT_LOGIN,
  CONTROL_MOVE_HOME_LOGIN,
  CONTROL_PROBE_ACCOUNT,
  CONTROL_READ_HOME_LOGIN,
} from "@cawco/core/accounts/controls";
import { FULL_SEND_ANSWER } from "@cawco/core/asks";
import {
  CLAUDE_IMAGE_MEDIA_TYPES,
  type ClaudeImageMediaType,
  imageBlockOf,
  isClaudeImageMediaType,
  type TurnImage,
} from "@cawco/core/attachments";
import type { BackoffPolicy } from "@cawco/core/backoff";
import type { RestartHold } from "@cawco/core/binary-updates";
import {
  type Bounded,
  Gone,
  readWhileLive,
  readWithin,
} from "@cawco/core/bounded";
import { askToolOn, cawcoToolOf } from "@cawco/core/cawco-tools";
import { PROJECT_SKILLS } from "@cawco/core/claude-dirs";
import {
  type CommandLifecycle,
  claudeLineOf,
  commandLifecycleOf,
  questionAnnotationsOf,
  questionAnswersOf,
} from "@cawco/core/claude-lines";
import {
  type ClaudeCallerOptions,
  claudeCallerOptionsOf,
} from "@cawco/core/claude-options";
import type { CutCommand } from "@cawco/core/commands/controls";
import { isObject } from "@cawco/core/comments/model";
import type { StartingSet } from "@cawco/core/delegate-types";
import {
  inStartingSet,
  PERSON_AND_READ_TOOLS,
} from "@cawco/core/delegate-types";
import { detach } from "@cawco/core/detach";
import { backoffSchedule } from "@cawco/core/effect/backoff-schedule";
import type { SessionInstruction } from "@cawco/core/fleet";
import {
  INSPECT_CONFIG,
  isFleetMcpConfig,
  READ_HOOK_SCRIPT,
  READ_MEMORY_FILE,
  READ_SKILL_FILES,
  READ_SKILL_FOLDER,
} from "@cawco/core/fleet";
import { maskMcpConfig, openUrl } from "@cawco/core/fleet-secrets";
import type {
  MachineHarnessReport,
  SessionCredentialInstall,
  SignInFault,
} from "@cawco/core/harness";
import {
  ACCOUNT_READ,
  BOUNDARY_RELAUNCH,
  byPerson,
  CLI_OUTDATED,
  EFFORT_READ,
  GATEWAY_RELAUNCH,
  isQuietNote,
  offeredMode,
  RATE_LIMIT_READ,
  SESSION_DIR_READ,
  SESSION_STOPPED,
} from "@cawco/core/harness";
import { CLAUDE } from "@cawco/core/harness/claude";
import { type EffortLevel, isEffortLevel } from "@cawco/core/harness/kinds";
import {
  type OfferedMode,
  type PermissionMode,
  permissionModeNamed,
} from "@cawco/core/harness/modes";
import type { ClaudeHookHandler, HookEvent } from "@cawco/core/hooks";
import { commandIn, withoutReminders } from "@cawco/core/injected";
import { isRecord } from "@cawco/core/is-record";
import { makeLock } from "@cawco/core/keyed-lock";
import { stdoutFiles } from "@cawco/core/live-processes";
import { NO_REPLY_TOOL } from "@cawco/core/no-reply";
import { recordedPoolSync } from "@cawco/core/object-pool";
import { lastOutput, OUTPUT_TAIL_KEPT } from "@cawco/core/output-tail";
import {
  accountConfigDir,
  accountIds,
  claudeConfigDirs,
  claudeHome,
  claudeSkillsDir,
  fleetClaudeRoot,
  keptClaudeDir,
  projectSlug,
  sessionConfigDir,
} from "@cawco/core/paths/claude";
import { fleetMemoriesDir } from "@cawco/core/paths/fleet";
import { mcpGatewayPort } from "@cawco/core/ports";
import { processLineage, treeCpuTimes } from "@cawco/core/process-identity";
import type { SpawnPayload } from "@cawco/core/protocol";
import { watchCpu } from "@cawco/core/run-captured";
import type {
  EndedTask,
  FleetMcpChange,
  FleetMcpTakeAnswer,
  FleetMcpTaken,
  MoveEnded,
} from "@cawco/core/session/controls";
import {
  CONTROL_CONTEXT_USAGE,
  CONTROL_FLEET_SETTINGS,
  CONTROL_FOLDER_COMMANDS,
  CONTROL_INTERRUPT,
  CONTROL_KEEP_CONVERSATIONS,
  CONTROL_MCP_FLEET_CHANGED,
  CONTROL_MCP_FLEET_HEAL,
  CONTROL_MCP_RECONNECT,
  CONTROL_MCP_STATUS,
  CONTROL_MCP_TOGGLE,
  CONTROL_READ_SESSION_CONTEXT,
  CONTROL_REINITIALIZE,
  CONTROL_RELOAD_PLUGINS,
  CONTROL_RELOAD_SKILLS,
  CONTROL_SET_EFFORT,
  CONTROL_SET_MODEL,
  CONTROL_SET_PERMISSION_MODE,
  CONTROL_SUPPORTED_COMMANDS,
  CONTROL_SUPPORTED_MODELS,
  CONTROL_WITHDRAW_SEND,
  GET_TASK_OUTPUT,
  type TaskOutput,
  unknownControlWords,
} from "@cawco/core/session/controls";
import { sessionEnvironment } from "@cawco/core/session-env";
import type {
  AuthState,
  NeutralContentBlock,
  NeutralMessage,
  NeutralOrigin,
  NeutralSessionInfo,
  NeutralToolUse,
  SentMessage,
  SessionMessage,
  StoredRun,
  UserQuestion,
  UserQuestionResult,
} from "@cawco/core/session-messages";
import {
  CALL_CHANGED,
  CONVERSATION_RESET,
  INTERRUPTED_TURN,
  MESSAGES_HELD,
  MESSAGES_READ,
  MESSAGES_STORED,
  requestTokens,
} from "@cawco/core/session-messages";
import { listedPid, signal as signalPid } from "@cawco/core/signal";
import {
  type KnownSkills,
  mayNameSkill,
  personWords,
  type SkillPlace,
  withoutSkillMarkers,
  withSkillMarkers,
} from "@cawco/core/skill-words";
import { TaskOutputSchema } from "@cawco/core/stored-shapes";
import { resumeCursor } from "@cawco/core/stream";
import { withPastedText } from "@cawco/core/transcript-rules";
import type { TranscriptWindow, WindowAsk } from "@cawco/core/transcript-types";
import { unhandled } from "@cawco/core/unhandled";
import { observedReading } from "@cawco/core/usage/observed";
import { configurePage } from "@cawco/core/words/configure";
import { deniedToolWords } from "@cawco/core/words/denied-tools";
import { harnessWords } from "@cawco/core/words/harness";
import { pictureWords } from "@cawco/core/words/pictures";
import {
  type DenyRule,
  refusedCallWords,
} from "@cawco/core/words/refused-calls";
import { sessionRulesWords } from "@cawco/core/words/session-rules";
import { readPolicy } from "@cawco/core/workspace-judge";
import {
  completeLines,
  lineRecords,
  newStats,
  parseRecords,
} from "@cawco/jsonl-parser";
import {
  Deferred,
  Duration,
  Effect,
  Exit,
  Schedule,
  Schema,
  Scope,
} from "effect";
import {
  accountAway,
  accountEnv,
  accountReports,
  changingSignins,
  checkAccount,
  claudeSignins,
  dirIdentity,
  folderCommands,
  linkUserLayer,
  probeAccount,
} from "../accounts";
import { CLAUDE_NOT_INSTALLED, claudeExecutable } from "../auth";
import {
  claudeBoundaryOptions,
  hookFailsOpen,
  hookLost,
  hookMissing,
  type LaunchedHook,
  launchedHook,
  workspaceHook,
} from "../boundary/launched-hook";
import { onPolicyWritten } from "../boundary/policy-news";
import type { Boundary } from "../boundary/state";
import { indexedListing, listingRead, watchCatalogDir } from "../catalog-index";
import { claudeStore, transcriptIn } from "../claude-entries";
import { CLAUDE_QUIET_ENV } from "../claude-env";
import {
  absentFromDir,
  deleteConversation,
  heardIn,
  keepConversations,
  notHeldHere,
} from "../claude-kept";
import {
  refuseCredentialOnArgv,
  removeLaunchFile,
  removeLaunchFilesOf,
  rewriteLaunchHooks,
  sweepLaunchFiles,
  writeLaunchHooks,
  writeLaunchSettings,
} from "../claude-launch-files";
import { joinedRows } from "../claude-rows";
import {
  type CarryRequest,
  carryRefusal,
  carrySessions,
} from "../claude-sessions";
import {
  claudeHostVersion,
  claudeToStart,
  INITIALIZE_SAYS_VERSION_FROM,
  versionRefusal,
} from "../claude-version";
import {
  conversationMissing,
  folderShut,
  type StartPlace,
  StoreUnread,
} from "../conversation-store";
import { letGo, runPromise, runSync } from "../daemon-runtime";
import { onBranchMoved } from "../default-branch";
import {
  delegationMcp,
  MCP_SERVER_NAME,
  OPEN_ITEMS_READ_MS,
  openItemsAfterCompaction,
} from "../delegation";
import {
  fleetDeniedTools,
  ownToolDenials,
  serversUnopened,
} from "../denied-tools";
import { claudeLaunchSpill } from "../first-session";
import {
  fleetHoldings,
  fleetPluginsAt,
  fleetStatus,
  inspectConfig,
  pluginDirsAt,
  readHookScript,
  readMemoryFile,
  readSkillFiles,
  readSkillFolder,
  syncFleetConfig,
} from "../fleet";
import { hooksAt, readFleetHarnessSet } from "../fleet-harness-set";
import {
  guardedHandler,
  type HookWalls,
  keptCallsIn,
  placeHookGuard,
} from "../fleet-hook-guard";
import { proxiedFleetMcpUrl, proxiedToolCount } from "../fleet-mcp-listing";
import { loadedMcpAt } from "../fleet-mcp-set";
import { readFleetMemory } from "../fleet-memory";
import type { FleetPart } from "../fleet-parts";
import { placeSetAt } from "../fleet-place-set";
import type { SetHook } from "../fleet-set-rows";
import { sessionGitEnv } from "../git-credential";
import {
  type CarryHost,
  cannot,
  type Harness,
  type HarnessContext,
  type HarnessSession,
  HeldProcessRefused,
  type KeeperCustody,
  type RunningCommand,
  type SessionCarry,
  type SessionControls,
  type SomeControls,
  type StartAsk,
  type TranscriptSpan,
  type TurnExtras,
  unreadSendsHeld,
} from "../harness";
import type { HarnessCli } from "../harness-cli";
import { HUB_AWAY_BOUND_MS } from "../hub-away";
import { fieldOf } from "../json-field";
import { KeeperPool } from "../keepers";
import { launchedWith, owedSkills, skillsGoWith } from "../launch-skills";
import { enterSpawn } from "../layer";
import {
  beginAccountLogin,
  completeAccountLogin,
  forgetAccount,
} from "../login";
import { throughMcpGate } from "../mcp-gate";
import { CLAUDE_MCP_ENV } from "../mcp-status";
import {
  homeLoginMovedInto,
  joinAccountLogin,
  moveHomeLogin,
  readHomeLogin,
} from "../move-login";
import { probeStarted } from "../probe-count";
import { parseProcId, procIdFor } from "../proc-id";
import { withAccountReads } from "../provider-usage";
import { sessionCredentialOf } from "../redaction";
import { fromPromise, type Rejected } from "../rejected";
import {
  acknowledgeSessionCredential,
  CredentialUnknown,
} from "../session-identity";
import {
  type BridgeRing,
  endProc,
  type ProcessExit,
  procEpoch,
  type SessiondClient,
  sessiondBridge,
} from "../sessiond-client";
import {
  ChildActivity,
  RING_START,
  type RingLine,
  RingLineSchema,
  readRing,
} from "../sessiond-custody";
import { storeWork } from "../stores/client";
import { linesLost, type RingEnd } from "../take-back";
import { sawTool } from "../tools";
import { FULL_CAPABILITIES } from "./capabilities";
import { ranNote, showsNote } from "./claude-changed-calls";
import type { ListedRule } from "./claude-command-rules";
import { claudeFolderCarry } from "./claude-folder";
import { claudeOffer } from "./claude-grants";
import {
  HOOKS_PLUGIN,
  type HooksLock,
  hooksLock,
  joinedHooks,
  type LockedSession,
  lackedHooks,
  managedRefusal,
  type PluginHooks,
  personHooks,
  pluginOn,
  startRefusal,
  unguardedPlugins,
} from "./claude-hooks-lock";
import { claudeCapabilities } from "./claude-modes";
import {
  guardedPlugins,
  leftOutOf,
  NO_SWAP,
  type PluginSwap,
  swapOf,
  unjudgedOf,
} from "./claude-plugin-hooks";
import {
  type ClaudeReads,
  claudeReads,
  handedText,
  readsSince,
} from "./claude-reads";
import {
  NO_REPOSITORY_HOOKS,
  type RepositoryHooks,
  repositoryHooks,
} from "./claude-repository-hooks";
import {
  gainedOf,
  type HeldSettings,
  heldSettings,
  type KeptRules,
  keepsAny,
  keptOf,
  lackedOf,
  launchPart,
  NONE_KEPT,
  patchOf,
  standInsOf,
  withStandIns,
} from "./claude-rules";
import {
  answerLeftHooks,
  BASH_RULED,
  LeftHooks,
  RULES_HOOK_TIMEOUT_S,
  ruledCall,
  rulesInForce,
  rulingSocket,
  serveRulings,
} from "./claude-rules-hook";
import {
  blocksOf,
  type EndedCalls,
  type RunningCall,
  RunningCalls,
} from "./claude-running-calls";
import { claudeStoredRun, homeLoginAccount } from "./claude-stored-run";
import {
  CLAUDE_PROMPT_TYPES,
  claudePromptAt,
  hookFailureId,
  readSessionChain,
  readSessionContext,
  readSessionEnd,
  readSessionWhole,
  type SDKSessionMessage,
  withHarnessNote,
} from "./claude-transcript";
import { identityEnv } from "./command-env";
import { credentialControls } from "./credential-controls";
import { keeperCustody } from "./keeper-custody";
import { lastPromptAt } from "./last-prompt";
import { neutralSubagentChange } from "./neutral-subagents";
import { signalOfExit, stderrSaid } from "./process-exit";
import { refusedCallLine } from "./refused-call";
import { sessionOpened } from "./session-opened";
import { claudeSkillFile } from "./skill-files";
import { StoreCarry } from "./store-carry";
import { tailLines } from "./transcript-tail";

/**
 * A session's CawCo MCP slot dialled again while it reads `failed`: from 1
 * s, doubling to 30 s, for as long as the child lives ({@link ClaudeSession.#dialCawco}).
 */
const CAWCO_DIALS: BackoffPolicy = {
  firstMs: 1000,
  mostMs: 30_000,
  giveUp: {
    never:
      "a session without its CawCo MCP cannot report or be asked; the dial ends when the child does",
  },
};

/** A CLI that runs without something CawCo gave it (claude-rules.ts `lackedOf`). */
class RulesLacked extends Schema.TaggedError<RulesLacked>()("RulesLacked", {
  message: Schema.String,
}) {}

/** Why a session is ended whose CLI did not take its rules (`why`: refused, or no answer). */
const rulesNotTaken = (why: string): HeldProcessRefused =>
  new HeldProcessRefused(
    `Claude Code did not take this session's rules as they are now, so it was stopped before it read your message: ${why}. Start the session again: what you sent is kept and goes to the new process.`
  );

/**
 * A Claude Code process's end told to its session, read off how sessiond
 * reaped it (`exit`, the bridge's {@link ProcessExit}), never off the SDK's
 * words: a signal (named, or an exit over 128) is a death the supervisor
 * attributes, to its own stop or to something outside CawCo; any other exit
 * of a resumed conversation whose transcript is no longer there is told as
 * what became of it (`missing`); one that names the rewind
 * it was started at (`rewound`) read none of it; any other is the CLI ending
 * on its own, in the last of what it said on stderr (`exit.stderr`, which
 * its keeper kept), or as one that said nothing. Never a bare exit code. An
 * error with no exit behind it (a keeper's refusal, a lost ring, a spawn
 * that never ran) is not a process end, and is said as it is.
 */
const processEnded = async (
  ctx: Pick<HarnessContext, "died" | "failed">,
  error: unknown,
  exit: ProcessExit | undefined,
  missing: (() => Promise<Error | undefined>) | undefined,
  rewound: string | undefined,
  /** The shell commands it was running, with what they printed (`#cutCommands`). */
  cut: () => Promise<CutCommand[]> = () => Promise.resolve([])
): Promise<void> => {
  if (!exit || exit.code === 0) {
    ctx.failed(error);
    return;
  }
  const signal = signalOfExit(exit);
  if (signal) {
    if (ctx.died) {
      ctx.died(signal, error, await cut());
    } else {
      ctx.failed(new Error(`Claude Code's process was ended by ${signal}.`));
    }
    return;
  }
  const gone = await missing?.();
  if (gone) {
    ctx.failed(gone);
    return;
  }
  const said = stderrSaid(exit.stderr);
  if (rewound && exit.code !== null && said?.includes(rewound)) {
    ctx.failed(new Error(harnessWords.claudeRewindUnread(exit.code)));
    return;
  }
  ctx.failed(
    new Error(
      said && exit.code !== null
        ? harnessWords.claudeExited(exit.code, said)
        : harnessWords.claudeCrashed
    )
  );
};

/** A field read off a line as text: itself when it is a string, else nothing. */
const textOf = (value: unknown): string | undefined =>
  typeof value === "string" ? value : undefined;

/**
 * The calls whose results `message` holds that Claude Code refused with
 * nobody asked, each with the type of its reason: its word beside each
 * result (`tool_result_meta`'s `permission_decision`, which the SDK does not
 * type; read on 2.1.326, 2.1.337, 2.1.345 and 2.1.358). Its `source` is
 * `config` for a rule, a mode or a check, `hook` for a hook, whose own words
 * the call's row holds, and `user_reject` for the answer to an ask, which
 * gives no reason type, and for a rule of the user's own settings that names
 * the whole command, whose type is `rule` (2.1.358). The
 * `permission_denied` frame leaves out a file tool's refusal (sdk.d.ts
 * `SDKPermissionDeniedMessage`).
 */
const refusedUnasked = (
  message: SDKMessage
): { id: string; reasonType?: string }[] => {
  const meta = fieldOf(message, "tool_result_meta");
  return (Array.isArray(meta) ? meta : []).flatMap((entry: unknown) => {
    const id = textOf(fieldOf(entry, "id"));
    const decision = fieldOf(entry, "permission_decision");
    const reasonType = textOf(fieldOf(decision, "reason_type"));
    if (
      id === undefined ||
      fieldOf(decision, "decision") !== "reject" ||
      !(fieldOf(decision, "source") === "config" || reasonType === "rule")
    ) {
      return [];
    }
    return [{ id, ...(reasonType === undefined ? {} : { reasonType }) }];
  });
};

/** A permission rule's tool, and what it is held to in brackets when it is: `Edit(src/**)`, `Bash`. */
const RULE = /^([^(]+)(\(.*\))?$/su;

/** The end of a rule over an MCP server's every tool: `mcp__server__*`. */
const EVERY_TOOL = /__\*$/u;

/**
 * Whether deny rule `rule` may be the one a call of `tool` met: one of the
 * tool's own or its MCP server's, or a path rule (`Edit(…)`, `Read(…)`),
 * which holds for a command that names the path as for the file tools.
 */
const mayCover = (rule: string, tool: string): boolean => {
  const [, name = "", held] = RULE.exec(rule) ?? [];
  if (name === tool) {
    return true;
  }
  return tool.startsWith("mcp__")
    ? tool.startsWith(`${name.replace(EVERY_TOOL, "")}__`)
    : held !== undefined && (name === "Edit" || name === "Read");
};

/** A hook's frame (`hook_started`, `hook_response`, sdk.d.ts), read by shape. */
interface HookFrame {
  exit_code?: number;
  hook_event?: string;
  hook_name?: string;
  outcome?: string;
  output?: string;
  session_id?: string;
  stderr?: string;
  stdout?: string;
  subtype?: string;
  type: string;
  uuid?: string;
}

/**
 * A command's lifecycle line as the neutral frame it is: `queued` the
 * {@link MESSAGES_HELD} frame, `started` the {@link MESSAGES_READ} frame,
 * and no frame for any other state.
 */
const lifecycleFrame = (command: CommandLifecycle): NeutralMessage | null => {
  const session = command.session_id ? { session_id: command.session_id } : {};
  switch (command.state) {
    case "queued":
      return {
        type: "system",
        subtype: MESSAGES_HELD,
        held: [command.command_uuid],
        ...session,
      };
    case "started":
      return {
        type: "system",
        subtype: MESSAGES_READ,
        read: [command.command_uuid],
        ...session,
      };
    default:
      // `completed`, `cancelled`: nothing the hub needs.
      return null;
  }
};

/** How Claude Code says an interrupt cut the turn a result closes: as its model wrote, or as its tools ran. */
const CUT_SHORT: ReadonlySet<TerminalReason> = new Set([
  "aborted_streaming",
  "aborted_tools",
]);

const stopReasonOf = (result: SDKResultMessage): string | null =>
  result.terminal_reason && CUT_SHORT.has(result.terminal_reason)
    ? INTERRUPTED_TURN
    : result.stop_reason;

/**
 * The neutral frame is the SDK frame re-tagged: same fields, plus the
 * original. A command's lifecycle is the one exception: `queued` becomes the
 * {@link MESSAGES_HELD} frame (the CLI has the send, in a queue no transcript
 * shows yet), `started` the {@link MESSAGES_READ} frame, and its other states
 * say nothing the hub needs, so they are `null` — no frame at all. Measured
 * on CLI 2.1.280: an interrupt cancels only the command it is running; the
 * commands still queued behind it are then `started` together as the next
 * turn, stored as one record under the last one's uuid, and one folded in
 * before the interrupt was `started` (read) already, so its later
 * `cancelled` changes nothing.
 */
const toNeutral = (
  sdk: SDKMessage,
  recovered = false
): NeutralMessage | null => {
  // The CLI's word on one command it was sent: `command_uuid` is the uuid
  // the send carried, and `started` is the moment its prompt was consumed —
  // the turn it opens, or the tool boundary it is folded in at. It is
  // written just before what the model says about it. The SDK passes the
  // line through without typing it, so it is parsed here (core
  // `commandLifecycleOf`).
  const command = commandLifecycleOf(sdk);
  if (command) {
    return lifecycleFrame(command);
  }
  if (sdk.type === "result") {
    // The SDK's own usage carries cache_creation/cache_read counts; re-tag them
    // under the harness-neutral `cache` shape the opencode adapter's result
    // frame also populates.
    const { usage } = sdk;
    return {
      ...sdk,
      raw: sdk,
      stop_reason: stopReasonOf(sdk),
      ...(recovered
        ? { recovered: true }
        : {
            // Written on the line though the SDK's type names no such field.
            timestamp:
              "timestamp" in sdk && typeof sdk.timestamp === "string"
                ? sdk.timestamp
                : new Date().toISOString(),
          }),
      ...(usage
        ? {
            cache: {
              read: usage.cache_read_input_tokens ?? 0,
              write: usage.cache_creation_input_tokens ?? 0,
              write5m: usage.cache_creation?.ephemeral_5m_input_tokens ?? 0,
              write1h: usage.cache_creation?.ephemeral_1h_input_tokens ?? 0,
            },
          }
        : {}),
    };
  }
  // A notice of the CLI's in the user's role is typed here, where its markup
  // is read once (claude-transcript.ts `harnessNoteOf`), as a stored read
  // types it.
  //
  // The user, assistant, stream and system frames are re-tagged whole: core's
  // neutral types name every block, delta and origin Claude Code sends
  // (`HARNESS_BLOCK_TYPES` for the blocks no reader draws).
  if (sdk.type === "user") {
    return {
      ...sdk,
      message: withHarnessNote(sdk.message),
      raw: sdk,
    };
  }
  if (
    sdk.type === "assistant" ||
    sdk.type === "stream_event" ||
    sdk.type === "system"
  ) {
    return { ...sdk, raw: sdk };
  }
  // The CLI discarding the conversation for a new one (`/clear`): typed, so
  // a transcript knows it for what it is (core `CONVERSATION_RESET`).
  if (sdk.type === "conversation_reset") {
    return {
      type: "system",
      subtype: CONVERSATION_RESET,
      uuid: sdk.uuid,
      session_id: sdk.session_id,
      raw: sdk,
    };
  }
  // `auth_status` is MCP server auth plumbing — surface it as a quiet system
  // message so the QUIET set silences it instead of the dashboard showing a
  // bare "⚙ raw" banner. The MCP status panel already shows auth failures.
  if (sdk.type === "auth_status") {
    return {
      type: "system",
      subtype: "auth_status",
      uuid: sdk.uuid,
      session_id: sdk.session_id,
      raw: sdk,
    };
  }
  return { type: "raw", harness: "claude", uuid: sdk.uuid, message: sdk };
};

/**
 * The Claude SDK's `AskUserQuestionOutput` (`tool_use_result` on a user
 * message), normalised into the neutral {@link UserQuestionResult}. The SDK
 * types `answers` values as `string` ("multi-select answers are
 * comma-separated"), but a real transcript carries `string[]` for a multi-select
 * answer, and freeform "Other" text also lands inside `answers` — so the values
 * are passed through as `string | string[]` rather than coerced. `null` when the
 * payload is not a question result, which the caller treats as absent, never as
 * an empty answer.
 */
/**
 * A server's status as a screen is told it: its config's secrets said as
 * set (core fleet-secrets.ts). Claude Code's own kinds besides the fleet's
 * (`McpServerStatusConfig`, sdk.d.ts) are told too: an in-process `sdk`
 * server's config is its name, and a claude.ai connector's
 * (`claudeai-proxy`) is Anthropic's proxy URL, said without any secret part.
 * A config of no shape known here, whose secrets could not be told apart, is
 * left out.
 */
/** What Claude Code turns to `_` in a server's or a tool's name as it names the tool to the model. */
const MCP_NAME_UNSAFE = /[^a-zA-Z0-9_-]/gu;

/**
 * Each MCP tool `servers` list, by the name a call of it asks with
 * (`mcp__<server>__<tool>`), and whether its server says it may destroy
 * something: its `annotations.destructive`. Claude Code takes an unset hint
 * for false, and so does this.
 */
const mcpToolsOf = (servers: readonly McpServerStatus[]) =>
  servers.flatMap((server) =>
    (server.tools ?? []).map((tool) => ({
      name: tool.name.startsWith("mcp__")
        ? tool.name
        : `mcp__${server.name.replaceAll(MCP_NAME_UNSAFE, "_")}__${tool.name.replaceAll(MCP_NAME_UNSAFE, "_")}`,
      destructive: tool.annotations?.destructive === true,
    }))
  );

const withConfigMasked = (server: McpServerStatus) => {
  const { config, ...rest } = server;
  if (config?.type === "sdk") {
    return { ...rest, config };
  }
  if (config?.type === "claudeai-proxy") {
    return { ...rest, config: { ...config, url: openUrl(config.url) } };
  }
  const held: Record<string, unknown> | undefined = config && { ...config };
  return held && isFleetMcpConfig(held)
    ? { ...rest, config: maskMcpConfig(held) }
    : rest;
};

function normalizeQuestionResult(raw: unknown): UserQuestionResult | null {
  if (!isRecord(raw)) {
    return null;
  }
  const answers = questionAnswersOf(raw.answers);
  if (!answers) {
    return null;
  }
  const normalized = normalizeQuestions(raw.questions);
  if (!normalized) {
    return null;
  }
  const annotations = questionAnnotationsOf(raw.annotations);
  return {
    outcome: "answered",
    questions: normalized,
    answers,
    ...(typeof raw.response === "string" ? { response: raw.response } : {}),
    ...(annotations ? { annotations } : {}),
  };
}

/**
 * The `questions` array of an `AskUserQuestion`, normalised. Shared by the
 * answered payload and by the tool's own input, which is all a dismissal has
 * left to say what was asked. `null` when the array is not questions at all.
 */
function normalizeQuestions(raw: unknown): UserQuestion[] | null {
  if (!Array.isArray(raw)) {
    return null;
  }
  const normalized: UserQuestion[] = [];
  for (const q of raw) {
    if (!isRecord(q)) {
      return null;
    }
    if (typeof q.question !== "string" || !Array.isArray(q.options)) {
      return null;
    }
    const options: UserQuestion["options"] = [];
    for (const o of q.options) {
      if (!isRecord(o) || typeof o.label !== "string") {
        continue;
      }
      options.push({
        label: o.label,
        description: typeof o.description === "string" ? o.description : "",
      });
    }
    normalized.push({
      question: q.question,
      header: typeof q.header === "string" ? q.header : "Question",
      options,
      multiSelect: q.multiSelect === true,
    });
  }
  return normalized;
}

/**
 * Folds a question result onto the `tool_result` block of a stored entry's
 * inner message. `getSessionMessages` returns `message` as the raw MessageParam,
 * so this is where the dashboard's folding layer finds `questionResult` — the
 * same place the live path writes it.
 */
function attachQuestionResult(
  message: unknown,
  result: UserQuestionResult
): unknown {
  if (!isRecord(message)) {
    return message;
  }
  const { content } = message;
  if (!Array.isArray(content)) {
    return message;
  }
  return {
    ...message,
    content: content.map((block: unknown) =>
      isRecord(block) && block.type === "tool_result"
        ? { ...block, questionResult: result }
        : block
    ),
  };
}

/**
 * The session file the CLI stores a session under, by its id alone, or null
 * when it is not found: the lookup for a caller with no row to name its dir,
 * so every config dir on the machine is searched, and last what is kept of
 * the conversations a clean-up took (claude-kept.ts). Not found means looked for
 * everywhere and absent (ENOENT, ENOTDIR): a place that could not be looked
 * in (a projects folder at mode 000, a disk error) fails the lookup with
 * why once no other place holds the file, so a transcript that can't be
 * read is never answered as one that was never stored.
 */
async function claudeSessionFile(
  sessionId: string,
  dir?: string
): Promise<string | null> {
  const projects = [...claudeConfigDirs(), keptClaudeDir()].map((config) =>
    join(config, "projects")
  );
  const fileName = `${sessionId}.jsonl`;
  const looks = new PlaceLooks();
  // The CLI names the project dir from the session's cwd: realpath, then
  // `projectSlug`. Try that first — it is the exact file `getSessionMessages`
  // reads — and only scan when the cwd is gone or the slug no longer resolves
  // (a cwd that has since moved).
  const slug = dir ? await realpath(dir).then(projectSlug, () => null) : null;
  for (const projectsDir of slug ? projects : []) {
    const candidate = join(projectsDir, slug ?? "", fileName);
    if (await looks.there(() => access(candidate))) {
      return candidate;
    }
  }
  for (const projectsDir of projects) {
    for (const entry of await looks.entries(projectsDir)) {
      const candidate = join(projectsDir, entry.name, fileName);
      if (
        (entry.isDirectory() || entry.isSymbolicLink()) &&
        (await looks.there(() => access(candidate)))
      ) {
        return candidate;
      }
    }
  }
  if (looks.unread !== undefined) {
    throw new Error(
      `Claude Code's stored conversation ${sessionId} couldn't be looked for: ${looks.unread instanceof Error ? looks.unread.message : String(looks.unread)}`,
      { cause: looks.unread }
    );
  }
  return null;
}

/**
 * Looks in places for a stored conversation ({@link claudeSessionFile}),
 * keeping the first that could not be looked in: nothing there (ENOENT,
 * ENOTDIR) is an answer, anything else is not.
 */
class PlaceLooks {
  unread: unknown;

  /** Whether `look` found the place there. */
  async there(look: () => Promise<unknown>): Promise<boolean> {
    try {
      await look();
      return true;
    } catch (error) {
      this.#keep(error);
      return false;
    }
  }

  /** The entries of the folder `dir`; none when it is not there or could not be read. */
  async entries(dir: string): Promise<Dirent[]> {
    try {
      return await readdir(dir, { withFileTypes: true });
    } catch (error) {
      this.#keep(error);
      return [];
    }
  }

  #keep(error: unknown): void {
    const code = errnoCode(error);
    if (!(code === "ENOENT" || code === "ENOTDIR")) {
      this.unread ??= error;
    }
  }
}

/**
 * The account whose dir a Claude launch runs in, or undefined for the
 * machine's own login: the session's account ({@link SpawnPayload.accountDir}),
 * always, and never `~/.claude`, except while the hub says the machine's own
 * login is moving into an account and has not yet ({@link
 * SpawnPayload.homeLoginMove}). Then it runs where that credential is once any
 * move running now is over: the account's dir when this agent moved it
 * there, else `~/.claude`.
 */
async function launchAccountOf(
  spec: Pick<SpawnPayload, "accountDir" | "homeLoginMove">
): Promise<string | undefined> {
  if (spec.accountDir) {
    return spec.accountDir.accountId;
  }
  const move = spec.homeLoginMove;
  if (!move) {
    throw new Error(
      `This Claude session has no account to run on. Add one in ${configurePage("accounts")} and sign it in on this machine.`
    );
  }
  return (await homeLoginMovedInto(move.accountId))
    ? move.accountId
    : undefined;
}

/** The conversation `ask` names carried whole into `configDir`, for a start there; thrown, saying why, where it can't be. */
const broughtInto = async (
  configDir: string,
  ask: CarryRequest
): Promise<void> => {
  const carried = (await carrySessions([ask])).get(ask.sessionId);
  if (!(carried && "error" in carried)) {
    return;
  }
  const { cause, error } = carried;
  if (cause instanceof StoreUnread) {
    throw cause;
  }
  throw new Error(
    `Claude Code's conversation could not be brought into ${configDir}: ${error}`,
    { cause }
  );
};

/**
 * Fork `asked` with a conversation of its own in `configDir`, filed for
 * `cwd` (claude-fork.ts), and the launch that resumes it. Its origin's is
 * read wherever it is stored on this machine; one stored nowhere is missing
 * ({@link conversationMissing}).
 */
const forkedInto = async (
  configDir: string,
  cwd: string,
  asked: SpawnPayload,
  { sessionKey, atMessage }: NonNullable<SpawnPayload["resume"]>
): Promise<SpawnPayload> => {
  const origin = await claudeSessionFile(sessionKey, cwd);
  if (!origin) {
    throw conversationMissing(
      "claude",
      await absentFromDir(configDir, sessionKey)
    );
  }
  // The id its workspace's boundary was started for, when it runs in one
  // (first-session.ts `claudeLaunchSpill`).
  const { sessionId: picked, ...options }: ClaudeCallerOptions =
    claudeCallerOptionsOf(asked.options) ?? {};
  const sessionId = typeof picked === "string" ? picked : crypto.randomUUID();
  // The end of an origin just rewound is the message it went back to: the
  // fork holds that much, and nothing a CLI has to read a rewind for.
  const at =
    atMessage ?? (await storeWork("claude.rewoundEnd", origin))?.atMessage;
  await storeWork("claude.fork", {
    origin: { file: origin, sessionKey },
    ...(at ? { atMessage: at } : {}),
    file: join(configDir, "projects", projectSlug(cwd), `${sessionId}.jsonl`),
    sessionId,
  });
  return { ...asked, options, resume: { sessionKey: sessionId } };
};

/**
 * The conversation `resume` names in `configDir`, filed for `cwd`, as its
 * CLI is to resume it: taken back to `resume.atMessage` for good when it names
 * one (claude-rewind.ts), once `ended` says no process writes it. Answers the
 * record of the rewind it ends on, if any: what that CLI must resume at.
 */
const resumedAt = async (
  configDir: string,
  cwd: string,
  { atMessage, rewindId, sessionKey }: NonNullable<SpawnPayload["resume"]>,
  ended: () => Promise<void>
): Promise<string | undefined> => {
  const file = await transcriptIn(configDir, sessionKey, cwd);
  if (!file) {
    throw conversationMissing(
      "claude",
      await absentFromDir(configDir, sessionKey)
    );
  }
  if (atMessage) {
    await ended();
    await storeWork("claude.rewind", {
      atMessage,
      file,
      rewindId: rewindId ?? crypto.randomUUID(),
      sessionId: sessionKey,
    });
    console.info(
      `[claude] conversation ${sessionKey} is back at message ${atMessage}`
    );
  }
  return (await storeWork("claude.rewoundEnd", file))?.rewindId;
};

const NEWLINE = 10;

/**
 * The records in the whole lines of `bytes`, read from `file`, by the one
 * rule every transcript read here follows ({@link parseRecords}): a live
 * session may be mid-write, so a last line without its newline is not read
 * yet, and what an unclean stop left of a record (a range of NUL bytes, a
 * record's broken end) is counted and skipped, never thrown. Thrown, one
 * such line in a 45 MB transcript made every read of its session fail with
 * `JSON Parse error: Unrecognized token`, continue_session included.
 */
const wholeLines = (bytes: Uint8Array, file: string): SessionStoreEntry[] => {
  const stats = newStats();
  const entries = Array.from(
    parseRecords(completeLines(bytes), { stats })
  ).flatMap(({ record }) => {
    const line = claudeLineOf(record);
    return line ? [line] : [];
  });
  if (stats.invalid > 0) {
    console.warn(
      `[claude] ${file}: skipped ${stats.invalid} damaged record${stats.invalid === 1 ? "" : "s"} in ${stats.lines} lines`
    );
  }
  return entries;
};

/** How much of each end of a transcript a listing reads, as the SDK's own listing does. */
const LISTING_END_BYTES = 65_536;

/**
 * A transcript's first and last 64 KiB, for a listing: the SDK lists its own
 * config dir from the same two ends (the first prompt, cwd and start time at
 * the head; the title, tag and summary at the tail) and never reads the
 * middle, so an account's sessions cost the same to list as the rest.
 */
const transcriptEnds = async (file: string): Promise<SessionStoreEntry[]> => {
  const handle = await open(file, "r");
  try {
    const { size } = await handle.stat();
    if (size <= LISTING_END_BYTES * 2) {
      return wholeLines(await handle.readFile(), file);
    }
    const head = Buffer.alloc(LISTING_END_BYTES);
    const tail = Buffer.alloc(LISTING_END_BYTES);
    await handle.read(head, 0, LISTING_END_BYTES, 0);
    await handle.read(tail, 0, LISTING_END_BYTES, size - LISTING_END_BYTES);
    // The tail starts mid-line: its first whole line follows the first break.
    return [
      ...wholeLines(head, file),
      ...wholeLines(tail.subarray(tail.indexOf(NEWLINE) + 1), file),
    ];
  } finally {
    await handle.close();
  }
};

/**
 * The SDK's own session readers and writers (getSessionInfo, listSessions,
 * tagSession, renameSession, deleteSession) look only in the config dir the
 * agent started with: it reads CLAUDE_CONFIG_DIR once and keeps it. A session
 * that runs on an account keeps its transcript under that account's dir, so
 * each of those calls is handed this store over the one file the session has,
 * wherever {@link claudeSessionFile} found it. A load gives the transcript's
 * two ends ({@link transcriptEnds}), all any of those calls reads: in SDK
 * 0.3.302 getSessionInfo serializes what it loads and keeps its first and
 * last 64 KiB (`X9`: `n.subarray(0,mn)`, `n.subarray(r-mn)`), rename and tag
 * only append, and delete only deletes.
 */
const transcriptStore = (file: string): SessionStore => ({
  load: (key) => (key.subpath ? Promise.resolve(null) : transcriptEnds(file)),
  async append(key, entries) {
    if (key.subpath) {
      throw new Error(`cawco writes no subagent transcript (${key.subpath})`);
    }
    await appendFile(
      file,
      entries.map((entry) => `${JSON.stringify(entry)}\n`).join("")
    );
  },
  async delete(key) {
    if (key.subpath) {
      return;
    }
    await rm(join(dirname(file), key.sessionId), {
      recursive: true,
      force: true,
    });
    await rm(file);
  },
});

/**
 * The entrypoints a person starts Claude Code by: its terminal, its desktop
 * app (on Anthropic's API or another provider's) and its VS Code extension.
 * Every other the CLI knows is a program's: the Agent SDKs (`sdk-ts`,
 * `sdk-py`), `claude -p` (`sdk-cli`), an MCP server, a GitHub action, a
 * remote or scheduled run.
 */
const PERSON_ENTRYPOINTS: ReadonlySet<string> = new Set([
  "cli",
  "claude-desktop",
  "claude-desktop-3p",
  "claude-vscode",
]);

/**
 * Who started the transcript these records are of (core
 * `NeutralSessionInfo.startedBy`), by the `entrypoint` the CLI writes on
 * each record; nothing when no record carries one (a transcript from
 * before the field).
 */
const startedBy = (
  entries: readonly SessionStoreEntry[] | null
): Pick<NeutralSessionInfo, "startedBy"> => {
  for (const entry of entries ?? []) {
    const { entrypoint } = entry;
    if (typeof entrypoint === "string") {
      return {
        startedBy: PERSON_ENTRYPOINTS.has(entrypoint) ? "person" : "program",
      };
    }
  }
  return {};
};

/** A session's info, read from its transcript's two ends wherever it is stored, and who started it ({@link startedBy}), read off the same ends. */
const sessionInfoAt = async (
  file: string,
  sessionId: string
): Promise<
  (SDKSessionInfo & Pick<NeutralSessionInfo, "startedBy">) | undefined
> => {
  let modified: number;
  try {
    modified = (await stat(file)).mtimeMs;
  } catch (error) {
    if (isGone(error)) {
      return;
    }
    throw error;
  }
  const store = transcriptStore(file);
  let started: Pick<NeutralSessionInfo, "startedBy"> = {};
  const info = await getSessionInfo(sessionId, {
    sessionStore: {
      ...store,
      load: async (key) => {
        const ends = await store.load(key);
        started = startedBy(ends);
        return ends;
      },
    },
  });
  // A store has no modification time to give, so the SDK's answer says when
  // it was read: the transcript's own is what the SDK's listing reports.
  // And a copy in strings of its own: each field the SDK read off the
  // transcript shares the decoded text it was parsed from, so keeping a field
  // kept that text (130 MB across 1,500 listed sessions, measured).
  return (
    info && {
      ...structuredClone(info),
      lastModified: Math.floor(modified),
      ...started,
    }
  );
};

/**
 * When the person last sent a prompt in the transcript at `file`, as the
 * listing carries it (core `NeutralSessionInfo.wroteAt`): read backward from
 * its end, kept until the file changes (last-prompt.ts).
 */
const wroteIn = async (file: string): Promise<{ wroteAt?: number }> => {
  const at = await lastPromptAt(file, CLAUDE_PROMPT_TYPES, claudePromptAt);
  return at === undefined ? {} : { wroteAt: at };
};

/** The session's transcript file, or an error naming the session when none exists. */
const requireSessionFile = async (
  sessionId: string,
  dir?: string
): Promise<string> => {
  const file = await claudeSessionFile(sessionId, dir);
  if (!file) {
    throw new Error(`Session ${sessionId} has no transcript on this machine`);
  }
  return file;
};

const CLAUDE_CAPABILITIES = FULL_CAPABILITIES;

/** The blocks a user turn is made of, taken from the SDK rather than re-modelled. */
type ContentBlock = Extract<
  SDKUserMessage["message"]["content"],
  unknown[]
>[number];

/**
 * A send as Claude Code is handed it: the SDK's user message, and the
 * fields of CawCo's send that ride with it as they always have —
 * `keepAlive` (a keep-alive's ping), `replaces` (the failed send it is sent
 * in place of), `compactSummary`, `reminder` (CawCo's word beside the
 * sender's, which the hub folds into the words before it reaches a machine)
 * and `raw`. Claude Code reads none of them, and no read of its transcript
 * takes any back (claude-transcript.ts reads the record's own fields).
 */
type ClaudeWireUserMessage = SDKUserMessage &
  Pick<
    SentMessage,
    "compactSummary" | "keepAlive" | "raw" | "reminder" | "replaces"
  >;

/** The shape of the SDK's `UUID`: five runs of text between four hyphens. */
const UUID_SHAPE = /^(?:[^-]*-){4}.*$/su;

/** Whether `id` is in the SDK's `UUID` shape, as every send's uuid is (each minted by `crypto.randomUUID`). */
const isUuid = (id: string): id is UUID => UUID_SHAPE.test(id);

/**
 * Who a send is from, as Claude Code's contract names it
 * (`SDKMessageOrigin`): CawCo's own word (`system`) as `unclassified`, the
 * kind Claude Code frames as no one's words of the person's, every other
 * kind as it is.
 */
const sdkOrigin = (origin: NeutralOrigin): SDKMessageOrigin =>
  origin.kind === "system" ? { kind: "unclassified" } : origin;

/** One block of a send as Claude Code takes it in a user turn: its words and its pictures. */
const wireBlock = (block: NeutralContentBlock): ContentBlock => {
  if (block.type === "text") {
    return { type: "text", text: block.text };
  }
  if (block.type === "image") {
    const { source } = block;
    switch (source.type) {
      case "base64": {
        const { data, media_type: mediaType } = source;
        if (!isClaudeImageMediaType(mediaType)) {
          throw new Error(
            pictureWords.typeRefused(
              mediaType,
              CLAUDE.words.name,
              CLAUDE_IMAGE_MEDIA_TYPES
            )
          );
        }
        return {
          type: "image",
          source: { type: "base64", media_type: mediaType, data },
        };
      }
      case "url":
        return { type: "image", source: { type: "url", url: source.url } };
      case "file":
        return {
          type: "image",
          source: { type: "file", file_id: source.file_id },
        };
      default:
        return unhandled("source", source);
    }
  }
  throw new Error(harnessWords.sendBlockUnsent(block.type));
};

/** `message` as Claude Code is handed it ({@link ClaudeWireUserMessage}), built field by field. */
const wireMessage = (message: SentMessage): ClaudeWireUserMessage => {
  const { uuid, message: said } = message;
  if (!isUuid(uuid)) {
    throw new Error(harnessWords.sendIdUnshaped(uuid));
  }
  return {
    type: "user",
    uuid,
    message: {
      role: "user",
      content:
        typeof said.content === "string"
          ? said.content
          : said.content.map(wireBlock),
    },
    parent_tool_use_id: message.parent_tool_use_id ?? null,
    origin: sdkOrigin(message.origin),
    ...(message.session_id === undefined
      ? {}
      : { session_id: message.session_id }),
    ...(message.timestamp === undefined
      ? {}
      : { timestamp: message.timestamp }),
    ...(message.keepAlive ? { keepAlive: message.keepAlive } : {}),
    ...(message.replaces === undefined ? {} : { replaces: message.replaces }),
    ...(message.compactSummary
      ? { compactSummary: message.compactSummary }
      : {}),
    ...(message.reminder === undefined ? {} : { reminder: message.reminder }),
    ...("raw" in message ? { raw: message.raw } : {}),
  };
};

/** A send's pictures as Claude Code takes them: Anthropic's four types, any other refused in words. */
const claudeImages = (
  images: readonly TurnImage[]
): { data: string; mediaType: ClaudeImageMediaType }[] =>
  images.map(({ data, mediaType }) => {
    if (!isClaudeImageMediaType(mediaType)) {
      throw new Error(
        pictureWords.typeRefused(
          mediaType,
          CLAUDE.words.name,
          CLAUDE_IMAGE_MEDIA_TYPES
        )
      );
    }
    return { data, mediaType };
  });

/**
 * `sent` as the message the SDK iterates, its images and pasted text folded
 * in: images lead, so the model has seen them by the time it reads what was
 * said about them, and each paste is tagged. Claude Code acts on the person's
 * own typed words alone (claude-reads.ts {@link handedText}).
 */
function withExtras(
  sent: SentMessage,
  wire: ClaudeWireUserMessage,
  attachments: TurnExtras["attachments"],
  images: readonly { data: string; mediaType: ClaudeImageMediaType }[]
): ClaudeWireUserMessage {
  const { content } = wire.message;
  const pasted = withPastedText("", attachments ?? []);
  if (typeof content !== "string") {
    const words = content
      .flatMap((block) => (block.type === "text" ? [block.text] : []))
      .join("\n");
    const { beside, composed } = handedText(sent, words, pasted);
    return {
      ...wire,
      ...(composed || beside !== undefined ? AS_WRITTEN : {}),
      message: {
        ...wire.message,
        content: [
          ...images.map(imageBlockOf),
          ...content,
          ...(pasted ? [{ type: "text" as const, text: pasted.trim() }] : []),
        ],
      },
    };
  }
  const { beside, composed, text } = handedText(sent, content, pasted);
  const blocks: ContentBlock[] = [
    ...images.map(imageBlockOf),
    ...(beside === undefined ? [] : [{ type: "text" as const, text: beside }]),
    { type: "text" as const, text },
  ];
  return {
    ...wire,
    ...(composed ? AS_WRITTEN : {}),
    message: { ...wire.message, content: blocks.length > 1 ? blocks : text },
  };
}

/**
 * The prompt `query()` iterates, kept unresolved between turns.
 *
 * The SDK pulls from it as fast as it can write to the CLI, turn or no turn,
 * so a message waits here only for the instant between two pulls. Nothing
 * about a busy session is decided here: the CLI holds what arrives mid-turn in
 * a queue of its own, and says when it consumed each one ({@link toNeutral}).
 */
class InputStream implements AsyncIterable<SDKUserMessage> {
  readonly #queue: SDKUserMessage[] = [];
  /** The SDK's pull waiting for the next turn, when none was queued. */
  #waiting: Deferred.Deferred<IteratorResult<SDKUserMessage>> | null = null;
  #endedValue = false;
  get #ended(): boolean {
    return this.#endedValue;
  }
  #closedValue = false;
  /** Whether it takes no more turns ({@link close}). */
  get closed(): boolean {
    return this.#closedValue;
  }
  /** How many {@link hold}s stand. */
  #holds = 0;

  /** Keeps every turn from the SDK until the answered call. */
  hold(): () => void {
    this.#holds += 1;
    return () => {
      this.#holds -= 1;
      this.#next();
    };
  }

  /** The turn next in line to the SDK's waiting pull, when nothing holds it. */
  #next(): void {
    const waiting = this.#waiting;
    const value =
      this.#holds === 0 && waiting ? this.#queue.shift() : undefined;
    if (waiting && value) {
      this.#waiting = null;
      Deferred.doneUnsafe(waiting, Exit.succeed({ done: false, value }));
    }
  }

  /** Hands one turn to the SDK, or keeps it for the SDK's next pull; none once {@link close}d. */
  push(message: SDKUserMessage): void {
    if (this.closed) {
      return;
    }
    this.#queue.push(message);
    this.#next();
  }

  /**
   * Takes no more turns, and lets go of those the SDK has not taken, which it
   * answers by id: none of them runs. Keeps the CLI's stdin open: the SDK
   * closes it once the stream {@link end}s and the run has ended ("Calling
   * transport.endInput() to close stdin to CLI process", sdk.mjs 0.3.302),
   * and a control request still unanswered then is never answered.
   */
  close(): string[] {
    this.#closedValue = true;
    return this.#queue.splice(0).flatMap(({ uuid }) => (uuid ? [uuid] : []));
  }

  end(): void {
    this.#closedValue = true;
    this.#endedValue = true;
    if (this.#waiting) {
      Deferred.doneUnsafe(
        this.#waiting,
        Exit.succeed({ done: true, value: undefined })
      );
    }
    this.#waiting = null;
  }

  withdraw(uuid: string): boolean {
    const at = this.#queue.findIndex((message) => message.uuid === uuid);
    if (at < 0) {
      return false;
    }
    this.#queue.splice(at, 1);
    return true;
  }

  [Symbol.asyncIterator](): AsyncIterator<SDKUserMessage> {
    return {
      next: () => {
        const queued = this.#holds === 0 ? this.#queue.shift() : undefined;
        if (queued) {
          return Promise.resolve({ done: false, value: queued });
        }
        if (this.#ended) {
          return Promise.resolve({ done: true, value: undefined });
        }
        const waiting = Deferred.makeUnsafe<IteratorResult<SDKUserMessage>>();
        this.#waiting = waiting;
        // The promise edge of the SDK's pull: the next turn, or the end.
        return runPromise(Deferred.await(waiting));
      },
    };
  }
}

/**
 * The person's message sent into a running turn as Claude Code's send-now:
 * "`'now'` with `origin: { kind: "human" }`: on Claude Code v2.1.286 or
 * later, work that can continue in the background moves there, and Claude
 * reads the message in the same turn. Work that can move includes shell
 * commands, subagents, and MCP tool calls. On v2.1.287 or later it also
 * includes WebFetch and WebSearch calls. When Claude is only writing a
 * response, or the work it is running can't move, Claude Code interrupts
 * the turn instead" (code.claude.com/docs/en/agent-sdk/typescript,
 * SDKUserMessage `priority`). A moved shell command answers "Command was
 * moved to the background (ID: …) so that a message that arrived while it
 * was running can reach you; it was not interrupted" and its own output
 * follows when it ends (Claude Code 2.1.309).
 */
const SEND_NOW = { priority: "now", origin: { kind: "human" } } as const;

/** A message whose text Claude Code hands its model as written (claude-reads.ts). */
const AS_WRITTEN = { client_composed: true } as const;

/** Whether the CLI's skill list `next` names just the skills `known` holds. */
const sameNames = (
  known: ReadonlySet<string> | undefined,
  next: readonly string[]
): boolean =>
  known?.size === next.length && next.every((name) => known.has(name));

/** The tools whose running call Claude Code moves aside for a send-now ({@link SEND_NOW}). */
const MOVES_ASIDE: ReadonlySet<string> = new Set([
  ...CLAUDE.tools.shell,
  ...CLAUDE.tools.powershell,
  "Agent",
  "Task",
  ...CLAUDE.tools.fetch,
  ...CLAUDE.tools.search,
]);

/**
 * Whether a running call of `tool` moves aside for a send-now: {@link MOVES_ASIDE}
 * alone. An MCP call does not, whatever the SDK's docs say of it: Claude Code
 * 2.1.345 aborts it ("AbortError: interrupt"), posts `notifications/cancelled`
 * for it, and answers it "The tool call was interrupted before a result was
 * received", and a call queued behind it in the same batch "The user doesn't
 * want to take this action right now" (measured against a mock API and an HTTP
 * MCP server holding its answer 6 s, 2026-12-17; seen live that evening on
 * three `admin_skills_write` calls and a `delegate`, whose started session the
 * hub's cut rule then stopped, hub call-cuts.ts). A send into such a turn waits
 * for the call's own end.
 */
const movesAside = (tool: string): boolean => MOVES_ASIDE.has(tool);

/** The file a background task's output goes to ({@link spooledOutput}), its group 1 the task's id. */
const TASK_OUTPUT = /\/tasks\/([^/]+)\.output$/u;

/** Where the CLI keeps its temp files: its `CLAUDE_CODE_TMPDIR`, else its temp dir. */
const tempRootOf = (env: Record<string, string | undefined>): string =>
  env.CLAUDE_CODE_TMPDIR || env.TMPDIR || tmpdir();

/**
 * The end of what task `taskId` of session `sessionId` printed, from the
 * CLI's spool under `root` (`claude-<uid>/<project>/<session>/tasks/`); empty
 * when there is none.
 */
const spooledOutput = async (
  root: string,
  sessionId: string,
  taskId: string
): Promise<string> => {
  const user = join(root, `claude-${process.getuid?.() ?? 0}`);
  const projects = await readdir(user).catch((): string[] => []);
  for (const project of projects) {
    const file = join(user, project, sessionId, "tasks", `${taskId}.output`);
    const said = await readFile(file, "utf8").catch(() => undefined);
    if (said !== undefined) {
      return said.length > OUTPUT_TAIL_KEPT
        ? `… (${said.length - OUTPUT_TAIL_KEPT} chars cut) ${lastOutput(said)}`
        : said;
    }
  }
  return "";
};

/** A main-loop frame only a running turn sends: the model answering. */
const runsTurn = (message: SDKMessage): boolean =>
  (message.type === "stream_event" || message.type === "assistant") &&
  message.parent_tool_use_id === null;

/** Whether a turn is in flight, and a way to wait for the one that is. */
class Turn {
  #busy = false;
  get busy(): boolean {
    return this.#busy;
  }
  #running = false;
  /** Whether the model has begun answering this turn (a frame only a running turn sends). */
  get running(): boolean {
    return this.#running;
  }
  /** Done when the turn in flight ends; a fresh one for each turn. */
  #ended = Deferred.makeUnsafe<void>();

  start(): void {
    this.#busy = true;
  }

  /** The model began answering. */
  ran(): void {
    this.#running = true;
  }

  end(): void {
    this.#busy = false;
    this.#running = false;
    Deferred.doneUnsafe(this.#ended, Exit.void);
    this.#ended = Deferred.makeUnsafe<void>();
  }

  /** The end of the turn in flight: at once when none is. */
  settled(): Promise<void> {
    return this.busy
      ? runPromise(Deferred.await(this.#ended))
      : Promise.resolve();
  }
}

/** How soon a launch reads its CawCo slot again while it is still connecting. */
const CONNECTING_LOOK_MS = 250;
/** How soon a launch reads its CawCo slot again once it was dialled again. */
const DIALLED_LOOK_MS = 1000;

/**
 * One reading of a session's CawCo slot ({@link ClaudeSession}'s
 * `#readCawcoSlot`): connected, refused, again (still connecting, or dialled
 * again), or off.
 */
type CawcoSlot =
  | { slot: "connected"; servers: McpServerStatus[] }
  | { slot: "refused" }
  | { slot: "again"; why: string }
  | { slot: "off"; status: string };

/**
 * Why a held child the hub no longer knows was stopped, in the error formula
 * (DESIGN.md, Voice): what happened, why, what is safe, what starts it again. A
 * person's message starts a failed session afresh, on a credential the hub
 * grants as it starts.
 */
const CREDENTIAL_REFUSED_WORDS =
  "CawCo stopped this session: the hub no longer knows the credential its Claude Code was started with, so its CawCo tools (reports, handoffs, finishing its work) could not reach the hub. Its conversation is kept. Send it a message to start it again on a fresh credential.";

/**
 * How long the CLI waits on the `SessionStart` hook on `compact` this
 * adapter registers ({@link ClaudeSession}'s `#openItemsAfterCompaction`),
 * in seconds: the read of the hub's records and 3 s, so its answer is in
 * before the CLI stops waiting.
 */
const OPEN_ITEMS_HOOK_TIMEOUT_S = OPEN_ITEMS_READ_MS / 1000 + 3;

/** How long a move's stop waits for the CLI to read one background task's output before it ends the process ({@link ClaudeSession.endedForMove}). */
const TASK_OUTPUT_READ_MS = 3000;

/**
 * The CLI child's environment: the agent's own as a session gets it (core
 * `sessionEnvironment`), the spec's over it, a workspace session's temp root
 * and shell prefix, and the session's own identity.
 *
 * Claude in Chrome follows the session's mode, like every other tool. The
 * CLI's server-side gate `tengu_cowork_chrome_automode_default` (the
 * "classifier floor") otherwise holds the claude-in-chrome server at
 * `default` even under bypassPermissions — effectiveModeForTool reads
 * `if(i&&(…||$c(e?.mcpInfo)&&n.chromeClassifierFloorEnabled===!0))return
 * n.canAutoClassifierRun===!0?"auto":"default"` — so every call parks in
 * `canUseTool` and asks the owner. The floor also makes allow rules for these
 * tools inert, so `allowedTools` cannot answer it. `CLAUDE_CHROME_CLASSIFIER_FLOOR`
 * is the CLI's own override of that gate (`a.CLAUDE_CHROME_CLASSIFIER_FLOOR??
 * x("tengu_cowork_chrome_automode_default",!1)`). In the non-bypass modes cawco
 * offers, the tool itself still asks for each call. A spec's own env still wins.
 */
const sessionEnv = (
  specEnv: Record<string, string | undefined> | undefined,
  ctx: Pick<
    HarnessContext,
    | "boundary"
    | "containerEnv"
    | "credentialEnv"
    | "hostTmp"
    | "instanceId"
    | "sessionCredential"
    | "workspace"
  >,
  root: boolean = runsAsRoot()
): Record<string, string | undefined> => ({
  // The fleet's MCP connect window (mcp-status.ts), under the agent's own env.
  ...CLAUDE_MCP_ENV,
  ...sessionEnvironment(process.env),
  CLAUDE_CHROME_CLASSIFIER_FLOOR: "0",
  ...specEnv,
  // A workspace session's temp root, which its shell reads inside the
  // boundary (boundary/state.ts `Boundary.claudeTmp`). The CLI's root is
  // `CLAUDE_CODE_TMPDIR`, else `os.tmpdir()` ("function um(){…let
  // e=a.CLAUDE_CODE_TMPDIR;if(e)return e;return C()}", Claude Code 2.1.302),
  // and a background task's output is `<root>/claude-<uid>/…/tasks/<id>.output`:
  // under the host's /tmp, which the boundary hides, the shell found "No such
  // file or directory" for every one (leaf 74ec1894, 2026-10-19).
  // And its shell prefix (boundary/hook-judge.ts `claudePrefixScript`): every shell
  // command, shell-form hook and stdio MCP start of the CLI runs inside the
  // boundary, after the CLI's permission rules have judged the command as
  // the model wrote it.
  ...(ctx.boundary
    ? {
        CLAUDE_CODE_TMPDIR: ctx.boundary.claudeTmp,
        CLAUDE_CODE_SHELL_PREFIX: ctx.boundary.prefix,
      }
    : {}),
  // A host-scope delegate's scratch dir (host-scratch.ts) is its shells'
  // `TMPDIR`, `inputs/` and `outputs/` in it; the CLI's own temp root stays
  // where it was, the agent's temp dir.
  ...(ctx.hostTmp ? { TMPDIR: ctx.hostTmp, CLAUDE_CODE_TMPDIR: tmpdir() } : {}),
  // The session's git reaches the hub's remote as this session (git-credential.ts).
  ...sessionGitEnv({ ...process.env, ...specEnv }),
  // Its container runtimes through its own doors (session-containers.ts):
  // what its work starts there stops as it ends.
  ...ctx.containerEnv,
  ...identityEnv(ctx),
  // Said as root alone, whatever the agent's own env says ({@link
  // CLAUDE_ROOT_SANDBOX}).
  [CLAUDE_ROOT_SANDBOX]: root ? "1" : undefined,
  // Last: the silent-turn reminder stays off, and a turn may end on
  // no_reply_needed, whatever the spec or the person's env says.
  ...CLAUDE_QUIET_ENV,
});

/** Whether this agent, and so every CLI it starts, runs as root ({@link CLAUDE_ROOT_SANDBOX}). */
const runsAsRoot = (): boolean =>
  process.platform !== "win32" && process.getuid?.() === 0;

/**
 * CLAUDE CODE'S ROOT RULE, and how CawCo meets it. The CLI exits at once as
 * root when it is launched in bypass or with bypass allowed, unless
 * `IS_SANDBOX` is "1" or it runs in bubblewrap: "if(s==="bypassPermissions"
 * ||r){if(typeof process.getuid==="function"&&process.getuid()===0&&
 * process.env.IS_SANDBOX!=="1"&&!a.CLAUDE_CODE_BUBBLEWRAP)console.error(
 * "--dangerously-skip-permissions cannot be used with root/sudo privileges
 * for security reasons")…process.exit(1)}", and its own check
 * "isRootOutsideDeliberateSandbox(){return this.sources.platform!=="win32"
 * &&this.sources.getuid()===0&&!this.sources.isSandboxEnvSet()&&
 * !this.sources.isBubblewrapEnvSet()}" with "isSandboxEnvSet:()=>
 * process.env.IS_SANDBOX==="1"" (Claude Code 2.1.302's bundle; `r` is the
 * launch's `allowDangerouslySkipPermissions`). A machine whose agent runs as
 * root is one the owner chose to give his sessions root on, and its
 * sessions have the access a session he starts there has (the owner,
 * 2026-10-23: "IS_SANDBOX for Claude", full root access for the session).
 * So as root every Claude session gets `IS_SANDBOX=1` ({@link sessionEnv}),
 * in a workspace's boundary and on the host alike, and starts in every mode
 * with bypass allowed. Not as root the variable is left unset, whatever the
 * agent's own environment says.
 */
const CLAUDE_ROOT_SANDBOX = "IS_SANDBOX";

/** The `canUseTool` callback, parked until `resolvePermission` answers it. */
type PermissionResolver = (result: PermissionResult) => void;

/** An ask the CLI put that waits on an answer: its callback, and the call it gates. */
interface OpenPermission {
  input: Record<string, unknown>;
  resolve: PermissionResolver;
  toolName: string;
}

/** CawCo's `fullSend` is the CLI's `bypassPermissions`: the SDK never sees CawCo's own mode. */
type SdkMode = import("@anthropic-ai/claude-agent-sdk").PermissionMode;

const sdkMode = (mode: PermissionMode): SdkMode =>
  mode === "fullSend" ? "bypassPermissions" : mode;

/**
 * A `setMode` update naming CawCo's own Full Send: the one part of an
 * answer's permission updates that is CawCo's, and the one this adapter
 * rewrites. Every other update is the CLI's and goes back as it came.
 */
const setsFullSend = (
  update: unknown
): update is Record<string, unknown> & { mode: "fullSend" } =>
  isObject(update) && update.type === "setMode" && update.mode === "fullSend";

/**
 * One of the CLI's own permission updates, as an "Always allow" hands its
 * suggestion back: an object naming its `type` and `destination`. Which
 * values those take is the CLI's, so they are not enumerated here: a kind a
 * later release adds goes back to the release that raised it.
 */
const isCliPermissionUpdate = (value: unknown): value is PermissionUpdate =>
  isObject(value) &&
  typeof value.type === "string" &&
  typeof value.destination === "string";

/** A permission answer in the SDK's words, to a call with `updatedInput`: the call's own, as its card's may say why it is asked about. A Full Send `setMode` it carries names the CLI's bypass. */
const sdkPermissionResult = (
  result: import("@cawco/core/session-messages").PermissionResult,
  updatedInput: Record<string, unknown>
): PermissionResult => {
  if (result.behavior === "deny") {
    return result;
  }
  const { updatedPermissions, toolUseID } = result;
  return {
    behavior: "allow",
    updatedInput,
    ...(updatedPermissions && {
      updatedPermissions: updatedPermissions
        .map((update) =>
          setsFullSend(update)
            ? { ...update, mode: sdkMode(update.mode) }
            : update
        )
        .filter(isCliPermissionUpdate),
    }),
    ...(toolUseID !== undefined && { toolUseID }),
  };
};

/**
 * A session's permission mode, in CawCo's words and the CLI's. Bypass is the
 * CLI's own: the safety checks it still raises there (a shell -c script it
 * cannot parse, a cd with git, protected paths) go to the owner like any ask.
 * Full Send is CawCo's: the CLI in bypass, and this host answering those asks
 * too, as the SDK documents a host may. It holds only while the CLI says it is
 * in bypass: the CLI reporting any other mode (plan mode entered or left, a
 * `setMode` an "Always allow" carried) ends it, and only the owner choosing it
 * again brings it back.
 */
class SessionMode {
  /** The CLI's mode: what CawCo last set, then what the CLI last said. */
  #cli: import("@anthropic-ai/claude-agent-sdk").PermissionMode | undefined;
  #fullSend: boolean;

  constructor(
    mode: import("@cawco/core/harness/modes").PermissionMode | undefined
  ) {
    this.#fullSend = mode === "fullSend";
    this.#cli = mode && sdkMode(mode);
  }

  /** The mode the CLI is in, as far as this session knows: what a spawn launches it in. */
  get cli():
    import("@anthropic-ai/claude-agent-sdk").PermissionMode | undefined {
    return this.#cli;
  }

  /** CawCo sets the mode: a mode control's, or an answer's `setMode`. */
  choose(mode: import("@cawco/core/harness/modes").PermissionMode): void {
    this.#fullSend = mode === "fullSend";
    this.#cli = sdkMode(mode);
  }

  /** The CLI says its mode (`init`, `status`). */
  observe(mode: import("@anthropic-ai/claude-agent-sdk").PermissionMode): void {
    this.#cli = mode;
    if (mode !== "bypassPermissions") {
      this.#fullSend = false;
    }
  }

  /** The mode said outward: Full Send while it holds, else the CLI's own. */
  get reported(): PermissionMode | undefined {
    return this.#fullSend ? "fullSend" : this.#cli;
  }

  /**
   * Whether an ask is answered here rather than put to the owner: Full Send,
   * with the CLI in bypass, approves every one (the owner, 2026-10-22: "FULL
   * SEND LITERALLY MEANS FULL SEND"): the CLI's safety checks, a plan
   * approval, an ask his own `permissions.ask` rule forced. Its own
   * question tool never reaches here: it is refused before
   * (`canUseTool`), as CawCo's `ask` is the one question tool.
   */
  answersHostSide(): boolean {
    return this.#fullSend && this.#cli === "bypassPermissions";
  }
}

/** Claude Code's own question tool, off in every CawCo session. */
const QUESTION_TOOLS: readonly string[] = CLAUDE.nativeTools.questions;

/**
 * Why the CLI asked, as the log says it: a session in bypass is never meant
 * to be asked, so the reason is the evidence. One Full Send answered says so.
 */
const askLine = (
  toolName: string,
  {
    decisionReason,
    blockedPath,
    matchedAskRule,
  }: {
    decisionReason?: string;
    blockedPath?: string;
    matchedAskRule?: { source: string };
  },
  answered: boolean
): string =>
  `[claude] permission asked: ${toolName}${decisionReason ? ` — ${decisionReason}` : ""}${blockedPath ? ` (path ${blockedPath})` : ""}${matchedAskRule ? ` [ask rule: ${matchedAskRule.source}]` : ""}${answered ? " [full send: answered]" : ""}`;

/** Whether an SDK frame is the main loop's word on its mode: an `init`, or a `status` that names one. */
const modeFrame = (
  message: SDKMessage
): message is Extract<SDKMessage, { subtype: "init" | "status" }> =>
  message.type === "system" &&
  (message.subtype === "init" || message.subtype === "status") &&
  !subagentFrame(message);

/**
 * Whether an SDK frame is a subagent's: one that names the call it runs
 * under (`parent_tool_use_id`), which the CLI writes on frames whose type
 * does not declare it.
 */
const subagentFrame = (message: SDKMessage): boolean =>
  "parent_tool_use_id" in message && !!message.parent_tool_use_id;

/**
 * Whether an SDK frame says the provider served a request of the session's
 * own: its answer beginning, or whole, with the tokens it sent (core
 * `requestTokens`). The CLI's `requesting` status says only that it asks,
 * and a failure (offline, signed out, refused) comes as an assistant message
 * that counts none.
 */
const servedRequest = (message: SDKMessage): boolean => {
  if (subagentFrame(message)) {
    return false;
  }
  if (message.type === "assistant") {
    return requestTokens(message.message.usage) !== undefined;
  }
  return (
    message.type === "stream_event" &&
    message.event.type === "message_start" &&
    requestTokens(message.event.message.usage) !== undefined
  );
};

/**
 * A session's added directories. The fleet's root (core `fleetClaudeRoot`),
 * whose `.claude/skills` and `.claude/agents` are the fleet's skills and
 * subagents: "When you add a directory with `--add-dir` or `/add-dir`,
 * Claude Code loads the skills in that directory's `.claude/skills/`, along
 * with its `.claude/commands/` and `.claude/agents/`. Directories the Agent
 * SDK adds through `additionalDirectories` in TypeScript … load the same
 * way" (code.claude.com/docs/en/skills), so they reach CawCo's sessions and
 * no `claude` the person starts. A clean session reads none of the fleet's
 * ({@link CLEAN_OPTIONS}; these load "through the `project` setting source",
 * same page). And a workspace session's scratch, so an MCP server that
 * writes only inside its roots (chrome-devtools-mcp's captures) writes there
 * as well as in the clone: "Claude Code answers `roots/list` with the
 * session's launch directory plus every additional working directory
 * you've granted with `--add-dir`, `/add-dir`, or the
 * `additionalDirectories` setting" (code.claude.com/docs/en/mcp, v2.1.203
 * on).
 */
const sessionDirectories = (
  boundary: HarnessContext["boundary"],
  clean: boolean
) => ({
  additionalDirectories: [
    ...(clean ? [] : [fleetClaudeRoot()]),
    ...(boundary ? [boundary.scratch] : []),
  ],
});

/**
 * Flag settings every session launches with, merged with a workspace's
 * boundary hook into the one `--settings` the CLI is given.
 *
 * `totalTokensReminder: "off"`: Claude Code puts the request's last cache
 * breakpoint on the trailing `<total_tokens>` system message, and the entry
 * written there is never matched by the next request, so every tool-less turn
 * re-writes the whole conversation (anthropics/claude-code#96101, open on
 * 2.1.296: "`--settings '{"totalTokensReminder":"off"}'` … none [cache
 * misses] from turn 3 on"). Remove this once #96101 is fixed upstream.
 */
const SESSION_SETTINGS = { totalTokensReminder: "off" } as const;

/**
 * Flag settings every session launches with under the fleet's Claude Code
 * settings, which a fleet `claudeSettings` row overrides.
 *
 * `autoCompactWindow`: Claude Code compacts a session at its threshold only
 * when its window is set ("Type: number of tokens, from 100000 to 1000000.
 * Claude Code caps the value at your model's context window",
 * https://code.claude.com/docs/en/settings-reference#autocompactwindow). On
 * a window of source "auto", none set, it skips the threshold
 * (`if(kU()&&!f1e(o,s)&&!E)return!1`, `function f1e(e,o){return
 * Ag(e,o).source!=="auto"}`, 2.1.337), and a 200K claude-haiku-4-5 at
 * 170,000 tokens was not compacted (tsk-231). Set, every model's window is
 * its context window, and it compacts where the hub files short of
 * ({@link ClaudeSession.#readCompactsAt}).
 */
const SESSION_DEFAULTS = { autoCompactWindow: 1_000_000 } as const;

/**
 * Flag settings a fenced session (a trim or fleet-watch triage run,
 * {@link SpawnPayload.fence}) launches with besides: no claude.ai
 * account connectors. `strictMcpConfig` keeps every other MCP source out
 * ("Only use MCP servers passed via the `mcpServers` option … ignoring all
 * other MCP configurations: project `.mcp.json`, user settings, plugins, and
 * on-disk agent frontmatter", sdk.d.ts 0.3.296), but the connectors are
 * fetched from the account, not read from a config: "When true in any
 * settings source, claude.ai MCP cloud connectors are not auto-fetched or
 * connected" (`disableClaudeAiConnectors`, sdk.d.ts 0.3.296). The CLI's fetch
 * returns none on it: `w=jue();if(S||w)return t(\`[claudeai-mcp] Disabled via
 * ${S?"env var":"disableClaudeAiConnectors setting"}\`)…{}` (2.1.296).
 */
const FENCE_SETTINGS = { disableClaudeAiConnectors: true } as const;

/**
 * What a clean session's CLI starts with besides its fence ({@link
 * SpawnPayload.clean}): no settings file read, and so no CLAUDE.md, rules,
 * skills, agents, output styles, hooks or plugins of the account's or the
 * folder's. "Pass `[]` to disable filesystem settings (SDK isolation mode).
 * Must include `'project'` to load CLAUDE.md files" (`settingSources`,
 * sdk.d.ts 0.3.318); managed settings and the `--settings` CawCo hands it
 * still apply ("managed settings and --settings still apply", `claude
 * --help`, 2.1.319), and so does the plugin its boundary's hook is in
 * (claude-hooks-lock.ts). Its sign-in stays: `--bare`, which
 * would drop the same and more, reads no OAuth ("OAuth and keychain are
 * never read", same help).
 */
const CLEAN_OPTIONS: Pick<SdkOptions, "settingSources"> = {
  settingSources: [],
};

/**
 * What a fenced or clean session's `query()` options carry over the
 * caller's. A fenced session's servers are these and no others: the CLI's
 * `--strict-mcp-config`. It keeps the servers of `agents` passed in ("and
 * servers declared by explicitly-passed agent definitions in `agents`",
 * sdk.d.ts 0.3.296), so it takes no caller's agents. A clean one reads no
 * settings file ({@link CLEAN_OPTIONS}). One in a folder that another session
 * made reads the person's alone, and so no settings, agents, commands, skills,
 * `CLAUDE.md` or `.mcp.json` of that folder's ({@link
 * HarnessContext.othersFolder}). One with a starting set lists its
 * skills alone and takes its servers alone ({@link startingSetOptions}).
 */
const isolation = (
  fence: boolean,
  clean: boolean,
  set: StartingSet | undefined,
  othersFolder: boolean
): Partial<SdkOptions> => ({
  ...startingSetOptions(set),
  ...(fence ? { strictMcpConfig: true, agents: undefined } : {}),
  ...(othersFolder ? { settingSources: ["user"] } : {}),
  ...(clean ? CLEAN_OPTIONS : {}),
});

/**
 * The `query()` options that hold a session to its starting set ({@link
 * SpawnPayload.startingSet}).
 *
 * - `skills`: "`string[]`: enable only the listed skills. Names match the
 *   SKILL.md `name` / directory name, or `plugin:skill` for plugin-qualified
 *   skills … unlisted skills are hidden from the model's listing and
 *   rejected by the Skill tool" (sdk.d.ts 0.3.321).
 * - `strictMcpConfig`: "Only use MCP servers passed via the `mcpServers`
 *   option … ignoring all other MCP configurations: project `.mcp.json`, user
 *   settings, plugins, and on-disk agent frontmatter" (same file). The
 *   servers passed are the set's alone ({@link sessionMcpServers}, {@link
 *   fleetMcpFor}), and the fleet's that join later too ({@link
 *   ClaudeSession.#configuredMcp}).
 *
 * The claude.ai connectors and Claude in Chrome come from neither source, so
 * they are held off apart: {@link startingSetSettings} and {@link
 * sessionExtraArgs}.
 */
const startingSetOptions = (set: StartingSet | undefined) =>
  set ? { skills: [...set.skills], strictMcpConfig: true } : {};

/**
 * The flag settings a session with a starting set launches with besides:
 * no claude.ai connectors, which no set names (a set names fleet servers).
 * `strictMcpConfig` names the config sources it ignores, and the
 * connectors are none of them: they are fetched from the account. Their
 * own switch is `disableClaudeAiConnectors`, "claude.ai MCP cloud
 * connectors are not auto-fetched or connected" (sdk.d.ts 0.3.321), as a
 * fenced session's ({@link FENCE_SETTINGS}).
 */
const startingSetSettings = (set: StartingSet | undefined) =>
  set ? FENCE_SETTINGS : {};

/**
 * The SDK hooks a session's compaction runs: its open items, word for word,
 * after each compaction whoever asked for it (hub open-items.ts),
 * "SessionStart hooks that match the `compact` source: Claude Code runs
 * them and adds their output to the compacted context"
 * (code.claude.com/docs/en/context-window). A clean session is given none
 * of CawCo's words.
 */
const compactionHooks = (
  clean: boolean,
  openItems: () => Promise<SyncHookJSONOutput>
) =>
  clean
    ? {}
    : {
        SessionStart: [
          {
            matcher: "compact",
            timeout: OPEN_ITEMS_HOOK_TIMEOUT_S,
            hooks: [openItems],
          },
        ],
      };

/**
 * Every session's environment, set last, over the caller's:
 *
 * - No question about whose conversation it is: a session goes on under
 *   another account when CawCo moves it there. "Changed `claude -p` to stop
 *   before continuing another account's or API key's session (rolling out).
 *   `--allow-account-switch` or `CLAUDE_CODE_DISABLE_ACCOUNT_DIALOG=1` lets
 *   it continue" (Claude Code 2.1.341). The variable, as a CLI older than
 *   that refuses the flag.
 * - No auto memory, so a project's memory is its rules file alone
 *   (AGENTS.md, which CawCo loads at launch). The env var outranks every
 *   settings layer ("Set to `1` to disable auto memory. Set to `0` to force
 *   auto memory on even when `--bare` mode or `autoMemoryEnabled: false`
 *   would otherwise disable it", code.claude.com/docs/en/env-vars).
 * - No scheduler: a wake a session sets for itself is CawCo's, a wait on a
 *   step of its plan (hub step-waits.ts). "Set to `1` to disable
 *   session-scoped scheduled tasks. The `/loop` skill and `CronCreate`
 *   become unavailable and any already-scheduled tasks stop firing"
 *   (code.claude.com/docs/en/env-vars), so a job an earlier session left in
 *   a folder's `.claude/scheduled_tasks.json` fires in none of CawCo's.
 *   It leaves `ScheduleWakeup` listed (CLI 2.1.341, measured 2026-12-10), so
 *   the three schedule tools are denied by name as well (core
 *   delegate-types.ts `SCHEDULES_DENIED`).
 */
const SESSION_ENV = {
  CLAUDE_CODE_DISABLE_ACCOUNT_DIALOG: "1",
  CLAUDE_CODE_DISABLE_AUTO_MEMORY: "1",
  CLAUDE_CODE_DISABLE_CRON: "1",
} as const;

/**
 * A clean session's environment besides {@link SESSION_ENV}: no CLAUDE.md
 * from anywhere, an added directory's included
 * (`fI(){return Boolean(i.CLAUDE_CODE_DISABLE_CLAUDE_MDS||…)}`, 2.1.319).
 */
const CLEAN_ENV = {
  CLAUDE_CODE_DISABLE_CLAUDE_MDS: "1",
} as const;

/** The `hooks` of flag settings, by event. */
type FlagHooks = NonNullable<Settings["hooks"]>;
/** One matcher's entry of a `hooks` event, as flag settings hold it. */
type FlagHookEntry = FlagHooks[string][number];

/**
 * A project's hooks as flag settings hold them, by event: each copy placed
 * at the session's place (fleet-place-set.ts `placeSetAt`), its own entry
 * under its matcher, in the order the set holds them.
 *
 * Written so no entry reads as the boundary's when an agent adopts the CLI
 * (boundary/launched-hook.ts `launchedHook`, which takes the first `"matcher":…,"hooks":
 * [{"type":"command","command":…` on the boundary's matchers for its hook,
 * and stops a CLI whose hook it cannot read): a matcher of every tool is
 * left out, as Claude Code reads an absent one ("If you omit the matcher or
 * use `"*"`, the group activates on every occurrence of the event",
 * code.claude.com/docs/en/hooks), and each handler's `type` comes after its
 * other fields.
 *
 * In a workspace session (`walls`) each command or HTTP hook that may change
 * a call runs behind CawCo's guard (fleet-hook-guard.ts), which has the
 * workspace judge the call as changed. An MCP
 * tool hook, whose reply only Claude Code reads, runs as the owner approved
 * it, its rewrite kept (core `hookWorkspaceNote`).
 */
/** `handler` as flag settings hold it: each of its fields, then its `type`. */
const typeLast = (
  handler: ClaudeHookHandler
): FlagHookEntry["hooks"][number] => {
  switch (handler.type) {
    case "command": {
      const { type, ...fields } = handler;
      return { ...fields, type };
    }
    case "mcp_tool": {
      const { type, ...fields } = handler;
      return { ...fields, type };
    }
    case "prompt": {
      const { type, ...fields } = handler;
      return { ...fields, type };
    }
    case "agent": {
      const { type, ...fields } = handler;
      return { ...fields, type };
    }
    default:
      return unhandled("handler", handler);
  }
};

const placedHookEntries = (
  hooks: readonly SetHook[],
  walls: HookWalls | undefined
): FlagHooks => {
  const byEvent: FlagHooks = {};
  for (const hook of hooks) {
    const handler = typeLast(guardedHandler(hook.handler, hook, walls));
    const matcher = hook.matcher?.trim();
    byEvent[hook.event] = [
      ...(byEvent[hook.event] ?? []),
      matcher && matcher !== "*"
        ? { matcher, hooks: [handler] }
        : { hooks: [handler] },
    ];
  }
  return byEvent;
};

/** The fleet's and the project's `permissions` with the tools the fleet denies (`denied`) and a workspace's own limits on what its CLI reads (`reads`) over them; none for a session with none. */
const sessionPermissions = (
  reads: ClaudeReads | undefined,
  denied: readonly string[],
  fleet: unknown
): Record<string, unknown> | undefined => {
  const asked = isRecord(fleet) ? fleet : undefined;
  if (!reads && denied.length === 0) {
    return asked;
  }
  return {
    ...asked,
    ...reads,
    ...(reads
      ? {
          workingDirectoriesExclude: [
            ...(Array.isArray(asked?.workingDirectoriesExclude)
              ? asked.workingDirectoriesExclude
              : []),
            ...reads.workingDirectoriesExclude,
          ],
        }
      : {}),
    deny: [
      ...(Array.isArray(asked?.deny) ? asked.deny : []),
      ...denied,
      ...(reads?.deny ?? []),
    ],
  };
};

/** What the fleet and a folder's project have a session follow as it runs ({@link sessionRules}). */
interface SessionRules {
  /** The tools the fleet denies every session (denied-tools.ts `fleetDeniedTools`). */
  readonly denied: readonly string[];
  readonly hooks: readonly SetHook[];
  /** The person's own hooks, which its plugin gives a workspace session with CawCo's (claude-hooks-lock.ts `personHooks`); none for any other, which reads them itself. */
  readonly person: PluginHooks;
  /** Its repository's own, which its plugin gives a workspace session (claude-repository-hooks.ts); none for any other, which reads its folder's itself. */
  readonly repository: RepositoryHooks;
  /** Their Claude Code settings, joined (claude-rows.ts `joinedRows`), with what the session's own start asks of the sandbox. */
  readonly settings: Record<string, unknown>;
  /** What became of the plugins of a workspace session whose hooks may change a call (claude-plugin-hooks.ts). */
  readonly swap: PluginSwap;
  /** The keys among them Claude Code doesn't document, by path. */
  readonly unknown: readonly string[];
}

/**
 * What a session is launched in: a workspace's boundary and the lock on its
 * hooks (claude-hooks-lock.ts), or neither. The one place a launch takes its
 * boundary from, so each launched in one has the lock.
 */
type Walls =
  | {
      readonly boundary: LockedSession["boundary"];
      readonly lock: HooksLock;
    }
  | { readonly boundary?: undefined; readonly lock?: undefined };

/** {@link SessionRules} as a session is launched under them. */
interface LaunchRules extends SessionRules {
  readonly walls: Walls;
}

/**
 * How long Claude Code waits, in seconds, to be heard on what a call ran
 * with: the call's result waits with it, and goes on without an answer (read
 * on 2.1.329 and 2.1.345: at the timeout, and at once as a host connects
 * again).
 */
// @limit measured: the hook answers in milliseconds, and only an agent that is away lets it run out
const RAN_HOOK_TIMEOUT_S = 5;

/** The events whose hook decides whether what raised them goes ahead. */
const DECIDING: ReadonlySet<string> = new Set<HookEvent>([
  "PermissionRequest",
  "PreToolUse",
  "UserPromptSubmit",
]);

/**
 * `hooks` as a session in `cwd` runs them: one that asks an MCP server the
 * hub can't open, where this machine has no copy that answers, refuses what
 * it would have judged (Claude Code's `onFailure`: "an `mcp_tool` hook's
 * server isn't connected", code.claude.com/docs/en/hooks). Not one that says
 * itself what its failure does, nor one whose server is only down.
 */
const hooksOverUnopened = async (
  hooks: readonly SetHook[],
  cwd: string
): Promise<readonly SetHook[]> => {
  const unopened = await serversUnopened();
  if (unopened.length === 0) {
    return hooks;
  }
  const servers = await loadedMcpAt(cwd);
  // One the hub forwards has no copy here: the hub itself is asked for it.
  const answers = (name: string): boolean => {
    const config = servers[name];
    return (
      config !== undefined &&
      !("url" in config && config.url === proxiedFleetMcpUrl(name))
    );
  };
  return hooks.map((hook) => {
    const { event, handler } = hook;
    return handler.type === "mcp_tool" &&
      DECIDING.has(event) &&
      handler.onFailure === undefined &&
      unopened.includes(handler.server) &&
      !answers(handler.server)
      ? { ...hook, handler: { ...handler, onFailure: "block" as const } }
      : hook;
  });
};

/** {@link SessionRules} for a session in `cwd` as they are now. A fenced one takes the fleet's own hooks alone, and a clean one the project's alone. `locked`: it runs in a workspace, on its plugin's hooks. `isStart`: it is starting now. */
const sessionRules = async (
  cwd: string,
  { clean, fence }: { readonly clean: boolean; readonly fence: boolean },
  sandbox: object | undefined,
  locked: LockedSession | undefined,
  isStart: boolean
): Promise<SessionRules> => {
  const set = await readFleetHarnessSet();
  const place = fence ? undefined : await placeSetAt(cwd);
  const hooks = await hooksOverUnopened(
    clean ? Object.values(place?.hooks ?? {}) : hooksAt(set, place),
    cwd
  );
  await placeHookGuard(hooks);
  const rows = await joinedRows(
    fence ? { ...set, config: {} } : set,
    place,
    cwd,
    sandbox
  );
  return {
    denied: await fleetDeniedTools(),
    hooks,
    person: locked && !clean ? await personHooks(locked, rows.settings) : {},
    repository:
      locked && !clean && !fence
        ? await repositoryHooks(locked, rows.settings, isStart)
        : NO_REPOSITORY_HOOKS,
    // A start's own is made next ({@link launchFleet}).
    swap: locked && !isStart ? swapOf(locked.instanceId) : NO_SWAP,
    ...rows,
  };
};

/**
 * What a session's own start asks of Claude Code's sandbox: its caller's
 * `sandbox`, and in bypass mode that the model may run a command outside it
 * (`dangerouslyDisableSandbox`), as the CLI refuses such a call there unasked
 * (`sandboxOverride`). Joined with the rows' as one more, so a row that
 * refuses it has its way.
 */
const ownSandbox = ({
  options,
  permissionMode,
}: SessionSpec): object | undefined =>
  new SessionMode(permissionMode).cli === "bypassPermissions"
    ? { ...options.sandbox, allowUnsandboxedCommands: true }
    : options.sandbox;

/**
 * {@link claudeBoundaryOptions} with {@link SESSION_SETTINGS} in its
 * `settings` over the fleet's and the project's Claude Code settings
 * (`rules`), those over {@link SESSION_DEFAULTS}, their
 * hooks (`placed`) joined to the boundary's, and a fenced session's
 * {@link FENCE_SETTINGS} over them, with what the CLI may read by itself in
 * a workspace (`reads`). The boundary's `PreToolUse` entry comes last of that event's. The
 * order decides no verdict: "When an event fires, Claude Code runs the
 * matching hooks in parallel", and "For `PreToolUse` permission decisions,
 * the most restrictive answer applies" (code.claude.com/docs/en/hooks-guide),
 * so the boundary's deny refuses the call whatever another hook answers.
 * Nor does it order rewrites: "When multiple `PreToolUse` hooks return
 * `updatedInput` …, the last one to finish takes effect" (same page), each
 * hook having been handed the call's original input (anthropics/claude-code#83353).
 *
 * `locked`: it runs in a workspace, where all of its hooks are its plugin's
 * (`hooks`; claude-hooks-lock.ts), the
 * boundary's first, which tells a CLI's hook when an agent takes it back
 * (boundary/launched-hook.ts `launchedHook`), and its settings turn that
 * plugin on. `sure` are those it doesn't go on without.
 */
const sessionSettingsOptions = (
  boundary: (Boundary & HookWalls) | undefined,
  fence: boolean,
  rules: SessionRules,
  set: StartingSet | undefined,
  reads: ClaudeReads | undefined,
  locked: boolean
) => {
  const { settings: boundarySettings, ...bounded } = {
    settings: {},
    ...claudeBoundaryOptions(boundary),
  };
  // A boundary's settings carry its `hooks`; no boundary, none.
  const { hooks: own = {}, ...switches }: { hooks?: FlagHooks } =
    boundarySettings;
  const permissions = sessionPermissions(
    reads,
    rules.denied,
    rules.settings.permissions
  );
  const placed = placedHookEntries(rules.hooks, boundary);
  const sure = joinedHooks(locked ? [own, placed] : [placed, own]);
  const inSettings = Object.keys(sure).length > 0 ? { hooks: sure } : {};
  return {
    ...bounded,
    placed,
    hooks: joinedHooks([sure, rules.person, rules.repository.hooks]),
    sure,
    settings: {
      // The fleet's and the folder's project's settings, over CawCo's
      // defaults and under every key CawCo sets itself (claude-rows.ts
      // `joinedRows`).
      ...SESSION_DEFAULTS,
      ...rules.settings,
      ...SESSION_SETTINGS,
      ...switches,
      ...(permissions ? { permissions } : {}),
      ...(locked ? pluginOn(rules.settings, rules.swap) : inSettings),
      ...startingSetSettings(set),
      ...(fence ? FENCE_SETTINGS : {}),
    },
  };
};

/**
 * What a client dials for one MCP server config, as the CLI reports it in
 * `mcpServerStatus` and as `.claude.json` holds it: two that read the same
 * here make the same connection.
 */
const dialed = (config: unknown): string => {
  const c = isRecord(config) ? config : {};
  return JSON.stringify(
    c.url === undefined
      ? { command: c.command, args: c.args ?? [], env: c.env ?? {} }
      : { type: c.type, url: c.url, headers: c.headers ?? {} }
  );
};

const outcomeLine = ({ name, kind, status, tools, error }: FleetMcpTaken) =>
  `${name} ${kind}: ${status}${tools === undefined ? "" : ` (${tools} tools)`}${error ? ` — ${error}` : ""}`;

/**
 * How a session takes fleet MCP changes (`ClaudeSession.#takeFleetMcp`).
 * `setMcpServers` governs only the servers it has been sent (CLI 2.1.302: a
 * server the launch or a config file gave stays whatever a call leaves out;
 * one a call named is replaced by the next call that names it, and dropped
 * by the next that leaves it out), so the plan tells the fleet servers this
 * session named in it (`owned`: every one since it started) from any it
 * holds otherwise, as a session started before the fleet's servers left the
 * config files does:
 * - `dynamic`, the whole set `setMcpServers` is to hold, each as the fleet
 *   has it: the owned servers the fleet still names, a server the session
 *   lacks, and one held otherwise whose dialled config changed;
 * - `leaving`, servers held otherwise the fleet no longer names, with the
 *   config the session holds: named once in `setMcpServers`, then left out;
 * - `redial`, servers kept on the config they have, dialled again;
 * - `kept`, servers left as they are, with why.
 */
const planFleetMcp = (
  changes: readonly FleetMcpChange[],
  configured: Record<string, McpServerConfig>,
  before: readonly McpServerStatus[],
  launch: ReadonlySet<string>,
  owned: ReadonlySet<string>
) => {
  const held = new Map(before.map((server) => [server.name, server]));
  const dynamic = new Map<string, McpServerConfig>(
    before.flatMap((server) =>
      owned.has(server.name) && configured[server.name]
        ? [[server.name, configured[server.name]] as const]
        : []
    )
  );
  const leaving: Record<string, McpServerConfig> = {};
  const redial = new Set<string>();
  const kept = new Map<string, string>();
  for (const { name, kind } of changes) {
    const step: FleetMcpStep = launch.has(name)
      ? { do: "keep", why: "launched with this session" }
      : fleetMcpStep(kind, configured[name], held.get(name), owned.has(name));
    if (step.do === "keep") {
      kept.set(name, step.why);
    } else if (step.do === "leave") {
      leaving[name] = step.config;
    } else {
      if (step.do === "set") {
        dynamic.set(name, step.config);
      }
      if (step.redial) {
        redial.add(name);
      }
    }
  }
  return { dynamic, leaving, redial, kept };
};

type FleetMcpStep =
  | { do: "keep"; why: string }
  | { do: "leave"; config: McpServerConfig }
  | { do: "set"; config: McpServerConfig; redial: boolean }
  | { do: "hold"; redial: boolean };

/** What one change asks of one server a session holds (`has`) or lacks, the fleet wanting `wanted`; `owned`: named in `setMcpServers` before. */
const fleetMcpStep = (
  kind: FleetMcpChange["kind"],
  wanted: McpServerConfig | undefined,
  has: McpServerStatus | undefined,
  owned: boolean
): FleetMcpStep => {
  const again =
    kind === "signed-in" ||
    kind === "signed-out" ||
    (has !== undefined && has.status !== "connected");
  if (!wanted) {
    if (!has || owned) {
      // Not here, or `setMcpServers` holds it and drops it with the fleet.
      return { do: "hold", redial: false };
    }
    const held = has.config;
    if (!held) {
      return {
        do: "keep",
        why: "its CLI reports no config to replace it with",
      };
    }
    // An in-process server, or a claude.ai connector: no config
    // `setMcpServers` takes.
    return held.type === "sdk" || held.type === "claudeai-proxy"
      ? {
          do: "keep",
          why:
            held.type === "sdk"
              ? "its CLI holds it as an in-process server"
              : "its CLI holds it as a claude.ai connector",
        }
      : { do: "leave", config: held };
  }
  if (has?.status === "disabled") {
    return { do: "keep", why: "turned off in this session" };
  }
  if (!has || owned) {
    return { do: "set", config: wanted, redial: has !== undefined && again };
  }
  if (kind === "config" || dialed(has.config) !== dialed(wanted)) {
    return { do: "set", config: wanted, redial: false };
  }
  return { do: "hold", redial: again };
};

type SystemPrompt = NonNullable<SdkOptions["systemPrompt"]>;

/**
 * The fleet's memory as one block of a system prompt: its main document,
 * which every session takes (core `fleetMemoryFile`), then its role-scoped
 * documents, each under the path it has in the fleet, as Claude Code itself
 * heads a CLAUDE.md it loads ("Contents of <path> (…)").
 */
const instructionsBlock = (
  memory: string | undefined,
  instructions: readonly SessionInstruction[]
): string =>
  [
    ...(memory?.trim()
      ? [
          `Contents of the fleet's memory (CawCo loads it for every session; the documents it links are under ${fleetMemoriesDir()}):\n\n${memory.trim()}`,
        ]
      : []),
    ...instructions.map(
      ({ path, content }) =>
        `Contents of the fleet's memory document ${path} (CawCo loads it for sessions like this one):\n\n${content.trim()}`
    ),
  ].join("\n\n");

/**
 * The session's system prompt with its scoped memory documents after
 * whatever the caller gave: Claude Code's own prompt with them appended
 * when the caller gave none, or after the caller's own append or prompt.
 */
const withInstructions = (
  given: SystemPrompt | undefined,
  memory: string | undefined,
  instructions: readonly SessionInstruction[]
): SystemPrompt => {
  const block = instructionsBlock(memory, instructions);
  if (given === undefined) {
    return { type: "preset", preset: "claude_code", append: block };
  }
  if (typeof given === "string") {
    return `${given}\n\n${block}`;
  }
  if (Array.isArray(given)) {
    return [...given, block];
  }
  if (given.type === "preset") {
    return {
      ...given,
      append: given.append ? `${given.append}\n\n${block}` : block,
    };
  }
  return {
    ...given,
    prompt: Array.isArray(given.prompt)
      ? [...given.prompt, block]
      : `${given.prompt}\n\n${block}`,
  };
};

/** Each plugin folder a session's CLI loads (fleet.ts `pluginDirsAt`): none for a clean one, which loads no plugin ({@link launchFleet}). */
const sessionPluginDirs = (
  session: SessionSpec,
  cwd: string
): Promise<string[]> =>
  session.clean ? Promise.resolve([]) : pluginDirsAt(cwd);

/** Plugin dirs as the SDK loads them: "Load plugins by providing their local file system paths in your options configuration" (code.claude.com/docs/en/agent-sdk/plugins). */
const localPlugins = (paths: readonly string[]) =>
  paths.length > 0
    ? { plugins: paths.map((path) => ({ type: "local" as const, path })) }
    : {};

/**
 * What a launch carries of the fleet into a session's `query()` options
 * ({@link launchFleet}): its plugins, each loaded from where the sync wrote
 * it and installed nowhere; and its memory and scoped documents
 * (SpawnPayload.instructions), after Claude Code's own prompt: "`{ type:
 * 'preset', preset: 'claude_code', append: '...' }` - Use default prompt
 * with appended instructions" (sdk.d.ts 0.3.296).
 */
const fleetLaunchOptions = (
  given: SystemPrompt | undefined,
  launch: { memory?: string; plugins?: string[] },
  instructions: readonly SessionInstruction[]
) => ({
  ...localPlugins(launch.plugins ?? []),
  ...(instructions.length > 0 || launch.memory?.trim()
    ? { systemPrompt: withInstructions(given, launch.memory, instructions) }
    : {}),
});

/**
 * The fleet's MCP servers a session in `workdir` loads, from the set the
 * machine's fleet sync wrote (fleet-mcp-set.ts; in no file the person's own
 * `claude` reads): the fleet's own and a project's placed copies over them.
 * Every one with a command or a streamable HTTP URL comes through the
 * session's gate on the agent's gateway (`ctx.mcpGate`, mcp-gate.ts): a
 * remote one relayed with its headers, which the gate alone holds; one with
 * a command answered from the server's last listing, its process started
 * at the first call, chrome-devtools through the gate's browser door. Claude Code starts
 * a stdio server with the session and defers only "a remote server with a
 * cached tool list" ("connects on its first tool call",
 * https://code.claude.com/docs/en/agent-sdk/mcp, "Connection timing"), and a
 * workspace session's CLI would start one inside its boundary, where no
 * fleet server reaches its install, its door or the owner's machines. One
 * that waits on the person's sign-in is left out until it lands
 * (fleet-mcp-set.ts `loadedMcpAt`). A project's own `.mcp.json` servers
 * still start with the session. A context with no gate (none the supervisor
 * runs) takes none.
 */
const fleetMcpFor = async (
  ctx: HarnessContext,
  workdir: string,
  set: StartingSet | undefined
): Promise<Record<string, McpServerConfig>> => {
  const all = inStartingSet(await loadedMcpAt(workdir), set);
  return ctx.mcpGate ? throughMcpGate(all, ctx.mcpGate) : {};
};

/**
 * Which fleet servers of `workdir` the hub proxies, by name: read off the
 * machine's set, where such a server is on this machine's path to the proxy.
 * What a session holds names the gate for every server (mcp-gate.ts
 * `gatedEntry`), so its own config does not tell.
 */
const proxiedMcpAt = async (workdir: string): Promise<ReadonlySet<string>> =>
  new Set(
    Object.entries(await loadedMcpAt(workdir)).flatMap(([name, config]) =>
      "url" in config && config.url === proxiedFleetMcpUrl(name) ? [name] : []
    )
  );

/**
 * Whether a heal takes fleet server `name` again for a session that holds it
 * as `has` (`ClaudeSession.#healFleetMcp`). One the hub proxies is, once the
 * proxy lists tools the session has none of; any other, held failed or not
 * at all, is dialled to be read, as it has no list to ask.
 */
const takenAgain = async (
  name: string,
  has: McpServerStatus | undefined,
  proxied: boolean
): Promise<boolean> => {
  if (
    has?.status === "disabled" ||
    has?.status === "pending" ||
    (has?.status === "connected" && (has.tools?.length ?? 0) > 0)
  ) {
    return false;
  }
  return proxied
    ? Boolean(await proxiedToolCount(name))
    : !has || has.status === "failed";
};

/**
 * What a session runs under, read from the spawn the hub sent for it: the
 * caller's options with its account's config dir in their env, its mode,
 * model and effort, the conversation it goes on with, its skills and
 * denials, and how the hub marked it (a fence) with its
 * scoped memory. One reading ({@link sessionSpecOf}) for a launch and for
 * an attach after an agent restart: the hub sends an attach the same spawn
 * it launches the session with (hub server.ts `restore`, its row's fence,
 * mode and denials on it), so a fence, Full Send and every other rule of
 * the session hold across a restart.
 */
interface SessionSpec {
  /** Started clean, with no instruction context ({@link SpawnPayload.clean}). */
  clean: boolean;
  denyTools: string[] | undefined;
  effort: EffortLevel | undefined;
  /** CawCo's MCP server alone, from no source but the launch ({@link SpawnPayload.fence}). */
  fence: boolean;
  /** Its scoped memory documents ({@link SpawnPayload.instructions}). */
  instructions: readonly SessionInstruction[];
  model: string | undefined;
  options: ClaudeCallerOptions;
  permissionMode: OfferedMode | undefined;
  persistSession: boolean | undefined;
  resume: SpawnPayload["resume"];
  skills: string[] | undefined;
  /** The only skills and servers it starts with ({@link SpawnPayload.startingSet}). */
  startingSet: StartingSet | undefined;
}

/** `spec` as the session it starts or takes back runs it, on `account`'s config dir (none: the machine's own). */
const sessionSpecOf = (
  spec: SpawnPayload,
  account: string | undefined
): SessionSpec => {
  const options = claudeCallerOptionsOf(spec.options);
  const clean = spec.clean === true;
  return {
    clean,
    denyTools: spec.denyTools,
    effort: spec.effort,
    fence: spec.fence === true,
    instructions: spec.instructions ?? [],
    model: spec.model,
    options: {
      ...options,
      env: {
        ...options?.env,
        ...(account
          ? accountEnv(account)
          : {
              CLAUDE_CONFIG_DIR: undefined,
              CLAUDE_SECURESTORAGE_CONFIG_DIR: undefined,
            }),
        ...SESSION_ENV,
        ...(clean ? CLEAN_ENV : {}),
      },
    },
    permissionMode: offeredMode(spec.permissionMode, "claude"),
    persistSession: spec.persistSession,
    resume: spec.resume,
    skills: spec.skills,
    startingSet: spec.startingSet,
  };
};

/**
 * What a session takes of the fleet as it launches, every piece of it
 * through its own launch, none through a file the person's own `claude`
 * reads:
 * - `fleet`: the fleet's MCP servers ({@link fleetMcpFor}), apart from the
 *   caller's: `ClaudeSession` sets them through `setMcpServers`. A caller's
 *   server keeps a name it shares with one of the fleet's.
 * - `rules`: what it follows of the fleet's and the project's as it runs,
 *   which its flag settings carry ({@link sessionSettingsOptions}), and in a
 *   workspace its boundary and the lock on its hooks ({@link Walls}).
 * - `memory`: the fleet's main memory (core `fleetMemoryFile`), which its
 *   system prompt carries ({@link withInstructions}).
 * - `plugins`: the fleet's plugins, each a local plugin (fleet.ts
 *   `fleetPluginsAt`).
 *
 * A fenced session takes no fleet server, no project's row and no fleet
 * setting; it takes the fleet's own hooks, memory and plugins, as a session
 * that reads the person's own settings does. A clean session takes no
 * memory, hook or plugin of the fleet's, as it reads no settings file
 * ({@link CLEAN_OPTIONS}).
 */
const launchFleet = async (
  session: SessionSpec,
  ctx: HarnessContext,
  executable: string
): Promise<{
  fleet: Record<string, McpServerConfig>;
  memory?: string;
  plugins: string[];
  rules: LaunchRules;
}> => {
  const fleet = session.fence
    ? {}
    : await fleetMcpFor(ctx, ctx.cwd, session.startingSet);
  const memory = session.clean ? undefined : await readFleetMemory();
  const locked = lockedSession(ctx, session.options.env?.CLAUDE_CONFIG_DIR);
  const rules = await sessionRules(
    ctx.cwd,
    session,
    ownSandbox(session),
    locked,
    true
  );
  const lock = locked && (await hooksLock(locked, rules.settings));
  const own = session.clean ? [] : await fleetPluginsAt(ctx.cwd);
  const { dirs, swap } =
    locked && lock && !session.clean
      ? await guardedPlugins(
          locked,
          {
            env: sessionEnv(session.options.env, ctx),
            executable,
            fleet: rules.settings,
            lock,
          },
          own
        )
      : { dirs: own, swap: NO_SWAP };
  return {
    fleet: Object.fromEntries(
      Object.entries(fleet).filter(
        ([name]) => !session.options.mcpServers?.[name]
      )
    ),
    ...(memory ? { memory } : {}),
    plugins: dirs,
    rules: {
      ...rules,
      swap,
      walls: locked && lock ? { boundary: locked.boundary, lock } : {},
    },
  };
};

/** Refuses a start in a workspace that an administrator's managed settings don't let run on its given hooks (claude-hooks-lock.ts `startRefusal`), in the person's words; none outside one. */
const checkManaged = async (
  ctx: HarnessContext,
  { clean, options }: SessionSpec
): Promise<void> => {
  const refused =
    ctx.boundary &&
    (await startRefusal(
      sessionEnv(options.env, ctx),
      clean ? CLEAN_OPTIONS.settingSources : ["user"]
    ));
  if (refused) {
    throw new Error(refused);
  }
};

/** What session `instanceId`'s hooks run in, within `boundary`. */
const hookWalls = (
  boundary: Boundary,
  instanceId: string
): Boundary & HookWalls => ({ ...boundary, rules: rulingSocket(instanceId) });

/** The session of `ctx` as its lock reads it, on config dir `configDir` (none: the machine's own); none outside a workspace. */
const lockedSession = (
  { boundary, cwd, instanceId, workspace }: HarnessContext,
  configDir: string | undefined
): LockedSession | undefined =>
  boundary && {
    boundary: hookWalls(boundary, instanceId),
    configDir: configDir ?? claudeHome(),
    cwd,
    instanceId,
    ...(workspace ? { workspace } : {}),
  };

/**
 * The settings options a session's `query()` takes ({@link
 * sessionSettingsOptions}), from the `rules` it launches under: those its
 * process may hold for its life (claude-rules.ts `launchPart`), the rest
 * handed to it as it runs ({@link ClaudeSession.#follow}). They go in a file
 * (claude-launch-files.ts), what the launch asks of the sandbox among them
 * ({@link ownSandbox}): "Cannot use both a settings file path and the sandbox
 * option. Include the sandbox configuration in your settings file instead"
 * (sdk.mjs 0.3.337). All of them in that one file: Claude Code takes no
 * second settings beside it at its start ("--initialize-fields=settings
 * cannot be used with --settings", 2.1.329, 2.1.358). Under a `lock`, its
 * hooks go in its `plugin` instead (claude-hooks-lock.ts). An attach starts
 * nothing, and writes no file.
 */
const launchSettings = (
  instanceId: string,
  ctx: HarnessContext,
  reads: ClaudeReads | undefined,
  fence: boolean,
  set: StartingSet | undefined,
  rules: LaunchRules | undefined
) => {
  if (!rules) {
    return {
      launched: undefined,
      plugin: undefined,
      options: {
        ...claudeBoundaryOptions(ctx.boundary),
        sandbox: undefined,
        settings: undefined,
      },
    };
  }
  const { boundary, lock } = rules.walls;
  const {
    hooks,
    placed,
    settings,
    sure: _,
    ...options
  } = sessionSettingsOptions(
    boundary,
    fence,
    rules,
    set,
    reads,
    lock !== undefined
  );
  const launched = launchPart(settings, placed);
  return {
    launched,
    plugin: lock && writeLaunchHooks(instanceId, HOOKS_PLUGIN, hooks),
    options: {
      ...options,
      ...(lock ? { managedSettings: lock } : {}),
      sandbox: undefined,
      settings: writeLaunchSettings(instanceId, launched),
    },
  };
};

/**
 * What a session launched in `cwd` on `model` (none: Claude Code's default)
 * is started with that decides its `/` menu: its flag settings, the fleet's
 * and the folder's project's Claude Code settings (claude-rows.ts `joinedRows`)
 * over {@link SESSION_DEFAULTS} and under CawCo's own ({@link
 * SESSION_SETTINGS}), as {@link
 * sessionSettingsOptions} merges them; its CLI flags ({@link
 * sessionExtraArgs}); the fleet's root and plugins, whose skills and
 * commands join the menu ({@link sessionDirectories}, {@link launchFleet});
 * and its model, which says the efforts `/effort` takes. Its boundary and
 * its placed hooks are left out: they decide what a command may do, not
 * which commands it has.
 */
const folderLaunch = async (cwd: string, model: string | undefined) => {
  const set = await readFleetHarnessSet();
  const plugins = await fleetPluginsAt(cwd);
  return {
    settings: {
      ...SESSION_DEFAULTS,
      ...(await joinedRows(set, await placeSetAt(cwd), cwd, undefined))
        .settings,
      ...SESSION_SETTINGS,
    },
    extraArgs: sessionExtraArgs(undefined, false, undefined),
    ...sessionDirectories(undefined, false),
    ...localPlugins(plugins),
    ...(model ? { model } : {}),
  };
};

/**
 * The MCP servers a session launches with: the caller's (those its starting
 * set names, when it has one) and CawCo's, or CawCo's alone for a fenced
 * session.
 */
const sessionMcpServers = (
  instanceId: string,
  ctx: HarnessContext,
  options: ClaudeCallerOptions,
  fence: boolean,
  set: StartingSet | undefined
): Record<string, McpServerConfig> => ({
  ...(fence ? {} : inStartingSet(options.mcpServers ?? {}, set)),
  [MCP_SERVER_NAME]: delegationMcp(instanceId, ctx.sessionCredential),
});

/** The MCP server Claude in Chrome's tools come from (`mcp__claude-in-chrome__*`). */
const CLAUDE_IN_CHROME = "claude-in-chrome";

/**
 * The CLI flags a session launches with besides the SDK's own.
 *
 * Claude in Chrome is on by default for every cawco session. The CLI resolves
 * it in `shouldEnableClaudeInChrome`, in this order: OAuth scope ->
 * `--chrome`/`--no-chrome` -> `CLAUDE_CODE_ENABLE_CFC` -> `if
 * (!isInteractive()) return false` -> `~/.claude.json`'s
 * `claudeInChromeDefaultEnabled`. Every cawco session is non-interactive
 * stream-json, so it always trips the interactive gate and never reads the
 * config key — setting `claudeInChromeDefaultEnabled: true` cannot work here
 * at any value. `--chrome` short-circuits above that gate. A spec that names
 * `chrome` or `no-chrome` itself still wins.
 *
 * A fenced session launches with `--no-chrome` and no caller's flags: on
 * `--chrome` the browser's MCP server joins the launch's own
 * (`le={...le,...w}`, which `--strict-mcp-config` keeps: CLI 2.1.296), and a
 * caller's `mcp-config` would add servers of its own. So does a session
 * whose starting set does not name the browser's server.
 */
const sessionExtraArgs = (
  options: ClaudeCallerOptions | undefined,
  fence: boolean,
  set: StartingSet | undefined
): Record<string, string | null> => {
  if (fence || (set && !set.servers.includes(CLAUDE_IN_CHROME))) {
    return { "no-chrome": null };
  }
  const callerArgs = options?.extraArgs ?? {};
  return {
    ...("no-chrome" in callerArgs ? {} : { chrome: null }),
    ...callerArgs,
  };
};

/**
 * The SDK's command line, handed to sessiond. Its MCP servers are not on it:
 * they go in the initialize request (`mcpServersDelivery`), because CawCo's
 * carries the session's bearer and argv is every local user's to read; a
 * command line that would carry that bearer anyway is refused ({@link
 * refuseCredentialOnArgv}). An attach launches nothing. The files a child
 * was launched with go when it ends (claude-launch-files.ts).
 */
const launchUnderSessiond = (
  instanceId: string,
  ctx: HarnessContext,
  sessiond: {
    client: SessiondClient;
    procId: string;
    attach?: BridgeRing["attach"];
  },
  seqs: Map<string, number>,
  /** Its settings' file and its hooks' plugin; none at an attach ({@link launchSettings}). */
  files: readonly (string | undefined)[],
  spawnOptions: import("@anthropic-ai/claude-agent-sdk").SpawnOptions,
  /** How the child ended, as sessiond reaped it; told before the SDK says anything of it. */
  exited: (exit: ProcessExit | undefined) => void
): import("@anthropic-ai/claude-agent-sdk").SpawnedProcess => {
  const attachedAt = Date.now();
  if (!sessiond.attach) {
    refuseCredentialOnArgv(spawnOptions.args, ctx.sessionCredential);
  }
  return sessiondBridge(
    sessiond.client,
    sessiond.procId,
    // In a Linux view of its folder, the CLI runs inside it (layer.ts).
    enterSpawn(ctx.workspace, spawnOptions),
    { seqs, attach: sessiond.attach },
    (refusal) => ctx.keeperRefused(refusal),
    (exit) => {
      exited(exit);
      if (sessiond.attach) {
        removeLaunchFilesOf(instanceId, attachedAt);
      }
      for (const file of files) {
        if (file) {
          removeLaunchFile(file);
        }
      }
    }
  );
};

class ClaudeSession implements HarnessSession {
  readonly harness = "claude" as const;
  readonly takesDenials = true;
  sessionId: string | null = null;
  readonly #handle: Query;
  /** The supplied header is ACKable only when this handle launched the child. */
  readonly #launchCredential: string | undefined;
  readonly #input: InputStream;
  /** What the CLI may read by itself, as it was launched with it or last handed it ({@link #handLimits}); not known of one taken back until it is handed it. */
  #limits: ClaudeReads | undefined;
  /** Whether the CLI is gone, told before the SDK says anything of it. */
  readonly #process: { gone: boolean } = { gone: false };
  /** Each send not yet taken in by the CLI, by uuid: done once it is (or withdrawn, or the process ends). */
  readonly #delivery = new Map<string, Deferred.Deferred<void>>();
  readonly #turn: Turn;
  readonly #pump: Promise<void>;
  readonly #ctx: HarnessContext;
  readonly #permissions = new Map<string, OpenPermission>();
  /**
   * Session-start hooks that failed, held until the first prompt of this run
   * is taken up ({@link #hookFailure}).
   */
  readonly #hookFailures: NeutralMessage[] = [];
  /** The workspace boundary hook the CLI runs before each shell tool call; none for an unbounded session. */
  #boundaryHook: LaunchedHook | undefined;
  /** Why the running turn was stopped: its boundary hook failed ({@link #watchBoundary}). */
  #boundaryFailure: string | undefined;
  /** Set once the session was stopped because its boundary hook can no longer run ({@link #hookGone}). */
  #hookRefusal: HeldProcessRefused | undefined;
  /** What a refused session says in its transcript once it was stopped. */
  #sayStopped: (() => void) | undefined;
  /**
   * The MCP gateway port an attached CLI's CawCo slot names, when it is not
   * the one this agent serves on ({@link #verifyHeldCredential}): it reaches
   * none of CawCo's tools until it is relaunched ({@link askRelaunch}).
   */
  #movedFrom: string | undefined;
  /** The transcript tail of a CLI that does not report its hooks in its stream ({@link #watchTranscript}). */
  #transcriptWatch: (() => void) | undefined;
  /** The child's sessiond. */
  readonly #sessiond:
    | { client: SessiondClient; procId: string; attach?: BridgeRing["attach"] }
    | undefined;
  /** The ring seq of each line the SDK was handed that carries a uuid. */
  readonly #seqs = new Map<string, number>();
  /**
   * The background work the CLI is running in this process, by task id:
   * shells, subagents, monitors, workflows. The CLI says the whole set each
   * time it changes (`background_tasks_changed`) and to a host that attaches
   * to it, and nothing at start, when there is none. Each with what a move
   * that ends it tells the session ({@link endedForMove}).
   */
  #background = new Map<string, { description: string; type: string }>();
  /** When this daemon first heard of each of {@link #background}'s tasks, by task id. */
  #backgroundSince = new Map<string, number>();
  /** Claude Code sets its own pid for every shell it starts and for no MCP server (2.1.345, read off each one's environment). */
  readonly shellMark = "CLAUDE_PID";
  /**
   * The calls its turn runs now: what decides whether a send reaches the turn
   * at once ({@link #waitsForCalls}), what a refusal names ({@link
   * #sayRefused}), and the commands cut with its process ({@link
   * #cutCommands}).
   */
  readonly #running: RunningCalls;
  /** Why Claude Code refused a call unasked, in its words, by `tool_use` id, until the call's result ({@link #sayRefused}). */
  readonly #refusedFor = new Map<string, string>();
  /** Why CawCo refused a command by the person's rules, by `tool_use` id, until the call's result ({@link #heldToRules}). */
  readonly #ruledOut = new Map<string, string>();
  /** The words the person is asked in about a call as a hook changed it, by its `tool_use` id, until its result. */
  readonly #changedAsks = new Map<string, string>();
  /**
   * The MCP tools the session's last status read listed, by the name a call
   * asks with, each with whether it says it may destroy something
   * ({@link mcpToolsOf}): what an ask of one is drawn with. Read as the
   * session starts, as each turn ends, and with every other status read
   * ({@link #mcpStatus}); an ask never waits on it.
   */
  #mcpTools: ReadonlyMap<string, boolean> = new Map();
  /** Whether its repository's default branch has moved since its hooks were read. */
  #branchMoved = false;
  /** Whether its rulings are served, or can't be ({@link #serveRulings}). */
  readonly #rulings: Promise<void> | undefined;
  /** Where the CLI keeps its temp files ({@link tempRootOf}). */
  readonly #tempRoot: string;
  /**
   * The sends the CLI has been handed and has not started, by uuid: from
   * {@link send} (or a `queued` lifecycle an attach replays) until its
   * `started`, `cancelled` or `completed` lifecycle, a withdrawal, or a
   * refused write. The CLI holds them in a queue of its own, which a turn's
   * `result` does not empty: a send handed in the last moments of a turn is
   * started as the next turn after that `result`. Stopping the process before
   * then loses it ({@link holding}).
   */
  readonly #unread = new Set<string>();
  /** The person's messages among them that wait for the running calls' end, whole, by the id the CLI has each under; `send` is the message's own ({@link #handAgain}). */
  readonly #unreadWords = new Map<
    string,
    { message: SDKUserMessage; send: string }
  >();
  /** The id the CLI has a send under, where it was handed again under another ({@link #handAgain}). */
  readonly #sentAs = new Map<string, string>();
  /** One taking back at a time: the hub's ({@link CONTROL_WITHDRAW_SEND}) and {@link #handAgain}'s. */
  readonly #handing = makeLock();
  /**
   * Quiet notes handed to the CLI (core `isQuietNote`) and a launch's
   * skills, whole, until their empty result, which is no turn's end and
   * names its note (`user_message_uuid`): the CLI's word that it is stored.
   * Named, because a send can follow before it comes. One completed with no
   * such result met a turn the CLI had started itself and was dropped at its
   * next tool call (measured, agent SDK 0.3.337): it goes again, under an
   * id of its own, as the CLI passes over a uuid it had before. `send` is
   * the note's own uuid, which it is said read by.
   */
  readonly #notes = new Map<
    string,
    { message: SDKUserMessage; send: string }
  >();
  /** A launch's skills, until its first message goes ({@link #loadSkills}). */
  #launchSkills: readonly string[] = [];
  /**
   * The skills the CLI lists, which a send may name ({@link #marked}): the
   * last `system/init`'s `skills`, as its turns start. Undefined before its
   * first turn.
   */
  #skills: ReadonlySet<string> | undefined;
  /**
   * The skills a send may name before the CLI's first turn: the commands its
   * initialize answered that are neither its own nor an MCP server's prompt
   * ({@link #readAccount}).
   */
  #initialized: ReadonlySet<string> = new Set();
  /** The commands the CLI runs itself, as its initialize answered them ({@link #readAccount}). */
  #builtins: ReadonlySet<string> = new Set();
  /**
   * Each skill's SKILL.md the CLI names, by name: those in the model's
   * listing (`getContextUsage`'s `skillFrontmatter`), read as its skills
   * change ({@link #readSkillFiles}). A skill the listing leaves out is
   * looked for beside them ({@link #skillFile}).
   */
  #skillFiles: ReadonlyMap<string, string> = new Map();
  /** Each plugin folder its CLI loads, where a plugin skill's SKILL.md is looked for ({@link #skillFile}). */
  readonly #pluginDirs: readonly string[];
  /** Each skill's file as a send named it ({@link #skillFile}), until the CLI's skills change. */
  readonly #skillFileOf = new Map<string, SkillPlace | undefined>();
  /** Whether the CLI writes this conversation down (`persistSession`). */
  readonly #stored: boolean;
  /** How its CLI ended, as sessiond reaped it ({@link launchUnderSessiond}); undefined while it runs, or when no end was reaped. */
  #exit: ProcessExit | undefined;
  /** For a resumed conversation: why its transcript is not where the CLI reads it, nothing while it is ({@link processEnded}). */
  readonly #missing: (() => Promise<Error | undefined>) | undefined;
  /** The record of the rewind its conversation ended on as it started, which its CLI was told to resume at. */
  readonly #rewound: string | undefined;
  readonly instanceId: string;
  /** When the request under way went out (its `requesting` status), its answer not begun. */
  #requestingAt: number | undefined;
  /** When the turn's last request that the provider served went out ({@link servedRequest}): what its prompt cache lives from. */
  #lastRequestAt: number | undefined;
  /** The model that answered the session's last request of its own (a top-level assistant message). */
  #answeredBy: string | undefined;
  /** Where Claude Code compacts the session on its own, as it last said ({@link #readCompactsAt}); undefined where it doesn't, or has not said yet. */
  #compactsAt: number | undefined;
  /** How many times that was asked: an answer to any but the last is dropped. */
  #compactsAtAsks = 0;
  /** Whether that message was its account's limit refusing the request: said again on the turn's result (`atLimit`). */
  #refusedAtLimit = false;
  /**
   * When the limit that refuses its account resets, epoch ms, as the CLI's
   * last `rate_limit_event` said it (core `observedReading`); undefined once
   * one says the account takes requests again. The CLI says a limit only as
   * it moves, so a later turn the same limit refuses comes with no event.
   */
  #limitResetsAt: number | undefined;
  /** The permission mode: the one it started (or was adopted) with, each `setPermissionMode`, and the CLI's own word. */
  readonly #mode: SessionMode;
  /** The MCP servers it was launched with that are not the fleet's (CawCo's, a caller's): the CLI's own to keep, never changed by a fleet change. */
  readonly #launchMcp: ReadonlySet<string>;
  /**
   * The fleet servers it has named in `setMcpServers`, which the next call
   * drops by leaving them out ({@link planFleetMcp}). None at a spawn: its
   * fleet servers came with the launch. Unknown at an attach, where the
   * agent before may have named any: then every server that is neither
   * CawCo's nor a caller's is taken for one.
   */
  #ownedMcp: Set<string> | undefined;
  /** Launched with CawCo's MCP server alone ({@link SpawnPayload.fence}): it takes no fleet server. */
  readonly #fence: boolean;
  /** The skills and servers it started with ({@link SpawnPayload.startingSet}): it takes no fleet server outside them. */
  readonly #startingSet: StartingSet | undefined;
  /**
   * The rules its CLI still holds that were taken away since it started
   * (claude-rules.ts `keptOf`), as {@link #settle} last read them.
   */
  #keptRules: KeptRules = NONE_KEPT;
  /** One settling of its rules at a time ({@link #settle}). */
  readonly #settling = makeLock();
  /** What its start asks of the sandbox ({@link ownSandbox}). */
  readonly #sandbox: object | undefined;
  /** A process of an agent before this one whose rules are not settled yet: what they let through beyond what it held is said ({@link #sayGained}). */
  #takenBack: boolean;
  /** Started clean ({@link SpawnPayload.clean}). */
  readonly #clean: boolean;
  /** Whether it was started in, or set to, a mode of its own, over its settings' `defaultMode`. */
  #ownMode: boolean;
  readonly #workdir: string;
  /** The config dir its CLI runs in (`CLAUDE_CONFIG_DIR`): its account's, or none for the machine's own. */
  readonly #configDir: string | undefined;
  /** One fleet MCP change taken at a time, in the order they came. */
  readonly #fleetMcp = makeLock();

  constructor(
    instanceId: string,
    ctx: HarnessContext,
    workdir: string,
    /** What it runs under, from its spawn ({@link sessionSpecOf}): the same on a launch and an attach. */
    session: SessionSpec,
    /** What this session is denied for its process's life (denied-tools.ts `ownToolDenials`); none at an attach. */
    ownDenials: readonly string[],
    /**
     * What only a launch has: `missing` says, for a resumed conversation,
     * why its transcript is not on disk, if it is not; `rewound` is the
     * record of the rewind it ends on (claude-rewind.ts); `fleetMcp` is
     * the fleet's servers it takes as it starts, `rules` the fleet's and its
     * folder's project's hooks, settings and denied tools, with a workspace
     * session's lock on its hooks, `memory` the fleet's main memory and
     * `plugins` the fleet's plugins it loads ({@link launchFleet}). An attach starts nothing and
     * passes none of them: its CLI keeps the settings it was launched with.
     * Both pass `pluginDirs`, each plugin folder its CLI loads (fleet.ts
     * `pluginDirsAt`), where its plugin skills are.
     */
    launch: {
      missing?: () => Promise<Error | undefined>;
      rewound?: string;
      fleetMcp?: Record<string, McpServerConfig>;
      rules?: LaunchRules;
      memory?: string;
      plugins?: string[];
      pluginDirs: readonly string[];
    },
    /**
     * The sessiond connection this session's CLI child lives under: `spawn()`
     * and `adopt()` both supply it, and there is no in-process fallback
     * (PLAN.md C7: full cutover, rollback is a revert).
     *
     * `attach` names a child that already exists — one that outlived the
     * agent which started it — and the `Query` attaches to that process
     * instead of spawning one (see {@link sessiondBridge}).
     *
     * `executable` is the `claude` the SDK is handed: the version gate's
     * ({@link claudeToStart}) on a spawn; on an attach, which starts
     * nothing, the one on PATH.
     */
    sessiond: {
      client: SessiondClient;
      procId: string;
      executable: string;
      /** With the calls its turn runs up to where the `Query` reads on. */
      attach?: BridgeRing["attach"] & { readonly running: RunningCalls };
    }
  ) {
    this.instanceId = instanceId;
    this.#ctx = ctx;
    this.#pluginDirs = launch.pluginDirs;
    const { fleetMcp, missing, rewound } = launch;
    const {
      options,
      permissionMode,
      model,
      effort,
      resume,
      persistSession,
      skills,
      denyTools,
      fence,
      clean,
      instructions,
      startingSet,
    } = session;
    // Before the `Query` below exists: an attach replays the asks the previous
    // host left open as soon as it does, and they are decided in this mode.
    this.#mode = new SessionMode(permissionMode);
    this.#ownMode = permissionMode !== undefined;
    const cliMode = this.#mode.cli;
    this.#launchCredential = ctx.sessionCredential;
    const reads =
      ctx.boundary && !sessiond.attach
        ? claudeReads(readPolicy(ctx.boundary.policy))
        : undefined;
    this.#limits = reads;
    const mcpServers = sessionMcpServers(
      instanceId,
      ctx,
      options,
      fence,
      startingSet
    );
    this.#launchMcp = new Set(Object.keys(mcpServers));
    this.#ownedMcp = fleetMcp ? new Set(Object.keys(fleetMcp)) : undefined;
    this.#fence = fence;
    this.#clean = clean;
    this.#startingSet = startingSet;
    this.#sandbox = ownSandbox(session);
    this.#takenBack = sessiond.attach !== undefined;
    this.#workdir = workdir;
    const env: ReturnType<typeof sessionEnv> = {
      ...sessionEnv(options.env, ctx),
      // Where its CLI finds the copies of its plugins (claude-plugin-hooks.ts).
      ...(launch.rules?.swap.root
        ? { CLAUDE_CODE_PLUGIN_CACHE_DIR: launch.rules.swap.root }
        : {}),
    };
    this.#configDir = env.CLAUDE_CONFIG_DIR;
    this.#tempRoot = tempRootOf(env);
    this.#sessiond = sessiond;
    this.#running = sessiond.attach?.running ?? new RunningCalls();
    this.#stored = persistSession !== false;
    this.#missing = missing;
    this.#rewound = rewound;
    const seqs = this.#seqs;
    const input = new InputStream();
    this.#input = input;
    const turn = new Turn();
    this.#turn = turn;
    const extraArgs = sessionExtraArgs(options, fence, startingSet);

    const {
      launched,
      options: launchedOptions,
      plugin,
    } = launchSettings(
      instanceId,
      ctx,
      reads,
      fence,
      startingSet,
      launch.rules
    );
    this.#boundaryHook = workspaceHook(ctx.boundary, plugin, reads);
    const plugins = [...(plugin ? [plugin] : []), ...(launch.plugins ?? [])];
    const ranHooks = [
      {
        timeout: RAN_HOOK_TIMEOUT_S,
        hooks: [async (call: HookInput) => await this.#callRan(call)],
      },
    ];
    const handle = query({
      prompt: input,
      options: {
        forwardSubagentText: true,
        agentProgressSummaries: true,
        ...options,
        pathToClaudeCodeExecutable: sessiond.executable,
        extraArgs,
        mcpServers,
        // Over stdin in the initialize request, off the command line: the
        // SDK's `'argv'` default is deprecated (sdk.d.ts 0.3.326), and argv
        // is every local user's to read. A spawn runs Claude Code at the
        // floor or newer (core tools.ts `CLAUDE_VERSION_FLOOR`), which reads
        // it. An attach launches nothing, and its CLI loads nothing from a
        // repeated initialize; one started by an older Claude Code answers
        // with no `mcp_servers_applied`, which the SDK ends the session for,
        // so an attach sends its servers nowhere: `'argv'` on a command line
        // that is never run.
        mcpServersDelivery: sessiond.attach ? "argv" : "initialize",
        // Set after the caller's options so none of them undoes it.
        ...isolation(fence, clean, startingSet, ctx.othersFolder === true),
        hooks: {
          ...compactionHooks(
            clean,
            async () => await this.#openItemsAfterCompaction()
          ),
          PreToolUse: [
            {
              matcher: BASH_RULED.join("|"),
              timeout: RULES_HOOK_TIMEOUT_S,
              hooks: [async (call) => await this.#heldToRules(call)],
            },
          ],
          PostToolUse: ranHooks,
          PostToolUseFailure: ranHooks,
        },
        // What this session is denied for its process's life: the harness's
        // own list, plan mode, subagents and question tool (denied-tools.ts
        // `ownToolDenials`), its delegate type's denials and any the caller
        // itself carried, each only ever adding to the others. The tools the
        // fleet denies are among its settings' rules, which change as it
        // runs ({@link sessionPermissions}).
        disallowedTools: [
          ...new Set([
            ...(options.disallowedTools ?? []),
            ...ownDenials,
            ...(denyTools ?? []),
          ]),
        ],
        // CawCo's own tools that only reach the person or read, run in every
        // mode as the CLI's own question tool and reads do (core
        // `PERSON_AND_READ_TOOLS`): a denial above still wins over these.
        allowedTools: PERSON_AND_READ_TOOLS.map(
          (tool) => `mcp__${MCP_SERVER_NAME}__${tool}`
        ),
        // A fork and a rewind are written before the launch
        // ({@link ClaudeHarness.spawn}): each is a conversation to resume,
        // one that ends on a rewind at that rewind's own record, which a CLI
        // that doesn't read it refuses.
        ...(resume ? { resume: resume.sessionKey } : {}),
        ...(rewound ? { resumeSessionAt: rewound } : {}),
        ...(persistSession === false ? { persistSession: false } : {}),
        ...(cliMode ? { permissionMode: cliMode } : {}),
        ...(model && { model }),
        ...fleetLaunchOptions(
          options.systemPrompt,
          { ...launch, plugins },
          instructions
        ),
        env,
        // Left out entirely when nobody chose: the SDK's own default is the
        // model's, and writing a level here would put cawco's guess in its
        // place on every model whose scale we cannot see.
        ...(effort && { effort }),
        // Enables switching into bypass through the mode picker; does not
        // select it. As root the CLI takes it under IS_SANDBOX ({@link
        // CLAUDE_ROOT_SANDBOX}).
        allowDangerouslySkipPermissions: true,
        cwd: workdir,
        includePartialMessages: true,
        // What a hook changes of a call is read off its answer.
        includeHookEvents: true,
        // A work item's session runs every shell command inside its
        // workspace's boundary, through its shell prefix (`sessionEnv`); the
        // hook the CLI itself runs judges every other call's paths.
        ...launchedOptions,
        ...sessionDirectories(ctx.boundary, clean),
        // THE SEAM (design §4.1). The SDK builds the CLI's command line and
        // hands it here instead of spawning it; we forward it to sessiond and
        // hand back a `SpawnedProcess` over the socket. Nothing downstream —
        // `canUseTool` parking, `InputStream`, the queue frames, the cawco
        // MCP server on the control channel — can tell the difference, which
        // is exactly the contract this option exists to provide. What changes
        // is custody: the child is sessiond's, and it outlives this agent.
        //
        // Placed AFTER the caller's `options` spread on purpose: a spawn
        // payload may not opt out of it. There is no flag and no in-process
        // fallback (PLAN.md C7). Its MCP servers go in a file, not on argv
        // ({@link launchUnderSessiond}).
        spawnClaudeCodeProcess: (
          spawnOptions: import("@anthropic-ai/claude-agent-sdk").SpawnOptions
        ) =>
          launchUnderSessiond(
            instanceId,
            ctx,
            sessiond,
            seqs,
            [launchedOptions.settings, plugin],
            spawnOptions,
            (exit) => this.#reaped(exit)
          ),
        canUseTool: (toolName, toolInput, asked) =>
          // The promise edge of the ask: answered here, by the person while
          // they are on this chat, or by the hub's refusal saying where it
          // waits once they are not ({@link withdrawPermission}); or withdrawn
          // (its answer then never comes, as the CLI let it go).
          runPromise(
            Effect.callback<PermissionResult>((resolve) => {
              const { requestId, toolUseID, signal } = asked;
              // Its own question tool is off in CawCo (denied at launch,
              // `ownToolDenials`): a process launched before that
              // denial, or a call that reaches here anyway, is refused with
              // the pointer at CawCo's `ask`, and nobody is asked.
              if (QUESTION_TOOLS.includes(toolName)) {
                console.log(
                  `[claude] refused ${toolName}: CawCo's ask is the one question tool`
                );
                resolve(
                  Effect.succeed({
                    behavior: "deny",
                    message: deniedToolWords.questionInstead(
                      toolName,
                      askToolOn(CLAUDE.kind)
                    ),
                  })
                );
                return;
              }
              // Full Send answers here what the CLI still asks in bypass ({@link SessionMode}); plain bypass does not.
              const answered = this.#mode.answersHostSide();
              console.log(askLine(toolName, asked, answered));
              if (answered) {
                resolve(
                  Effect.succeed({
                    behavior: "allow",
                    updatedInput: toolInput,
                  })
                );
                return;
              }
              this.#permissions.set(requestId, {
                resolve: (result) => resolve(Effect.succeed(result)),
                toolName,
                input: toolInput,
              });
              // The CLI withdrew the ask (an interrupt mid-ask): nobody can
              // answer it any more, and the hub hears it was withdrawn.
              signal.addEventListener(
                "abort",
                () => {
                  if (this.#permissions.delete(requestId)) {
                    ctx.permissionResolved?.(requestId, "cancelled");
                  }
                },
                { once: true }
              );
              const changed = this.#changedAsks.get(toolUseID);
              ctx.permission({
                requestId,
                toolName,
                // What the card says of a command is its own description.
                input: changed
                  ? { ...toolInput, description: changed }
                  : toolInput,
                ...claudeOffer(asked, this.#mode.cli, ctx),
                ...(this.#destroys(toolName)
                  ? { destructive: true as const }
                  : {}),
                toolUseId: toolUseID,
              });
            })
          ),
      },
    });

    this.#handle = handle;
    this.#startFleetMcp(fleetMcp);

    // Its skills ride in with its first message ({@link #loadSkills}). A
    // child taken back is told apart by what it was handed ({@link owes}).
    this.#launchSkills = sessiond.attach
      ? []
      : launchedWith(instanceId, skills);

    this.#pump = this.#pumpMessages(ctx, handle, turn);
    if (ctx.boundary) {
      const unhear = onPolicyWritten(ctx.boundary.policy, () =>
        this.#handLimits()
      );
      detach(this.#pump.finally(unhear), "onPolicyWritten");
      const { workspace } = ctx;
      const unheard = onBranchMoved((pool) => {
        if (workspace && recordedPoolSync(workspace) === pool) {
          this.#branchMoved = true;
        }
      });
      detach(this.#pump.finally(unheard), "onBranchMoved");
      this.#rulings = this.#serveRulings();
    }
    if (launched) {
      detach(this.#follow(cliMode, launched), "follow");
    }
    detach(this.#readEffort(), "readEffort");
    detach(this.#mcpStatus(), "mcpStatus");
    detach(this.#readCompactsAt(), "readCompactsAt");
    detach(this.#readAccount(), "readAccount");
  }

  /**
   * The Claude Code version this session's process runs, as its own
   * initialize reply says it (`claude_code_version`, the same on a spawn and
   * an attach: the CLI answers a repeated initialize itself). `null`: the
   * reply carries no version, so the CLI predates the field
   * ({@link INITIALIZE_SAYS_VERSION_FROM}). Undefined until it has answered.
   */
  #runs: string | null | undefined;

  async outdated(): Promise<{ uuid: string; words: string } | undefined> {
    const runs = this.#runs;
    if (runs === undefined) {
      return;
    }
    const said = await claudeHostVersion();
    const host = said.kind === "answered" ? said.value : undefined;
    if (!host || versionRefusal(said)) {
      return;
    }
    if (runs === host) {
      return keepsAny(this.#keptRules)
        ? {
            uuid: `rules-outdated-${this.instanceId}-${Bun.hash(JSON.stringify(this.#keptRules))}`,
            words: sessionRulesWords.kept(this.#keptRules),
          }
        : undefined;
    }
    return {
      uuid: `cli-outdated-${this.instanceId}-${runs ?? "unreported"}-${host}`,
      words: `This session runs Claude Code ${runs ?? `older than ${INITIALIZE_SAYS_VERSION_FROM}`}, and this machine's is ${host} now. It goes to sleep as soon as nothing it runs would be cut off, and its next message wakes it on ${host}.`,
    };
  }

  /**
   * Says what the session's Claude Code answered at initialize
   * ({@link ACCOUNT_READ}): who its account is, and its plan. Not the
   * models it lists: Claude Code lists them around this session's own model
   * (core `SessionAccountRead`); the account's catalog is a probe's. Its version is
   * kept ({@link #runs}).
   */
  async #readAccount(): Promise<void> {
    try {
      const init = await this.#handle.initializationResult();
      this.#runs = init.claude_code_version ?? null;
      this.#builtins = new Set(
        init.commands
          .filter((command) => command.builtin)
          .map((command) => command.name)
      );
      this.#initialized = new Set(
        init.commands
          .filter(
            (command) => !(command.builtin || command.name.startsWith("mcp__"))
          )
          .map((command) => command.name)
      );
      detach(this.#readSkillFiles(), "readSkillFiles");
      // Its organization's id is its dir's login's, as `auth status` read it:
      // initialize names none (accounts.ts `dirIdentity`).
      const identity = dirIdentity(this.#configDir, identityOf(init.account));
      this.#ctx.frame({
        type: "system",
        subtype: ACCOUNT_READ,
        account: {
          ...(identity ? { identity } : {}),
          ...(init.account.subscriptionType
            ? { subscriptionType: init.account.subscriptionType }
            : {}),
        },
      });
    } catch (error) {
      console.warn(
        `[claude] ${this.instanceId}: initialize read failed: ${String(error)}`
      );
    }
  }

  /**
   * Says the effort the session will send on its next request
   * ({@link EFFORT_READ}), read back from the CLI rather than remembered from
   * a spawn: `get_settings` reports it as `applied.effort`, after env
   * overrides, session state, org caps and model-support downgrades, and null
   * when no effort parameter is sent (measured, SDK 0.3.284: a default Opus
   * 5.5 reads `medium`, Haiku 4.5 `null`; answered before the first turn).
   * `getSettings` is on the `Query` at runtime but missing from its type.
   * A CLI that does not report the field says nothing, so the session reads
   * as not yet known rather than as sending none.
   *
   * Each read is kept until it lands ({@link #kept}): a stop lets
   * them land before it closes the query, which otherwise refuses them
   * ("Query closed before response received"). The interrupted turn's end
   * sets one off in the middle of every stop.
   */
  #readEffort(): Promise<void> {
    return this.#kept(this.#readEffortNow());
  }

  /**
   * Asks Claude Code where it compacts the session on its own, in tokens of
   * context, which its next result says (`compactsAt`): the
   * `autoCompactThreshold` of `get_context_usage`, the figure it enforces,
   * with its organization's ceiling, a window set for the one model and the
   * output it reserves all in it. Asked at a launch and an attach, as each
   * turn starts, as another model answers, and once the fleet's settings
   * are in, so a turn's end waits on nothing. It gives none with
   * auto-compaction off, and on a window of source `auto` gives one it does
   * not hold the session to ({@link SESSION_DEFAULTS}).
   */
  #readCompactsAt(): Promise<void> {
    this.#compactsAtAsks += 1;
    const ask = this.#compactsAtAsks;
    return this.#kept(
      this.#handle.getContextUsage({ detail: "summary" }).then(
        (usage) => {
          if (ask === this.#compactsAtAsks) {
            this.#compactsAt =
              fieldOf(usage, "autocompactSource") === "auto"
                ? undefined
                : usage.autoCompactThreshold;
          }
        },
        (error: unknown) =>
          console.warn(
            `[claude] ${this.instanceId}: where it compacts wasn't read: ${error instanceof Error ? error.message : String(error)}`
          )
      )
    );
  }

  /** `reading`, kept until it lands ({@link #reads}). */
  #kept(reading: Promise<void>): Promise<void> {
    this.#reads.add(reading);
    detach(
      reading.finally(() => this.#reads.delete(reading)),
      "finally"
    );
    return reading;
  }

  /** The reads of the CLI not yet answered, which a stop waits for ({@link #readEffort}, {@link #readCompactsAt}). Each settles: its failure is said, never thrown. */
  readonly #reads = new Set<Promise<void>>();

  /** Who hears each SDK message the CLI sends, as it comes ({@link #whileLive}). */
  readonly #hearers = new Set<() => void>();

  /**
   * `wait` for as long as the CLI shows life (core bounded.ts
   * `readWhileLive`): each SDK message it sends, and each beat its process
   * (as its keeper lists it) or anything it started spends CPU time. An
   * answer the CLI alone gives is waited on by its `own` CPU time: a command
   * it left running says nothing of it. Its stream's end, the CLI gone,
   * answers `unanswered` "dead".
   */
  #whileLive<T>(
    wait: () => Promise<T>,
    life: "own" | "tree" = "tree"
  ): Promise<Bounded<T>> {
    return readWhileLive(async (_signal, alive) => {
      const watching = new AbortController();
      this.#hearers.add(alive);
      try {
        const pid = await this.processId();
        if (pid !== undefined) {
          watchCpu(
            async () => {
              const times = await treeCpuTimes(pid);
              return life === "tree"
                ? times
                : new Map([[pid, times.get(pid) ?? 0]]);
            },
            alive,
            watching.signal
          );
        }
        // The stream's end, however it ended (its own error is the pump's
        // to say): the CLI is gone.
        const gone = this.#pump.then(
          () => Promise.reject(new Gone("the CLI's stream ended")),
          (error: unknown) =>
            Promise.reject(
              new Gone(
                `the CLI's stream ended: ${error instanceof Error ? error.message : String(error)}`
              )
            )
        );
        return await Promise.race([wait(), gone]);
      } finally {
        watching.abort();
        this.#hearers.delete(alive);
      }
    });
  }

  /** The session's MCP servers as Claude Code holds them now, what their tools say of themselves kept ({@link #mcpTools}). */
  async #mcpStatus(): Promise<McpServerStatus[]> {
    const servers = await this.#handle.mcpServerStatus();
    this.#mcpTools = new Map(
      mcpToolsOf(servers).map((tool) => [tool.name, tool.destructive])
    );
    return servers;
  }

  /**
   * Whether `toolName`'s server says it may destroy something, as the last
   * status read listed it. A tool that read did not list (a server that
   * connected since) is read again for the next ask, and this one is asked
   * as though nothing said so: an ask never waits on the read.
   */
  #destroys(toolName: string): boolean {
    const said = this.#mcpTools.get(toolName);
    if (said === undefined && toolName.startsWith("mcp__")) {
      detach(this.#mcpStatus(), "mcpStatus");
    }
    return said === true;
  }

  async #readEffortNow(): Promise<void> {
    try {
      // A function of the `Query` at runtime that its type does not
      // declare: looked up by name, and its answer read as it comes.
      const read = fieldOf(this.#handle, "getSettings");
      if (typeof read !== "function") {
        throw new Error("its Query has no getSettings");
      }
      const settings: unknown = await read.call(this.#handle);
      const applied = fieldOf(settings, "applied");
      const effort = fieldOf(applied, "effort");
      if (!(effort === null || isEffortLevel(effort))) {
        console.warn(
          `[claude] ${this.instanceId}: get_settings reported no applied.effort`
        );
        return;
      }
      this.#ctx.frame({ type: "system", subtype: EFFORT_READ, effort });
    } catch (error) {
      console.warn(
        `[claude] ${this.instanceId}: effort read failed: ${String(error)}`
      );
    }
  }

  // biome-ignore lint/complexity/noExcessiveCognitiveComplexity: the session's whole live-frame pipeline — question dismissal, structured-result folding, busy/failed reporting — one pass per SDK message
  async #pumpMessages(
    ctx: HarnessContext,
    handle: Query,
    turn: Turn
  ): Promise<void> {
    try {
      for await (const message of handle) {
        for (const hear of this.#hearers) {
          hear();
        }
        if (
          message.type === "system" &&
          message.subtype === "status" &&
          message.status === "requesting" &&
          !subagentFrame(message)
        ) {
          this.#requestingAt = Date.now();
        }
        if (servedRequest(message)) {
          this.#lastRequestAt = this.#requestingAt ?? Date.now();
        }
        if (message.type === "assistant" && !message.parent_tool_use_id) {
          if (this.#answeredBy !== message.message.model) {
            // Another model took over within the turn: its window is its own.
            this.#answeredBy = message.message.model;
            detach(this.#readCompactsAt(), "readCompactsAt");
          }
          this.#refusedAtLimit = atProviderLimit({ type: message.error });
        }
        let started = false;
        const lifecycle = commandLifecycleOf(message);
        // A quiet note's own lifecycle and its empty result: stored, read
        // with the next turn, and no turn of its own ({@link #notes}).
        const note = lifecycle && this.#notes.get(lifecycle.command_uuid);
        if (lifecycle && note) {
          console.info(
            `[claude] ${this.instanceId}: note ${lifecycle.command_uuid} ${lifecycle.state}`
          );
          this.#delivered(lifecycle.command_uuid);
          if (lifecycle.state === "cancelled") {
            this.#notes.delete(lifecycle.command_uuid);
          } else if (lifecycle.state === "completed") {
            this.#notes.delete(lifecycle.command_uuid);
            this.#pushNote(
              { ...note.message, uuid: crypto.randomUUID() },
              note.send
            );
          }
          continue;
        }
        const stored =
          message.type === "result" && message.user_message_uuid
            ? this.#notes.get(message.user_message_uuid)
            : undefined;
        if (stored) {
          const { send, message: kept } = stored;
          this.#notes.delete(kept.uuid ?? send);
          ctx.frame({
            type: "system",
            subtype: MESSAGES_READ,
            read: [send],
            ...(kept.uuid && kept.uuid !== send
              ? { storedAs: { [send]: kept.uuid } }
              : {}),
            session_id: message.session_id,
          });
          continue;
        }
        if (lifecycle) {
          const uuid = lifecycle.command_uuid;
          if (lifecycle.state === "queued") {
            // Read at the running call's end, which returns its own result:
            // the call is never moved to the background for it, which the
            // CLI tells the model the person did ("Command was manually
            // backgrounded by user", Claude Code 2.1.309).
            this.#unread.add(uuid);
          } else {
            this.#unread.delete(uuid);
            this.#unreadWords.delete(uuid);
            for (const [send, sentAs] of this.#sentAs) {
              if (sentAs === uuid) {
                this.#sentAs.delete(send);
              }
            }
          }
          if (lifecycle.state === "started") {
            turn.ran();
            started = true;
          }
          this.#delivered(uuid);
        }
        // A turn the CLI starts on its own — a background task's notification,
        // a message it held from the last turn — is a turn all the same: the
        // frames are the evidence, and a send into it waits like any other.
        // A send it starts is one from the moment it is read, before the
        // model's first word: read, it is no longer anything to hand back,
        // and only the turn it opens keeps the process from being stopped.
        if (started || runsTurn(message)) {
          turn.ran();
          if (!turn.busy) {
            // One the CLI opened itself (a wake-up, a background task's
            // notice) is checked as it starts; a send was checked before it
            // went ({@link send}).
            this.#hookGone();
            turn.start();
            ctx.busy(true);
          }
        }
        // The account's limits as Claude Code read them off its own response
        // headers, the only source CawCo has: passed to the hub as the
        // session's account's reading, and never a transcript frame.
        if (message.type === "rate_limit_event") {
          const { exhausted } = observedReading(message.rate_limit_info);
          const resetsAt = Date.parse(exhausted?.resetsAt ?? "");
          this.#limitResetsAt = Number.isNaN(resetsAt) ? undefined : resetsAt;
          ctx.frame({
            type: "system",
            subtype: RATE_LIMIT_READ,
            rate_limit_info: message.rate_limit_info,
          });
          continue;
        }
        if (this.#hookFailure(message)) {
          continue;
        }
        // Why it refuses a call unasked, held for the call's result, which
        // every refusal has and this frame has not ({@link #sayRefused}).
        if (
          message.type === "system" &&
          message.subtype === "permission_denied"
        ) {
          if (message.decision_reason) {
            this.#refusedFor.set(message.tool_use_id, message.decision_reason);
          }
          continue;
        }
        // The CLI's whole list each time, so it replaces what was held.
        // Ambient entries are its own watchers, which run for as long as the
        // process does ("hosts should exclude them from activity
        // indicators", sdk.d.ts).
        if (
          message.type === "system" &&
          message.subtype === "background_tasks_changed"
        ) {
          this.#background = new Map(
            message.tasks
              .filter((task) => !task.ambient)
              .map((task) => [
                task.task_id,
                { description: task.description, type: task.task_type },
              ])
          );
          const now = Date.now();
          this.#backgroundSince = new Map(
            [...this.#background.keys()].map((id) => [
              id,
              this.#backgroundSince.get(id) ?? now,
            ])
          );
        }
        if (showsNote(message)) {
          continue;
        }
        for (const call of this.#running.resultsChanged(message)) {
          this.#sayChanged(call);
        }
        const ended = this.#running.read(message);
        this.#handAgain();
        const seq =
          message.type === "result" && message.uuid
            ? this.#seqs.get(message.uuid)
            : undefined;
        const recovered =
          seq !== undefined &&
          !!this.#sessiond?.attach &&
          seq <= this.#sessiond.attach.head;
        const neutral = toNeutral(message, recovered);
        if (!neutral) {
          continue;
        }
        if (
          neutral.type === "assistant" &&
          !neutral.parent_tool_use_id &&
          this.#refusedAtLimit &&
          this.#limitResetsAt !== undefined
        ) {
          neutral.limitResetsAt = this.#limitResetsAt;
        }
        // The session-start hooks that failed go out as this run's first
        // prompt is taken up: where the CLI stores them, ahead of that
        // prompt's record, and keyed by it as a history read keys them.
        if (
          neutral.type === "system" &&
          neutral.subtype === MESSAGES_READ &&
          this.#hookFailures.length > 0
        ) {
          const [prompt] = neutral.read ?? [];
          for (const [index, failure] of this.#hookFailures
            .splice(0)
            .entries()) {
            ctx.frame({ ...failure, uuid: hookFailureId(prompt, index) });
          }
        }
        if (message.type === "system" && message.subtype === "init") {
          this.sessionId = message.session_id;
          if (!sameNames(this.#skills, message.skills)) {
            this.#skills = new Set(message.skills);
            detach(this.#readSkillFiles(), "readSkillFiles");
          }
          // Each turn starts with one: what moved the point since the last
          // (its model, a settings file, an organization's policy) is in it.
          detach(this.#readCompactsAt(), "readCompactsAt");
          ctx.session(message.session_id);
        }
        // The CLI's own word on its mode, which it changes itself too (plan
        // mode, an "Always allow" that carried a `setMode`). What goes out is
        // CawCo's: `fullSend` while Full Send holds, which is what the hub
        // records and the next spawn or adoption of this session restores.
        if (modeFrame(message) && message.permissionMode !== undefined) {
          this.#mode.observe(message.permissionMode);
          if (neutral.type === "system") {
            neutral.permissionMode = this.#mode.reported;
          }
        }
        // TODO(servedModel wiring): a spawn's own `model` can be an alias
        // ('sonnet') the SDK resolves to a dated id; `neutral.message.model`
        // on this first assistant frame is what really served the turn, and
        // the hub — which already reads the first user message here for
        // `deriveTitleFromFirstMessage` — should read this the same way into
        // an `instances.served_model` column. Left undone: `db/schema.ts`,
        // `db/index.ts` and `server.ts` are mid-edit in another session's
        // working tree and a migration on top of that is unsafe right now.
        if (message.type === "result") {
          if (neutral.type === "result" && this.#lastRequestAt !== undefined) {
            neutral.lastRequestAt = this.#lastRequestAt;
          }
          if (neutral.type === "result" && this.#compactsAt !== undefined) {
            neutral.compactsAt = this.#compactsAt;
          }
          if (
            neutral.type === "result" &&
            neutral.is_error &&
            this.#refusedAtLimit
          ) {
            neutral.atLimit = true;
            if (this.#limitResetsAt !== undefined) {
              neutral.limitResetsAt = this.#limitResetsAt;
            }
          }
          this.#refusedAtLimit = false;
          // What will wake it as the turn ends: the CLI's background tasks
          // (its `background_tasks_changed` list, ambient ones left out).
          if (neutral.type === "result") {
            neutral.wakes = { background: this.#background.size };
          }
          // The turn its boundary hook failed in ends failed, in the hook's
          // words: the hub fails the work item on it and tells the parent.
          if (
            neutral.type === "result" &&
            this.#boundaryFailure !== undefined
          ) {
            neutral.is_error = true;
            neutral.errors = [this.#boundaryFailure];
            // CawCo's own interrupt ended it, on that failure.
            neutral.stop_reason = null;
            this.#boundaryFailure = undefined;
          }
          this.#lastRequestAt = undefined;
          this.#requestingAt = undefined;
          turn.end();
          ctx.busy(false);
          // Cheap, and what catches a `/effort` or `/model` run in the turn,
          // and a server that connected in it.
          detach(this.#readEffort(), "readEffort");
          detach(this.#mcpStatus(), "mcpStatus");
        }
        this.#stamp(message);
        ctx.frame(neutral);
        this.#sayRefused(message, ended);
        // A turn of a CLI whose boundary hook fails open has ended: its
        // boundary is where the hub relaunches it onto the hook that refuses.
        if (message.type === "result") {
          this.askRelaunch();
        }
      }
    } catch (error) {
      ctx.busy(false);
      // One refused has its end said already ({@link #reaped}).
      if (!this.#hookRefusal) {
        await processEnded(
          ctx,
          error,
          this.#exit,
          this.#missing,
          this.#rewound,
          () => this.#cutCommands()
        );
      }
    } finally {
      this.#transcriptWatch?.();
      for (const uuid of [...this.#delivery.keys()]) {
        this.#delivered(uuid);
      }
      // Gone with the process: the supervisor hands back what it never read.
      this.#unread.clear();
      this.#unreadWords.clear();
      ctx.closed?.();
    }
  }

  /**
   * Whether `message` is a hook's frame, which a transcript does not draw: a
   * hook's output is startup noise the CLI never stores. A hook that failed as
   * a session started fresh is the exception — the CLI stores it
   * (`hook_non_blocking_error` ahead of the first prompt, measured 2.1.280;
   * the same hook failing as a session resumes is stored nowhere) — so its
   * failure is held, in the shape a history read gives it
   * (claude-transcript.ts), for the run's first prompt.
   */
  #hookFailure(hook: SDKMessage): boolean {
    if (
      hook.type !== "system" ||
      !(hook.subtype === "hook_started" || hook.subtype === "hook_response")
    ) {
      return false;
    }
    this.#watchBoundary(hook);
    this.#sayKeptCalls(hook);
    const changed = this.#running.readHook(hook);
    const call = changed && this.#running.said(changed);
    if (call) {
      this.#sayChanged(call);
    }
    if (
      hook.subtype === "hook_response" &&
      hook.outcome === "error" &&
      hook.hook_name === "SessionStart:startup"
    ) {
      this.#hookFailures.push({
        type: "system",
        subtype: "hook_response",
        hook_name: hook.hook_name,
        exit_code: hook.exit_code,
        stdout: hook.stdout,
        stderr: hook.stderr,
        ...(hook.session_id ? { session_id: hook.session_id } : {}),
      });
    }
    return true;
  }

  /** A running call, said again as a hook changed it (core `CALL_CHANGED`). */
  #sayChanged(call: NeutralToolUse): void {
    this.#ctx.frame({
      type: "system",
      subtype: CALL_CHANGED,
      call,
      parent_tool_use_id: this.#running.parentOf(call.id) ?? null,
      session_id: this.sessionId ?? "",
    });
  }

  /**
   * What a call ran with, as Claude Code says it once the call has: said on
   * its row where a hook changed it, and handed back for Claude Code to store
   * where it stores that nowhere itself (claude-changed-calls.ts).
   */
  async #callRan(input: HookInput): Promise<SyncHookJSONOutput> {
    const ran =
      input.hook_event_name === "PostToolUse" ||
      input.hook_event_name === "PostToolUseFailure"
        ? this.#running.ran(input.tool_use_id, input.tool_input)
        : undefined;
    if (ran?.isKnown) {
      this.#sayChanged(ran.call);
    }
    return ran && !ran.isStored
      ? { systemMessage: await ranNote(ran.call) }
      : {};
  }

  /**
   * Says each call in `message` that Claude Code refused with nobody asked
   * (core `CALL_REFUSED`), once its result is said. An ask it raises comes
   * to `canUseTool`. What it refuses with no ask: a call a deny rule covers,
   * in Bypass too, a command over a path an `Edit` rule names included; a
   * call Auto mode's check refused, or a removal it leaves to a person,
   * which it asks of no SDK host; and any call in a mode that never asks.
   * `ended`: the calls whose results it holds.
   */
  #sayRefused(message: SDKMessage, ended: EndedCalls): void {
    if (message.type === "result") {
      this.#refusedFor.clear();
      this.#ruledOut.clear();
      this.#changedAsks.clear();
      return;
    }
    if (message.type !== "user") {
      return;
    }
    for (const { id, reasonType } of refusedUnasked(message)) {
      const call = ended.get(id);
      const said = this.#refusedFor.get(id);
      console.log(
        `[claude] refused unasked: ${call?.name ?? id} (${reasonType ?? "no reason type"})${said ? ` — ${said}` : ""}`
      );
      detach(
        this.#whyRefused(reasonType, call?.name, said).then((why) =>
          this.#ctx.frame(refusedCallLine(CLAUDE.words.name, id, call, why))
        ),
        "sayRefused"
      );
    }
    for (const [id, call] of ended) {
      const why = this.#ruledOut.get(id);
      if (why !== undefined) {
        this.#ctx.frame(refusedCallLine(CLAUDE.words.name, id, call, why));
      }
      this.#refusedFor.delete(id);
      this.#ruledOut.delete(id);
    }
  }

  /** Why Claude Code refused a call of `tool`, by the type of its reason, in the person's words. */
  async #whyRefused(
    reasonType: string | undefined,
    tool: string | undefined,
    said: string | undefined
  ): Promise<string> {
    // A command refused for one of its parts says so, whichever rule the part met.
    if (reasonType === "rule" || reasonType === "subcommandResults") {
      return refusedCallWords.byRule(await this.#denyRules(tool));
    }
    if (reasonType === "mode") {
      return refusedCallWords.byMode;
    }
    return this.#mode.cli === "auto"
      ? refusedCallWords.byAuto(said)
      : refusedCallWords.otherwise(said);
  }

  /** The deny rules in force that may cover a call of `tool`, each with where it is set: Claude Code names neither with its refusal. */
  async #denyRules(tool: string | undefined): Promise<DenyRule[]> {
    if (!tool) {
      return [];
    }
    try {
      const listed = await this.#rulesInForce();
      return listed.flatMap(({ behavior, rule, source }) =>
        behavior === "deny" && mayCover(rule, tool)
          ? [{ rule, where: refusedCallWords.claudeSource(source) }]
          : []
      );
    } catch (error) {
      console.warn(
        `[claude] ${this.instanceId}: its permission rules weren't read: ${error instanceof Error ? error.message : String(error)}`
      );
      return [];
    }
  }

  /**
   * The deny and ask rules the session follows now, whichever of its settings
   * they stand in, as Claude Code lists them (`listPermissionRules`, on the
   * `Query` at runtime but missing from its type, as `getSettings` is).
   */
  async #rulesInForce(): Promise<ListedRule[]> {
    const list = fieldOf(this.#handle, "listPermissionRules");
    return typeof list === "function"
      ? rulesInForce(await list.call(this.#handle))
      : [];
  }

  /** The hook's answer to a call (claude-rules-hook.ts), with what it refuses kept for the person's line. */
  async #heldToRules(input: HookInput): Promise<SyncHookJSONOutput> {
    const { output, refused } = await ruledCall(
      input.hook_event_name === "PreToolUse" ? input.tool_input : undefined,
      () => this.#rulesInForce()
    );
    if (refused !== undefined && input.hook_event_name === "PreToolUse") {
      this.#ruledOut.set(input.tool_use_id, refused);
    }
    return output;
  }

  /**
   * Its agent's rulings on the commands its hooks change (claude-rules-hook.ts
   * `serveRulings`), served until its stream ends. With none served, no
   * command a hook changes runs as changed.
   */
  async #serveRulings(): Promise<void> {
    const scope = runSync(Scope.make());
    // The promise edge of the socket's close.
    detach(
      this.#pump.finally(() => runPromise(Scope.close(scope, Exit.void))),
      "serveRulings"
    );
    // The promise edge of the socket's start.
    await runPromise(
      serveRulings(
        this.instanceId,
        () => this.#rulesInForce(),
        (call, words) => this.#changedAsks.set(call, words)
      ).pipe(
        Scope.provide(scope),
        Effect.catch((error) =>
          Effect.logWarning(
            `[claude] ${this.instanceId}: no command a hook changes runs as changed, as its rulings aren't served: ${error._tag === "HookSocketError" ? error.why : error.message}`
          )
        )
      )
    );
  }

  /** The calls the hook refused as this agent took the process back, for the person's line of each. */
  refusedByRules(refused: ReadonlyMap<string, string>): void {
    for (const [id, why] of refused) {
      this.#ruledOut.set(id, why);
    }
  }

  /**
   * Why the person's message, sent into the running turn, waits for the
   * running tool calls' own end rather than reaching the model now; undefined
   * when it goes now ({@link SEND_NOW}). It does only when every call the turn
   * is running is one Claude Code moves aside for it: with anything else
   * running, or the model writing, or an ask open, Claude Code would interrupt
   * the turn instead, which CawCo never asks of it.
   */
  #waitsForCalls(): string | undefined {
    const calls = this.#running.main();
    if (calls.length === 0) {
      return "no tool call is running";
    }
    if (this.#permissions.size > 0) {
      return "an ask is open";
    }
    const tools = calls.map((call) => call.name);
    if (calls.some((call) => !call.began)) {
      return `${tools.join(", ")} has not begun its work`;
    }
    const fixed = tools.filter((name) => !movesAside(name));
    return fixed.length > 0
      ? `${fixed.join(", ")} cannot move aside`
      : undefined;
  }

  /**
   * The person's messages the CLI holds for the running calls' end
   * ({@link #unreadWords}), handed to it again as send-now once every call
   * moves aside for them. A message sent while the model writes, or while an
   * ask is open, is in the CLI's queue as the command after it begins, and the
   * CLI reads that queue only as the command ends, an hour later or never.
   * Looked at as anything changes what {@link #waitsForCalls} answers.
   *
   * All of them are taken back before any goes again, so they arrive together
   * and in their order; one the CLI took up meanwhile is read, and stays. The
   * CLI passes over an id it has had, so each goes under a new one, said at
   * once ({@link MESSAGES_STORED}): the hub's record of it stays the one it
   * was. With the calls ended meanwhile, they wait for the turn's next step.
   */
  #handAgain(): void {
    if (this.#unreadWords.size > 0 && this.#waitsForCalls() === undefined) {
      detach(
        this.#handing.run(() => this.#handWordsAgain()),
        "handAgain"
      );
    }
  }

  async #handWordsAgain(): Promise<void> {
    // Settled while this waited its turn: the calls' end hands them over.
    if (this.#waitsForCalls() !== undefined) {
      return;
    }
    const back: { message: SDKUserMessage; send: string }[] = [];
    for (const [uuid, words] of [...this.#unreadWords]) {
      if ((await this.#withdraw(uuid)) === "withdrawn") {
        back.push(words);
      }
    }
    const waits = this.#waitsForCalls();
    for (const { message, send } of back) {
      const uuid = crypto.randomUUID();
      this.#sentAs.set(send, uuid);
      this.#ctx.frame({
        type: "system",
        subtype: MESSAGES_STORED,
        storedAs: { [send]: uuid },
        session_id: this.sessionId ?? undefined,
      });
      console.info(
        `[claude] ${this.instanceId}: send ${send} handed again as ${uuid}, ${waits ? `for the turn's next step: ${waits}` : "as the running calls move aside for it"}`
      );
      const again = { ...message, uuid, ...(waits ? {} : SEND_NOW) };
      this.#handOver(again, uuid);
      if (waits) {
        this.#unreadWords.set(uuid, { message: again, send });
      }
    }
  }

  /** `message` into the CLI's queue under `uuid`, unread until the CLI says otherwise. */
  #handOver(message: SDKUserMessage, uuid: string): void {
    this.#delivery.set(uuid, Deferred.makeUnsafe<void>());
    this.#unread.add(uuid);
    this.#input.push(message);
  }

  /**
   * The shell commands the process was running as it died, each with the
   * end of what it had printed: read off the CLI's spool of its task's
   * output, which the dead process left ({@link RunningCall.taskId}). A
   * command whose spool is not there printed nothing the hub can show.
   */
  async #cutCommands(): Promise<CutCommand[]> {
    const { sessionId } = this;
    return await Promise.all(
      this.#running.shells().map(async ({ command, taskId }) => ({
        command,
        output:
          taskId && sessionId
            ? await spooledOutput(this.#tempRoot, sessionId, taskId)
            : "",
      }))
    );
  }

  /**
   * The workspace's boundary hook erroring, as the CLI reports it with the
   * hook events its launch turns on, split by exit status.
   * Exit 2 is a refusal: the command did not run, the model is told why, and
   * the turn goes on — a slow hook on a loaded machine, or a live CLI whose
   * hook names a verb the swap to the hook script removed, refuses that call
   * and nothing else. Any other error let the command run outside the
   * boundary (the CLI reports it as non-blocking), and a hook that fails
   * open once does so for every call after it, so the turn is stopped at once
   * and ends failed with the hook's own words ({@link #pumpMessages}). A
   * transcript's `hook_non_blocking_error` ({@link #transcriptHookFailure})
   * is always the second kind. The hook is known by what names it in what
   * was written: the script's first line names it; the shell names what it
   * ran when that is gone.
   */
  #watchBoundary(hook: HookFrame): void {
    const own = this.#boundaryHook;
    if (
      !own ||
      this.#boundaryFailure !== undefined ||
      hook.subtype !== "hook_response" ||
      hook.hook_event !== "PreToolUse" ||
      hook.outcome !== "error" ||
      ![hook.stderr, hook.output].some((said) =>
        own.names.some((name) => said?.includes(name))
      )
    ) {
      return;
    }
    if (hook.exit_code === 2) {
      // The hook's first line names it; the lines after it say why.
      const said = (hook.stderr || hook.output || "")
        .trim()
        .replaceAll("\n", " | ");
      console.info(
        `[claude] ${this.instanceId}: boundary hook refused a call: ${said}`
      );
      return;
    }
    const failure = `boundary hook failed: ${(hook.stderr || hook.output || "").trim()}`;
    // A transcript can say so after its turn has ended: the session then
    // takes no further turn.
    if (!this.#turn.busy) {
      this.#refuse(
        new HeldProcessRefused(
          `${failure}. The session was stopped; resuming it starts it again with a hook that refuses instead.`
        )
      );
      return;
    }
    this.#boundaryFailure = failure;
    console.warn(`[claude] ${this.instanceId}: ${failure}`);
    detach(this.interrupt(), "interrupt");
  }

  /**
   * Whether the session's boundary hook can no longer run, checked as each
   * turn starts. Only a hook in the form before the workspace's script needs
   * anything (it fails open without it): an adopted CLI launched with one
   * whose cawco binary has gone since is stopped before the turn runs a
   * command, and its work item fails with the reason.
   */
  #hookGone(): HeldProcessRefused | undefined {
    if (this.#hookRefusal) {
      return this.#hookRefusal;
    }
    const gone = this.#boundaryHook && hookMissing(this.#boundaryHook);
    if (!gone) {
      return;
    }
    return this.#refuse(
      new HeldProcessRefused(
        `boundary hook failed: ${gone} is gone, and this session's boundary hook runs it, so its commands would run outside the workspace boundary. The session was stopped before its turn; resuming it starts it again with a hook that refuses instead.`
      )
    );
  }

  /**
   * A HELD CHILD THE HUB NO LONGER KNOWS IS STOPPED, AND SAYS SO. Its cawco
   * slot reads `needs-auth`, or the hub answers its credential's ACK 401:
   * the hub refused the credential it was launched with, so none of its
   * CawCo tools reach the hub, and a delegate could no
   * longer report or finish its item, silently. That was the attach's
   * refusal (HeldProcessRefused, the credential gate), and it is the same
   * now when the slot is refused after the attach: the session is stopped,
   * the words go in its transcript ({@link SESSION_STOPPED}) and the agent's
   * log, and its row and work item fail with them ({@link #refuse}).
   */
  #credentialRefused(): void {
    this.#refuse(new HeldProcessRefused(CREDENTIAL_REFUSED_WORDS), () =>
      this.#ctx.frame({
        type: "system",
        subtype: SESSION_STOPPED,
        uuid: `session-stopped-${this.instanceId}-credential`,
        session_id: this.sessionId ?? "",
        content: CREDENTIAL_REFUSED_WORDS,
      })
    );
  }

  /**
   * Stops the session for good because its boundary hook cannot hold, the
   * hub refused its credential ({@link #credentialRefused}) or its CLI
   * refused its rules, and says why once it has ended: its row and work item
   * fail with `refusal` as its keeper reaps it ({@link #reaped}). Every send
   * from here on is refused ({@link #hookGone}).
   */
  #refuse(
    refusal: HeldProcessRefused,
    stopped?: () => void
  ): HeldProcessRefused {
    if (this.#hookRefusal) {
      return this.#hookRefusal;
    }
    this.#hookRefusal = refusal;
    this.#sayStopped = stopped;
    console.warn(`[claude] ${this.instanceId}: ${refusal.message}`);
    const held = this.#sessiond;
    detach(
      this.#cutTurn()
        .then(() => (held ? endProc(held.client, held.procId) : undefined))
        .catch((error: unknown) =>
          console.warn(
            `[claude] ${this.instanceId}: stopping after its refusal: ${String(error)}`
          )
        ),
      "stop"
    );
    return refusal;
  }

  /**
   * Its CLI is gone, told before the SDK says anything of it: a session
   * refused is failed with why now, ahead of its stream's end, which would
   * have it filed at rest.
   */
  #reaped(exit: ProcessExit | undefined): void {
    this.#exit = exit;
    this.#process.gone = true;
    if (this.#hookRefusal) {
      this.#sayStopped?.();
      this.#ctx.refused?.(this.#hookRefusal);
    }
  }

  /** Takes no more turns: what the CLI was not handed yet never reaches it, and waits for no word of it. */
  #takeNoMore(): void {
    for (const uuid of this.#input.close()) {
      this.#delivered(uuid);
      this.#unread.delete(uuid);
    }
  }

  /** Takes no more turns, and has a running one end, asks and all: false for a CLI that did not answer the interrupt. */
  async #cutTurn(): Promise<boolean> {
    this.#takeNoMore();
    for (const held of this.#permissions.values()) {
      held.resolve({ behavior: "deny", message: "session stopped" });
    }
    this.#permissions.clear();
    const cut = await this.#whileLive(async () => {
      // An interrupt can overtake a message on its way in, as a withdrawal
      // can ({@link #withdraw}), and would cut nothing: the message then
      // runs to its end.
      await Promise.all(
        [...this.#delivery.values()].map((delivery) =>
          runPromise(Deferred.await(delivery))
        )
      );
      // biome-ignore lint/suspicious/noEmptyBlockStatements: best effort — the child may already be gone
      await this.#handle.interrupt().catch(() => {});
    }, "own");
    if (cut.kind === "answered") {
      // It runs no turn whose end would come, and holds none it was handed.
      if (!(this.#turn.running || this.#unread.size > 0)) {
        return true;
      }
      // The interrupted turn's end, waited on while the CLI shows life.
      const ended = await this.#whileLive(() => this.#turn.settled());
      if (ended.kind === "answered") {
        return true;
      }
      console.warn(
        `[claude] ${this.instanceId}: its turn did not end ${ended.after} ms after the interrupt (${ended.reason === "dead" ? "the CLI exited" : "the CLI went quiet"}); the stop closes it`
      );
      return true;
    }
    console.warn(
      `[claude] ${this.instanceId}: it did not answer the interrupt for ${cut.after} ms (${cut.reason === "dead" ? "the CLI exited" : "the CLI went quiet"}); the stop closes it`
    );
    return false;
  }

  /**
   * Asks the hub to relaunch the session onto the workspace's hook script
   * ({@link BOUNDARY_RELAUNCH}) when its CLI runs a hook that fails open
   * (`hookFailsOpen`): one that runs what can go missing, or one launched on
   * shell tools alone, which leaves file tools and MCP calls unjudged; or
   * whose hooks an earlier build put in its settings, onto its plugin
   * (`LaunchedHook.plugin`). So is
   * one launched with no limits on what it reads by itself that hold as it
   * runs (`LaunchedHook.reads`), once nothing it runs in the background
   * would be cut off. Else onto this agent's MCP gateway ({@link
   * GATEWAY_RELAUNCH}) when its CawCo slot names another port ({@link
   * #movedFrom}); any relaunch mends all three. Called at the attach when no
   * turn is running, and as each turn ends. The hub does so only while the
   * session is idle; until then the turn-start check and the transcript
   * watch stand in for a hook that can go missing.
   */
  askRelaunch(): void {
    if (this.#hookRefusal) {
      return;
    }
    const hook = this.#boundaryHook;
    if (hook && (hookFailsOpen(hook) || !hook.plugin)) {
      this.#ctx.frame({ type: "system", subtype: BOUNDARY_RELAUNCH });
    } else if (hook && !(hook.reads || this.#background.size)) {
      detach(this.#askWhileStartable(BOUNDARY_RELAUNCH), "askWhileStartable");
    } else if (this.#movedFrom !== undefined) {
      detach(this.#askWhileStartable(GATEWAY_RELAUNCH), "askWhileStartable");
    }
  }

  /** Asks for the relaunch `subtype`, but on a machine whose Claude Code no session starts on ({@link claudeToStart}): there this one goes on as it is, and its next start says why. */
  async #askWhileStartable(
    subtype: typeof BOUNDARY_RELAUNCH | typeof GATEWAY_RELAUNCH
  ): Promise<void> {
    if (!versionRefusal(await claudeHostVersion())) {
      this.#ctx.frame({ type: "system", subtype });
    }
  }

  /**
   * Installed by the supervisor: an attach that met no running turn asks for
   * its relaunch ({@link askRelaunch}), once the CLI has said what it runs
   * in the background: to a host that attaches it says so with its answer to
   * initialize, so ahead of its answer to any read after that.
   */
  attached(): void {
    detach(
      this.#handle
        .initializationResult()
        .then(() => this.#readEffort())
        .then(
          () => {
            if (!this.#turn.busy) {
              this.askRelaunch();
            }
          },
          (error: unknown) =>
            console.warn(
              `[claude] ${this.instanceId}: it ended before it said what it runs: ${error instanceof Error ? error.message : String(error)}`
            )
        ),
      "attached"
    );
  }

  /** An adopted CLI's boundary hook, read off its command line ({@link launchedHook}). */
  boundedBy(hook: LaunchedHook): void {
    this.#boundaryHook = hook;
    this.#handLimits();
    if (!hook.events) {
      detach(
        this.#watchTranscript().catch((error: unknown) =>
          console.warn(
            `[claude] ${this.instanceId}: watching its transcript for boundary hook failures failed: ${String(error)}`
          )
        ),
        "watchTranscript"
      );
    }
  }

  /**
   * For a CLI that does not report its hooks in its stream (launched before
   * cawco asked it to), the boundary hook's failures as its transcript
   * records them: each `hook_non_blocking_error` it appends from here on,
   * which names the hook's command, goes to {@link #watchBoundary}.
   */
  async #watchTranscript(): Promise<void> {
    const file = this.sessionId
      ? await claudeSessionFile(this.sessionId, this.#ctx.cwd)
      : null;
    if (!file) {
      console.warn(
        `[claude] ${this.instanceId}: no transcript found to watch for its boundary hook's failures`
      );
      return;
    }
    this.#transcriptWatch?.();
    this.#transcriptWatch = await tailLines(
      file,
      (line) => {
        if (line.includes("hook_non_blocking_error")) {
          this.#transcriptHookFailure(line);
        }
      },
      (error) =>
        console.warn(
          `[claude] ${this.instanceId}: reading its transcript failed: ${String(error)}`
        )
    );
  }

  /** One transcript line, whose records may be a hook's non-blocking failure. */
  #transcriptHookFailure(line: string): void {
    for (const { attachment } of lineRecords(line)) {
      if (
        isRecord(attachment) &&
        attachment.type === "hook_non_blocking_error"
      ) {
        this.#watchBoundary({
          type: "system",
          subtype: "hook_response",
          hook_event: textOf(attachment.hookEvent),
          outcome: "error",
          stderr: textOf(attachment.stderr),
          output: textOf(attachment.command),
        });
      }
    }
  }

  /**
   * PROVENANCE (design §7): the ring line the frame about to go out came from,
   * which is what the hub's ingest ledger keeps its mark by — and what lets
   * the attach after an agent restart replay exactly the lines the hub never
   * framed. A message is matched to its line by `uuid`; entries up to it are
   * dropped, since the SDK hands messages over in ring order and the ones it
   * swallowed (rate-limit readings) will never be asked for. A frame whose
   * line is unknown — no uuid, or its child's pid not yet listed — goes out
   * unstamped, which the ledger reads as "no mark".
   */
  #stamp(message: SDKMessage): void {
    const uuid = "uuid" in message ? message.uuid : undefined;
    const ring = this.#sessiond;
    const seqs = this.#seqs;
    if (!ring || typeof uuid !== "string") {
      return;
    }
    const seq = seqs.get(uuid);
    if (seq === undefined) {
      return;
    }
    for (const key of seqs.keys()) {
      seqs.delete(key);
      if (key === uuid) {
        break;
      }
    }
    const { epoch } = ring.client;
    const pid = ring.client.procs.find(
      (proc) => proc.procId === ring.procId && proc.alive
    )?.pid;
    if (epoch !== undefined && pid !== undefined) {
      this.#ctx.line?.(procEpoch(epoch, pid), seq);
    }
  }

  /** The CLI's process, as its keeper lists it now: what its commands run under (agent left-running.ts). */
  async processId(): Promise<number | undefined> {
    const ring = this.#sessiond;
    if (!ring) {
      return undefined;
    }
    const listed = await ring.client.list().catch(() => undefined);
    return listed?.procs.find(
      (proc) => proc.procId === ring.procId && proc.alive
    )?.pid;
  }

  /**
   * An attach that met a turn already running: the turn is this session's
   * from here, and busy as it was before the agent went away.
   */
  adoptTurn(): void {
    this.#turn.ran();
    this.#turn.start();
    this.#ctx.busy(true);
  }

  /** The SessionStart hook on `compact`: the session's open items, added to its compacted context (delegation.ts `openItemsAfterCompaction`). */
  async #openItemsAfterCompaction(): Promise<SyncHookJSONOutput> {
    return {
      hookSpecificOutput: {
        hookEventName: "SessionStart",
        additionalContext: await openItemsAfterCompaction(
          "claude",
          this.instanceId,
          sessionCredentialOf(this.instanceId)
        ),
      },
    };
  }

  tables(): Record<string, number> {
    return {
      claudeSeqs: this.#seqs.size,
      claudeDelivery: this.#delivery.size,
      claudePermissions: this.#permissions.size,
    };
  }

  holding(forMove = false): string | undefined {
    const unread = unreadSendsHeld(this.#unread);
    if (unread) {
      return unread;
    }
    if (!this.#stored) {
      return "its conversation is not stored, so nothing could wake it";
    }
    // What a move would lose is held for later, and {@link heldForLater}'s
    // to say.
    if (forMove) {
      return undefined;
    }
    // A background task's completion is what wakes the session for it, and
    // a sleep would end it: a sleep waits for it, as for a running turn.
    return this.#background.size > 0
      ? `${this.#background.size} background task(s) it started are still running`
      : undefined;
  }

  callRunning(): ({ id: string } & RunningCall) | undefined {
    return this.#running.newest();
  }

  heldSince(): number | undefined {
    const starts = [...this.#backgroundSince.values()];
    return starts.length > 0 ? Math.min(...starts) : undefined;
  }

  heldForLater(): RestartHold[] {
    // A background task's completion is what wakes the session for it, and
    // no resume brings the task back ("Background Bash and monitor tasks are
    // never restored on resume", code.claude.com/docs/en/scheduled-tasks).
    // Its completion starts the turn whose end the move then takes.
    return this.#background.size > 0
      ? [{ reason: "command", ids: [...this.#background.keys()] }]
      : [];
  }

  /**
   * Each background shell whose output is a file it prints to itself: the CLI
   * starts it as its own child, in a process group of its own, its stdout
   * `…/tasks/<task id>.output`. Measured on 2.1.345 against a stand-in API:
   * told to end (SIGTERM), the CLI ends each; at its stdin's end it waits
   * for them; ended outright (SIGKILL), they run on, their files filling,
   * and the CLI that resumes the conversation leaves both alone. A Monitor's
   * shell prints into a socket of the CLI and ends with it, and a workflow
   * or a subagent is the CLI's own work: none of them is here.
   */
  async runsOn(pid: number): Promise<RunningCommand[]> {
    const children = (await processLineage()).filter((row) => row.ppid === pid);
    const files = await stdoutFiles(children.map((row) => row.pid));
    return children.flatMap((row) => {
      const output = files.get(row.pid);
      const taskId = output && TASK_OUTPUT.exec(output)?.[1];
      const task = taskId && this.#background.get(taskId);
      if (!(taskId && task)) {
        return [];
      }
      const command = this.#running.commandOfTask(taskId);
      return [
        {
          ...(command === undefined ? {} : { command }),
          description: task.description,
          output,
          pid: row.pid,
          since: row.since,
          started: row.started,
          taskId,
        },
      ];
    });
  }

  /**
   * Each background task `ids` names as its process ends for a move, with the last of
   * its output read through the CLI's `get_task_output` (on the `Query` at
   * runtime, missing from its type); a task whose output it does not keep (a
   * subagent's) goes without. Each read is given {@link TASK_OUTPUT_READ_MS}:
   * the process ends next whatever they answer, and a task whose output was
   * not read in that time says so (`outputUnread`), apart from one that
   * printed nothing.
   */
  async endedForMove(ids: readonly string[]): Promise<MoveEnded> {
    const ending = [...this.#background].filter(([id]) => ids.includes(id));
    const tasks = await Promise.all(
      ending.map(async ([taskId, task]): Promise<EndedTask> => {
        let read: Bounded<TaskOutput>;
        try {
          read = await readWithin(TASK_OUTPUT_READ_MS, () =>
            this.#taskOutput(taskId)
          );
        } catch {
          // The CLI refused the read (it keeps no output for this task), or
          // has no such read.
          return { taskId, ...task };
        }
        switch (read.kind) {
          case "answered":
            return {
              taskId,
              ...task,
              ...(read.value.output ? { output: read.value.output } : {}),
            };
          case "unanswered":
            return { taskId, ...task, outputUnread: { after: read.after } };
          default:
            unhandled("read", read);
        }
      })
    );
    return { tasks };
  }

  send(message: SentMessage, extras: TurnExtras): void {
    // A session whose boundary hook can no longer run takes no turn.
    const refused = this.#hookGone();
    if (refused) {
      this.#ctx.rejected(message.uuid, refused);
      return;
    }
    // The uuid rides on the message: the CLI keeps it as the command's own id
    // and names it in the `command_lifecycle` that says it was consumed.
    // Every send but CawCo's quiet note goes to the CLI as a query, whatever
    // its `shouldQuery`. Into a
    // running turn, the CLI folds it in at the next tool boundary without
    // cutting the tool short; after the model's last word, it opens a turn of
    // its own. A `shouldQuery: false` append does neither once the model has
    // finished: the CLI stores it unread and answers with an empty result
    // (measured, agent SDK 0.3.284: `num_turns 0`, `duration_api_ms 0`), so a
    // hand-off, report or rule reply landing then was never read.
    //
    // CawCo's own quiet note (a take-over's word, a fork's or a plan's note)
    // is exactly that append: the supervisor hands it over at rest, and it is
    // stored now, read with the next turn, and starts none.
    const note = isQuietNote(message);
    this.#handLimits();
    // Into a running turn, the person's words reach the model now when every
    // call it runs moves aside for them ({@link SEND_NOW}); anything else
    // is read at those calls' own end, never by cutting the turn.
    const person = byPerson(message.origin);
    const waits = person
      ? this.#waitsForCalls()
      : "it is not the person's own words";
    const tools = this.#running.main().map((call) => call.name);
    if (!note && tools.length > 0) {
      console.info(
        `[claude] ${this.instanceId}: send ${message.uuid} ${waits ? `waits for the running call's own end: ${waits}` : `reaches the turn now: ${tools.join(", ")} move aside for it`}`
      );
    }
    let outgoing: SDKUserMessage;
    try {
      outgoing = this.#outgoing(message, extras);
    } catch (error) {
      this.#ctx.rejected(
        message.uuid,
        error instanceof Error ? error : new Error(String(error))
      );
      return;
    }
    if (note) {
      this.#delivery.set(message.uuid, Deferred.makeUnsafe<void>());
      this.#pushNote(outgoing, message.uuid);
      return;
    }
    if (person && waits) {
      this.#unreadWords.set(message.uuid, {
        message: outgoing,
        send: message.uuid,
      });
    }
    // Into a running turn the CLI queues it and says `started` when it is
    // read (measured 2.1.280).
    this.#ctx.busy(true);
    this.#turn.start();
    this.#loadSkills(message.uuid);
    this.#handOver(
      waits ? outgoing : { ...outgoing, ...SEND_NOW },
      message.uuid
    );
  }

  /** `message` as the CLI is handed it, whole: its words with the skills they name marked, its pictures and its pasted text. */
  #outgoing(message: SentMessage, extras: TurnExtras): SDKUserMessage {
    return withExtras(
      message,
      {
        ...this.#marked(wireMessage(message), personWords(message)),
        shouldQuery: isQuietNote(message) ? false : undefined,
      },
      extras.attachments,
      claudeImages(extras.images ?? [])
    );
  }

  /**
   * What its workspace lets the CLI read by itself ({@link claudeReads}),
   * handed to it with its other rules ({@link #follow}) when it is not what
   * it has: as its process is taken back, as the policy is written again, and
   * as each message goes, since the folders it names entries of change too. So
   * are the hooks of its repository's default branch, once that has moved
   * (default-branch.ts `onBranchMoved`).
   */
  #handLimits(): void {
    const { boundary } = this.#ctx;
    const launched = this.#boundaryHook?.reads;
    if (!(boundary && launched) || this.#hookRefusal || this.#input.closed) {
      return;
    }
    try {
      const policy = readPolicy(boundary.policy);
      const reads = readsSince(launched, claudeReads(policy), policy);
      if (Bun.deepEquals(reads, this.#limits) && !this.#branchMoved) {
        return;
      }
      this.#branchMoved = false;
      this.#limits = reads;
      detach(this.#follow(), "follow");
    } catch (error) {
      this.#rulesRefused(error);
    }
  }

  /**
   * Its rules as they are now taken by the CLI ({@link #settle}): as it
   * starts, by what it was `launched` with; as its process is taken back; and
   * as any of them changes, asked by the machine after each fleet sync. No
   * message reaches the CLI ahead of them. A CLI that does not take them, or
   * doesn't hold them once it has, is stopped, and what it was sent waits for
   * the session's next start ({@link #refuse}).
   */
  async #follow(
    mode = this.#mode.cli,
    launched?: Readonly<Record<string, unknown>>
  ): Promise<{ applied: string[] }> {
    const release = this.#input.hold();
    try {
      const applied = await this.#settling.run(() =>
        this.#settle(mode, launched)
      );
      release();
      return { applied };
    } catch (error) {
      this.#rulesRefused(error);
      return { applied: [] };
    }
  }

  /**
   * The CLI made to hold the session's rules as a launch now would set them
   * ({@link sessionSettingsOptions}), by what it says it holds
   * (claude-rules.ts): what is new, changed or gone is handed to it, and what
   * its launch settings keep is kept ({@link #keptRules}), each rule that let
   * something through stood against, but in `mode` bypass, where nothing is
   * asked. What it holds is read, never taken for granted: a CLI that lacks
   * anything it was `launched` with, or handed, is refused ({@link
   * RulesLacked}). The CLI's start is waited for as any message's is, however
   * long; from then on its answers are, while it shows life ({@link
   * #whileLive}).
   */
  async #settle(
    mode: SdkMode | undefined,
    launched: Readonly<Record<string, unknown>> = {}
  ): Promise<string[]> {
    await this.#handle.initializationResult();
    await this.#rulings;
    const plugin = this.#boundaryHook?.plugin;
    const rules = await sessionRules(
      this.#workdir,
      { clean: this.#clean, fence: this.#fence },
      this.#sandbox,
      plugin ? lockedSession(this.#ctx, this.#configDir) : undefined,
      false
    );
    const {
      hooks,
      settings: want,
      sure,
    } = sessionSettingsOptions(
      this.#ctx.boundary && hookWalls(this.#ctx.boundary, this.instanceId),
      this.#fence,
      rules,
      this.#startingSet,
      this.#limits,
      plugin !== undefined
    );
    const holds = (
      { flag }: HeldSettings,
      given: Readonly<Record<string, unknown>>
    ): void => {
      const lacked = lackedOf(flag, given, rules.unknown);
      if (lacked.length > 0) {
        throw new RulesLacked({
          message: sessionRulesWords.lacked(
            lacked,
            Object.keys(flag).length === 0
          ),
        });
      }
    };
    const own = {
      hook: this.#ctx.boundary?.hook,
      limits: this.#boundaryHook?.reads?.deny ?? [],
    };
    const against = (
      { flag, theirs }: HeldSettings,
      wanted: Readonly<Record<string, unknown>>
    ) => {
      const kept = keptOf(flag, wanted, own);
      const { additionalDirectories } = isRecord(want.permissions)
        ? want.permissions
        : {};
      return {
        kept,
        stands: withStandIns(
          want,
          mode === "bypassPermissions"
            ? { ask: [], deny: [] }
            : standInsOf(kept, theirs, [
                this.#workdir,
                ...(this.#ctx.boundary ? [this.#ctx.boundary.scratch] : []),
                ...theirs.additionalDirectories,
                ...(Array.isArray(additionalDirectories)
                  ? additionalDirectories
                  : []),
              ])
        ),
      };
    };
    const before = await this.#heldSettings();
    holds(before, launched);
    const refused = plugin && managedRefusal(before.managed);
    if (refused) {
      throw new RulesLacked({
        message: `${refused} ${sessionRulesWords.unreadKept}`,
      });
    }
    const rehooked =
      plugin && (await this.#settleHooks(plugin, hooks, sure)) ? ["hooks"] : [];
    this.#sayGained(before, want);
    this.#sayLeftOut(rules.repository);
    this.#sayPluginsLeft(rules.swap);
    // Every rule taken away is stood against at once; those that went with
    // the handing over need nothing against them after it.
    const first = against(before, want);
    const patch = patchOf(before.flag, first.stands);
    if (Object.keys(patch).length === 0) {
      this.#keptRules = first.kept;
      if (plugin) {
        await this.#leaveOutUnguarded(rules);
      }
      return rehooked;
    }
    await this.#hand(patch);
    await this.#followDefaultMode(before.flag.permissions, want.permissions);
    const after = await this.#heldSettings();
    holds(after, first.stands);
    const { kept, stands } = against(after, first.stands);
    if (!Bun.deepEquals(stands.permissions, first.stands.permissions)) {
      await this.#hand({ permissions: stands.permissions ?? null });
      holds(await this.#heldSettings(), stands);
    }
    this.#keptRules = kept;
    if (plugin) {
      await this.#leaveOutUnguarded(rules);
    }
    detach(this.#readCompactsAt(), "readCompactsAt");
    return [...rehooked, ...Object.keys(patch)];
  }

  /**
   * The CLI's `plugin` made to hold `hooks` as they are now, and read again
   * where it held others: whether it did. Then the CLI is asked, as of its
   * settings ({@link #settle}): one that doesn't run each of `sure` is
   * refused, the workspace's own hook among them, which judges its every
   * call.
   */
  async #settleHooks(
    plugin: string,
    hooks: PluginHooks,
    sure: PluginHooks
  ): Promise<boolean> {
    const changed = rewriteLaunchHooks(plugin, HOOKS_PLUGIN, hooks);
    if (changed) {
      await this.#answered(() => this.#handle.reloadPlugins());
    }
    const lacked = lackedHooks(await this.#hooksListing(), sure);
    if (lacked.length > 0) {
      throw new RulesLacked({
        message: sessionRulesWords.lacked(lacked, false),
      });
    }
    return changed;
  }

  /** What hooks the CLI says it runs: `getHooksListing` is on the `Query` at runtime but missing from its type, as `getSettings` is (claude-rules.ts `heldSettings`). */
  #hooksListing(): Promise<unknown> {
    const read = fieldOf(this.#handle, "getHooksListing");
    if (typeof read !== "function") {
      throw new Error("its Query has no getHooksListing");
    }
    return this.#answered(async (): Promise<unknown> => {
      const reply: unknown = await read.call(this.#handle);
      return reply;
    });
  }

  /**
   * Each plugin with a hook that may change a call and that the CLI says it
   * runs with no guard before it, turned off in it and named: one that came
   * to it since its launch copied those it found (claude-plugin-hooks.ts).
   * One that stays is an administrator's, whose word is over the session's:
   * it runs, and is named as one CawCo doesn't judge.
   */
  async #leaveOutUnguarded({ settings, swap }: SessionRules): Promise<void> {
    const found = unguardedPlugins(await this.#hooksListing());
    // Those known to stay are asked no more to go.
    if (found.every((id) => swap.unjudged.includes(id))) {
      return;
    }
    const next = leftOutOf(
      this.instanceId,
      swap,
      found.filter((id) => !swap.off.includes(id))
    );
    await this.#hand(pluginOn(settings, next));
    await this.#answered(() => this.#handle.reloadPlugins());
    const stay = unguardedPlugins(await this.#hooksListing());
    this.#sayPluginsLeft(unjudgedOf(this.instanceId, next, stay));
  }

  /** What was last said of its plugins, by what it is about ({@link #sayPluginsLeft}). */
  readonly #pluginsSaid = new Map<string, string>();

  /** The plugins left out of it and those CawCo doesn't judge, each said in its transcript once for each set of them. */
  #sayPluginsLeft({ left, unjudged }: PluginSwap): void {
    const said = {
      left: left.length > 0 && sessionRulesWords.pluginsLeftOut(left),
      unjudged:
        unjudged.length > 0 && sessionRulesWords.pluginsUnjudged(unjudged),
    };
    for (const [about, content] of Object.entries(said)) {
      if (!content || content === this.#pluginsSaid.get(about)) {
        continue;
      }
      this.#pluginsSaid.set(about, content);
      this.#ctx.frame({
        type: "system",
        subtype: CLI_OUTDATED,
        uuid: `plugins-${about}-${this.instanceId}-${Bun.hash(content)}`,
        session_id: this.sessionId ?? "",
        content,
      });
    }
  }

  /** A process taken back, once: what `want` lets through that it didn't (claude-rules.ts `gainedOf`), said in its transcript. */
  #sayGained(
    before: HeldSettings,
    want: Readonly<Record<string, unknown>>
  ): void {
    const gained = this.#takenBack ? gainedOf(before, want) : [];
    this.#takenBack = false;
    if (gained.length === 0) {
      return;
    }
    this.#ctx.frame({
      type: "system",
      subtype: CLI_OUTDATED,
      uuid: `rules-gained-${this.instanceId}-${Bun.hash(JSON.stringify(gained))}`,
      session_id: this.sessionId ?? "",
      content: sessionRulesWords.gained(gained),
    });
  }

  /** The calls a hook changed that stayed as the agent made them (fleet-hook-guard.ts), said in its transcript. */
  #sayKeptCalls({ stderr = "", uuid }: HookFrame): void {
    for (const [at, call] of keptCallsIn(stderr).entries()) {
      this.#ctx.frame({
        type: "system",
        subtype: CLI_OUTDATED,
        uuid: `kept-call-${uuid ?? Bun.hash(JSON.stringify(call))}-${at}`,
        session_id: this.sessionId ?? "",
        content: sessionRulesWords.keptCall(call),
      });
    }
  }

  /** What was last said of them ({@link #sayLeftOut}). */
  #leftOut: string | undefined;

  /** The hooks of its repository that don't run in it (claude-repository-hooks.ts), said in its transcript once for each set of them. */
  #sayLeftOut({ left, noBranch }: RepositoryHooks): void {
    if (left.length === 0 && !noBranch) {
      return;
    }
    const content = noBranch
      ? sessionRulesWords.repositoryHooksUnknown
      : sessionRulesWords.repositoryHooks(left);
    if (content === this.#leftOut) {
      return;
    }
    this.#leftOut = content;
    this.#ctx.frame({
      type: "system",
      subtype: CLI_OUTDATED,
      uuid: `repository-hooks-${this.instanceId}-${Bun.hash(content)}`,
      session_id: this.sessionId ?? "",
      content,
    });
  }

  /** The CLI in the `defaultMode` its settings name now: it reads one as it starts alone. One in a mode of its own stays there. */
  async #followDefaultMode(held: unknown, want: unknown): Promise<void> {
    const was = fieldOf(held, "defaultMode");
    const now = fieldOf(want, "defaultMode") ?? "default";
    const mode = typeof now === "string" && permissionModeNamed(now);
    if (this.#ownMode || was === undefined || was === now || !mode) {
      return;
    }
    if ((this.#mode.cli ?? was) === was) {
      await this.#answered(() => this.#handle.setPermissionMode(sdkMode(mode)));
      this.#mode.observe(sdkMode(mode));
    }
  }

  /** What the CLI says it holds. */
  #heldSettings(): Promise<HeldSettings> {
    return this.#answered(() => heldSettings(this.#handle));
  }

  /** `patch` handed to the CLI. One with a value it can't read is refused whole, naming it ("nothing in that call applies", sdk.d.ts 0.3.358), and the session doesn't go on without it ({@link #rulesRefused}). */
  async #hand(patch: Record<string, unknown>): Promise<void> {
    await this.#answered(() =>
      this.#handle.applyFlagSettings(
        // SDK gap (0.3.358): it takes keys of its closed `Settings`
        // interface, while the request it sends is any record, as the
        // fleet's settings rows are.
        patch as Parameters<Query["applyFlagSettings"]>[0]
      )
    );
  }

  /** The CLI's answer to `ask`, waited for while it shows life; one that shows none is ended ({@link #endUnanswering}). */
  async #answered<T>(ask: () => Promise<T>): Promise<T> {
    const reply = ask();
    let came = false;
    const heard = () => {
      came = true;
    };
    reply.then(heard, heard);
    const answer = await this.#whileLive(() => reply, "own");
    if (answer.kind === "answered") {
      return answer.value;
    }
    const why = `it gave no answer and did nothing for ${Math.round(answer.after / 1000)} s`;
    if (answer.reason === "dead") {
      this.#process.gone = true;
      throw new Error(why);
    }
    // What it left running is found before it is ended; one that answers
    // meanwhile is not.
    const leave = await this.#ctx.leaves?.();
    if (came) {
      return await reply;
    }
    await this.#endUnanswering(rulesNotTaken(why), leave);
    throw new Error(why);
  }

  /**
   * Ends a CLI that answers nothing, at once: it is asked nothing more, as
   * it would answer that no more, and what it left running goes on without
   * it (`leave`). Its session is failed with `refusal` as its keeper reaps
   * it and not before ({@link #reaped}), and what it never read waits for
   * the next start.
   */
  async #endUnanswering(
    refusal: HeldProcessRefused,
    leave: (() => Promise<void>) | undefined
  ): Promise<void> {
    if (this.#hookRefusal) {
      return;
    }
    this.#hookRefusal = refusal;
    console.warn(`[claude] ${this.instanceId}: ${refusal.message}`);
    this.#takeNoMore();
    const pid = await this.processId();
    await leave?.().catch((error: unknown) =>
      console.warn(
        `[claude] ${this.instanceId}: what it left running ends with it: ${String(error)}`
      )
    );
    if (pid !== undefined) {
      signalPid(listedPid(pid), "SIGKILL");
    }
    // biome-ignore lint/suspicious/noEmptyBlockStatements: the end asked for: its stream ends as a killed CLI's does
    await this.#pump.catch(() => {});
  }

  /** The CLI took no word of its rules ({@link #follow}); one that is gone or being stopped has its own end said. */
  #rulesRefused(error: unknown): void {
    if (this.#hookRefusal || this.#process.gone || this.#input.closed) {
      return;
    }
    this.#refuse(
      error instanceof RulesLacked
        ? new HeldProcessRefused(error.message)
        : rulesNotTaken(error instanceof Error ? error.message : String(error))
    );
  }

  /** The launch skills a child taken back was never handed: its first message still carries them ({@link #loadSkills}). */
  owes(skills: readonly string[]): void {
    this.#launchSkills = skills;
  }

  /** The sends a child taken back holds and has not taken up, by the id it has each under. */
  leftUnread(ids: ReadonlySet<string>): void {
    for (const id of ids) {
      this.#unread.add(id);
    }
  }

  takeWords(heldAs: string, message: SentMessage, extras: TurnExtras): void {
    // Read since it was asked for, or not the person's: nothing moves for it.
    if (!(this.#unread.has(heldAs) && byPerson(message.origin))) {
      return;
    }
    if (heldAs !== message.uuid) {
      this.#sentAs.set(message.uuid, heldAs);
    }
    this.#unreadWords.set(heldAs, {
      message: this.#outgoing(message, extras),
      send: message.uuid,
    });
    this.#handAgain();
  }

  /** `message`, a quiet note, to the CLI, which stores it and says so of the uuid it goes under; `send` is the note's own ({@link #notes}). */
  #pushNote(message: SDKUserMessage, send: string): void {
    this.#notes.set(message.uuid ?? send, { message, send });
    this.#input.push(message);
  }

  /**
   * A launch's skills, each `/skill` as a quiet note, pushed just ahead of
   * the first message that starts a turn, so they and it are one message to
   * the model. "When false, the message is appended to the transcript
   * without triggering an assistant turn. It will be merged into the next
   * user message that does query" (sdk.d.ts `shouldQuery`). The CLI expands
   * it all the same, and no request goes to the model (measured, Claude
   * Code 2.1.311 against a mock API: three skills and a brief make one
   * request, holding all four). Sent as plain prompts, each was a model
   * turn of its own, and the brief overtook the rest: a queued prompt folds
   * into the running turn at its first tool call, and a queued command
   * waits for that turn's end. Pushed as the process started, a launch
   * that failed before its brief left a lone `/skill` opening the
   * transcript, answered "No response requested." (2026-12-06, a
   * fleet-watch run whose mode the CLI refused).
   */
  #loadSkills(send: string): void {
    const skills = this.#launchSkills;
    if (skills.length === 0) {
      return;
    }
    this.#launchSkills = [];
    skillsGoWith(this.instanceId, send);
    for (const skill of skills) {
      const uuid = crypto.randomUUID();
      this.#pushNote(
        {
          type: "user",
          uuid,
          message: { role: "user", content: `/${skill}` },
          parent_tool_use_id: null,
          shouldQuery: false,
        },
        uuid
      );
    }
  }

  /**
   * `wire` with each skill the person's words in it (`said`) name marked for
   * the agent to load ({@link withSkillMarkers}), past an opening `/name` the
   * CLI runs itself.
   */
  #marked(
    wire: ClaudeWireUserMessage,
    said: readonly string[]
  ): ClaudeWireUserMessage {
    const names = this.#skills ?? this.#initialized;
    const { content } = wire.message;
    const worded = (
      change: (text: string) => string
    ): ClaudeWireUserMessage => ({
      ...wire,
      message: {
        ...wire.message,
        content:
          typeof content === "string"
            ? change(content)
            : content.map((block) =>
                block.type === "text"
                  ? { ...block, text: change(block.text) }
                  : block
              ),
      },
    });
    const opening =
      typeof content === "string"
        ? content
        : content.find((block) => block.type === "text")?.text;
    // The CLI takes all that follows such a command for its arguments.
    if (this.#builtins.has(commandIn(opening ?? "")?.name ?? "")) {
      return worded(withoutReminders);
    }
    if (names.size === 0 || !mayNameSkill(said)) {
      return wire;
    }
    const files: KnownSkills = {
      keys: () => names.values(),
      get: (name) => this.#skillFile(name),
    };
    return worded((text) => withSkillMarkers(text, said, files, true));
  }

  /**
   * Skill `name`'s SKILL.md on this machine, and whether it is hidden
   * (skill-files.ts `claudeSkillFile`): the one the CLI named, else a plugin
   * skill's in its plugin's folder, else one in a skills dir beside those
   * it named, the fleet's, the project's or the user layer's (a skill the
   * model may not load, which its listing leaves out). Undefined when none
   * holds it.
   */
  #skillFile(name: string): SkillPlace | undefined {
    if (!this.#skillFileOf.has(name)) {
      this.#skillFileOf.set(
        name,
        claudeSkillFile(name, {
          listed: this.#skillFiles,
          plugins: this.#pluginDirs,
          dirs: [
            ...new Set([
              ...[...this.#skillFiles.values()].map((file) =>
                dirname(dirname(file))
              ),
              claudeSkillsDir(),
              join(this.#ctx.cwd, PROJECT_SKILLS),
              join(this.#configDir ?? claudeHome(), "skills"),
            ]),
          ],
        })
      );
    }
    return this.#skillFileOf.get(name);
  }

  /** The SKILL.md of each skill in the model's listing, as the CLI names them ({@link #skillFiles}). */
  async #readSkillFiles(): Promise<void> {
    const usage = await this.#handle.getContextUsage({ detail: "summary" });
    this.#skillFiles = new Map(
      (usage.skills?.skillFrontmatter ?? []).flatMap((skill) =>
        skill.path ? [[skill.name, skill.path] as const] : []
      )
    );
    this.#skillFileOf.clear();
  }

  /** Moves the CLI into `asked`, one CawCo offers; the session takes it once the CLI is in it. */
  async #setMode(asked: PermissionMode | undefined): Promise<void> {
    const mode = offeredMode(asked, "claude");
    if (!mode) {
      throw new Error(
        `${CONTROL_SET_PERMISSION_MODE} names no permission mode`
      );
    }
    const to = sdkMode(mode);
    // What stands against a rule taken away depends on the mode: there as
    // the CLI leaves bypass, gone once it is in it ({@link #settle}).
    const stands =
      this.#keptRules.allow.length + this.#keptRules.folders.length > 0;
    if (stands && to !== "bypassPermissions") {
      await this.#follow(to);
    }
    await this.#handle.setPermissionMode(to);
    this.#ownMode = true;
    this.#mode.choose(mode);
    if (stands && to === "bypassPermissions") {
      await this.#follow();
    }
    this.#answerOpen();
  }

  /**
   * The asks still open that the session's mode answers here now: once it
   * is in Full Send, each one Full Send answers ({@link
   * SessionMode.answersHostSide}) is approved and
   * the hub hears Full Send approved it, so nothing of a session in Full
   * Send waits on the person, however recently the mode was set. Asked of
   * every mode it enters; in any other, none is answered.
   */
  #answerOpen(): void {
    if (!this.#mode.answersHostSide()) {
      return;
    }
    for (const [requestId, held] of this.#permissions) {
      this.#permissions.delete(requestId);
      console.log(
        `[claude] ${this.instanceId}: its open ${held.toolName} ask (${requestId}) approved by Full Send as the session entered it`
      );
      held.resolve({ behavior: "allow", updatedInput: held.input });
      this.#ctx.permissionResolved?.(requestId, "answered", FULL_SEND_ANSWER);
    }
  }

  /**
   * Task `taskId`'s output as the CLI keeps it, read through its
   * `get_task_output`: a function of the `Query` at runtime that its type
   * does not declare, so it is looked up by name and its answer parsed
   * (core `TaskOutput`). A CLI without it refuses, as an unknown control.
   */
  async #taskOutput(taskId: string): Promise<TaskOutput> {
    const read = fieldOf(this.#handle, "getTaskOutput");
    if (typeof read !== "function") {
      throw new Error(unknownControlWords(GET_TASK_OUTPUT));
    }
    const answer: unknown = await read.call(this.#handle, taskId);
    return TaskOutputSchema.parse(answer);
  }

  /**
   * Its controls, each mapped to the CLI's `Query` (core traits.ts
   * `sessionControls`), with the session credential's install and verify
   * ({@link credentialControls}).
   */
  readonly controls: SessionControls<"claude"> = {
    ...credentialControls(
      (credential, initial) =>
        this.#installSessionCredential(credential, initial),
      () => this.#verifyHeldCredential()
    ),
    [CONTROL_WITHDRAW_SEND]: (uuid) =>
      this.#handing.run(() => this.#withdraw(this.#sentAs.get(uuid) ?? uuid)),
    [CONTROL_MCP_FLEET_CHANGED]: (changes) =>
      this.#fleetMcp.run(() => this.#takeFleetMcp(changes)),
    [CONTROL_FLEET_SETTINGS]: () => this.#follow(),
    [CONTROL_MCP_FLEET_HEAL]: (names) => {
      const named = names ?? undefined;
      return this.#fleetMcp.run(() => this.#healFleetMcp(named));
    },
    // Effort is the one neutral verb with no `Query` method behind it: it is a
    // flag setting, applied over user/project/local settings and never written
    // to any of them, which is exactly a session-scoped switch. `max` is only
    // reachable this way — the persisted setting excludes it.
    [CONTROL_SET_EFFORT]: async (effort) => {
      await this.#handle.applyFlagSettings({ effortLevel: effort });
      // What the session now sends, which a model's own ceiling can make
      // lower than what was asked.
      await this.#readEffort();
    },
    // How full the window is, from the last answer's usage and the CLI's own
    // estimates: "'summary' answers from the last response's usage and local
    // estimates without per-category token-count API calls (default 'full')"
    // (agent SDK 0.3.257 CHANGELOG). The full count waited on Anthropic's
    // token-count API once per category, and on a busy machine (many
    // sessions reading after every turn) ran past every reader's deadline.
    [CONTROL_CONTEXT_USAGE]: () =>
      this.#handle.getContextUsage({ detail: "summary" }),
    // The CLI is told its own mode (`fullSend` is its bypass); the session
    // takes the mode CawCo was asked for once the CLI is in it, and answers
    // the mode it is in now.
    [CONTROL_SET_PERMISSION_MODE]: async (mode) => {
      await this.#setMode(mode);
      return { permissionMode: mode };
    },
    // The session's own interrupt, never the `Query`'s alone: it stops the
    // CLI's background tasks too ({@link interrupt}). Passed through to
    // `Query.interrupt`, a background shell the agent then ended in its
    // workspace (session.ts `#endWork`) was one the CLI read as failed, and
    // its notice woke the interrupted session (delegate-kill i2, build-box,
    // 2026-10-20).
    [CONTROL_INTERRUPT]: () => this.interrupt(),
    // A model switch moves the effort with it: onto a model without effort,
    // or down to the new model's ceiling.
    [CONTROL_SET_MODEL]: async (model) => {
      await this.#handle.setModel(model);
      await this.#readEffort();
    },
    [CONTROL_SUPPORTED_MODELS]: () => this.#handle.supportedModels(),
    [CONTROL_SUPPORTED_COMMANDS]: () => this.#handle.supportedCommands(),
    [CONTROL_RELOAD_SKILLS]: () => this.#handle.reloadSkills(),
    [CONTROL_RELOAD_PLUGINS]: async () => {
      const reloaded = await this.#whileLive(
        () => this.#handle.reloadPlugins(),
        "own"
      );
      if (reloaded.kind === "unanswered") {
        throw new Error(
          `Claude Code didn't read its plugins again: it gave no answer for ${Math.round(reloaded.after / 1000)} s.`
        );
      }
      // Its own hooks' plugin was read again with them: it holds them, or the
      // session doesn't go on ({@link #settleHooks}).
      if (this.#boundaryHook?.plugin) {
        await this.#follow();
      }
      return reloaded.value;
    },
    [CONTROL_REINITIALIZE]: () => this.#handle.reinitialize(),
    // What a screen is told of a server's config says its secrets as set
    // (core fleet-secrets.ts), as every other read of a connector does.
    [CONTROL_MCP_STATUS]: async () =>
      (await this.#mcpStatus()).map((server) => withConfigMasked(server)),
    [CONTROL_MCP_RECONNECT]: (name) => this.#handle.reconnectMcpServer(name),
    [CONTROL_MCP_TOGGLE]: (name, enabled) =>
      this.#handle.toggleMcpServer(name, enabled),
    [GET_TASK_OUTPUT]: (taskId) => this.#taskOutput(taskId),
  };

  /**
   * The fleet's MCP servers the session takes as it starts, through
   * `setMcpServers`, never the launch: a server the launch passed stays
   * running beside the one a later call names under its name, and keeps its
   * tool calls (CLI 2.1.302: `setMcpServers({a: <new>})` on a launched `a`
   * started a second process and left the first alive, while one a call named
   * is replaced and dropped). Each fleet change takes its turn after this.
   */
  #startFleetMcp(fleetMcp: Record<string, McpServerConfig> | undefined): void {
    if (!fleetMcp || Object.keys(fleetMcp).length === 0) {
      return;
    }
    // The first turn: nothing is under way yet, so it starts at once.
    this.#fleetMcp.run(() =>
      this.#handle.setMcpServers(fleetMcp).then(
        ({ errors }) => {
          for (const [name, error] of Object.entries(errors)) {
            console.warn(
              `[claude] ${this.instanceId}: fleet MCP ${name} did not connect: ${error}`
            );
          }
        },
        (error: unknown) =>
          console.warn(
            `[claude] ${this.instanceId}: the fleet's MCP servers were not set: ${error instanceof Error ? error.message : String(error)}`
          )
      )
    );
  }

  /** The fleet's MCP servers a session starting here now would load ({@link fleetMcpFor}). */
  async #configuredMcp(): Promise<Record<string, McpServerConfig>> {
    return await fleetMcpFor(this.#ctx, this.#workdir, this.#startingSet);
  }

  /**
   * Fleet MCP servers changed at the hub, and this machine's fleet set says
   * so (fleet-mcp-set.ts): the session takes each change in place, with no
   * new session. Measured on CLI 2.1.296, and for `setMcpServers` again on
   * 2.1.302 against a scratch config dir:
   * - `reconnectMcpServer` dials a server the session already holds with the
   *   config it holds: a sign-in or sign-out at the hub is that.
   * - A server the session never held is "Server not found" to both
   *   `reconnectMcpServer` and `toggleMcpServer`; `setMcpServers` connects
   *   it.
   * - `setMcpServers` governs the servers it has been sent: a launch's server
   *   stays whatever a call leaves out (`setMcpServers({})` answered
   *   `removed: []`), until a call names it; from then on a call that leaves
   *   it out drops it. That is how a launch's fleet server leaves, and how
   *   one whose config changed is dialled again on its new config. A config
   *   sent again unchanged is no change at all (its process ran on), though
   *   the answer lists it as `added`.
   * - `toggleMcpServer(name, false)` writes the name into the folder's
   *   `disabledMcpServers` in `.claude.json`, turning the server off for
   *   every later session there, so it is never used.
   * A server the person turned off in this session stays off. Answers what
   * each named server reads afterwards, and says it on the machine's log.
   */
  async #takeFleetMcp(changes: FleetMcpChange[]): Promise<FleetMcpTakeAnswer> {
    if (this.#fence) {
      console.info(
        `[claude] ${this.instanceId}: fleet MCP ${changes.map(({ name, kind }) => `${name} ${kind}`).join(", ")}: not taken, as a fenced session runs CawCo's MCP server alone`
      );
      return {
        servers: changes.map(({ name, kind }) => ({
          name,
          kind,
          status: "fenced",
          holds: false,
        })),
      };
    }
    const configured = await this.#configuredMcp();
    const before = await this.#mcpStatus();
    // At an attach, the agent before may have named any server that is
    // neither CawCo's nor a caller's: each is taken for one it named.
    const owned =
      this.#ownedMcp ??
      new Set(
        before
          .filter((server) => !this.#launchMcp.has(server.name))
          .map((server) => server.name)
      );
    const plan = planFleetMcp(
      changes,
      configured,
      before,
      this.#launchMcp,
      owned
    );
    const errors: Record<string, string> = {};
    if (Object.keys(plan.leaving).length > 0) {
      await this.#handle.setMcpServers({
        ...Object.fromEntries(plan.dynamic),
        ...plan.leaving,
      });
    }
    const set = await this.#handle.setMcpServers(
      Object.fromEntries(plan.dynamic)
    );
    this.#ownedMcp = new Set(plan.dynamic.keys());
    Object.assign(errors, set.errors);
    // A server sent on a new config was dialled on it; one sent unchanged
    // was not, though `added` lists it too.
    const held = new Map(before.map((server) => [server.name, server]));
    for (const [name, config] of plan.dynamic) {
      if (dialed(held.get(name)?.config) !== dialed(config)) {
        plan.redial.delete(name);
      }
    }
    for (const name of plan.redial) {
      try {
        await this.#handle.reconnectMcpServer(name);
      } catch (error) {
        errors[name] = error instanceof Error ? error.message : String(error);
      }
    }
    const after = new Map(
      (await this.#mcpStatus()).map((server) => [server.name, server])
    );
    const proxied = await proxiedMcpAt(this.#workdir);
    const servers = await Promise.all(
      changes.map(async ({ name, kind }): Promise<FleetMcpTaken> => {
        const now = after.get(name);
        const why = plan.kept.get(name);
        // The CLI keeps a server whose `tools/list` failed after its
        // `initialize` as `connected` with no tools (CLI 2.1.296: its catch
        // sets `e.toolsListError=y` and answers `[]`). Against the proxy's own
        // list, that is not the server taken.
        const short =
          now?.status === "connected" &&
          !why &&
          now.tools?.length === 0 &&
          proxied.has(name)
            ? await proxiedToolCount(name)
            : undefined;
        const error =
          errors[name] ??
          now?.error ??
          (short
            ? `holds none of the ${short} tools the fleet proxy lists`
            : undefined);
        return {
          name,
          kind,
          status: why ? `kept: ${why}` : (now?.status ?? "gone"),
          // ToolSearch reads the session's tool pool when it runs (CLI
          // 2.1.311 `refreshTools`), so a server connected here is found.
          holds: now?.status === "connected" && !error,
          ...(now?.tools ? { tools: now.tools.length } : {}),
          ...(error ? { error } : {}),
        };
      })
    );
    console.info(
      `[claude] ${this.instanceId}: fleet MCP ${servers.map(outcomeLine).join("; ")}`
    );
    return { servers };
  }

  /**
   * Every fleet server this session holds failed or not at all, taken again
   * ({@link #takeFleetMcp}); and one the hub proxies, in whatever state,
   * with none of the tools the proxy lists. Asked by the machine at the
   * session's attach and after each fleet sync, so a session left without a
   * server's tools heals with no new sign-in; and by the hub for a connect
   * ask on a server signed in already, with `names`, each answered as the
   * session holds it afterwards. A server the person turned off here, or one
   * still connecting, is left as it is; so is a proxied one whose list could
   * not be read, or lists nothing.
   */
  async #healFleetMcp(names?: readonly string[]): Promise<FleetMcpTakeAnswer> {
    const asked = (name: string) => !names || names.includes(name);
    const held = new Map(
      (await this.#mcpStatus()).map((server) => [server.name, server])
    );
    /** A named server left as it is, as the session holds it: ToolSearch waits on one still connecting. */
    const asIs = (name: string): FleetMcpTaken => {
      const has = held.get(name);
      return {
        name,
        kind: "signed-in",
        status: this.#fence ? "fenced" : (has?.status ?? "gone"),
        holds:
          !this.#fence &&
          (has?.status === "connected" || has?.status === "pending"),
        ...(has?.tools ? { tools: has.tools.length } : {}),
        ...(has?.error ? { error: has.error } : {}),
      };
    };
    if (this.#fence) {
      return { servers: (names ?? []).map(asIs) };
    }
    const configured = await this.#configuredMcp();
    const proxied = await proxiedMcpAt(this.#workdir);
    const loaded = Object.keys(configured).filter(
      (name) => asked(name) && !this.#launchMcp.has(name)
    );
    const broken: { name: string; was: string }[] = [];
    for (const name of loaded) {
      const has = held.get(name);
      if (!(await takenAgain(name, has, proxied.has(name)))) {
        continue;
      }
      broken.push({
        name,
        was: has
          ? `${has.status}${has.status === "connected" ? " (0 tools)" : ""}`
          : "not held",
      });
    }
    const { servers } =
      broken.length === 0
        ? { servers: [] }
        : await this.#takeFleetMcp(
            broken.map(({ name }) => ({
              name,
              kind: proxied.has(name) ? "signed-in" : "enabled",
            }))
          );
    if (broken.length > 0) {
      console.info(
        `[claude] ${this.instanceId}: healed fleet MCP ${broken
          .map(({ name, was }) => {
            const now = servers.find((server) => server.name === name);
            return `${name} was ${was}, now ${now?.status ?? "unknown"}${now?.tools === undefined ? "" : ` (${now.tools} tools)`}${now?.error ? ` — ${now.error}` : ""}`;
          })
          .join("; ")}`
      );
    }
    return {
      servers: names
        ? names.map(
            (name) =>
              servers.find((server) => server.name === name) ?? asIs(name)
          )
        : servers,
    };
  }

  /** Send `uuid` is the CLI's now (or withdrawn, or gone with the process): a wait for its receipt ends. */
  #delivered(uuid: string): void {
    const delivery = this.#delivery.get(uuid);
    if (delivery) {
      Deferred.doneUnsafe(delivery, Exit.void);
      this.#delivery.delete(uuid);
    }
  }

  async #withdraw(uuid: string): Promise<"withdrawn" | "started"> {
    if (this.#input.withdraw(uuid)) {
      this.#delivered(uuid);
      this.#unread.delete(uuid);
      this.#unreadWords.delete(uuid);
      this.#notes.delete(uuid);
      if (!this.#turn.running && this.#delivery.size === 0) {
        this.#turn.end();
        this.#ctx.busy(false);
      }
      return "withdrawn";
    }
    // A control write can overtake the SDK's async input iterator. Wait for
    // the CLI's receipt of this send before asking it to cancel; no send is
    // delayed or held here. The CLI's cancellation still decides the race.
    const delivery = this.#delivery.get(uuid);
    if (delivery) {
      // The promise edge of the wait for the CLI's receipt.
      await runPromise(Deferred.await(delivery));
    }
    // https://raw.githubusercontent.com/anthropics/claude-agent-sdk-typescript/main/CHANGELOG.md
    // 0.2.76: cancel_async_message drops a queued user message by UUID.
    // Query has no public typed method (0.3.296); use its own correlated
    // control request path. The CLI removes atomically with its dequeue.
    // Looked up by name, and its answer read as it comes.
    const request = fieldOf(this.#handle, "request");
    if (typeof request !== "function") {
      throw new Error("its Query has no control request");
    }
    const reply: unknown = await request.call(this.#handle, {
      subtype: "cancel_async_message",
      message_uuid: uuid,
    });
    if (fieldOf(fieldOf(reply, "response"), "cancelled") !== true) {
      return "started";
    }
    this.#unread.delete(uuid);
    this.#unreadWords.delete(uuid);
    return "withdrawn";
  }

  /**
   * THE CAWCO SLOT OF A CHILD ATTACHED WHILE IT IS STILL CONNECTING, DIALLED
   * UNTIL IT CONNECTS OR THE CHILD ENDS. The child reaches CawCo through this
   * machine's agent (its MCP gateway, or the hub itself when that is local),
   * and an update restarts both. Claude Code retries a dropped HTTP server
   * five times, 1 s to 8 s apart, with a 30 s connect timeout each, then
   * marks it `failed` (2.1.289, the slot's own `mcp-logs-cawco`: "Reconnect
   * gave up after 5 attempts: failed", 2026-10-08 10:30:46). 2.1.295 and on
   * keep dialling after those five: "Reconnect attempts spent; retrying in
   * the background, up to 8 more times" (2.1.296 on a scratch rig). A slot
   * still connecting is left to its own retries; a `failed` one is dialled
   * again with the header it was launched with, so no credential changes,
   * at a wait that doubles to 30 s. Once connected, the hub has taken that
   * header as this session, and the ACK, authenticated by it, says so. A
   * slot that reads `needs-auth` (the hub no longer knows the credential)
   * stops the session and says why ({@link #credentialRefused}); one that
   * reads anything else (`disabled`) is not dialled again.
   */
  #dialCawco(credential: string): Effect.Effect<void, Rejected | "again"> {
    let over = false;
    // Its end, however it ends: the pump reports its own failure.
    const pumpEnded = Effect.exit(fromPromise(() => this.#pump)).pipe(
      Effect.andThen(
        Effect.sync(() => {
          over = true;
        })
      )
    );
    const dial = fromPromise(() => this.#dialOnce(credential)).pipe(
      Effect.tapError((error) =>
        over
          ? Effect.void
          : Effect.logWarning(
              `[claude] ${this.instanceId}: its CawCo MCP is still connecting: ${error.message}`
            )
      ),
      Effect.flatMap((dialled) =>
        dialled === "done" ? Effect.void : Effect.fail("again" as const)
      )
    );
    // Its policy never gives up: it dials at its cap until the child ends.
    return Effect.raceFirst(
      Effect.retry(dial, backoffSchedule(CAWCO_DIALS)),
      pumpEnded
    );
  }

  /** One reading of the cawco slot for {@link #dialCawco}: whether the dial is done. */
  async #dialOnce(credential: string): Promise<"done" | "again"> {
    const read = await this.#readCawcoSlot();
    if (read.slot === "connected") {
      if (await this.#acknowledged(credential)) {
        console.info(
          `[claude] held credential verified ${this.instanceId}: its CawCo MCP connected after it was attached`
        );
      }
      return "done";
    }
    if (read.slot === "refused") {
      this.#credentialRefused();
      return "done";
    }
    if (read.slot === "again") {
      return "again";
    }
    console.warn(
      `[claude] ${this.instanceId}: its CawCo MCP reads ${read.status}; it is not dialled again`
    );
    return "done";
  }

  /**
   * THE ONE READING OF THE CAWCO SLOT, for a launch's gate and a held
   * child's dial alike. `connected`: the hub took the slot's header as this
   * session. `refused`: `needs-auth`, the hub's 401 for a credential it does
   * not know. `again`: still connecting, or `failed` and dialled again now on
   * the header it was launched with, so no credential changes: the hub away
   * (a restart) or slow to answer the slot's `initialize` is no refusal, and
   * Claude Code does not dial a server again whose first connect failed.
   * `off`: a status nothing dials (`disabled`, or no slot at all).
   */
  async #readCawcoSlot(): Promise<CawcoSlot> {
    const servers = await this.#mcpStatus();
    const cawco = servers.find((server) => server.name === MCP_SERVER_NAME);
    switch (cawco?.status) {
      case "connected":
        return { slot: "connected", servers };
      case "needs-auth":
        return { slot: "refused" };
      case "pending":
        return { slot: "again", why: "connecting" };
      case "failed": {
        const why = `failed${cawco.error ? `: ${cawco.error}` : ""}`;
        try {
          await this.#handle.reconnectMcpServer(MCP_SERVER_NAME);
        } catch (error) {
          return {
            slot: "again",
            why: `${why}; dialled again: ${error instanceof Error ? error.message : String(error)}`,
          };
        }
        return { slot: "again", why };
      }
      case "disabled":
      case undefined:
        break;
    }
    return { slot: "off", status: cawco?.status ?? "missing" };
  }

  /**
   * The held credential ACKed: true once the hub has it. One the hub does
   * not know ({@link CredentialUnknown}) stops the session and says why
   * ({@link #credentialRefused}): false. Anything else is thrown as it was.
   */
  async #acknowledged(credential: string): Promise<boolean> {
    try {
      await acknowledgeSessionCredential(credential);
      return true;
    } catch (error) {
      if (!(error instanceof CredentialUnknown)) {
        throw error;
      }
      this.#credentialRefused();
      return false;
    }
  }

  /**
   * A fresh launch's cawco slot, connected: the ACK that settles the hub's
   * launch goes only once the slot carries the launch's header, so a launch
   * whose slot never connects fails once rather than staying in flight
   * (e75772bb). A slot that `failed` is dialled again on that same header
   * ({@link #readCawcoSlot}) until {@link HUB_AWAY_BOUND_MS}: it once failed
   * the launch at its first reading, and delegates were stopped before their
   * first turn with "CawCo MCP is not connected (failed)." (2026-10-08 07:43,
   * 2026-10-15 07:23) while the hub was up a moment later. Only the hub's
   * refusal of the credential (`needs-auth`) fails it at once.
   */
  async #connectedCawcoSnapshot(): Promise<McpServerStatus[]> {
    let said = "connecting";
    // One reading: connected ends the wait; refused or off fails the launch.
    const look = fromPromise(() => this.#readCawcoSlot()).pipe(
      Effect.flatMap((read) => {
        if (read.slot === "refused") {
          return Effect.fail(
            new Error(
              "This session didn't start: the hub refused its sign-in to CawCo's tools (needs-auth). Start it again; a fresh start signs in afresh."
            )
          );
        }
        if (read.slot === "off") {
          return Effect.fail(
            new Error(
              `This session didn't start: its connection to CawCo's tools is off (${read.status}). Start it again.`
            )
          );
        }
        if (read.slot === "again" && read.why !== said) {
          said = read.why;
          return Effect.logInfo(
            `[claude] ${this.instanceId}: its CawCo MCP reads ${read.why} at launch; dialled again on its launch credential`
          ).pipe(Effect.as(read));
        }
        return Effect.succeed(read);
      })
    );
    // Read again until it connects or {@link HUB_AWAY_BOUND_MS} passes: soon
    // while it is still connecting, a second apart once it was dialled again.
    const spacing = Schedule.spaced(CONNECTING_LOOK_MS).pipe(
      Schedule.setInputType<CawcoSlot>(),
      Schedule.passthrough,
      Schedule.while(
        ({ input, elapsed }) =>
          input.slot !== "connected" && elapsed < HUB_AWAY_BOUND_MS
      ),
      Schedule.modifyDelay(({ input }) =>
        Effect.succeed(
          Duration.millis(
            input.slot === "again" && input.why !== "connecting"
              ? DIALLED_LOOK_MS
              : CONNECTING_LOOK_MS
          )
        )
      )
    );
    // The promise edge of the launch's wait for its CawCo slot.
    const last = await runPromise(Effect.repeat(look, spacing));
    if (last.slot === "connected") {
      if (said !== "connecting") {
        console.info(
          `[claude] ${this.instanceId}: its CawCo MCP connected on its launch credential after it was dialled again`
        );
      }
      return last.servers;
    }
    throw new Error(
      `This session didn't start: its connection to CawCo's tools didn't come up within ${HUB_AWAY_BOUND_MS / 1000} seconds (${last.slot === "again" ? last.why : last.slot}). Start it again.`
    );
  }

  async #installSessionCredential(
    credential: string,
    initial: boolean
  ): Promise<SessionCredentialInstall> {
    // A connected slot and a host-side HTTP probe do not prove that the
    // child's static header changed. Never ACK a replacement for that child:
    // the hub must keep accepting its launch credential for its lifetime.
    if (
      !initial ||
      this.#sessiond?.attach ||
      credential !== this.#launchCredential
    ) {
      throw new Error(
        "Live Claude credential installation refused: it enrolls on its next fresh start."
      );
    }
    // The slot carries this credential, and it is connected: the hub took
    // that header as this session on the connection's every request
    // (delegation-mcp.ts `requestBinding`: an unknown credential is a 401,
    // another session's a 403), so a `connected` slot has already proved
    // what a tool call would. The ACK, authenticated by the same header, is
    // the one call left. A `list_sessions` here read the whole fleet twice
    // over HTTP inside the hub, each read under a 5 s timeout; twenty
    // sessions restored at once sat behind each other's reads, and four
    // failed this gate with "The operation timed out." (2026-10-09).
    const servers = await this.#connectedCawcoSnapshot();
    const cawco = servers.find((server) => server.name === MCP_SERVER_NAME);
    if (
      cawco?.config?.type !== "http" ||
      cawco.config.headers?.Authorization !== `Bearer ${credential}`
    ) {
      throw new Error(
        "This session didn't start: its sign-in to CawCo's tools couldn't be checked. Start it again."
      );
    }
    await acknowledgeSessionCredential(credential);
    console.info(`[claude] launch credential installed ${this.instanceId}`);
    return {
      installed: true,
      harness: "claude",
      instanceId: this.instanceId,
      changedServers: [],
    };
  }

  /**
   * The credential a child this host attached to was launched with, read off
   * its cawco slot's header: one with none has no way to call CawCo tools
   * (the hub takes no call without one), and is refused. A connected slot is
   * ACKed now (authenticated by that header, so a credential the hub no
   * longer knows is refused). A slot still connecting, or given up, is no
   * refusal: a child that outlived the agent has often had its slot dropped
   * while the agent and the hub restarted, and on a loaded machine it can
   * take far longer than any deadline to come back. The child is attached as
   * it is, a live process this agent holds, and its slot is dialled until it
   * connects ({@link #dialCawco}). `needs-auth` is the hub's refusal of the
   * credential, which stops the session and says why
   * ({@link #credentialRefused}); any other status is refused as before.
   */
  async #verifyHeldCredential() {
    const cawco = (await this.#mcpStatus()).find(
      (server) => server.name === MCP_SERVER_NAME
    );
    const header =
      cawco?.config?.type === "http"
        ? cawco.config.headers?.Authorization
        : undefined;
    if (!header?.startsWith("Bearer ")) {
      throw new Error(
        "CawCo couldn't take this session back after a restart: its Claude Code was started without a sign-in to CawCo's tools. Start it again."
      );
    }
    const credential = header.slice("Bearer ".length);
    const port =
      cawco?.config?.type === "http"
        ? new URL(cawco.config.url).port
        : undefined;
    if (port !== undefined && port !== String(mcpGatewayPort())) {
      // Nothing it holds reaches this agent: its relaunch is the mend, and
      // its credential is the hub's to prove at that launch.
      this.#movedFrom = port;
      console.info(
        `[claude] ${this.instanceId}: attached with its CawCo MCP on port ${port}, not the gateway's ${mcpGatewayPort()}; it is relaunched onto it at rest`
      );
      if (!this.#turn.busy) {
        this.askRelaunch();
      }
      return { credential };
    }
    if (cawco?.status === "connected") {
      // A slot can read connected for a while after the hub it reached went:
      // the ACK is the hub's own word on the credential.
      if (!(await this.#acknowledged(credential))) {
        return { credential, refused: true };
      }
      console.info(`[claude] held credential verified ${this.instanceId}`);
    } else if (cawco?.status === "pending" || cawco?.status === "failed") {
      console.info(
        `[claude] ${this.instanceId}: attached while its CawCo MCP is ${cawco.status === "pending" ? "connecting" : "reconnecting"}; it is dialled until it connects`
      );
      letGo("dialCawco", this.#dialCawco(credential));
    } else if (cawco?.status === "needs-auth") {
      // The refusal stops it and says why; what asked hears it was refused.
      this.#credentialRefused();
      return { credential, refused: true };
    } else {
      throw new Error(
        `CawCo couldn't take this session back after a restart: its connection to CawCo's tools is off (${cawco?.status ?? "missing"}). Start it again.`
      );
    }
    return { credential };
  }

  resolvePermission(
    requestId: string,
    result: import("@cawco/core/session-messages").PermissionResult
  ): void {
    const held = this.#permissions.get(requestId);
    if (!held) {
      throw new Error(`no permission request ${requestId}`);
    }
    this.#permissions.delete(requestId);
    held.resolve(sdkPermissionResult(result, held.input));
    // An answer that moves the session into Full Send (an approved plan, say)
    // puts the CLI in bypass; the session is Full Send from here, and so are
    // the asks it still holds open.
    if (
      result.behavior === "allow" &&
      result.updatedPermissions?.some(setsFullSend)
    ) {
      this.#mode.choose("fullSend");
      this.#answerOpen();
    }
  }

  /**
   * An ask the hub takes back: shown to nobody, or waiting on the person
   * while they are not on this chat. The CLI is told no, in `message`'s
   * words, which the model reads as the call's result, and its turn goes on.
   */
  withdrawPermission(requestId: string, message: string): void {
    const held = this.#permissions.get(requestId);
    if (!held) {
      throw new Error(`no permission request ${requestId}`);
    }
    this.#permissions.delete(requestId);
    console.log(`[claude] permission withdrawn: ${requestId} — ${message}`);
    held.resolve({ behavior: "deny", message });
  }

  /**
   * Cuts the turn, and stops every background task the CLI still runs
   * (shells, monitors, subagents, workflows) through its own `stop_task`, so
   * the CLI holds each one stopped by its host: an interrupted session stays
   * idle, and a task whose command the agent then ends in its workspace
   * (session.ts, boundary/work.ts `endSessionWork`) is not one whose end wakes
   * it. A task already gone is no refusal ("`stop_task` control requests
   * now return success when the target task is already gone", SDK 0.3.163).
   */
  async interrupt(): Promise<void> {
    // biome-ignore lint/suspicious/noEmptyBlockStatements: best effort — a stream that already ended has nothing left to interrupt
    await this.#handle.interrupt().catch(() => {});
    await Promise.all(
      [...this.#background.keys()].map((taskId) =>
        this.#handle.stopTask(taskId).catch((error: unknown) => {
          console.warn(
            `[claude] ${this.instanceId}: its background task ${taskId} could not be stopped: ${error instanceof Error ? error.message : String(error)}`
          );
        })
      )
    );
  }

  async stop(outright = false): Promise<void> {
    if (outright && (await this.#endOutright())) {
      return;
    }
    // No turn starts from here on; the stream ends, and the CLI's stdin with
    // it, only once the effort reads below have landed.
    if (await this.#cutTurn()) {
      // The interrupted turn's end read the effort: it lands while the query
      // is open, as does any read of where the session compacts. A CLI that
      // goes quiet or exits first gets the close, and the read says it failed.
      const read = await this.#whileLive(() => Promise.all(this.#reads));
      if (read.kind === "unanswered") {
        console.warn(
          `[claude] ${this.instanceId}: a read of it was still unanswered ${read.after} ms into the stop (${read.reason === "dead" ? "the CLI exited" : "the CLI went quiet"}); the stop closes it`
        );
      }
    }
    this.#input.end();
    this.#handle.close();
    // biome-ignore lint/suspicious/noEmptyBlockStatements: best effort — stop() already tore everything down; only a pump that was still mid-await needs waiting for
    await this.#pump.catch(() => {});
  }

  /**
   * Ends the CLI itself, at once, leaving what its background tasks run
   * ({@link runsOn}): between turns, a running one interrupted and waited out
   * first, when its transcript holds the last turn
   * whole (2.1.345: killed as its `result` was read, every record of the
   * turn was in the file). Its keeper ends what else it started. False when
   * there is no process to end.
   */
  async #endOutright(): Promise<boolean> {
    const pid = await this.processId();
    if (pid === undefined) {
      return false;
    }
    this.#takeNoMore();
    if (this.#turn.busy) {
      await this.#cutTurn();
    }
    signalPid(listedPid(pid), "SIGKILL");
    // biome-ignore lint/suspicious/noEmptyBlockStatements: the end asked for: its stream ends as a killed CLI's does
    await this.#pump.catch(() => {});
    this.#input.end();
    this.#handle.close();
    return true;
  }

  /**
   * Claude Code starts no turn of its own between sends, so it never loops
   * into the supervisor's stop; its history is the CLI's own file, which
   * CawCo writes no message into.
   */
  noteStopped(): Promise<void> {
    return Promise.resolve();
  }

  // biome-ignore lint/suspicious/useAwait: HarnessSession.dispose returns Promise<void>; dropping async would need an explicit Promise.resolve() wrapper instead
  async dispose(): Promise<void> {
    this.#input.end();
    this.#handle.close();
  }
}

const toInfo = (
  info: import("@anthropic-ai/claude-agent-sdk").SDKSessionInfo &
    Pick<NeutralSessionInfo, "startedBy">
): NeutralSessionInfo => ({
  sessionId: info.sessionId,
  harness: "claude",
  ...(info.startedBy === undefined ? {} : { startedBy: info.startedBy }),
  ...(info.summary === undefined ? {} : { summary: info.summary }),
  lastModified: info.lastModified,
  ...(info.fileSize === undefined ? {} : { fileSize: info.fileSize }),
  ...(info.customTitle === undefined ? {} : { customTitle: info.customTitle }),
  ...(info.firstPrompt === undefined
    ? {}
    : { firstPrompt: withoutSkillMarkers(info.firstPrompt) }),
  ...(info.gitBranch === undefined ? {} : { gitBranch: info.gitBranch }),
  ...(info.cwd === undefined ? {} : { cwd: info.cwd }),
  ...(info.tag === undefined ? {} : { tag: info.tag }),
  ...(info.createdAt === undefined ? {} : { createdAt: info.createdAt }),
});

/**
 * How a stored Claude transcript is listed: as the SDK reads its session,
 * and when the person last wrote in it. The machine's listing and a moved
 * transcript's word to the hub read it the one way (catalog-index.ts).
 */
const STORED_READER = {
  harness: "claude",
  read: async (
    file: string,
    sessionId: string
  ): Promise<NeutralSessionInfo | undefined> => {
    const info = await sessionInfoAt(file, sessionId);
    return info && { ...toInfo(info), ...(await wroteIn(file)) };
  },
};

const toEntry = (entry: SDKSessionMessage): SessionMessage => ({
  type: entry.type,
  uuid: entry.uuid,
  session_id: entry.session_id,
  // The SDK stores the *inner* message (its content blocks / text), which is
  // exactly what the dashboard's folding layer reads off `message.content`.
  message: entry.message,
  parent_tool_use_id: entry.parent_tool_use_id,
  parent_agent_id: entry.parent_agent_id,
  // A fold's line has an id of its own; the send it carries is keyed by this.
  ...(entry.sourceUuid ? { sourceUuid: entry.sourceUuid } : {}),
  // Every stored line carries the ISO time the turn was written.
  timestamp: entry.timestamp,
  ...(entry.compactSummary ? { compactSummary: true as const } : {}),
  ...(entry.error ? { error: entry.error } : {}),
  ...(entry.joined ? { joined: entry.joined } : {}),
  ...(entry.type === "assistant" && endsTurn(entry.message)
    ? { turnEnd: true as const }
    : {}),
});

/**
 * Stored messages as the hub reads them, each `AskUserQuestion` answer folded
 * into its message: the reader keeps `toolUseResult` on each record, so the
 * answers need no second read of the file. Only entries whose assistant
 * message contained an `AskUserQuestion` tool_use need the sidecar attached.
 */
const withQuestionResults = (
  rows: readonly SDKSessionMessage[]
): SessionMessage[] => {
  const sidecars = new Map<string, UserQuestionResult>();
  for (const entry of rows) {
    if (entry.toolUseResult !== undefined) {
      const result = normalizeQuestionResult(entry.toolUseResult);
      if (result) {
        sidecars.set(entry.uuid, result);
      }
    }
  }
  if (sidecars.size === 0) {
    return rows.map(toEntry);
  }
  return rows.map((entry) => {
    const result = sidecars.get(entry.uuid);
    if (!result) {
      return toEntry(entry);
    }
    return {
      ...toEntry(entry),
      message: attachQuestionResult(entry.message, result),
    };
  });
};

/**
 * Whether a stored assistant message is the one its model ended the turn
 * with: Claude writes each of its lines with the message's final
 * `stop_reason`, `null` while it is still being written.
 */
const endsTurn = (message: unknown): boolean => {
  const reason = isRecord(message) ? message.stop_reason : undefined;
  return reason === "end_turn" || reason === "stop_sequence";
};

/** How Claude Code stores an interrupt in the turn it cut (core transcript-rules.ts `INTERRUPTED`). */
const INTERRUPTED_BY_USER = "[Request interrupted by user";

/** The last of the stored conversation `sessionKey`'s own messages, in order, a subagent's left out. */
const storedEnd = async (sessionKey: string): Promise<SessionStoreEntry[]> => {
  const file = await claudeSessionFile(sessionKey);
  return (file ? await transcriptEnds(file) : []).filter(
    (entry) =>
      (entry.type === "user" || entry.type === "assistant") &&
      entry.isSidechain !== true
  );
};

/**
 * Whether the stored conversation `sessionKey` stands inside a turn, by its
 * last message: one its model did not end the turn with, unless it is the
 * result of `no_reply_needed`, which ends a turn, or an interrupt's note.
 */
const storedTurnOpen = async (sessionKey: string): Promise<boolean> => {
  const said = await storedEnd(sessionKey);
  const last = said.at(-1);
  if (!last) {
    return false;
  }
  if (last.type === "assistant") {
    return !endsTurn(last.message);
  }
  const answered = blocksOf(last.message, "tool_result").map(
    (block) => block.tool_use_id
  );
  const calls = said.flatMap((entry) => blocksOf(entry.message, "tool_use"));
  return !(
    JSON.stringify(last.message).includes(INTERRUPTED_BY_USER) ||
    calls.some(
      (call) =>
        answered.includes(call.id) &&
        typeof call.name === "string" &&
        cawcoToolOf(call.name) === NO_REPLY_TOOL
    )
  );
};

const parseLine = (data: string): RingLine | undefined => {
  try {
    return RingLineSchema.parse(JSON.parse(data));
  } catch {
    return undefined;
  }
};

/**
 * How many lines back from `head` the first look at a ring's end reads. A turn
 * that is running wrote the last of them, and an idle child's notices after
 * its `result` are a handful; each look that finds nothing about a turn reads
 * four times further back, to the ring's start.
 */
const TURN_LOOK_LINES = 256;

/**
 * The permission asks still open, by request id, as a ring is read in order.
 * The CLI writes each as a `can_use_tool` control_request and the answer goes
 * to its stdin, which the ring never sees — so an ask counts as open until
 * the turn moves past it (the next assistant, user or result line: the tool
 * ran or was refused) or the CLI cancels it.
 */
const readAsk = (
  asks: Map<string, string>,
  line: RingLine | undefined,
  data: string
): void => {
  if (
    line?.type === "control_request" &&
    line.request?.subtype === "can_use_tool"
  ) {
    asks.set(String(line.request_id), data);
  } else if (line?.type === "control_cancel_request") {
    asks.delete(String(line.request_id));
  } else if (
    line?.type === "assistant" ||
    line?.type === "user" ||
    line?.type === "result"
  ) {
    asks.clear();
  }
};

class ClaudeHarness implements Harness<"claude"> {
  carrier(host: CarryHost): SessionCarry {
    return new StoreCarry(this, host, {
      carry: carrySessions,
      refusal: carryRefusal,
    });
  }
  readonly folderCarry = claudeFolderCarry;
  readonly detectStartsNothing = true;
  readonly healsFleetMcp = true;
  readonly takesSettingsRows = true;
  readonly relaunchesOnManualCompact = true;
  /** Its stored conversations are each account dir's files, read from disk. */
  readonly catalogFromServer = false;
  /** Its account dirs' sign-ins move only on a re-read of its report. */
  readonly authMovesLive = false;
  /** Why it cannot start rides its report ({@link detect}), never the adapter. */
  readonly authReason = undefined;
  /** Its sign-ins are account dirs, each reported in its report's `accounts`; no home sign-in of its own is refused. */
  readonly signInFaults: SignInFault[] = [];
  readonly subagentChange = neutralSubagentChange;
  readonly kind = "claude" as const;
  /** The Claude Code its sessions run (auth.ts), its version the version gate's own read (claude-version.ts). */
  readonly cli: HarnessCli = {
    find: claudeExecutable,
    missing: CLAUDE_NOT_INSTALLED,
    version: () => claudeHostVersion(),
  };

  /** Its sessions read their account dir at each launch; nothing of the harness holds the machine's provider accounts. */
  accountsChanged(): Promise<void> {
    return Promise.resolve();
  }

  /** Each session is its own keeper-held process; nothing of the harness's runs to end. */
  dispose(): Promise<void> {
    return Promise.resolve();
  }

  /** Its sessions' MCP clients reconnect to a restarted hub by themselves. */
  hubRestarted(): Promise<void> {
    return Promise.resolve();
  }

  /** Every turn runs in its session's own keeper-held process, which an agent's restart leaves running. */
  restartHolds(): RestartHold[] {
    return [];
  }

  readonly fleetHooks = cannot(
    "Claude Code runs the fleet's hooks itself, from the settings its launch takes; its converge's report says each"
  );

  readonly providerList = cannot(
    "Claude Code's accounts are Anthropic's alone: it lists no providers"
  );
  readonly capabilities = CLAUDE_CAPABILITIES;
  auth: AuthState = "authenticated";

  /**
   * The machine's Claude Code: installed or not, the version it says it is
   * (its `--version`, read as the capabilities probe reads it: sessions run
   * this one, which updates itself), and every account dir's sign-in, which
   * is also the machine's word on Claude (signed in when any account is). No
   * model catalog: that is each account's, which a probe of its dir reads
   * and the hub keeps (hub accounts.ts `refreshCatalog`). Its permission
   * modes are the ones its settings allow (claude-modes.ts
   * `claudeCapabilities`): Auto turned off there is no mode it reports, so
   * the hub starts nothing in it. A version below the floor is the
   * machine's sentence on why no session starts ({@link versionRefusal}).
   * Read on every report and each minute's re-read, which is where a
   * `claude update` is seen ({@link claudeHostVersion}). With no Claude Code
   * where the agent finds one (auth.ts `claudeExecutable`, the tools row's
   * own lookup) it is not installed and unauthenticated, as pi and OpenCode say
   * of theirs, and no dir is asked: there is no CLI to ask, so the report
   * carries no `accounts` and the hub leaves each dir's sign-in as it was.
   */
  async detect(): Promise<MachineHarnessReport> {
    probeStarted();
    if ((await claudeExecutable()) === undefined) {
      sawTool("claude", "missing");
      this.auth = "unauthenticated";
      return {
        harness: "claude",
        installed: false,
        auth: "unauthenticated",
        authReason: CLAUDE_NOT_INSTALLED,
        refused: "not-installed",
        capabilities: CLAUDE_CAPABILITIES,
      };
    }
    // Side by side: each is bounded on its own (`auth status` 20 s, the wait
    // for `--version` 5 s); the modes its settings allow are a file read.
    const [read, said, capabilities] = await Promise.all([
      accountReports(),
      claudeHostVersion(),
      claudeCapabilities(CLAUDE_CAPABILITIES),
    ]);
    const signins = claudeSignins(read);
    // Dirs that gave no answer leave the machine's word as it was.
    this.auth = signins.auth ?? this.auth;
    const version = said.kind === "answered" ? said.value : undefined;
    const refused = versionRefusal(said);
    // A hand update (or one the catalog ran) moves the machine's tool row too.
    if (version) {
      sawTool("claude", version);
    }
    return {
      harness: "claude",
      installed: true,
      ...(version ? { version } : {}),
      ...signins,
      ...(refused ? { authReason: refused, refused: "version" as const } : {}),
      capabilities,
    };
  }

  /**
   * The machine's keepers as every claude session reaches them, one
   * connection each, dialled lazily: a machine with no sessions never needs
   * a keeper, and the install-time error lands on the spawn that needed it
   * (with an instance to report against) rather than at import time.
   */
  readonly #keepers = new KeeperPool();

  /**
   * The children every keeper holds of Claude's. {@link adopt} takes one back
   * and {@link turnRunning} reads its ring; both stay here, and the
   * connection each read goes through is {@link sessiond}, the current
   * keeper's, which every start goes to.
   */
  readonly custody: KeeperCustody = {
    kind: "keeper",
    ...keeperCustody("claude", {
      current: () => this.sessiond(),
      endpoints: () => this.#keepers.endpoints(),
      held: () => this.#keepers.held(),
      read: (endpoint) => this.#keepers.read(endpoint),
    }),
    adopt: (spec, ctx, options) => this.adopt(spec, ctx, options),
    lastEnd: (instanceId, head) => this.#lastEnd(instanceId, head),
    turnRunning: (instanceId, head, sessionKey) =>
      this.turnRunning(instanceId, head, sessionKey),
  };

  /**
   * The current keeper's connection, which every start goes to. A dead
   * connection is dialled again, and so is one to a keeper that is draining
   * or that the machine's endpoint no longer names; the CHILDREN are
   * unaffected, which is the whole property sessiond exists to provide.
   */
  async sessiond(): Promise<SessiondClient> {
    const client = await this.#keepers.current();
    this.#swept ??= this.#sweepLaunchFiles();
    await this.#swept;
    return client;
  }

  /** This agent's one removal of the launch files of children that are gone. */
  #swept: Promise<void> | undefined;

  /**
   * The files Claude children were launched with (claude-launch-files.ts),
   * of children that no longer exist on any keeper: an agent that stopped before its child did
   * never saw that child end. Done on the first connection; a failure is
   * said and left to the next agent's start.
   */
  async #sweepLaunchFiles(): Promise<void> {
    try {
      const procs = await this.#keepers.held();
      sweepLaunchFiles(
        new Set(
          procs.flatMap((proc) => {
            const id = parseProcId(proc.procId);
            return proc.alive && id.kind === "claude" ? [id.instanceId] : [];
          })
        )
      );
    } catch (error) {
      console.warn(
        `[claude] removing the launch files of ended children failed: ${error instanceof Error ? error.message : String(error)}`
      );
    }
  }

  /**
   * Claude Code saves a tool result too large to hand the model under the
   * session's own folder in its config dir, and tells the model to read it
   * there: "Output has been saved to <config dir>/projects/<slug>/<session
   * id>/tool-results/mcp-crw-crw_scrape-….txt … Slice by character range via
   * Bash instead" (seen on 2026-10-17). So the session's id is known
   * before its boundary starts (first-session.ts `claudeLaunchSpill`). The
   * config dir and slug are the ones {@link spawn} runs it in.
   */
  async spill(
    spec: SpawnPayload,
    cwd: string,
    workspace: string
  ): Promise<{ dir: string; spec: SpawnPayload }> {
    return claudeLaunchSpill(spec, cwd, workspace, await launchAccountOf(spec));
  }

  storesOf(): Promise<undefined> {
    return Promise.resolve(undefined);
  }

  /** Its account's config dir, from what is kept of it where a clean-up took it there; none where that dir isn't the account's own now (accounts.ts `accountAway`). */
  async startsIn(ask: StartAsk): Promise<StartPlace> {
    // A start with neither is refused in words by its launch.
    const account =
      ask.accountDir || ask.homeLoginMove
        ? await launchAccountOf(ask)
        : undefined;
    const configDir = sessionConfigDir({ accountId: account ?? null });
    return {
      hears: (id) => heardIn(configDir, id),
      folder: projectSlug(await realpath(ask.cwd).catch(() => ask.cwd)),
      shut: async () =>
        (await folderShut(join(keptClaudeDir(), "projects"))) ??
        (account === undefined ? undefined : await accountAway(account)),
      store: claudeStore(configDir),
    };
  }

  async spawn(
    asked: SpawnPayload,
    given: HarnessContext
  ): Promise<HarnessSession> {
    // Each turn's end reads the account's windows shortly after.
    const ctx = withAccountReads(asked, given);
    // THE VERSION FLOOR: no Claude Code below it starts a session here, on
    // a start, a wake or a relaunch alike (all of them come through here).
    const executable = await claudeToStart();
    // The child is spawned under sessiond, unconditionally — no flag, no
    // in-process fallback (PLAN.md C7). `procId` is the instance id: stable
    // across agent restarts, which is what lets the returning agent match a
    // surviving child to the row it belongs to. It goes to the current
    // keeper; a process a retiring keeper still holds under the id is the
    // one this replaces.
    const client = await this.sessiond();
    await this.#keepers.replaceElsewhere(
      procIdFor("claude", ctx.instanceId),
      client
    );
    const account = await launchAccountOf(asked);
    // No account: the machine's own login, moving into one now.
    const place = { accountId: account ?? null };
    const configDir = sessionConfigDir(place);
    if (account) {
      // The person's own settings as they are now, their deny and ask rules
      // among them: a file they made since the account signed in is linked
      // here, and a start that can't link them runs nothing.
      await linkUserLayer(account);
    } else {
      console.info(
        `[claude] ${ctx.instanceId} runs on this machine's own login, which is moving into account ${asked.homeLoginMove?.accountId}`
      );
    }
    // Before anything of it is carried or started, by the person's settings as they are linked now.
    await checkManaged(ctx, sessionSpecOf(asked, account));
    const cwd = await realpath(ctx.cwd).catch(() => ctx.cwd);
    // A fork has its own conversation from here on, and resumes it.
    const forked = asked.resume?.fork
      ? await forkedInto(configDir, cwd, asked, asked.resume)
      : undefined;
    const spec = forked ?? asked;
    // Why the conversation it resumes is not where its CLI reads it; nothing
    // while it is: asked before the launch, and again of a CLI that ends on
    // its own ({@link processEnded}).
    const { resume } = spec;
    const missing = resume
      ? async (): Promise<Error | undefined> =>
          (await transcriptIn(configDir, resume.sessionKey, cwd))
            ? undefined
            : conversationMissing(
                "claude",
                await absentFromDir(configDir, resume.sessionKey)
              )
      : undefined;
    if (resume) {
      // A conversation goes on in the dir it runs in now: the launch that
      // places a row on its account carries it here.
      await broughtInto(configDir, {
        sessionId: resume.sessionKey,
        ...place,
        cwd,
      });
      const gone = await missing?.();
      if (gone) {
        throw gone;
      }
    }
    // The session's data is in this dir now: the hub's row says its account
    // from here on, never before the data is there.
    ctx.frame({
      type: "system",
      subtype: SESSION_DIR_READ,
      account_id: place.accountId,
    });
    const ownDenials = await ownToolDenials();
    const session = sessionSpecOf(spec, account);
    const launch = await launchFleet(session, ctx, executable);
    const pluginDirs = [
      ...launch.rules.swap.copies,
      ...(await sessionPluginDirs(session, ctx.cwd)),
    ];
    // Last, so a start refused before its process leaves the conversation as
    // it was.
    const rewound =
      resume &&
      (await resumedAt(configDir, cwd, resume, () =>
        this.#keepers.ended(procIdFor("claude", ctx.instanceId))
      ));
    const launched = new ClaudeSession(
      ctx.instanceId,
      ctx,
      ctx.cwd,
      session,
      ownDenials,
      {
        ...(missing ? { missing } : {}),
        ...(rewound ? { rewound } : {}),
        fleetMcp: launch.fleet,
        rules: launch.rules,
        ...(launch.memory ? { memory: launch.memory } : {}),
        plugins: launch.plugins,
        pluginDirs,
      },
      { client, procId: procIdFor("claude", ctx.instanceId), executable }
    );
    // Its CLI names a conversation with its first turn, and a resumed one's is
    // there already: known now, so one relaunched and left alone sleeps as
    // any other does.
    if (resume) {
      launched.sessionId = resume.sessionKey;
    }
    // A fork's is said too: whatever ends its process before anyone writes to
    // it leaves a conversation to resume.
    if (forked?.resume) {
      sessionOpened(
        ctx,
        (message) => ctx.frame(message),
        forked.resume.sessionKey,
        { cwd: ctx.cwd, ...(spec.model ? { model: spec.model } : {}) }
      );
    }
    return launched;
  }

  async reattach(
    spec: SpawnPayload,
    ctx: HarnessContext
  ): Promise<HarnessSession | undefined> {
    const { procs } = await this.custody.candidates();
    const proc = procs.find(
      (child) => child.procId === ctx.instanceId && child.alive
    );
    if (!proc) {
      return undefined;
    }
    return this.adopt(spec, ctx, {
      afterSeq: resumeCursor(procEpoch(proc.epoch, proc.pid), ctx.ingested),
      head: proc.head,
      turnOpen: spec.turnOpen === true,
      turnRunning: await this.turnRunning(
        ctx.instanceId,
        proc.head,
        spec.resume?.sessionKey
      ),
    });
  }

  /** The last `result` the child's ring holds up to `head` (`KeeperCustody.lastEnd`). */
  async #lastEnd(
    instanceId: string,
    head: number
  ): Promise<RingEnd | undefined> {
    const procId = procIdFor("claude", instanceId);
    const held = await this.#keepers.holding(procId);
    let end: RingEnd | undefined;
    if (held) {
      await readRing(held.client, procId, RING_START, head, ({ data, seq }) => {
        const line = parseLine(data);
        if (line?.type === "result" && typeof line.uuid === "string") {
          end = { seq, uuid: line.uuid };
        }
      });
    }
    return end;
  }

  /**
   * WHETHER A CHILD THAT OUTLIVED THE AGENT IS MID-TURN, as its own ring says
   * up to `head` ({@link ChildActivity}). Asked of every surviving child at
   * once, before any of them is attached, so a restarted agent never answers
   * a busy question as if the turns it has not attached yet had ended.
   *
   * The answer is the last line that says anything about a turn, so the read
   * starts near the end: {@link TURN_LOOK_LINES} back from `head`, and four
   * times further each time a look finds nothing about a turn, until it has
   * read back to the oldest line sessiond holds. A full read of every ring is
   * what an adoption does ({@link adopt}), and doing that here for 138 rings
   * at once is the very wait this answer must not sit behind. Read from the
   * keeper that holds it; one no keeper holds any more runs no turn.
   */
  async turnRunning(
    instanceId: string,
    head: number,
    sessionKey?: string
  ): Promise<boolean> {
    const held = await this.#keepers.holding(procIdFor("claude", instanceId));
    if (!held) {
      return false;
    }
    const { client } = held;
    for (let span = TURN_LOOK_LINES; ; span *= 4) {
      const from = Math.max(head - span, 0);
      const activity = new ChildActivity();
      const read = await readRing(
        client,
        procIdFor("claude", instanceId),
        from,
        head,
        (event) => activity.read(parseLine(event.data))
      );
      // Let go since it was listed: no keeper holds it, so it runs no turn.
      if (read.kind === "gone") {
        return false;
      }
      if (activity.decided) {
        return activity.turnRunning;
      }
      if (read.oldest > from + 1) {
        // Its keeper let every line go that says anything of a turn: what
        // Claude Code stored of the conversation says it.
        return !!sessionKey && (await storedTurnOpen(sessionKey));
      }
      if (from === 0) {
        return false;
      }
    }
  }

  /**
   * ATTACH (design §4.1): take over a child that outlived the agent, by
   * putting a full SDK `Query` on the same process — idle, mid-turn, or with
   * background work running. Nothing is relaunched, so nothing it runs is cut
   * off, and nothing waits: the `Query` takes sends and controls at once.
   *
   * `turnRunning` is {@link turnRunning}'s answer for this child, taken before
   * any child was attached: a running turn is this session's from the start,
   * busy as it was before the agent went away.
   *
   * The ring is read first, from {@link RING_START} through `head`, for the
   * four things only the whole backlog can say:
   *  - the permission asks the previous host left unanswered — the turn is
   *    blocked on them, and the attached `Query` must park and answer them
   *    under the CLI's own request ids (the bridge's `prelude`);
   *  - the conversation's session id, for an attached child writes no `init`
   *    until its next turn;
   *  - every send the CLI was handed, which is told to the hub
   *    ({@link MESSAGES_HELD}, `whole`): the rest of what the agent before
   *    this one was sent never reached the CLI;
   *  - the calls its turn runs ({@link RunningCalls}), which began before the
   *    line the `Query` reads on from: out of the stored conversation when the
   *    ring has let their lines go.
   *
   * The `Query` then reads from `afterSeq` — the hub's own mark, so the lines
   * the CLI wrote while no agent was reading reach the hub now, exactly once
   * (the ledger refuses what it has) — or from the oldest line the ring still
   * holds when it has let that one go, which is said ({@link linesLost}), or
   * from `head` when the hub has no mark.
   */
  async adopt(
    spec: SpawnPayload,
    given: HarnessContext,
    options: {
      afterSeq?: number;
      /** The ring's last seq as sessiond listed it. */
      head: number;
      /** The hub never heard its turn end (session.ts says it: `KeeperCustody.lastEnd`). */
      turnOpen: boolean;
      /** {@link turnRunning}'s answer for this child. */
      turnRunning: boolean;
    }
  ): Promise<HarnessSession> {
    // Each turn's end reads the account's windows shortly after, as a launch's does.
    const ctx = withAccountReads(spec, given);
    const { instanceId } = spec;
    const { head, turnRunning } = options;
    const procId = procIdFor("claude", instanceId);
    // The keeper that holds it, current or retiring: the session keeps that
    // connection for as long as its process runs there.
    const child = await this.#keepers.holding(procId);
    if (!child) {
      throw new Error(
        "This session's Claude Code process ended before CawCo could reconnect to it after a restart, so the session stopped. What you sent that it hadn't read is kept: start the session again and it goes to the new process."
      );
    }
    const { client } = child;
    // A CLI keeps the hook it was launched with for life. One whose boundary
    // hook is in the form before the workspace's script lets a command
    // through, outside the boundary, when the cawco binary it names is gone:
    // it is adopted only while that binary is there (prune keeps a version a
    // live process names), and checked again as each turn starts. A hook in
    // no form cawco wrote is never trusted.
    const launched = await launchedHook(child.pid);
    const gone = hookLost(launched, ctx.boundary !== undefined);
    if (gone) {
      await endProc(client, procId);
      throw new HeldProcessRefused(
        `This session's Claude Code runs a workspace boundary hook that cannot hold (${gone}), and a failing hook lets its commands run outside the boundary. It was stopped; resuming it starts it again with a hook that refuses instead.`
      );
    }
    const asks = new Map<string, string>();
    const hooks = new LeftHooks();
    // Every send the CLI has been handed: each command it names in a
    // lifecycle line, queued or begun.
    const handed = new Set<string>();
    // Of those, the ones it has not taken up.
    const unread = new Set<string>();
    const running = new RunningCalls();
    // The line the `Query` reads on from: it reads each later one itself.
    const heard = options.afterSeq ?? head;
    let sessionId = spec.resume?.sessionKey ?? null;
    // `head` is the listing's, taken before every earlier row was adopted; a
    // ring that has since dropped past it ends the read rather than stalling
    // every later row behind this one ({@link readRing}).
    const read = await readRing(client, procId, RING_START, head, (event) => {
      const parsed = parseLine(event.data);
      readAsk(asks, parsed, event.data);
      hooks.read(event.data);
      if (event.seq <= heard) {
        running.read(parsed);
      }
      if (
        parsed?.type === "command_lifecycle" &&
        typeof parsed.command_uuid === "string"
      ) {
        handed.add(parsed.command_uuid);
        if (parsed.state === "queued") {
          unread.add(parsed.command_uuid);
        } else {
          unread.delete(parsed.command_uuid);
        }
      }
      if (typeof parsed?.session_id === "string") {
        sessionId = parsed.session_id;
      }
    });
    // Ended and let go while it was read: no keeper holds it any more.
    if (read.kind === "gone") {
      throw new Error(`no keeper holds a live child ${procId}`);
    }
    const refused = await answerLeftHooks(client, procId, head, hooks.waiting);
    const { oldest } = read;
    if (turnRunning && oldest > 1 && sessionId) {
      running.readStored(await storedEnd(sessionId));
    }
    const replayable =
      options.afterSeq !== undefined && options.afterSeq + 1 >= oldest;
    // What the CLI was handed is all it holds: a send the agent before this
    // one had not written to it yet went with that agent. The list is whole
    // when this read saw every line the hub has not — the ring still holds
    // the line after the hub's mark, or its first line — or when no turn is
    // running, for an idle CLI takes up what it is handed at once and so
    // holds nothing unread. Said before the `Query` below replays a line, so
    // the hub decides those sends against it, and the reads replayed land on
    // what it keeps waiting.
    ctx.frame({
      type: "system",
      subtype: MESSAGES_HELD,
      held: [...handed],
      whole: replayable || oldest <= 1 || !turnRunning,
      unread: [...unread],
      ...(sessionId ? { session_id: sessionId } : {}),
    });
    // Where the `Query` reads from: the hub's mark, else the listing's
    // `head`, or the oldest line the ring holds when it no longer holds the
    // one after that — a cursor sessiond cannot serve would end the `Query`
    // on a reset.
    const start = Math.max(heard, oldest - 1);
    if (!replayable && (options.afterSeq !== undefined || start > head)) {
      ctx.frame(linesLost("Claude Code"));
    }
    // It runs under what its spawn says, read as a launch reads it
    // ({@link sessionSpecOf}): its mode goes in at construction, ahead of
    // the prelude's asks, and a fence and its caller's MCP
    // servers with it. Its account is the one its process runs on, which the
    // hub sends an attach. What only a launch uses (its flags, its fleet
    // servers, the fleet's denials it was started with) its CLI holds
    // already: nothing is spawned, so the SDK is handed the machine's
    // `claude` (auth.ts `claudeExecutable`), not the version gate's: a process that runs already is taken
    // back whatever its version, and retired at rest ({@link
    // ClaudeSession.outdated}).
    const executable = await claudeExecutable();
    if (!executable) {
      throw new Error(CLAUDE_NOT_INSTALLED);
    }
    const attached = sessionSpecOf(spec, spec.accountDir?.accountId);
    const session = new ClaudeSession(
      instanceId,
      ctx,
      ctx.cwd,
      attached,
      [],
      {
        pluginDirs: [
          ...swapOf(instanceId).copies,
          ...(await sessionPluginDirs(attached, ctx.cwd)),
        ],
      },
      {
        client,
        procId,
        executable,
        attach: {
          afterSeq: start,
          head,
          prelude: [...asks.values()],
          running,
        },
      }
    );
    session.sessionId = sessionId;
    session.refusedByRules(refused);
    session.owes(owedSkills(instanceId, handed));
    session.leftUnread(unread);
    if (typeof launched === "object") {
      session.boundedBy(launched);
    }
    if (turnRunning) {
      session.adoptTurn();
    }
    return session;
  }

  /**
   * Every stored session, in the agent's own config dir and each account's,
   * and each one kept that stands in none of them any more (claude-kept.ts):
   * the SDK never looks in an account's dir, so each is read here, from the
   * machine's index of them where a transcript has not moved
   * (catalog-index.ts).
   */
  async listSessions(dir?: string): Promise<NeutralSessionInfo[]> {
    // The dir the agent itself was started with. Scoped to a project, the SDK
    // lists it, with the project's git worktrees; unscoped, it is read here
    // like every account's dir, a few transcripts at a time.
    const sdkDir = process.env.CLAUDE_CONFIG_DIR ?? claudeHome();
    const own = dir ? await listSessions({ dir }) : [];
    const slug = dir ? projectSlug(await realpath(dir)) : null;
    const configDirs = [
      ...(dir ? [] : [sdkDir]),
      ...accountIds()
        .map(accountConfigDir)
        .filter((configDir) => configDir !== sdkDir),
    ];
    const roots = configDirs.map((configDir) => join(configDir, "projects"));
    for (const projects of roots) {
      // A transcript moving there is told to the hub, read as below
      // (catalog-index.ts).
      watchCatalogDir(projects, STORED_READER);
    }
    // Found and stat'd on the stores thread, off the loop (stores/ops.ts).
    // One kept stands in its dir too until a clean-up takes it there.
    const standing = new Set(own.map((info) => info.sessionId));
    const found = await storeWork("catalog.transcripts", {
      only: slug,
      roots: [...roots, join(keptClaudeDir(), "projects")],
    });
    const files = found.filter(({ file, sessionId }) => {
      if (file.startsWith(`${keptClaudeDir()}/`)) {
        return !standing.has(sessionId);
      }
      standing.add(sessionId);
      return true;
    });
    // Each transcript read again only when it moved (catalog-index.ts).
    const { infos } = await indexedListing(
      STORED_READER.harness,
      files,
      ({ file, sessionId }) => STORED_READER.read(file, sessionId)
    );
    const ownDated = await listingRead(own, async (info) => {
      const file = await claudeSessionFile(info.sessionId, dir);
      return {
        ...toInfo(info),
        ...(file ? startedBy(await transcriptEnds(file)) : {}),
        ...(file ? await wroteIn(file) : {}),
      };
    });
    return [...ownDated, ...infos];
  }

  async getSessionInfo(
    sessionKey: string,
    dir?: string
  ): Promise<NeutralSessionInfo | null> {
    const file = await claudeSessionFile(sessionKey, dir);
    if (!file) {
      return await notHeldHere(sessionKey);
    }
    const info = await sessionInfoAt(file, sessionKey);
    return info ? { ...toInfo(info), ...(await wroteIn(file)) } : null;
  }

  /**
   * What the stored session ran with (claude-stored-run.ts): its account is
   * the one whose config dir holds its transcript, or, kept in the
   * machine's own dir, the one signed in here as that dir's login.
   */
  async storedRun(sessionKey: string, dir?: string): Promise<StoredRun> {
    const file = await claudeSessionFile(sessionKey, dir);
    if (!file) {
      return {};
    }
    const configDir = dirname(dirname(dirname(file)));
    const info = await sessionInfoAt(file, sessionKey);
    const accounts = accountIds();
    const holder = accounts.find((id) => accountConfigDir(id) === configDir);
    let on: Pick<StoredRun, "account" | "signIn">;
    if (holder) {
      on = { account: holder };
    } else if (configDir === claudeHome()) {
      on = await homeLoginAccount(accounts);
    } else {
      on = { account: null };
    }
    return await claudeStoredRun(file, info?.cwd ?? dir, on);
  }

  async getSessionMessages(
    sessionKey: string,
    dir?: string,
    tailCount?: number,
    span: TranscriptSpan = "chain"
  ): Promise<SessionMessage[]> {
    const file = await claudeSessionFile(sessionKey, dir);
    if (!file) {
      return [];
    }
    if (span === "whole") {
      return (await readSessionWhole(file)).map(toEntry);
    }
    // A tail read scans backward from EOF and parses only the newest records;
    // without one, the whole active chain is read through the line index.
    const rows = tailCount
      ? (await readSessionEnd(file, tailCount)).messages
      : await readSessionChain(file);
    return withQuestionResults(rows);
  }

  async readTranscriptWindow(
    sessionKey: string,
    dir: string | undefined,
    ask: WindowAsk
  ): Promise<TranscriptWindow> {
    const file = await claudeSessionFile(sessionKey, dir);
    if (!file) {
      return { entries: [], older: null, newer: null };
    }
    // Parsed on the stores thread, off the loop (stores/ops.ts).
    const window = await storeWork("claude.saidWindow", { path: file, ask });
    return {
      entries: withQuestionResults(window.messages),
      older: window.older,
      newer: window.newer,
    };
  }

  async renameSession(
    sessionKey: string,
    title: string,
    dir?: string
  ): Promise<void> {
    const file = await requireSessionFile(sessionKey, dir);
    await renameSession(sessionKey, title, {
      sessionStore: transcriptStore(file),
    });
  }

  async tagSession(
    sessionKey: string,
    tag: string | null,
    dir?: string
  ): Promise<void> {
    const file = await requireSessionFile(sessionKey, dir);
    await tagSession(sessionKey, tag, { sessionStore: transcriptStore(file) });
  }

  deleteSession(
    sessionKey: string,
    _dir?: string,
    accountId?: string | null
  ): Promise<void> {
    return deleteConversation(sessionKey, accountId);
  }

  /** The machine-scoped controls Claude's harness answers: its account dirs', its fleet files' and its stored sessions'. */
  readonly machineControls: SomeControls = {
    [CONTROL_KEEP_CONVERSATIONS]: (request) => keepConversations(request),
    [CONTROL_READ_SESSION_CONTEXT]: async (key, dir) => {
      const file = await claudeSessionFile(key, dir ?? undefined);
      return file
        ? await readSessionContext(file)
        : { reason: "transcript missing" };
    },
    [READ_MEMORY_FILE]: () => readMemoryFile(),
    [READ_HOOK_SCRIPT]: (id) => readHookScript(id),
    [READ_SKILL_FILES]: (name, cwd) => readSkillFiles(name, cwd ?? undefined),
    [READ_SKILL_FOLDER]: (path) => readSkillFolder(path),
    [INSPECT_CONFIG]: (cwd) => inspectConfig(cwd ?? undefined),
    // Each change to an account dir's sign-in is one a report waits out
    // (`changingSignins`), so none says what a dir was before it.
    [CONTROL_BEGIN_ACCOUNT_LOGIN]: (account, kind) =>
      changingSignins(beginAccountLogin(account, kind)),
    [CONTROL_COMPLETE_ACCOUNT_LOGIN]: (code, account, expected) =>
      completeAccountLogin(code || null, account, expected ?? null),
    [CONTROL_FORGET_ACCOUNT]: async (account, into) => {
      await changingSignins(forgetAccount(account, into ?? null));
      return { forgotten: true };
    },
    [CONTROL_PROBE_ACCOUNT]: (account) => probeAccount(account),
    [CONTROL_FOLDER_COMMANDS]: async (cwd, account, model) =>
      folderCommands(
        cwd,
        account ?? undefined,
        await folderLaunch(cwd, model || undefined)
      ),
    [CONTROL_CHECK_ACCOUNT]: (account) => checkAccount(account),
    [CONTROL_READ_HOME_LOGIN]: () => readHomeLogin(),
    [CONTROL_MOVE_HOME_LOGIN]: (account, expected) =>
      changingSignins(moveHomeLogin(account, expected)),
    [CONTROL_JOIN_ACCOUNT_LOGIN]: (from, into, expected) =>
      changingSignins(joinAccountLogin(from, into, expected)),
  };

  /** The user layer, from whose home `~/.claude.json` and the account dirs hang, which the fleet's one cleanups read (its skills, memory, subagents and plugins are CawCo's own, core `fleetClaudeRoot`, `fleetMemoryDir`, `fleetPluginsDir`). */
  fleetHome() {
    return claudeHome();
  }

  syncFleet(
    config: import("@cawco/core/fleet").PlacedFleetConfig,
    parts: ReadonlySet<FleetPart>
  ) {
    return syncFleetConfig(config, parts);
  }

  fleetStatus() {
    return fleetStatus();
  }

  fleetHoldings() {
    return fleetHoldings();
  }
}

export const claudeHarness: Harness<"claude"> = new ClaudeHarness();
