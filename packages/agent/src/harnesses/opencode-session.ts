/**
 * One OpenCode 2.0 session as the fleet runs it: 2.0's events turned into
 * the neutral frames the dashboard folds, its sends, its gates (permission
 * asks and forms), its settings and its controls.
 *
 * 2.0 streams one event feed per server (`GET /api/event`), every event
 * naming its session (`data.sessionID`) and carrying its payload under
 * `data`. A turn is an execution: `session.execution.started`, then steps
 * (`session.step.started|ended|failed`), each streaming its text
 * (`session.text.started|delta|ended`), reasoning (`session.reasoning.*`) and
 * tool calls (`session.tool.input.started`, `.called`, `.progress`,
 * `.success|failed`), until `session.execution.succeeded|failed|interrupted`
 * (observed on 2.0.28, settled #3). A send is admitted to the session's inbox
 * (`session.inbox.enqueued`) under the message id CawCo minted for it, and
 * read when the inbox delivers it to the model (`session.inbox.delivered`).
 * The feed is live only: whatever a gap in it missed is read back over REST
 * after every reconnect ({@link OpencodeSession.reconcileGates},
 * {@link OpencodeSession.watchResumedTurn}).
 *
 * The model, its effort (the model's variant), the agent and the tools a
 * session may use are no longer a prompt's: they are the session's own, set
 * before the prompt that needs them (`POST …/model`, `…/agent`, and the whole
 * permission ruleset by `PATCH`, which replaces it, settled #9).
 */

import { createHash } from "node:crypto";
import { hostname } from "node:os";
import type { ProviderRefusal } from "@cawco/core/accounts";
import {
  atProviderLimit,
  credentialRefused,
  modelNotEnabled,
  outOfCredit,
  providerErrorOf,
  providerFault,
} from "@cawco/core/accounts";
import { ASK_USER_QUESTION, CODE_MODE_TOOL } from "@cawco/core/ask-tools";
import { type AskAnswer, FULL_SEND_ANSWER } from "@cawco/core/asks";
import type { BackoffPolicy } from "@cawco/core/backoff";
import type { RestartHold } from "@cawco/core/binary-updates";
import { readWithin } from "@cawco/core/bounded";
import { CAWCO_ENV } from "@cawco/core/cawco-env";
import { askToolOn } from "@cawco/core/cawco-tools";
import {
  ANY_TYPE,
  deniedToolsOn,
  type MayStart,
  SPAWNING_TOOLS,
  spawningToolAllowed,
} from "@cawco/core/delegate-types";
import { detach } from "@cawco/core/detach";
import { backoffSchedule } from "@cawco/core/effect/backoff-schedule";
import type { SessionInstruction } from "@cawco/core/fleet";
import { locationQuery } from "@cawco/core/gateway-paths";
import {
  EFFORT_READ,
  isQuietNote,
  movesCommands,
  offeredMode,
  type SessionCredentialInstall,
  WORK_ENDED,
} from "@cawco/core/harness";
import type { EffortLevel, ModelInfo } from "@cawco/core/harness/kinds";
import { EFFORT_LEVELS } from "@cawco/core/harness/kinds";
import type { PermissionMode } from "@cawco/core/harness/modes";
import { OPENCODE } from "@cawco/core/harness/opencode";
import { commandIn } from "@cawco/core/injected";
import { isRecord } from "@cawco/core/is-record";
import { makeKeyedLock, makeLock } from "@cawco/core/keyed-lock";
import { machineLabel } from "@cawco/core/machine-names";
import { unlistedModelRefusal } from "@cawco/core/model-names";
import { opencodeRecordFile } from "@cawco/core/paths/harnesses";
import { isUserAnswers } from "@cawco/core/question";
import { lastErrorKindOf } from "@cawco/core/relaunch";
import type {
  FleetMcpChange,
  FleetMcpTakeAnswer,
  MoveEnded,
} from "@cawco/core/session/controls";
import {
  CONTROL_CONTEXT_USAGE,
  CONTROL_INTERRUPT,
  CONTROL_MCP_FLEET_CHANGED,
  CONTROL_MCP_FLEET_HEAL,
  CONTROL_MCP_RECONNECT,
  CONTROL_MCP_STATUS,
  CONTROL_MCP_TOGGLE,
  CONTROL_RELOAD_SKILLS,
  CONTROL_SET_EFFORT,
  CONTROL_SET_MODEL,
  CONTROL_SET_PERMISSION_MODE,
  CONTROL_SUPPORTED_COMMANDS,
  CONTROL_SUPPORTED_MODELS,
} from "@cawco/core/session/controls";
import type {
  McpServerStatus,
  ModelTurnUsage,
  NeutralContentBlock,
  PermissionResult,
  SentMessage,
  SlashCommand,
  UserQuestion,
} from "@cawco/core/session-messages";
import {
  MCP_NOT_CONNECTED,
  MESSAGES_READ,
  MESSAGES_STORED,
  PROVIDER_RETRY,
  REPEATED_FAILURE,
  REPEATED_FAILURE_LIMIT,
  usageByModel,
} from "@cawco/core/session-messages";
import {
  mayNameSkill,
  personWords,
  withSkillMarkers,
} from "@cawco/core/skill-words";
import type { StandingGrant } from "@cawco/core/standing-grants";
import { readRecordSync, writeStateFileSync } from "@cawco/core/state-file";
import { withPastedText } from "@cawco/core/transcript-rules";
import { unhandled } from "@cawco/core/unhandled";
import { pricedRequest } from "@cawco/core/usage/pricing";
import { configurePage } from "@cawco/core/words/configure";
import { deniedToolWords } from "@cawco/core/words/denied-tools";
import { formWords } from "@cawco/core/words/form";
import { PERMISSION_DENIED } from "@cawco/core/words/permission-lines";
import { refusedCallWords } from "@cawco/core/words/refused-calls";
import {
  mcpNotConnectedLine,
  SERVER_STOPPED_MID_TURN,
} from "@cawco/core/words/session-ends";
import { type CommandsEnd, workWords } from "@cawco/core/words/work";
import type {
  ExperimentalMcpAddInput,
  FormInfo,
  ModelInfo as OpencodeModel,
  PermissionReplyInput,
  PermissionRequest,
  SessionMessageAssistant,
  SessionMessageInfo,
  V2Event,
} from "@opencode/client";
import { Deferred, Effect, Exit } from "effect";
import { z } from "zod";
import { CHROME_DEVTOOLS } from "../browser/door";
import { later, runPromise } from "../daemon-runtime";
import { fleetMcpAt, loadedMcpAt } from "../fleet-mcp-set";
import { readFleetMemory } from "../fleet-memory";
import { withFleetNamed } from "../fleet-named";
import type {
  HarnessContext,
  HarnessSession,
  RunningCommand,
  SessionControls,
} from "../harness";
import { HeldProcessRefused } from "../harness";
import { hostedEntry } from "../host-key";
import { forgetLaunchSkills } from "../launch-skills";
import { MCP_CONNECT_MS } from "../mcp-status";
import { noticeMessage } from "../notices";
import { placedMemoryIn } from "../placed-memory";
import { fromPromise } from "../rejected";
import { holdRestart, withRestartHold } from "../restart";
import {
  acknowledgeReplacement,
  acknowledgeSessionCredential,
} from "../session-identity";
import {
  type AskedForm,
  answeredForm,
  askedAgainAs,
  askedForm,
  type FieldSchema,
  heldAs,
} from "./asked-form";
import { opencodeCompactsAt } from "./compaction-points";
import { credentialControls } from "./credential-controls";
import {
  answerOf,
  assertPluginLoaded,
  at,
  endRun,
  endRuns,
  errorTag,
  errorText,
  inFolder,
  type McpNotConnected,
  notAnswered,
  notFound,
  notTaken,
  type OpencodeClient,
  opencodeSlashCommands,
  pluginGone,
  readOpencode,
  SEND_NOW_METADATA,
  type ServerLife,
  sessionIdOf,
  subagentsRunning,
  unreachable,
  waitForMcp,
} from "./opencode-client";
import {
  forgetOpencodeCredential,
  type HeldCredential,
  readOpencodeCredentials,
  storeOpencodeCredential,
} from "./opencode-credentials";
import {
  ASKED_BY_RULE,
  CAWCO_DENIES,
  COMMAND_UNTOLD,
  type OpencodeRule,
  SHELL_UNREAD,
} from "./opencode-rules";
import type { ServerIdentity } from "./opencode-server";
import {
  codeModeCalls,
  compactBoundary,
  compactionFailure,
  programThrew,
  summaryId,
  toolInputOf,
  toolNameOf,
  toolResultOf,
} from "./opencode-transcript";
import { refusedCallLine } from "./refused-call";
import { listedSkillFiles } from "./skill-files";

/** A session's pending gates read back: three reads, from 250 ms apart. */
const GATE_SNAPSHOTS: BackoffPolicy = {
  firstMs: 250,
  mostMs: 1000,
  giveUp: { afterTries: 3 },
};

/**
 * One OpenCode read, waited on while its answer's bytes arrive
 * (opencode-client.ts `readOpencode`): `read` gets the `{ signal }` a client
 * call takes, and `signal` (a session's lifetime, a caller's own) lets go of
 * it sooner. Recovery cancels the actual HTTP operation, never races an
 * abandoned promise. A few calls go in one `read`, each answer's bytes a
 * sign of life. Answers `unanswered` once the server went quiet (Law A).
 */
export const askOpencode = readOpencode;

/**
 * How long a turn may wait on the provider with no server event at all before
 * the wait itself is framed as a `provider_stalled` system note. Our choice:
 * the hangs seen live ran 6+ silent minutes, while first tokens on huge
 * contexts can legitimately take one or two — 3 minutes sits between "slow"
 * and "stuck". Fires at most once per wait; any server event re-arms it. A
 * turn waiting on the person (an ask parked) or on a tool call (a shell, a
 * subagent, a CawCo tool waiting on the person or the hub) is not waiting on
 * the provider, so the watch is off for that wait and starts afresh once the
 * last one ends.
 */
const STALLED_TURN_MS = 3 * 60_000;

/**
 * How long OpenCode may take to take in what is sent before it is asked
 * whether it answers at all ({@link OpencodeSession.#handedLate}). Ours:
 * taking it in is a write to its database, done in well under a second.
 */
const HANDED_LATE_MS = 15_000;

/** How often a prompt is sent when its connection breaks and the server answers again. Ours: one more is enough after a server stood still. */
const PROMPT_TRIES = 3;

const BASE62 = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";
let lastIdMs = 0;
let idCounter = 0;

/**
 * An OpenCode message id, minted here so a send can name the message it
 * becomes: the prefix, the low 6 bytes of `Date.now() * 0x1000 + counter` as
 * hex, then 14 random base62 characters — the shape OpenCode mints its own
 * in (2.0.28's `msg_135fcd6b4001…`). 2.0 takes it as the prompt's `id`, and
 * names the inbox item and the stored user message by it (observed:
 * `session.inbox.enqueued.inboxID` and the message's `id` are the id sent).
 * A send's 14 are its uuid's own ({@link sendTail}), so a send handed over
 * again is known by the message it already is.
 */
function messageId(tail = randomTail()): string {
  const now = Date.now();
  if (now !== lastIdMs) {
    lastIdMs = now;
    idCounter = 0;
  }
  idCounter += 1;
  // @limit external: OpenCode's ascending id: 12 hex characters of time, then 14 random (packages/schema/src/identifier.ts, anomalyco/opencode@697db192101b)
  const stamp = (BigInt(now) * 0x10_00n + BigInt(idCounter))
    .toString(16)
    .padStart(12, "0")
    .slice(-12);
  return `msg_${stamp}${tail}`;
}

const base62 = (bytes: Uint8Array): string =>
  Array.from(bytes, (byte) => BASE62[byte % 62]).join("");

const randomTail = (): string =>
  base62(crypto.getRandomValues(new Uint8Array(14)));

/** The last 14 characters of the id of the message send `uuid` becomes, the same each time it is handed over. */
const sendTail = (uuid: string): string =>
  base62(createHash("sha256").update(uuid).digest().subarray(0, 14));

/** Whether `messageID` is the message, or the `/compact`, that send `uuid` became, whenever it was handed over. */
export const isMessageOf = (messageID: string, uuid: string): boolean =>
  messageID.endsWith(sendTail(uuid));

/**
 * Whether a parked permission should be auto-allowed by the daemon itself.
 * A question always routes — the parent session, or the user, answers it.
 * Full Send is bypass here: bypass answers every tool ask OpenCode raises
 * (what Full Send adds, CawCo's admin writes, the hub approves).
 */
function autoAllows(
  permissionMode: string | undefined,
  kind: "question" | "tool"
): boolean {
  if (kind === "question") {
    return false;
  }
  return (
    permissionMode === "bypassPermissions" || permissionMode === "fullSend"
  );
}

/** `provider/model` or a bare model id, into its two parts. */
export const splitModel = (
  model: string
): { providerID?: string; id: string } => {
  const slash = model.indexOf("/");
  return slash < 0
    ? { id: model }
    : { providerID: model.slice(0, slash), id: model.slice(slash + 1) };
};

/**
 * The kind OpenCode gives a refusal it answers a call with (a structured
 * session error, `{ type, message }`: `provider.no-route`, `provider.auth`,
 * …); none for anything else.
 */
const refusalType = (error: unknown): string | undefined =>
  isRecord(error) && typeof error.type === "string" ? error.type : undefined;

const WHITESPACE_RE = /\s+/u;
const MCP_USAGE = "Usage: /mcp connect|disconnect <server>";

/** A send's text, and the person's words in it (core skill-words.ts `personWords`). */
interface Worded {
  readonly said: readonly string[];
  readonly text: string;
}

/** The person's words `said` past the command the first of them opens with: what stands in its arguments. */
const argsSaid = ([opening = "", ...rest]: readonly string[]): string[] =>
  [commandIn(opening)?.args ?? opening, ...rest]
    .map((words) => words.trim())
    .filter(Boolean);

/**
 * How many tokens one request to the model may send: its input limit where
 * the catalog gives one below its context, else its context.
 */
const requestWindow = (limit: { context: number; input?: number }): number =>
  limit.input ? Math.min(limit.input, limit.context) : limit.context;

/** A model as the fleet lists it, with its effort scale (its variants) and the tokens a request may send. */
const modelRow = (model: OpencodeModel): ModelInfo => {
  const supportedEffortLevels = EFFORT_LEVELS.filter((level) =>
    model.variants.some((variant) => variant.id === level)
  );
  return {
    value: `${model.providerID}/${model.id}`,
    displayName: model.name,
    ...(supportedEffortLevels.length
      ? { supportsEffort: true, supportedEffortLevels }
      : {}),
    ...(requestWindow(model.limit)
      ? { contextWindow: requestWindow(model.limit) }
      : {}),
  };
};

/**
 * Every model the server's active providers offer at `directory` (2.0's
 * `GET /api/model` lists only active providers' models), plus a `default`
 * row naming the model the server runs when a session names none
 * (`GET /api/model/default`), so a spawn that picks no model still names one.
 * Models come from plugins, so a location just booted lists none until they
 * load, and since 2.4.0 these reads do not wait for them ("Right after
 * startup these endpoints answer with whatever has loaded",
 * anomalyco/opencode#63814): read once they are ({@link assertPluginLoaded}).
 */
export async function opencodeCatalog(
  client: OpencodeClient,
  directory: string,
  life: ServerLife,
  provider?: string
): Promise<ModelInfo[]> {
  await assertPluginLoaded(client, directory, life);
  const scope = at(directory);
  const [listed, fallback] = await Promise.all([
    client.model.list(scope),
    client.model.default(scope),
  ]);
  const models = listed.data
    .filter(
      (model) =>
        model.enabled &&
        model.status !== "deprecated" &&
        (provider === undefined || model.providerID === provider)
    )
    .map(modelRow);
  const named = fallback.data
    ? `${fallback.data.providerID}/${fallback.data.id}`
    : undefined;
  const resolved = named
    ? models.find((row) => row.value === named)
    : undefined;
  return resolved
    ? [
        ...models,
        { ...resolved, value: "default", resolvedModel: resolved.value },
      ]
    : models;
}

/**
 * The server's events no session acts on, its own ({@link
 * OpencodeSession.handle}) or a subagent's under it
 * ({@link OpencodeSession.handleChild}): each is passed over before either
 * reads it, so a type OpenCode adds is one line here.
 */
const PASSED_OVER = [
  "agent.updated",
  "artifact.updated",
  "command.updated",
  "config.updated",
  "credential.switched",
  "credential.updated",
  "experimental.job.updated",
  "experimental.mcp.event",
  "experimental.push.updated",
  "experimental.space.deleted",
  "experimental.space.resync",
  "experimental.space.updated",
  "filesystem.changed",
  "installation.update-available",
  "installation.updated",
  "integration.updated",
  "location.shutdown",
  "mcp.resources.changed",
  "mcp.status.changed",
  "model.updated",
  "models-dev.refreshed",
  "persistent-pty.added",
  "persistent-pty.removed",
  "persistent-pty.updated",
  "plugin.updated",
  "project.updated",
  "provider.updated",
  "pty.created",
  "pty.deleted",
  "pty.exited",
  "pty.updated",
  "reference.updated",
  "server.connected",
  "session.agent.selected",
  "session.archived",
  "session.asset.added",
  "session.asset.removed",
  "session.asset.updated",
  "session.compaction.delta",
  "session.created",
  "session.deleted",
  "session.forked",
  "session.idle",
  "session.inbox.cancelled",
  "session.inbox.delivery.changed",
  "session.instructions.updated",
  "session.metadata.updated",
  "session.model.selected",
  "session.moved",
  "session.permissions",
  "session.renamed",
  "session.revert.cleared",
  "session.revert.committed",
  "session.revert.staged",
  "session.shell.ended",
  "session.shell.started",
  "session.skill.activated",
  "session.status",
  "session.step.first-token",
  "session.step.streamed",
  "session.synthetic",
  "session.tool.durable",
  "session.tool.input.delta",
  "session.tool.input.ended",
  "session.unarchived",
  "session.usage.updated",
  "session.viewed",
  "shell.created",
  "shell.deleted",
  "shell.exited",
  "skill.updated",
  "tui.command.execute",
  "tui.prompt.append",
  "tui.session.select",
  "tui.toast.show",
  "vcs.branch.updated",
  "websearch.updated",
  "worktree.resolved",
  "worktree.updated",
] as const satisfies readonly V2Event["type"][];

const PASSED_OVER_TYPES: ReadonlySet<string> = new Set(PASSED_OVER);

/** Whether `event` is one no session acts on ({@link PASSED_OVER}). */
const passedOver = (
  event: V2Event
): event is Extract<V2Event, { type: (typeof PASSED_OVER)[number] }> =>
  PASSED_OVER_TYPES.has(event.type);

/** One permission rule of the session's whole set. */
const deny = (action: string): OpencodeRule => ({
  action,
  resource: "*",
  effect: "deny",
});

/** Why a workspace's session gets no further, CawCo's plugin not seen to run in its folder. */
const unguardedWords = (why: string): string =>
  `OpenCode does not run CawCo's plugin in this folder (${why}), and a workspace's session runs nothing without it.`;

/**
 * OpenCode 2.0's denial of each tool a denied-tool list names (the fleet
 * baseline, a delegate type's, a spawn's), written in Claude's names: one
 * session rule per OpenCode action (core delegate-types.ts `deniedToolsOn`), `deny` over
 * every resource. 2.0 drops a tool so denied from the model's list (and from
 * Code Mode's catalog) and refuses a call to it (settled #9: "A rule
 * `{action, resource:"*", effect:"deny"}` drops the tool from the list
 * entirely"). Names OpenCode has no tool for are left out; the hub refuses
 * them on an OpenCode type.
 */
export const opencodeDenyRules = (denied: readonly string[]): OpencodeRule[] =>
  deniedToolsOn(OPENCODE.kind, denied).tools.map((action) => deny(action));

/**
 * The CawCo tools that start or steer other sessions a session that may
 * start `mayStart` is denied, by OpenCode's names for them (core
 * `spawningToolAllowed`): every one for a leaf that starts nothing.
 */
const deniedSpawningTools = (mayStart: readonly string[]): string[] =>
  [...SPAWNING_TOOLS]
    .filter((name) => !spawningToolAllowed(name, mayStart))
    .map((name) => `cawco_${name}`);

/** What OpenCode makes of a server's name in its tools' ids. */
const MCP_NAME_UNSAFE = /[^a-zA-Z0-9_-]/gu;

/** How long a session's read of its location's MCP servers may take ({@link mcpOutside}). */
const MCP_LIST_READ_MS = 65_000;

/** Each location's fleet MCP changes, taken one session after another ({@link OpencodeSession}). */
const takingMcp = makeKeyedLock();

/**
 * The tools of every MCP server the location has outside `reached` (a
 * fenced session's CawCo alone, a starting set's servers), denied
 * (`<server>_*`): 2.0.29 drops such a tool from the turn and from Code
 * Mode's catalog and refuses a call to it, and gives the model a server's
 * instructions only while one of its tools is not denied (mcp/instructions.ts
 * `McpInstructions.load`). The list is the location's MCP servers, read each
 * time a turn is about to run, and every server the fleet has for the
 * folder, so one a sign-in adds while the turn runs is held off too.
 */
const mcpOutside = async (
  client: OpencodeClient,
  directory: string,
  reached: ReadonlySet<string>
): Promise<OpencodeRule[]> => {
  const listed = await readWithin(MCP_LIST_READ_MS, (signal) =>
    client.mcp.list(at(directory), { signal })
  );
  switch (listed.kind) {
    case "answered":
      return [
        ...new Set([
          ...listed.value.data.map((server) => server.name),
          ...Object.keys(await fleetMcpAt(directory)),
        ]),
      ]
        .filter((name) => !reached.has(name))
        .map((name) => deny(`${name.replace(MCP_NAME_UNSAFE, "_")}_*`));
    case "unanswered":
      throw new Error(
        `A session held to some MCP servers runs no turn before it reads which ones its folder has: ${notAnswered("the location's MCP servers", listed)}`
      );
    default:
      unhandled("read", listed);
  }
};

/** What a session's location has to run by name: its commands, and its skills by id and by file. */
interface KnownCommands {
  commands: Set<string>;
  /** Each skill's SKILL.md, by name. */
  files: Map<string, string>;
  /** Each skill's id, by name. */
  skills: Map<string, string>;
}

/**
 * The skill rule every session runs under, the static policy's
 * (opencode.ts `STATIC_POLICY`) and again after a starting set's allowances
 * ({@link skillAllowlist}), so a set never lifts it: no `wf-*` skill runs.
 */
export const NO_WORKFLOW_SKILLS: OpencodeRule = {
  action: "skill",
  resource: "wf-*",
  effect: "deny",
};

/**
 * A starting set's skills as session rules: every skill denied, then each
 * named one allowed, the last rule that matches deciding (2.0.29
 * `Permission.evaluate`). The model's skill listing holds only the skills
 * these leave allowed (skill/instructions.ts `SkillInstructions.load`,
 * through `Skill.available`), the skill tool stays offered while the last
 * `skill` rule is not a deny over `*` (tool.ts `whollyDisabled`), and a call
 * to any other skill is refused (tool/plugin/skill.ts `permission.assert`).
 * A skill is named by its id, its folder's name.
 */
const skillAllowlist = (skills: readonly string[]): OpencodeRule[] => [
  deny("skill"),
  ...skills.map((resource): OpencodeRule => ({
    action: "skill",
    resource,
    effect: "allow",
  })),
  NO_WORKFLOW_SKILLS,
];

/** The key prefix of a role memory document's entry ({@link instructionEntries}). */
const ROLE_ENTRY = "cawco-role.";

/** The most an instruction entry's value may be, in JSON bytes (2.0.28's `Ohe=262144`, settled #11). */
// @limit external: OpenCode 2.0.28's instruction entry limit, `Ohe=262144` JSON bytes (the comment above names it)
const INSTRUCTION_ENTRY_MAX = 262_144;

/** What an instruction key may not hold (settled #11: `^[a-z0-9][a-z0-9._-]*$`). */
const ENTRY_KEY_UNSAFE = /[^a-z0-9._-]+/gu;

/** The entry key of a fleet memory document, under `kind`: `cawco-role.roles-orchestrator.md`. */
const memoryEntryKey = (kind: "role" | "project", path: string): string =>
  `cawco-${kind}.${path.toLowerCase().replace(ENTRY_KEY_UNSAFE, "-")}`;

/** The entry key of the fleet's main memory ({@link instructionEntries}). */
const FLEET_MEMORY_ENTRY = "cawco-fleet.memory";

/**
 * Every instruction entry a session holds: the fleet's main memory, as the
 * fleet sync last wrote it in CawCo's own file (fleet-memory.ts), which no
 * `opencode` the person starts reads; its project's memory documents, as
 * CawCo placed them in its folder for every session there (agent fleet.ts
 * `placedMemoryIn`), which OpenCode does not read itself; and its role's
 * memory documents, which it launched with ({@link SpawnPayload.instructions}).
 * A project's `AGENTS.md` OpenCode reads itself, so it is no entry; another
 * harness's instruction files are none of its. Each is an entry CawCo puts
 * on the session (`session.instructions.entry.put`, settled #11).
 */
const instructionEntries = async (
  directory: string,
  instructions: readonly SessionInstruction[]
): Promise<Record<string, string>> => {
  const placed = await placedMemoryIn(directory);
  const memory = (await readFleetMemory())?.trim();
  return {
    ...(memory ? { [FLEET_MEMORY_ENTRY]: memory } : {}),
    ...Object.fromEntries(
      placed.map(({ path, content }) => [
        memoryEntryKey("project", path),
        content,
      ])
    ),
    ...Object.fromEntries(
      instructions.map(({ path, content }) => [
        memoryEntryKey("role", path),
        content,
      ])
    ),
  };
};

/**
 * Writes `kept` to `file` once something in it is over. Nothing's end waits on
 * that: a disk that takes no write is said, and the file is right again at its
 * next write. An agent that starts before then finds there what has ended, and
 * looks at how it did.
 */
const writeOver = (file: string, kept: unknown): void => {
  try {
    writeStateFileSync(file, JSON.stringify(kept));
  } catch (error) {
    console.warn(
      `[opencode] ${file} still names what has ended: ${errorText(error)}`
    );
  }
};

/**
 * The OpenCode sessions with a turn this agent opened and has not ended: the
 * hub is waiting on each for its `result`. On disk because an agent restart
 * loses the process that would have sent it; the process that reattaches the
 * session reads it here, and ends that turn from the server's own history if
 * the server finished it meanwhile (see `watchResumedTurn`).
 */
const OPEN_TURNS_PATH = opencodeRecordFile("open-turns.json");
let openTurns: Set<string> | undefined;

const loadOpenTurns = (): Set<string> => {
  openTurns ??= new Set(
    readRecordSync(OPEN_TURNS_PATH, z.array(z.string())) ?? []
  );
  return openTurns;
};

/** Records that `sessionId`'s turn is open (the hub is owed its end) or closed. */
const markTurn = (sessionId: string, open: boolean): void => {
  const ids = loadOpenTurns();
  if (open === ids.has(sessionId)) {
    return;
  }
  const next = new Set(ids);
  // Commit before publishing the result: no deferred write can be lost at restart.
  if (open) {
    next.add(sessionId);
    writeStateFileSync(OPEN_TURNS_PATH, JSON.stringify([...next]));
  } else {
    next.delete(sessionId);
    writeOver(OPEN_TURNS_PATH, [...next]);
  }
  openTurns = next;
};

/** Whether an earlier process left `sessionId` with a turn it never ended. */
export const turnWasOpen = (sessionId: string): boolean =>
  loadOpenTurns().has(sessionId);

/**
 * Each OpenCode session's work running in the background
 * (`OpencodeSession` `#background`), by its OpenCode session id. On disk
 * because the jobs run on in the server across an agent restart, and the
 * process that reattaches the session reads them here
 * (`inheritBackground`), then drops those whose completion note the server
 * stored meanwhile (`reconcileBackground`).
 */
const BACKGROUND_PATH = opencodeRecordFile("background.json");
let backgroundJobs: Map<string, readonly string[]> | undefined;

const loadBackground = (): Map<string, readonly string[]> => {
  backgroundJobs ??= new Map(
    Object.entries(
      readRecordSync(
        BACKGROUND_PATH,
        z.record(z.string(), z.array(z.string()))
      ) ?? {}
    )
  );
  return backgroundJobs;
};

/** Records `sessionId`'s background jobs as they stand; none drops its entry. */
const keepBackground = (sessionId: string, jobs: ReadonlySet<string>): void => {
  const next = new Map(loadBackground());
  if (jobs.size > 0) {
    next.set(sessionId, [...jobs]);
    writeStateFileSync(
      BACKGROUND_PATH,
      JSON.stringify(Object.fromEntries(next))
    );
  } else if (next.delete(sessionId)) {
    writeOver(BACKGROUND_PATH, Object.fromEntries(next));
  }
  backgroundJobs = next;
};

/** The commands `sessionId` left running that a send moved aside on server `procId`. */
export const movedAsideBy = (sessionId: string, procId: string): MovedAside[] =>
  (loadBackground().get(sessionId) ?? []).flatMap((job) => {
    const aside = movedAsideOf(job);
    return aside?.server === procId ? [aside] : [];
  });

/**
 * `sessionId` is deleted, or all it ran in the background was ended with it:
 * its entry goes, and its next start looks for none of it.
 */
export const forgetBackground = (sessionId: string): void => {
  keepBackground(sessionId, new Set());
};

/**
 * How a turn the stream missed ended, from what history holds after its
 * prompt: the outcome its `idle` message records; for a turn 1.x ran and
 * 2.0 converted, which keeps no `idle`, its last answer completed (ended on
 * `stop` with no error) or failed; anything else was cut with its server.
 * Undefined is a turn that succeeded.
 */
const missedTurnEnd = (
  after: readonly SessionMessageInfo[]
):
  | { subtype: string; is_error: boolean; errors?: string[] }
  | "cut"
  | undefined => {
  const idle = after.findLast(
    (row): row is Extract<SessionMessageInfo, { type: "idle" }> =>
      row.type === "idle"
  );
  if (idle) {
    if (idle.outcome === "succeeded") {
      return;
    }
    return idle.outcome === "interrupted"
      ? { subtype: "aborted", is_error: false }
      : {
          subtype: "error_during_execution",
          is_error: true,
          errors: [idle.error ? errorText(idle.error) : "The turn failed."],
        };
  }
  const last = after.findLast(
    (row): row is SessionMessageAssistant => row.type === "assistant"
  );
  if (last?.error) {
    return {
      subtype: "error_during_execution",
      is_error: true,
      errors: [errorText(last.error)],
    };
  }
  return last?.time.completed && last.finish === "stop" ? undefined : "cut";
};

/**
 * How a turn closes when not as `success`: its subtype and errors, and
 * `atLimit` when the provider refused it at the account's limit,
 * `outOfCredit` when for want of credit, `modelRefused` when the account
 * may not use the turn's model, `providerFault` when the provider failed it
 * on its own side (core `providerFault`).
 */
interface TurnClosing {
  atLimit?: true;
  /** The provider refused the credential (core `credentialRefused`). */
  credentialRefused?: true;
  errors?: string[];
  is_error: boolean;
  /** With {@link atLimit}: when that limit resets, epoch ms, as the provider's answer named it. */
  limitResetsAt?: number;
  modelRefused?: true;
  outOfCredit?: true;
  providerFault?: true;
  serverStopped?: true;
  subtype: string;
}

/**
 * Why the provider refused an account's turn, which ends it: its limit, its
 * credit, or the turn's model not enabled for it (core `atProviderLimit`,
 * `outOfCredit`, `modelNotEnabled`).
 */
type AccountRefusal = "limit" | "credit" | "access";

/** What the session's line says of each refusal as it ends the turn on it. */
const REFUSAL_LINES: Record<AccountRefusal, string> = {
  limit: "its account's usage limit refused the request",
  credit: "its account's credit refused the request",
  access: "its account may not use this model",
};

/** A refusal's flags on a turn's result. */
type RefusalFlags = Pick<
  TurnClosing,
  | "atLimit"
  | "credentialRefused"
  | "modelRefused"
  | "outOfCredit"
  | "providerFault"
>;

/** Each refusal's flag on the turn's result. */
const REFUSAL_FLAGS: Record<AccountRefusal, RefusalFlags> = {
  limit: { atLimit: true },
  credit: { outOfCredit: true },
  access: { modelRefused: true },
};

/**
 * A refusal as OpenCode structures it, read as the provider's: its sort,
 * status, and the provider's own error code and type in the body it
 * answered (core `providerErrorOf`).
 */
const providerRefusal = (error: {
  response?: { body: string };
  status?: number;
  type: string;
}): ProviderRefusal => ({
  type: error.type,
  ...(error.status === undefined ? {} : { status: error.status }),
  ...providerErrorOf(error.response?.body),
});

/** How a turn the provider's refusal of its account ended closes: an error, flagged by why. */
const refusedClosing = (refusal: {
  kind: AccountRefusal;
  resetsAt?: number | undefined;
  words: string;
}): TurnClosing => ({
  subtype: "error_during_execution",
  is_error: true,
  errors: [refusal.words],
  ...REFUSAL_FLAGS[refusal.kind],
  ...(refusal.kind === "limit" && refusal.resetsAt !== undefined
    ? { limitResetsAt: refusal.resetsAt }
    : {}),
});

/** Why the provider refused an account's turn, which ends it; none when it doesn't. */
const refusalOf = (refusal: ProviderRefusal): AccountRefusal | undefined => {
  if (outOfCredit(refusal)) {
    return "credit";
  }
  if (modelNotEnabled(refusal)) {
    return "access";
  }
  return atProviderLimit(refusal) ? "limit" : undefined;
};

/** The refusal flags a turn's closing carries, each only where it is set. */
const refusalFlagsOn = (closing: TurnClosing | undefined): RefusalFlags => ({
  ...(closing?.atLimit ? { atLimit: true } : {}),
  ...(closing?.credentialRefused ? { credentialRefused: true } : {}),
  ...(closing?.outOfCredit ? { outOfCredit: true } : {}),
  ...(closing?.modelRefused ? { modelRefused: true } : {}),
  ...(closing?.providerFault ? { providerFault: true } : {}),
});

/** The flags a turn's result carries for the provider's refusal of it. */
const refusalFlags = (kind: AccountRefusal | undefined): RefusalFlags =>
  kind ? REFUSAL_FLAGS[kind] : {};

/** A message's blocks, by their key (`text:<n>`, `reasoning:<n>`, `tool:<id>`), in the order they began. */
interface MessageBlocks {
  keys: string[];
  /** The blocks already drawn whole; each is drawn once. */
  published: Set<string>;
}

/** A block's place among its message's, taken on first sight. */
const blockIndex = (blocks: MessageBlocks, key: string): number => {
  const index = blocks.keys.indexOf(key);
  return index === -1 ? blocks.keys.push(key) - 1 : index;
};

/** A subagent's own pipeline state, kept apart from its parent's. */
interface ChildState {
  messages: Map<string, MessageBlocks>;
  toolInputs: Map<string, unknown>;
  toolNames: Map<string, string>;
  toolsEmitted: Map<string, "called" | "resolved">;
}

/**
 * What a turn's assistant messages spent, by message id: the tokens priced on
 * their own at the step's start (`at`). OpenCode's own `cost` is not read: it
 * is its estimate at its catalog's rates, "not what the provider actually
 * bills" (https://github.com/anomalyco/opencode/issues/44224).
 */
interface StepUsage {
  at: number;
  tokens: ModelTurnUsage;
}

const EMPTY_TOKENS = {
  input: 0,
  output: 0,
  reasoning: 0,
  cache: { read: 0, write: 0 },
};

/** The `metadata.kind` of the form OpenCode's own `question` tool asks with. */
const QUESTION_FORM = "question";

type OpencodeField = FormInfo["fields"][number];

/**
 * What OpenCode files an MCP server's form under: no session, but the folder
 * its connection is for, as the server doesn't say which session's call it
 * asks in (v2.6.7 packages/core/src/mcp/index.ts
 * `GLOBAL_ELICITATION_SESSION_ID`). CawCo puts it to one there
 * (opencode.ts `#formHolder`).
 */
export const NO_SESSION = "global";

/** A form with the person: OpenCode's id for it, and what its answers are held to. */
interface ParkedForm {
  readonly card: AskedForm;
  readonly id: string;
  /** The keys of its fields that name a page to open. */
  readonly pages: readonly string[];
  /** The session OpenCode filed it under: this one, a subagent of its, or none ({@link NO_SESSION}). */
  readonly sessionID: string;
  /** The call it was asked in. */
  readonly toolUseId?: string;
}

/** A field's choices, as {@link askedForm} takes them. */
const titledOptions = (
  options: readonly { description?: string; label: string; value: string }[]
) =>
  options.map(({ description, label, value }) => ({
    const: value,
    description,
    title: label,
  }));

/** A bound as a number; none for one OpenCode's wire writes as a word (`Infinity`), which bounds nothing. */
const finite = (bound: number | string | undefined): number | undefined =>
  typeof bound === "number" && Number.isFinite(bound) ? bound : undefined;

/** What a field takes, as the forms of every agent say it: `asks` for its card, `holds` (JSON Schema) for its answer. One that takes the person's own words beside its choices holds them to no list. */
const fieldSchemas = (
  field: Exclude<OpencodeField, { type: "external" }>
): { asks: FieldSchema; holds: Record<string, unknown> } => {
  const { default: filled, description, title } = field;
  const own = { default: filled, description, title };
  switch (field.type) {
    case "string": {
      const { custom, format, maxLength, minLength, options, pattern } = field;
      const oneOf = options?.length ? titledOptions(options) : undefined;
      const text = { type: "string", format, maxLength, minLength } as const;
      return {
        asks: { ...own, ...text, oneOf },
        holds: { ...text, pattern, ...(custom ? {} : { oneOf }) },
      };
    }
    case "multiselect": {
      const { custom, maxItems, minItems, options } = field;
      const anyOf = titledOptions(options);
      const many = { type: "array", maxItems, minItems } as const;
      return {
        asks: { ...own, ...many, items: { anyOf } },
        holds: { ...many, items: custom ? { type: "string" } : { anyOf } },
      };
    }
    case "integer":
    case "number": {
      const { maximum, minimum, type } = field;
      const number = {
        type,
        maximum: finite(maximum),
        minimum: finite(minimum),
      };
      return { asks: { ...own, ...number }, holds: number };
    }
    case "boolean":
      return { asks: { ...own, type: "boolean" }, holds: { type: "boolean" } };
    default:
      return unhandled("form field", field);
  }
};

/** The answer the card gives a page's field, which OpenCode takes as `true`. */
const OPENED = "opened";

interface ShownField {
  asks: FieldSchema;
  field: Pick<
    Exclude<OpencodeField, { type: "external" }>,
    "key" | "required" | "when"
  >;
  holds: Record<string, unknown>;
}

/** OpenCode's form as the card asks it: every field a person can answer, and each page it wants opened. */
const cardOf = (form: FormInfo): AskedForm => {
  const shown = form.fields.flatMap((field): ShownField[] => {
    if (field.type === "external") {
      const done = [{ const: OPENED, title: formWords.opened }];
      return [
        {
          asks: {
            description: formWords.openPage(field.url),
            oneOf: done,
            title: field.title ?? formWords.page,
            type: "string",
          },
          field: { key: field.key, required: true },
          holds: { oneOf: done, type: "string" },
        },
      ];
    }
    return field.hidden ? [] : [{ field, ...fieldSchemas(field) }];
  });
  const { message, server } = form.metadata ?? {};
  // Through JSON, which leaves out what a field does not say.
  const holds: unknown = JSON.parse(
    JSON.stringify({
      type: "object",
      properties: Object.fromEntries(
        shown.map((one) => [one.field.key, one.holds])
      ),
    })
  );
  let schema: z.ZodType;
  try {
    schema = z.fromJSONSchema(isRecord(holds) ? holds : {});
  } catch {
    // A pattern only OpenCode reads: its own check judges the answers.
    schema = z.looseObject({});
  }
  return askedForm(
    shown.map(({ asks, field }) => ({
      key: field.key,
      required: field.required ?? false,
      schema: asks,
      when: field.when,
    })),
    schema,
    typeof server === "string" && typeof message === "string"
      ? formWords.asks(server, message)
      : undefined
  );
};

type FormAnswer = Record<string, string | number | boolean | string[]>;

/** What goes back to OpenCode for a form: its answers, or why it was declined. */
type FormReply = { answer: FormAnswer } | { message: string | undefined };

/** A card's answers as OpenCode's fields take them; a page is acknowledged. */
const formContent = (
  { pages }: ParkedForm,
  content: Record<string, unknown>
): FormAnswer => ({
  ...FORM_ANSWER.parse(content),
  ...Object.fromEntries(pages.map((key) => [key, true])),
});

const FORM_ANSWER = z.record(
  z.string(),
  z.union([z.string(), z.number(), z.boolean(), z.array(z.string())])
);

const isShell = (action: string): boolean =>
  OPENCODE.tools.shell.some((one) => one === action);

/** What marks an ask CawCo raises to save a rule ({@link OpencodeSession.#saveRule}); OpenCode takes any id that starts with `per`. */
const SAVE_ASK_PREFIX = "per_cawco_";

/** Characters OpenCode reads as a pattern in a saved resource (its `Wildcard.match`), with no way to write them as themselves. */
const PATTERN = /[*?]/u;

/** The end of the resource OpenCode asks about a folder by: everything in it. */
const WHOLE_FOLDER = /\/\*$/u;

/** The one project OpenCode keeps every repository with no commit and no remote in (its `Project.ID.global`): a rule saved there reaches them all. */
const SHARED_PROJECT = "global";

/**
 * The rule an "Always allow" saves for `asked`: the very resources it asks
 * about, where OpenCode's own `always` saves the patterns in the ask's `save`,
 * which are wider (`echo *` for `echo hi`, `*` for an edit of one file: its
 * shell tool's `parse.ts` and file-write.ts, 2.3.0). Nothing when OpenCode
 * offers none, or when a command or a path would be read as a pattern
 * (`rm *.log`, {@link PATTERN}). A resource that is a pattern in OpenCode's
 * own ask (`/tmp/x/*` for a folder, `*` for an MCP server's tool) is saved
 * as it stands.
 */
const rememberable = ({
  action,
  resources,
  save,
}: PermissionRequest): readonly string[] | undefined => {
  const literal = isShell(action) || action === "edit";
  return save?.length &&
    resources.length > 0 &&
    !(literal && resources.some((one) => PATTERN.test(one)))
    ? resources
    : undefined;
};

/** One saved resource as the card names it. */
const savedGrant = (
  { action, metadata, resources }: PermissionRequest,
  resource: string,
  scope: StandingGrant["scope"]
): StandingGrant => {
  if (isShell(action)) {
    return resources.length === 1 &&
      resource === (metadata?.command ?? resource)
      ? { kind: "command", scope }
      : { kind: "rule", rule: `${action}(${resource})`, scope };
  }
  if (action === "edit") {
    return { kind: "file", path: resource, scope };
  }
  if (action === "external_directory") {
    return { kind: "folder", path: resource.replace(WHOLE_FOLDER, ""), scope };
  }
  return {
    kind: "rule",
    rule: resource === "*" ? action : `${action}(${resource})`,
    scope,
  };
};

/** The session's settings as the server holds them, so each is sent only when it changes. */
interface Applied {
  agent?: string;
  model?: string;
  rules?: string;
}

export interface OpencodeSessionOptions {
  account: string | undefined;
  /** The settings it was created or last opened with. */
  applied: Applied;
  client: OpencodeClient;
  ctx: HarnessContext;
  /** Tools denied to this session (fleet, type and spawn), as session rules. */
  deniedRules: OpencodeRule[];
  directory: string;
  effort?: EffortLevel;
  /** Its commands in the background ended on the server it runs on, and the session told of it for its next turn. */
  endLeft: (why: Exclude<CommandsEnd, "stopped">) => Promise<void>;
  /** The harness's own work before a dispatch: its server up, the session on it, and busy there from now when the dispatch is `forTurn`. */
  handOver: <A>(forTurn: boolean, send: () => Promise<A>) => Promise<A>;
  /** The message ids its server's inbox holds as it opens: admitted before, and never read. */
  inbox: readonly string[];
  instanceId: string;
  /** Its scoped memory documents ({@link SpawnPayload.instructions}); none on an attach. */
  instructions?: readonly SessionInstruction[];
  /**
   * Returns true while the harness's config gate holds this session's sends.
   * `joinsTurn`: the send goes into a turn running on the session's server,
   * which a server being retired does not hold.
   */
  isConfigGateHeld: (joinsTurn?: boolean) => boolean;
  /** The signs of life of the server `client` answers on, as a wait on it hears them. */
  lifeOf: (client: OpencodeClient) => ServerLife;
  /** The delegate types it may start (core `MayStart`); absent, any. */
  mayStart?: MayStart;
  /** Why its server answered that it holds no such thing (`error`): the conversation gone, or that error in words. */
  missing: (error: unknown) => Promise<Error>;
  model: string | undefined;
  /**
   * The only MCP servers it reaches, CawCo's among them: a fenced session's
   * CawCo alone, a starting set's servers (core `SpawnPayload.startingSet`).
   * Absent: every server its location has.
   */
  onlyServers?: readonly string[];
  /** The only skills it lists and loads, its starting set's; absent, every skill its location has. */
  onlySkills?: readonly string[];
  onRelease: () => void;
  permissionMode: PermissionMode | undefined;
  /** Whether the server says this session is running a turn now. */
  readActivity: () => Promise<boolean>;
  /**
   * The location's readiness: CawCo's plugin loaded, CawCo's MCP server
   * connected and every other server settled. No prompt or command reaches
   * the server before it; a location that never gets there fails the session
   * with why. It answers the servers that did not connect, which the session
   * says once, at its first dispatch.
   */
  ready: Promise<McpNotConnected[]>;
  registerChild: (childId: string, callID: string) => void;
  /** The server the session runs on now: what its commands run under. */
  server: () => Pick<ServerIdentity, "pid" | "procId">;
  /** Whether the server the session runs on ended, or ends now: what failed on it failed with it. */
  serverLost: () => Promise<boolean>;
  sessionId: string;
  /** The forms open in its folder that OpenCode filed under no session ({@link NO_SESSION}), read as it is taken back. */
  sharedForms: (forms: readonly FormInfo[]) => void;
  /** The skills it loads natively before its first prompt, in order; none for a session reattached mid-turn. */
  skills: readonly string[];
  /**
   * A turn ended on `provider` (its last model step's): refused by it with
   * `refusal` (an execution failed `provider.auth`, in the provider's words,
   * and not a refusal of the turn's model alone, core `modelNotEnabled`),
   * or answered (undefined). The harness keeps it as a sign-in's fault.
   */
  turnOutcome: (provider: string, refusal: string | undefined) => void;
  /** The workspace whose Linux view's own server it runs in; undefined: one on the host. */
  view: string | undefined;
}

/** A tool's live end (`session.tool.success` or `.failed`) as its result block. */
const endedToolResult = (
  event: Extract<
    V2Event,
    { type: "session.tool.success" | "session.tool.failed" }
  >,
  tool: string,
  input: unknown
): ReturnType<typeof toolResultOf> =>
  toolResultOf(
    event.data.id,
    tool,
    input,
    event.type === "session.tool.success"
      ? { content: event.data.content, metadata: event.data.metadata }
      : { error: event.data.error },
    event.type === "session.tool.failed"
  );

/** What raises or settles an ask: a tool's permission, or a form. */
export type GateEvent = Extract<
  V2Event,
  {
    type:
      | "form.cancelled"
      | "form.created"
      | "form.replied"
      | "permission.asked"
      | "permission.replied";
  }
>;

const GATES: ReadonlySet<string> = new Set([
  "form.cancelled",
  "form.created",
  "form.replied",
  "permission.asked",
  "permission.replied",
] satisfies GateEvent["type"][]);

/** Whether `event` raises or settles an ask. */
export const isGate = (event: V2Event): event is GateEvent =>
  GATES.has(event.type);

/** What a subagent is called on its asks until OpenCode has said what it was started as. */
const SUBAGENT = "Subagent";

/** A command a send of the person's moved aside (opencode-plugin-module.ts `asideShell`). */
interface MovedAside {
  /** CawCo's plugin's id of it, which its answer and its end's note name. */
  id: string;
  /** The server it runs on, by its keeper's name: its plugin alone knows of it, and tells its end. */
  server: string;
  /** OpenCode's own id of it, where OpenCode runs it and not a workspace's executor: past its call's timeout OpenCode tells its end. */
  shellID: string | undefined;
}

/** {@link MovedAside} as a session's `#background` holds it, `aside:<server>:<id>[:<shellID>]`; undefined for any other job. */
const movedAsideOf = (job: string): MovedAside | undefined => {
  const [kind, server, id, shellID] = job.split(":");
  return kind === "aside" && server && id ? { id, server, shellID } : undefined;
};

/** What the session was told background job `job` is called. */
const idOfJob = (job: string): string =>
  movedAsideOf(job)?.id ?? job.slice(job.indexOf(":") + 1);

/** Whether a note with `metadata` tells the end of background job `job` ({@link OpencodeSession} `#background`). */
const tellsEndOf = (
  metadata: Record<string, unknown> | undefined,
  job: string
): boolean => {
  const aside = movedAsideOf(job);
  switch (metadata?.source) {
    case "cawco-shell":
      return aside !== undefined && aside.id === metadata.id;
    case "shell":
      return aside
        ? aside.shellID !== undefined && aside.shellID === metadata.shellID
        : job === `shell:${metadata.shellID}`;
    case "subagent":
      return job === `subagent:${metadata.childID}`;
    default:
      return false;
  }
};

/** A shell command a session left running in the background. */
export interface CommandBehind {
  id: string;
  /** Its name among the session's jobs ({@link OpencodeSession.jobsLost}). */
  job: string;
  /** The server it runs on, of one moved aside ({@link MovedAside}); undefined for one OpenCode's servers are asked of by its `id`. */
  server: string | undefined;
}

export class OpencodeSession implements HarnessSession {
  /** Set when the agent attaches to a session its server already held (opencode.ts). */
  attached: () => void = () => undefined;
  readonly harness = "opencode" as const;

  /** Its folder moves: the commands it runs there end now, as its server would run them on, and the session reads which in the note that ends them. */
  async endedForMove(): Promise<MoveEnded> {
    await this.#endCommands("moved");
    return { tasks: [] };
  }

  /** Nothing of it that prints to a file of its own runs outside a turn: none goes on without its process. */
  runsOn(): Promise<RunningCommand[]> {
    return Promise.resolve([]);
  }

  /** OpenCode tells its shell apart by no variable. */
  readonly shellMark = undefined;

  /** What it left running in the background, which stays on the server it runs on. */
  heldForLater(): RestartHold[] {
    return this.#background.size > 0
      ? [{ reason: "command", ids: [...this.#background].map(idOfJob) }]
      : [];
  }

  /** Not known: OpenCode's word of work left running carries no start. */
  heldSince(): number | undefined {
    return undefined;
  }

  /** Whether CawCo's plugin keeps what it does inside a workspace. */
  get bounded(): boolean {
    return this.#ctx.workspace !== undefined;
  }

  /** Why CawCo's plugin is not seen to run in its folder now; undefined when it is. */
  #pluginGone(): Promise<string | undefined> {
    return askOpencode((options) =>
      pluginGone(this.#client, this.#directory, options)
    )
      .then((read) => answerOf(read, "whether CawCo's plugin runs"))
      .catch(errorText);
  }

  /**
   * CawCo's plugin runs in its folder no longer: it ends here, refused for
   * good, with `why`, and its subagents, `children`, with it. OpenCode itself
   * refuses each call of it from the first, as a subagent's end wakes the
   * session that started it, by a rule its next start replaces
   * ({@link #applySettings}).
   */
  async unguarded(why: string, children: readonly string[]): Promise<void> {
    const sessionID = this.#opencodeSessionId();
    // Nothing it does from here is a turn of its own: its end is the refusal.
    this.#lifetime.abort();
    this.#clearStallTimer();
    this.#turnOpen = false;
    this.#onRelease();
    const ended = await Promise.allSettled([
      this.#client.session.update({ sessionID, permissions: [deny("*")] }),
      ...children.map((child) =>
        this.#client.session.interrupt({ sessionID: child })
      ),
    ]);
    ended.push(...(await Promise.allSettled([this.#cutTurn()])));
    for (const one of ended) {
      if (one.status === "rejected") {
        console.warn(
          `[opencode] ${this.instanceId}: ending it without CawCo's plugin: ${errorText(one.reason)}`
        );
      }
    }
    this.#ctx.refused?.(
      new HeldProcessRefused(
        `${unguardedWords(why)} The session was stopped; its next message starts it again.`
      )
    );
  }

  /** Its server runs the one OpenCode version CawCo runs, checked as it starts. */
  outdated(): Promise<undefined> {
    return Promise.resolve(undefined);
  }

  /** Its server's process: what its commands run under (agent left-running.ts). */
  processId(): Promise<number | undefined> {
    return Promise.resolve(this.#server().pid);
  }

  /**
   * The process of the server it runs on ended, whatever ended it: this
   * handle ends with it, as any other agent's ends with its own process. A
   * turn it was in was cut, and is said as that death (`died`), so the hub
   * hands it back, which opens the session on the next server; at rest
   * nothing was cut, and its next message opens it there. What it was sent
   * and never read goes back to the hub either way. What it ran in the
   * background ended with the server ({@link tellEndedWithServer}).
   */
  serverEnded(signal: string | undefined, why: Error): void {
    const cut = this.turnInFlight;
    this.#lifetime.abort();
    this.#parkedAsks.clear();
    this.#runningTools.clear();
    this.#clearStallTimer();
    // The hub's to hand back from here, not the next handle's to end.
    this.#turnOpen = false;
    this.#busyValue = false;
    this.#onRelease();
    if (cut) {
      this.#ctx.died?.(signal, why);
    }
    this.#ctx.busy(false);
    this.#ctx.closed?.();
  }
  sessionId: string | null;
  readonly instanceId: string;
  /** The CawCo account this session runs on, whose own server it runs in; undefined: the machine's. */
  readonly account: string | undefined;
  /** The workspace it works in, on whichever server; undefined: none. */
  readonly workspace: string | undefined;
  /**
   * The workspace whose Linux view's own server it runs in, for its account
   * (opencode.ts `#ensureView`); undefined: the account's or the machine's.
   */
  readonly view: string | undefined;
  readonly #ctx: HarnessContext;
  #client: OpencodeClient;
  readonly #directory: string;
  readonly #sharedForms: OpencodeSessionOptions["sharedForms"];
  #model: string | undefined;
  #effort: EffortLevel | undefined;
  #permissionMode: PermissionMode | undefined;
  readonly #applied: Applied;
  readonly #deniedRules: OpencodeRule[];
  readonly #onlyServers: ReadonlySet<string> | undefined;
  readonly #onlySkills: readonly string[] | undefined;
  /** The delegate types it may start (core `MayStart`); absent, any. */
  readonly #mayStart?: MayStart;
  /** The instruction entries put on the session, by key, as the hash of the value put. */
  readonly #instructions = new Map<string, string>();
  /** Its scoped memory documents, as it launched with them; none on an attach. */
  readonly #scopedInstructions: readonly SessionInstruction[];
  /** The entries the session holds that are not its role's: read off it at the first sync ({@link #syncInstructions}), kept in step after. */
  #placedEntries: Set<string> | undefined;
  readonly #registerChild: (childId: string, callID: string) => void;
  readonly #turnOutcome: (
    provider: string,
    refusal: string | undefined
  ) => void;
  /** The provider of the open turn's last model step: whose answer or refusal its end is. */
  #turnProvider: string | undefined;
  readonly #endLeft: OpencodeSessionOptions["endLeft"];
  readonly #onRelease: () => void;
  readonly #isConfigGateHeld: (joinsTurn?: boolean) => boolean;
  readonly #readActivity: () => Promise<boolean>;
  readonly #lifeOf: (client: OpencodeClient) => ServerLife;
  readonly #server: OpencodeSessionOptions["server"];
  readonly #serverLost: () => Promise<boolean>;
  readonly #missing: (error: unknown) => Promise<Error>;
  /** The messages the inbox held as this handle opened, each until its send is handed over again ({@link #messageOf}). */
  readonly #admitted: Set<string>;
  /** The {@link #admitted} delivered to the model before their sends came again: read as they come. */
  readonly #readAhead = new Set<string>();
  /** `send` made once the session is ready for it, on the server it goes to (opencode.ts `#handOver`). */
  readonly #handOver: <A>(
    send: () => Promise<A>,
    forTurn?: boolean
  ) => Promise<A>;
  /** Its location's readiness ({@link OpencodeSessionOptions.ready}), on the server it opened on or one it was moved to, whichever is first. */
  readonly #location = Deferred.makeUnsafe<McpNotConnected[], unknown>();
  readonly #lifetime = new AbortController();
  /** The MCP servers that did not connect, by name, said for this start of the session. */
  readonly #mcpSaid = new Set<string>();

  #lastTokens = EMPTY_TOKENS;
  /** The tokens the session's last answered request sent: its context then. */
  #lastSent: number | undefined;
  /** What each assistant message of the open turn spent, by message id. */
  readonly #steps = new Map<string, StepUsage>();
  /** What the process's earlier turns cost, priced as their `turnUsage` was. */
  #costBase = 0;
  /** Each assistant message's blocks, for their places and so each is drawn once. */
  readonly #messages = new Map<string, MessageBlocks>();
  /** When OpenCode began each assistant message, by id, as a history read dates its entries. */
  readonly #created = new Map<string, string>();
  /** Each tool call's name and input, by call id, from its start. */
  readonly #toolNames = new Map<string, string>();
  readonly #toolInputs = new Map<string, unknown>();
  /** OpenCode's id of the command each running `shell` call started, by the call's: its progress says it (2.6.7). */
  readonly #shellIds = new Map<string, string>();
  readonly #toolsEmitted = new Map<string, "called" | "resolved">();
  /** A Code Mode program's calls drawn and not yet answered; closed with the turn when no answer comes. */
  readonly #codeModeOpen = new Set<string>();
  /** The reasoning block whose live block is open, so it is closed exactly once. */
  #openThinking: string | null = null;
  /** The kind of each inbox item, by id, so a delivered send is read and a compaction is not. */
  readonly #inbox = new Map<string, string>();
  /**
   * Each `/compact` send admitted to the inbox, by the compaction's inbox id:
   * read when OpenCode delivers that compaction ({@link #compact}).
   */
  readonly #compactions = new Map<string, string>();
  /** Where OpenCode compacts this session on its own, as its last turn started ({@link #readCompactsAt}). */
  #compactsAt: number | undefined;
  /**
   * The session's work running in the background ({@link #backgrounded}),
   * by job: a shell command (`shell:<shellID>`) or a subagent
   * (`subagent:<child session id>`), until its completion note
   * ({@link #backgroundEnded}). Each one's end starts a turn of its own.
   */
  readonly #background = new Set<string>();
  /** An interrupt is under way: the turn it cuts ends with none of its commands left to wake the session. */
  #interrupting: boolean;
  /** A compaction is under way, by its message id. */
  #compacting: string | undefined;
  #busyValue = false;
  get #busy(): boolean {
    return this.#busyValue;
  }
  /** Live turn transitions outrank status/history snapshots already in flight. */
  #turnRevision = 0;
  /** Busy since {@link reattachedMidTurn}, on the server's word alone, until {@link watchResumedTurn} has read the turn again. */
  #reattachedBusyValue = false;
  get #reattachedBusy(): boolean {
    return this.#reattachedBusyValue;
  }
  /** The last provider-retry note surfaced, so a repeating retry says it once. */
  #lastRetryNote = "";
  /** The message id of the prompt this process sent that the open turn answers. */
  #turnPrompt: string | undefined;
  /** The assistant message the turn ends on, as its `result` is keyed. */
  #completion: { uuid: string; timestamp?: string } | undefined;
  #recoveringTurnValue = false;
  get #recoveringTurn(): boolean {
    return this.#recoveringTurnValue;
  }
  #sleepAfterRecoveryValue = false;
  get #sleepAfterRecovery(): boolean {
    return this.#sleepAfterRecoveryValue;
  }
  #open = false;
  /**
   * The provider's refusal the open turn ends on, once asked to stop: at
   * the account's usage limit, for want of credit, or of its model.
   */
  #limitRefusal:
    | { kind: AccountRefusal; resetsAt: number | undefined; words: string }
    | undefined;
  /** Armed while a turn waits on the provider without any server event; see STALLED_TURN_MS. */
  /** Ends the stall notice's wait, while one is armed. */
  #stallTimer: (() => void) | undefined;
  /** When its server's silence was said; undefined since that server last gave a sign of life. */
  #silenceSaid: number | undefined;
  /**
   * The events of a session reattached mid-turn, kept until its turn so far
   * is read back ({@link watchResumedTurn}): a call's end names neither its
   * tool nor its input, which only its start said.
   */
  #unreadEvents: V2Event[] | undefined;
  /** The open turn's asks parked with the person, until each is settled. */
  readonly #parkedAsks = new Set<string>();
  /** The open turn's tool calls running, from `session.tool.called` to their end. */
  readonly #runningTools = new Set<string>();
  /** Sends held while the config gate is up, each under the message id it will become; `note` is CawCo's quiet note ({@link #keepNote}). */
  readonly #queue: {
    text: string;
    files: { uri: string; name: string }[];
    messageID: string;
    note?: true;
    /** The person's words in it (core skill-words.ts `personWords`). */
    said: readonly string[];
    uuid: string;
  }[] = [];
  /** The quiet notes stored in the session's inbox, by message id: said read as they were stored ({@link #keepNote}), so their delivery says nothing. */
  readonly #keptNotes = new Set<string>();
  /**
   * The sends that steer the session (core `movesCommands`), by the
   * message id each becomes: each is admitted marked ({@link SEND_NOW_METADATA}),
   * and CawCo's plugin moves the session's running shell commands aside for it.
   */
  readonly #sendsNow = new Set<string>();
  /** Prompts on their way into the inbox, one at a time in the order sent ({@link #prompt}). */
  readonly #admissions = makeLock();
  /** The held send being admitted, until its POST returns. */
  #draining: string | undefined;
  #commands: Promise<KnownCommands> | null = null;
  /** The forms parked with the person, by the id each is asked under ({@link askedAgainAs}). */
  readonly #questions = new Map<string, ParkedForm>();
  readonly #seenGates = new Set<string>();
  /** The running calls an ask was raised for: one refused that is not here was refused with nobody asked ({@link #sayRefused}). */
  readonly #askedCalls = new Set<string>();
  readonly #resolvedGates = new Set<string>();
  /** The session each open permission ask is of, this one or a subagent's, by the ask: it is answered in that session, and ends with that session's run. */
  readonly #askedBy = new Map<string, string>();
  /** The rule each open ask's "Always allow" saves, by its id ({@link rememberable}); an ask with none is allowed once. */
  readonly #rememberable = new Map<
    string,
    Pick<PermissionRequest, "action"> & { resources: readonly string[] }
  >();
  readonly #gateFailures = new Set<string>();
  #reconciling: Promise<void> | undefined;
  /** Subagent sessions, by the id of the `subagent` call that started them. */
  readonly #boundCalls = new Set<string>();
  readonly #childInfo = new Map<string, { agent?: string; title?: string }>();
  readonly #childState = new Map<string, ChildState>();

  constructor(options: OpencodeSessionOptions) {
    this.instanceId = options.instanceId;
    this.account = options.account;
    this.workspace = options.ctx.workspace;
    this.view = options.view;
    this.#ctx = options.ctx;
    this.#client = options.client;
    this.sessionId = options.sessionId;
    this.#directory = options.directory;
    this.#sharedForms = options.sharedForms;
    this.#model = options.model;
    this.#effort = options.effort;
    this.#permissionMode = options.permissionMode;
    this.#applied = { ...options.applied };
    this.#deniedRules = options.deniedRules;
    this.#onlyServers = options.onlyServers && new Set(options.onlyServers);
    this.#onlySkills = options.onlySkills;
    this.#mayStart = options.mayStart;
    this.#scopedInstructions = options.instructions ?? [];
    this.#registerChild = options.registerChild;
    this.#turnOutcome = options.turnOutcome;
    this.#endLeft = options.endLeft;
    this.#interrupting = false;
    this.#onRelease = options.onRelease;
    this.#isConfigGateHeld = options.isConfigGateHeld;
    this.#readActivity = options.readActivity;
    this.#lifeOf = options.lifeOf;
    this.#server = options.server;
    this.#serverLost = options.serverLost;
    this.#missing = options.missing;
    this.#admitted = new Set(options.inbox);
    /** A start that cannot take work fails the session with why, unless its server ended under it ({@link serverEnded}); the send that met it fails with it. */
    const takesNoWork = async (error: unknown): Promise<never> => {
      const reason = new Error(
        `This OpenCode session takes no work: ${error instanceof Error ? error.message : String(error)}`,
        { cause: error }
      );
      if (!(await this.#endedWithServer())) {
        this.#ctx.failed(reason);
      }
      throw reason;
    };
    // No prompt or command reaches the server before its location is ready:
    // a location whose plugin is missing or whose CawCo MCP server does not
    // connect fails the session with why, and every send it was handed fails
    // with it. Any other server that did not connect is said once, and the
    // session runs without it.
    // Awaited at dispatch, never at publication (bb65de38: publishing must
    // not wait on cold MCP servers).
    // A session handed to another server meanwhile is ready there
    // ({@link mcpUnconnected}), whatever becomes of the server it left: one
    // that dials an MCP gateway its agent no longer serves never connects,
    // and is ended once the session has moved.
    options.ready.then(
      (unconnected) =>
        Deferred.doneUnsafe(this.#location, Exit.succeed(unconnected)),
      (error: unknown) => Deferred.doneUnsafe(this.#location, Exit.fail(error))
    );
    // The promise edge of its location's readiness.
    const admitted = runPromise(Deferred.await(this.#location)).catch(
      takesNoWork
    );
    // Its rejection is a send's, at dispatch; unawaited it is not unhandled.
    admitted.catch(() => undefined);
    // The skills it starts with load once, at its first dispatch, after its
    // settings and instructions and before what that dispatch sends: the
    // session is published by then, which its harness's dispatch checks it
    // is. A skill that does not load fails the session with why, and every
    // send it was handed fails with it.
    let skillsLoaded: Promise<void> | undefined;
    this.#handOver = (send, forTurn = true) =>
      this.#handedLate(async () => {
        const unconnected = await admitted;
        return await options.handOver(forTurn, async () => {
          await this.#sayUnconnected(unconnected);
          await this.#applySettings();
          await this.#syncInstructions();
          skillsLoaded ??= this.#loadSkills(options.skills).catch(takesNoWork);
          await skillsLoaded;
          return await send();
        });
      });
  }

  /** A turn is open: the hub is owed its end (a `result` frame). Recorded on disk as well. */
  get #turnOpen(): boolean {
    return this.#open;
  }
  set #turnOpen(open: boolean) {
    this.#turnRevision += 1;
    if (!open) {
      this.#turnPrompt = undefined;
    }
    if (open !== this.#open) {
      this.#open = open;
      if (this.sessionId) {
        markTurn(this.sessionId, open);
      }
    }
  }

  get directory(): string {
    return this.#directory;
  }

  /**
   * The session was moved (a handoff onto a new generation) to a server
   * where its location is ready: a send that waits on the one it left waits
   * no more. The servers that did not connect there are each said once, as
   * at its start.
   */
  mcpUnconnected(unconnected: McpNotConnected[]): Promise<void> {
    Deferred.doneUnsafe(this.#location, Exit.succeed([]));
    return this.#sayUnconnected(unconnected);
  }

  /** Dispatch custody, not an independent server-idle heuristic. */
  get turnInFlight(): boolean {
    return this.#busy || this.#turnOpen;
  }

  /** The sends this process holds that the server has not admitted. An agent restart loses them. */
  get unhanded(): number {
    return this.#queue.length;
  }

  tables(): Record<string, number> {
    return {
      opencodeMessages: this.#messages.size,
      opencodeCreated: this.#created.size,
      opencodeTools: this.#toolsEmitted.size + this.#toolNames.size,
      opencodeSteps: this.#steps.size,
      opencodeInbox: this.#inbox.size,
      opencodeGates: this.#seenGates.size + this.#resolvedGates.size,
      opencodeChildren: this.#childInfo.size + this.#childState.size,
      opencodeBoundCalls: this.#boundCalls.size,
      opencodeBackground: this.#background.size,
    };
  }

  /** What this handle still owes or holds: a turn, sends not yet admitted, or work it left in the background, whose end wakes it and which its server's end would end: a sleep waits for it, as on every other harness. */
  holding(forMove?: boolean): string | undefined {
    if (this.turnInFlight || this.#reattachedBusy || this.#recoveringTurn) {
      return "a turn is running";
    }
    if (this.#queue.length > 0 || this.#draining) {
      return "a send is waiting to be read";
    }
    // For a move it is {@link heldForLater}'s to say.
    return this.#background.size > 0 && !forMove
      ? `${this.#background.size} background task(s) it started are still running`
      : undefined;
  }

  /** Says the effort this session sends ({@link EFFORT_READ}), or null for the model's own default. */
  sayEffort(): void {
    this.#ctx.frame({
      type: "system",
      subtype: EFFORT_READ,
      effort: this.#effort ?? null,
    });
  }

  /** Rebinds this session to a new server generation; the session keeps its id and history. */
  rebindClient(client: OpencodeClient): void {
    this.#client = client;
    this.#commands = null;
    // A new generation holds what the session's server keeps (its settings,
    // its entries), so they are what this process last put; read again only
    // if a later change differs.
  }

  /** Called by the harness after a config reload completes: the held sends go now. */
  configGateLifted(): void {
    this.#drainQueue();
  }

  // ------------------------------------------------------------ settings

  /**
   * The whole permission ruleset the session runs on: its starting set's
   * skills, the tools no session has, those its role leaves out, its denials,
   * and the MCP servers it does not reach. The set's allowances go first, so a
   * denial after them still wins.
   */
  async #rules(): Promise<OpencodeRule[]> {
    return [
      ...(this.#onlySkills
        ? skillAllowlist(this.#onlySkills)
        : [NO_WORKFLOW_SKILLS]),
      ...CAWCO_DENIES,
      // Absent: a hub from before every spawn carried its row's list, for
      // a session nobody delegated (core `SpawnPayload.mayStart`).
      ...deniedSpawningTools(this.#mayStart ?? [ANY_TYPE]).map(deny),
      ...this.#deniedRules,
      ...(this.#onlyServers
        ? await mcpOutside(this.#client, this.#directory, this.#onlyServers)
        : []),
    ];
  }

  /** The model reference the session asks for, its effort the model's variant; none when the session names no provider. */
  #modelRef():
    { providerID: string; id: string; variant?: string } | undefined {
    const ref = this.#model ? splitModel(this.#model) : undefined;
    return ref?.providerID
      ? {
          providerID: ref.providerID,
          id: ref.id,
          ...(this.#effort ? { variant: this.#effort } : {}),
        }
      : undefined;
  }

  /**
   * The session's model, agent and permissions made what this session runs
   * on, each only when it changed: 2.0 takes none of them on a prompt. The
   * permission set goes whole (`PATCH` replaces it, settled #9).
   */
  async #applySettings(): Promise<void> {
    const sessionID = this.#opencodeSessionId();
    const model = this.#modelRef();
    const wanted = model ? JSON.stringify(model) : undefined;
    const agent = this.#permissionMode === "plan" ? "plan" : "build";
    const permissions = await this.#rules();
    const rules = JSON.stringify(permissions);
    const applied = await askOpencode(async (options) => {
      if (model && wanted !== this.#applied.model) {
        await this.#client.session.switchModel({ sessionID, model }, options);
        this.#applied.model = wanted;
      }
      if (agent !== this.#applied.agent) {
        await this.#client.session.switchAgent({ sessionID, agent }, options);
        this.#applied.agent = agent;
      }
      if (rules !== this.#applied.rules) {
        await this.#client.session.update({ sessionID, permissions }, options);
        this.#applied.rules = rules;
      }
    });
    switch (applied.kind) {
      case "answered":
        return;
      case "unanswered":
        throw new Error(
          notAnswered("the session's model, agent and permissions", applied)
        );
      default:
        unhandled("read", applied);
    }
  }

  /**
   * The project's memory documents and its role's, as they are now, put on
   * the session as its instruction entries ({@link instructionEntries}); a
   * changed file is put again, and 2.0 announces the change at the next step
   * boundary (settled #11). CawCo is the only writer of a session's entries,
   * so every entry it holds that is no longer one of these is taken off, read
   * off the session itself the first time, as an agent that attached to it
   * knows nothing it put; its role's stay for its life, as they were given at
   * its launch. A file larger than an entry may hold is the turn's refusal,
   * with its size.
   */
  async #syncInstructions(): Promise<void> {
    const sessionID = this.#opencodeSessionId();
    const entries = await instructionEntries(
      this.#directory,
      this.#scopedInstructions
    );
    const synced = await askOpencode(async (options) => {
      this.#placedEntries ??= new Set(
        (
          await this.#client.experimental.session.instructions.entry.list(
            { sessionID },
            options
          )
        )
          .map((entry) => entry.key)
          .filter((key) => !key.startsWith(ROLE_ENTRY))
      );
      const placed = this.#placedEntries;
      for (const key of [...placed]) {
        if (!(key in entries)) {
          await this.#client.experimental.session.instructions.entry.remove(
            { sessionID, key },
            options
          );
          placed.delete(key);
          this.#instructions.delete(key);
        }
      }
      for (const [key, value] of Object.entries(entries)) {
        const hash = createHash("sha256").update(value).digest("hex");
        if (this.#instructions.get(key) === hash) {
          continue;
        }
        const bytes = Buffer.byteLength(JSON.stringify(value));
        if (bytes > INSTRUCTION_ENTRY_MAX) {
          throw new Error(
            `${key} is ${bytes} bytes as an OpenCode instruction entry; OpenCode takes at most ${INSTRUCTION_ENTRY_MAX}.`
          );
        }
        await this.#client.experimental.session.instructions.entry.put(
          { sessionID, key, value },
          options
        );
        this.#instructions.set(key, hash);
        if (!key.startsWith(ROLE_ENTRY)) {
          placed.add(key);
        }
      }
    });
    switch (synced.kind) {
      case "answered":
        return;
      case "unanswered":
        throw new Error(
          notAnswered("the session's instruction entries", synced)
        );
      default:
        unhandled("read", synced);
    }
  }

  // ------------------------------------------------------------- events

  /** Routes one event of this session into neutral frames. */
  // biome-ignore lint/complexity/noExcessiveCognitiveComplexity: one switch over 2.0's session event union
  handle(event: V2Event): void {
    const sid =
      event.type === "form.created"
        ? event.data.form.sessionID
        : sessionIdOf(event.data);
    if (sid !== this.sessionId) {
      return;
    }
    if (this.#unreadEvents) {
      this.#unreadEvents.push(event);
      return;
    }
    // Any event off the wire is a sign of life: only a truly silent turn trips the stall notice.
    this.#silenceSaid = undefined;
    this.#noteServerActivity();
    if (passedOver(event)) {
      return;
    }
    switch (event.type) {
      case "session.inbox.enqueued":
        this.#inbox.set(event.data.inboxID, event.data.item.type);
        if (event.data.item.type === "synthetic") {
          this.#backgroundEnded(event.data.item.payload.metadata);
        }
        // A send behind a running tool call is delivered at that call's end,
        // or at once when it is the person's own words and the call is one
        // CawCo's plugin moves aside for it (opencode-plugin-module.ts `asideShell`).
        // OpenCode's own move to the background (`POST
        // /api/session/:id/background`) tells the model "User requested that
        // active blocking work be moved to the background" (OpenCode 2.0.29,
        // and its dev branch's anomalyco/opencode/packages/core/src/session.ts `background`), so
        // CawCo never asks it.
        break;
      case "session.inbox.delivered": {
        // The model is given the send now: it is read. A synthetic note is
        // no one's send; a compaction is its `/compact`'s ({@link #compact}).
        const kind = this.#inbox.get(event.data.inboxID) ?? "user";
        this.#inbox.delete(event.data.inboxID);
        const compact = this.#compactions.get(event.data.inboxID);
        this.#compactions.delete(event.data.inboxID);
        const note = this.#keptNotes.delete(event.data.inboxID);
        if ((kind === "user" && !note) || compact) {
          this.#ctx.frame({
            type: "system",
            subtype: MESSAGES_READ,
            read: [compact ?? event.data.inboxID],
            session_id: this.sessionId ?? undefined,
          });
        }
        if (this.#admitted.has(event.data.inboxID)) {
          this.#readAhead.add(event.data.inboxID);
        }
        if (this.#draining === event.data.inboxID) {
          this.#draining = undefined;
        }
        break;
      }
      case "session.execution.started":
        this.#turnProvider = undefined;
        this.#turnRevision += 1;
        this.#busyValue = true;
        this.#turnOpen = true;
        this.#ctx.busy(true);
        detach(this.#readCompactsAt(), "where OpenCode compacts");
        // Sends a retiring server's hold kept while the session was idle join
        // the turn it has started there.
        this.#drainQueue();
        break;
      case "session.step.started": {
        this.#turnProvider = event.data.model.providerID;
        const id = event.data.assistantMessageID;
        const started = new Date(event.data.started);
        const timestamp = started.toISOString();
        this.#created.set(id, timestamp);
        this.#completion = { uuid: id, timestamp };
        this.#steps.set(id, {
          at: started.getTime(),
          tokens: {
            model: `${event.data.model.providerID}/${event.data.model.id}`,
            input: 0,
            output: 0,
            cacheRead: 0,
            cacheWrite: 0,
            costUsd: 0,
          },
        });
        break;
      }
      case "session.step.ended":
      case "session.step.failed": {
        const { tokens } = event.data;
        const step = this.#steps.get(event.data.assistantMessageID);
        if (step && tokens) {
          // 2.0's `input` leaves out the cached tokens, which are added back
          // for what the request sent; a request that failed sent none.
          step.tokens = pricedRequest(
            step.tokens.model,
            {
              input: tokens.input,
              output: tokens.output,
              reasoning: tokens.reasoning,
              cacheRead: tokens.cache.read,
              cacheWrite: tokens.cache.write,
            },
            step.at
          );
          this.#lastTokens = tokens;
          const sent = tokens.input + tokens.cache.read + tokens.cache.write;
          if (sent > 0) {
            this.#lastSent = sent;
          }
        }
        break;
      }
      case "session.text.started":
        this.#closeThinking();
        blockIndex(
          this.#blocksOf(event.data.assistantMessageID),
          `text:${event.data.ordinal}`
        );
        break;
      case "session.text.delta":
        this.#closeThinking();
        // Named with its message, so a reply re-sent whole replaces it.
        this.#ctx.frame({
          type: "stream_event",
          session_id: this.sessionId ?? undefined,
          message_id: event.data.assistantMessageID,
          event: {
            type: "content_block_delta",
            delta: { type: "text_delta", text: event.data.delta },
          },
        });
        break;
      case "session.text.ended":
        this.#publish(
          event.data.assistantMessageID,
          `text:${event.data.ordinal}`,
          { type: "text", text: event.data.text }
        );
        break;
      case "session.reasoning.started":
        this.#openThinkingBlock(
          event.data.assistantMessageID,
          `reasoning:${event.data.ordinal}`
        );
        break;
      case "session.reasoning.delta":
        this.#openThinkingBlock(
          event.data.assistantMessageID,
          `reasoning:${event.data.ordinal}`
        );
        this.#thinkingFrame(
          {
            type: "content_block_delta",
            delta: { type: "thinking_delta", thinking: event.data.delta },
          },
          event.data.assistantMessageID
        );
        break;
      case "session.reasoning.ended": {
        const key = `${event.data.assistantMessageID}\nreasoning:${event.data.ordinal}`;
        if (this.#openThinking === key) {
          this.#closeThinking();
        }
        this.#publish(
          event.data.assistantMessageID,
          `reasoning:${event.data.ordinal}`,
          { type: "thinking", thinking: event.data.text }
        );
        break;
      }
      case "session.tool.input.started":
        this.#closeThinking();
        this.#toolNames.set(event.data.id, event.data.name);
        blockIndex(
          this.#blocksOf(event.data.assistantMessageID),
          `tool:${event.data.id}`
        );
        break;
      case "session.tool.called":
        this.#toolInputs.set(event.data.id, event.data.input);
        this.#toolUse(event.data.assistantMessageID, event.data.id);
        if (this.#toolsEmitted.get(event.data.id) !== "resolved") {
          this.#waitBegan(this.#runningTools, event.data.id);
        }
        break;
      case "session.tool.progress":
        if (typeof event.data.metadata.shellID === "string") {
          this.#shellIds.set(event.data.id, event.data.metadata.shellID);
        }
        this.#toolProgress(
          event.data.assistantMessageID,
          event.data.id,
          event.data.metadata,
          false
        );
        break;
      case "session.tool.success":
      case "session.tool.failed": {
        const { id, assistantMessageID } = event.data;
        this.#waitEnded(this.#runningTools, id);
        if (event.type === "session.tool.success") {
          this.#backgrounded(id, event.data.metadata);
        }
        this.#toolUse(assistantMessageID, id);
        this.#toolProgress(
          assistantMessageID,
          id,
          event.data.metadata ?? {},
          true,
          programThrew(event.data)
        );
        if (this.#toolsEmitted.get(id) === "resolved") {
          break;
        }
        const name = this.#toolNames.get(id) ?? "";
        this.#ctx.frame({
          type: "user",
          message: {
            role: "user",
            content: [endedToolResult(event, name, this.#toolInputs.get(id))],
          },
        });
        this.#toolsEmitted.set(id, "resolved");
        // A deny rule's refusal and a person's Deny with words end the same
        // way (OpenCode 2.3.0, core/src/session/to-session-error.ts
        // `permission.rejected`); only the second was asked first.
        if (
          !this.#askedCalls.delete(id) &&
          event.type === "session.tool.failed"
        ) {
          this.#sayRefused(id, name, event.data.error);
        }
        break;
      }
      case "session.retry.scheduled":
        this.#retry(event.data.error, event.data.at);
        break;
      case "session.compaction.started": {
        const id = event.data.inputID ?? event.id;
        this.#compacting = id;
        this.#ctx.frame({
          type: "system",
          subtype: "status",
          status: "compacting",
          session_id: this.sessionId ?? undefined,
        });
        this.#ctx.frame(
          compactBoundary(
            id,
            this.#opencodeSessionId(),
            event.data.reason,
            new Date(event.created).toISOString()
          )
        );
        break;
      }
      case "session.compaction.ended": {
        const id = this.#compacting ?? event.id;
        this.#compacting = undefined;
        // What the last request sent is no longer the session's context:
        // unknown until a request after the compaction says it, so the turn
        // that ran it reports none.
        this.#lastSent = undefined;
        const timestamp = new Date(event.created).toISOString();
        // The turn's result is named by its summary until a step after it
        // names it ({@link #compactionTurn}).
        this.#compactionTurn(summaryId(id), timestamp);
        this.#ctx.frame({
          type: "system",
          subtype: "status",
          status: null,
          session_id: this.sessionId ?? undefined,
        });
        this.#ctx.frame({
          type: "assistant",
          uuid: summaryId(id),
          timestamp,
          compactSummary: true,
          message: { content: [{ type: "text", text: event.data.text }] },
        });
        break;
      }
      case "session.compaction.failed":
        // A compaction that failed did not compact: said so, the way Claude
        // Code does, so its divider never reads "Compacted". Its turn's
        // result is named by the compaction.
        this.#compactionTurn(
          this.#compacting ?? event.id,
          new Date(event.created).toISOString()
        );
        this.#compacting = undefined;
        this.#ctx.frame({
          type: "system",
          subtype: "status",
          status: null,
          compact_result: "failed",
          compact_error: errorText(event.data.error),
          compact_failure: compactionFailure(event.data.error),
          session_id: this.sessionId ?? undefined,
        });
        break;
      // A turn's end. One that failed before its first model step (its model
      // not resolved, its context not prepared) arrives as
      // `session.execution.failed`, as a refusal by the provider does.
      case "session.execution.succeeded":
        if (this.#turnProvider) {
          this.#turnOutcome(this.#turnProvider, undefined);
        }
        this.#turnEnded();
        break;
      case "session.execution.failed": {
        const refusal = providerRefusal(event.data.error);
        const refused = refusalOf(refusal);
        // OpenCode files every 401 and 403 as `provider.auth`; a 403 that
        // refused the turn's model (core `modelNotEnabled`) says nothing of
        // the sign-in, which stays as it was.
        if (
          this.#turnProvider &&
          event.data.error.type === "provider.auth" &&
          refused !== "access"
        ) {
          const { message, status } = event.data.error;
          this.#turnOutcome(
            this.#turnProvider,
            status ? `${status} ${message}` : message
          );
        }
        this.#turnEnded({
          subtype: "error_during_execution",
          is_error: true,
          errors: [errorText(event.data.error)],
          ...refusalFlags(refused),
          ...(refused === "limit" && refusal.resetsAt !== undefined
            ? { limitResetsAt: refusal.resetsAt }
            : {}),
          ...(providerFault(refusal) ? { providerFault: true } : {}),
          // One with no status is a sign-in OpenCode could make no request
          // with at all: its token had run out, and nothing refreshed it.
          ...(credentialRefused(refusal) ||
          (event.data.error.type === "provider.auth" &&
            refusal.status === undefined)
            ? { credentialRefused: true }
            : {}),
        });
        break;
      }
      case "session.execution.interrupted":
        if (event.data.reason === "user") {
          this.#turnEnded({ subtype: "aborted", is_error: false });
        } else if (event.data.reason === "shutdown") {
          // Its server is ending, never its location alone (2.3.0 lets a turn
          // run on through an eviction): its process's end cuts the turn
          // ({@link serverEnded}).
        } else {
          this.#turnEnded({
            subtype: "error_during_execution",
            is_error: true,
            errors: [`OpenCode interrupted the turn (${event.data.reason}).`],
          });
        }
        break;
      case "form.cancelled":
      case "form.created":
      case "form.replied":
      case "permission.asked":
      case "permission.replied":
        this.gate(event);
        break;
    }
  }

  /** An ask of the session's, or of a subagent of its, raised or settled. */
  gate(event: GateEvent): void {
    switch (event.type) {
      case "permission.asked":
        detach(this.#asked(event.data), "asked");
        break;
      case "permission.replied":
        if (event.data.requestID.startsWith(SAVE_ASK_PREFIX)) {
          break;
        }
        this.#resolvedGates.add(event.data.requestID);
        this.#rememberable.delete(event.data.requestID);
        this.#askedBy.delete(event.data.requestID);
        this.#waitEnded(this.#parkedAsks, event.data.requestID);
        this.#ctx.permissionResolved?.(event.data.requestID);
        break;
      case "form.created":
        this.#formAsked(event.data.form);
        break;
      // A form settled where CawCo cannot see it (OpenCode's own TUI, another
      // client): the parked ask is let go, so a later answer cannot reach a
      // closed form. The `question` call completes on every route and
      // carries the answers, so the transcript needs nothing here.
      case "form.replied":
      case "form.cancelled":
        this.#formEnded(
          event.data.id,
          event.type === "form.cancelled" ? "cancelled" : "answered"
        );
        break;
      default:
        unhandled("read", event);
    }
  }

  /**
   * A compaction's own identity for the turn that runs it, when no model step
   * of the turn has named one: a `/compact` (a person's, a move's) runs no
   * step and stores no prompt, so its result went with none, and the hub,
   * which takes no result without one, never closed its turn ("completion
   * … has no harness result identity"): a move's `/compact` then waited on
   * its machine's idle reading. A step after the compaction (one mid-run)
   * names the turn as it starts.
   */
  #compactionTurn(uuid: string, timestamp: string): void {
    this.#completion ??= { uuid, timestamp };
  }

  /** A turn ended on the server: its blocks drawn, its result, and the held sends go. */
  /**
   * A tool call that answered while its work runs on in the background:
   * OpenCode 2.0's shell tool called with `background: true`, or a subagent
   * it started there, answers
   * with `status: "running"` and the job's id in its result's metadata
   * (`shellID`, or the subagent's `sessionID`). A command a send moved aside
   * answers with the id CawCo's plugin gave it ({@link MovedAside}).
   */
  #backgrounded(
    callID: string,
    metadata: Record<string, unknown> | undefined
  ): void {
    let job: string | undefined;
    if (typeof metadata?.background === "string") {
      const shellID = this.#shellIds.get(callID);
      job = ["aside", this.#server().procId, metadata.background]
        .concat(shellID ?? [])
        .join(":");
    } else if (metadata?.status !== "running") {
      return;
    } else if (typeof metadata.shellID === "string") {
      job = `shell:${metadata.shellID}`;
    } else if (typeof metadata.sessionID === "string") {
      job = `subagent:${metadata.sessionID}`;
    }
    if (job && !this.#background.has(job)) {
      this.#background.add(job);
      keepBackground(this.#opencodeSessionId(), this.#background);
    }
  }

  /**
   * A job in the background ended: OpenCode puts its completion note in the
   * session's inbox (`session.inbox.enqueued`, a `synthetic` item) and its
   * history (a `synthetic` message), whose metadata names it (`source`
   * `shell` with its `shellID`, `subagent` with its `childID`), as CawCo's
   * plugin puts one for a command a send moved aside (`cawco-shell` with its
   * `id`); that note starts the session's next turn.
   */
  #backgroundEnded(metadata: Record<string, unknown> | undefined): void {
    const ended = [...this.#background].filter((job) =>
      tellsEndOf(metadata, job)
    );
    if (ended.length === 0) {
      return;
    }
    for (const job of ended) {
      this.#background.delete(job);
    }
    keepBackground(this.#opencodeSessionId(), this.#background);
  }

  /** Its shell commands in the background. */
  get commandsBehind(): CommandBehind[] {
    return [...this.#background].flatMap((job) => {
      const aside = movedAsideOf(job);
      return aside || job.startsWith("shell:")
        ? [{ id: idOfJob(job), job, server: aside?.server }]
        : [];
    });
  }

  /** Whether it still counts `job` among what it runs in the background. */
  counts(job: string): boolean {
    return this.#background.has(job);
  }

  /** Its subagents at work in the background: each one's session. */
  get subagentsBehind(): string[] {
    return [...this.#background].flatMap((job) =>
      job.startsWith("subagent:") ? [idOfJob(job)] : []
    );
  }

  /** Whether a job of its runs in the background, as far as it heard. */
  get leftWork(): boolean {
    return this.#background.size > 0;
  }

  /**
   * Its server has ended, and what it ran in the background with it: told as
   * `client`, the server that has its conversation now, knows it. One whose
   * result was saved just before the end is told by that.
   */
  async tellEndedWithServer(client: OpencodeClient): Promise<void> {
    this.#client = client;
    await this.reconcileBackground();
    await this.jobsLost([...this.#background], "stopped");
  }

  /**
   * Its background `jobs` ended with the server they ran in, or as it left
   * that server for another account's (`how`). OpenCode wakes
   * nobody for one: a server that was ended leaves a note the session reads
   * with its next turn, and one that was killed leaves none, its job
   * `running` for good (2.6.7: only its managed server sweeps them, core/src/
   * session/execution/restart.ts; both seen). So the hub tells the session,
   * once, which wakes it, and OpenCode's waiting note goes.
   */
  async jobsLost(
    jobs: readonly string[],
    how: "either" | "stopped"
  ): Promise<void> {
    if (jobs.length === 0) {
      return;
    }
    const sessionID = this.#opencodeSessionId();
    const waiting = answerOf(
      await askOpencode((options) =>
        this.#client.session.inbox.list({ sessionID }, options)
      ),
      "what waits in the session's inbox"
    );
    for (const job of jobs) {
      const id = idOfJob(job);
      const note = waiting.find(
        (item) =>
          item.type === "synthetic" && tellsEndOf(item.payload.metadata, job)
      );
      if (note?.type !== "synthetic") {
        this.#jobEndedWithServer(
          job,
          workWords.endedWithServer("OpenCode", id, undefined, how)
        );
        continue;
      }
      const { description, metadata, text } = note.payload;
      answerOf(
        await askOpencode((options) =>
          this.#client.session.inbox.cancel(
            { sessionID, inboxID: note.id },
            options
          )
        ),
        "the end of a note in the session's inbox"
      );
      // One that finished as its server stopped says how in its note.
      this.#jobEndedWithServer(
        job,
        metadata?.state === "cancelled"
          ? workWords.endedWithServer("OpenCode", id, description, how)
          : text
      );
    }
  }

  /** Background job `job` ended with its server: it is counted no longer, and the hub tells the session. */
  #jobEndedWithServer(job: string, content: string): void {
    if (!this.#background.delete(job)) {
      return;
    }
    const id = idOfJob(job);
    this.#ctx.frame(
      noticeMessage({
        subtype: WORK_ENDED,
        uuid: `work-ended-${id}`,
        task_id: id,
        content,
      })
    );
    keepBackground(this.#opencodeSessionId(), this.#background);
  }

  /**
   * Resumed by this process after another ran it: the jobs that process
   * left running in the background ({@link keepBackground}), before any
   * event of this session reaches here.
   */
  inheritBackground(): void {
    for (const job of loadBackground().get(this.#opencodeSessionId()) ?? []) {
      this.#background.add(job);
    }
  }

  /**
   * Drops the jobs that ended while nothing here was subscribed: each one's
   * completion note is a `synthetic` message in the session's history.
   * Read newest first, a page at a time (`message.list`, `type:
   * "synthetic"`), until every job held is accounted for or history runs
   * out. A read that fails leaves the jobs as they are and fails this; the
   * next reconcile reads again.
   */
  async reconcileBackground(): Promise<void> {
    let cursor: string | undefined;
    while (this.#background.size > 0) {
      const page = cursor;
      const read = answerOf(
        await askOpencode((options) =>
          this.#client.message.list(
            {
              sessionID: this.#opencodeSessionId(),
              type: "synthetic",
              order: "desc",
              // @limit external: OpenCode's page size for session.messages, a list its server pages by a cursor
              limit: 100,
              ...(page ? { cursor: page } : {}),
            },
            options
          )
        ),
        "the session's completion notes"
      );
      for (const message of read.data) {
        if (message.type === "synthetic") {
          this.#backgroundEnded(message.metadata);
        }
      }
      cursor = read.cursor.next ?? undefined;
      if (!cursor) {
        return;
      }
    }
  }

  #turnEnded(closing?: TurnClosing): void {
    this.#turnRevision += 1;
    // What the turn waited on ends with it, its tool calls and its asks.
    if (this.sessionId) {
      this.runEnded(this.sessionId);
    }
    this.#parkedAsks.clear();
    this.#runningTools.clear();
    this.#busyValue = false;
    this.#ctx.busy(false);
    if (this.#compacting) {
      this.#compacting = undefined;
      this.#ctx.frame({
        type: "system",
        subtype: "status",
        status: null,
        session_id: this.sessionId ?? undefined,
      });
    }
    this.#flushResult(closing);
    this.#drainQueue();
  }

  #blocksOf(messageID: string): MessageBlocks {
    let blocks = this.#messages.get(messageID);
    if (!blocks) {
      blocks = { keys: [], published: new Set() };
      this.#messages.set(messageID, blocks);
    }
    return blocks;
  }

  #createdOf(messageID: string): { timestamp?: string } {
    const created = this.#created.get(messageID);
    return created ? { timestamp: created } : {};
  }

  /** A text or thinking block, drawn whole once it has ended, under its message and its place in it. */
  #publish(
    messageID: string,
    key: string,
    block: Extract<NeutralContentBlock, { type: "text" | "thinking" }>
  ): void {
    const blocks = this.#blocksOf(messageID);
    const offset = blockIndex(blocks, key);
    if (blocks.published.has(key)) {
      return;
    }
    blocks.published.add(key);
    if (block.type === "text" ? !block.text : !block.thinking) {
      return;
    }
    this.#ctx.frame({
      type: "assistant",
      uuid: messageID,
      ...this.#createdOf(messageID),
      contentOffset: offset,
      message: { content: [block] },
    });
  }

  /** A tool call's row, once, when its input is whole. */
  #toolUse(messageID: string, id: string): void {
    if (this.#toolsEmitted.has(id)) {
      return;
    }
    this.#closeThinking();
    const name = this.#toolNames.get(id) ?? "";
    this.#ctx.frame({
      type: "assistant",
      uuid: messageID,
      ...this.#createdOf(messageID),
      contentOffset: blockIndex(this.#blocksOf(messageID), `tool:${id}`),
      message: {
        content: [
          {
            type: "tool_use",
            id,
            name: toolNameOf(name),
            input: toolInputOf(this.#toolInputs.get(id)),
          },
        ],
      },
    });
    this.#toolsEmitted.set(id, "called");
  }

  /**
   * What a call's progress says: a `subagent` call names the child session it
   * started (`metadata.sessionID`, observed on 2.0.28), and a Code Mode
   * program the calls it has made, each drawn as it is made and answered
   * once the program ends ({@link codeModeCalls}).
   */
  #toolProgress(
    messageID: string,
    id: string,
    metadata: Record<string, unknown>,
    settled: boolean,
    threw?: string
  ): void {
    const name = this.#toolNames.get(id);
    if (name === "subagent" && typeof metadata.sessionID === "string") {
      this.#bindChild(id, metadata.sessionID);
    }
    if (name !== CODE_MODE_TOOL) {
      return;
    }
    const blocks = this.#blocksOf(messageID);
    const program = {
      id,
      metadata,
      settled,
      ...(threw ? { threw } : {}),
    };
    for (const { key, use, result } of codeModeCalls(program)) {
      if (!this.#toolsEmitted.has(key)) {
        this.#ctx.frame({
          type: "assistant",
          uuid: messageID,
          ...this.#createdOf(messageID),
          contentOffset: blockIndex(blocks, `tool:${key}`),
          message: { content: [use] },
        });
        this.#toolsEmitted.set(key, "called");
        this.#codeModeOpen.add(key);
      }
      if (result && this.#toolsEmitted.get(key) !== "resolved") {
        this.#ctx.frame({
          type: "user",
          message: { role: "user", content: [result] },
        });
        this.#toolsEmitted.set(key, "resolved");
        this.#codeModeOpen.delete(key);
      }
    }
  }

  /** The live thinking block for a reasoning block, opened once. */
  #openThinkingBlock(messageID: string, key: string): void {
    this.#blocksOf(messageID);
    blockIndex(this.#blocksOf(messageID), key);
    const open = `${messageID}\n${key}`;
    if (this.#openThinking === open) {
      return;
    }
    this.#closeThinking();
    this.#openThinking = open;
    this.#thinkingFrame(
      {
        type: "content_block_start",
        content_block: { type: "thinking", thinking: "" },
      },
      messageID
    );
  }

  #thinkingFrame(
    event:
      | {
          type: "content_block_start";
          content_block: { type: "thinking"; thinking: string };
        }
      | {
          type: "content_block_delta";
          delta: { type: "thinking_delta"; thinking: string };
        }
      | { type: "content_block_stop" },
    messageID?: string
  ): void {
    this.#ctx.frame({
      type: "stream_event",
      session_id: this.sessionId ?? undefined,
      ...(messageID ? { message_id: messageID } : {}),
      event,
    });
  }

  #closeThinking(): void {
    if (this.#openThinking === null) {
      return;
    }
    this.#openThinking = null;
    this.#thinkingFrame({ type: "content_block_stop" });
  }

  /**
   * A provider retry, said once per distinct note; at the account's limit
   * (its error's type or status, core `atProviderLimit`), or out of its
   * credit (core `outOfCredit`, which no retry mends), or refused its model
   * (core `modelNotEnabled`, which none mends either), the turn ends on it.
   */
  #retry(
    error: {
      message: string;
      response?: { body: string };
      status?: number;
      type: string;
    },
    next: number
  ): void {
    const { message } = error;
    const refused = providerRefusal(error);
    const kind = refusalOf(refused);
    const atLimit = kind === "limit";
    this.#turnRevision += 1;
    this.#busyValue = true;
    this.#turnOpen = true;
    this.#ctx.busy(true);
    const wait = ` — next attempt in ${Math.max(0, Math.round((next - Date.now()) / 1000))}s`;
    const note = `${message}${wait}`;
    if (note !== this.#lastRetryNote) {
      this.#lastRetryNote = note;
      this.#ctx.frame({
        type: "system",
        subtype: PROVIDER_RETRY,
        session_id: this.sessionId ?? undefined,
        content: note,
        retry: {
          message,
          nextAttemptAt: next,
          ...(atLimit ? { atLimit: true } : {}),
        },
      });
    }
    if (this.account !== undefined && kind) {
      this.refuseAtLimit(message, kind, refused.resetsAt).catch(
        (cause: unknown) =>
          console.warn(
            `[opencode] ${this.instanceId}: could not end the turn at its limit: ${errorText(cause)}`
          )
      );
    }
  }

  /**
   * Closes the turn: whatever was drawn live and not answered is closed, then
   * a result. `closing` overrides the default `success` for the failure and
   * stop paths.
   */
  #flushResult(closing?: TurnClosing): void {
    const refusal = this.#limitRefusal;
    this.#limitRefusal = undefined;
    const result =
      refusal && this.#turnOpen ? refusedClosing(refusal) : closing;
    this.#closeThinking();
    // As read back: a Code Mode call whose answer never came ended with nothing kept.
    for (const key of this.#codeModeOpen) {
      this.#ctx.frame({
        type: "user",
        message: {
          role: "user",
          content: [{ type: "tool_result", tool_use_id: key, content: "" }],
        },
      });
      this.#toolsEmitted.set(key, "resolved");
    }
    this.#codeModeOpen.clear();
    // A ghost end (one that trails a stop already closed) has no open turn
    // and emits no result frame; only a real turn's close or an explicit
    // failure does.
    if (!(this.#turnOpen || result)) {
      return;
    }
    const turnUsage = usageByModel(
      [...this.#steps.values()].map((step) => step.tokens)
    );
    // An unpriced model's spend is unknown, so it adds nothing here.
    const turnCost = turnUsage.reduce(
      (sum, usage) => sum + (usage.costUsd ?? 0),
      0
    );
    const identity =
      this.#completion ??
      (this.#turnPrompt ? { uuid: this.#turnPrompt } : undefined);
    this.#turnOpen = false;
    if (this.sessionId) {
      markTurn(this.sessionId, false);
    }
    this.#ctx.frame({
      type: "result",
      ...identity,
      ...(this.#recoveringTurn ? { recovered: true } : {}),
      subtype: result?.subtype ?? "success",
      is_error: result?.is_error ?? false,
      ...(result?.errors ? { errors: result.errors } : {}),
      ...refusalFlagsOn(result),
      ...(result?.limitResetsAt === undefined
        ? {}
        : { limitResetsAt: result.limitResetsAt }),
      ...(result?.serverStopped ? { serverStopped: true } : {}),
      total_cost_usd: this.#costBase + turnCost,
      turnUsage,
      cache: {
        read: this.#lastTokens.cache.read,
        write: this.#lastTokens.cache.write,
      },
      ...(this.#lastSent === undefined
        ? {}
        : { contextTokens: this.#lastSent }),
      ...(this.#compactsAt === undefined
        ? {}
        : { compactsAt: this.#compactsAt }),
      wakes: {
        background: this.#interrupting
          ? this.subagentsBehind.length
          : this.#background.size,
      },
    });
    this.#costBase += turnCost;
    this.#steps.clear();
    this.#messages.clear();
    this.#created.clear();
    for (const [id, state] of this.#toolsEmitted) {
      if (state === "resolved") {
        this.#toolsEmitted.delete(id);
        this.#toolNames.delete(id);
        this.#toolInputs.delete(id);
        this.#shellIds.delete(id);
      }
    }
    this.#completion = undefined;
    this.#lastRetryNote = "";
    this.#clearStallTimer();
  }

  // ------------------------------------------------------------- gates

  /** The person told of call `id` where a deny rule is why it failed with nobody asked (refused-call.ts). */
  #sayRefused(
    id: string,
    name: string,
    { message, type }: { readonly message: string; readonly type: string }
  ): void {
    const unread = SHELL_UNREAD.test(message);
    if (!(unread || type === "permission.rejected")) {
      return;
    }
    this.#ctx.frame(
      refusedCallLine(
        OPENCODE.words.name,
        id,
        { input: this.#toolInputs.get(id), name },
        unread || COMMAND_UNTOLD.test(message)
          ? refusedCallWords.otherwise(message)
          : refusedCallWords.byOpencodeRule(message)
      )
    );
  }

  /** What the subagent `sessionID` is called; undefined for a session that is none of this one's. */
  #subagentOf(sessionID: string): string | undefined {
    const info = this.#childInfo.get(sessionID);
    return info && (info.title || info.agent || SUBAGENT);
  }

  /** A tool permission ask, the session's or a subagent's: the session's mode answers it, or the hub parks it, with the rule an "Always allow" saves. */
  async #asked(asked: PermissionRequest): Promise<void> {
    if (asked.id.startsWith(SAVE_ASK_PREFIX)) {
      return;
    }
    const known = () =>
      this.#seenGates.has(asked.id) || this.#resolvedGates.has(asked.id);
    if (known()) {
      return;
    }
    // The call waits on this answer: a workspace's session gets none that
    // lets it run unless CawCo's plugin is seen to run as it is given.
    const gone = this.bounded ? await this.#pluginGone() : undefined;
    if (known()) {
      return;
    }
    this.#seenGates.add(asked.id);
    this.#askedBy.set(asked.id, asked.sessionID);
    if (asked.source && !this.started(asked.sessionID)) {
      this.#askedCalls.add(asked.source.id);
    }
    if (gone !== undefined) {
      this.#replyPermission(
        asked.id,
        { decision: "reject", message: unguardedWords(gone) },
        { outcome: "withdrawn" }
      );
      return;
    }
    // OpenCode asks; the daemon is where a session's mode is enforced. An
    // ask a rule of the person's (or their organization's policy, `required`)
    // makes is theirs in every mode but Full Send, which approves what asks.
    const theirs =
      asked.message === ASKED_BY_RULE || asked.metadata?.required === true;
    if (
      this.#permissionMode === "fullSend" ||
      (!theirs &&
        (autoAllows(this.#permissionMode, "tool") ||
          (this.#permissionMode === "acceptEdits" && asked.action === "edit")))
    ) {
      this.#replyPermission(
        asked.id,
        { decision: "once" },
        { outcome: "answered" }
      );
      return;
    }
    await this.#putToPerson(asked);
  }

  /** `asked` put to the person, by the name of the subagent it is of when it is one's. */
  async #putToPerson(asked: PermissionRequest): Promise<void> {
    const by = this.#subagentOf(asked.sessionID);
    // The session's own turn waits on its own asks alone.
    if (by === undefined) {
      this.#waitBegan(this.#parkedAsks, asked.id);
    }
    const resources = rememberable(asked);
    const scope = resources && (await this.#savedReach());
    // Answered while that was read: nothing waits any more.
    if (this.#resolvedGates.has(asked.id)) {
      return;
    }
    if (scope) {
      this.#rememberable.set(asked.id, { action: asked.action, resources });
    }
    this.#ctx.permission({
      requestId: asked.id,
      toolName: asked.action,
      input: asked.metadata ?? { resources: asked.resources },
      requestKind: "tool",
      ...(asked.source ? { toolUseId: asked.source.id } : {}),
      ...(by === undefined ? {} : { subagent: by }),
      ...(scope
        ? { grants: resources.map((one) => savedGrant(asked, one, scope)) }
        : {}),
    });
  }

  /**
   * How far a rule saved in this session's server reaches: OpenCode keeps
   * each by project, in its server's own database, which is a workspace's
   * own in a view and an account's on one. Undefined, and nothing offered,
   * when the server doesn't say which project this is, or it is no one
   * project's ({@link SHARED_PROJECT}).
   */
  async #savedReach(): Promise<StandingGrant["scope"] | undefined> {
    if (this.view !== undefined) {
      return "workspace";
    }
    const sessionID = this.#opencodeSessionId();
    const read = await askOpencode((options) =>
      this.#client.session.get({ sessionID }, options)
    ).catch((error: unknown) => {
      console.warn(
        `[opencode] ${this.instanceId}: its project wasn't read, so its ask offers no Always allow: ${errorText(error)}`
      );
    });
    if (read?.kind !== "answered" || read.value.projectID === SHARED_PROJECT) {
      return;
    }
    return this.account === undefined ? "project" : "account";
  }

  /**
   * Saves the rule `requestId`'s card named, through OpenCode's own
   * permission engine: an ask of CawCo's own for the same resources, whose
   * `save` is those resources and no pattern, answered `always`. One its
   * rules already allow has nothing to save.
   */
  async #saveRule(
    requestId: string,
    {
      action,
      resources,
    }: Pick<PermissionRequest, "action"> & { resources: readonly string[] }
  ): Promise<void> {
    const sessionID = this.#opencodeSessionId();
    const id = `${SAVE_ASK_PREFIX}${crypto.randomUUID()}`;
    const saved = await withRestartHold("write", `permission:${id}`, () =>
      askOpencode(async (options) => {
        const { effect } = await this.#client.permission.create(
          { sessionID, id, action, resources, save: resources },
          options
        );
        if (effect === "ask") {
          await this.#client.permission.reply(
            { sessionID, requestID: id, decision: "always" },
            options
          );
        }
      })
    );
    switch (saved.kind) {
      case "answered":
        return;
      case "unanswered":
        throw new Error(notAnswered(`the rule of ask ${requestId}`, saved));
      default:
        unhandled("read", saved);
    }
  }

  /**
   * A form OpenCode put to the session, parked as the fleet's question: an
   * MCP server's elicitation, a plugin's, its web search's provider consent.
   * Only the ask is raised here. The `question` tool's form (`metadata.kind`
   * "question") is refused instead, with the pointer at CawCo's `ask`: the
   * tool is denied at spawn (`sessionFleetDenials`), and a session whose
   * rules predate that denial still gets the pointer and asks nobody.
   */
  #formAsked(form: FormInfo): void {
    if (this.#seenGates.has(form.id) || this.#resolvedGates.has(form.id)) {
      return;
    }
    this.#seenGates.add(form.id);
    if (form.metadata?.kind === QUESTION_FORM) {
      this.#resolvedGates.add(form.id);
      console.log(
        `[opencode] refused the question tool's form ${form.id}: CawCo's ask is the one question tool`
      );
      detach(
        this.#replyForm(form, {
          message: this.started(form.sessionID)
            ? deniedToolWords.questionInSubagent(
                OPENCODE.nativeTools.questions.join(", ")
              )
            : deniedToolWords.questionInstead(
                OPENCODE.nativeTools.questions.join(", "),
                askToolOn(OPENCODE.kind)
              ),
        }),
        "replyForm"
      );
      return;
    }
    const card = cardOf(form);
    const tool = form.metadata?.tool;
    this.#askForm(
      heldAs(form.id, this.#ctx.parkedAsks),
      {
        card,
        id: form.id,
        pages: form.fields.flatMap((field) =>
          field.type === "external" ? [field.key] : []
        ),
        sessionID: form.sessionID,
        ...(isRecord(tool) && typeof tool.id === "string"
          ? { toolUseId: tool.id }
          : {}),
      },
      card.fields.map(({ question }) => question)
    );
  }

  /** A form put to the person under `requestId`. */
  #askForm(
    requestId: string,
    form: ParkedForm,
    questions: UserQuestion[]
  ): void {
    this.#questions.set(requestId, form);
    const by = this.#subagentOf(form.sessionID);
    // The session's own turn waits on its own asks alone.
    if (by === undefined) {
      this.#waitBegan(this.#parkedAsks, requestId);
    }
    this.#ctx.permission({
      requestId,
      toolName: ASK_USER_QUESTION,
      input: { questions },
      requestKind: "question",
      ...(by === undefined ? {} : { subagent: by }),
      ...(form.toolUseId ? { toolUseId: form.toolUseId } : {}),
    });
  }

  /** Whether a tool call of its open turn runs now. */
  get callsRunning(): boolean {
    return this.#runningTools.size > 0;
  }

  /** A form filed under no session, which this one was chosen to put to the person. */
  takeForm(form: FormInfo): void {
    this.#formAsked(form);
  }

  /** A form filed under no session has been settled: let go, if this session put it. */
  formSettled(id: string, outcome: "answered" | "cancelled"): void {
    if (this.holdsForm(id)) {
      this.#formEnded(id, outcome);
    }
  }

  /** Whether the hub holds this session's ask of form `id`, put before an agent restart. */
  askedForm(id: string): boolean {
    const held = this.#ctx.parkedAsks;
    return held?.includes(heldAs(id, held)) ?? false;
  }

  /** Whether this session has put form `id` to the person. */
  holdsForm(id: string): boolean {
    return this.#formParkedAs(id) !== undefined;
  }

  /** The id form `id` is parked with the person under, if it is. */
  #formParkedAs(id: string): string | undefined {
    return [...this.#questions].find(([, form]) => form.id === id)?.[0];
  }

  /** OpenCode's form `id` is settled, here or by another client: what was asked of the person is let go. */
  #formEnded(id: string, outcome: "answered" | "cancelled"): void {
    const requestId = this.#formParkedAs(id) ?? id;
    this.#resolvedGates.add(id);
    this.#questions.delete(requestId);
    this.#waitEnded(this.#parkedAsks, requestId);
    this.#ctx.permissionResolved?.(requestId, outcome);
  }

  /** Called only after the event stream is up, including every reconnect: what a gap in it hid. */
  reconcileGates(): Promise<void> {
    if (this.#reconciling) {
      return this.#reconciling;
    }
    this.#reconciling = Promise.all(
      (["permission", "form"] as const).map((kind) => this.#snapshotGates(kind))
    )
      .then(() => undefined)
      .finally(() => {
        this.#reconciling = undefined;
      });
    return this.#reconciling;
  }

  /** One kind of the session's pending gates read back and raised, tried up to three times. */
  async #snapshotGates(kind: "form" | "permission"): Promise<void> {
    const sessionID = this.#opencodeSessionId();
    const missed = (why: string): void => {
      if (!this.#gateFailures.has(kind)) {
        this.#gateFailures.add(kind);
        console.warn(
          `[opencode] ${this.instanceId}: ${kind} snapshot failed: ${why}`
        );
      }
    };
    const read = fromPromise(() =>
      askOpencode(async (options): Promise<void> => {
        const asking = [sessionID, ...(await this.#subagentsRunning(options))];
        if (kind === "permission") {
          const open = await Promise.all(
            asking.map((one) =>
              this.#client.permission.list({ sessionID: one }, options)
            )
          );
          await Promise.all(open.flat().map((ask) => this.#asked(ask)));
        } else {
          const [own, here] = await Promise.all([
            Promise.all(
              asking.map((one) =>
                this.#client.session.form.list({ sessionID: one }, options)
              )
            ),
            this.#client.form.list(at(this.#directory), options),
          ]);
          for (const form of own.flat()) {
            this.#formAsked(form);
          }
          this.#sharedForms(
            here.data.filter((one) => one.sessionID === NO_SESSION)
          );
        }
      }, this.#lifetime.signal)
    ).pipe(
      Effect.mapError(errorText),
      Effect.flatMap((answer) => {
        switch (answer.kind) {
          case "answered":
            return Effect.void;
          case "unanswered":
            return Effect.fail(
              notAnswered(`the session's pending ${kind}s`, answer)
            );
          default:
            return unhandled("read", answer);
        }
      }),
      // A session ended is no failure to say: its reads stop.
      Effect.tapError((why) =>
        Effect.sync(() => {
          if (!this.#lifetime.signal.aborted) {
            missed(why);
          }
        })
      )
    );
    // The promise edge of the snapshot's tries (GATE_SNAPSHOTS); the last
    // failure was said by the try that had it.
    await runPromise(
      read.pipe(
        Effect.retry({
          schedule: backoffSchedule(GATE_SNAPSHOTS),
          while: () => !this.#lifetime.signal.aborted,
        }),
        Effect.match({
          onSuccess: () => {
            this.#gateFailures.delete(kind);
          },
          onFailure: () => undefined,
        })
      )
    );
  }

  /**
   * The tool asks still open, once the session is in Full Send: each is
   * approved, and the hub hears Full Send approved it, so nothing of a
   * session in Full Send waits on the person, however recently the mode
   * was set. A form (a question) stays the person's; in any other mode
   * nothing is answered.
   */
  #answerOpen(): void {
    if (this.#permissionMode !== "fullSend") {
      return;
    }
    for (const requestId of this.#seenGates) {
      if (
        this.#resolvedGates.has(requestId) ||
        this.#formParkedAs(requestId) !== undefined
      ) {
        continue;
      }
      console.log(
        `[opencode] ${this.instanceId}: its open ask ${requestId} approved by Full Send as the session entered it`
      );
      this.#replyPermission(
        requestId,
        { decision: "once" },
        { outcome: "answered", answer: FULL_SEND_ANSWER }
      );
    }
  }

  /**
   * An ask the hub takes back, shown to nobody or waiting on the person
   * while they are not on this chat, with `message`, the words it says why
   * in: a form is cancelled with them, and a tool ask is rejected with them. OpenCode fails the gated call with a reply's
   * message as its feedback and the turn goes on, where a reject with none
   * ends the step (OpenCode's own source, anomalyco/opencode v2.3.0, its
   * core package's permission module, `reply`: `CorrectedError` with the
   * message, `DeclinedError` without), and gives the same words to every
   * other ask of the same step (v2.3.1 on; of the whole session before),
   * each said by its own `permission.replied`;
   * Claude Code's withdraw is a deny with the same words. The agent records
   * it withdrawn (session.ts), never answered.
   */
  withdrawPermission(requestId: string, message: string): void {
    if (this.#resolvedGates.has(requestId)) {
      return;
    }
    if (
      this.#settleForm(requestId, { behavior: "deny", message }, "withdrawn")
    ) {
      return;
    }
    this.#replyPermission(
      requestId,
      { decision: "reject", message },
      { outcome: "withdrawn" }
    );
  }

  resolvePermission(requestId: string, result: PermissionResult): void {
    if (this.#resolvedGates.has(requestId)) {
      return;
    }
    if (this.#settleForm(requestId, result, "answered")) {
      return;
    }
    let reply: Pick<PermissionReplyInput, "decision" | "message">;
    if (result.behavior === "deny") {
      // A Deny carries words, the person's or the product's, so the call
      // fails with them and the turn goes on, as on Claude Code.
      reply = {
        decision: "reject",
        message: result.message.trim() || PERMISSION_DENIED,
      };
    } else {
      reply = { decision: "once" };
    }
    const rule = this.#rememberable.get(requestId);
    this.#replyPermission(requestId, reply, { outcome: "answered" });
    if (rule && result.behavior === "allow" && result.remember) {
      this.#saveRule(requestId, rule).catch((error: unknown) =>
        console.warn(
          `[opencode] ${this.instanceId}: Always allow saved no rule for ${requestId}: ${errorText(error)}`
        )
      );
    }
  }

  /**
   * Settles `requestId` when it is a form, with `result`, and says whether it
   * was one. An answered form is said answered here; a withdrawn one is said
   * by the agent that took it back.
   */
  #settleForm(
    requestId: string,
    result: PermissionResult,
    outcome: "answered" | "withdrawn"
  ): boolean {
    const asked = this.#questions.get(requestId);
    if (!asked) {
      return false;
    }
    this.#questions.delete(requestId);
    this.#waitEnded(this.#parkedAsks, requestId);
    if (outcome === "answered") {
      this.#ctx.permissionResolved?.(requestId);
    }
    let reply: FormReply;
    if (result.behavior === "deny") {
      reply = { message: result.message };
    } else {
      const sent = isRecord(result.updatedInput)
        ? result.updatedInput.answers
        : undefined;
      const read = answeredForm(asked.card, isUserAnswers(sent) ? sent : {});
      if ("again" in read) {
        this.#askForm(askedAgainAs(requestId), asked, read.again);
        return true;
      }
      reply = { answer: formContent(asked, read.content) };
    }
    this.#resolvedGates.add(asked.id);
    detach(this.#replyForm(asked, reply), "replyForm");
    return true;
  }

  /**
   * The one reply path for a tool permission — an answer, the auto-allow,
   * Full Send's answer to an open ask ({@link #answerOpen}, `answer`) and a
   * withdrawal share it. An answer is said answered here; a withdrawal is
   * said by the agent that took it back.
   */
  #replyPermission(
    requestId: string,
    reply: Pick<PermissionReplyInput, "decision" | "message">,
    settled:
      { outcome: "answered"; answer?: AskAnswer } | { outcome: "withdrawn" }
  ): void {
    if (this.#resolvedGates.has(requestId)) {
      return;
    }
    this.#resolvedGates.add(requestId);
    this.#rememberable.delete(requestId);
    this.#waitEnded(this.#parkedAsks, requestId);
    if (settled.outcome === "answered") {
      this.#ctx.permissionResolved?.(requestId, "answered", settled.answer);
    }
    const sessionID = this.#askedBy.get(requestId) ?? this.#opencodeSessionId();
    this.#askedBy.delete(requestId);
    detach(
      withRestartHold("write", `permission:${requestId}`, () =>
        askOpencode((options) =>
          this.#client.permission.reply(
            { sessionID, requestID: requestId, ...reply },
            options
          )
        )
      ).then(
        (replied) => {
          switch (replied.kind) {
            case "answered":
              return;
            case "unanswered":
              console.warn(
                `[opencode] permission reply failed: ${notAnswered(`the reply to ${requestId}`, replied)}`
              );
              return;
            default:
              unhandled("read", replied);
          }
        },
        (error: unknown) =>
          console.warn(
            `[opencode] permission reply failed: ${errorText(error)}`
          )
      ),
      "withRestartHold"
    );
  }

  /**
   * OpenCode's form answered, or declined with why. One already settled elsewhere answers
   * 409 (`FormAlreadySettledError`, settled #4): it is answered, and nothing
   * failed.
   */
  async #replyForm(
    { id: formID, sessionID }: Pick<FormInfo, "id" | "sessionID">,
    reply: FormReply
  ): Promise<void> {
    try {
      const replied = await withRestartHold("write", `form:${formID}`, () =>
        askOpencode(async (within) => {
          // One filed under no session is found by its folder.
          const options = {
            ...within,
            ...(sessionID === NO_SESSION ? inFolder(this.#directory) : {}),
          };
          if (!("answer" in reply)) {
            const { message } = reply;
            await this.#client.session.form.cancel(
              { sessionID, formID, ...(message ? { message } : {}) },
              options
            );
            return;
          }
          await this.#client.session.form.reply(
            { sessionID, formID, answer: reply.answer },
            options
          );
        })
      );
      switch (replied.kind) {
        case "answered":
          return;
        case "unanswered":
          this.#ctx.failed(
            new Error(
              `OpenCode form reply failed: ${notAnswered(`the reply to form ${formID}`, replied)}`
            )
          );
          return;
        default:
          unhandled("read", replied);
      }
    } catch (error) {
      if (errorTag(error) === "FormAlreadySettledError") {
        return;
      }
      this.#ctx.failed(
        new Error(`OpenCode form reply failed: ${errorText(error)}`)
      );
    }
  }

  // ------------------------------------------------------------- children

  /** Session `childId` is a subagent of this one; its agent and title for the bind and its asks. */
  handleChildCreated(
    childId: string,
    agent: string | undefined,
    title: string | undefined
  ): void {
    this.#childInfo.set(childId, { agent, title });
  }

  /** Whether session `childId` is a subagent known to work for this one. */
  started(childId: string): boolean {
    return this.#childInfo.has(childId);
  }

  /** The run of `sessionID`, this session or a subagent of its, ended, by itself or stopped: OpenCode drops what it had asked, unsaid, and nobody is asked it any more. */
  runEnded(sessionID: string): void {
    for (const [requestId, by] of this.#askedBy) {
      if (by === sessionID) {
        this.#askedBy.delete(requestId);
        this.#resolvedGates.add(requestId);
        this.#rememberable.delete(requestId);
        this.#ctx.permissionResolved?.(requestId, "cancelled");
      }
    }
  }

  /** The session's subagents that run now, as its server lists them, each kept as {@link started} one. */
  async #subagentsRunning(options: { signal: AbortSignal }): Promise<string[]> {
    const running = await subagentsRunning(
      this.#client,
      this.#opencodeSessionId(),
      options
    );
    for (const { agent, id, title } of running) {
      this.handleChildCreated(id, agent, title);
    }
    return running.map(({ id }) => id);
  }

  /** Links a `subagent` call to its child session; emits the branch-opening frame once. */
  #bindChild(callID: string, childId: string): void {
    if (this.#boundCalls.has(callID)) {
      return;
    }
    this.#boundCalls.add(callID);
    const info = this.#childInfo.get(childId);
    const asked = this.#toolInputs.get(callID);
    const input = isRecord(asked) ? asked : {};
    this.#ctx.frame({
      type: "system",
      subtype: "task_started",
      session_id: this.sessionId ?? undefined,
      tool_use_id: callID,
      task_id: childId,
      subagent_type:
        info?.agent ??
        (typeof input.agent === "string" ? input.agent : "subagent"),
      description:
        info?.title ??
        (typeof input.description === "string" ? input.description : ""),
    });
    this.#registerChild(childId, callID);
  }

  #childStateOf(callID: string): ChildState {
    let state = this.#childState.get(callID);
    if (!state) {
      state = {
        messages: new Map(),
        toolNames: new Map(),
        toolInputs: new Map(),
        toolsEmitted: new Map(),
      };
      this.#childState.set(callID, state);
    }
    return state;
  }

  /** Routes a child session's event through the parent's frame stream under the `subagent` call `callID`. */
  handleChild(event: V2Event, callID: string): void {
    const state = this.#childStateOf(callID);
    const blocksOf = (messageID: string): MessageBlocks => {
      let blocks = state.messages.get(messageID);
      if (!blocks) {
        blocks = { keys: [], published: new Set() };
        state.messages.set(messageID, blocks);
      }
      return blocks;
    };
    const publish = (
      messageID: string,
      key: string,
      block: Extract<NeutralContentBlock, { type: "text" | "thinking" }>
    ): void => {
      const blocks = blocksOf(messageID);
      const offset = blockIndex(blocks, key);
      if (blocks.published.has(key)) {
        return;
      }
      blocks.published.add(key);
      this.#ctx.frame({
        type: "assistant",
        uuid: messageID,
        contentOffset: offset,
        parent_tool_use_id: callID,
        message: { content: [block] },
      });
    };
    if (passedOver(event)) {
      return;
    }
    switch (event.type) {
      case "session.text.started":
        blockIndex(
          blocksOf(event.data.assistantMessageID),
          `text:${event.data.ordinal}`
        );
        break;
      case "session.text.delta":
        this.#ctx.frame({
          type: "stream_event",
          session_id: this.sessionId ?? undefined,
          parent_tool_use_id: callID,
          event: {
            type: "content_block_delta",
            delta: { type: "text_delta", text: event.data.delta },
          },
        });
        break;
      case "session.text.ended":
        publish(event.data.assistantMessageID, `text:${event.data.ordinal}`, {
          type: "text",
          text: event.data.text,
        });
        break;
      case "session.reasoning.ended":
        // A child's reasoning has no live block: it settles whole.
        publish(
          event.data.assistantMessageID,
          `reasoning:${event.data.ordinal}`,
          { type: "thinking", thinking: event.data.text }
        );
        break;
      case "session.tool.input.started":
        state.toolNames.set(event.data.id, event.data.name);
        blockIndex(
          blocksOf(event.data.assistantMessageID),
          `tool:${event.data.id}`
        );
        break;
      case "session.tool.called": {
        state.toolInputs.set(event.data.id, event.data.input);
        if (state.toolsEmitted.has(event.data.id)) {
          break;
        }
        this.#ctx.frame({
          type: "assistant",
          uuid: event.data.assistantMessageID,
          contentOffset: blockIndex(
            blocksOf(event.data.assistantMessageID),
            `tool:${event.data.id}`
          ),
          parent_tool_use_id: callID,
          message: {
            content: [
              {
                type: "tool_use",
                id: event.data.id,
                name: toolNameOf(state.toolNames.get(event.data.id) ?? ""),
                input: toolInputOf(event.data.input),
              },
            ],
          },
        });
        state.toolsEmitted.set(event.data.id, "called");
        break;
      }
      case "session.tool.success":
      case "session.tool.failed": {
        const { id } = event.data;
        if (state.toolsEmitted.get(id) === "resolved") {
          break;
        }
        this.#ctx.frame({
          type: "user",
          parent_tool_use_id: callID,
          message: {
            role: "user",
            content: [
              endedToolResult(
                event,
                state.toolNames.get(id) ?? "",
                state.toolInputs.get(id)
              ),
            ],
          },
        });
        state.toolsEmitted.set(id, "resolved");
        break;
      }
      // The child's turn ending needs no frame: the parent's `subagent`
      // result closes its branch.
      case "form.cancelled":
      case "form.created":
      case "form.replied":
      case "permission.asked":
      case "permission.replied":
      case "session.compaction.ended":
      case "session.compaction.failed":
      case "session.compaction.started":
      case "session.execution.failed":
      case "session.execution.interrupted":
      case "session.execution.started":
      case "session.execution.succeeded":
      case "session.inbox.delivered":
      case "session.inbox.enqueued":
      case "session.reasoning.delta":
      case "session.reasoning.started":
      case "session.retry.scheduled":
      case "session.step.ended":
      case "session.step.failed":
      case "session.step.started":
      case "session.tool.progress":
        break;
    }
  }

  // ------------------------------------------------------------- recovery

  /**
   * A session reattached while its turn was already open on the server. That
   * turn was started by a process that no longer exists, so no event of its
   * start will ever reach this one. Ask the server once: a running answer
   * opens the turn as the event would, arms the stall notice, says so in
   * the transcript, and draws what the turn has done so far
   * ({@link #turnSoFar}), the events since behind it. Fails soft: a read that
   * errors leaves the session as it is; the spawn already succeeded.
   */
  async watchResumedTurn(): Promise<void> {
    try {
      await this.#readResumedTurn();
    } finally {
      const since = this.#unreadEvents ?? [];
      this.#unreadEvents = undefined;
      for (const event of since) {
        // A part's pieces come again whole at its end.
        if (
          event.type !== "session.text.delta" &&
          event.type !== "session.reasoning.delta"
        ) {
          this.handle(event);
        }
      }
    }
  }

  /**
   * Whether a recovery handle whose turn is idle goes to sleep now ({@link
   * sleepAfterRecovery}). Its folder on the server is let go of as it sleeps,
   * which would end what it left running there: with any of that it stays for
   * good, as one that never left does.
   */
  #recoveryOver(): boolean {
    if (this.leftWork) {
      this.#sleepAfterRecoveryValue = false;
    }
    return this.#sleepAfterRecovery && !this.#busy && this.#queue.length === 0;
  }

  async #readResumedTurn(): Promise<void> {
    if (this.sessionId === null) {
      return;
    }
    const revision = this.#turnRevision;
    try {
      const running = await this.#readActivity();
      if (!this.#snapshotCurrent(revision)) {
        return;
      }
      const reattachedBusy = this.#reattachedBusy;
      this.#reattachedBusyValue = false;
      if (!running) {
        // Idle on the server, yet the hub is still owed this turn's end: it
        // ended while nothing here was subscribed.
        if (this.#turnOpen || this.#sleepAfterRecovery) {
          await this.#endMissedTurn(revision);
          if (revision !== this.#turnRevision && !this.#sleepAfterRecovery) {
            return;
          }
        }
        if (this.#recoveryOver()) {
          await this.dispose();
          this.#ctx.closed?.();
          return;
        }
        if (reattachedBusy && this.#busy && this.#turnPrompt === undefined) {
          this.#busyValue = false;
          this.#ctx.busy(false);
        }
        return;
      }
      this.#turnRevision += 1;
      this.#busyValue = true;
      this.#turnOpen = true;
      this.#ctx.busy(true);
      this.#noteServerActivity();
      this.#ctx.frame({
        type: "system",
        subtype: "resumed_mid_turn",
        session_id: this.sessionId,
        content:
          "Resumed mid-turn: the provider was still working when this session was reattached. If nothing arrives, interrupt and retry.",
      });
      await this.#drawTurnSoFar();
    } catch (error) {
      if (this.#lifetime.signal.aborted) {
        return;
      }
      console.warn(
        `[opencode] could not read the status of resumed session ${this.sessionId}: ${errorText(error)}`
      );
    }
  }

  /** What the running turn has done so far, drawn from its server's history: what the hub has of it already is the same rows by id. */
  async #drawTurnSoFar(): Promise<void> {
    const turn = await this.#turnSoFar(true);
    if (!(turn && this.#turnOpen) || this.#lifetime.signal.aborted) {
      return;
    }
    this.#turnPrompt ??= turn.prompt;
    for (const row of turn.said) {
      if (row.type === "assistant") {
        this.#replay(row, true);
      }
    }
  }

  /** A snapshot never reopens a turn a live event ended, or closes a newer send. */
  #snapshotCurrent(revision: number): boolean {
    if (this.#lifetime.signal.aborted) {
      return false;
    }
    if (revision === this.#turnRevision) {
      return true;
    }
    console.info(
      `[opencode] ${this.instanceId}: discarded stale turn snapshot revision=${revision} current=${this.#turnRevision} busy=${this.#busy} open=${this.#turnOpen}`
    );
    return false;
  }

  /**
   * A turn the hub is owed ended on the server while nothing was subscribed:
   * the agent restarted, the server was replaced, or the stream was down
   * (2.0's stream has no replay). Its replies are read back from history and
   * drawn as the live stream would have drawn them, and the turn ends as it
   * ended there: the outcome its `idle` message records, or — a turn the
   * idle server never finished — cut off with its server.
   *
   * Only the replies to the prompt this turn is for: a prompt this process
   * has just sent and the server has not delivered yet is left to its events.
   */
  async #endMissedTurn(revision: number): Promise<void> {
    const turn = await this.#turnSoFar(false);
    if (
      !(this.#snapshotCurrent(revision) && turn) ||
      (this.#turnPrompt !== undefined && turn.prompt !== this.#turnPrompt)
    ) {
      return;
    }
    const { said } = turn;
    this.#open = true;
    this.#recoveringTurnValue = true;
    try {
      for (const row of said) {
        if (row.type === "assistant") {
          this.#replay(row, false);
        }
      }
      const ending = missedTurnEnd(said);
      if (ending === "cut") {
        // Cut, not ended: the hub hands this turn back on hearing it, so a
        // recovery handle stays to take it up rather than going to sleep.
        this.#sleepAfterRecoveryValue = false;
        this.#turnEnded({
          subtype: "error_during_execution",
          is_error: true,
          errors: [SERVER_STOPPED_MID_TURN],
          serverStopped: true,
        });
      } else {
        this.#turnEnded(ending);
      }
    } finally {
      this.#recoveringTurnValue = false;
    }
  }

  /**
   * The session's last turn as its server holds it now: the last message it
   * was sent (`prompt`, by id) and what was said since, oldest first. Of one
   * still `running`, what was said since its first, where the turn before
   * it is in reach: a send may have joined it while nothing was subscribed.
   */
  async #turnSoFar(
    running: boolean
  ): Promise<{ prompt: string; said: SessionMessageInfo[] } | undefined> {
    // Newest first, a page at a time, until the newest `user` message is read
    // or the list ends: each step of a turn is a message, so a long turn's
    // prompt lies past any one page.
    const newestFirst: SessionMessageInfo[] = [];
    let cursor: string | undefined;
    do {
      const page = cursor;
      const read = await askOpencode(
        (options) =>
          this.#client.message.list(
            {
              sessionID: this.#opencodeSessionId(),
              order: "desc",
              // @limit external: OpenCode's page size for session.messages, a list its server pages by a cursor
              limit: 100,
              ...(page ? { cursor: page } : {}),
            },
            options
          ),
        this.#lifetime.signal
      );
      switch (read.kind) {
        case "answered":
          newestFirst.push(...read.value.data);
          cursor = read.value.cursor.next ?? undefined;
          break;
        case "unanswered":
          // The turn stays as it is; the caller says why.
          throw new Error(notAnswered("the session's last messages", read));
        default:
          unhandled("read", read);
      }
    } while (cursor && !newestFirst.some((row) => row.type === "user"));
    const rows = newestFirst.reverse();
    const asked = rows.findLastIndex((row) => row.type === "user");
    const prompt = rows[asked];
    if (!prompt) {
      return;
    }
    const rested = running
      ? rows.findLastIndex((row) => row.type === "idle")
      : -1;
    const began = rested < 0 ? asked : rested;
    return { prompt: prompt.id, said: rows.slice(began + 1) };
  }

  /** One stored assistant message drawn as its live events would have drawn it: of one its `running` turn still writes, the parts that are whole. */
  #replay(message: SessionMessageAssistant, running: boolean): void {
    const timestamp = new Date(message.time.created).toISOString();
    this.#created.set(message.id, timestamp);
    this.#completion = { uuid: message.id, timestamp };
    // A step still under way has counted none yet: its end adds them to it.
    const { tokens = EMPTY_TOKENS } = message;
    this.#steps.set(message.id, {
      at: message.time.created,
      tokens: pricedRequest(
        `${message.model.providerID}/${message.model.id}`,
        {
          input: tokens.input,
          output: tokens.output,
          reasoning: tokens.reasoning,
          cacheRead: tokens.cache.read,
          cacheWrite: tokens.cache.write,
        },
        message.time.created
      ),
    });
    const ordinals = { text: 0, reasoning: 0 };
    for (const block of message.content) {
      if (block.type === "text" || block.type === "reasoning") {
        const key = `${block.type}:${ordinals[block.type]}`;
        ordinals[block.type] += 1;
        if (
          running &&
          !message.time.completed &&
          block === message.content.at(-1)
        ) {
          // Its end, to come, says it whole.
          blockIndex(this.#blocksOf(message.id), key);
          continue;
        }
        this.#publish(
          message.id,
          key,
          block.type === "text"
            ? { type: "text", text: block.text }
            : { type: "thinking", thinking: block.text }
        );
        continue;
      }
      this.#replayCall(message.id, block);
    }
  }

  /** One stored tool call drawn: its row once its input is whole, its result once it has one. */
  #replayCall(
    messageID: string,
    block: Extract<SessionMessageAssistant["content"][number], { type: "tool" }>
  ): void {
    this.#toolNames.set(block.id, block.name);
    this.#toolInputs.set(block.id, block.state.input);
    blockIndex(this.#blocksOf(messageID), `tool:${block.id}`);
    const { state } = block;
    if (state.status === "streaming") {
      return;
    }
    this.#toolUse(messageID, block.id);
    const { metadata } = state;
    const settled = state.status === "completed" || state.status === "error";
    this.#toolProgress(
      messageID,
      block.id,
      metadata ?? {},
      settled,
      settled ? programThrew(state) : undefined
    );
    if (!settled) {
      this.#waitBegan(this.#runningTools, block.id);
      return;
    }
    if (this.#toolsEmitted.get(block.id) === "resolved") {
      return;
    }
    this.#ctx.frame({
      type: "user",
      message: {
        role: "user",
        content: [
          toolResultOf(
            block.id,
            block.name,
            state.input,
            state.status === "completed"
              ? { content: state.content, metadata }
              : { error: state.error },
            state.status === "error"
          ),
        ],
      },
    });
    this.#toolsEmitted.set(block.id, "resolved");
  }

  /** Reattached while the server still runs this session's turn: busy from the moment it is handed back. */
  reattachedMidTurn(): void {
    this.#turnRevision += 1;
    this.#reattachedBusyValue = true;
    this.#busyValue = true;
    this.#unreadEvents = [];
    this.#ctx.busy(true);
  }

  /** A turn an earlier agent process opened on this session and never ended: the hub is still owed its end. */
  inheritOpenTurn(): void {
    this.#open = true;
  }

  /** A recovery handle ends normally once the server says its turn is idle, and nothing of it runs in the background. */
  sleepAfterRecovery(): void {
    this.#sleepAfterRecoveryValue = true;
  }

  /**
   * Whether the open turn waits on the provider alone: no ask parked with the
   * person and no tool call running. Only such a wait can be a provider stall.
   */
  get #waitsOnProvider(): boolean {
    return (
      this.#turnOpen &&
      this.#parkedAsks.size === 0 &&
      this.#runningTools.size === 0
    );
  }

  /** Any server event is progress: re-arm the stall notice while the turn waits on the provider. */
  #noteServerActivity(): void {
    this.#clearStallTimer();
    if (!this.#waitsOnProvider) {
      return;
    }
    this.#stallTimer = later(
      "opencode stall notice",
      STALLED_TURN_MS,
      Effect.sync(() => {
        this.#stallTimer = undefined;
        detach(this.#sayStalled(), "sayStalled");
      })
    );
  }

  /** Whether OpenCode's server answers now, asked within its time. */
  #serverAnswers(): Promise<boolean> {
    return askOpencode((options) => this.#client.server.info(options)).then(
      ({ kind }) => kind === "answered",
      () => false
    );
  }

  /**
   * `send`, and a word in the session once OpenCode has not taken it in for
   * {@link HANDED_LATE_MS} and answers nothing else either. It is not given up
   * then: a server that stood still takes in what lies in its socket as it
   * goes on, so a message said to be refused would be read after all, and
   * twice once it was sent again. It stays on its way, those behind it owed,
   * until the server answers or ends.
   */
  async #handedLate<A>(send: () => Promise<A>): Promise<A> {
    let going = true;
    const letGo = later(
      "opencode handed late",
      HANDED_LATE_MS,
      Effect.sync(() => {
        detach(
          this.#serverAnswers().then((answers) => {
            if (going && !answers && !this.#lifetime.signal.aborted) {
              this.#sayServerSilent();
            }
          }),
          "handedLate"
        );
      })
    );
    try {
      return await send();
    } finally {
      going = false;
      letGo();
    }
  }

  /** What is held for it until it is handed on ({@link #drainQueue}) waits on a server that doesn't answer. */
  heldBySilence(): void {
    if (this.#queue.length > 0) {
      this.#sayServerSilent();
    }
  }

  /** Once, until the server gives a sign of life. */
  #sayServerSilent(): void {
    if (this.#silenceSaid !== undefined) {
      return;
    }
    this.#silenceSaid = Date.now();
    this.#ctx.frame({
      type: "system",
      subtype: "provider_stalled",
      // One of its own: the same words said again later are said again.
      uuid: crypto.randomUUID(),
      session_id: this.sessionId ?? undefined,
      content:
        "OpenCode's server isn't answering. What was sent here waits, and goes on once it answers. If it doesn't, stop the session: that restarts the server.",
    });
  }

  /** Says the turn's silence, and whose it is: OpenCode's own, when it doesn't answer either, else the provider's. */
  async #sayStalled(): Promise<void> {
    const answers = await this.#serverAnswers();
    // Something came, or the turn ended, while OpenCode was asked.
    if (
      this.#stallTimer !== undefined ||
      !this.#waitsOnProvider ||
      this.#lifetime.signal.aborted
    ) {
      return;
    }
    if (!answers) {
      this.#sayServerSilent();
      return;
    }
    this.#ctx.frame({
      type: "system",
      subtype: "provider_stalled",
      // One of its own: the same words said again later are said again.
      uuid: crypto.randomUUID(),
      session_id: this.sessionId ?? undefined,
      content:
        "Still waiting on the provider with no output — the turn is open and may yet complete. If this persists, interrupt and retry.",
    });
  }

  /** The turn waits on `id` (a parked ask, a running tool call): the provider is not the one silent. */
  #waitBegan(waits: Set<string>, id: string): void {
    waits.add(id);
    this.#clearStallTimer();
  }

  /** `id` is no longer waited on; once nothing else is, the provider's silence is timed from now. */
  #waitEnded(waits: Set<string>, id: string): void {
    if (waits.delete(id)) {
      this.#noteServerActivity();
    }
  }

  #clearStallTimer(): void {
    if (this.#stallTimer !== undefined) {
      this.#stallTimer();
      this.#stallTimer = undefined;
    }
  }

  // ------------------------------------------------------------- sends

  /** Whether this handle ended with its server, or is about to: nothing that fails on it now is OpenCode's answer. */
  async #endedWithServer(): Promise<boolean> {
    return this.#lifetime.signal.aborted || (await this.#serverLost());
  }

  /**
   * A send that failed, said to its sender. One whose server ended under it
   * was refused by nobody: it stays handed to this session, whose end gives
   * it back for the next server ({@link serverEnded}). One OpenCode has no
   * conversation for any more ends the session as gone, as its start would.
   */
  #refuse(uuid: string, error: unknown): void {
    if (this.#lifetime.signal.aborted) {
      return;
    }
    if (notTaken(error) || notFound(error)) {
      detach(this.#refuseOnceRead(uuid, error), "refuse");
      return;
    }
    this.#ctx.rejected(uuid, error);
  }

  /** {@link #refuse} for an error that may be the server's end, or the conversation's. */
  async #refuseOnceRead(uuid: string, error: unknown): Promise<void> {
    if (notTaken(error) && (await this.#endedWithServer())) {
      return;
    }
    const why = notFound(error)
      ? await this.#missing(error).catch(() => error)
      : error;
    if (this.#lifetime.signal.aborted) {
      return;
    }
    // Only what became of the conversation has a kind (opencode.ts `missingSession`).
    if (lastErrorKindOf(why) === undefined) {
      this.#ctx.rejected(uuid, error);
      return;
    }
    // The send goes back with the session, which fails it with that reason,
    // or keeps it for its next start.
    this.#ctx.failed(why);
    await this.dispose();
    this.#ctx.closed?.();
  }

  /**
   * The message send `uuid` is. One handed over again after its server ended
   * is still in the session's inbox when it was admitted there, for OpenCode
   * keeps the inbox across servers: it goes in under that same id, which
   * OpenCode takes as the message it has (2.3.0: a prompt under an id it holds
   * adds nothing), so the model never reads it twice.
   */
  #messageOf(uuid: string): string {
    for (const id of this.#admitted) {
      if (isMessageOf(id, uuid)) {
        this.#admitted.delete(id);
        return id;
      }
    }
    return messageId(sendTail(uuid));
  }

  send(
    message: SentMessage,
    extras: {
      attachments?: { name: string; content: string }[];
      images?: { mediaType: string; data: string }[];
    }
  ): void {
    const { content } = message.message;
    let text =
      typeof content === "string"
        ? content
        : content
            .filter(
              (block): block is { type: "text"; text: string } =>
                block.type === "text"
            )
            .map((block) => block.text)
            .join("\n");
    text = withPastedText(text, extras.attachments ?? []);
    const said = personWords(message);
    if (isQuietNote(message)) {
      const { uuid } = message;
      this.#queue.push({
        text,
        files: [],
        messageID: this.#messageOf(uuid),
        note: true,
        said,
        uuid,
      });
      this.#drainQueue();
      return;
    }
    this.#sleepAfterRecoveryValue = false;
    this.#turnRevision += 1;
    const files = (extras.images ?? []).map((image) => ({
      uri: `data:${image.mediaType};base64,${image.data}`,
      name: "image",
    }));
    // The message it becomes is named up front, and the hub told at once, so
    // OpenCode's word that the message is read says which send it was.
    const { uuid } = message;
    const messageID = this.#messageOf(uuid);
    this.#ctx.frame({
      type: "system",
      subtype: MESSAGES_STORED,
      storedAs: { [uuid]: messageID },
      session_id: this.sessionId ?? undefined,
    });
    // The turn under way took it from the inbox before it came again.
    if (this.#readAhead.delete(messageID)) {
      this.#ctx.frame({
        type: "system",
        subtype: MESSAGES_READ,
        read: [uuid],
        storedAs: { [uuid]: messageID },
        session_id: this.sessionId ?? undefined,
      });
      return;
    }
    if (movesCommands(message)) {
      this.#sendsNow.add(messageID);
    }
    // Held while the gate holds it, behind whatever it holds already: every
    // send is taken up in the order it was sent ({@link #drainQueue}).
    if (
      this.#isConfigGateHeld(this.#busy) ||
      this.#draining ||
      this.#queue.length > 0
    ) {
      this.#queue.push({ text, files, messageID, said, uuid });
      this.#drainQueue();
      return;
    }
    // Idle or busy, every send is admitted at once: OpenCode's inbox keeps it
    // and delivers it at the running turn's next step, which is when it is read.
    this.#ctx.busy(true);
    const command = commandIn(text);
    if (command) {
      detach(
        this.#commandOrPrompt(command, { text, said }, files, messageID, uuid),
        "commandOrPrompt"
      );
    } else {
      this.#prompt({ text, said }, files, messageID, uuid);
    }
  }

  /**
   * One send admitted as message `messageID`, after every send before it:
   * several handed over at once (what a session's last server never read)
   * raced each other into the inbox, and were read out of order. A prompt
   * OpenCode refuses is that send's failure; the session goes on.
   */
  #prompt(
    words: Worded,
    files: { uri: string; name: string }[],
    messageID: string,
    uuid: string
  ): void {
    detach(
      this.#admissions.run(() =>
        this.#dispatchPrompt(words, files, messageID, uuid)
      ),
      "dispatchPrompt"
    );
  }

  async #dispatchPrompt(
    words: Worded,
    files: { uri: string; name: string }[],
    messageID: string,
    uuid: string
  ): Promise<void> {
    try {
      await this.#handOver(() =>
        this.#sendPrompt(words, files, messageID, uuid)
      );
    } catch (error) {
      this.#refuse(uuid, error);
      this.#drained(messageID);
    }
  }

  /** {@link #dispatchPrompt}'s send, which says itself how it failed. */
  async #sendPrompt(
    words: Worded,
    files: { uri: string; name: string }[],
    messageID: string,
    uuid: string
  ): Promise<void> {
    let marked: string;
    try {
      marked = await this.#withSkillMarkers(words);
    } catch (error) {
      this.#refuse(uuid, error);
      this.#drained(messageID);
      return;
    }
    // A send into a turn already under way joins it; one into a session at
    // rest opens the turn it starts.
    const joins = this.turnInFlight;
    const answered = this.#turnPrompt;
    this.#turnOpen = true;
    this.#turnPrompt = messageID;
    this.#noteServerActivity();
    // Held until the server has it: a restart before then loses the send.
    const handed = holdRestart("write", `prompt:${messageID}`);
    const now = this.#sendsNow.delete(messageID);
    try {
      await this.#promptOnce({
        sessionID: this.#opencodeSessionId(),
        id: messageID,
        text: marked,
        ...(files.length > 0 ? { files } : {}),
        ...(now ? { metadata: { [SEND_NOW_METADATA]: true } } : {}),
      });
    } catch (error) {
      if (notTaken(error) && (await this.#endedWithServer())) {
        return;
      }
      // A prompt that was never admitted opens no turn there, so no event
      // will ever settle it: the turn it would have opened is cleared here,
      // or the session strands busy with every later send queuing behind
      // nothing. One that joined a turn under way leaves that turn as it was,
      // its own end still to come.
      if (joins) {
        this.#turnPrompt = answered;
      } else {
        this.#turnOpen = false;
        this.#clearStallTimer();
        this.#busyValue = false;
      }
      this.#ctx.busy(this.#busy);
      this.#sendRefused(uuid, error);
    } finally {
      handed();
      this.#drained(messageID);
    }
  }

  /**
   * `input` in the session's inbox, once. A connection that broke under it (a
   * server that stood still closes the ones it kept waiting as it goes on)
   * says nothing of whether it arrived, so it is sent again to a server that
   * answers: OpenCode takes an id once ("Sending the same ID again returns
   * the original item instead of adding a second one, so retries are safe").
   */
  async #promptOnce(
    input: { id: string } & Parameters<OpencodeClient["session"]["prompt"]>[0]
  ): Promise<void> {
    for (let tries = 1; ; tries += 1) {
      try {
        await this.#client.session.prompt(input);
        return;
      } catch (error) {
        if (
          !unreachable(error) ||
          tries === PROMPT_TRIES ||
          (await this.#endedWithServer())
        ) {
          throw error;
        }
      }
    }
  }

  /**
   * A send OpenCode refused, said to its sender. One it could not route
   * (`provider.no-route`: OpenCode 2.0.29's `ModelUnavailableError`, "Model
   * unavailable: <provider>/<model>", when no provider of the session's
   * server runs its model) says what that server does run, in the words the
   * hub refuses such a start with (core `unlistedModelRefusal`), so the
   * person can pick one or sign in to the provider here. Any other refusal,
   * and one whose server's models cannot be read, is OpenCode's own.
   */
  #sendRefused(uuid: string, error: unknown): void {
    const model = this.#model;
    if (!(model && refusalType(error) === "provider.no-route")) {
      this.#refuse(uuid, error);
      return;
    }
    detach(
      opencodeCatalog(
        this.#client,
        this.#directory,
        this.#lifeOf(this.#client)
      ).then(
        (rows) =>
          this.#refuse(
            uuid,
            unlistedModelRefusal("opencode", machineLabel(hostname()), model, {
              read: true,
              rows,
            }) ?? error
          ),
        () => this.#refuse(uuid, error)
      ),
      "sendRefused"
    );
  }

  /**
   * Delivers what the config gate held, in arrival order, one admission at a
   * time. A send into a running turn passes a retiring server's hold (the
   * gate's `joinsTurn`): it starts no turn there, so the session can still
   * come to rest and move, and it is read at the turn's next step, never
   * behind the turn.
   */
  #drainQueue(): void {
    if (
      this.#lifetime.signal.aborted ||
      this.#draining ||
      this.#isConfigGateHeld(this.#busy)
    ) {
      return;
    }
    const next = this.#queue.shift();
    if (!next) {
      return;
    }
    this.#draining = next.messageID;
    if (next.note) {
      detach(this.#keepNote(next, next.messageID, next.uuid), "keepNote");
      return;
    }
    this.#ctx.busy(true);
    this.#prompt(next, next.files, next.messageID, next.uuid);
  }

  /**
   * CawCo's quiet note, admitted to the session's inbox to run nothing
   * (`resume: false`): OpenCode keeps it there, through a restart of its
   * server too, and delivers it with the next prompt, ahead of its words
   * (measured, OpenCode 2.3.0). No turn of this session's opens for it. It
   * is said read once OpenCode has it: a process that stops from then on
   * leaves it in the conversation, and handing it back would store it twice.
   */
  async #keepNote(
    words: Worded,
    messageID: string,
    uuid: string
  ): Promise<void> {
    const handed = holdRestart("write", `note:${messageID}`);
    try {
      await this.#handOver(async () => {
        const text = await this.#withSkillMarkers(words);
        this.#keptNotes.add(messageID);
        await this.#promptOnce({
          sessionID: this.#opencodeSessionId(),
          id: messageID,
          text,
          resume: false,
        });
      }, false);
      this.#ctx.frame({
        type: "system",
        subtype: MESSAGES_READ,
        read: [uuid],
        storedAs: { [uuid]: messageID },
        session_id: this.sessionId ?? undefined,
      });
    } catch (error) {
      this.#keptNotes.delete(messageID);
      this.#refuse(uuid, error);
    } finally {
      handed();
      this.#drained(messageID);
    }
  }

  /** A held send is admitted, one way or the other: the next may go. */
  #drained(messageID: string): void {
    if (messageID === this.#draining) {
      this.#draining = undefined;
      this.#drainQueue();
    }
  }

  /** The commands and skills this session's location has, read once. */
  #commandsOf(): Promise<KnownCommands> {
    this.#commands ??= Promise.all([
      this.#client.command.list(at(this.#directory)),
      this.#client.skill.list(at(this.#directory)),
    ]).then(([commands, skills]) => ({
      commands: new Set(commands.data.map((command) => command.name)),
      skills: new Map(
        skills.data.map((skill) => [skill.name, skill.id] as const)
      ),
      files: new Map(
        skills.data.map((skill) => [skill.name, skill.path] as const)
      ),
    }));
    this.#commands.catch(() => {
      this.#commands = null;
    });
    return this.#commands;
  }

  /**
   * `text` with each skill the person's words in it (`said`) name marked for
   * the agent to load ({@link withSkillMarkers}). The words of a prompt or of
   * a command's arguments: an opening `/name` OpenCode runs itself never
   * reaches it ({@link #commandOrPrompt}).
   */
  async #withSkillMarkers({ said, text }: Worded): Promise<string> {
    if (!mayNameSkill(said)) {
      return text;
    }
    const { files } = await this.#commandsOf();
    const known = listedSkillFiles(files);
    return withSkillMarkers(
      text,
      said,
      await withFleetNamed(said.join("\n"), known, this.#directory),
      false
    );
  }

  /** A `/name` send: OpenCode's command, a skill, `/compact`, `/mcp`, or else a plain prompt. */
  async #commandOrPrompt(
    command: { args: string; name: string; rest: string },
    words: Worded,
    files: { uri: string; name: string }[],
    messageID: string,
    uuid: string
  ): Promise<void> {
    let known: KnownCommands;
    try {
      known = await this.#commandsOf();
    } catch (error) {
      this.#refuse(uuid, error);
      return;
    }
    // `/compact` and `/mcp` are no registered commands: they are the server's
    // own calls, never a prompt to the model.
    if (command.name === "compact" && !known.commands.has(command.name)) {
      await this.#compact(uuid, messageID);
      return;
    }
    if (command.name === "mcp" && !known.commands.has(command.name)) {
      await this.#mcpCommand(command.args, uuid);
      return;
    }
    const skill = known.skills.get(command.name);
    if (!(known.commands.has(command.name) || skill)) {
      this.#prompt(words, files, messageID, uuid);
      return;
    }
    // A skill's words are a prompt, CawCo's among them; a command's are what
    // its template puts to use, in a shell line too: the sender's alone.
    const args = {
      text: skill ? command.rest : command.args,
      said: argsSaid(words.said),
    };
    await this.#runCommand(
      { args, name: command.name },
      files,
      messageID,
      uuid,
      skill
    );
  }

  /** A known command, or a skill by its id, run as the send `uuid` (message `messageID`). */
  async #runCommand(
    command: { args: Worded; name: string },
    files: { uri: string; name: string }[],
    messageID: string,
    uuid: string,
    skill: string | undefined
  ): Promise<void> {
    try {
      await this.#handOver(() =>
        this.#sendCommand(command, files, messageID, uuid, skill)
      );
    } catch (error) {
      this.#refuse(uuid, error);
    }
  }

  /** {@link #runCommand}'s send, which says itself how it failed. */
  async #sendCommand(
    command: { args: Worded; name: string },
    files: { uri: string; name: string }[],
    messageID: string,
    uuid: string,
    skill: string | undefined
  ): Promise<void> {
    this.#turnOpen = true;
    this.#turnPrompt = messageID;
    const handed = holdRestart("write", `command:${messageID}`);
    try {
      const sessionID = this.#opencodeSessionId();
      if (skill) {
        // A skill is activated as a message of its own; words after it are
        // the prompt it answers, else the activation itself resumes the turn.
        await this.#client.experimental.session.skill({
          sessionID,
          id: skill,
          resume: command.args.text.trim() === "",
        });
        if (command.args.text.trim() === "") {
          this.#ctx.frame({
            type: "system",
            subtype: MESSAGES_READ,
            read: [uuid],
            session_id: this.sessionId ?? undefined,
          });
        } else {
          await this.#client.session.prompt({
            sessionID,
            id: messageID,
            text: await this.#withSkillMarkers(command.args),
            ...(files.length > 0 ? { files } : {}),
          });
        }
      } else {
        await this.#client.session.command({
          sessionID,
          name: command.name,
          text: await this.#withSkillMarkers(command.args),
          ...(files.length > 0 ? { files } : {}),
        });
        this.#ctx.frame({
          type: "system",
          subtype: MESSAGES_READ,
          read: [uuid],
          session_id: this.sessionId ?? undefined,
        });
      }
    } catch (error) {
      this.#sendRefused(uuid, error);
    } finally {
      handed();
    }
  }

  /**
   * `/mcp connect|disconnect <server>`. 2.0 has no HTTP route for an MCP
   * server's OAuth sign-in or sign-out (only `opencode mcp auth|logout` on the
   * server's machine), so those are refused with where they are done.
   */
  async #mcpCommand(args: string, uuid: string): Promise<void> {
    const [verb = "", server = ""] = args.trim().split(WHITESPACE_RE);
    this.#ctx.frame({
      type: "system",
      subtype: MESSAGES_READ,
      read: [uuid],
      session_id: this.sessionId ?? undefined,
    });
    try {
      if (!(verb && server)) {
        throw new Error(MCP_USAGE);
      }
      const target = { server, ...at(this.#directory) };
      if (verb === "connect" || verb === "reconnect") {
        await this.#client.experimental.mcp.connect(target);
      } else if (verb === "disconnect") {
        await this.#client.experimental.mcp.disconnect(target);
      } else if (verb === "auth" || verb === "login" || verb === "logout") {
        throw new Error(
          `OpenCode 2.0 signs an MCP server in or out only on its own machine (opencode mcp ${verb === "logout" ? "logout" : "auth"} ${server}). A fleet server signs in from the dashboard: ${configurePage("mcp")}.`
        );
      } else {
        throw new Error(`Unknown /mcp verb "${verb}". ${MCP_USAGE}`);
      }
    } catch (error) {
      this.#refuse(uuid, error);
    } finally {
      // The server's own call, no turn: the session is as busy as the turn
      // under way, if one is (`send` said it busy as the command went in).
      this.#ctx.busy(this.#busy);
    }
  }

  /**
   * Compacts the session (`POST …/compact`: 2.0 admits it to the inbox and
   * runs it at the next step boundary, or now when idle, on the session's own
   * model). OpenCode keeps no user message for it, so the send is said read
   * as OpenCode delivers the compaction, under the inbox id CawCo names it
   * by: inside the execution that runs it, whose end is the turn's result.
   * Said once the call returned instead, it came after that result when the
   * compaction ran at once (an idle session's): it opened a turn of the
   * hub's that no result closed, and a move's `/compact` waited on its
   * machine's idle reading to go on.
   */
  async #compact(uuid: string, id: string): Promise<void> {
    this.#compactions.set(id, uuid);
    try {
      await this.#handOver(() =>
        this.#client.session.compact({
          sessionID: this.#opencodeSessionId(),
          id,
        })
      );
    } catch (error) {
      this.#compactions.delete(id);
      this.#sendRefused(uuid, error);
    }
  }

  /** The session's skills, each as a message of its own, in order: its first dispatch's last step (constructor). */
  async #loadSkills(names: readonly string[]): Promise<void> {
    if (names.length === 0) {
      return;
    }
    const { skills } = await this.#commandsOf();
    const sessionID = this.#opencodeSessionId();
    for (const name of names) {
      const id = skills.get(name);
      if (!id) {
        throw new Error(
          `OpenCode has no skill “${name}” at ${this.#directory}.`
        );
      }
      const loaded = await askOpencode((options) =>
        this.#client.experimental.session.skill(
          { sessionID, id, resume: false },
          options
        )
      );
      switch (loaded.kind) {
        case "answered":
          break;
        case "unanswered":
          throw new Error(notAnswered(`the skill “${name}”`, loaded));
        default:
          unhandled("read", loaded);
      }
    }
    // The server keeps them, through a restart of this agent.
    forgetLaunchSkills(this.instanceId);
  }

  // ------------------------------------------------------------- controls

  /**
   * Where OpenCode compacts this session on its own (agent
   * compaction-points.ts `opencodeCompactsAt`): its model's limit, from the
   * location's catalog, and the location's compaction config, each document
   * in turn as OpenCode configures it. Read as each turn starts, so its
   * result says it; a read that fails says none.
   */
  async #readCompactsAt(): Promise<void> {
    const ref = this.#model ? splitModel(this.#model) : undefined;
    if (!ref?.providerID) {
      this.#compactsAt = undefined;
      return;
    }
    try {
      const [listed, entries] = await Promise.all([
        this.#client.model.list(at(this.#directory)),
        this.#client.config.get(at(this.#directory)),
      ]);
      const model = listed.data.find(
        (one) => one.providerID === ref.providerID && one.id === ref.id
      );
      let compaction: { auto?: boolean; buffer?: string | number } = {};
      for (const entry of entries) {
        const set =
          entry.type === "document" ? entry.info.compaction : undefined;
        if (set) {
          compaction = {
            ...compaction,
            ...(set.auto === undefined ? {} : { auto: set.auto }),
            ...(set.buffer === undefined ? {} : { buffer: set.buffer }),
          };
        }
      }
      this.#compactsAt = model
        ? opencodeCompactsAt(model.limit, compaction)
        : undefined;
    } catch (error) {
      this.#compactsAt = undefined;
      console.warn(
        `[opencode] ${this.instanceId}: where OpenCode compacts this session could not be read: ${errorText(error)}`
      );
    }
  }

  /** The model's context window, from the location's catalog. */
  async #contextLimit(): Promise<number> {
    const ref = this.#model ? splitModel(this.#model) : undefined;
    if (!ref?.providerID) {
      return 200_000;
    }
    const listed = await this.#client.model.list(at(this.#directory));
    const model = listed.data.find(
      (one) => one.providerID === ref.providerID && one.id === ref.id
    );
    return model ? requestWindow(model.limit) : 200_000;
  }

  /** The slash commands and skills OpenCode offers at this session's directory. */
  supportedCommands(): Promise<SlashCommand[]> {
    return opencodeSlashCommands(
      this.#client,
      this.#directory,
      this.#lifeOf(this.#client)
    );
  }

  /** An MCP change refused while a config reload replaces the server it would reach: the two must not race. */
  #mcpUngated(method: string): void {
    if (this.#isConfigGateHeld()) {
      throw new Error(`${method} blocked: config reload in progress`);
    }
  }

  /**
   * Its controls (core traits.ts `sessionControls`), with the session
   * credential's install and verify ({@link credentialControls}).
   */
  readonly controls: SessionControls<"opencode"> = {
    ...credentialControls(
      (credential, initial) => this.#installCredential(credential, initial),
      () => this.#verifyCredential()
    ),
    [CONTROL_INTERRUPT]: () => this.interrupt(),
    [CONTROL_SET_MODEL]: (model) => {
      this.#model = model;
      return Promise.resolve();
    },
    [CONTROL_SET_EFFORT]: (effort) => {
      this.#effort = effort;
      this.sayEffort();
      return Promise.resolve();
    },
    [CONTROL_SET_PERMISSION_MODE]: (mode) => {
      this.#permissionMode = offeredMode(mode, "opencode");
      this.#answerOpen();
      return Promise.resolve({ permissionMode: mode });
    },
    [CONTROL_CONTEXT_USAGE]: async () => {
      const tokens = this.#lastTokens;
      const total =
        tokens.input +
        tokens.output +
        tokens.reasoning +
        tokens.cache.read +
        tokens.cache.write;
      const maxTokens = await this.#contextLimit();
      return {
        totalTokens: total,
        maxTokens,
        // @limit external: a percentage runs from 0 to 100
        percentage: Math.min(100, Math.round((total / maxTokens) * 100)),
        categories: [
          {
            name: "Input",
            tokens: tokens.input,
            color: "blue",
          },
          {
            name: "Output",
            tokens: tokens.output,
            color: "green",
          },
          {
            name: "Reasoning",
            tokens: tokens.reasoning,
            color: "orange",
          },
        ],
      };
    },
    [CONTROL_SUPPORTED_MODELS]: () =>
      opencodeCatalog(
        this.#client,
        this.#directory,
        this.#lifeOf(this.#client)
      ),
    [CONTROL_SUPPORTED_COMMANDS]: () => this.supportedCommands(),
    [CONTROL_RELOAD_SKILLS]: async () => {
      this.#commands = null;
      return {
        skills: (
          await opencodeSlashCommands(
            this.#client,
            this.#directory,
            this.#lifeOf(this.#client)
          )
        ).filter((command) => command.kind === "skill"),
      };
    },
    [CONTROL_MCP_STATUS]: async () => {
      const listed = await this.#client.mcp.list(at(this.#directory));
      return listed.data.map((server): McpServerStatus => ({
        name: server.name,
        status:
          server.status.status === "needs_auth"
            ? "needs-auth"
            : server.status.status,
        ...("error" in server.status ? { error: server.status.error } : {}),
      }));
    },
    [CONTROL_MCP_RECONNECT]: async (name) => {
      this.#mcpUngated(CONTROL_MCP_RECONNECT);
      await this.#client.experimental.mcp.connect({
        server: name,
        ...at(this.#directory),
      });
      const listed = await this.#client.mcp.list(at(this.#directory));
      const status = listed.data.find((server) => server.name === name)?.status
        .status;
      if (status !== "connected") {
        throw new Error(
          `MCP ${name} is not connected (${status ?? "missing"}).`
        );
      }
    },
    [CONTROL_MCP_TOGGLE]: async (name, enabled) => {
      this.#mcpUngated(CONTROL_MCP_TOGGLE);
      const target = { server: name, ...at(this.#directory) };
      await (enabled
        ? this.#client.experimental.mcp.connect(target)
        : this.#client.experimental.mcp.disconnect(target));
    },
    // The fleet's servers ride the launch config, so a change starts a new
    // server and each session moves to it once idle; until then one gained
    // is added at this session's directory and one gone removed there
    // ({@link #takeFleetMcp}), and one OpenCode holds failed is started
    // again there (opencode.ts `#startFailed`). What each reads at the
    // directory is the answer: OpenCode lists a connected server's tools at
    // the session's next step.
    [CONTROL_MCP_FLEET_CHANGED]: async (changes) => {
      await this.#takeFleetMcp(changes.map(({ name }) => name));
      const taken = await this.#fleetMcpHeld(changes);
      console.info(
        `[opencode] ${this.instanceId}: fleet MCP ${taken.servers.map(({ name, kind, status }) => `${name} ${kind}: ${status}`).join("; ")}`
      );
      return taken;
    },
    [CONTROL_MCP_FLEET_HEAL]: (names) => this.#healFleetMcp(names ?? []),
  };

  /**
   * The fleet servers `names` as a location booted now would have them, at
   * this session's directory on the server it runs on: one it lacks added
   * through the location's gate (`mcp.add`: "Add an MCP server at runtime or
   * replace an existing one, connecting it immediately", OpenCode's API),
   * and one the fleet no longer loads there removed. The directory's
   * sessions share its servers, so they take a change one after another.
   */
  async #takeFleetMcp(names: readonly string[]): Promise<void> {
    await takingMcp
      .run(this.#directory, async () => {
        const client = this.#client;
        const where = at(this.#directory);
        const [wanted, listed] = await Promise.all([
          loadedMcpAt(this.#directory),
          client.mcp.list(where),
        ]);
        const has = new Set(listed.data.map((server) => server.name));
        let added = false;
        for (const name of names) {
          if (!(name in wanted)) {
            if (has.has(name)) {
              await client.experimental.mcp.remove({ server: name, ...where });
            }
          } else if (!has.has(name) && this.#takesServer(name)) {
            await client.experimental.mcp.add({
              server: name,
              config: this.#gatedServer(name),
              ...where,
            });
            added = true;
          }
        }
        if (added) {
          await waitForMcp(client, this.#directory, this.#lifetime.signal);
        }
      })
      .catch((error: unknown) =>
        console.warn(
          `[opencode] ${this.instanceId}: fleet MCP ${names.join(", ")} not taken in place: ${error instanceof Error ? error.message : String(error)}`
        )
      );
  }

  /** Whether the location may be given fleet server `name` for this session: one of its own, and no browser tools where every session of a folder would share one page (opencode-plugin-module.ts `transformMcp`). */
  #takesServer(name: string): boolean {
    return (
      (this.#onlyServers?.has(name) ?? true) &&
      (name !== CHROME_DEVTOOLS || this.#ctx.workspace !== undefined)
    );
  }

  /** Fleet server `name` on the location's gate, by the host key, as CawCo's plugin settles each (opencode-plugin-module.ts `settleServer`). */
  #gatedServer(name: string): ExperimentalMcpAddInput["config"] {
    const gate = this.#ctx.mcpGate;
    if (!gate) {
      throw new Error("this session has no MCP gate");
    }
    const { url, headers } = hostedEntry(
      `${gate.base}${encodeURIComponent(name)}${locationQuery(this.#directory)}`
    );
    return {
      type: "remote",
      url,
      ...(headers ? { headers } : {}),
      oauth: false,
      timeout: { startup: MCP_CONNECT_MS, catalog: MCP_CONNECT_MS },
    };
  }

  /** Each changed server as OpenCode holds it at this session's directory: it lists a connected server's tools at the session's next step. */
  async #fleetMcpHeld(
    changes: readonly FleetMcpChange[]
  ): Promise<FleetMcpTakeAnswer> {
    const listed = await this.#client.mcp.list(at(this.#directory));
    return {
      servers: changes.map(({ name, kind }) => {
        const status = listed.data.find(
          (server) => server.name === name
        )?.status;
        return {
          name,
          kind,
          status: status?.status ?? "gone",
          holds: status?.status === "connected",
          ...(status && "error" in status ? { error: status.error } : {}),
        };
      }),
    };
  }

  /**
   * The hub's ask of named fleet servers (core `CONTROL_MCP_FLEET_HEAL`):
   * one the directory lacks is added there ({@link #takeFleetMcp}), and one
   * OpenCode holds failed at this session's directory is started again
   * there, as `CONTROL_MCP_RECONNECT` starts it, and each is answered as
   * OpenCode holds it afterwards.
   */
  async #healFleetMcp(names: readonly string[]): Promise<FleetMcpTakeAnswer> {
    await this.#takeFleetMcp(names);
    const asked = names.map((name) => ({ name, kind: "signed-in" as const }));
    const before = await this.#fleetMcpHeld(asked);
    for (const { name, status } of before.servers) {
      if (status === "failed") {
        await this.#client.experimental.mcp
          .connect({ server: name, ...at(this.#directory) })
          .catch((error: unknown) =>
            console.warn(
              `[opencode] ${this.instanceId}: fleet MCP ${name} did not start again: ${error instanceof Error ? error.message : String(error)}`
            )
          );
      }
    }
    const after = before.servers.some(({ status }) => status === "failed")
      ? await this.#fleetMcpHeld(asked)
      : before;
    console.info(
      `[opencode] ${this.instanceId}: fleet MCP read ${after.servers.map(({ name, status }) => `${name}: ${status}`).join("; ")}`
    );
    return after;
  }

  /**
   * The record of this session on `credential`, whole, as the agent has it
   * placed: its workspace and the file its commands read their credential
   * from there, or a session's in none its container doors and a host-scope
   * delegate's `TMPDIR`. A workspace's has neither of those (session.ts
   * `#sessionContext`): its boundary reaches no runtime and gives its own
   * `TMPDIR`.
   */
  #recordOf(credential: string): HeldCredential {
    return {
      containerEnv: this.#ctx.containerEnv ?? {},
      credential,
      credentialEnv: this.#ctx.credentialEnv?.(credential) ?? {},
      instanceId: this.instanceId,
      tmp: this.#ctx.hostTmp ?? null,
      workspace: this.#ctx.workspace ?? null,
    };
  }

  /**
   * The credential the plugin stamps into each CawCo call, recorded by
   * OpenCode session id and acknowledged with itself: a session this agent
   * launched installs the one the hub minted for this spawn, a running one
   * the one it is given in its place ({@link #replaced}).
   */
  async #installCredential(
    credential: string,
    initial: boolean
  ): Promise<SessionCredentialInstall> {
    const sessionId = this.#opencodeSessionId();
    const before = initial ? undefined : readOpencodeCredentials()[sessionId];
    storeOpencodeCredential(
      sessionId,
      before ? this.#replaced(before, credential) : this.#recordOf(credential)
    );
    try {
      await (initial
        ? acknowledgeSessionCredential(credential)
        : acknowledgeReplacement(credential));
    } catch (error) {
      // Not taken: a running session goes on with the one it had. One stopped
      // meanwhile has no record any more, and gets none back.
      if (readOpencodeCredentials()[sessionId]?.credential === credential) {
        if (before) {
          storeOpencodeCredential(sessionId, before);
        } else {
          forgetOpencodeCredential(sessionId);
        }
      }
      throw error;
    }
    return {
      installed: true,
      harness: "opencode",
      instanceId: this.instanceId,
    };
  }

  /**
   * A running session's record with `credential` in place of the one it had:
   * where it works, its doors and its scratch dir stay as its start recorded
   * them. Refused where this agent took it back in no workspace and its
   * record names one ({@link #verifyCredential} leaves that), whose commands
   * don't read this one's credential files: it takes one at its next start.
   */
  #replaced(record: HeldCredential, credential: string): HeldCredential {
    if (!this.#placedAsRecorded(record)) {
      throw new Error(
        "Live OpenCode credential installation refused: this machine places the session elsewhere than its record does. It takes one on its next start."
      );
    }
    return {
      ...record,
      credential,
      credentialEnv: this.#ctx.credentialEnv?.(credential) ?? {},
    };
  }

  /** Whether this agent has the session where `record` says it works: not one taken back in none whose record names a workspace, nor one whose record is not looked at yet ({@link #verifyCredential}). */
  #placedAsRecorded(record: HeldCredential): boolean {
    return record.workspace === (this.#ctx.workspace ?? null);
  }

  /** For a session on THE OLD WAY (session-credential.ts). */
  nameCredentialFile(): void {
    const sessionId = this.#opencodeSessionId();
    const held = readOpencodeCredentials()[sessionId];
    if (
      held &&
      !held.credentialEnv?.[CAWCO_ENV.sessionCredentialFile] &&
      this.#placedAsRecorded(held)
    ) {
      storeOpencodeCredential(sessionId, {
        ...held,
        credentialEnv: this.#ctx.credentialEnv?.(held.credential) ?? {},
      });
    }
  }

  /**
   * A session an earlier agent launched still holds its credential in the
   * store the plugin reads. Where it works is the workspace it is taken back
   * in (session.ts `#placeOf`: the hub's word, or its folder's where the hub
   * has none), whatever its start recorded. Taken back in none, it stays as
   * recorded: a record that names a workspace is never turned into none.
   * One a build before 0.1.12 started has none on record, and is given its
   * own: that goes with THE OLD WAY (session-credential.ts).
   */
  async #verifyCredential(): Promise<{ credential: string }> {
    const sessionId = this.#opencodeSessionId();
    const held = readOpencodeCredentials()[sessionId];
    if (!held?.credential) {
      throw new Error("This OpenCode session holds no session credential.");
    }
    const { workspace } = this.#ctx;
    if (workspace && held.workspace !== workspace) {
      storeOpencodeCredential(sessionId, this.#recordOf(held.credential));
    } else if (held.workspace === undefined) {
      storeOpencodeCredential(sessionId, { ...held, workspace: null });
    }
    const { credential } = held;
    await acknowledgeSessionCredential(credential);
    console.info(`[opencode] held credential verified ${this.instanceId}`);
    return { credential };
  }

  #opencodeSessionId(): string {
    if (!this.sessionId) {
      throw new Error("This OpenCode session has no session id.");
    }
    return this.sessionId;
  }

  /** Cuts the turn, and ends every command it runs in the background, as an interrupt does on every other harness. */
  async interrupt(): Promise<void> {
    this.#interrupting = true;
    try {
      await endRun(this.#client, this.#opencodeSessionId());
      await this.#endCommands("interrupted");
    } finally {
      this.#interrupting = false;
    }
  }

  /** {@link HarnessSession.endBackground}. */
  async endBackground(): Promise<void> {
    await this.#endCommands("finished");
  }

  async #endCommands(why: Exclude<CommandsEnd, "stopped">): Promise<void> {
    await this.#endLeft(why);
    for (const { job } of this.commandsBehind) {
      this.#background.delete(job);
    }
    keepBackground(this.#opencodeSessionId(), this.#background);
  }

  async #cutTurn(): Promise<void> {
    answerOf(
      await askOpencode((options) =>
        this.#client.session.interrupt(
          { sessionID: this.#opencodeSessionId() },
          options
        )
      ),
      "the end of its turn"
    );
  }

  /**
   * The provider refused this session's request at its account's usage
   * limit: the open turn is stopped now and closes on that refusal, so the
   * hub's at-limit decision runs at once instead of after OpenCode's retries.
   */
  async refuseAtLimit(
    error: string,
    kind: AccountRefusal = "limit",
    /** When the limit resets, epoch ms, when the provider's answer named it. */
    resetsAt?: number
  ): Promise<void> {
    if (!this.#turnOpen || this.#limitRefusal) {
      return;
    }
    this.#limitRefusal = { kind, resetsAt, words: error };
    console.info(
      `[opencode] ${this.instanceId}: ${REFUSAL_LINES[kind]}; ending the turn on it`
    );
    await this.#cutTurn();
  }

  /**
   * Written into the session as synthetic input that starts no turn
   * (`resume: false`), under a mark {@link toTranscript} reads back as the
   * stop the live stream drew. Its words reach the model as context too, so
   * a later turn knows why the last one ended.
   */
  async noteStopped(words: string): Promise<void> {
    await this.#client.session.synthetic({
      sessionID: this.#opencodeSessionId(),
      id: messageId(),
      text: `CawCo stopped this session: it failed the same way ${REPEATED_FAILURE_LIMIT} times in a row, with nothing sent in between.\n\n${words}`,
      description: "CawCo stopped this session",
      metadata: { cawco: REPEATED_FAILURE, words },
      resume: false,
    });
  }

  /**
   * Each MCP server that did not connect when the session started, said once
   * per start: drawn on the live stream now, and written into the session as
   * synthetic input that starts no turn (`resume: false`) under the same id,
   * which {@link toTranscript} reads back as the same line and which reaches
   * the model with its next turn, so it knows those tools are not there.
   */
  async #sayUnconnected(unconnected: McpNotConnected[]): Promise<void> {
    const sessionID = this.#opencodeSessionId();
    for (const server of unconnected) {
      if (this.#mcpSaid.has(server.name)) {
        continue;
      }
      const id = messageId();
      const line = mcpNotConnectedLine(server.name, server.why);
      const written = await askOpencode((options) =>
        this.#client.session.synthetic(
          {
            sessionID,
            id,
            text: line,
            description: `${server.name} didn't connect`,
            metadata: { cawco: MCP_NOT_CONNECTED, server: server.name, line },
            resume: false,
          },
          options
        )
      );
      switch (written.kind) {
        case "answered":
          break;
        case "unanswered":
          throw new Error(
            notAnswered(`the note that ${server.name} didn't connect`, written)
          );
        default:
          unhandled("read", written);
      }
      console.warn(`[opencode] ${this.instanceId}: ${line}`);
      this.#ctx.frame({
        type: "system",
        subtype: MCP_NOT_CONNECTED,
        uuid: id,
        session_id: sessionID,
        timestamp: new Date().toISOString(),
        mcp_server: server.name,
        content: line,
      });
      this.#mcpSaid.add(server.name);
    }
  }

  async stop(): Promise<void> {
    this.#lifetime.abort();
    this.#onRelease();
    this.#turnOpen = false;
    this.#parkedAsks.clear();
    this.#runningTools.clear();
    this.#clearStallTimer();
    // Torn down whatever its server says: an interrupt that failed is said, and stops nothing.
    await endRuns(this.#client, this.#opencodeSessionId()).catch(
      (error: unknown) => {
        console.warn(
          `[opencode] ${this.instanceId}: its turn was not interrupted as it stopped: ${errorText(error)}`
        );
      }
    );
    // Stopped, it holds its credential no longer; its next start installs one.
    try {
      forgetOpencodeCredential(this.#opencodeSessionId());
    } catch (error) {
      console.warn(
        `[opencode] ${this.instanceId}: its stored credential was not let go: ${errorText(error)}`
      );
    }
  }

  // biome-ignore lint/suspicious/useAwait: implements Harness.dispose's Promise<void> contract; this teardown is synchronous
  async dispose(): Promise<void> {
    this.#lifetime.abort();
    this.#onRelease();
  }
}
