/**
 * A Codex session: one `codex app-server` of its own (JSON-RPC over its
 * stdio), held by the session keeper, so it and its turn outlive an agent
 * restart (Codex audit 2026-11-17, Architecture). Its thread's items become
 * CawCo's neutral frames, Codex's asks become CawCo's, and the agent that
 * takes it back over reads what the keeper still holds of its output, says
 * what comes after the hub's mark, and asks `thread/resume`, which hands an
 * ask left open over again (checked 2026-11-17 on Codex 0.169.0 against a
 * scripted model: on the same connection, `thread/resume` re-sent the open
 * `requestApproval` under its id): {@link CodexSession.takeBack}.
 *
 * The keeper holds its stdio rather than Codex's own unix-socket listener:
 * the keeper's ring already carries a session's output across an agent
 * restart in order (as it does Claude Code's and pi's), and Codex's listener
 * links its socket under a fixed `/tmp/codex-daemon-<uid>/` outside CawCo's
 * dirs.
 */

import { stat } from "node:fs/promises";
import { isGone } from "@cawco/core/absent";
import { credentialRefused, providerFault } from "@cawco/core/accounts";
import { ASK_USER_QUESTION } from "@cawco/core/ask-tools";
import { FULL_SEND_ANSWER } from "@cawco/core/asks";
import type { RestartHold } from "@cawco/core/binary-updates";
import { CAWCO_ENV } from "@cawco/core/cawco-env";
import { askToolOn, cawcoToolOf } from "@cawco/core/cawco-tools";
import {
  deniedToolsOn,
  mcpServerDeniedBy,
  mcpToolsDenied,
} from "@cawco/core/delegate-types";
import type { FleetMcpConfig } from "@cawco/core/fleet";
import {
  GATEWAY_RELAUNCH,
  isQuietNote,
  type SessionCredentialInstall,
} from "@cawco/core/harness";
import { CODEX } from "@cawco/core/harness/codex";
import { type SharedMode, sharedModeNamed } from "@cawco/core/harness/modes";
import { commandIn, reminderOf } from "@cawco/core/injected";
import { isRecord } from "@cawco/core/is-record";
import { makeLock } from "@cawco/core/keyed-lock";
import { outputTail } from "@cawco/core/output-tail";
import { codexAccountHome } from "@cawco/core/paths/harnesses";
import { mcpGatewayPort } from "@cawco/core/ports";
import type { SpawnPayload } from "@cawco/core/protocol";
import { isUserAnswers } from "@cawco/core/question";
import {
  CONTROL_CONTEXT_USAGE,
  CONTROL_INTERRUPT,
  CONTROL_MCP_FLEET_CHANGED,
  CONTROL_MCP_FLEET_HEAL,
  CONTROL_MCP_STATUS,
  CONTROL_RELOAD_SKILLS,
  CONTROL_SET_EFFORT,
  CONTROL_SET_MODEL,
  CONTROL_SET_PERMISSION_MODE,
  CONTROL_SUPPORTED_COMMANDS,
  CONTROL_SUPPORTED_MODELS,
  type FleetMcpTakeAnswer,
  type MoveEnded,
} from "@cawco/core/session/controls";
import { ownSessionEnvironment } from "@cawco/core/session-env";
import {
  INTERRUPTED_TURN,
  MESSAGES_HELD,
  MESSAGES_READ,
  type ModelTurnUsage,
  type NeutralAssistantBlock,
  type NeutralMessage,
  type NeutralResultMessage,
  type PermissionResult,
  PROVIDER_RETRY,
  type SentMessage,
  type SlashCommand,
  type UserQuestion,
} from "@cawco/core/session-messages";
import { shortId } from "@cawco/core/short-id";
import {
  mayNameSkill,
  personWords,
  withSkillMarkers,
} from "@cawco/core/skill-words";
import { ANSWERS_CODEX_HOOK } from "@cawco/core/sole-socket";
import type { StandingGrant } from "@cawco/core/standing-grants";
import { MINUTE_MS } from "@cawco/core/time";
import { withPastedText } from "@cawco/core/transcript-rules";
import { pricedRequest } from "@cawco/core/usage/pricing";
import { codexWords } from "@cawco/core/words/codex";
import { deniedToolWords } from "@cawco/core/words/denied-tools";
import { formWords } from "@cawco/core/words/form";
import { refusedCallWords } from "@cawco/core/words/refused-calls";
import { workWords } from "@cawco/core/words/work";
import { Deferred, Exit, Option, Schema } from "effect";
import { absentFrom, conversationMissing } from "../conversation-store";
import { runPromise } from "../daemon-runtime";
import {
  delegationMcp,
  MCP_SERVER_NAME,
  openItemsAfterCompaction,
} from "../delegation";
import { withFleetNamed } from "../fleet-named";
import type {
  HarnessContext,
  HarnessSession,
  RunningCommand,
  SessionControls,
  TurnExtras,
} from "../harness";
import { unreadSendsHeld } from "../harness";
import { type HeldProc, KeeperPool } from "../keepers";
import { launchedWith, owedSkills, skillsGoWith } from "../launch-skills";
import { type McpGate, throughMcpGate } from "../mcp-gate";
import { MCP_CONNECT_MS } from "../mcp-status";
import { procIdFor } from "../proc-id";
import { sessionCredentialOf } from "../redaction";
import { startedCredential } from "../session-credential";
import { acknowledgeSessionCredential } from "../session-identity";
import {
  KeeperRefused,
  procEpoch,
  type SessiondClient,
  writeRefused,
} from "../sessiond-client";
import { RING_START, readRing } from "../sessiond-custody";
import {
  StartedMcp,
  startedMcpAt,
  startedMcpEnv,
  takeLine,
} from "../started-mcp";
import { linesLost } from "../take-back";
import {
  type AskedForm,
  answeredForm,
  askedAgainAs,
  formOf,
  heldAs,
} from "./asked-form";
import {
  callId,
  codexCommandsOf,
  codexSkills,
  codexStore,
  endsCompacted,
  noRollout,
  runningCalls,
  turnHolding,
} from "./codex-history";
import {
  CODEX_NEEDS_ACCOUNT,
  codexEnv,
  codexSignedInAccounts,
  codexToStart,
  HOST_ENVIRONMENT,
  prepareHome,
  refuseCodexSignIn,
  workspaceEnvironments,
} from "./codex-home";
import {
  type CodexHeld,
  CodexHook,
  type CodexHookPlace,
  codexHookConfig,
  codexHookEnv,
  type RuledCommand,
  startedHeld,
} from "./codex-hook";
import {
  type CommandItem,
  commandEnd,
  toolResultOf,
  toolUseOf,
} from "./codex-items";
import { type CodexPlace, codexPlace } from "./codex-place";
import type { JsonValue } from "./codex-protocol/json.gen";
import type { ReasoningEffort } from "./codex-protocol/root.gen";
import type * as V2 from "./codex-protocol/v2.gen";
import {
  type CodexNotification,
  CodexPeer,
  type CodexServerRequest,
  type EarlierAnswer,
} from "./codex-rpc";
import { codexRuling } from "./codex-rules";
import { commandEnv, movedGateway, startedEnvironment } from "./command-env";
import { credentialControls } from "./credential-controls";
import { refusedCallLine } from "./refused-call";
import { sessionMemory } from "./session-memory";
import { sessionOpened } from "./session-opened";
import { listedSkillFiles } from "./skill-files";

/** The machine's keepers as Codex's app-servers reach them. */
export const codexKeepers = new KeeperPool();

/** A model's id as CawCo names it, `<provider>/<id>`, split; a bare id is Codex's own. */
const codexModelOf = (
  model: string | undefined
): { id: string; provider?: string } | undefined => {
  if (!model || model === "default") {
    return;
  }
  const slash = model.indexOf("/");
  return slash > 0
    ? { provider: model.slice(0, slash), id: model.slice(slash + 1) }
    : { id: model };
};

/**
 * The approval policy a mode that asks nothing of its own runs on: Codex
 * runs each command and edit unasked, and puts the two it holds back to its
 * client, a command it takes for dangerous (`rm -f`) and one a `prompt` rule
 * names. On `never` it refused both with nobody asked and told its client
 * nothing: no item, so no row (codex 0.180.0, core/src/exec_policy.rs
 * `render_decision_for_unmatched_command_for_platform`,
 * `prompt_is_rejected_by_policy`). `sandbox_approval` is what lets it ask
 * about a dangerous command; with no sandbox to leave, it asks nothing
 * else. An MCP server's asks are on, so they come here too
 * ({@link CodexSession.#askMcp}).
 */
const HELD_BACK_ONLY: V2.AskForApproval = {
  granular: {
    sandbox_approval: true,
    rules: true,
    skill_approval: false,
    request_permissions: false,
    mcp_elicitations: true,
  },
};

/**
 * What each permission mode asks of Codex: its approval policy, and what the
 * adapter answers on its own of Codex's asks about a command, an edit and an
 * MCP tool. Codex's own sandbox stays off: in a workspace the boundary holds
 * every command, and it cannot run nested in one (C-a1). `untrusted` asks
 * before every command and edit (C-b); `acceptEdits` answers its edits' asks
 * itself; `plan` refuses every edit and asks each command;
 * `bypassPermissions` puts to the person only what Codex holds back
 * ({@link HELD_BACK_ONLY}), as Claude Code's Bypass does; `fullSend` accepts
 * that too.
 */
const CODEX_MODES: Readonly<
  Record<
    SharedMode,
    {
      approval: V2.AskForApproval;
      commands: "ask" | "accept";
      edits: "ask" | "accept" | "refuse";
      tools: "ask" | "accept";
    }
  >
> = {
  default: {
    approval: "untrusted",
    commands: "ask",
    edits: "ask",
    tools: "ask",
  },
  acceptEdits: {
    approval: "untrusted",
    commands: "ask",
    edits: "accept",
    tools: "ask",
  },
  plan: {
    approval: "untrusted",
    commands: "ask",
    edits: "refuse",
    tools: "ask",
  },
  bypassPermissions: {
    approval: HELD_BACK_ONLY,
    commands: "ask",
    edits: "accept",
    tools: "accept",
  },
  fullSend: {
    approval: HELD_BACK_ONLY,
    commands: "accept",
    edits: "accept",
    tools: "accept",
  },
};

/**
 * Who Codex's asks go to: its client, so the person, in the modes that ask.
 * Said on every thread and turn, since Codex picks for itself where nobody
 * does: 0.180.0 puts some sessions' asks to its own automatic reviewer.
 */
const REVIEWER: V2.ApprovalsReviewer = "user";

/** The tool a command a rule bears on is told as, as Codex's hook and its asks name it. */
const [RULED_TOOL] = CODEX.tools.shell;
/** What names the ask a rule of the person's makes, ahead of the call's id. */
const RULE_ASK = "rule-";

/** The words a question tool's call is refused with: CawCo's `ask` is the one route. */
const ASK_INSTEAD = deniedToolWords.questionInstead(
  "request_user_input",
  askToolOn(CODEX.kind)
);

/**
 * What Codex remembers of an approval for the rest of its process, by the
 * thing approved (codex 0.180.0, core/src/tools/approvals.rs `cache_keys`):
 * a command, with the folder it runs in; each file of an edit; an MCP
 * server's tool, where its ask says so ({@link mcpGrants}). It is kept in
 * memory, so a session resumed asks again. A command is remembered this way
 * rather than by the policy amendment Codex names with some commands: that
 * one allows every command that starts so, in every project, for good. What
 * Codex holds is one thread's, so a subagent's ask offers none.
 */
const CODEX_REACH = "restart" satisfies StandingGrant["scope"];

/** A command's ask Codex remembers: one of the model's own, neither input to a running command nor a network prompt, which it keys by nothing. */
const commandGrants = (
  params: V2.CommandExecutionRequestApprovalParams
): StandingGrant[] =>
  params.kind === "command" && params.command && !params.networkApprovalContext
    ? [{ kind: "command", scope: CODEX_REACH }]
    : [];

/** What an MCP tool's approval says of itself (codex 0.180.0, protocol/src/mcp_approval_meta.rs): its tool, and how long Codex can remember it. */
const McpApproval = Schema.Struct({
  codex_approval_kind: Schema.Literal("mcp_tool_call"),
  persist: Schema.Union([Schema.String, Schema.Array(Schema.String)]),
  tool_name: Schema.String,
});
const decodeMcpApproval = Schema.decodeUnknownOption(McpApproval);
/** Codex's word for its memory of a thread, in an ask's `persist` and in the answer that takes it. */
const PERSIST_SESSION = "session";

const mcpGrants = (
  params: V2.McpServerElicitationRequestParams
): StandingGrant[] => {
  const said = Option.getOrUndefined(decodeMcpApproval(params._meta));
  return said && [said.persist].flat().includes(PERSIST_SESSION)
    ? [
        {
          kind: "rule",
          rule: `${params.serverName}.${said.tool_name}`,
          scope: CODEX_REACH,
        },
      ]
    : [];
};

/**
 * An MCP tool's approval whose tool said it may destroy something: Codex
 * passes the tool's own annotations on (codex 0.180.0, core
 * mcp_tool_call.rs `TOOL_ANNOTATIONS_KEY`). Its ask about a command carries
 * no such mark: `CommandExecutionRequestApprovalParams` has no field for the
 * danger its policy found, and the `reason` is a rule's alone (exec_policy.rs
 * `derive_prompt_reason`).
 */
const decodeDestructive = Schema.decodeUnknownOption(
  Schema.Struct({
    codex_approval_kind: Schema.Literal("mcp_tool_call"),
    tool_annotations: Schema.Struct({ destructiveHint: Schema.Literal(true) }),
  })
);

/** What every ask of Codex's own about an MCP tool call says of itself ({@link McpApproval}). */
const decodeToolCallAsk = Schema.decodeUnknownOption(
  Schema.Struct({ codex_approval_kind: Schema.Literal("mcp_tool_call") })
);

/**
 * Whether an MCP server's ask is for leave alone: Codex's about one of its
 * tools' calls, or a form of the server's with nothing to fill in. A form
 * with fields, or a page to open, is the person's in every mode.
 */
const asksOnlyLeave = (params: V2.McpServerElicitationRequestParams): boolean =>
  Option.isSome(decodeToolCallAsk(params._meta)) ||
  (params.mode === "form" &&
    Object.keys(params.requestedSchema.properties).length === 0);

/** What Codex is answered for `ask`, which the person settled with `result`: remembered only where its card said so; a server's form, with the `content` they filled in. */
const answerOf = (
  { grants, kind }: Pick<ParkedAsk, "grants" | "kind">,
  result: PermissionResult,
  content: Record<string, JsonValue> | null = null
) => {
  const allow = result.behavior === "allow";
  const remember = allow && result.remember === true && grants.length > 0;
  if (kind === "mcp") {
    return {
      action: allow ? "accept" : "decline",
      content: allow ? content : null,
      _meta: remember ? { persist: PERSIST_SESSION } : null,
    };
  }
  if (!allow) {
    return { decision: "decline" };
  }
  return { decision: remember ? "acceptForSession" : "accept" };
};

/**
 * CawCo's id for Codex's ask `rpcId` as agents of builds before
 * {@link CodexSession.#askId} raised it: a process one of them launched may
 * have such an ask open, or ended, as an update brings this build's agent.
 */
const formerAskId = (rpcId: number | string): string => `codex-${rpcId}`;

/**
 * What an agent that takes a session back reads again of its app-server's
 * output, until the session stands where Codex says its thread does
 * ({@link CodexSession.takeBack}).
 */
interface Recall {
  /** Codex's asks open as the last line read was written, by Codex's id. */
  readonly asks: Set<number | string>;
  /** Every send Codex was handed. */
  readonly handed: Set<string>;
  /** Whether a turn was handed words in a request that doesn't name its send: an agent of a build before they did. */
  unnamed: boolean;
}

/** One of Codex's asks, parked with the hub. */
interface ParkedAsk {
  /** The MCP server's form it asks, whose answers go back with an approval. */
  readonly form?: AskedForm;
  /** What an "Always allow" has Codex remember; none where it can't. */
  readonly grants: readonly StandingGrant[];
  readonly kind: "command" | "file" | "mcp";
  readonly rpcId: number | string;
  /** The thread that asked, the session's or a subagent's. */
  readonly threadId: string;
  /** Its turn; null for an ask Codex ties to none. */
  readonly turnId: string | null;
}

const textOf = (content: SentMessage["message"]["content"]): string =>
  typeof content === "string"
    ? content
    : content
        .flatMap((block) => (block.type === "text" ? [block.text] : []))
        .join("\n");

/** The tokens of `now` less those of `before`, as one request's usage. */
const spentBetween = (
  now: V2.TokenUsageBreakdown,
  before: V2.TokenUsageBreakdown | undefined
) => {
  const cached = now.cachedInputTokens - (before?.cachedInputTokens ?? 0);
  return {
    input: now.inputTokens - (before?.inputTokens ?? 0) - cached,
    output: now.outputTokens - (before?.outputTokens ?? 0),
    cacheRead: cached,
    cacheWrite:
      now.cacheWriteInputTokens - (before?.cacheWriteInputTokens ?? 0),
  };
};

/**
 * The context as Codex counts it (its `tokens_in_context_window`): the last
 * request and its answer; after a compaction, its estimate of what is left,
 * which it says in the total alone, every other count 0 (0.180.0
 * `recompute_token_usage`). None before the thread's first count.
 */
const contextOf = (usage: V2.ThreadTokenUsage | undefined) =>
  usage?.last.totalTokens;

/** The thread's tokens before its last request. */
const tokensBefore = ({
  last,
  total,
}: V2.ThreadTokenUsage): V2.TokenUsageBreakdown => ({
  cachedInputTokens: total.cachedInputTokens - last.cachedInputTokens,
  cacheWriteInputTokens:
    total.cacheWriteInputTokens - last.cacheWriteInputTokens,
  inputTokens: total.inputTokens - last.inputTokens,
  outputTokens: total.outputTokens - last.outputTokens,
  reasoningOutputTokens:
    total.reasoningOutputTokens - last.reasoningOutputTokens,
  totalTokens: total.totalTokens - last.totalTokens,
});

/** Codex's model windows as its turns reported them, by model id: the machine's catalog carries them (descriptor `contextWindow: "catalog"`). */
export const codexWindows = new Map<string, number>();

/** What a session starts with that is CawCo's, not Codex's. */
interface CodexLaunch {
  readonly accountId: string;
  readonly bin: string;
  /** The fleet's MCP servers it is started with (started-mcp.ts `startedMcpAt`). */
  readonly fleet: Record<string, FleetMcpConfig>;
  /**
   * Its developer instructions: the fleet's memory, its folder's placed
   * memory and the hub's documents for it, each under its path; none for
   * a clean session.
   */
  readonly instructions?: string;
  readonly mode: SharedMode;
  /** `<provider>/<id>`, or none for Codex's own default. */
  readonly model: string | undefined;
}

/** Codex's own sorts of a provider that failed on its side or refused for a moment, its retries spent (protocol `CodexErrorInfo`). */
const CODEX_FAULTS: ReadonlySet<string> = new Set([
  "internalServerError",
  "rateLimitExceeded",
  "serverOverloaded",
]);

/** Codex's sorts of a request that lost its provider, each with the HTTP status it got, if any. */
const CODEX_LOST = [
  "httpConnectionFailed",
  "responseStreamConnectionFailed",
  "responseStreamDisconnected",
  "responseTooManyFailedAttempts",
] as const;

/** The HTTP status of a request that lost its provider ({@link CODEX_LOST}), null when it got none; undefined for any other error. */
const lostStatus = (info: V2.CodexErrorInfo): number | null | undefined => {
  if (typeof info === "string") {
    return;
  }
  const said: Record<string, unknown> = info;
  for (const sort of CODEX_LOST) {
    const lost = said[sort];
    if (isRecord(lost)) {
      return typeof lost.httpStatusCode === "number"
        ? lost.httpStatusCode
        : null;
    }
  }
};

/**
 * Whether a turn's error is the provider's own fault (core `providerFault`):
 * one of its sorts, a request lost with no status that says otherwise, or a
 * 429 that is no usage limit, a rate limit of the moment
 * (`rateLimitExceeded` by its status alone).
 */
const codexFault = (info: V2.CodexErrorInfo): boolean => {
  if (typeof info === "string") {
    return CODEX_FAULTS.has(info);
  }
  const status = lostStatus(info);
  return (
    status !== undefined &&
    (status === null ||
      status < 400 ||
      status === 429 ||
      providerFault({ status }))
  );
};

/**
 * What Codex says of a 429 that is no usage limit though its sort is
 * `usageLimitExceeded` (codex-rs protocol error.ts
 * `to_codex_protocol_error`, which gives three errors that sort): an API key
 * out of credit (`insufficient_quota`), and a plan Codex isn't part of. Only its words tell them
 * apart.
 */
const CODEX_NO_CREDIT = "Quota exceeded. Check your plan and billing details.";
const CODEX_NOT_IN_PLAN = "To use Codex with your ChatGPT plan, upgrade";

/**
 * Codex's sorts of an account that may spend no more until its owner raises
 * the limit, by whose limit it is (0.172.0 on; `usageLimitExceeded` in
 * {@link CODEX_NO_CREDIT}'s words before).
 */
const CODEX_SPENT: ReadonlySet<unknown> = new Set([
  "apiKeySpendLimitExceeded",
  "projectSpendLimitExceeded",
  "organizationSpendLimitExceeded",
  "gatewaySpendLimitExceeded",
]);

/** A workspace's plan with no credits left, as the refusal's own headers say it. */
const CODEX_CREDITS_GONE: ReadonlySet<string> = new Set([
  "workspace_owner_credits_depleted",
  "workspace_member_credits_depleted",
]);

/**
 * When Codex says to try again: `3:45 PM` for today, `Dec 24th, 2026 3:45
 * PM` for another day, in this machine's own time (codex-rs protocol
 * error.rs `format_retry_timestamp`).
 */
const TRY_AGAIN_AT =
  /\btry again at (?:([A-Z][a-z]{2} \d{1,2})(?:st|nd|rd|th), (\d{4}) )?(\d{1,2}:\d{2} [AP]M)\.$/iu;

/**
 * When the usage limit that ended a turn resets, epoch ms; undefined when
 * the refusal names no moment. The provider's `resets_at` reaches CawCo in
 * the error's words alone, cut to the minute, so it is read as that minute's
 * end: a session carried on before the reset is refused again. A refusal
 * whose words name none may still have said its windows in its headers
 * (`account/rateLimits/updated`, sent before the turn's end): then the spent
 * one's that resets last.
 */
const limitReset = (
  said: string,
  windows: V2.RateLimitSnapshot | undefined,
  now: number
): number | undefined => {
  const [, day, year, time] = TRY_AGAIN_AT.exec(said) ?? [];
  if (time) {
    const date = day ? `${day}, ${year}` : new Date(now).toDateString();
    const at = Date.parse(`${date} ${time}`);
    return Number.isNaN(at) ? undefined : at + MINUTE_MS;
  }
  const spent = [windows?.primary, windows?.secondary].flatMap((window) =>
    window?.resetsAt && window.usedPercent >= 100 ? [window.resetsAt] : []
  );
  return spent.length > 0 ? Math.max(...spent) * 1000 : undefined;
};

/** How a turn's error refused its account, as the turn's result says it. */
const refusalOf = (
  error: V2.TurnError,
  windows: V2.RateLimitSnapshot | undefined
): Pick<
  NeutralResultMessage,
  | "atLimit"
  | "credentialRefused"
  | "limitResetsAt"
  | "modelRefused"
  | "outOfCredit"
> => {
  const { codexErrorInfo: info, message } = error;
  if (info === "modelNotFound") {
    return { modelRefused: true };
  }
  // Its sort names only a sign-in Codex could not refresh; a credential the
  // provider refused with that tried, or a key, which has nothing to
  // refresh, is a request lost to a 401.
  const status = info ? lostStatus(info) : undefined;
  if (
    info === "unauthorized" ||
    (typeof status === "number" && credentialRefused({ status }))
  ) {
    return { credentialRefused: true };
  }
  if (CODEX_SPENT.has(info)) {
    return { outOfCredit: true };
  }
  if (info !== "usageLimitExceeded" || message.includes(CODEX_NOT_IN_PLAN)) {
    return {};
  }
  if (
    message.includes(CODEX_NO_CREDIT) ||
    CODEX_CREDITS_GONE.has(windows?.rateLimitReachedType ?? "")
  ) {
    return { outOfCredit: true };
  }
  const resetsAt = limitReset(message, windows, Date.now());
  return {
    atLimit: true,
    ...(resetsAt === undefined ? {} : { limitResetsAt: resetsAt }),
  };
};

/** The stored thread a session starts on, and where in it. */
type Resume = NonNullable<SpawnPayload["resume"]>;

/** How Codex refuses a message while it compacts, a turn none joins (0.180.0, `turn/start`). */
const NOT_JOINED = "ActiveTurnNotSteerable";

/** Why thread `threadId` was refused with `error`: that, or what became of the conversation when Codex says it has none (conversation-store.ts `conversationMissing`): it says the same of one whose folder leads to a disk that is away. */
const goneThread =
  (threadId: string) =>
  async (error: unknown): Promise<never> => {
    throw noRollout(error)
      ? conversationMissing("codex", await absentFrom(codexStore(), threadId))
      : error;
  };

/** Why CawCo ends a session's commands itself: it was interrupted, or its work item ended. */
type CommandsEnd = Parameters<typeof codexWords.commandStopped>[1];

class CodexSession implements HarnessSession {
  readonly harness = "codex" as const;
  sessionId: string | null = null;
  /** The account whose Codex home it runs in. */
  readonly #account: string | undefined;
  readonly #ctx: HarnessContext;
  readonly #client: SessiondClient;
  readonly #pid: number;
  readonly #epoch: string;
  readonly #procId: string;
  readonly #peer: CodexPeer;
  /** The last line the app-server had written when this agent took it back; 0 for one it started. */
  readonly #recoveryHead: number;
  /** The last line the hub has every frame of: said by the agent before this one. */
  readonly #heardTo: number;
  #seq = 0;
  /** Set while the session is taken back. */
  #recall: Recall | undefined;
  /**
   * Where the session stands: installed by the supervisor yet, its app-server
   * ended or stopped, nothing left to run its commands in (then it is started
   * again at rest, {@link #askRelaunch}, and no turn runs on, {@link
   * #startAgain}), its stop begun.
   */
  readonly #state: {
    exited: boolean;
    placeless: boolean;
    ready: boolean;
    stopping: boolean;
  } = {
    exited: false,
    placeless: false,
    ready: false,
    stopping: false,
  };
  /** Frames said before the supervisor installed this session, in order. */
  readonly #early: { seq: number; message: NeutralMessage }[] = [];
  #mode: SharedMode;
  #model: string | undefined;
  #effort: ReasoningEffort | undefined;
  /** The turn running, by Codex's id. */
  #turn: string | undefined;
  /** Whether no turn of the thread runs, one running as this agent took it back included. */
  #resting = true;
  /** Settled when the running turn ends, for a send that waits for it ({@link #hand}). */
  #ended: Deferred.Deferred<void> | undefined;
  /** A `/compact` Codex was asked for and has not begun: whether it named a focus, which Codex takes none of. */
  #compactAsked: { focus: boolean } | undefined;
  /** That `/compact`'s send, read as its turn starts: Codex answers the request before then, with no turn yet to interrupt (0.180.0). */
  #compactSend: string | undefined;
  /** What asked for the compaction running now, or the last one; none for one Codex began itself. */
  #compacting: { focus: boolean } | undefined;
  #turnStartTokens: V2.TokenUsageBreakdown | undefined;
  #tokens: V2.ThreadTokenUsage | undefined;
  #turnError: V2.TurnError | undefined;
  /** The account's windows as the provider's last answer said them. */
  #windows: V2.RateLimitSnapshot | undefined;
  #lastText = "";
  /** What CawCo's ids of Codex's asks start with ({@link #askId}). */
  readonly #askPrefix: string;
  /** Codex's asks parked with the hub, by CawCo's request id. */
  readonly #asks = new Map<string, ParkedAsk>();
  /** Each fileChange item's changes, by item id: what its ask shows. */
  readonly #changes = new Map<string, V2.FileUpdateChange[]>();
  /** The thread's calls that run now, its subagents' too, by item id: what a stored read of the thread lacks ({@link runningCalls}). */
  readonly #calls = new Map<
    string,
    { item: V2.ThreadItem; parent: string | null }
  >();
  /** The commands it left running past its last turn, by item id ({@link #readTerminals}). */
  readonly #terminals = new Map<string, string>();
  /** The commands CawCo ends itself, by item id, and why: their ends begin no turn ({@link #tellEnded}). */
  readonly #ending = new Map<string, CommandsEnd>();
  /** Of {@link #ending}, those said ended as Codex ended them ({@link #endCommands}): an end Codex still says is not said twice. */
  readonly #endSaid = new Set<string>();
  /** What it is told of commands that ended while it was taken back, until it is attached. */
  readonly #endedAway: string[] = [];
  /** {@link #terminals} as the hub last heard them ({@link #sayTerminals}); undefined until this agent said them. */
  #saidTerminals: string | undefined;
  /** Sends handed to Codex it has not taken up yet, by uuid, each with its words as Codex has them; none for one an agent before this one handed. */
  readonly #unread = new Map<string, string>();
  /** What the running turn came to so far: whether it did anything, and whether a hook refused the prompt it began with ({@link #promptRefused}). */
  #turnDid: { refused: boolean; worked: boolean } = {
    refused: false,
    worked: false,
  };
  /** The last send handed to Codex, its skills read first: the next send waits for it ({@link send}). */
  readonly #handed = makeLock();
  /** The skills Codex lists for the session's folder, by name, with their files: read once, again after a reload. */
  #skills: Promise<Map<string, string>> | undefined;
  /** The skills it was launched with, until its first send takes them into the turn it starts ({@link #hand}). */
  #launchSkills: readonly string[] = [];
  /** A subagent's thread, by its id: the call that started it. */
  readonly #children = new Map<string, string>();
  readonly #launchCredential: string | undefined;
  /**
   * The MCP gateway port its thread's config names, when this agent took it
   * back and serves on another ({@link movedGateway}): it is relaunched at
   * rest ({@link askRelaunch}).
   */
  readonly #movedFrom: string | undefined;
  /** The fleet's servers its thread was opened with, against the fleet's now. */
  readonly #mcp: StartedMcp;
  /** Taken back while the hub waits for a turn's end ({@link #caughtUp}). */
  readonly #owesEnd: boolean;
  /** Its hook, answered here (codex-hook.ts); none for a session taken back that a build before the hook started, which is relaunched at rest onto one ({@link askRelaunch}). */
  readonly #hook: CodexHook | undefined;
  /** Where its commands run (codex-place.ts); none for a session with no boundary. */
  readonly #place: CodexPlace | undefined;
  /** Why this agent ended its app-server in its turn, for the hub to start it again ({@link #startAgain}). */
  #startsAgain: Error | undefined;
  /** The line Codex's ask came in on, for the seq its frame is said under. */
  #lineSeq = 0;
  /** The last line a frame was said under ({@link #say}). */
  #saidLine = 0;
  /** The commands a rule of the person's asks about, waiting for their answer, by the ask's id: its answer is undefined to run it, else the words it is refused with. */
  readonly #ruleAsks = new Map<
    string,
    { answer: Deferred.Deferred<string | undefined>; id: string }
  >();
  /** The person's answers that came ahead of their ask, by its id: a hook that waited over an agent's restart asks again a moment after the session is back. */
  readonly #ruleAnswers = new Map<string, string | undefined>();
  /** The commands the person let run as a rule asked, by their item: Codex's own ask about one is answered. */
  readonly #ruleAllowed = new Set<string>();

  constructor(
    client: SessiondClient,
    ctx: HarnessContext,
    proc: { epoch: string; pid: number },
    launch: Pick<CodexLaunch, "mode" | "model"> & {
      accountId: string | undefined;
    },
    mcp: StartedMcp,
    hook: CodexHook | undefined,
    taken: {
      head: number;
      heardTo: number;
      movedFrom?: string;
      turnOpen: boolean;
    } = {
      head: 0,
      heardTo: 0,
      turnOpen: false,
    }
  ) {
    this.#client = client;
    this.#ctx = ctx;
    this.#pid = proc.pid;
    this.#epoch = procEpoch(proc.epoch, proc.pid);
    this.#procId = procIdFor("codex", ctx.instanceId);
    this.#account = launch.accountId;
    this.#mode = launch.mode;
    this.#model = launch.model;
    this.#heardTo = taken.heardTo;
    this.#recoveryHead = taken.head;
    this.#owesEnd = taken.turnOpen;
    this.#movedFrom = taken.movedFrom;
    this.#mcp = mcp;
    this.#hook = hook;
    hook?.onPromptRefused((prompt, reason) =>
      this.#promptRefused(prompt, reason)
    );
    hook?.onRuled({
      ask: (ruled) => this.#askRuled(ruled),
      refused: ({ command, id, why }) =>
        this.#emit(
          refusedCallLine(
            CODEX.words.name,
            id,
            { input: { command }, name: RULED_TOOL },
            why
          )
        ),
    });
    this.#launchCredential = ctx.sessionCredential;
    this.#askPrefix = `codex-${shortId(proc.epoch)}-${proc.pid}-`;
    this.#peer = new CodexPeer((line) => this.#write(line), {
      notification: (message) => this.#notified(message),
      request: (message) => this.#asked(message),
      earlier: (answer) => this.#answeredEarlier(answer),
    });
    this.#place =
      ctx.boundary && ctx.workspace
        ? codexPlace({
            cwd: ctx.cwd,
            instanceId: ctx.instanceId,
            lost: () => this.#lostPlace(),
            peer: this.#peer,
            running: () => this.#runningCommands(),
            tell: (words) => this.#tell(words),
            thread: () => this.thread,
            turn: () => this.#turn,
            workspace: ctx.workspace,
          })
        : undefined;
  }

  /** One line the app-server wrote, once. */
  #line(line: { data: string; seq: number }): void {
    if (line.seq <= this.#seq) {
      return;
    }
    this.#seq = line.seq;
    this.#lineSeq = line.seq;
    this.#peer.receive(line.data);
  }

  /** The app-server's output followed, from the line after `afterSeq` on. */
  follow(afterSeq: number): void {
    const ctx = this.#ctx;
    this.#client.subscribe(
      this.#procId,
      {
        line: (line) => this.#line(line),
        reset: (nextSeq) =>
          ctx.failed(new Error(`Codex's output was lost past line ${nextSeq}`)),
        exit: (code, signal, _pid, stderr) => {
          if (!this.#state.exited) {
            const why = new Error(
              `Codex's app-server ended (${code ?? signal})${stderr ? `: ${stderr.trim()}` : ""}`
            );
            if (this.#startsAgain) {
              ctx.died?.(undefined, this.#startsAgain);
            } else if (signal) {
              ctx.died?.(signal, why);
            } else {
              ctx.failed(why);
            }
          }
          this.#state.exited = true;
          this.#peer.close(new Error("Codex's app-server ended"));
          this.#place?.close();
          this.#unread.clear();
          const thread = this.sessionId;
          if (thread && runningCalls.get(thread) === this.#calls) {
            runningCalls.delete(thread);
          }
          this.#setBusy(false);
          this.#letHookGo();
          ctx.closed?.();
          this.#client.release(this.#procId, this.#pid);
        },
      },
      afterSeq
    );
  }

  /** The thread's id, once started or resumed. */
  get thread(): string | undefined {
    return this.sessionId ?? undefined;
  }

  async #write(line: string): Promise<void> {
    try {
      await this.#client.write(this.#procId, line);
    } catch (error) {
      const refusal = writeRefused(this.#procId, error, this.#pid);
      this.#ctx.keeperRefused(refusal);
      throw refusal;
    }
  }

  /** Whether the line being read is one the agent before this one said to the hub. */
  #heard(): boolean {
    return this.#recall !== undefined && this.#lineSeq <= this.#heardTo;
  }

  #emit(message: NeutralMessage): void {
    if (this.#heard()) {
      return;
    }
    if (!this.#state.ready) {
      this.#early.push({ seq: this.#lineSeq, message });
      return;
    }
    this.#say(this.#lineSeq, message);
  }

  #say(seq: number, message: NeutralMessage): void {
    if (message.type === "result" && seq <= this.#recoveryHead) {
      message.recovered = true;
    }
    // The hub takes one frame a line (hub stream.ts `admitFrame`): the first
    // a line gives carries it, and the others are said as this agent's own
    // word. None of them is said twice: a line the hub heard is read again
    // and says nothing ({@link #heard}).
    if (seq > this.#saidLine) {
      this.#saidLine = seq;
      this.#ctx.line?.(this.#epoch, seq);
    }
    this.#ctx.frame(message);
  }

  /** Said as the session is: nothing of the turns read again while it is taken back. */
  #setBusy(active: boolean): void {
    if (!this.#recall) {
      this.#ctx.busy(active);
    }
  }

  attached(): void {
    this.#state.ready = true;
    for (const { seq, message } of this.#early.splice(0)) {
      this.#say(seq, message);
    }
    this.#tellEndedAway();
    this.#askRelaunch();
    if (this.#state.placeless && this.#turn !== undefined) {
      this.#startAgain();
    }
  }

  /**
   * Asks the hub to relaunch the session onto this agent's MCP gateway
   * (core `GATEWAY_RELAUNCH`) when its thread's config names another port,
   * other fleet servers than the fleet has now, or no hook of CawCo's: Codex
   * fixes a thread's MCP servers and hooks as it starts; or when nothing is
   * left to run its commands in ({@link #lostPlace}). At the attach when no
   * turn runs and as each turn ends, once what it left running is read: the
   * hub relaunches it while no turn runs, and a command that runs in the
   * background would end with its process, so the ask waits for it, but where
   * its commands' place is gone and they with it.
   */
  #askRelaunch(): void {
    if (
      (this.#state.placeless ||
        ((this.#movedFrom !== undefined || this.#mcp.stale || !this.#hook) &&
          this.#saidTerminals !== undefined &&
          this.#terminals.size === 0)) &&
      this.#resting &&
      this.#state.ready &&
      !(this.#state.exited || this.#state.stopping)
    ) {
      this.#ctx.frame({ type: "system", subtype: GATEWAY_RELAUNCH });
    }
  }

  /**
   * Where a turn of the session runs its commands: its boundary's
   * environment in use, or this machine for a session with no boundary. Named
   * as a thread starts and on its every turn: Codex gives one that names none
   * nothing to run a command in, and a thread resumed or forked can name none
   * as it opens (codex-home.ts `writeEnvironments`).
   */
  #environments(): V2.TurnEnvironmentParams[] {
    return (
      this.#place?.environments() ?? [
        { environmentId: HOST_ENVIRONMENT, cwd: this.#ctx.cwd },
      ]
    );
  }

  /** Nothing is left to run its commands in (codex-place.ts): a turn that runs is not left to run on, and at rest it asks for its relaunch. One not attached yet does either as it is ({@link attached}). */
  #lostPlace(): void {
    this.#state.placeless = true;
    if (this.#turn !== undefined && this.#state.ready) {
      this.#startAgain();
    } else {
      this.#askRelaunch();
    }
  }

  /** Ends its app-server in its turn: the hub starts the session again on its conversation, with the turn this cut and what it never read. */
  #startAgain(): void {
    if (this.#startsAgain || this.#state.exited) {
      return;
    }
    this.#startsAgain = new Error(codexWords.noBoundary);
    this.#client
      .signal(this.#procId, "SIGKILL")
      .catch((error: unknown) =>
        console.warn(
          `[codex] ${this.#ctx.instanceId}: its app-server, with nothing to run its commands in, was not ended: ${error instanceof Error ? error.message : String(error)}`
        )
      );
  }

  /** Its own commands that run now, by item id: the end of each starts a turn once none runs ({@link #tellEnded}). */
  #ownCommands(): string[] {
    return [...this.#calls.values()].flatMap(({ item, parent }) =>
      item.type === "commandExecution" && parent === null ? [item.id] : []
    );
  }

  /** The commands that run now, its subagents' and those past their turn among them. */
  #runningCommands(): string[] {
    const running = new Map(this.#terminals);
    for (const { item } of this.#calls.values()) {
      if (item.type === "commandExecution") {
        running.set(item.id, item.command);
      }
    }
    return [...running.values()];
  }

  /** CawCo's words for its model: steered into the turn that runs, else for its next to read. */
  async #tell(words: string): Promise<void> {
    const thread = this.sessionId;
    if (!thread) {
      return;
    }
    const turn = this.#turn;
    if (turn !== undefined) {
      const read = await this.#steerWords(
        { threadId: thread, turnId: turn },
        words
      ).then(
        () => true,
        // It ended meanwhile, or is one that takes no words (a compaction).
        () => false
      );
      if (read) {
        return;
      }
    }
    await this.#inject(thread, () => Promise.resolve(reminderOf(words)));
  }

  /** The handshake, then the thread: started, resumed, or forked off a stored one. */
  async open(spec: SpawnPayload, launch: CodexLaunch): Promise<void> {
    await this.#peer.handshake();
    const model = codexModelOf(launch.model);
    const ctx = this.#ctx;
    const off = ctx.othersFolder
      ? (await this.#foundSkills()).inFolder.map(({ path }) => path)
      : [];
    const settings = {
      cwd: ctx.cwd,
      approvalPolicy: CODEX_MODES[this.#mode].approval,
      approvalsReviewer: REVIEWER,
      sandbox: "danger-full-access" as const,
      config: this.#threadConfig(spec, launch.fleet, off),
      ...(model ? { model: model.id } : {}),
      ...(launch.instructions
        ? { developerInstructions: launch.instructions }
        : {}),
    };
    let thread: V2.Thread;
    const { resume } = spec;
    if (resume?.fork) {
      const lastTurnId = await this.#forkedThrough(resume);
      ({ thread } = await this.#peer
        .request("thread/fork", {
          threadId: resume.sessionKey,
          ...(lastTurnId ? { lastTurnId } : {}),
          ...settings,
        })
        .catch(goneThread(resume.sessionKey)));
    } else if (resume) {
      ({ thread } = await this.#peer
        .request("thread/resume", {
          threadId: resume.sessionKey,
          excludeTurns: true,
          ...settings,
        })
        .catch(goneThread(resume.sessionKey)));
      await this.#rewind(resume);
    } else {
      ({ thread } = await this.#peer.request("thread/start", {
        ...settings,
        environments: this.#environments(),
      }));
    }
    if (resume) {
      await this.#owesItems(thread.id);
    }
    this.#adopted(thread);
    if (spec.effort) {
      this.#effort = spec.effort;
    }
    this.#launchSkills = launchedWith(ctx.instanceId, spec.skills);
  }

  /** Whether thread `threadId` ends in a compaction its hook owes the open items for ({@link CodexHook.owesItems}); one that can't be read owes none, said on the log. */
  async #owesItems(threadId: string): Promise<void> {
    try {
      this.#hook?.owesItems(await endsCompacted(this.#peer, threadId));
    } catch (error) {
      console.warn(
        `[codex] ${this.#ctx.instanceId}: whether its conversation ends in a compaction could not be read: ${error instanceof Error ? error.message : String(error)}`
      );
    }
  }

  /** The turn a fork is cut after: the one that holds the message it branches from, that message's answer whole; none for a fork of the whole thread. */
  async #forkedThrough({
    sessionKey,
    atMessage,
  }: Resume): Promise<string | undefined> {
    if (!atMessage) {
      return;
    }
    const turn = await turnHolding(this.#peer, sessionKey, atMessage);
    if (!turn) {
      throw new Error(codexWords.rewind.noMessage);
    }
    return turn.turnId;
  }

  /**
   * Takes the thread, open now, back to before the message `atMessage`, for
   * good (`thread/revert`, which leaves the files as they are). Codex cuts
   * whole turns, so a message sent into a turn already running is no place
   * to go back to: the one that began the turn would go with it. A message
   * the thread no longer holds is a rewind made already, sent again.
   */
  async #rewind({ sessionKey, atMessage }: Resume): Promise<void> {
    if (!atMessage) {
      return;
    }
    const turn = await turnHolding(this.#peer, sessionKey, atMessage);
    if (!turn) {
      console.info(
        `[codex] ${this.#ctx.instanceId}: its thread ${sessionKey} holds no message ${atMessage}, so the rewind to it was made before`
      );
      return;
    }
    if (!turn.began) {
      throw new Error(codexWords.rewind.midTurn);
    }
    await this.#peer.request("thread/revert", {
      threadId: sessionKey,
      beforeTurnId: turn.turnId,
    });
  }

  /**
   * A thread this connection now follows, said as the session's `init`: the
   * hub's word that the session is up (session-opened.ts).
   */
  #adopted(thread: V2.Thread): void {
    this.sessionId = thread.id;
    runningCalls.set(thread.id, this.#calls);
    sessionOpened(this.#ctx, (message) => this.#emit(message), thread.id, {
      cwd: this.#ctx.cwd,
      model: this.#model,
      permissionMode: this.#mode,
    });
  }

  /**
   * Its config for the thread: CawCo's MCP server with this session's
   * credential, over the connection and never argv (C-d), its tools
   * answered without Codex's own ask (the hub gates them); each fleet server
   * it starts with, through its MCP gate, asked about as the session's mode
   * says, without the tools the session is denied; its hook; a clean session's
   * reads of project instructions and skills off (C-o), and the project
   * instructions of a folder another session made; the skills `off`, by
   * their files; what the session's denials switch off ({@link codexDenials}).
   */
  #threadConfig(
    spec: SpawnPayload,
    fleet: CodexLaunch["fleet"],
    off: readonly string[]
  ): Record<string, JsonValue> {
    const cawco = delegationMcp(
      this.#ctx.instanceId,
      this.#ctx.sessionCredential
    );
    const denied = codexDenials(spec);
    return {
      hooks: codexHookConfig(),
      mcp_servers: {
        ...fleetServers(fleet, this.#ctx.mcpGate, spec.denyTools ?? []),
        [MCP_SERVER_NAME]: {
          url: cawco.url,
          ...(cawco.headers ? { http_headers: cawco.headers } : {}),
          default_tools_approval_mode: "approve",
          tool_timeout_sec: Math.ceil(cawco.timeout / 1000),
          ...(denied.cawcoTools.length > 0
            ? { disabled_tools: denied.cawcoTools }
            : {}),
        },
      },
      // Codex loads no project AGENTS.md at a budget of none, its own home's
      // still (codex-rs core/src/agents_md.rs `load_project_instructions`:
      // `if config.active_project.is_untrusted() || config.project_doc_max_bytes
      // == 0 { return Ok(loaded); }`). Older releases read AGENTS.md whatever
      // the trust, so the budget is set even where the folder is untrusted.
      ...(spec.clean || this.#ctx.othersFolder
        ? { project_doc_max_bytes: 0 }
        : {}),
      ...(spec.clean || off.length > 0
        ? {
            skills: {
              ...(spec.clean
                ? { include_instructions: false, bundled: { enabled: false } }
                : {}),
              ...(off.length > 0
                ? { config: off.map((path) => ({ enabled: false, path })) }
                : {}),
            },
          }
        : {}),
      ...(denied.subagents ? { agents: { enabled: false } } : {}),
      features: {
        ...(denied.goals ? { goals: false } : {}),
        ...(denied.shell ? { shell_tool: false } : {}),
      },
      ...(denied.webSearch ? { web_search: "disabled" } : {}),
    };
  }

  /**
   * Taken back after an agent restart, on the connection the agent before
   * this one initialized: `thread` is the session's ({@link heldThread}).
   *
   * Its output is read again from the oldest line its keeper holds, by the
   * handlers that read it live, so the running turn, what it spent before,
   * its subagents, its edits and its sends are this agent's as they were the
   * last one's. A line up to the hub's mark says nothing more; one after it
   * is said now. Where the thread stands as the reading ends is Codex's own
   * word ({@link #caughtUp}), read in the output's order.
   */
  async takeBack(thread: V2.Thread): Promise<void> {
    this.sessionId = thread.id;
    const recall: Recall = {
      asks: new Set(),
      handed: new Set(),
      unnamed: false,
    };
    this.#recall = recall;
    const read = await readRing(
      this.#client,
      this.#procId,
      RING_START,
      this.#recoveryHead,
      (line) => this.#line(line)
    );
    if (read.kind === "gone") {
      throw new Error(`no keeper holds a live child ${this.#procId}`);
    }
    // The keeper dropped lines the hub has not heard.
    const gap = read.oldest > this.#heardTo + 1;
    this.follow(Math.max(this.#recoveryHead, read.oldest - 1));
    if (!(await stored(thread))) {
      // No message has reached it: Codex writes a thread's file with its
      // first, and refuses `thread/resume` before then ("no rollout found
      // for thread id", Codex 0.180.0). It holds no turn and no ask to hand
      // over, and this connection follows it already.
      await this.#peer.request(
        "thread/read",
        { threadId: thread.id },
        { inOrder: (held) => this.#caughtUp(held, recall, gap) }
      );
      await this.#place?.takenBack();
      return;
    }
    await this.#owesItems(thread.id);
    await this.#peer.request(
      "thread/resume",
      {
        threadId: thread.id,
        excludeTurns: true,
        // The turn's items are read off the output while the keeper holds
        // its every line.
        initialTurnsPage: {
          limit: 1,
          sortDirection: "desc",
          itemsView: read.oldest <= 1 ? "notLoaded" : "full",
        },
      },
      { inOrder: (resumed) => this.#caughtUp(resumed, recall, gap) }
    );
    await this.#place?.takenBack();
  }

  /**
   * The thread as Codex says it stands, at this point of its output: the
   * turn that runs, or none. What it says from here on is live.
   */
  #caughtUp(
    {
      initialTurnsPage,
      thread,
    }: Pick<V2.ThreadResumeResponse, "thread"> &
      Partial<Pick<V2.ThreadResumeResponse, "initialTurnsPage">>,
    recall: Recall,
    gap: boolean
  ): void {
    const last = initialTurnsPage?.data[0];
    const active = thread.status.type === "active";
    const running = active && last?.status === "inProgress" ? last : undefined;
    if (gap) {
      this.#emit(linesLost("Codex"));
    }
    if (running && running.id !== this.#turn) {
      // It began before the oldest line the keeper holds.
      for (const item of running.items) {
        this.#known(item);
      }
    } else if (this.#endMissed(gap) && last && !running) {
      // Its end may be among the lines lost, or among those a hub with no
      // mark was never sent: a result said twice is one turn's, by its id.
      this.#turnEnded(last);
    }
    // With no page, its first turn, if one runs, is the one its output began.
    this.#turn = initialTurnsPage || !active ? running?.id : this.#turn;
    this.#resting = !active;
    this.#ctx.frame({
      type: "system",
      subtype: MESSAGES_HELD,
      held: [...recall.handed],
      whole: !(active && (gap || recall.unnamed)),
      session_id: thread.id,
    });
    // Codex asks each one still open again behind this answer. One not held
    // under its former name goes by this build's: a hub that didn't say what
    // it holds lets go of the former.
    for (const rpcId of recall.asks) {
      const former = formerAskId(rpcId);
      if (this.#askId(rpcId) !== former) {
        this.#ctx.permissionResolved?.(former, "cancelled");
      }
    }
    this.#launchSkills = owedSkills(this.#ctx.instanceId, recall.handed);
    this.#recall = undefined;
    if (!active) {
      this.#restedTerminals();
    }
    this.#setBusy(active);
    this.#adopted(thread);
    // A hub that read the thread before now read it without the calls that
    // run ({@link runningCalls}); one that has them holds each by its id. At
    // rest none is said: a call says its session works.
    if (active) {
      for (const { item, parent } of this.#calls.values()) {
        this.#sayCall(item, parent);
      }
    }
  }

  /** Whether the hub may lack the last turn's end: lines were lost (`gap`), or it says it never heard it. */
  #endMissed(gap: boolean): boolean {
    return gap || this.#owesEnd;
  }

  /** What a turn's item, its start or its end leaves for the lines after it: an edit's changes, a subagent's thread, the answer's words. */
  #known(item: V2.ThreadItem): void {
    if (item.type === "fileChange") {
      this.#changes.set(item.id, item.changes);
    } else if (item.type === "collabAgentToolCall") {
      for (const child of item.receiverThreadIds) {
        this.#children.set(child, item.id);
      }
    } else if (item.type === "agentMessage") {
      this.#lastText = item.text;
    }
  }

  /**
   * Codex's answer to a request the agent before this one sent, whose send
   * (none for any other request) this one now reads for it: refused, kept,
   * or handed to a turn, which holds it until it says it read it.
   */
  #answeredEarlier({ error, result, send }: EarlierAnswer): void {
    const recall = this.#recall;
    if (!recall) {
      return;
    }
    if (!send) {
      recall.unnamed ||=
        isRecord(result) && ("turn" in result || "turnId" in result);
      return;
    }
    const { as, uuid } = send;
    if (error) {
      if (!this.#heard()) {
        this.#refusedSend(uuid, error);
      }
      return;
    }
    if (as === "kept") {
      this.#sayRead(uuid);
    } else if (!recall.handed.has(uuid)) {
      this.#unread.set(uuid, "");
    }
    recall.handed.add(uuid);
  }

  /** Send `uuid` said read. */
  #sayRead(uuid: string, storedAs?: string): void {
    this.#unread.delete(uuid);
    this.#emit({
      type: "system",
      subtype: MESSAGES_READ,
      read: [uuid],
      ...(storedAs ? { storedAs: { [uuid]: storedAs } } : {}),
      ...(this.sessionId ? { session_id: this.sessionId } : {}),
    });
  }

  /**
   * One of Codex's notifications: its turns, items, streamed text and
   * thinking, token counts, errors and the asks it took back. Every other
   * one (its own UI's, its realtime voice, its projects) is no session's.
   */
  #notified(message: CodexNotification): void {
    if (message.method === "turn/started") {
      this.#turnStarted(message.params.threadId, message.params.turn.id);
    } else if (message.method === "turn/completed") {
      if (message.params.threadId === this.sessionId) {
        this.#turnEnded(message.params.turn);
      }
    } else if (message.method === "item/started") {
      this.#itemStarted(message.params.item, message.params.threadId);
    } else if (message.method === "item/completed") {
      this.#itemCompleted(message.params.item, message.params.threadId);
    } else if (message.method === "item/agentMessage/delta") {
      this.#streamed(message.params.threadId, {
        type: "text_delta",
        text: message.params.delta,
      });
    } else if (message.method === "item/reasoning/summaryTextDelta") {
      this.#streamed(message.params.threadId, {
        type: "thinking_delta",
        thinking: message.params.delta,
      });
    } else if (message.method === "thread/tokenUsage/updated") {
      this.#counted(message.params.threadId, message.params.tokenUsage);
    } else if (message.method === "account/rateLimits/updated") {
      this.#windows = message.params.rateLimits;
    } else if (message.method === "error") {
      this.#erred(message.params);
    } else if (message.method === "serverRequest/resolved") {
      this.#resolvedElsewhere(message.params.requestId);
    } else if (message.method === "thread/environment/disconnected") {
      this.#lostEnvironment(message.params);
    }
  }

  /** The environment its commands ran in ended, its boundary's end or its own. */
  #lostEnvironment({
    environmentId,
    threadId,
  }: V2.EnvironmentConnectionNotification): void {
    if (threadId !== this.sessionId) {
      return;
    }
    if (this.#recall) {
      this.#place?.wasDisconnected();
    } else {
      this.#place?.disconnected(environmentId);
    }
  }

  #turnStarted(threadId: string, turn: string): void {
    if (threadId === this.sessionId) {
      this.#ownTurnStarted(turn);
    }
    if (!this.#recall) {
      this.#place?.turnStarted(threadId, turn);
    }
  }

  #ownTurnStarted(turn: string): void {
    this.#turn = turn;
    this.#resting = false;
    this.#turnStartTokens = this.#tokens?.total;
    this.#turnError = undefined;
    this.#lastText = "";
    this.#turnDid = { refused: false, worked: false };
    this.#setBusy(true);
    if (this.#compactSend !== undefined) {
      this.#sayRead(this.#compactSend);
      this.#compactSend = undefined;
    }
  }

  /** A part of the session's own reply or thinking, as it streams. */
  #streamed(
    threadId: string,
    delta:
      | { type: "text_delta"; text: string }
      | { type: "thinking_delta"; thinking: string }
  ): void {
    if (threadId === this.sessionId) {
      this.#emit({
        type: "stream_event",
        event: { type: "content_block_delta", delta },
      });
    }
  }

  /** The thread's tokens, and its model's window, as its last request left them. */
  #counted(threadId: string, usage: V2.ThreadTokenUsage): void {
    if (threadId !== this.sessionId) {
      return;
    }
    // The first count heard of a thread that ran before: what came ahead of
    // its last request is no spend of the turn running now.
    if (!this.#tokens) {
      this.#turnStartTokens = tokensBefore(usage);
    }
    this.#tokens = usage;
    const model = codexModelOf(this.#model)?.id;
    if (usage.modelContextWindow && model) {
      codexWindows.set(model, usage.modelContextWindow);
    }
  }

  /** A provider's error: one Codex tries again is said as it waits; the last ends the turn with it. */
  #erred(params: V2.ErrorNotification): void {
    if (params.threadId !== this.sessionId) {
      return;
    }
    if (params.willRetry) {
      this.#emit({
        type: "system",
        subtype: PROVIDER_RETRY,
        content: params.error.message,
        retry: { message: params.error.message },
      });
    } else {
      this.#turnError = params.error;
    }
  }

  #parent(threadId: string): string | null | undefined {
    if (threadId === this.sessionId) {
      return null;
    }
    return this.#children.get(threadId);
  }

  #itemStarted(item: V2.ThreadItem, threadId: string): void {
    const parent = this.#parent(threadId);
    if (parent === undefined) {
      return;
    }
    if (item.type === "userMessage") {
      // A send's item names it by the uuid it was sent under
      // (`clientUserMessageId`); one this agent never handed it (an agent
      // before a restart did) is said read all the same.
      const uuid = item.clientId;
      if (uuid && parent === null) {
        this.#recall?.handed.add(uuid);
        this.#sayRead(uuid, item.id);
      }
      return;
    }
    if (parent === null) {
      this.#turnDid.worked = true;
    }
    if (item.type === "fileChange") {
      this.#known(item);
    }
    if (item.type === "contextCompaction") {
      this.#compacting = this.#compactAsked;
      this.#compactAsked = undefined;
      this.#emit({ type: "system", subtype: "status", status: "compacting" });
      return;
    }
    if (toolUseOf(item)) {
      this.#calls.set(item.id, { item, parent });
      this.#sayCall(item, parent);
    }
  }

  /** A tool item's call, as it starts. */
  #sayCall(item: V2.ThreadItem, parent: string | null): void {
    const use = toolUseOf(item);
    if (use) {
      this.#emit({
        type: "assistant",
        uuid: callId(item),
        parent_tool_use_id: parent,
        message: {
          content: [
            { type: "tool_use", id: item.id, name: use.name, input: use.input },
          ],
        },
      });
    }
  }

  #itemCompleted(item: V2.ThreadItem, threadId: string): void {
    const parent = this.#parent(threadId);
    if (parent === undefined || this.#endSaid.delete(item.id)) {
      return;
    }
    const timestamp =
      typeof item.completedAtMs === "number"
        ? new Date(item.completedAtMs).toISOString()
        : undefined;
    if (item.type === "agentMessage" || item.type === "reasoning") {
      this.#said(item, parent, timestamp);
      return;
    }
    if (item.type === "contextCompaction") {
      this.#emit({
        type: "system",
        subtype: "compact_boundary",
        uuid: item.id,
        ...(timestamp ? { timestamp } : {}),
        ...(this.sessionId ? { session_id: this.sessionId } : {}),
        compact_metadata: {
          trigger: this.#compacting ? "manual" : "auto",
          ...(this.#compacting?.focus ? { focus_untaken: true } : {}),
        },
      });
      // Codex's process says this one to the hook itself.
      this.#hook?.owesItems(false);
      this.#emit({ type: "system", subtype: "status", status: null });
      return;
    }
    if (item.type === "collabAgentToolCall") {
      this.#known(item);
    }
    this.#changes.delete(item.id);
    this.#calls.delete(item.id);
    const background = this.#terminals.delete(item.id);
    const result = toolResultOf(item);
    if (result) {
      this.#emit({
        type: "user",
        parent_tool_use_id: parent,
        ...(timestamp ? { timestamp } : {}),
        message: {
          role: "user",
          content: [
            {
              type: "tool_result",
              tool_use_id: item.id,
              content: result.content,
              is_error: result.isError,
            },
          ],
        },
      });
    }
    if (item.type === "commandExecution" && parent === null) {
      this.#commandEnded(item, background);
    }
  }

  /** A command of its own ended; one that ran on past its turn (`background`, or ended at rest) is its transcript's row too, the one a stored read gives it (codex-items.ts `commandEnd`). */
  #commandEnded(item: CommandItem, background: boolean): void {
    const ending = this.#ending.get(item.id);
    this.#ending.delete(item.id);
    if (!(background || this.#resting)) {
      return;
    }
    this.#emit({
      ...commandEnd(item),
      ...(this.sessionId ? { session_id: this.sessionId } : {}),
    });
    this.#sayTerminals();
    if (!this.#heard()) {
      this.#tellEnded(item, ending);
    }
  }

  /**
   * The commands it left running, said whole each time they change, as
   * Claude Code lists its own background tasks: what the hub tells the
   * session was cut when its process goes (hub cut-turns.ts `keepTasks`).
   */
  #sayTerminals(): void {
    const tasks = [...this.#terminals].map(([id, command]) => ({
      task_id: id,
      task_type: "command",
      description: command,
    }));
    const said = JSON.stringify(tasks);
    if (this.#heard() || said === this.#saidTerminals) {
      return;
    }
    this.#saidTerminals = said;
    this.#emit({ type: "system", subtype: "background_tasks_changed", tasks });
  }

  /**
   * A command that ran on past its turn has ended with none running: a turn
   * begins on what it printed, as Claude Code begins one, so a session that
   * waits on a build or a test run goes on with it. Codex keeps what the
   * command printed for a poll of its terminal and never tells the model it
   * ended (core `unified_exec/async_watcher.rs`: its end is an event for the
   * client alone). One CawCo ended (`ending`, {@link #ending}) is said as
   * that, in the thread's history for its next turn.
   */
  #tellEnded(item: CommandItem, ending: CommandsEnd | undefined): void {
    const thread = this.sessionId;
    if (
      !(thread && this.#resting) ||
      this.#state.exited ||
      this.#state.stopping
    ) {
      return;
    }
    // A command Codex ended has no code of its own: none, or -1.
    const code =
      item.exitCode === null || item.exitCode < 0
        ? ""
        : `Exit code ${item.exitCode}\n`;
    const printed = `${code}${outputTail(item.aggregatedOutput ?? "")}`;
    const words = ending
      ? codexWords.commandStopped(item.command, ending, printed)
      : workWords.commandEnded(item.command, printed);
    if (this.#recall) {
      this.#endedAway.push(words);
      return;
    }
    this.#saying(
      ending
        ? this.#inject(thread, () => Promise.resolve(words))
        : this.#beginTurn(thread, words),
      `command ${item.id} ended`
    );
  }

  /** What ended while it was taken back, said now that the hub hears its turns. */
  #tellEndedAway(): void {
    const thread = this.sessionId;
    const words = this.#endedAway.splice(0).join("\n\n");
    if (thread && words) {
      this.#saying(this.#beginTurn(thread, words), "its commands ended");
    }
  }

  /** `said`, what its model is told of `what`; a failure is said in the log. */
  #saying(said: Promise<unknown>, what: string): void {
    said.catch((error: unknown) =>
      console.warn(
        `[codex] ${this.#ctx.instanceId}: its model isn't told that ${what}: ${error instanceof Error ? error.message : String(error)}`
      )
    );
  }

  /** A turn of its own begun on CawCo's `words`, behind the sends before them; for its next turn to read where one runs or is about to, or where it can run no command. */
  async #beginTurn(thread: string, words: string): Promise<void> {
    const begun = await this.#handed.run(async () => {
      const free =
        this.#turn === undefined &&
        this.#unread.size === 0 &&
        ((await this.#place?.ready()) ?? true);
      if (free) {
        await this.#peer.request(
          "turn/start",
          this.#turnParams(thread, [
            { type: "text", text: reminderOf(words), text_elements: [] },
          ])
        );
      }
      return free;
    });
    if (!begun) {
      await this.#inject(thread, () => Promise.resolve(words));
    }
  }

  /** What a turn begun with `input` runs under. */
  #turnParams(thread: string, input: V2.UserInput[]) {
    const model = codexModelOf(this.#model)?.id;
    return {
      threadId: thread,
      input,
      approvalPolicy: CODEX_MODES[this.#mode].approval,
      approvalsReviewer: REVIEWER,
      ...(model ? { model } : {}),
      ...(this.#effort ? { effort: this.#effort } : {}),
      environments: this.#environments(),
    };
  }

  /** An answer, or its thinking, written whole. */
  #said(
    item: Extract<V2.ThreadItem, { type: "agentMessage" | "reasoning" }>,
    parent: string | null,
    timestamp: string | undefined
  ): void {
    let block: NeutralAssistantBlock;
    if (item.type === "agentMessage") {
      if (parent === null) {
        this.#known(item);
      }
      block = { type: "text", text: item.text };
    } else {
      const thinking = [...item.summary, ...item.content].join("\n\n");
      if (!thinking) {
        return;
      }
      block = { type: "thinking", thinking };
    }
    this.#emit({
      type: "assistant",
      uuid: item.id,
      parent_tool_use_id: parent,
      ...(timestamp ? { timestamp } : {}),
      message: {
        ...(this.#model && block.type === "text" ? { model: this.#model } : {}),
        content: [block],
      },
    });
  }

  /** What the turn spent, priced where the provider lists a price (an OpenAI key's models; a ChatGPT plan's are its plan's). */
  #turnUsage(): ModelTurnUsage[] {
    const total = this.#tokens?.total;
    if (!(total && this.#model)) {
      return [];
    }
    const spent = spentBetween(total, this.#turnStartTokens);
    if (spent.input + spent.output + spent.cacheRead + spent.cacheWrite <= 0) {
      return [];
    }
    return [pricedRequest(this.#model, spent, Date.now())];
  }

  /** What a turn that ended came to. */
  #sayResult(turn: V2.Turn): void {
    const error = turn.error ?? this.#turnError;
    const failed = turn.status === "failed";
    const turnUsage = this.#turnUsage();
    const context = contextOf(this.#tokens);
    const info = error?.codexErrorInfo;
    const refusal = failed && error ? refusalOf(error, this.#windows) : {};
    if (refusal.credentialRefused && this.#account && !this.#heard()) {
      // Codex dates a turn's end to the second it is in.
      const at =
        turn.completedAt === null ? Date.now() : (turn.completedAt + 1) * 1000;
      refuseCodexSignIn(this.#account, at, () =>
        this.#ctx.emit({
          verb: "usage",
          machineId: "",
          payload: { codexAccounts: codexSignedInAccounts() },
        })
      );
    }
    this.#emit({
      type: "result",
      uuid: `${turn.id}:result`,
      subtype: failed ? "error_during_execution" : "success",
      is_error: failed,
      result: this.#lastText,
      turnUsage,
      total_cost_usd: turnUsage.reduce(
        (sum, one) => sum + (one.costUsd ?? 0),
        0
      ),
      ...(failed && error ? { errors: [error.message] } : {}),
      ...refusal,
      ...(failed && info && codexFault(info) ? { providerFault: true } : {}),
      ...(context === undefined ? {} : { contextTokens: context }),
      ...(turn.status === "interrupted"
        ? { stop_reason: INTERRUPTED_TURN }
        : {}),
      // An interrupt ends what it runs ({@link interrupt}).
      wakes: {
        background:
          turn.status === "interrupted" ? 0 : this.#ownCommands().length,
      },
      ...(this.sessionId ? { session_id: this.sessionId } : {}),
    });
  }

  #turnEnded(turn: V2.Turn): void {
    this.#turn = undefined;
    this.#dropRuleAsks();
    this.#resting = true;
    if (this.#ended) {
      Deferred.doneUnsafe(this.#ended, Exit.void);
    }
    this.#ended = undefined;
    const { refused, worked } = this.#turnDid;
    if (worked || !refused || turn.status !== "completed") {
      this.#sayResult(turn);
    }
    this.#turnError = undefined;
    this.#restedTerminals();
    this.#setBusy(false);
  }

  /**
   * One of Codex's asks: a command's, an edit's or an MCP tool's approval,
   * parked with the hub or answered as the mode says. Its question tool,
   * and anything else it asks, is refused: CawCo's `ask` is the one route.
   */
  #asked(message: CodexServerRequest): void {
    const requestId = this.#askId(message.id);
    if (this.#parkedAs(message.id) !== undefined) {
      // Asked again by `thread/resume` while it is parked: the one parked stands.
      return;
    }
    if (this.#recall) {
      // Codex asks it again once the session is caught up, if it is still
      // open then ({@link #caughtUp}).
      this.#recall.asks.add(message.id);
      return;
    }
    if (message.method === "item/commandExecution/requestApproval") {
      this.#askCommand(requestId, message.id, message.params);
    } else if (message.method === "item/fileChange/requestApproval") {
      this.#askEdit(requestId, message.id, message.params);
    } else if (message.method === "mcpServer/elicitation/request") {
      this.#askMcp(requestId, message.id, message.params);
    } else {
      const why =
        message.method === "item/tool/requestUserInput"
          ? ASK_INSTEAD
          : `CawCo does not answer ${message.method}.`;
      this.#peer.refuse(message.id, why).catch(() => undefined);
    }
  }

  #askCommand(
    requestId: string,
    rpcId: number | string,
    params: V2.CommandExecutionRequestApprovalParams
  ): void {
    if (
      CODEX_MODES[this.#mode].commands === "accept" ||
      this.#ruleAllowed.has(params.itemId)
    ) {
      this.#peer.answer(rpcId, { decision: "accept" }).catch(() => undefined);
      return;
    }
    this.#park(requestId, "command", rpcId, params, commandGrants(params), {
      toolName: "Bash",
      input: {
        command: params.command ?? "",
        ...(params.cwd ? { cwd: params.cwd } : {}),
        ...(params.reason ? { description: params.reason } : {}),
      },
      toolUseId: params.itemId,
    });
  }

  /**
   * A command one of the person's rules asks about, put to them ahead of
   * Codex's own ask, which its reading of the line may not raise
   * (codex-rules.ts). The hook waits on the answer: undefined to go on, else
   * the words the model is refused with.
   */
  #askRuled({ command, id, why }: RuledCommand): Promise<string | undefined> {
    if (CODEX_MODES[this.#mode].commands === "accept") {
      return Promise.resolve(undefined);
    }
    const requestId = `${this.#askPrefix}${RULE_ASK}${id}`;
    if (this.#ruleAnswers.has(requestId)) {
      const refusal = this.#ruleAnswers.get(requestId);
      this.#ruleAnswers.delete(requestId);
      if (refusal === undefined) {
        this.#ruleAllowed.add(id);
      }
      return Promise.resolve(refusal);
    }
    const answer = Deferred.makeUnsafe<string | undefined>();
    this.#ruleAsks.set(requestId, { answer, id });
    this.#ctx.permission({
      requestId,
      toolName: RULED_TOOL,
      input: { command, description: why },
      toolUseId: id,
    });
    // The promise edge of the wait for the person.
    return runPromise(Deferred.await(answer));
  }

  /** The person's answer to {@link #askRuled}, `refusal` the words of a no; whether `requestId` was one of its asks. */
  #answerRuled(requestId: string, refusal: string | undefined): boolean {
    const asked = this.#ruleAsks.get(requestId);
    if (!asked) {
      if (!requestId.startsWith(`${this.#askPrefix}${RULE_ASK}`)) {
        return false;
      }
      this.#ruleAnswers.set(requestId, refusal);
      return true;
    }
    this.#ruleAsks.delete(requestId);
    if (refusal === undefined) {
      this.#ruleAllowed.add(asked.id);
    }
    Deferred.doneUnsafe(asked.answer, Exit.succeed(refusal));
    return true;
  }

  /** The turn that ran them is over: what a rule still asked about is asked no more. */
  #dropRuleAsks(): void {
    for (const requestId of [...this.#ruleAsks.keys()]) {
      this.#answerRuled(requestId, refusedCallWords.turnOver);
      this.#ctx.permissionResolved?.(requestId, "cancelled");
    }
    this.#ruleAllowed.clear();
    this.#ruleAnswers.clear();
  }

  /** An ask of Codex's parked with the hub, with what it can remember of it. */
  #park(
    requestId: string,
    kind: ParkedAsk["kind"],
    rpcId: number | string,
    { threadId, turnId }: Pick<ParkedAsk, "threadId" | "turnId">,
    offered: StandingGrant[],
    asked: Omit<
      Parameters<HarnessContext["permission"]>[0],
      "grants" | "requestId"
    >,
    form?: AskedForm
  ): void {
    const grants = threadId === this.sessionId ? offered : [];
    this.#asks.set(requestId, {
      grants,
      kind,
      rpcId,
      threadId,
      turnId,
      ...(form ? { form } : {}),
    });
    this.#ctx.permission({
      requestId,
      ...asked,
      ...(grants.length > 0 ? { grants } : {}),
    });
  }

  #askEdit(
    requestId: string,
    rpcId: number | string,
    params: V2.FileChangeRequestApprovalParams
  ): void {
    const { edits } = CODEX_MODES[this.#mode];
    if (edits !== "ask") {
      this.#peer
        .answer(rpcId, { decision: edits === "accept" ? "accept" : "decline" })
        .catch(() => undefined);
      return;
    }
    const changes = this.#changes.get(params.itemId) ?? [];
    const grants = changes
      .flatMap(({ path, kind }) =>
        kind.type === "update" && kind.move_path
          ? [path, kind.move_path]
          : [path]
      )
      .map((path): StandingGrant => ({
        kind: "file",
        path,
        scope: CODEX_REACH,
      }));
    this.#park(requestId, "file", rpcId, params, grants, {
      toolName: "apply_patch",
      input: {
        changes,
        ...(params.reason ? { description: params.reason } : {}),
      },
      toolUseId: params.itemId,
    });
  }

  #askMcp(
    requestId: string,
    rpcId: number | string,
    params: V2.McpServerElicitationRequestParams
  ): void {
    if (CODEX_MODES[this.#mode].tools === "accept" && asksOnlyLeave(params)) {
      this.#peer
        .answer(rpcId, { action: "accept", content: null, _meta: null })
        .catch(() => undefined);
      return;
    }
    if (params.mode === "openai/userVerification") {
      this.#declineForm(rpcId, params, formWords.verification);
      return;
    }
    if (params.mode !== "url" && !asksOnlyLeave(params)) {
      const read = formOf(
        params.serverName,
        params.message,
        params.requestedSchema
      );
      if ("unshown" in read) {
        this.#declineForm(rpcId, params, read.unshown);
      } else {
        const { form } = read;
        this.#askForm(
          requestId,
          { ...params, form, rpcId },
          form.fields.map(({ question }) => question)
        );
      }
      return;
    }
    this.#park(requestId, "mcp", rpcId, params, mcpGrants(params), {
      toolName: `mcp__${params.serverName}`,
      input: {
        message: params.message,
        ...(params.mode === "url" ? { url: params.url } : {}),
      },
      ...(Option.isSome(decodeDestructive(params._meta))
        ? { destructive: true as const }
        : {}),
    });
  }

  /** An MCP server's form put to the person on the question card. */
  #askForm(
    requestId: string,
    {
      form,
      rpcId,
      threadId,
      turnId,
    }: Pick<ParkedAsk, "rpcId" | "threadId" | "turnId"> & { form: AskedForm },
    questions: UserQuestion[]
  ): void {
    this.#park(
      requestId,
      "mcp",
      rpcId,
      { threadId, turnId },
      [],
      {
        toolName: ASK_USER_QUESTION,
        input: { questions },
        requestKind: "question",
      },
      form
    );
  }

  /** A form no card can show, declined, its turn told why. */
  #declineForm(
    rpcId: number | string,
    {
      serverName,
      threadId,
      turnId,
    }: Pick<
      V2.McpServerElicitationRequestParams,
      "serverName" | "threadId" | "turnId"
    >,
    why: string
  ): void {
    const words = formWords.notShown(serverName, why);
    console.info(`[codex] ${this.#ctx.instanceId}: ${words}`);
    this.#declineSaying(
      { grants: [], kind: "mcp", rpcId, threadId, turnId },
      words
    );
  }

  /**
   * CawCo's id for Codex's ask `rpcId`: Codex numbers each app-server's asks
   * from 0, and the hub keeps every session's by id alone, so an ask is named
   * by its app-server too, the same for whichever agent reads it. One the
   * hub holds under its former name keeps that: renamed, it was cancelled
   * and pushed to the person's phone a second time.
   */
  #askId(rpcId: number | string): string {
    const former = formerAskId(rpcId);
    const id = `${this.#askPrefix}${rpcId}`;
    const held = this.#ctx.parkedAsks;
    return held?.includes(former)
      ? former
      : // A form asked again of the person goes by the id it was asked again under.
        heldAs(id, held);
  }

  /** The id Codex's ask `rpcId` is parked under, if it is. */
  #parkedAs(rpcId: number | string): string | undefined {
    return [...this.#asks].find(([, ask]) => ask.rpcId === rpcId)?.[0];
  }

  /** Codex took its ask `rpcId` back, or it was answered: one still parked is said cancelled. */
  #resolvedElsewhere(rpcId: number | string): void {
    const requestId = this.#askId(rpcId);
    const parked = this.#parkedAs(rpcId);
    if (parked !== undefined) {
      this.#asks.delete(parked);
      this.#ctx.permissionResolved?.(parked, "cancelled");
    }
    if (this.#recall?.asks.delete(rpcId) && !this.#heard()) {
      // It ended with no agent there to say so.
      this.#ctx.permissionResolved?.(requestId, "cancelled");
      this.#ctx.permissionResolved?.(formerAskId(rpcId), "cancelled");
    }
  }

  resolvePermission(requestId: string, result: PermissionResult): void {
    if (
      this.#answerRuled(
        requestId,
        result.behavior === "allow"
          ? undefined
          : result.message || refusedCallWords.declined
      )
    ) {
      return;
    }
    const ask = this.#asks.get(requestId);
    if (!ask) {
      return;
    }
    this.#asks.delete(requestId);
    let content: Record<string, JsonValue> | null = null;
    if (ask.form && result.behavior === "allow") {
      const { form } = ask;
      const sent = isRecord(result.updatedInput)
        ? result.updatedInput.answers
        : undefined;
      const read = answeredForm(form, isUserAnswers(sent) ? sent : {});
      if ("again" in read) {
        this.#askForm(
          askedAgainAs(this.#askId(ask.rpcId)),
          { ...ask, form },
          read.again
        );
        return;
      }
      ({ content } = read);
    }
    const answer = answerOf(ask, result, content);
    this.#peer
      .answer(ask.rpcId, answer)
      .catch((error: unknown) =>
        console.warn(
          `[codex] ${this.#ctx.instanceId}: answering ask ${requestId} failed: ${error instanceof Error ? error.message : String(error)}`
        )
      );
  }

  /**
   * An ask the hub takes back. Codex's `decline` refuses the call and its
   * turn goes on, where `cancel` ends the turn (its core `ReviewDecision`
   * `Denied` and `Abort`), but carries no words: the model reads "rejected by
   * user". So `message` is steered into the turn first, and the model's next
   * request reads it with the refusal.
   */
  withdrawPermission(requestId: string, message: string): void {
    if (this.#answerRuled(requestId, message)) {
      return;
    }
    const ask = this.#asks.get(requestId);
    if (!ask) {
      return;
    }
    this.#asks.delete(requestId);
    this.#declineSaying(ask, message);
  }

  /** `ask` declined, its turn told `message` first. */
  #declineSaying(ask: ParkedAsk, message: string): void {
    const declined = answerOf(ask, { behavior: "deny", message });
    this.#steerWords(ask, message)
      .catch((error: unknown) =>
        console.warn(
          `[codex] ${this.#ctx.instanceId}: its turn isn't told why ask ${ask.rpcId} was declined: ${error instanceof Error ? error.message : String(error)}`
        )
      )
      .then(() => this.#peer.answer(ask.rpcId, declined))
      .catch((error: unknown) =>
        console.warn(
          `[codex] ${this.#ctx.instanceId}: declining ask ${ask.rpcId} failed: ${error instanceof Error ? error.message : String(error)}`
        )
      );
  }

  /** CawCo's words steered into the turn an ask came from, as a reminder a transcript folds; nothing for an ask tied to no turn. */
  async #steerWords(
    { threadId, turnId }: Pick<ParkedAsk, "threadId" | "turnId">,
    words: string
  ): Promise<void> {
    if (turnId === null) {
      return;
    }
    await this.#peer.request("turn/steer", {
      threadId,
      expectedTurnId: turnId,
      input: [{ type: "text", text: reminderOf(words), text_elements: [] }],
    });
  }

  send(message: SentMessage, extras: TurnExtras): void {
    const thread = this.sessionId;
    const text = textOf(message.message.content);
    if (!thread) {
      this.#ctx.rejected(message.uuid, new Error("Codex has no thread yet."));
      return;
    }
    if (isQuietNote(message)) {
      this.#keepNote(thread, message, text);
      return;
    }
    const command = commandIn(text.trim());
    if (command?.name === "compact") {
      // Codex compacts by its own prompt: `thread/compact/start` takes the
      // thread alone, and `compact_prompt` is set as a thread starts (0.180.0).
      // Words after the command are said not taken with its boundary.
      this.#compactAsked = { focus: command.args !== "" };
      this.#compactSend = message.uuid;
      this.#peer
        .request(
          "thread/compact/start",
          { threadId: thread },
          { send: { as: "kept", uuid: message.uuid } }
        )
        .catch((error: unknown) => {
          this.#compactSend = undefined;
          this.#ctx.rejected(message.uuid, error);
        });
      return;
    }
    this.#unread.set(message.uuid, text);
    this.#setBusy(true);
    // Every send waits for the one before it to be handed to Codex: one
    // whose skills are still being read is never overtaken by a later one.
    const handed = this.#handed.run(() =>
      this.#hand(thread, message, text, extras)
    );

    handed.catch((error: unknown) => this.#refusedSend(message.uuid, error));
  }

  /**
   * CawCo's quiet note, put into the thread's history in its turn behind the
   * sends before it: Codex runs nothing on it, keeps it through a restart,
   * and its next turn reads it (measured, Codex 0.169.0). Codex lists an
   * injected item in no turn, so a transcript read back has no row for it.
   */
  #keepNote(thread: string, message: SentMessage, text: string): void {
    const { uuid } = message;
    this.#unread.set(uuid, text);
    this.#inject(thread, () => this.#marked(message, text), uuid)
      .then(() => this.#sayRead(uuid))
      .catch((error: unknown) => this.#refusedSend(uuid, error));
  }

  /** Words put into the thread's history behind the sends before them, those of the note `uuid` where they are one: Codex runs nothing on them, and its next turn reads them. */
  #inject(
    thread: string,
    words: () => Promise<string>,
    uuid?: string
  ): Promise<unknown> {
    return this.#handed.run(async () => {
      const text = await words();
      return await this.#peer.request(
        "thread/inject_items",
        {
          threadId: thread,
          items: [
            {
              type: "message",
              role: "user",
              content: [{ type: "input_text", text }],
            },
          ],
        },
        uuid ? { send: { as: "kept", uuid } } : {}
      );
    });
  }

  /** `text`, `message`'s, with each skill the person's words in it name marked for the agent to load ({@link withSkillMarkers}). */
  async #marked(message: SentMessage, text: string): Promise<string> {
    const said = personWords(message);
    if (!mayNameSkill(said)) {
      return text;
    }
    const listed = listedSkillFiles(await this.#skillFiles());
    return withSkillMarkers(
      text,
      said,
      await withFleetNamed(said.join("\n"), listed, this.#ctx.cwd),
      false
    );
  }

  /**
   * `message`'s words to Codex, each skill the person names in them marked
   * for the agent to load ({@link #marked}): a turn of its own, or steered
   * into the one running. Which of the two is Codex's to say, as it takes
   * them (codex-rs core/src/session/turn_input.rs `start_or_steer`, 0.180.0):
   * a turn ends there before its end is heard here, and `turn/steer` into
   * one that has is refused. The first send carries the skills the session
   * was launched with ahead of its words.
   */
  async #hand(
    thread: string,
    message: SentMessage,
    text: string,
    extras: TurnExtras
  ): Promise<void> {
    const { uuid } = message;
    const launched = this.#launchSkills;
    if (launched.length > 0) {
      this.#launchSkills = [];
      skillsGoWith(this.#ctx.instanceId, uuid);
    }
    const skills =
      launched.length > 0
        ? await this.#skillFiles()
        : new Map<string, string>();
    const preloads = launchInputs(launched, skills, this.#ctx.cwd);
    // Codex reads a skill input only from the input that starts a turn:
    // steered into a running one it is dropped (measured, Codex 0.169.0
    // against a mock API): a launch's wait for the running turn's end.
    if (preloads.length > 0) {
      await this.#turnOver();
    }
    const words = withPastedText(
      await this.#marked(message, text),
      extras.attachments ?? []
    );
    if (this.#unread.has(uuid)) {
      this.#unread.set(uuid, words);
    }
    const input: V2.UserInput[] = [
      ...(extras.images ?? []).map((image): V2.UserInput => ({
        type: "image",
        url: `data:${image.mediaType};base64,${image.data}`,
      })),
      { type: "text", text: words, text_elements: [] },
      ...preloads,
    ];
    if (this.#place && !(await this.#place.ready())) {
      // Left unread, so it goes to the process that comes after this one.
      this.#startAgain();
      return;
    }
    const hand = () =>
      this.#peer.request(
        "turn/start",
        { ...this.#turnParams(thread, input), clientUserMessageId: uuid },
        { send: { as: "turn", uuid } }
      );
    try {
      await hand();
    } catch (error) {
      if (!(error instanceof Error && error.message.includes(NOT_JOINED))) {
        throw error;
      }
      await this.#turnOver();
      await hand();
    }
  }

  /** The running turn's end, if one runs. */
  async #turnOver(): Promise<void> {
    if (this.#turn) {
      this.#ended ??= Deferred.makeUnsafe<void>();
      // The promise edge of the wait for it.
      await runPromise(Deferred.await(this.#ended));
    }
  }

  /** Every skill Codex finds for the session's folder, those of the folder's own repository apart: it finds them in one it is told not to trust too (0.180.0). */
  async #foundSkills(): Promise<{
    elsewhere: V2.SkillMetadata[];
    inFolder: V2.SkillMetadata[];
  }> {
    const { data } = await this.#peer.request("skills/list", {
      cwds: [this.#ctx.cwd],
    });
    const found = data.flatMap(({ skills }) => skills);
    return {
      elsewhere: found.filter(({ scope }) => scope !== "repo"),
      inFolder: found.filter(({ scope }) => scope === "repo"),
    };
  }

  /** The skills the session has, each name once: none of a folder's that another session made, which its thread has off ({@link #threadConfig}). */
  async #ownSkills(): Promise<V2.SkillMetadata[]> {
    if (!this.#ctx.othersFolder) {
      return await codexSkills(this.#peer, this.#ctx.cwd);
    }
    const { elsewhere } = await this.#foundSkills();
    const named = Map.groupBy(
      elsewhere.filter(({ enabled }) => enabled),
      ({ name }) => name
    );
    return [...named.values()].flatMap(([first]) => (first ? [first] : []));
  }

  /** The skills Codex lists for the session's folder, by name, each with its file: the first of a name, of those switched on. */
  async #listSkills(): Promise<Map<string, string>> {
    const skills = await this.#ownSkills();
    return new Map(skills.map((skill) => [skill.name, skill.path]));
  }

  /**
   * A fleet hook refused `prompt` ({@link CodexHook}): its send goes back to
   * the hub with the hook's reason. Codex says nothing of it but that the
   * turn it was to begin has ended, which is no turn of the session's
   * ({@link #turnEnded}).
   */
  #promptRefused(prompt: string, reason: string): void {
    const waiting = [...this.#unread];
    const [uuid] =
      waiting.find(([, words]) => words === prompt) ?? waiting[0] ?? [];
    this.#turnDid.refused = true;
    if (uuid !== undefined) {
      this.#refusedSend(uuid, new Error(reason));
    }
  }

  #refusedSend(uuid: string, error: unknown): void {
    this.#unread.delete(uuid);
    if (!(error instanceof KeeperRefused)) {
      this.#ctx.rejected(uuid, error);
    }
  }

  /** The skills Codex lists for the session's folder, by name, with their files: read once, again after a reload. */
  async #skillFiles(): Promise<Map<string, string>> {
    const listing = this.#skills ?? this.#listSkills();
    this.#skills = listing;
    try {
      return await listing;
    } catch (error) {
      // Read again by the next send that needs it.
      this.#skills = undefined;
      throw error;
    }
  }

  /** Cuts the turn, and ends every command it runs in the background, as an interrupt does on Claude Code and pi. */
  async interrupt(): Promise<void> {
    const threadId = this.sessionId;
    const turnId = this.#turn;
    if (!threadId) {
      return;
    }
    await this.#endCommands(threadId, "interrupted", async () => {
      if (turnId) {
        await this.#peer.request("turn/interrupt", { threadId, turnId });
      }
    });
  }

  /**
   * Every command it runs ended for `why`, once `first` is done, and none of
   * their ends begins a turn. Codex ends a terminal it cleans and says no more of it
   * (0.180.0: no `item/completed`), so the end of each it no longer lists is
   * said here: held as running, it kept the session from sleeping for good.
   */
  async #endCommands(
    threadId: string,
    why: CommandsEnd,
    first: () => Promise<void> = () => Promise.resolve()
  ): Promise<void> {
    for (const id of this.#ownCommands()) {
      this.#ending.set(id, why);
    }
    await first();
    await this.#peer.request("thread/backgroundTerminals/clean", { threadId });
    const { data } = await this.#peer.request(
      "thread/backgroundTerminals/list",
      { threadId }
    );
    const listed = new Set(data.map(({ itemId }) => itemId));
    for (const id of this.#ownCommands()) {
      const item = this.#calls.get(id)?.item;
      if (
        item?.type === "commandExecution" &&
        this.#ending.has(id) &&
        !listed.has(id)
      ) {
        this.#itemCompleted(
          {
            ...item,
            completedAtMs: Date.now(),
            exitCode: null,
            status: "failed",
          },
          threadId
        );
        this.#endSaid.add(id);
      }
    }
    this.#listedTerminals({ data, nextCursor: null });
  }

  /** {@link HarnessSession.endBackground}. */
  async endBackground(): Promise<void> {
    if (this.sessionId && !this.#state.exited) {
      await this.#endCommands(this.sessionId, "finished");
    }
  }

  async stop(): Promise<void> {
    this.#state.stopping = true;
    await this.interrupt().catch(() => undefined);
    this.#state.exited = true;
    this.#peer.close(new Error("the session was stopped"));
    this.#place?.close();
    this.#dropRuleAsks();
    this.#letHookGo();
    await this.#client.stdinEnd(this.#procId);
  }

  /** Its hook is answered here no more; a close that fails is said. */
  #letHookGo(): void {
    this.#hook
      ?.close()
      .catch((error: unknown) =>
        console.warn(
          `[codex] ${this.#ctx.instanceId}: its hook's socket did not close: ${error instanceof Error ? error.message : String(error)}`
        )
      );
  }

  async dispose(): Promise<void> {
    await this.stop();
  }

  processId(): Promise<number | undefined> {
    return Promise.resolve(this.#pid);
  }

  holding(forMove?: boolean): string | undefined {
    const unread = unreadSendsHeld(new Set(this.#unread.keys()));
    if (unread || forMove) {
      return unread;
    }
    // Its app-server's end ends them, so a sleep waits for them.
    return this.#terminals.size > 0
      ? `${this.#terminals.size} background command(s) it started are still running`
      : undefined;
  }

  /**
   * Codex keeps a command running after its turn as a background terminal,
   * on a pseudo-terminal of its app-server's: it ends with that process, and
   * none can go on without it.
   */
  heldForLater(): RestartHold[] {
    return this.#terminals.size > 0
      ? [{ reason: "command", ids: [...this.#terminals.keys()] }]
      : [];
  }

  heldSince(): number | undefined {
    return undefined;
  }

  /** None: {@link heldForLater}. */
  runsOn(): Promise<RunningCommand[]> {
    return Promise.resolve([]);
  }

  /** Codex tells its shell apart by no variable. */
  readonly shellMark = undefined;

  endedForMove(ids: readonly string[]): Promise<MoveEnded> {
    return Promise.resolve({
      tasks: ids.map((id) => ({
        taskId: id,
        type: "command",
        description: this.#terminals.get(id) ?? "a background command",
      })),
    });
  }

  /** {@link #readTerminals}, at rest; a reading that fails leaves what is known, and says so. */
  #restedTerminals(): void {
    this.#readTerminals().catch((error: unknown) =>
      console.warn(
        `[codex] ${this.#ctx.instanceId}: the commands it left running could not be read: ${error instanceof Error ? error.message : String(error)}`
      )
    );
  }

  /** The background terminals it left as its turn ended, read off Codex: each held until its item ends. */
  async #readTerminals(): Promise<void> {
    const threadId = this.sessionId;
    if (!threadId) {
      return;
    }
    // Read in the output's order, so an end said behind the answer is of a
    // command it lists.
    await this.#peer.request(
      "thread/backgroundTerminals/list",
      { threadId },
      { inOrder: (listed) => this.#listedTerminals(listed) }
    );
  }

  #listedTerminals({ data }: V2.ThreadBackgroundTerminalsListResponse): void {
    // A turn since then ends with a reading of its own.
    if (this.#turn === undefined) {
      this.#terminals.clear();
      for (const { command, itemId } of data) {
        this.#terminals.set(itemId, command);
      }
      this.#sayTerminals();
      this.#askRelaunch();
    }
  }

  /** The note goes into the model's history; Codex keeps no read-back of it (C-c). */
  async noteStopped(words: string): Promise<void> {
    const thread = this.sessionId;
    if (!thread) {
      return;
    }
    await this.#peer.request("thread/inject_items", {
      threadId: thread,
      items: [
        {
          type: "message",
          role: "assistant",
          content: [{ type: "output_text", text: words }],
        },
      ],
    });
  }

  /** Its app-server is the machine's `codex`, gated to the one release CawCo runs as it starts. */
  outdated(): Promise<undefined> {
    return Promise.resolve(undefined);
  }

  tables(): Record<string, number> {
    return {
      asks: this.#asks.size,
      calls: this.#calls.size,
      changes: this.#changes.size,
      children: this.#children.size,
      requests: this.#peer.waiting,
    };
  }

  /** Codex takes a model and an effort with the next turn (turn/start `model`, `effort`, C-z). */
  #takeModel(model: string): Promise<void> {
    this.#model = model;
    return Promise.resolve();
  }

  #takeEffort(effort: ReasoningEffort): Promise<void> {
    this.#effort = effort;
    return Promise.resolve();
  }

  #setMode(mode: SharedMode): { permissionMode: string } {
    this.#mode = mode;
    // Codex takes the policy with the next turn (turn/start
    // `approvalPolicy`); what the adapter answers itself follows now, the
    // command and edit asks still open as Full Send is chosen among it.
    for (const [requestId, { kind }] of this.#asks) {
      if (mode === "fullSend" && kind !== "mcp") {
        this.resolvePermission(requestId, { behavior: "allow" });
        this.#ctx.permissionResolved?.(requestId, "answered", FULL_SEND_ANSWER);
      }
    }
    return { permissionMode: mode };
  }

  #contextUsage() {
    const usage = this.#tokens;
    const total = contextOf(usage) ?? 0;
    const max = usage?.modelContextWindow ?? 0;
    return Promise.resolve({
      categories: [{ name: "Conversation", tokens: total, color: "blue" }],
      maxTokens: max,
      percentage: max > 0 ? Math.round((total / max) * 100) : 0,
      totalTokens: total,
    });
  }

  /** The thread's MCP servers as Codex holds them: they are in the thread's own config, which a list that names no thread leaves out (codex 0.169.0). */
  async #mcpStatus() {
    const listed = await this.#peer.request("mcpServerStatus/list", {
      threadId: this.sessionId,
    });
    return listed.data.map((server) => ({
      name: server.name,
      status: server.runtimeStatus ?? "pending",
      tools: Object.keys(server.tools ?? {}).map((name) => ({ name })),
    }));
  }

  /**
   * What a fleet MCP change came to: each server the thread holds as Codex
   * says it stands, said on the machine's log, the relaunch it needs asked
   * for when no turn runs.
   */
  async #tookMcp(
    taking: Promise<FleetMcpTakeAnswer>
  ): Promise<FleetMcpTakeAnswer> {
    const [{ servers }, listed] = await Promise.all([
      taking,
      this.#mcpStatus(),
    ]);
    const statuses = new Map(listed.map(({ name, status }) => [name, status]));
    const taken: FleetMcpTakeAnswer = {
      servers: servers.map((server) => {
        const status = statuses.get(server.name);
        return server.holds && status
          ? { ...server, status, holds: !CODEX_MCP_DOWN.has(status) }
          : server;
      }),
    };
    console.info(
      `[codex] ${this.#ctx.instanceId}: fleet MCP ${takeLine(taken)}`
    );
    this.#askRelaunch();
    return taken;
  }

  async #commands(): Promise<SlashCommand[]> {
    return codexCommandsOf(await this.#ownSkills().catch(() => []));
  }

  readonly controls: SessionControls<"codex"> = {
    ...credentialControls(
      (credential, initial) => this.#installCredential(credential, initial),
      () => this.#verifyCredential()
    ),
    [CONTROL_INTERRUPT]: () => this.interrupt(),
    [CONTROL_SET_MODEL]: (model) => this.#takeModel(model),
    [CONTROL_SET_EFFORT]: (effort) => this.#takeEffort(effort),
    [CONTROL_SET_PERMISSION_MODE]: (mode) => {
      const offered = sharedModeNamed(mode);
      if (!offered) {
        return Promise.reject(new Error(`Codex takes no ${mode} mode.`));
      }
      return Promise.resolve(this.#setMode(offered));
    },
    // @limit external: Codex app-server's page size for model/list (codex-protocol/v2.gen.ts ModelListParams.limit)
    [CONTROL_SUPPORTED_MODELS]: async () =>
      (await this.#peer.request("model/list", { limit: 100 })).data,
    [CONTROL_SUPPORTED_COMMANDS]: () => this.#commands(),
    [CONTROL_RELOAD_SKILLS]: async () => {
      this.#skills = undefined;
      await this.#peer.request("skills/list", {
        cwds: [this.#ctx.cwd],
        forceReload: true,
      });
    },
    [CONTROL_MCP_STATUS]: () => this.#mcpStatus(),
    [CONTROL_MCP_FLEET_CHANGED]: (changes) =>
      this.#tookMcp(this.#mcp.take(changes)),
    [CONTROL_MCP_FLEET_HEAL]: (names) =>
      this.#tookMcp(this.#mcp.heal(names ?? [])),
    [CONTROL_CONTEXT_USAGE]: () => this.#contextUsage(),
  };

  /**
   * The credential the session was launched with, its header already in
   * its thread's config: acknowledged to the hub. Codex fixes a thread's
   * MCP headers as it starts, so a replacement waits for its next start, as
   * Claude Code's does.
   */
  async #installCredential(
    credential: string,
    initial: boolean
  ): Promise<SessionCredentialInstall> {
    if (!initial || credential !== this.#launchCredential) {
      throw new Error(
        "Live Codex credential installation refused: it takes one on its next start."
      );
    }
    await acknowledgeSessionCredential(credential);
    return {
      installed: true,
      harness: "codex",
      instanceId: this.#ctx.instanceId,
    };
  }

  /**
   * The credential a session taken back was launched with, which its
   * app-server names to its commands ({@link startedCredential}) and in its
   * thread's config: proved to the hub again, which refuses one it revoked.
   */
  async #verifyCredential(): Promise<{ credential: string }> {
    const credential = await startedCredential(this.#pid, this.#ctx.instanceId);
    if (!credential) {
      throw new Error("This Codex session holds no CawCo session credential.");
    }
    await acknowledgeSessionCredential(credential);
    return { credential };
  }
}

/**
 * A session's developer instructions (thread/start `developerInstructions`,
 * C-g): the fleet's memory, the memory placed at its folder, and the hub's
 * documents for it, each headed by its path, as pi's loader takes them
 * (pi-runtime.ts `loaderSources`), then how a command that has to last is
 * run in Codex, for a session that has its shell. That one alone for a clean
 * session: with no project AGENTS.md and no skills in its prompt either,
 * Codex starts it clean (C-o).
 */
const instructionsOf = async (
  spec: SpawnPayload,
  cwd: string
): Promise<string | undefined> => {
  const memory = spec.clean === true ? [] : await sessionMemory(spec, cwd);
  const parts = [
    ...memory.map(({ path, content }) => `# ${path}\n\n${content}`),
    ...(codexDenials(spec).shell ? [] : [codexWords.longCommands]),
  ];
  return parts.length > 0 ? parts.join("\n\n") : undefined;
};

/**
 * What a spawn's denied tools switch off in its thread's config, by its
 * descriptor's names (core delegate-types.ts `deniedToolsOn`), so the model
 * is never offered them: its shell (`features.shell_tool = false`), its
 * subagents (`agents.enabled = false`, C-z), its goals (`features.goals =
 * false`, C-tools), its hosted web search (`web_search = "disabled"`), and
 * CawCo's tools named one by one on CawCo's server (`disabled_tools`). Its
 * question tool answers nothing outside its plan collaboration mode, which
 * CawCo never starts (C-h). Every one Codex calls, its edits among them,
 * which no switch turns off, its hook refuses besides (codex-hook.ts).
 */
const codexDenials = (spec: Pick<SpawnPayload, "denyTools">) => {
  const { tools } = deniedToolsOn("codex", spec.denyTools ?? []);
  const names = (own: readonly string[]) =>
    tools.some((tool) => own.includes(tool));
  return {
    shell: names(CODEX.tools.shell),
    subagents: names(CODEX.nativeTools.subagents),
    goals: names(CODEX.nativeTools.todos),
    webSearch: names(CODEX.tools.search),
    cawcoTools: tools.flatMap((tool) => {
      // CawCo's own server's tools as Codex names them (C-d).
      const named = cawcoToolOf(tool, "codex");
      return named && named !== "*" ? [named] : [];
    }),
  };
};

/** What Codex says of an MCP server whose tools its thread does not have. */
const CODEX_MCP_DOWN: ReadonlySet<string> = new Set([
  "authenticationRequired",
  "failed",
  "cancelled",
  "disabled",
] satisfies V2.McpServerConnectionStatus[]);

/**
 * The fleet's servers as a thread's config names them, each through the
 * session's MCP gate, so Codex holds the gate's token and no server's own
 * headers. One whose every tool is denied is left out; a tool denied by name
 * is off on its server.
 */
const fleetServers = (
  fleet: CodexLaunch["fleet"],
  gate: McpGate | undefined,
  denied: readonly string[]
): Record<string, JsonValue> =>
  gate
    ? Object.fromEntries(
        Object.entries(throughMcpGate(fleet, gate)).flatMap(
          ([name, config]) => {
            if (!("url" in config) || mcpServerDeniedBy(denied, name)) {
              return [];
            }
            const off = mcpToolsDenied(denied, name);
            return [
              [
                name,
                {
                  url: config.url,
                  ...(config.headers ? { http_headers: config.headers } : {}),
                  startup_timeout_sec: MCP_CONNECT_MS / 1000,
                  ...(off.length > 0 ? { disabled_tools: off } : {}),
                },
              ],
            ];
          }
        )
      )
    : {};

/** The permission mode a spawn starts in, refused when it names one Codex does not have. */
const codexModeOf = (spec: SpawnPayload): SharedMode => {
  const mode = sharedModeNamed(spec.permissionMode ?? "default");
  if (!mode) {
    throw new Error(`Codex takes no ${spec.permissionMode} mode.`);
  }
  return mode;
};

/**
 * The skills a session was launched with, as Codex's input names a skill
 * the person picked (`UserInput` `skill`): Codex reads each file into the
 * turn the input starts, whether or not the model may load it itself
 * (codex-rs `collect_explicit_skill_mentions`). A skill Codex does not list
 * (`skills`, by name) refuses the send.
 */
const launchInputs = (
  launched: readonly string[],
  skills: ReadonlyMap<string, string>,
  cwd: string
): V2.UserInput[] => {
  const missing = launched.filter((name) => !skills.has(name));
  if (missing.length > 0) {
    throw new Error(
      `Codex has no skill ${missing.map((name) => `“${name}”`).join(", ")} at ${cwd}.`
    );
  }
  return launched.map((name): V2.UserInput => ({
    type: "skill",
    name,
    path: skills.get(name) ?? "",
  }));
};

/** The fleet's servers a start of `spec` now takes; none for a clean session. */
const fleetOf = (
  spec: SpawnPayload,
  ctx: HarnessContext
): Promise<CodexLaunch["fleet"]> =>
  spec.clean ? Promise.resolve({}) : startedMcpAt(spec, ctx.cwd);

/** Where a session's hook runs, and which of the fleet's hooks it takes. */
const hookPlaceOf = (
  spec: SpawnPayload,
  ctx: HarnessContext,
  /** What its app-server was started with, which every command of the session gets. */
  started: Readonly<Record<string, string>>
): CodexHookPlace => {
  const accountId = spec.accountDir?.accountId;
  return {
    cwd: ctx.cwd,
    openItems: () =>
      openItemsAfterCompaction(
        "codex",
        ctx.instanceId,
        sessionCredentialOf(ctx.instanceId)
      ),
    env: ownSessionEnvironment(started),
    clean: spec.clean === true,
    fence: spec.fence === true,
    ...(ctx.boundary ? { boundary: ctx.boundary } : {}),
    ...(accountId
      ? {
          // The promise edge of the hook's question.
          ruling: (line) =>
            runPromise(
              codexRuling(
                async () => (await codexToStart()).bin,
                codexAccountHome(accountId),
                line
              )
            ),
        }
      : {}),
  };
};

/** A new Codex session: its home readied, its app-server started under the keeper, its thread opened. */
export const spawnCodex = async (
  spec: SpawnPayload,
  ctx: HarnessContext
): Promise<HarnessSession> => {
  const accountId = spec.accountDir?.accountId;
  if (!accountId) {
    throw new Error(CODEX_NEEDS_ACCOUNT);
  }
  const codex = await codexToStart();
  const instructions = await instructionsOf(spec, ctx.cwd);
  const fleet = await fleetOf(spec, ctx);
  const launch: CodexLaunch = {
    accountId,
    bin: codex.bin,
    fleet,
    mode: codexModeOf(spec),
    model: spec.model,
    ...(instructions ? { instructions } : {}),
  };
  // A workspace's clone is untrusted before its first thread, so Codex
  // never loads a `.codex/config.toml` written there (C-k3); its tools run
  // in its boundary's execution environment (C-a3). Nor does it one of a
  // folder that another session made.
  await prepareHome(accountId, {
    ...(ctx.boundary || ctx.othersFolder ? { untrust: [ctx.cwd] } : {}),
    ...(ctx.boundary && ctx.workspace
      ? {
          environments: workspaceEnvironments(
            ctx.workspace,
            ctx.boundary.exec,
            codex.bin
          ),
        }
      : {}),
  });
  const held: CodexHeld = {
    denied: spec.denyTools ?? [],
    useInstead: spec.useInstead ?? {},
  };
  const hookEnv = await codexHookEnv(ctx.instanceId, held);
  const client = await codexKeepers.current();
  const procId = procIdFor("codex", ctx.instanceId);
  await codexKeepers.replaceElsewhere(procId, client);
  const env = codexEnv(codex, accountId, {
    ...commandEnv(ctx),
    // The port its thread's config names, for the agent that takes it
    // back ({@link movedGateway}).
    [CAWCO_ENV.mcpPort]: String(mcpGatewayPort()),
    ...startedMcpEnv(fleet, ANSWERS_CODEX_HOOK),
    ...hookEnv,
  });
  await client.spawnProc(
    procId,
    // On the host, where its account's sign-in is: a workspace's tools run
    // in the workspace's environment, inside its boundary (C-a2).
    {
      command: codex.bin,
      args: ["app-server"],
      cwd: ctx.cwd,
      env,
    }
  );
  const proc = await codexKeepers.holding(procId);
  if (!proc) {
    throw new Error("Codex's app-server did not start");
  }
  const hook = new CodexHook(hookPlaceOf(spec, ctx, env), held);
  const session = new CodexSession(
    client,
    ctx,
    proc,
    launch,
    StartedMcp.started(() => fleetOf(spec, ctx), fleet),
    hook
  );
  session.follow(0);
  try {
    await hook.serve(ctx.instanceId);
    await session.open(spec, launch);
  } catch (error) {
    await session.stop().catch(() => undefined);
    throw error;
  }
  return session;
};

/** Whether Codex has written `thread`'s file, which it does with the thread's first message. */
const stored = async ({ path }: V2.Thread): Promise<boolean> =>
  path === null ||
  (await stat(path).then(
    () => true,
    (error: unknown) => {
      if (isGone(error)) {
        return false;
      }
      throw error;
    }
  ));

/**
 * The thread of the session whose app-server `held` is, among those it
 * holds: the one no other spawned. Asked on the connection the agent before
 * this one initialized, apart from any session that follows it.
 */
const heldThread = async (held: HeldProc): Promise<V2.Thread> => {
  const { client, procId } = held;
  const peer: CodexPeer = new CodexPeer((line) => client.write(procId, line), {
    // Its session's to hear and to answer.
    notification: () => undefined,
    request: () => undefined,
  });
  const ended = () => peer.close(new Error("Codex's app-server ended"));
  const stop = client.subscribe(procId, {
    line: (line) => peer.receive(line.data),
    exit: ended,
    gone: ended,
  });
  try {
    const loaded = await peer.request("thread/loaded/list", {});
    for (const threadId of loaded.data) {
      const { thread } = await peer.request("thread/read", { threadId });
      if (!thread.parentThreadId) {
        return thread;
      }
    }
  } finally {
    stop();
  }
  throw new Error("Codex's app-server holds no thread of this session");
};

/** Whether a turn of session `instanceId` runs in the app-server a keeper holds for it, as Codex says. */
export const codexTurnRunning = async (
  instanceId: string
): Promise<boolean> => {
  const held = await codexKeepers.holding(procIdFor("codex", instanceId));
  return held ? (await heldThread(held)).status.type === "active" : false;
};

/** A Codex session's app-server, taken back after an agent restart. */
export const adoptCodex = async (
  spec: SpawnPayload,
  ctx: HarnessContext,
  options: { afterSeq?: number; head: number; turnOpen: boolean }
): Promise<HarnessSession> => {
  const held = await codexKeepers.holding(procIdFor("codex", spec.instanceId));
  if (!held) {
    throw new Error(`Codex's app-server for ${spec.instanceId} is gone`);
  }
  const heldTo = await startedHeld(held.pid);
  const hook =
    heldTo &&
    new CodexHook(
      hookPlaceOf(spec, ctx, await startedEnvironment(held.pid)),
      heldTo
    );
  // First, so a call that waits on it goes on.
  await hook?.serve(ctx.instanceId);
  try {
    const [thread, movedFrom, mcp] = await Promise.all([
      heldThread(held),
      movedGateway(held.pid),
      StartedMcp.takenBack(() => fleetOf(spec, ctx), held.pid),
    ]);
    const session = new CodexSession(
      held.client,
      ctx,
      held,
      {
        accountId: spec.accountDir?.accountId,
        mode: codexModeOf(spec),
        model: spec.model,
      },
      mcp,
      hook,
      {
        head: options.head,
        heardTo: options.afterSeq ?? options.head,
        turnOpen: options.turnOpen,
        ...(movedFrom ? { movedFrom } : {}),
      }
    );
    await session.takeBack(thread);
    return session;
  } catch (error) {
    // The hub has the session taken back again, by a hook of its own.
    await hook?.close();
    throw error;
  }
};
