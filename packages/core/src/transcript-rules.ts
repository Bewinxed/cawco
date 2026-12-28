/**
 * What one neutral frame means for a transcript: the rows it adds, the tool
 * results it folds into calls already drawn, and how it moves a subagent's
 * branch. Moved here from the dashboard unchanged in substance —
 * the same rules, the same block kinds — so the hub builds every session's
 * blocks once and every client renders them.
 *
 * Pure by design: it returns what a frame means and the builder
 * (`transcript.ts`) applies it.
 */

import { quote } from "@cawco/providers/quote";
import { answersOf, dismissedOf, parseAskAnswered } from "./asks";
import { attachedFiles, withoutPictureLines } from "./attachments";
import { connectToldOf } from "./connect-ask";
import type { ContextLine } from "./context-filing";
import {
  ACCOUNT_MOVE,
  ARTIFACT_RESPONSES,
  CALL_REFUSED,
  CAWCO_NOTICE,
  CLI_OUTDATED,
  CONTEXT_LINE,
  CUSTODY_HELD,
  END_UNHEARD,
  FLEET_WATCH,
  FRESH_START,
  firstSentence,
  ITEM_CONCLUDED,
  isQuietNote,
  LIMIT_REACHED,
  MOVED_HERE,
  NOTICES_ENDED,
  PROJECT_NOTE,
  ROOM_HELD,
  SESSION_STOPPED,
} from "./harness";
import {
  ARTIFACT_ORIGIN,
  ASK_ORIGIN,
  ASK_TOLD_ORIGIN,
  CONTINUATION_ORIGIN,
} from "./harness/kinds";
import {
  isCutTag,
  parseArtifactNotice,
  parseDelegateAsk,
  parseDelegateWaitNotice,
  parseFleetWatchNudge,
  parseForkNotice,
  parseHandoffMarker,
  parseReportMarker,
  parseUndelivered,
  parseWorkflowNotice,
  parseWorkflowStep,
  withoutReminders,
} from "./injected";
import { invariant } from "./invariant";
import { isRecord } from "./is-record";
import { CAW_EVENT_NOTE, type ProjectNote } from "./project-conversation";
import { answerShare } from "./prompt-budget";
import { parseReference } from "./references";
import { parseRuleMarker } from "./rules";
import type {
  CompactionFailure,
  HarnessNote,
  NeutralAssistantMessage,
  NeutralMessage,
  NeutralOrigin,
  NeutralStatus,
  NeutralSystemMessage,
  NeutralToolUse,
  SendRecord,
  SessionMessage,
  SlashCommand,
  UserQuestionResult,
} from "./session-messages";
import {
  CALL_CHANGED,
  CONVERSATION_RESET,
  isHarnessBlock,
  MCP_NOT_CONNECTED,
  OWN_SETTINGS,
  REPEATED_FAILURE,
  REPEATED_FAILURE_LIMIT,
  wasInterrupted,
} from "./session-messages";
import { shortId } from "./short-id";
import { withoutSkillMarkers } from "./skill-words";
import { ContextLineSchema, ProjectNoteSchema } from "./stored-shapes";
import type {
  BlockMetadata,
  BlockType,
  ToolGlance,
  TranscriptBlock,
  TranscriptBranch,
} from "./transcript-types";
import { accountMoveWords } from "./words/account-lines";
import { connectRecordLine } from "./words/connect-lines";
import { contextWords } from "./words/context";
import { delegateWaitWords } from "./words/delegates";
import { FRESH_START_LINE } from "./words/harness-lines";
import { noticeLine, noticeWords } from "./words/notices";
import { triggerWords } from "./words/triggers";
import { unsentWords } from "./words/unsent";
import { workflowWords } from "./words/workflows";

type AssistantBlock = NeutralAssistantMessage["message"]["content"][number];

/** A block's fields before its kind and words are known. */
export type BlockBase = Omit<TranscriptBlock, "type" | "content">;

/** A tool result to fold into the `tool.use` block that opened it. */
export interface ToolResult {
  /** What cut the call mid-run, when CawCo did ({@link import("./turn-cuts").TurnCut}); `result` then says so. */
  cutBy?: string;
  /** Its call's ask was answered Deny ({@link BlockMetadata.toolDenied}). */
  denied?: true;
  images?: Array<{ mediaType: string; src: string }>;
  isError: boolean;
  /**
   * Reads as a background subagent's launch receipt ({@link subagentLaunch}).
   * It is one only when the call it answers started a subagent
   * ({@link spawnsSubagent}): a file that merely quotes the receipt's words
   * is an ordinary result.
   */
  launch?: boolean;
  /** The answer payload of an `AskUserQuestion`, normalised by the harness adapter. */
  questionResult?: UserQuestionResult;
  /** The stored record the result came in (its frame's uuid), when it has one: the call's `resultRecord`. */
  record?: string;
  result: string;
  structuredContent?: Record<string, unknown>;
  toolId: string;
}

/**
 * How one frame moves a subagent branch. Branches are keyed by the Task
 * `tool_use_id`, which is what forwarded subagent messages carry as their
 * `parent_tool_use_id`; the `task_*` system messages that report progress carry
 * a `task_id` instead, so a branch remembers both.
 */
export interface BranchEvent {
  description?: string;
  lastToolName?: string;
  /** Requested alias from the spawn input, or the wire id an assistant frame answered with. */
  model?: string;
  result?: string;
  status?: TranscriptBranch["status"];
  subagentType?: string;
  /** `agentProgressSummaries`' present-tense line, when enabled. */
  summary?: string;
  taskId?: string;
  toolUseId?: string;
}

export interface FrameMapping {
  /**
   * The subagent branch `blocks` and `toolResults` belong to. Absent means the
   * main transcript.
   */
  agentId?: string;
  /**
   * Which kind of content block the main loop just opened, from the partials —
   * the only evidence there is of what the model is doing *while* it does it.
   * A `thinking` start covers the redacted variant too: it streams no deltas,
   * and a block whose reasoning is withheld is still a block being reasoned in.
   */
  blockStart?: "thinking" | "text" | "tool";
  /** The open block closed. */
  blockStop?: boolean;
  /** Appended to the transcript, in order. */
  blocks: TranscriptBlock[];
  /** A subagent branch's lifecycle, moved by this frame. */
  branch?: BranchEvent;
  /** A call already drawn, as a hook changed it ({@link callSaidAgain}). */
  changedCall?: NeutralToolUse;
  /** The streaming buffer has been superseded by a final message. */
  clearsStream: boolean;
  /**
   * The whole `/` menu again, pushed when what is on disk changed mid-session.
   * The SDK sends the full list, so it replaces the cache rather than adding to
   * it — a skill that was deleted has to leave the menu too.
   */
  commands?: SlashCommand[];
  /** How a compaction ended, on the `status` frame that closes it; a failure typed in `failure`. */
  compaction?: {
    result: "success" | "failed";
    error?: string;
    failure?: CompactionFailure;
  };
  /**
   * The cumulative cost a `result` frame reported, in dollars. Carried on every
   * result regardless of subtype, because only error results push a transcript
   * line and the session needs the number from a successful turn too.
   */
  cost?: number;
  /** The tool that just went in flight on the main loop. */
  currentTool?: ToolGlance;
  /** Text to append to the streaming buffer. */
  delta: string;
  /** The turn is over — the session is idle again. */
  endsTurn: boolean;
  /**
   * The turn the `result` frame closes answered with an error, whatever its
   * subtype claims. The SDK's own flag — not a reading of what was said.
   */
  failedTurn?: boolean;
  /** The subagents this message's calls start, one per call: a message can start several at once. */
  spawns: BranchEvent[];
  /**
   * What the session says it is doing right now: `compacting` while it rewrites
   * its own context, `requesting` while it waits on the model, `null` when it
   * has stopped saying. The only live word on a compaction — `compact_boundary`
   * arrives once the work is already done.
   */
  status?: NeutralStatus;
  /**
   * The SDK signing the open thinking block — its own word that the reasoning
   * is wrapping up, rather than a guess made from how long it has been going.
   */
  thinkingClosing?: boolean;
  /** Reasoning the open thinking block just streamed. */
  thinkingDelta?: string;
  toolResults: ToolResult[];
  /**
   * A tool call the model has started writing, before any frame carries its
   * input. The glance is empty on purpose: the arguments are still arriving a
   * token at a time, and the full assistant frame supersedes this with the real
   * one.
   */
  toolStarting?: ToolGlance;
}

/** `task_updated`'s wire statuses, in the vocabulary the branch card renders. */
const TASK_STATUS: Record<string, TranscriptBranch["status"]> = {
  pending: "starting",
  running: "running",
  paused: "running",
  completed: "complete",
  failed: "error",
  killed: "error",
};

/**
 * Message types (and `system` subtypes) with no transcript meaning. Rendering a
 * line for each one buries the conversation; everything outside this set still
 * degrades to a generic system line rather than disappearing silently.
 */
const QUIET = new Set([
  "tool_progress",
  "control_request_progress",
  "thinking_tokens",
  "session_state_changed",
  "background_tasks_changed",
  "files_persisted",
  "rate_limit_event",
  // MCP server auth plumbing — the MCP status panel shows failures.
  "auth_status",
]);

/**
 * Get a brief description/glance for a tool based on its input: the most
 * relevant parameter for quick identification.
 */
export function getToolGlance(
  input: Record<string, unknown> | undefined
): string {
  if (!input) {
    return "";
  }
  // File operations - show path (last 2 segments)
  if (input.file_path) {
    // @limit external: POSIX path form: the last two segments are the file's folder and its name
    return String(input.file_path).split("/").slice(-2).join("/");
  }
  if (input.path) {
    // @limit external: POSIX path form: the last two segments are the file's folder and its name
    return String(input.path).split("/").slice(-2).join("/");
  }
  // Bash - show command preview
  if (input.command) {
    const cmd = String(input.command);
    return quote(cmd);
  }
  // Search - show pattern
  if (input.pattern) {
    return `/${input.pattern}/`;
  }
  // Glob
  if (input.glob) {
    return String(input.glob);
  }
  // Task/Agent and other described calls — the only readable part of the input
  if (input.description) {
    return String(input.description);
  }
  return "";
}

/**
 * `model_fallback`: Claude Code took a model id it could not honour — every id
 * is accepted, and only the turn that follows says so — and names the one that
 * answered instead. The SDK does not type this message, so it is recognised by
 * its shape rather than by narrowing a union it is not in.
 */
const modelFallback = (
  frame: NeutralSystemMessage
): { content: string; model: string } | null => {
  if (frame.subtype !== "model_fallback") {
    return null;
  }
  if (
    typeof frame.content !== "string" ||
    typeof frame.fallback_model !== "string"
  ) {
    return null;
  }
  return { content: frame.content, model: frame.fallback_model };
};

/** A `status` frame's own word, as the session's state names it; none for any other. */
const neutralStatusOf = (
  status: string | null | undefined
): NeutralStatus | undefined =>
  status === "compacting" || status === "requesting" || status === null
    ? status
    : undefined;

/**
 * What a partial says about the phase of the turn, beyond the text delta that
 * `NeutralStreamMessage` names — which is the whole of what the tail knows
 * about a session that is reasoning rather than writing.
 *
 * The evidence is already on the wire: the harness forwards its own frame whole
 * (`toNeutral`, packages/agent), so a block boundary and a thinking delta are
 * both there — the neutral type simply does not list them yet. So they are read
 * by shape rather than by narrowing a union they are not in, the way
 * `model_fallback` is above. The names are the SDK's own, checked against
 * 0.3.220's `BetaRawMessageStreamEvent`: a start event carries `content_block`
 * (not `block`), and the deltas are `thinking_delta` and `signature_delta`.
 *
 * `agentId` is the Task call a subagent's partials arrive under. A branch card
 * carries its own status, so the phase reported here is the main loop's alone.
 */
function streamPhase(
  event: { type: string; content_block?: unknown; delta?: unknown },
  agentId?: string
): Partial<FrameMapping> | null {
  if (agentId) {
    return null;
  }
  if (event.type === "content_block_stop") {
    return { blockStop: true };
  }

  if (event.type === "content_block_start") {
    const block = event.content_block;
    if (!isRecord(block)) {
      return null;
    }
    // Redacted reasoning streams no deltas at all, and is still reasoning.
    if (block.type === "thinking" || block.type === "redacted_thinking") {
      return { blockStart: "thinking" };
    }
    if (block.type === "text") {
      return { blockStart: "text" };
    }
    if (
      block.type === "tool_use" &&
      typeof block.id === "string" &&
      typeof block.name === "string"
    ) {
      return {
        blockStart: "tool",
        toolStarting: { toolId: block.id, name: block.name, glance: "" },
      };
    }
    return null;
  }

  if (event.type !== "content_block_delta") {
    return null;
  }
  const { delta } = event;
  if (!isRecord(delta)) {
    return null;
  }
  if (delta.type === "thinking_delta" && typeof delta.thinking === "string") {
    return { thinkingDelta: delta.thinking };
  }
  if (delta.type === "signature_delta") {
    return { thinkingClosing: true };
  }
  return null;
}

/** The fleet tools whose calls are shown as hand-offs rather than tool cards. */
const HANDOFF_TOOLS: Record<string, "handoff" | "start" | "delegate"> = {
  mcp__cawco__handoff: "handoff",
  mcp__cawco__start_session: "start",
  mcp__cawco__delegate: "delegate",
  // OpenCode uses a single underscore between the MCP server and tool names.
  cawco_handoff: "handoff",
  cawco_start_session: "start",
  cawco_delegate: "delegate",
  // pi registers the same tools under bare names (no MCP namespace).
  handoff: "handoff",
  start_session: "start",
  delegate: "delegate",
};

const empty = (): FrameMapping => ({
  blocks: [],
  spawns: [],
  toolResults: [],
  delta: "",
  clearsStream: false,
  endsTurn: false,
});

/** A frame's own uuid: what its blocks are named by. */
export const uuidOf = (sdk: NeutralMessage): string | undefined =>
  "uuid" in sdk ? sdk.uuid : undefined;

/** An ISO time, or nothing when the text is no time at all. */
const isoOf = (text: string | undefined): string | undefined => {
  if (!text) {
    return undefined;
  }
  const at = new Date(text);
  return Number.isNaN(at.getTime()) ? undefined : at.toISOString();
};

/**
 * When the harness stored the record a frame is, as the frame carries it —
 * the one clock its row shows, live and after a reload alike. A frame the
 * harness stores nothing for carries none, and its rows show none.
 */
const storedTime = (sdk: NeutralMessage): { timestamp?: string } => {
  const at =
    "timestamp" in sdk && typeof sdk.timestamp === "string"
      ? isoOf(sdk.timestamp)
      : undefined;
  return at ? { timestamp: at } : {};
};

const parentOf = (sdk: NeutralMessage): string | undefined =>
  "parent_tool_use_id" in sdk
    ? (sdk.parent_tool_use_id ?? undefined)
    : undefined;

/** Tool results arrive as text blocks far more often than as a plain string. */
function resultText(content: unknown): string {
  if (typeof content === "string") {
    return content;
  }
  if (Array.isArray(content)) {
    return content
      .map((block: unknown) =>
        typeof block === "object" && block !== null && "text" in block
          ? String(block.text)
          : ""
      )
      .filter(Boolean)
      .join("\n");
  }
  return content === undefined || content === null
    ? ""
    : JSON.stringify(content);
}

function resultParts(content: unknown): {
  text: string;
  images?: ToolResult["images"];
} {
  const images: NonNullable<ToolResult["images"]> = [];
  if (Array.isArray(content)) {
    for (const block of content) {
      // The hub hands images over as references to its media store; the
      // bytes are fetched when the picture is shown, not with the transcript.
      if (block.type === "image" && block.source.type === "url") {
        images.push({
          mediaType: block.source.media_type,
          src: block.source.url,
        });
      }
    }
  }
  return { text: resultText(content), ...(images.length ? { images } : {}) };
}

/** What a call runs with, and what a hook changed of it. */
const calledWith = ({
  changed,
  input,
}: NeutralToolUse): Pick<BlockMetadata, "toolChanged" | "toolInput"> => ({
  toolInput: isRecord(input) ? input : undefined,
  toolChanged:
    changed && isRecord(changed.from)
      ? { ...(changed.by ? { by: changed.by } : {}), from: changed.from }
      : undefined,
});

/** `held`, a call's row, drawn from the call as it is said again ({@link CALL_CHANGED}), with what has come of it since it was made. */
export const callSaidAgain = (
  held: TranscriptBlock,
  call: NeutralToolUse
): TranscriptBlock => {
  const drawn = blockOf(call, held);
  return drawn
    ? {
        ...drawn,
        metadata: {
          ...held.metadata,
          ...drawn.metadata,
          toolStatus: held.metadata?.toolStatus,
        },
      }
    : held;
};

function blockOf(
  block: AssistantBlock,
  base: BlockBase
): TranscriptBlock | null {
  // A block of a kind no reader draws (a server tool's, a compaction's) is
  // no row.
  if (isHarnessBlock(block)) {
    return null;
  }
  switch (block.type) {
    case "text":
      return { ...base, type: "assistant", content: block.text };
    case "thinking":
      // Signature-only blocks carry no reasoning to show.
      if (!block.thinking) {
        return null;
      }
      return {
        ...base,
        type: "thinking",
        content: block.thinking,
        metadata: {
          thinking: block.thinking,
          thinkingSignature: block.signature,
        },
      };
    case "redacted_thinking":
      return {
        ...base,
        type: "thinking",
        content: "",
        metadata: { isRedactedThinking: true },
      };
    case "tool_use": {
      // A hand-off is not a tool call to read like the others: it is this
      // session addressing another one, and the sender needs to see that it
      // left. Recognised by the tool's name — structured, not by its text.
      const handoff = HANDOFF_TOOLS[block.name];
      if (handoff) {
        const input = isRecord(block.input) ? block.input : {};
        return {
          ...base,
          type: "tool.handoff",
          content: String(input.target ?? input.cwd ?? ""),
          toolCallId: block.id,
          metadata: {
            toolId: block.id,
            toolName: block.name,
            ...calledWith(block),
            toolStatus: "pending",
            handoffKind: handoff,
            handoffBrief: String(input.prompt ?? input.message ?? ""),
          },
        };
      }
      const spawn = subagentSpawn(block.input);
      return {
        ...base,
        type: "tool.use",
        content: block.name,
        toolCallId: block.id,
        metadata: {
          toolId: block.id,
          toolName: block.name,
          ...calledWith(block),
          toolStatus: "pending",
          subagentType: spawn?.subagentType,
          subagentDescription: spawn?.description,
          subagentModel: spawn?.model,
        },
      };
    }
    default:
      return null;
  }
}

/**
 * A tool call that spawns a subagent, recognised by its input rather than by the
 * tool's name — the same call is the Task tool and the Agent tool depending on
 * the session's tool set.
 */
function subagentSpawn(
  input: unknown
): { subagentType: string; description?: string; model?: string } | null {
  if (!isRecord(input)) {
    return null;
  }
  const { subagent_type: type, description, model } = input;
  if (typeof type !== "string") {
    return null;
  }
  return {
    subagentType: type,
    description: typeof description === "string" ? description : undefined,
    model: typeof model === "string" ? model : undefined,
  };
}

/**
 * An async subagent launch's `tool_result`: the SDK's own bookkeeping for a Task
 * it started in the background — an agentId, an output file, and a paragraph
 * telling the model not to quote either. It answers the Task call without being
 * the subagent's report, so folding it the ordinary way made the metadata the
 * branch's `result`, which the card then printed word for word. Recognised the
 * way {@link systemNote} recognises local-command scaffolding: by the opening
 * the SDK writes, or by the id/file pair a re-worded launch still carries.
 */
function subagentLaunch(result: string): boolean {
  const head = result.trimStart();
  if (head.startsWith("Async agent launched")) {
    return true;
  }
  if (head.startsWith("(This tool result is internal metadata")) {
    return true;
  }
  return result.includes("agentId:") && result.includes("output_file:");
}

/**
 * opencode's `task` result as its model reads it: the subagent's answer
 * inside a tag naming the session it ran in. Matched whole, so a result that
 * only mentions the tag is left as written.
 */
const TASK_RESULT =
  /^\s*<task id="[^"]*" state="[^"]*">\s*<task_result>\n?([\s\S]*?)\n?<\/task_result>\s*<\/task>\s*$/u;

/** A subagent's answer, out of the wrapper its harness hands the model. */
const subagentAnswer = (text: string): string =>
  TASK_RESULT.exec(text)?.[1] ?? text;

/** The calls that start a subagent: Claude's `Task` and `Agent`, opencode's `task`. */
const SUBAGENT_CALLS = new Set(["Task", "Agent", "task"]);

/**
 * Whether the call `toolId` in `blocks` started a subagent: one of the calls
 * that do, or any call whose input names the subagent's type. A launch
 * receipt answering it is not a report: the branch moves to running and the
 * receipt reaches no `result`, block or card.
 */
export function spawnsSubagent(
  blocks: TranscriptBlock[],
  toolId: string
): boolean {
  const call = blocks.findLast(
    (block) =>
      (block.type === "tool.use" || block.type === "tool.handoff") &&
      block.metadata?.toolId === toolId
  );
  const input = call?.metadata?.toolInput;
  return (
    SUBAGENT_CALLS.has(call?.metadata?.toolName ?? "") ||
    (isRecord(input) && typeof input.subagent_type === "string")
  );
}

/** What a task line says happened: it ended well, it ended badly, or it reported. */
const taskVerb = (status: string | null | undefined): string => {
  if (!status) {
    return "task update";
  }
  return status === "completed" ? "task done" : "task failed";
};

/** A project note as its hub line carries it (JSON); null for text that is none. */
function projectNoteOf(content: string): ProjectNote | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(content);
  } catch {
    return null;
  }
  const note = ProjectNoteSchema.safeParse(parsed);
  return note.success ? note.data : null;
}

/** A context line as its hub line carries it (JSON); null for text that is none. */
export function contextLineOf(content: string): ContextLine | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(content);
  } catch {
    return null;
  }
  const line = ContextLineSchema.safeParse(parsed);
  return line.success ? line.data : null;
}

/** What a project note's line carries: its title. */
function noteMetadata(note: ProjectNote): BlockMetadata {
  return { noteTitle: note.title, noteKind: CAW_EVENT_NOTE };
}

function systemLine(
  base: BlockBase,
  type: BlockType,
  content: string,
  metadata?: BlockMetadata
): TranscriptBlock {
  return { ...base, type, content, metadata };
}

/**
 * The generic line for a frame no case names, keyed by what it says it is (its
 * `type`, its `system` subtype, or a raw frame's inner type). The one place
 * {@link QUIET} is read, so a quiet kind stays quiet however it arrives — typed
 * live, or stored as `raw` by a daemon whose normalizer predated it.
 */
function unnamedLine(
  mapping: FrameMapping,
  kind: string,
  line: () => TranscriptBlock
): void {
  if (!QUIET.has(kind)) {
    mapping.blocks.push(line());
  }
}

/** A task summary folded into the ~200-char line metadata. */
const TASK_SUMMARY_LIMIT = answerShare(200);
function truncateSummary(summary: string | undefined): string {
  if (!summary) {
    return "";
  }
  return summary.length > TASK_SUMMARY_LIMIT
    ? `${summary.slice(0, TASK_SUMMARY_LIMIT)}…`
    : summary;
}

/**
 * What one neutral frame does to a transcript. `fallbackId` names the blocks
 * of a frame that carries no uuid of its own: the stored entry's uuid on a
 * history read, a hash of the frame live — so the same frame is the same
 * block wherever it is read.
 */
// biome-ignore lint/complexity/noExcessiveCognitiveComplexity: one switch over every SDK message subtype, each case self-contained
export function mapFrame(
  instanceId: string,
  sdk: NeutralMessage,
  fallbackId: () => string
): FrameMapping {
  const mapping = empty();
  const uuid = uuidOf(sdk);
  // `forwardSubagentText` forwards a subagent's own turns with their
  // `parent_tool_use_id` set to the Task call that spawned them, so this is the
  // attribution the tree is built from — not `parent_agent_id`, which only ever
  // names a *grandparent* and is always null at the SDK's depth cap of 1.
  const agentId = parentOf(sdk);
  mapping.agentId = agentId;
  // Partials never draw a row, and are the one frame kind there is a lot of.
  if (sdk.type === "stream_event") {
    const { event } = sdk;
    if (
      event.type === "content_block_delta" &&
      event.delta.type === "text_delta"
    ) {
      mapping.delta = event.delta.text;
    } else if (event.type === "message_stop") {
      mapping.clearsStream = true;
    }
    const phase = streamPhase(event, agentId);
    if (phase) {
      Object.assign(mapping, phase);
    }
    return mapping;
  }
  const base: BlockBase = {
    id: uuid ?? fallbackId(),
    instanceId,
    ...storedTime(sdk),
    ...(uuid ? { sdkUuid: uuid } : {}),
    ...(agentId ? { parentToolUseId: agentId } : {}),
  };

  // Read apart from the switch: a type the union does not name reaches its
  // default, where the union says no message is left.
  const type: string = sdk.type;
  switch (sdk.type) {
    case "assistant": {
      // An error the harness wrote in the model's place, which failed the
      // sends it answered: their rows carry its words (`failedSends`).
      if (sdk.failedSends?.length) {
        mapping.clearsStream = true;
        break;
      }
      // A compaction's summary in the assistant's role (opencode): the note,
      // under the message's own id, as a stored read draws it.
      if (sdk.compactSummary) {
        const brief = transcriptUserText(sdk.message);
        if (brief) {
          mapping.blocks.push(compactSummaryNote(brief, base));
        }
        mapping.clearsStream = true;
        break;
      }
      sdk.message.content.forEach((block, index) => {
        const made = blockOf(block, {
          ...base,
          id: `${base.id}:${(sdk.contentOffset ?? 0) + index}`,
        });
        if (made) {
          mapping.blocks.push(made);
        }
        if (block.type !== "tool_use" || agentId) {
          return;
        }
        mapping.currentTool = {
          toolId: block.id,
          name: block.name,
          glance: getToolGlance(
            isRecord(block.input) ? block.input : undefined
          ),
        };
        const spawn = subagentSpawn(block.input);
        if (spawn) {
          mapping.spawns.push({
            toolUseId: block.id,
            ...spawn,
            status: "starting",
          });
        }
      });
      // The forwarded frame names the model that actually answered — ground truth
      // over whatever alias the spawn input asked for.
      if (agentId && typeof sdk.message.model === "string") {
        mapping.branch = { toolUseId: agentId, model: sdk.message.model };
      }
      // The final message supersedes whatever the partials painted.
      mapping.clearsStream = true;
      break;
    }

    case "user": {
      const { content } = sdk.message;
      const text = transcriptUserText(sdk.message);
      // A compaction's summary the harness reported in the user's role (pi).
      if (sdk.compactSummary && text) {
        mapping.blocks.push(compactSummaryNote(text, base));
        break;
      }
      // A message sent to the session is not a frame at all: it is its
      // record's (`send` frames). The harness speaking in the user's role: its
      // line for a turn cut short, a subagent's prompt, or its own notice.
      // Anything else of the main loop's is not a row.
      if (!agentId && interruptLine(text)) {
        mapping.blocks.push({
          ...base,
          type: "ui.interrupted",
          content: "Interrupted",
          metadata: { noteTitle: "Interrupted" },
        });
      } else if (
        text &&
        (agentId || harnessNoteOf(sdk.message) || systemNote(text))
      ) {
        mapping.blocks.push({
          ...base,
          ...userBody(
            text,
            transcriptUserImages(sdk.message),
            harnessNoteOf(sdk.message)
          ),
        });
      }
      if (typeof content === "string") {
        break;
      }
      for (const block of content) {
        if (block.type !== "tool_result") {
          continue;
        }
        const { text: resultBody, images } = resultParts(block.content);
        mapping.toolResults.push({
          toolId: block.tool_use_id,
          ...(uuid ? { record: uuid } : {}),
          result: subagentAnswer(resultBody),
          ...(subagentLaunch(resultBody) ? { launch: true } : {}),
          ...(images ? { images } : {}),
          isError: block.is_error === true,
          structuredContent: block.structuredContent,
          questionResult: block.questionResult,
        });
      }
      break;
    }

    case "result": {
      mapping.clearsStream = true;
      mapping.endsTurn = true;
      // `subtype` is how the *run* ended; `is_error` is whether the turn did.
      // They disagree: a machine with no credentials answers "Not logged in"
      // and closes with `subtype: 'success', is_error: true` — measured on a
      // real one. Reading only the subtype makes that a normal turn, which is
      // what left the failure to be recognised by its prose.
      mapping.failedTurn = sdk.is_error === true;
      // Cost rides every result, not just the error line — a successful turn
      // is the common one, and it reports cost too. `total_cost_usd` is
      // cumulative, so the session overwrites rather than accumulates.
      mapping.cost = sdk.total_cost_usd;
      // A turn an interrupt cut, however its harness ended it: Codex's and
      // Antigravity's close as a success, OpenCode's as `aborted`.
      if (wasInterrupted(sdk) && !sdk.failedSends?.length) {
        mapping.blocks.push(
          systemLine(base, "ui.interrupted", "Interrupted", {
            noteTitle: "Interrupted",
            totalCost: sdk.total_cost_usd,
            numTurns: sdk.num_turns,
          })
        );
        break;
      }
      // An error that failed the sends it closed on is said on their rows,
      // which carry it live and after a reload alike (`failedSends`).
      if (sdk.subtype === "success" || sdk.failedSends?.length) {
        break;
      }
      mapping.blocks.push(
        systemLine(base, "result.error", sdk.subtype.replace(/_/gu, " "), {
          resultSubtype: sdk.subtype,
          resultErrors: "errors" in sdk ? sdk.errors : undefined,
          totalCost: sdk.total_cost_usd,
          numTurns: sdk.num_turns,
        })
      );
      break;
    }

    case "system": {
      const fallback = modelFallback(sdk);
      if (fallback) {
        mapping.blocks.push(
          systemLine(base, "system.model_fallback", fallback.content, {
            subtype: "model_fallback",
            model: fallback.model,
          })
        );
        break;
      }
      switch (sdk.subtype) {
        case "init":
          mapping.blocks.push(
            systemLine(base, "system.init", `Session started on ${sdk.model}`, {
              subtype: "init",
              model: sdk.model,
              permissionMode: sdk.permissionMode,
              cwd: sdk.cwd,
              sessionId: sdk.session_id,
              // Re-listed every turn, and the only source of which of them are
              // skills — `supportedCommands` describes the commands but does
              // not say where any of them came from.
              slashCommands: sdk.slash_commands,
              skills: sdk.skills,
              // The `/` palette's servers and tools. Claude lists both on
              // every `init`; a harness that lists no tools announces neither.
              tooling: sdk.tools
                ? {
                    servers: (sdk.mcp_servers ?? []).map(
                      ({ name, status }) => ({ name, status })
                    ),
                    tools: sdk.tools,
                  }
                : undefined,
            })
          );
          break;
        case "commands_changed":
          mapping.commands = sdk.commands;
          break;
        case CALL_CHANGED: {
          mapping.changedCall = sdk.call;
          const spawn = subagentSpawn(sdk.call?.input);
          if (sdk.call && spawn) {
            mapping.spawns.push({ toolUseId: sdk.call.id, ...spawn });
          }
          break;
        }
        // The conversation discarded and a new one begun (`/clear`): no row,
        // as a re-read of the session has none (core `CONVERSATION_RESET`).
        case CONVERSATION_RESET:
          break;
        case "status":
          mapping.status = neutralStatusOf(sdk.status);
          if (sdk.compact_result) {
            mapping.compaction = {
              result: sdk.compact_result,
              error: sdk.compact_error,
              ...(sdk.compact_failure ? { failure: sdk.compact_failure } : {}),
            };
          }
          break;
        case "task_started":
          // `subagent_type` is what separates a real Task/Agent subagent's frames
          // from a plain tool task's: the SDK sets it only for the former
          // (measured 0.3.220 — `local_bash` carries none, `local_agent` carries
          // 'general-purpose'). A plain command's `task_started` must not mint a
          // branch: its `tool.use`/`tool.result` pair already renders the call.
          if (sdk.subagent_type) {
            mapping.branch = {
              toolUseId: sdk.tool_use_id,
              taskId: sdk.task_id,
              subagentType: sdk.subagent_type,
              description: sdk.description,
              status: "running",
            };
          }
          break;
        case "task_progress":
          if (sdk.subagent_type) {
            mapping.branch = {
              toolUseId: sdk.tool_use_id,
              taskId: sdk.task_id,
              subagentType: sdk.subagent_type,
              description: sdk.description,
              status: "running",
              summary: sdk.summary,
              lastToolName: sdk.last_tool_name,
            };
          }
          break;
        case "task_notification": {
          const done = sdk.status === "completed";
          // `task_notification` carries no `subagent_type` at all, so a plain
          // tool task and a real subagent look identical here — only a branch
          // that already exists tells them apart, which is `applyBranchEvent`'s
          // call. The line is ALWAYS emitted here and dropped by
          // `suppressesTaskLine` when a real subagent's branch owns it: for a
          // background Bash this line is the only place its completion shows.
          //
          // The notification that ends a task carries its status, and is keyed
          // by the task: the live frame and the stored copy a reload reads
          // back carry different uuids, and the line has to be the same row
          // either way. A watcher's event (a Monitor's) carries no status and
          // comes any number of times per task; it is stored only, so its
          // record's own uuid names it.
          mapping.blocks.push(
            systemLine(
              sdk.status ? { ...base, id: `task:${sdk.task_id}` } : base,
              "system.task",
              taskVerb(sdk.status),
              { result: truncateSummary(sdk.summary) }
            )
          );
          if (sdk.status) {
            mapping.branch = {
              toolUseId: sdk.tool_use_id,
              taskId: sdk.task_id,
              status: done ? "complete" : "error",
              summary: sdk.summary,
              result: sdk.result ?? sdk.summary,
            };
          }
          break;
        }
        case "task_updated": {
          const { patch } = sdk;
          mapping.branch = {
            taskId: sdk.task_id,
            description: patch?.description,
            status: patch?.status ? TASK_STATUS[patch.status] : undefined,
            summary: patch?.error,
          };
          break;
        }
        case "compact_boundary":
          mapping.blocks.push(
            systemLine(base, "system.compact_boundary", "Compacted", {
              subtype: "compact_boundary",
              preTokens: sdk.compact_metadata?.pre_tokens,
              trigger: sdk.compact_metadata?.trigger,
              compactResult: sdk.compact_metadata?.result,
              compactError: sdk.compact_metadata?.error,
              compactFailure: sdk.compact_metadata?.failure,
            })
          );
          break;
        // The hub's line where the session's account reached its limit: it
        // moved, waited for the reset, or went on from a summary.
        case ACCOUNT_MOVE:
          if (sdk.move) {
            mapping.blocks.push(
              systemLine(
                base,
                "system.account_move",
                accountMoveWords(
                  sdk.move,
                  sdk.timestamp ? Date.parse(sdk.timestamp) : 0
                ).line,
                { subtype: ACCOUNT_MOVE, accountMove: sdk.move }
              )
            );
          }
          break;
        // The hub's line where the session's process is still held by its
        // harness's server and CawCo did not take it back: titled by the
        // reason's first sentence, so it reads without opening.
        case CUSTODY_HELD: {
          const [title, rest] = firstSentence(sdk.content ?? "");
          mapping.blocks.push(
            systemLine(base, "ui.system_note", rest, {
              subtype: CUSTODY_HELD,
              noteKind: "Held",
              noteTitle: title,
            })
          );
          break;
        }
        // A limit the session's keeper held it to: titled by what happened,
        // the rest under it (core `limitSentence`).
        case LIMIT_REACHED: {
          const [title, rest] = firstSentence(sdk.content ?? "");
          mapping.blocks.push(
            systemLine(base, "ui.system_note", rest, {
              subtype: LIMIT_REACHED,
              noteKind: "Limit",
              noteTitle: title,
            })
          );
          break;
        }
        // Its turn's end that nobody heard (core `END_UNHEARD`).
        case END_UNHEARD: {
          const [title, rest] = firstSentence(sdk.content ?? "");
          mapping.blocks.push(
            systemLine(base, "ui.system_note", rest, {
              subtype: END_UNHEARD,
              noteKind: "Restart",
              noteTitle: title,
            })
          );
          break;
        }
        // Its start waits for its machine's memory: titled by what happens,
        // the machine's readings under it (core `ROOM_HELD`).
        case ROOM_HELD: {
          const [title, rest] = firstSentence(sdk.content ?? "");
          mapping.blocks.push(
            systemLine(base, "ui.system_note", rest, {
              subtype: ROOM_HELD,
              noteKind: "Waiting",
              noteTitle: title,
            })
          );
          break;
        }
        // Its process runs a Claude Code other than its machine's: titled by
        // the two versions, when it sleeps and what it wakes on under it
        // (core `CLI_OUTDATED`).
        case CLI_OUTDATED: {
          const [title, rest] = firstSentence(sdk.content ?? "");
          mapping.blocks.push(
            systemLine(base, "ui.system_note", rest, {
              subtype: CLI_OUTDATED,
              noteKind: "Claude Code",
              noteTitle: title,
            })
          );
          break;
        }
        // A project note (hub caw.ts `noteOwnAct`): its title, its body under it,
        // and what its event offers to act on.
        case PROJECT_NOTE: {
          const note = projectNoteOf(sdk.content ?? "");
          if (note) {
            mapping.blocks.push(
              systemLine(base, "ui.system_note", note.body ?? "", {
                ...noteMetadata(note),
                subtype: PROJECT_NOTE,
              })
            );
          }
          break;
        }
        // The hub's line about the session's context (core
        // context-filing.ts): titled by what happened, its detail under it.
        case CONTEXT_LINE: {
          const line = contextLineOf(sdk.content ?? "");
          if (line) {
            const said = contextWords.line(line);
            mapping.blocks.push(
              systemLine(base, "ui.system_note", said.detail, {
                subtype: CONTEXT_LINE,
                noteKind: contextWords.noteKind,
                noteTitle: said.title,
              })
            );
          }
          break;
        }
        // The hub's line for what fleet watch did about a session: titled by
        // its signals and what was done, the triage's reason under it.
        case FLEET_WATCH: {
          const [line = "", ...reason] = (sdk.content ?? "").split("\n");
          mapping.blocks.push(
            systemLine(base, "ui.system_note", reason.join("\n").trim(), {
              subtype: FLEET_WATCH,
              noteKind: "Fleet watch",
              noteTitle: line,
            })
          );
          break;
        }
        // The hub's line for the notices owed to the session that ended
        // undelivered in one look: the line alone, how many and why.
        case NOTICES_ENDED:
          mapping.blocks.push(
            systemLine(base, "ui.system_note", "", {
              subtype: NOTICES_ENDED,
              noteKind: unsentWords.noteKind,
              noteTitle: sdk.content ?? "",
            })
          );
          break;
        // What a session the hub started on a project's thing concluded, its
        // last line: its item's headline, titled, with the done glyph.
        case ITEM_CONCLUDED:
          mapping.blocks.push(
            systemLine(base, "ui.system_note", "", {
              subtype: ITEM_CONCLUDED,
              noteKind: triggerWords.concludedKind,
              noteTitle: sdk.content ?? "",
            })
          );
          break;
        // The hub's line that opens a session started where its project was
        // moved to for it: what moved, titled, and what stayed under it.
        case MOVED_HERE: {
          const [moved = "", stayed = ""] = (sdk.content ?? "").split("\n");
          mapping.blocks.push(
            systemLine(base, "ui.system_note", stayed, {
              subtype: MOVED_HERE,
              noteKind: "Moved",
              noteTitle: moved,
            })
          );
          break;
        }
        // The hub's line where the session started again fresh: its first
        // start read a message and ended before its conversation was saved.
        case FRESH_START:
          mapping.blocks.push(
            systemLine(base, "ui.system_note", FRESH_START_LINE, {
              subtype: FRESH_START,
              noteKind: "Started again",
              noteTitle: FRESH_START_LINE,
            })
          );
          break;
        // A session-start hook that failed: the one hook frame a transcript
        // draws, live and read back alike (its output when it works is startup
        // noise the harness never stores). What it said is behind the line.
        case "hook_response":
          mapping.blocks.push(
            systemLine(
              base,
              "ui.system_note",
              (sdk.stderr || sdk.stdout || "").trim(),
              {
                noteKind: "Hook failed",
                noteTitle: `${sdk.hook_name} hook failed (exit ${sdk.exit_code})`,
                hookName: sdk.hook_name,
                exitCode: sdk.exit_code,
              }
            )
          );
          break;
        // An MCP server that did not connect when the session started: the
        // session runs without its tools, titled by the server, its error
        // behind the line (core `MCP_NOT_CONNECTED`).
        case MCP_NOT_CONNECTED:
          mapping.blocks.push(
            systemLine(base, "ui.system_note", sdk.content ?? "", {
              subtype: MCP_NOT_CONNECTED,
              noteKind: "MCP server",
              noteTitle: `${sdk.mcp_server} didn't connect`,
            })
          );
          break;
        // A session under its harness's own settings: its one line
        // (core `OWN_SETTINGS`).
        case OWN_SETTINGS:
          mapping.blocks.push(
            systemLine(base, "ui.system_note", sdk.content ?? "", {
              subtype: OWN_SETTINGS,
            })
          );
          break;
        // The agent stopped a session failing the same way again and again
        // with nobody sending: a failure card, titled by the stop, with the
        // failure's own words under it.
        // CawCo stopped the session's process: titled by what happened, why
        // and what starts it again under it (core `SESSION_STOPPED`).
        case SESSION_STOPPED: {
          const [title, rest] = firstSentence(sdk.content ?? "");
          mapping.blocks.push(
            systemLine(base, "ui.error", rest, {
              subtype: SESSION_STOPPED,
              errorTitle: title,
            })
          );
          break;
        }
        case REPEATED_FAILURE:
          mapping.blocks.push(
            systemLine(base, "ui.error", sdk.content ?? "", {
              subtype: REPEATED_FAILURE,
              errorTitle: `Stopped after the same failure ${REPEATED_FAILURE_LIMIT} times in a row`,
            })
          );
          break;
        // A call the harness refused with nobody asked: titled by that, with
        // the call, why, and how to allow it under it (core `CALL_REFUSED`).
        case CALL_REFUSED: {
          const [title, rest] = firstSentence(sdk.content ?? "");
          mapping.blocks.push(
            systemLine(base, "ui.error", rest, {
              subtype: CALL_REFUSED,
              errorTitle: title,
            })
          );
          break;
        }
        default:
          // A subtype this switch does not name still says what it came to
          // say: harnesses put their own words in `content` (a provider's
          // retry notice, a quota message), and losing them here is how a
          // real error once hid behind a generic label.
          unnamedLine(mapping, sdk.subtype, () =>
            systemLine(
              base,
              `system.${sdk.subtype}`,
              sdk.content ?? sdk.subtype.replace(/_/gu, " "),
              { subtype: sdk.subtype }
            )
          );
      }
      break;
    }

    // The daemon wraps an SDK message type its normalizer predates as
    // `type: 'raw'` with the original riding along. A line that says "raw"
    // tells the operator nothing — the INNER message's own type at least
    // names what arrived, and any words it carries are shown behind a fold
    // rather than lost.
    case "raw": {
      const inner = isRecord(sdk.message) ? sdk.message : undefined;
      const innerType = typeof inner?.type === "string" ? inner.type : "";
      const text = [inner?.content, inner?.message].find(
        (value): value is string => typeof value === "string"
      );
      if (!(innerType || text)) {
        break;
      }
      unnamedLine(mapping, innerType, () =>
        systemLine(base, "ui.system_note", text ?? "", {
          noteKind: "Unrecognised frame",
          noteTitle: (innerType || "unrecognised frame").replace(/_/gu, " "),
        })
      );
      break;
    }
    // A type the union does not name: the harness's SDK sends message types
    // newer than this build's union, off the wire. Its own line.
    default: {
      unnamedLine(mapping, type, () =>
        systemLine(base, `system.${type}`, type.replace(/_/gu, " "))
      );
    }
  }

  return mapping;
}

/**
 * The branch a subagent's blocks belong to, created on first sight.
 */
export function branchFor(
  branches: Map<string, BranchState>,
  instanceId: string,
  toolUseId: string,
  now: string
): BranchState {
  const existing = branches.get(toolUseId);
  if (existing) {
    return existing;
  }
  const created: BranchState = {
    toolUseId,
    instanceId,
    subagentType: "subagent",
    status: "starting",
    startedAt: now,
    blocks: [],
  };
  branches.set(toolUseId, created);
  return created;
}

/** A branch as the builder keeps it: its state, and its own blocks. */
export type BranchState = TranscriptBranch & { blocks: TranscriptBlock[] };

/**
 * Folds a frame's branch event into the session's subagent branches. Returns
 * the branch it moved, or null when it moved none.
 */
export function applyBranchEvent(
  branches: Map<string, BranchState>,
  instanceId: string,
  event: BranchEvent,
  now: string
): BranchState | null {
  // `task_updated` names only the task, so an already-known branch answers for it.
  const key =
    event.toolUseId ??
    [...branches.values()].find((row) => row.taskId === event.taskId)
      ?.toolUseId;
  if (!key) {
    return null;
  }

  // A terminal-status event that names no existing branch and carries no real
  // `subagent_type` is a plain tool task's `task_notification` (a foreground or
  // background Bash). Minting a branch for it is the bug that turned a command
  // into a generic "subagent" card — its tool card already tells that story, so
  // nothing is created here.
  const existing = branches.get(key);
  const terminal = event.status === "complete" || event.status === "error";
  if (!(existing || event.subagentType) && terminal) {
    return null;
  }

  const branch = branchFor(branches, instanceId, key, now);
  branch.lastEventAt = now;
  if (event.taskId) {
    branch.taskId = event.taskId;
  }
  if (event.subagentType) {
    branch.subagentType = event.subagentType;
  }
  if (event.description) {
    branch.description = event.description;
  }
  if (event.summary) {
    branch.summary = event.summary;
  }
  if (event.lastToolName) {
    branch.lastToolName = event.lastToolName;
  }
  if (event.model) {
    branch.model = event.model;
  }
  if (event.result) {
    branch.result = event.result;
  }
  // Finished is final. A branch that has reported `complete` or `error` is done,
  // and the progress frames still in flight behind it would otherwise put it
  // back to `running` — leaving every subagent reading "working" forever, long
  // after it answered.
  const settled = branch.status === "complete" || branch.status === "error";
  // A late `starting` must not walk a running branch backwards.
  if (
    event.status &&
    !settled &&
    !(event.status === "starting" && branch.status !== "starting")
  ) {
    branch.status = event.status;
    if (event.status === "complete" || event.status === "error") {
      branch.completedAt = now;
    }
  }
  return branch;
}

/**
 * Whether a `system.task` line must be dropped: it reports a `tool_use_id` whose
 * branch already exists, so the branch card owns that task's completion — the
 * "task done" pill is a stray for a real subagent. A plain tool task mints no
 * branch (see `applyBranchEvent`); its line stays when the task ran in the
 * background, and goes when it ran in the foreground — its call is still
 * waiting on the result that closes it, and the CLI stores no notification
 * for it, so a reload has no line to draw (measured 0.3.280: a foreground
 * task's `task_notification` arrives just before its `tool_result`, a
 * background one's long after the placeholder result). The branch key comes
 * from the mapping's branch event, not the block: `mapFrame` is stateless and
 * the block itself carries no `tool_use_id`.
 */
export function suppressesTaskLine(
  branches: Map<string, BranchState>,
  blocks: TranscriptBlock[],
  block: TranscriptBlock,
  toolUseId: string | undefined
): boolean {
  if (!(block.type === "system.task" && toolUseId)) {
    return false;
  }
  if (branches.has(toolUseId)) {
    return true;
  }
  const call = blocks.findLast(
    (m) =>
      (m.type === "tool.use" || m.type === "tool.handoff") &&
      m.metadata?.toolId === toolUseId
  );
  return call?.metadata?.toolStatus === "pending";
}

/**
 * Claude Code's own line for a turn the operator cut short, which it writes
 * in the user's role, live and to the transcript — the harness's word, never
 * the reader's. Two forms, and only these across every stored transcript on
 * this machine (CLI 2.1.280): a turn stopped while the model wrote, and one
 * stopped while a tool ran.
 */
const INTERRUPTED = /^\[Request interrupted by user(?: for tool use)?\]$/u;

/** Whether a user-role text is that line ({@link INTERRUPTED}). */
export function interruptLine(text: string | null): boolean {
  return text !== null && INTERRUPTED.test(text.trim());
}

/**
 * The words of a user-role message: a send's body, or a stored user entry,
 * as they were written: the skill markers its harness handed the model
 * after each `/name` dropped (core skill-words.ts `withSkillMarkers`).
 */
export function transcriptUserText(message: unknown): string | null {
  if (!isRecord(message)) {
    return null;
  }
  const { content } = message;
  if (typeof content === "string") {
    return withoutSkillMarkers(content);
  }
  if (!Array.isArray(content)) {
    return null;
  }
  const text = content
    .flatMap((block: unknown) =>
      isRecord(block) && block.type === "text" ? [String(block.text ?? "")] : []
    )
    .join("\n");
  return withoutSkillMarkers(text) || null;
}

/**
 * The images a user turn carried, as the hub's media references — the bubble
 * shows what was actually sent, loading the bytes only when it is on screen.
 */
function transcriptUserImages(message: unknown): BlockMetadata["images"] {
  const content = isRecord(message) ? message.content : undefined;
  if (!Array.isArray(content)) {
    return undefined;
  }
  const images = content.flatMap((block: unknown) => {
    if (!isRecord(block) || block.type !== "image") {
      return [];
    }
    const source = isRecord(block.source) ? block.source : undefined;
    return [
      {
        mediaType:
          typeof source?.media_type === "string"
            ? source.media_type
            : "image/png",
        ...(typeof block.name === "string" ? { name: block.name } : {}),
        src: typeof source?.url === "string" ? source.url : undefined,
      },
    ];
  });
  return images.length ? images : undefined;
}

/**
 * When a stored entry was written (`SessionMessage.timestamp`, the harness's
 * record) — the only honest clock a replayed transcript has. `undefined` when
 * the entry carries none (one the hub built itself) or it is unparseable,
 * because the alternative is dating the turn to the moment it was read.
 */
export const storedAt = (entry: SessionMessage): string | undefined =>
  isoOf(entry.timestamp);

/**
 * What a user-role message renders as. Both the live and the stored path build
 * their user blocks from this, so the harness's own voice is never mistaken
 * for the human's on one of them.
 */
function userBody(
  text: string,
  images?: BlockMetadata["images"],
  harnessNote?: HarnessNote
): Pick<TranscriptBlock, "type" | "content" | "metadata"> {
  // The harness's notice, typed: its note, and its words as `content` beside
  // it, which the transcript's rows read (dashboard rows.ts `parseHarnessNote`).
  if (harnessNote) {
    return {
      type: "ui.system_note",
      content: text,
      metadata: {
        harnessNote,
        noteKind: HARNESS_NOTE_KIND[harnessNote.kind],
        noteTitle: harnessNote.title,
        ...(harnessNote.toolUseId
          ? { noteTaskToolId: harnessNote.toolUseId }
          : {}),
      },
    };
  }
  const note = systemNote(text);
  if (!note) {
    const { typed, attachments } = pastedText(text);
    return {
      type: "user",
      content: typed,
      metadata:
        images || attachments
          ? {
              ...(images ? { images } : {}),
              ...(attachments ? { attachments } : {}),
            }
          : undefined,
    };
  }
  return {
    type: "ui.system_note",
    content: text,
    metadata: {
      noteKind: note.kind,
      noteTitle: note.title,
      ...(note.taskToolId ? { noteTaskToolId: note.taskToolId } : {}),
    },
  };
}

/**
 * A file the reader attached, as every harness folds it into the prompt
 * (`\n\n<pasted-text name="…">\n…\n</pasted-text>`, {@link withPastedText}).
 * OpenCode stores it as its own text part, which the stored read joins
 * back on a newline, so any run of newlines before it belongs to it.
 */
const PASTED_TEXT =
  /\n*<pasted-text name="([^"\n]*)">\n([\s\S]*?)\n<\/pasted-text>/gu;

/**
 * `typed` with each text the reader attached folded in after it, as every
 * harness hands it to its model and {@link pastedText} reads it back.
 */
export const withPastedText = (
  typed: string,
  texts: readonly { content: string; name: string }[]
): string =>
  typed +
  texts
    .map(
      ({ name, content }) =>
        `\n\n<pasted-text name="${name}">\n${content}\n</pasted-text>`
    )
    .join("");

/**
 * A user turn split back into what the reader typed and the files they
 * attached to it. A block that does not close stays in the text as written.
 */
function pastedText(text: string): {
  typed: string;
  attachments?: NonNullable<BlockMetadata["attachments"]>;
} {
  const texts = Array.from(text.matchAll(PASTED_TEXT), (match) => ({
    kind: "text" as const,
    name: match[1],
    content: match[2],
  }));
  // A picture's line names it for the session alone: the picture shows as itself.
  const { typed, files = [] } = attachedFiles(
    withoutPictureLines(
      texts.length ? text.replace(PASTED_TEXT, "").trim() : text
    )
  );
  const attachments = [...texts, ...files];
  return attachments.length ? { typed, attachments } : { typed };
}

const LOCAL_COMMAND_NAME = /<command-name>([\s\S]*?)<\/command-name>/u;

/** The note kind a {@link HarnessNote} keeps for the readers that still name it so. */
const HARNESS_NOTE_KIND: Record<HarnessNote["kind"], string> = {
  "task-notification": "Task notification",
  "system-reminder": "System reminder",
};

/** The typed notice its harness's normaliser put on a user message ({@link HarnessNote}), when it did. */
const harnessNoteOf = (message: unknown): HarnessNote | undefined => {
  const note = isRecord(message) ? message.harnessNote : undefined;
  return isHarnessNote(note) ? note : undefined;
};

/** Whether `value` is a harness's notice as its normaliser typed it ({@link HarnessNote}). */
const isHarnessNote = (value: unknown): value is HarnessNote =>
  isRecord(value) &&
  (value.kind === "task-notification" || value.kind === "system-reminder") &&
  typeof value.body === "string" &&
  typeof value.status === "string" &&
  typeof value.title === "string" &&
  (value.toolUseId === undefined || typeof value.toolUseId === "string");

/**
 * Harness-injected content arrives with role "user" but is not the human. A
 * notice its harness typed ({@link HarnessNote}) is read off the message, never
 * off its words; these are the rest.
 */
function systemNote(
  text: string
): { kind: string; title: string; taskToolId?: string } | null {
  const head = text.trimStart();
  // A slash command's local echo (`<local-command-caveat>`, `<command-name>`,
  // `<local-command-stdout>`), and a command or skill sent as a prompt, which
  // Claude Code stores opening on `<command-message>` (a spawn's `skills`, each
  // a quiet `/skill` before the brief: agent claude.ts): the harness's
  // bookkeeping, not the human's words — raw XML in a user bubble otherwise,
  // standing over the person's own words in Caw's conversation.
  if (
    head.startsWith("<local-command-caveat>") ||
    head.startsWith("<command-name>") ||
    head.startsWith("<command-message>") ||
    head.startsWith("<local-command-stdout>")
  ) {
    const command = LOCAL_COMMAND_NAME.exec(text)?.[1]?.trim();
    return { kind: "Local command", title: command ?? firstPlainLine(text) };
  }
  if (
    head.startsWith(
      "This session is being continued from a previous conversation"
    )
  ) {
    return COMPACT_SUMMARY;
  }
  return null;
}

/**
 * The `noteKind` of a compaction's summary: the text the harness condensed the
 * conversation before it into. One kind for every harness, so a client draws a
 * compaction the same way wherever it was reported.
 */
export const COMPACT_SUMMARY_KIND = "Session continued";

const COMPACT_SUMMARY = {
  kind: COMPACT_SUMMARY_KIND,
  title: "Compaction summary",
};

/**
 * A stored entry its harness marked as a compaction summary
 * (`SessionMessage.compactSummary`), as the note Claude's own summary makes
 * live: pi stores it in the user's role and opencode in the assistant's, and
 * neither opens with the words {@link systemNote} knows Claude's by.
 */
export function compactSummaryRow(
  entry: SessionMessage,
  base: BlockBase
): TranscriptBlock {
  return compactSummaryNote(transcriptUserText(entry.message) ?? "", base);
}

/** A compaction's summary as its note, from the words alone. */
function compactSummaryNote(content: string, base: BlockBase): TranscriptBlock {
  return {
    ...base,
    type: "ui.system_note",
    content,
    metadata: {
      noteKind: COMPACT_SUMMARY.kind,
      noteTitle: COMPACT_SUMMARY.title,
    },
  };
}

/** A note's opening line, with the markup that wraps it taken back out. */
function firstPlainLine(text: string): string {
  const plain = text.replace(/<[^>]+>/gu, "");
  const line = plain
    .split("\n")
    .map((each) => each.trim())
    .find(Boolean);
  if (!line) {
    return "";
  }
  return quote(line);
}

/**
 * What an entry that opens a main-loop turn said, and null for everything else —
 * including the user-role entries that carry nothing but a tool result, and the
 * harness's line closing a turn it was stopped in ({@link interruptLine}).
 * A turn that was nothing but an image still opened one. Its words are its
 * sender's alone, without CawCo's reminder to the agent after them; an entry
 * that is a reminder and nothing else is the harness's notice, kept whole.
 */
export function turnStart(
  entry: SessionMessage
): { text: string; images?: BlockMetadata["images"] } | null {
  if (entry.type !== "user" || entry.parent_tool_use_id) {
    return null;
  }
  const text = transcriptUserText(entry.message);
  const images = transcriptUserImages(entry.message);
  if ((text === null && !images) || interruptLine(text)) {
    return null;
  }
  return { text: withoutReminders(text ?? "") || (text ?? ""), images };
}

/**
 * A note the hub wrote into the session, drawn as one: fleet watch's nudge
 * to this session, its steward (the same note the watched session's transcript
 * draws), the hub's word to a parent while its delegate waits on the person,
 * the hub's word to a fork about the delegates in the history it copied,
 * or a notice or step brief CawCo's workflow engine stored before it went
 * (core injected.ts `parseWorkflowNotice`). Null for any other text.
 */
function hubNoteBlock(text: string, base: BlockBase): TranscriptBlock | null {
  const nudge = parseFleetWatchNudge(text);
  if (nudge) {
    return {
      ...base,
      type: "ui.system_note",
      content: nudge.body,
      metadata: {
        subtype: FLEET_WATCH,
        noteKind: "Fleet watch",
        noteTitle: nudge.line,
      },
    };
  }
  const wait = parseDelegateWaitNotice(text);
  if (wait) {
    return {
      ...base,
      type: "ui.system_note",
      content: wait.body,
      metadata: {
        noteKind: delegateWaitWords.noteKind,
        noteTitle: wait.line,
      },
    };
  }
  const fork = parseForkNotice(text);
  if (fork) {
    return {
      ...base,
      type: "ui.system_note",
      content: fork.body,
      metadata: { noteKind: "Fork", noteTitle: fork.line },
    };
  }
  const workflow = parseWorkflowNotice(text);
  if (workflow) {
    return {
      ...base,
      type: "ui.system_note",
      content: workflow.body,
      metadata: {
        noteKind: workflowWords.noteKind,
        noteTitle: workflowWords.noticeTitle(workflow.workflow, workflow.event),
      },
    };
  }
  const step = parseWorkflowStep(text);
  return step
    ? {
        ...base,
        type: "ui.system_note",
        content: step.body,
        metadata: {
          noteKind: workflowWords.noteKind,
          noteTitle: workflowWords.stepTitle(step.workflow, step.step),
        },
      }
    : null;
}

/**
 * A message cawco put into the session on someone else's behalf, read off
 * the marker line it opens with (`injected.ts` builds and parses every one).
 * This is the one classification the live stream, a mid-turn delivery and a
 * stored transcript share, so each renders the same row. Null for text with no
 * marker: the reader's own words.
 */
function injectedBlock(text: string, base: BlockBase): TranscriptBlock | null {
  // The hub's word that a message this session sent never arrived: a note
  // titled by who it was for, the reason under it.
  const undelivered = parseUndelivered(text);
  if (undelivered) {
    return {
      ...base,
      type: "ui.system_note",
      // Its own sentence under the title.
      content:
        undelivered.reason.charAt(0).toUpperCase() +
        undelivered.reason.slice(1),
      metadata: {
        noteKind: "Not delivered",
        noteTitle: `Your message to ${undelivered.to} wasn't delivered.`,
      },
    };
  }
  const hubNote = hubNoteBlock(text, base);
  if (hubNote) {
    return hubNote;
  }
  const rule = parseRuleMarker(text);
  if (rule) {
    return {
      ...base,
      type: "user.rule",
      content: rule.body,
      metadata: { ruleName: rule.name },
    };
  }
  const ask = parseDelegateAsk(text);
  if (ask) {
    return {
      ...base,
      type: "user.delegate_ask",
      content: ask.body,
      metadata: {
        peerSession: ask.instance,
        askRequestId: ask.request,
        askLabel: ask.label,
      },
    };
  }
  // Its delegate's full id where the report names it, else the short one its
  // tag keeps; consumers pair either with the delegate's id by prefix.
  const report = parseReportMarker(text);
  if (report?.notice) {
    return {
      ...base,
      type: "ui.system_note",
      content: report.body,
      metadata: {
        subtype: CAWCO_NOTICE,
        noteKind: "CawCo",
        noteTitle: noticeWords.workspace,
        notice: "workspace",
      },
    };
  }
  if (report) {
    return {
      ...base,
      type: "user.peer",
      content: report.body,
      metadata: {
        peerName: `${report.name}#${report.short}`,
        peerSession: report.session ?? report.short,
        reportKind: report.failed ? "failed" : "report",
        ...(report.headline ? { reportHeadline: report.headline } : {}),
      },
    };
  }
  const handoff = parseHandoffMarker(text);
  if (handoff) {
    return {
      ...base,
      type: "user.peer",
      content: handoff.body,
      metadata: {
        peerName: handoff.from,
        // Only the short id survives storage, as with a report.
        ...(handoff.short ? { peerSession: handoff.short } : {}),
      },
    };
  }
  return null;
}

/**
 * One of CawCo's artifact notices to this session (core `ARTIFACT_NOTICES`):
 * one quiet line, its lead and the artifact's name, which opens it; the
 * sentence to the agent is not drawn, and never as the person's bubble.
 */
function artifactNoticeBlock(
  text: string,
  base: BlockBase,
  message?: unknown
): TranscriptBlock | null {
  const notice = parseArtifactNotice(text);
  if (!notice) {
    return null;
  }
  // What the person's comments carried (their pictures, pasted texts and
  // files) rides the row as a turn's does, for Files' Attachments to read;
  // the row itself draws the one quiet line.
  const images = message ? transcriptUserImages(message) : undefined;
  const { attachments } = pastedText(text);
  return {
    ...base,
    type: "ui.system_note",
    content: "",
    metadata: {
      subtype: ARTIFACT_RESPONSES,
      noteTitle: `${notice.lead} ${notice.title}`,
      artifactId: notice.id,
      artifactKind: notice.kind,
      artifactLead: notice.lead,
      artifactTitle: notice.title,
      ...(images ? { images } : {}),
      ...(attachments ? { attachments } : {}),
    },
  };
}

/**
 * A message sent to the session, as a row: cawco's own (an artifact notice,
 * a rule, a hand-off, a delegate's report or ask) by its marker line,
 * anything else as the reader's words. A send's record and a stored user
 * turn the hub has no record for both come through here.
 */
export function sentRow(
  text: string,
  message: unknown,
  base: BlockBase
): TranscriptBlock {
  return (
    artifactNoticeBlock(text, base, message) ??
    injectedBlock(text, base) ?? {
      ...base,
      ...userBody(text, transcriptUserImages(message), harnessNoteOf(message)),
    }
  );
}

/**
 * What a stored message says in its sender's words: none of what CawCo put
 * around them (its reminder blocks, the marker a hand-off, a report or a rule
 * opens with), nor what they attached. Empty for a message that is CawCo's or
 * its harness's own word whole.
 */
export function saidIn(text: string): string {
  if (isCutTag(text)) {
    return "";
  }
  const row = sentRow(withoutReminders(text), undefined, {
    id: "",
    instanceId: "",
  });
  return row.type === "ui.system_note" || typeof row.content !== "string"
    ? ""
    : row.content;
}

/**
 * What the person said in a stored entry, verbatim, with an `[image]` line
 * per image they sent: a main-loop turn that {@link sentRow} draws as their
 * own words. Null for everything else: the agent's turns, tool results, a
 * compaction summary, cawco's deliveries on someone else's behalf (a hand-off,
 * a report, a rule) and the harness's own notes.
 */
function personWords(entry: SessionMessage): string | null {
  if (entry.compactSummary) {
    return null;
  }
  const start = turnStart(entry);
  if (!start) {
    return null;
  }
  const row = sentRow(start.text, entry.message, { id: "", instanceId: "" });
  if (row.type !== "user") {
    return null;
  }
  const said = [
    start.text.trim(),
    ...(start.images ?? []).map(() => "[image]"),
  ].filter(Boolean);
  return said.length ? said.join("\n") : null;
}

/**
 * What a session was asked in a stored entry: the person's words
 * ({@link personWords}), or, for a session another one asks (a delegate,
 * whose brief and every hand-off are its parent's), a hand-off from one of
 * `askers` (sessions' short ids, as a hand-off's marker carries them), its
 * body verbatim with an `[image]` line per image. Null for everything else.
 */
export function askedWords(
  entry: SessionMessage,
  askers: readonly string[]
): string | null {
  const person = personWords(entry);
  if (person !== null || askers.length === 0 || entry.compactSummary) {
    return person;
  }
  const start = turnStart(entry);
  const handoff = start ? parseHandoffMarker(start.text) : null;
  if (!(start && handoff?.short && askers.includes(handoff.short))) {
    return null;
  }
  const said = [
    handoff.body.trim(),
    ...(start.images ?? []).map(() => "[image]"),
  ].filter(Boolean);
  return said.length ? said.join("\n") : null;
}

/** A session's link in a spawn's words, `[title](cawco:session/<id>)`, its label's escapes kept. */
const SESSION_LINK = /\[((?:[^\]\\]|\\.)*)\]\((cawco:session\/[^)\s]+)\)/u;
const ESCAPED = /\\(.)/gu;

/**
 * The session a `delegate` or `start_session` call started, or a `handoff`
 * reached, off its result: the first session link in the hub's sentence (hub
 * work-items.ts and delegation-actions.ts name that session first, by its
 * whole id), its id and title. Undefined for a result that names none (a
 * refusal).
 */
export const sessionOfResult = (
  result: unknown
): { id: string; title: string } | undefined => {
  let text: unknown = result;
  if (Array.isArray(result)) {
    const blocks: unknown[] = result;
    text = blocks
      .filter(isRecord)
      .find(
        (block) => block.type === "text" && typeof block.text === "string"
      )?.text;
  }
  if (typeof text !== "string") {
    return;
  }
  const link = SESSION_LINK.exec(text);
  const reference = link?.[2] ? parseReference(link[2]) : null;
  return reference && link?.[1] !== undefined
    ? { id: reference.id, title: link[1].replace(ESCAPED, "$1") }
    : undefined;
};

/** Folds a tool result into the `tool.use` it answers; returns the block it changed. */
export function applyToolResult(
  blocks: TranscriptBlock[],
  {
    toolId,
    result,
    images,
    isError,
    structuredContent,
    questionResult,
    cutBy,
    denied,
    record,
  }: ToolResult
): TranscriptBlock | null {
  // `tool.handoff` is a tool call too — it just renders as a receipt. Matching
  // only `tool.use` left it stuck on "sending…" with the answer never applied.
  // From the newest back: a result answers a call made shortly before it, and
  // a search from the oldest made a stored transcript's read quadratic (7.6 s
  // of the hub's loop for 72,805 entries). A call's id names one block.
  const target = blocks.findLast(
    (m) =>
      (m.type === "tool.use" || m.type === "tool.handoff") &&
      m.metadata?.toolId === toolId
  );
  if (!target) {
    return null;
  }

  // A spawn's session, as its sentence links it: what the delegate card is keyed by.
  const spawned =
    target.type === "tool.handoff" &&
    !isError &&
    (target.metadata?.handoffKind === "delegate" ||
      target.metadata?.handoffKind === "start")
      ? sessionOfResult(result)
      : undefined;

  target.metadata = {
    ...target.metadata,
    toolResult: result,
    ...(target.metadata?.toolName === "apply_patch" &&
    typeof structuredContent?.diff === "string"
      ? { toolDiff: structuredContent.diff }
      : {}),
    ...(images ? { resultImages: images } : {}),
    ...(record ? { resultRecord: record } : {}),
    toolStatus: isError ? "error" : "success",
    ...(cutBy ? { toolCut: cutBy } : {}),
    ...(denied && isError ? { toolDenied: true as const } : {}),
    ...(questionResult ? { toolUseResult: questionResult } : {}),
    ...(spawned
      ? { delegateInstanceId: spawned.id, delegateTitle: spawned.title }
      : {}),
  };
  return target;
}

/* --------------------------------------------------------------- sends — */

/**
 * Where every send stands in a transcript, and what its row says.
 *
 * The hub keeps one record per send (`SendRecord`) and is its only writer. A
 * transcript is the harness's own rows with a placeholder (`send.ref`)
 * wherever a send was read (live: at the record frame that said so) or stored
 * (history: the entry the hub linked). {@link placeSends} puts each send's row
 * in: at its placeholder once it is read or failed there; right after its
 * anchor when it failed without being stored — or, with no anchor, after the
 * last row dated before it was accepted; at the end, waiting, while it is
 * pending. So a reload draws what the live stream drew: the same ids, in the
 * same order, with the same words and the same clock.
 */

/** The place a send was read or stored at, among the harness's rows. */
export const sendRef = (
  instanceId: string,
  uuid: string,
  sdkUuid?: string
): TranscriptBlock => ({
  type: "send.ref",
  id: uuid,
  instanceId,
  content: "",
  ...(sdkUuid ? { sdkUuid } : {}),
});

const isSendRef = (block: TranscriptBlock): boolean =>
  block.type === "send.ref";

/**
 * The order a record's states come in: the hub only ever moves a record
 * forward along it.
 */
const STATE_ORDER: Record<SendRecord["state"], number> = {
  pending: 0,
  read: 1,
  failed: 2,
  replaced: 3,
  cancelled: 3,
};

/**
 * Whether `record` says something `held` has not heard yet. One taken back
 * that its session turns out to have read is read (hub sends.ts `hadAlready`).
 */
export const newer = (
  held: SendRecord | undefined,
  record: SendRecord
): boolean =>
  held === undefined ||
  STATE_ORDER[record.state] >= STATE_ORDER[held.state] ||
  (held.state === "cancelled" && record.state === "read");

/**
 * Each record's rows as {@link sendRow} drew them, by the stored entry's id
 * they were drawn under. A record is never changed in place (a newer word on
 * a send is a record of its own, `applyRecord`), so its rows are drawn once:
 * every send is placed again on every change of the transcript
 * ({@link placeSends}), and drawn afresh each time, a send's marker parsed
 * five ways over was most of a long transcript's cost (build-box's hub,
 * 2026-11-19: `sendRow` 3.1 of 3.7 s in `placeSends`, as older windows were
 * read).
 */
const drawnSends = new WeakMap<
  SendRecord,
  Map<string | undefined, TranscriptBlock[]>
>();

/** {@link sendRow}, drawn once per record and stored entry. */
function sendRowOnce(
  record: SendRecord,
  sdkUuid: string | undefined = record.harnessId
): TranscriptBlock[] {
  let drawn = drawnSends.get(record);
  if (!drawn) {
    drawn = new Map();
    drawnSends.set(record, drawn);
  }
  let rows = drawn.get(sdkUuid);
  if (!rows) {
    rows = sendRow(record, sdkUuid);
    drawn.set(sdkUuid, rows);
  }
  return rows;
}

/**
 * Whether a send only tells a session that its question was asked: CawCo's
 * quiet note about an ask with no line for the person (under the ask origin
 * in the sends of a hub from before {@link ASK_TOLD_ORIGIN}). The question
 * stands in the conversation and on its card, so it draws no row. Any other
 * note about an ask carries its line (core words/notices.ts `askTold`), and
 * an answer is never quiet.
 */
const isAskReceipt = (body: SendRecord["body"]): boolean =>
  isQuietNote(body) &&
  body.origin?.kind === "system" &&
  (body.origin.name === ASK_TOLD_ORIGIN || body.origin.name === ASK_ORIGIN) &&
  !body.origin.line;

/**
 * A send's row, from its record alone: the words the sender submitted, the
 * hub's clock, the record's state. `sdkUuid` is the stored entry's own id,
 * when it has one — the handle a rewind goes by.
 */
function sendRow(
  record: SendRecord,
  sdkUuid: string | undefined
): TranscriptBlock[] {
  const { state } = record;
  // A replaced record is never drawn (see `placeSends`).
  if (state === "replaced") {
    return [];
  }
  if (isAskReceipt(record.body)) {
    return [];
  }
  const { message, origin, personSaid } = record.body;
  const text = transcriptUserText(message) ?? "";
  const said = sentRow(text, message, {
    id: record.uuid,
    instanceId: record.instanceId,
    timestamp: isoOf(record.acceptedAt),
    ...(sdkUuid ? { sdkUuid } : {}),
  });
  const row =
    said.type === "user" && origin && origin.kind !== "human"
      ? { ...said, ...cawcoRow(said, origin) }
      : said;
  invariant(
    !(origin?.kind === "system" && origin.name === ARTIFACT_ORIGIN) ||
      row.metadata?.subtype === ARTIFACT_RESPONSES,
    "artifact-notice-drawn",
    () =>
      `Send ${record.uuid} to session ${record.instanceId} came on the artifact origin, and no artifact notice reads it, so it was about to be drawn as the person's words: "${quote(text)}".`,
    () => ({ send: record.uuid, session: record.instanceId })
  );
  const metadata = {
    ...row.metadata,
    ...(row.type === "user" && personSaid ? { personSaid } : {}),
    ...(record.reason ? { sendFailed: record.reason } : {}),
    ...(state === "pending" && record.kept ? { sendKept: true as const } : {}),
    ...(record.refusal ? { sendRefusal: record.refusal } : {}),
    ...(record.modeAsk ? { sendModeAsk: record.modeAsk } : {}),
    ...(origin?.kind === "system" && origin.name === CONTINUATION_ORIGIN
      ? { continuation: true as const }
      : {}),
  };
  return [
    {
      ...row,
      state,
      queued: state === "pending",
      ...(Object.keys(metadata).length > 0 ? { metadata } : {}),
    },
  ];
}

/**
 * ONLY THE PERSON'S WORDS ARE THE PERSON'S MESSAGE. A send's record says who
 * it is from (`body.origin`), from the moment it is made to a reload; a send
 * from anyone but the person (origin `human`) that no typed row reads (an
 * artifact notice, a rule, a report, a hand-off, an ask: {@link sentRow}) is
 * drawn here by who sent it, never in the person's shape: another session's
 * words as its peer row, CawCo's own as a notice ({@link CAWCO_NOTICE}),
 * its line written where it was made, else its kind's (core
 * words/notices.ts). What the agent read is the notice's `content`,
 * unchanged.
 */
function cawcoRow(
  said: TranscriptBlock,
  origin: Exclude<NeutralOrigin, { kind: "human" }>
): Pick<TranscriptBlock, "type" | "content" | "metadata"> {
  const { images, attachments } = said.metadata ?? {};
  const carried = {
    ...(images ? { images } : {}),
    ...(attachments ? { attachments } : {}),
  };
  if (origin.kind === "peer") {
    return {
      type: "user.peer",
      content: said.content,
      metadata: {
        ...carried,
        peerName: origin.name ?? "another session",
        ...(origin.fromSession
          ? { peerSession: shortId(origin.fromSession) }
          : {}),
      },
    };
  }
  // CawCo's own word, which carries its kind and line; any other origin a
  // send can carry carries neither, and is drawn as a notice all the same.
  const notice: { line?: string; live?: "running" | "ended"; name?: string } =
    origin.kind === "system" ? origin : {};
  // Your answer to one of its asks says how it went: as its marker said
  // when it was sent, unless the hub has written its line since (a permit's
  // grant that lapsed, hub asks.ts `turnEnded`).
  const { content } = said;
  const answered =
    notice.name === ASK_ORIGIN && !notice.line && typeof content === "string"
      ? { said: content, as: parseAskAnswered(content) }
      : null;
  return {
    type: "ui.system_note",
    content: said.content,
    metadata: {
      ...carried,
      subtype: CAWCO_NOTICE,
      noteKind: "CawCo",
      noteTitle: answered?.as
        ? askAnsweredTitle(answered.as, answered.said)
        : noticeLine(notice),
      notice: notice.name ?? "",
    },
  };
}

/**
 * What the person reads of an answer CawCo told a session: for a question
 * answered, the answers themselves ("Your answer: A renewal"), and for one
 * dismissed, what it asked ("You dismissed: Where are you job hunting?"), so
 * each stays in the conversation where it was asked; for a connect ask, its
 * record line ("Connected figma as you@example.com, read-only"); else the
 * outcome in words.
 */
function askAnsweredTitle(
  answered: Pick<
    NonNullable<ReturnType<typeof parseAskAnswered>>,
    "kind" | "outcome"
  >,
  text: string
): string {
  const connect = answered.kind === "connect" ? connectToldOf(text) : null;
  if (connect) {
    return connectRecordLine(connect);
  }
  const question = answered.kind === "question";
  const answers =
    question && answered.outcome === "answered" ? answersOf(text) : [];
  if (answers.length > 0) {
    return noticeWords.askAnsweredWith(answers.join("; "));
  }
  const dismissed =
    question && answered.outcome === "dismissed" ? dismissedOf(text) : [];
  return dismissed.length > 0
    ? noticeWords.askDismissedWith(dismissed.join(" "))
    : noticeWords.askAnswered[answered.outcome];
}

const byAcceptance = (a: SendRecord, b: SendRecord): number =>
  a.acceptedAt.localeCompare(b.acceptedAt);

/**
 * A row's clock, as its row shows it: a placeholder by the record it draws
 * there (`acceptedAt`), anything else by when the harness stored it. None for
 * a placeholder that draws nothing here, or a row the harness gave no time.
 */
export const clockOf = (
  row: TranscriptBlock,
  records: Record<string, SendRecord>
): number | undefined => {
  if (!isSendRef(row)) {
    return row.timestamp ? Date.parse(row.timestamp) : undefined;
  }
  const record = records[row.id];
  return record?.state === "read" || record?.state === "failed"
    ? Date.parse(record.acceptedAt)
    : undefined;
};

/**
 * Where each anchored failure stands: after the last row its anchor names,
 * by id or by the frame the row came from (one assistant frame is several
 * rows), and after what came under that row before the send was accepted
 * ({@link clockOf}): an anchor is the last thing the harness said, and one
 * of the hub's own lines (a fleet-watch line) or a send read there since is
 * no word of the harness's, so a message refused later stood above it. One
 * whose anchor is not among `rows` is put nowhere.
 */
function placeAnchored(
  rows: TranscriptBlock[],
  records: Record<string, SendRecord>,
  anchored: Map<string, SendRecord[]>,
  put: (at: number, failed: SendRecord[]) => void
): void {
  const lastAt = new Map<string, number>();
  rows.forEach((row, index) => {
    for (const key of [row.id, row.sdkUuid]) {
      if (key && anchored.has(key)) {
        lastAt.set(key, index);
      }
    }
  });
  const clocks = rows.map((row) => clockOf(row, records));
  for (const [anchor, failed] of anchored) {
    const named = lastAt.get(anchor);
    if (named === undefined) {
      continue;
    }
    for (const record of failed) {
      const accepted = Date.parse(record.acceptedAt);
      let at = named;
      while ((clocks[at + 1] ?? accepted) < accepted) {
        at += 1;
      }
      put(at, [record]);
    }
  }
}

/**
 * Where each unanchored failure stands: after the last row dated before it
 * was accepted ({@link clockOf}). Returns the ones no row is dated before.
 */
function placeDated(
  rows: TranscriptBlock[],
  records: Record<string, SendRecord>,
  dated: SendRecord[],
  put: (at: number, failed: SendRecord[]) => void
): SendRecord[] {
  const clocks = rows.map((row) => clockOf(row, records));
  return dated.filter((record) => {
    const accepted = Date.parse(record.acceptedAt);
    const at = clocks.findLastIndex(
      (clock) => clock !== undefined && clock < accepted
    );
    if (at >= 0) {
      put(at, [record]);
    }
    return at < 0;
  });
}

/**
 * THE ONE DERIVE: the harness's rows with every send drawn in its place.
 *
 * - A placeholder draws its send's row when the record is read or failed; a
 *   pending one waits at the end instead, and a replaced one draws nothing.
 * - A failed send that was never stored goes right after its anchor — the
 *   last row the anchor names. One whose anchor is not among these rows is not
 *   drawn.
 * - One with no anchor (the hub knew of nothing the session had said when it
 *   failed) goes after the last row dated before it was accepted, or first of
 *   all when none is.
 * - Pending sends wait in `queued`, oldest accepted first.
 *
 * Read and failed sends with no placeholder and no place of their own are
 * not drawn: their stored entries are not among these rows.
 */
export function placeSends(
  rows: TranscriptBlock[],
  records: Record<string, SendRecord>
): { blocks: TranscriptBlock[]; queued: TranscriptBlock[] } {
  const referenced = new Set(
    rows.flatMap((row) => (isSendRef(row) ? [row.id] : []))
  );
  // A send the harness stored as its own row is drawn by that row: an id
  // names one block.
  const stored = new Set(
    rows.flatMap((row) => (isSendRef(row) ? [] : [row.id]))
  );
  const first: SendRecord[] = [];
  const waiting: SendRecord[] = [];
  const anchored = new Map<string, SendRecord[]>();
  const dated: SendRecord[] = [];
  for (const record of Object.values(records)) {
    if (stored.has(record.uuid)) {
      continue;
    }
    if (record.state === "pending") {
      waiting.push(record);
    } else if (record.state === "failed" && !referenced.has(record.uuid)) {
      if (record.anchor) {
        anchored.set(record.anchor, [
          ...(anchored.get(record.anchor) ?? []),
          record,
        ]);
      } else {
        dated.push(record);
      }
    }
  }

  const after = new Map<number, SendRecord[]>();
  const put = (at: number, failed: SendRecord[]): void => {
    after.set(at, [...(after.get(at) ?? []), ...failed]);
  };
  placeAnchored(rows, records, anchored, put);
  first.push(...placeDated(rows, records, dated, put));

  const placed: TranscriptBlock[] = first
    .sort(byAcceptance)
    .flatMap((r) => sendRowOnce(r));
  rows.forEach((row, index) => {
    if (isSendRef(row)) {
      const record = records[row.id];
      if (record?.state === "read" || record?.state === "failed") {
        placed.push(...sendRowOnce(record, row.sdkUuid));
      }
    } else {
      placed.push(row);
    }
    const failed = after.get(index);
    if (failed) {
      placed.push(...failed.sort(byAcceptance).flatMap((r) => sendRowOnce(r)));
    }
  });
  return {
    blocks: placed,
    queued: waiting.sort(byAcceptance).flatMap((r) => sendRowOnce(r)),
  };
}
