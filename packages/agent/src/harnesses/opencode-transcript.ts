/**
 * OpenCode 2.0's sessions as the fleet's transcript: the rows a tool call,
 * a question, a Code Mode program and a compaction become, live and read
 * back alike, and {@link toTranscript}, which is the whole of what a
 * reopened OpenCode transcript is.
 *
 * 2.0 keeps a session as projected messages (`GET /api/session/{id}/message`,
 * `Session.Message.Info`): `user`, `synthetic`, `system`, `assistant` (its
 * `content` the text, reasoning and tool blocks in the order they began),
 * `compaction`, `idle` (a turn's end, with its outcome) and the switches of
 * agent, model and location. There are no parts: a message is whole.
 */

import {
  ASK_USER_QUESTION,
  CODE_MODE_TOOL,
  CODE_MODE_UNSAID,
} from "@cawco/core/ask-tools";
import {
  opencodeProgramCalls,
  opencodeQuestions,
} from "@cawco/core/harness/opencode-wire";
import { isRecord } from "@cawco/core/is-record";
import type {
  CompactionFailure,
  NeutralAssistantBlock,
  NeutralContentBlock,
  NeutralSystemMessage,
  SessionMessage,
  UserAnswers,
  UserQuestion,
  UserQuestionResult,
} from "@cawco/core/session-messages";
import {
  MCP_NOT_CONNECTED,
  REPEATED_FAILURE,
} from "@cawco/core/session-messages";
import type {
  SessionInboxInfo,
  SessionMessageAssistant,
  SessionMessageCompaction,
  SessionMessageInfo,
  ToolContent1,
} from "@opencode/client";
import { errorText } from "./opencode-client";

type ToolUseBlock = Extract<NeutralContentBlock, { type: "tool_use" }>;
type ToolResultBlock = Extract<NeutralContentBlock, { type: "tool_result" }>;

/** A tool block of an assistant message, as 2.0 keeps it. */
type ToolBlock = Extract<
  SessionMessageAssistant["content"][number],
  { type: "tool" }
>;

/** OpenCode's own name for the tool a question rides on. */
const QUESTION_TOOL = "question";

/**
 * What a tool call is written down as. OpenCode calls the question tool
 * `question`; the rest of the fleet calls it {@link ASK_USER_QUESTION}, and
 * the renderer keys off that name.
 */
export const toolNameOf = (tool: string): string =>
  tool === QUESTION_TOOL ? ASK_USER_QUESTION : tool;

/**
 * A tool call's input as the fleet sees it. The session credential the
 * plugin stamps into a CawCo call (`__cawco`) is the session's secret, never
 * the transcript's.
 */
export const toolInputOf = (input: unknown): Record<string, unknown> => {
  if (!isRecord(input)) {
    return {};
  }
  const { __cawco: _secret, ...rest } = input;
  return rest;
};

/** A `data:` URI's media type and base64 body, when it is one. */
const DATA_URI = /^data:([^;,]+);base64,(.*)$/su;

/** One block of a tool's content (`Tool.Content`), as events and stored messages both carry it. */
type ContentBlock =
  | ToolContent1
  | { type: "file"; uri: string; mime: string; name?: string | null };

/**
 * A tool's content (`Tool.Content[]`: text and files) as a tool result's:
 * its words joined, and each file a `data:` URI carries as a picture after
 * them. A file named by any other URI is said by its URI.
 */
const toolContentOf = (
  content: readonly ContentBlock[] | undefined
): string | NeutralContentBlock[] => {
  const blocks = content ?? [];
  const words: string[] = [];
  const images: NeutralContentBlock[] = [];
  for (const block of blocks) {
    if (block.type === "text") {
      words.push(block.text);
      continue;
    }
    const data = DATA_URI.exec(block.uri);
    if (data && block.mime.startsWith("image/")) {
      images.push({
        type: "image",
        source: {
          type: "base64",
          media_type: block.mime,
          data: data[2] ?? "",
        },
      });
    } else {
      words.push(block.uri);
    }
  }
  const text = words.join("\n\n");
  return images.length ? [{ type: "text", text }, ...images] : text;
};

/** An MCP call's content (`{type, text}` / `{type, data, mimeType}` blocks) as a direct call's result would read. */
const mcpContentOf = (content: unknown): string | NeutralContentBlock[] => {
  const blocks: unknown[] = Array.isArray(content) ? content : [];
  const records = blocks.filter(isRecord);
  const text = records
    .flatMap((block) =>
      block.type === "text" && typeof block.text === "string"
        ? [block.text]
        : []
    )
    .join("\n\n");
  const images: NeutralContentBlock[] = records.flatMap((block) => {
    if (
      block.type === "image" &&
      typeof block.data === "string" &&
      typeof block.mimeType === "string"
    ) {
      return [
        {
          type: "image" as const,
          source: {
            type: "base64" as const,
            media_type: block.mimeType,
            data: block.data,
          },
        },
      ];
    }
    const data =
      block.type === "file" && typeof block.uri === "string"
        ? DATA_URI.exec(block.uri)
        : null;
    return data &&
      typeof block.mime === "string" &&
      block.mime.startsWith("image/")
      ? [
          {
            type: "image" as const,
            source: {
              type: "base64" as const,
              media_type: block.mime,
              data: data[2] ?? "",
            },
          },
        ]
      : [];
  });
  return images.length ? [{ type: "text", text }, ...images] : text;
};

/** OpenCode's question shape, which says `multiple` where the fleet says `multiSelect`. */
const questionsOf = (input: unknown): UserQuestion[] | null =>
  opencodeQuestions(input)?.map((q) => ({
    question: q.question,
    header: typeof q.header === "string" ? q.header : q.question,
    options: q.options,
    multiSelect: q.multiple === true,
  })) ?? null;

/**
 * How a question ended, read off its `question` tool call: the asked
 * questions are its input, and the reader's choices its result's
 * `metadata.answers`, one label array per question in the order they were
 * asked (observed on 2.0.28: `"answers":[["Red"],["S","L"]]`). The call
 * completes on every route the form is answered by, and OpenCode stores it,
 * so a reloaded transcript draws the answered card too. `null` for any call
 * that is not a question.
 */
const questionResultOf = (
  tool: string,
  input: unknown,
  metadata: unknown
): UserQuestionResult | null => {
  if (tool !== QUESTION_TOOL) {
    return null;
  }
  const questions = questionsOf(input);
  if (!questions) {
    return null;
  }
  const raw = isRecord(metadata) ? metadata.answers : undefined;
  // A question that completed carrying no answers is one the reader walked
  // away from, not an answered question with an empty map.
  if (!Array.isArray(raw)) {
    return { outcome: "dismissed", questions };
  }
  const answers: UserAnswers = {};
  questions.forEach((question, i) => {
    const one: unknown = raw[i];
    const picked = Array.isArray(one)
      ? one.filter((label): label is string => typeof label === "string")
      : [];
    answers[question.question] = question.multiSelect
      ? picked
      : (picked[0] ?? "");
  });
  return { outcome: "answered", questions, answers };
};

/** A Code Mode program's state, as a live event or a stored tool block carries it. */
export interface ProgramState {
  /** The program's own call id. */
  id: string;
  metadata?: Record<string, unknown>;
  /** It has ended, one way or the other. */
  settled: boolean;
  /** Its error, when the program failed or threw. */
  threw?: string;
}

/**
 * The calls a Code Mode program ({@link CODE_MODE_TOOL}) made, each as the
 * tool call and result it would be made directly. OpenCode records each
 * call's path, input and status as the program runs (`metadata.toolCalls`,
 * `tools.<server>.<tool>`, in the order they started); the plugin writes what
 * each answered, under its own tool name (`<server>_<tool>`), as the program
 * ends (`metadata.calls`, in the same order). OpenCode's rows carry no call
 * id, so a call is matched to its answer by tool name and order: the n-th
 * call of a tool to that tool's n-th answer.
 */
export const codeModeCalls = (
  program: ProgramState
): { key: string; use: ToolUseBlock; result?: ToolResultBlock }[] => {
  const { calls, answers } = opencodeProgramCalls(program.metadata ?? {});
  const seen = new Map<string, number>();
  return calls.map((call, index) => {
    // `server.tool` is the path the program wrote (`opencode.session.rename` for a tool of a namespace within one); the hook's name is the one a direct call carries.
    const name = call.tool.replaceAll(".", "_");
    const nth = seen.get(name) ?? 0;
    seen.set(name, nth + 1);
    const answered = answers.filter((answer) => answer.tool === name)[nth];
    const key = `${program.id}/${index + 1}`;
    const use: ToolUseBlock = {
      type: "tool_use",
      id: key,
      name,
      input: toolInputOf(answered?.input ?? call.input),
    };
    if (answered && "content" in answered) {
      return {
        key,
        use,
        result: {
          type: "tool_result",
          tool_use_id: key,
          content: mcpContentOf(answered.content),
          is_error: answered.isError === true,
          ...(isRecord(answered.structuredContent)
            ? { structuredContent: answered.structuredContent }
            : {}),
        },
      };
    }
    if (!program.settled) {
      return { key, use };
    }
    return {
      key,
      use,
      result: {
        type: "tool_result",
        tool_use_id: key,
        content:
          call.status === "completed"
            ? ""
            : (program.threw ?? CODE_MODE_UNSAID),
        is_error: call.status !== "completed",
      },
    };
  });
};

/** A tool call's result: its content, its metadata (bar a program's), and a question's outcome. */
export const toolResultOf = (
  id: string,
  tool: string,
  input: unknown,
  outcome:
    | { content?: readonly ContentBlock[]; metadata?: Record<string, unknown> }
    | { error: { message: string; type?: string } },
  failed: boolean
): ToolResultBlock => {
  if ("error" in outcome) {
    return {
      type: "tool_result",
      tool_use_id: id,
      content: errorText(outcome.error),
      is_error: true,
    };
  }
  const { metadata } = outcome;
  const structuredContent =
    tool !== CODE_MODE_TOOL && metadata && Object.keys(metadata).length > 0
      ? metadata
      : undefined;
  const question = questionResultOf(tool, input, metadata);
  return {
    type: "tool_result",
    tool_use_id: id,
    content: toolContentOf(outcome.content),
    // A program that threw ends completed, saying so in its metadata.
    is_error: failed || (tool === CODE_MODE_TOOL && metadata?.error === true),
    ...(structuredContent ? { structuredContent } : {}),
    ...(question ? { questionResult: question } : {}),
  };
};

/**
 * What a program ended on when it failed or threw, live or stored: a failure
 * is its error, and a throw ends `completed`, with `metadata.error` and its
 * words as the content.
 */
export const programThrew = (
  ended:
    | { error: { message: string; type?: string } }
    | { content?: readonly ContentBlock[]; metadata?: Record<string, unknown> }
): string | undefined => {
  if ("error" in ended) {
    return errorText(ended.error);
  }
  if (ended.metadata?.error !== true) {
    return;
  }
  const said = (ended.content ?? []).flatMap((block) =>
    block.type === "text" ? [block.text] : []
  );
  return said.join("\n\n") || undefined;
};

/** A tool block of a stored message as a program's state. */
const programOf = (block: ToolBlock): ProgramState => {
  const { state } = block;
  const threw =
    state.status === "completed" || state.status === "error"
      ? programThrew(state)
      : undefined;
  return {
    id: block.id,
    ...(block.state.status === "streaming"
      ? {}
      : { metadata: block.state.metadata }),
    settled:
      block.state.status === "completed" || block.state.status === "error",
    ...(threw === undefined ? {} : { threw }),
  };
};

/**
 * A compaction's failure as OpenCode typed it (`{type, message, status?}`,
 * `Session.StructuredError`): its type is the kind; anything else it threw
 * is `unknown`, in its own words.
 */
export const compactionFailure = (error: unknown): CompactionFailure => {
  const structured: Record<string, unknown> = isRecord(error) ? error : {};
  return typeof structured.message === "string"
    ? {
        kind: typeof structured.type === "string" ? structured.type : "unknown",
        message: structured.message,
        ...(typeof structured.status === "number"
          ? { status: structured.status }
          : {}),
      }
    : { kind: "unknown", message: errorText(error) };
};

/** How a compaction ended: whole, or failed, in its words and typed. */
type CompactionOutcome =
  | { result: "success" }
  | { result: "failed"; error: string; failure: CompactionFailure };

/** A compaction as the boundary frame the transcript draws, under its message's id live and read back alike. */
export const compactBoundary = (
  id: string,
  sessionId: string,
  reason: "auto" | "manual",
  timestamp: string | undefined,
  outcome?: CompactionOutcome
): NeutralSystemMessage => ({
  type: "system",
  subtype: "compact_boundary",
  uuid: id,
  session_id: sessionId,
  ...(timestamp ? { timestamp } : {}),
  compact_metadata: { trigger: reason, ...outcome },
});

/** How a stored compaction ended. */
const compactionOutcome = (
  message: SessionMessageCompaction
): CompactionOutcome | undefined => {
  if (message.status === "completed") {
    return { result: "success" };
  }
  return message.status === "failed"
    ? {
        result: "failed",
        error: errorText(message.error),
        failure: compactionFailure(message.error),
      }
    : undefined;
};

/** The id a compaction's summary row has: its compaction's, marked. */
export const summaryId = (compactionId: string): string =>
  `${compactionId}:summary`;

/** An entry of the transcript, with the fields every entry carries. */
const entry = (
  sessionKey: string,
  timestamp: string,
  row: Omit<
    SessionMessage,
    "session_id" | "parent_tool_use_id" | "parent_agent_id" | "timestamp"
  >
): SessionMessage => ({
  session_id: sessionKey,
  parent_tool_use_id: null,
  parent_agent_id: null,
  timestamp,
  ...row,
});

/**
 * Whether a window of the conversation may start at this message: the
 * reader's words (or anyone's sent in their place), the user entry the hub
 * resets a keep-alive's quiet at.
 */
export const opensTurn = (message: SessionMessageInfo): boolean =>
  message.type === "user" && !!message.text.trim();

/**
 * 2.0's projected messages → the neutral transcript entries the folder reads.
 * `waiting` are the sends OpenCode admitted and has yet to give the model
 * (`GET …/inbox`): each is a queued row after the stored ones. `copies` are
 * the originals of a fork's messages ({@link SessionMessage.copyOf}).
 */
// biome-ignore lint/complexity/noExcessiveCognitiveComplexity: one switch over every kind of projected message
export function toTranscript(
  sessionKey: string,
  messages: readonly SessionMessageInfo[],
  waiting: readonly SessionInboxInfo[] = [],
  copies: Readonly<Record<string, string>> = {}
): SessionMessage[] {
  const entries: SessionMessage[] = [];
  for (const message of messages) {
    // Every entry of a message carries when OpenCode created it; a tool
    // result, when its call completed.
    const timestamp = new Date(message.time.created).toISOString();
    switch (message.type) {
      case "user": {
        const content = toolContentOf([
          { type: "text", text: message.text },
          ...(message.files ?? []).map((file) => ({
            type: "file" as const,
            uri: `data:${file.mime};base64,${file.data}`,
            mime: file.mime,
          })),
        ]);
        // A sent message is keyed back to its send's uuid by the hub, which
        // was told this message id when the send was dispatched (`storedAs`).
        const copyOf = copies[message.id];
        entries.push(
          entry(sessionKey, timestamp, {
            type: "user",
            uuid: message.id,
            message: { role: "user", content },
            ...(copyOf ? { copyOf } : {}),
          })
        );
        break;
      }
      case "synthetic": {
        // CawCo's own stop of a session failing the same way again and again
        // (`noteStopped`), and its word that an MCP server did not connect
        // (`sayUnconnected`), read back as the lines the live stream drew. Any
        // other synthetic input is OpenCode's or a plugin's, not anyone's words.
        const meta = message.metadata;
        if (meta?.cawco === MCP_NOT_CONNECTED) {
          entries.push(
            entry(sessionKey, timestamp, {
              type: "system",
              uuid: message.id,
              message: {
                type: "system",
                subtype: MCP_NOT_CONNECTED,
                uuid: message.id,
                session_id: sessionKey,
                timestamp,
                mcp_server: String(meta.server),
                content: String(meta.line),
              },
            })
          );
        }
        if (meta?.cawco === REPEATED_FAILURE) {
          entries.push(
            entry(sessionKey, timestamp, {
              type: "system",
              uuid: message.id,
              message: {
                type: "system",
                subtype: REPEATED_FAILURE,
                uuid: message.id,
                session_id: sessionKey,
                timestamp,
                content: String(meta.words ?? ""),
              },
            })
          );
        }
        break;
      }
      case "compaction": {
        entries.push(
          entry(sessionKey, timestamp, {
            type: "system",
            uuid: message.id,
            message: compactBoundary(
              message.id,
              sessionKey,
              message.reason,
              timestamp,
              compactionOutcome(message)
            ),
          })
        );
        if (message.status === "completed" && message.summary) {
          entries.push(
            entry(sessionKey, timestamp, {
              type: "assistant",
              uuid: summaryId(message.id),
              message: {
                role: "assistant",
                content: [{ type: "text", text: message.summary }],
              },
              compactSummary: true,
            })
          );
        }
        break;
      }
      case "assistant": {
        entries.push(...assistantEntries(sessionKey, message, timestamp));
        break;
      }
      case "idle": {
        // A turn that failed or was stopped, read back as the result frame
        // the live stream closed it with: a reload draws the same line, and
        // the turn reads as ended rather than cut. A stop is the reader's own.
        if (message.outcome !== "succeeded") {
          const uuid = `${message.id}:result`;
          entries.push(
            entry(sessionKey, timestamp, {
              type: "system",
              uuid,
              message: {
                type: "result",
                uuid,
                session_id: sessionKey,
                ...(message.outcome === "interrupted"
                  ? { subtype: "aborted", is_error: false }
                  : {
                      subtype: "error_during_execution",
                      is_error: true,
                      errors: [
                        message.error
                          ? errorText(message.error)
                          : "The turn failed.",
                      ],
                    }),
              },
            })
          );
        }
        break;
      }
      // System updates, skill activations, user shells and switches of
      // agent, model or location: no one's words, and the live stream
      // draws none of them.
      case "agent-switched":
      case "location-switched":
      case "model-switched":
      case "shell":
      case "skill":
      case "system":
        break;
    }
  }
  for (const item of waiting) {
    if (item.type !== "user") {
      continue;
    }
    entries.push(
      entry(sessionKey, new Date(item.time.created).toISOString(), {
        type: "user",
        uuid: item.id,
        message: { role: "user", content: item.payload.text },
        queued: true,
      })
    );
  }
  return entries;
}

/** One assistant message: its blocks as one entry, then each tool's result. */
// biome-ignore lint/complexity/noExcessiveCognitiveComplexity: one pass over an assistant message's text, reasoning, tool and Code Mode blocks
function assistantEntries(
  sessionKey: string,
  message: SessionMessageAssistant,
  timestamp: string
): SessionMessage[] {
  const entries: SessionMessage[] = [];
  const blocks: NeutralAssistantBlock[] = [];
  for (const block of message.content) {
    if (block.type === "text") {
      blocks.push({ type: "text", text: block.text });
    } else if (block.type === "reasoning") {
      blocks.push({ type: "thinking", thinking: block.text });
    } else {
      blocks.push({
        type: "tool_use",
        id: block.id,
        name: toolNameOf(block.name),
        input: toolInputOf(block.state.input),
      });
      if (block.name === CODE_MODE_TOOL) {
        blocks.push(...codeModeCalls(programOf(block)).map(({ use }) => use));
      }
    }
  }
  if (blocks.length) {
    entries.push(
      entry(sessionKey, timestamp, {
        type: "assistant",
        uuid: message.id,
        message: {
          role: "assistant",
          model: `${message.model.providerID}/${message.model.id}`,
          content: blocks,
        },
        ...(message.time.completed &&
        message.finish === "stop" &&
        !message.error
          ? { turnEnd: true as const }
          : {}),
      })
    );
  }
  for (const block of message.content) {
    if (block.type !== "tool") {
      continue;
    }
    const ended = block.time.completed
      ? new Date(block.time.completed).toISOString()
      : timestamp;
    if (block.name === CODE_MODE_TOOL) {
      for (const { key, result } of codeModeCalls(programOf(block))) {
        if (result) {
          entries.push(
            entry(sessionKey, ended, {
              type: "user",
              uuid: `${message.id}:${key}`,
              message: { role: "user", content: [result] },
            })
          );
        }
      }
    }
    const { state } = block;
    if (state.status !== "completed" && state.status !== "error") {
      continue;
    }
    entries.push(
      entry(sessionKey, ended, {
        type: "user",
        uuid: `${message.id}:${block.id}`,
        message: {
          role: "user",
          content: [
            toolResultOf(
              block.id,
              block.name,
              state.input,
              state.status === "completed"
                ? {
                    content: state.content,
                    metadata: state.metadata,
                  }
                : { error: state.error },
              state.status === "error"
            ),
          ],
        },
      })
    );
  }
  return entries;
}
