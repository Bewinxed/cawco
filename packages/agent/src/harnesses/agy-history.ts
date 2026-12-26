/**
 * An Antigravity conversation as a transcript, read from the file agy
 * writes for it: `<app-data>/brain/<id>/.system_generated/logs/
 * transcript_full.jsonl`, the path its hooks are handed as
 * `transcriptPath`. One step a line, appended and never rewritten
 * (the project's `assets/b5b3ca96/REPORT.md` §4, `assets/b3380ec3/
 * agy-harness-parity.md` §P-m):
 *
 * - `USER_INPUT` (`USER_EXPLICIT`): the person's words inside
 *   `<USER_REQUEST>`, agy's own metadata after them.
 * - `PLANNER_RESPONSE` (`MODEL`): the model's thinking, its reply and its
 *   tool calls, by name and arguments, with no id.
 * - `GENERIC` (`MODEL`): one tool call's result, in the order of the calls
 *   before it; `RUNNING` for a command moved to the background or a timer,
 *   whose end is a later `SYSTEM_MESSAGE` from `<conversation>/task-<n>`.
 * - `SYSTEM_MESSAGE` (`SYSTEM`): a background command's end, a wake-up's
 *   prompt, agy's own notices and reminders.
 * - `CHECKPOINT` (`SYSTEM`): a compaction, its summary whole, the person's
 *   `/compact` or agy's own ({@link compactions}).
 * - `ERROR_MESSAGE` (`SYSTEM`): an error agy ended a turn on.
 *
 * A background command or a timer's result is drawn where it ended, as the
 * live stream draws it (agy's `tool_call_update completed` comes then), so
 * a transcript read back and the live one agree. CawCo's own stops of the
 * conversation (agy-notes.ts) are drawn where they happened.
 *
 * A call reads by how agy ended it, as it does live ({@link stepResult}).
 * One it ended without a step reads {@link agyWords.callCancelled}: agy writes no step for a call a cancel or its own end
 * stopped, a timer, a command in the background or one part-way
 * (`assets/b61a7f1b/REPORT.md` §3). Such a call is closed at the first of:
 * a cancel CawCo noted (agy-notes.ts `cancels`), after the last step agy
 * had made when it was sent; agy's notice that it stopped its background
 * tasks (`[Notice] All your subagents and background tasks have been
 * stopped due to …`, written after the next prompt's step,
 * `assets/b5b3ca96/REPORT.md` §3, §8), before that prompt; and, for a call
 * that had not moved to the background, the next prompt.
 */
import { readFile } from "node:fs/promises";
import { unlessGone } from "@cawco/core/absent";
import { commandIn } from "@cawco/core/injected";
import {
  type NeutralSystemMessage,
  type NeutralUserMessage,
  REPEATED_FAILURE,
  type SessionMessage,
} from "@cawco/core/session-messages";
import type { TranscriptWindow, WindowAsk } from "@cawco/core/transcript-types";
import { agyWords } from "@cawco/core/words/agy";
import { Option, Schema } from "effect";
import type { TranscriptSpan } from "../harness";
import { withoutHookNotice } from "./agy-frames";
import { windowOf } from "./codex-history";
import { interruptedEntry } from "./interrupted-entry";

const ToolCallSchema = Schema.Struct({
  name: Schema.String,
  args: Schema.optional(Schema.Record(Schema.String, Schema.Unknown)),
});

const StepSchema = Schema.Struct({
  step_index: Schema.Number,
  source: Schema.optional(Schema.String),
  type: Schema.String,
  status: Schema.optional(Schema.String),
  created_at: Schema.optional(Schema.String),
  content: Schema.optional(Schema.String),
  thinking: Schema.optional(Schema.String),
  model: Schema.optional(Schema.String),
  error: Schema.optional(Schema.String),
  input_tokens: Schema.optional(Schema.Number),
  tool_calls: Schema.optional(Schema.Array(ToolCallSchema)),
});

/** One step of agy's transcript. */
export type AgyStep = typeof StepSchema.Type;

const decodeStep = Schema.decodeUnknownOption(
  Schema.fromJsonString(StepSchema)
);

/** Every step of the file `text`, in order; a line that is no step (one cut off as agy writes it) is passed by. */
export const agySteps = (text: string): AgyStep[] =>
  text
    .split("\n")
    .flatMap((line) => (line.trim() ? Option.toArray(decodeStep(line)) : []));

const USER_REQUEST = /<USER_REQUEST>\n?([\s\S]*?)\n?<\/USER_REQUEST>/u;

/** The person's own words of a `USER_INPUT` step: what `<USER_REQUEST>` holds, without agy's metadata. */
export const agyRequestOf = (content: string): string =>
  USER_REQUEST.exec(content)?.[1] ?? content;

/** A compaction agy made: its `CHECKPOINT` step, and whether a `/compact` asked for it. */
interface AgyCompaction {
  readonly step: AgyStep;
  readonly trigger: "auto" | "manual";
}

/**
 * The compactions among `steps`, oldest first. agy says none over ACP, even
 * to a client that takes `compaction_update` (1.6.4): its step is their one
 * word, written before the prompt that asked is answered. One that comes
 * before any reply to a prompt that opens with `/compact` is that prompt's.
 */
export const compactions = (steps: readonly AgyStep[]): AgyCompaction[] => {
  let asked = false;
  return steps.flatMap((step) => {
    if (step.type === "USER_INPUT") {
      asked = commandIn(agyRequestOf(step.content ?? ""))?.name === "compact";
    } else if (step.type === "PLANNER_RESPONSE") {
      asked = false;
    } else if (step.type === "CHECKPOINT") {
      const trigger = asked ? "manual" : "auto";
      asked = false;
      return [{ step, trigger }];
    }
    return [];
  });
};

/** A compaction of conversation `sessionId` as its transcript's two rows, live and read back: its boundary, with how full the context was, and its summary. */
export const compactionRows = (
  sessionId: string,
  { step, trigger }: AgyCompaction
): { boundary: NeutralSystemMessage; summary: NeutralUserMessage } => {
  const row = stepRow(sessionId, step.step_index);
  const at = step.created_at
    ? { timestamp: new Date(step.created_at).toISOString() }
    : {};
  return {
    boundary: {
      type: "system",
      subtype: "compact_boundary",
      uuid: `${row}:boundary`,
      session_id: sessionId,
      ...at,
      compact_metadata: {
        trigger,
        ...(step.input_tokens === undefined
          ? {}
          : { pre_tokens: step.input_tokens }),
      },
    },
    summary: {
      type: "user",
      uuid: row,
      ...at,
      compactSummary: true,
      message: { role: "user", content: step.content ?? "" },
    },
  };
};

/** A `SYSTEM_MESSAGE`'s sender and what it says (`[Message] … sender=<s> priority=<p> content=<c>`). */
const SYSTEM_SAYS =
  /\[Message\][^\n]*?sender=(\S+) priority=\S+ content=([\s\S]*?)\n?<\/SYSTEM_MESSAGE>/u;

/** agy's notice that a cancel or its restart stopped every background task, as `SYSTEM_SAYS`'s content opens. */
const TASKS_STOPPED =
  /^\[Notice\] All your subagents and background tasks have been stopped/u;

/** When a `SYSTEM_MESSAGE` was sent, as its `[Message]` line names it. */
const SAID_AT = /\[Message\] timestamp=(\S+)/u;

/** A background command's end, as its `SYSTEM_MESSAGE` opens. */
const TASK_ENDED = /^Task id "[^"]*" finished with result:\n?/u;

/** The task a `RUNNING` result moved to the background, as its words name it. */
const TASK_STARTED = /task id: (\S+\/task-\d+)/u;

/** The task a call's result step moved to the background (a command, a timer), whose end is a later step ({@link taskEnd}); none for a result that is whole. */
export const backgroundTask = (step: AgyStep): string | undefined =>
  step.type === "GENERIC" && step.status === "RUNNING"
    ? TASK_STARTED.exec(step.content ?? "")?.[1]
    : undefined;

/** A background task's end, a command's or a timer's (a wake-up's prompt), as a `SYSTEM_MESSAGE` from it says it: the task and its result. */
export const taskEnd = (
  step: AgyStep
): { readonly task: string; readonly words: string } | undefined => {
  if (step.type !== "SYSTEM_MESSAGE") {
    return undefined;
  }
  const said = SYSTEM_SAYS.exec(step.content ?? "");
  const task = said?.[1];
  return task?.includes("/task-")
    ? {
        task,
        words: withoutHookNotice(
          (said?.[2] ?? "").replace(TASK_ENDED, "").trim()
        ),
      }
    : undefined;
};

/** When a call ran, which agy 1.5.29 writes ahead of its result: the step's own `created_at`, none of what the call said. */
const RAN_AT = /^Created At: [^\n]*\nCompleted At: [^\n]*\n/u;

/**
 * A call's result step that is whole, as its result, by how it ended: what
 * agy refused before it ran (`INVALID`: its arguments, a tool it has not),
 * in agy's words; one that failed (`ERROR`), its
 * error; one stopped part-way (`CANCELED`); else what it said, without
 * CawCo's notice.
 */
export const stepResult = (
  step: AgyStep
): { readonly content: string; readonly isError: boolean } => {
  const said = withoutHookNotice((step.content ?? "").replace(RAN_AT, ""));
  switch (step.status ?? "") {
    case "INVALID":
      return {
        content: agyWords.callRefused(step.error ?? said),
        isError: true,
      };
    case "ERROR":
      return {
        content: withoutHookNotice(step.error ?? said),
        isError: true,
      };
    case "CANCELED":
      return { content: agyWords.callCancelled, isError: true };
    default:
      return { content: said, isError: false };
  }
};

/**
 * What agy wrote of each of `calls` it refused before it ran, by the call's
 * id: it says no end of one over ACP, and runs no hook on it. `steps` may
 * open anywhere before them.
 */
export const refusedCalls = (
  steps: readonly AgyStep[],
  calls: readonly AgyNamedCall[]
): ReadonlyMap<string, string> => {
  const left = [...calls];
  const refused = new Map<string, string>();
  let awaiting: (string | undefined)[] = [];
  for (const step of steps) {
    if (step.type === "PLANNER_RESPONSE") {
      awaiting = (step.tool_calls ?? []).map(({ name }) =>
        takeCall(left, name, step.step_index)
      );
    } else if (step.type === "GENERIC") {
      const id = awaiting.shift();
      if (id && step.status === "INVALID") {
        refused.set(id, stepResult(step).content);
      }
    }
  }
  return refused;
};

/** One cancel CawCo made of the conversation's turn (agy-notes.ts `AgyNote.cancels`): when, and the last step agy had made then. */
interface AgyCancel {
  readonly after: number;
  readonly at: number;
  /** The last step agy had made before the turn it cut began; none on one noted before this was. */
  readonly from?: number;
}

/** The name of the row a cancel sent `at` leaves in conversation `sessionId`: its turn's result, live and read back. */
export const cancelRow = (sessionId: string, at: number): string =>
  `agy-${sessionId}-cancel-${at}`;

/** One stop CawCo made of the conversation (agy-notes.ts `AgyNote.stops`). */
interface AgyStop {
  readonly at: number;
  readonly words: string;
}

/** One call of the conversation as its live row named it (agy-notes.ts `AgyNote.calls`). */
export interface AgyNamedCall {
  readonly after: number;
  /** The ask about it was denied. */
  readonly denied?: true;
  readonly id: string;
  readonly name: string;
}

/** What the reader needs of the conversation beyond its steps. */
interface ReadAs {
  readonly calls?: readonly AgyNamedCall[];
  readonly cancels?: readonly AgyCancel[];
  readonly sessionId: string;
  readonly stops?: readonly AgyStop[];
}

const entry = (
  sessionId: string,
  type: SessionMessage["type"],
  uuid: string,
  message: unknown,
  at: string | undefined,
  extra: Partial<SessionMessage> = {}
): SessionMessage => ({
  type,
  uuid,
  session_id: sessionId,
  message,
  parent_tool_use_id: null,
  parent_agent_id: null,
  ...(at ? { timestamp: new Date(at).toISOString() } : {}),
  ...extra,
});

/** A tool call's result. */
const resultEntry = (
  sessionId: string,
  uuid: string,
  toolUseId: string,
  content: string,
  isError: boolean,
  at: string | undefined
): SessionMessage =>
  entry(
    sessionId,
    "user",
    uuid,
    {
      role: "user",
      content: [
        {
          type: "tool_result",
          tool_use_id: toolUseId,
          content,
          is_error: isError,
        },
      ],
    },
    at
  );

/** CawCo's stop of the conversation, as the live stream drew it. */
const stopEntry = (sessionId: string, stop: AgyStop): SessionMessage => {
  const uuid = `cawco-stop-${stop.at}`;
  return entry(
    sessionId,
    "system",
    uuid,
    {
      type: "system",
      subtype: REPEATED_FAILURE,
      uuid,
      session_id: sessionId,
      content: stop.words,
    },
    new Date(stop.at).toISOString()
  );
};

/** What a read carries from one step to the next. */
interface Reading {
  /** The calls of the last response whose results have not come yet, in order. */
  awaiting: string[];
  /** The calls' live names not met yet, in the order they were made. */
  readonly calls: AgyNamedCall[];
  /** The conversation's compactions, by the index of their step. */
  readonly compactions: ReadonlyMap<number, AgyCompaction>;
  /** The calls whose ask was denied, by their live names. */
  readonly denied: ReadonlySet<string>;
  readonly entries: SessionMessage[];
  /** Where the last prompt's entry stands in {@link entries}: what a notice written after it closes goes before it. */
  input: number | undefined;
  /** When the last step was made. */
  lastAt: string | undefined;
  readonly sessionId: string;
  /** The calls moved to the background, by agy's task id. */
  readonly tasks: Map<string, string>;
}

/** A call agy ended with no result written, as its result {@link agyWords.callCancelled}. */
const cancelledEntry = (
  read: Reading,
  toolUseId: string,
  at: string | undefined
): SessionMessage =>
  resultEntry(
    read.sessionId,
    `${toolUseId}:result`,
    toolUseId,
    read.denied.has(toolUseId) ? agyWords.callDenied : agyWords.callCancelled,
    true,
    at
  );

/** Every call still running closed as cancelled, `before` the entry at that place, else last; `tasks` too, the calls moved to the background. */
const cutOff = (
  read: Reading,
  at: string | undefined,
  { tasks, before }: { tasks: boolean; before?: number }
): void => {
  const cut = [...read.awaiting, ...(tasks ? read.tasks.values() : [])];
  read.awaiting = [];
  if (tasks) {
    read.tasks.clear();
  }
  const closed = cut.map((toolUseId) => cancelledEntry(read, toolUseId, at));
  read.entries.splice(before ?? read.entries.length, 0, ...closed);
  if (
    before !== undefined &&
    read.input !== undefined &&
    read.input >= before
  ) {
    read.input += closed.length;
  }
};

const userInput = (read: Reading, step: AgyStep, id: string): void => {
  // A call of the last response with no result yet was cut off part-way.
  cutOff(read, read.lastAt, { tasks: false });
  read.input = read.entries.length;
  read.entries.push(
    entry(
      read.sessionId,
      "user",
      id,
      { role: "user", content: agyRequestOf(step.content ?? "") },
      step.created_at
    )
  );
};

/** The live id of a call of `tool` that step `index` made, off `calls` in the order they were made; none when none names it. */
const takeCall = (
  calls: AgyNamedCall[],
  tool: string,
  index: number
): string | undefined => {
  const at = calls.findIndex(
    ({ after, name }) => after < index && name === tool
  );
  // Those before it were never written.
  return at < 0 ? undefined : calls.splice(0, at + 1).at(-1)?.id;
};

const plannerResponse = (read: Reading, step: AgyStep, id: string): void => {
  const { sessionId, entries } = read;
  const at = step.created_at;
  const calls = step.tool_calls ?? [];
  if (step.thinking) {
    entries.push(
      entry(
        sessionId,
        "assistant",
        thinkingRow(id),
        {
          role: "assistant",
          content: [{ type: "thinking", thinking: step.thinking }],
        },
        at
      )
    );
  }
  if (step.content) {
    entries.push(
      entry(
        sessionId,
        "assistant",
        id,
        {
          role: "assistant",
          ...(step.model ? { model: step.model } : {}),
          content: [{ type: "text", text: step.content }],
        },
        at,
        calls.length === 0 ? { turnEnd: true } : {}
      )
    );
  }
  const ids = calls.map(
    (call, index) =>
      // One no live row names has CawCo's own id.
      takeCall(read.calls, call.name, step.step_index) ?? `${id}-${index}`
  );
  read.awaiting = [...ids];
  calls.forEach((call, index) => {
    const toolUseId = ids[index] ?? `${id}-${index}`;
    entries.push(
      entry(
        sessionId,
        "assistant",
        `${toolUseId}:call`,
        {
          role: "assistant",
          content: [
            {
              type: "tool_use",
              id: toolUseId,
              name: call.name,
              input: { ...call.args },
            },
          ],
        },
        at
      )
    );
  });
};

const toolResult = (read: Reading, step: AgyStep): void => {
  const toolUseId = read.awaiting.shift();
  if (!toolUseId) {
    return;
  }
  const task = backgroundTask(step);
  if (task) {
    // Drawn where it ends ({@link systemMessage}).
    read.tasks.set(task, toolUseId);
    return;
  }
  const { content, isError } = stepResult(step);
  read.entries.push(
    resultEntry(
      read.sessionId,
      `${toolUseId}:result`,
      toolUseId,
      isError && read.denied.has(toolUseId) ? agyWords.callDenied : content,
      isError,
      step.created_at
    )
  );
};

/**
 * A background command's end or a wake-up, as its call's result; agy's
 * notice that it stopped its background tasks, each of them as cancelled,
 * before the prompt the notice follows; agy's other notices and reminders
 * to its model, nothing.
 */
const systemMessage = (read: Reading, step: AgyStep, id: string): void => {
  const said = SYSTEM_SAYS.exec(step.content ?? "");
  if (said?.[1] === "system" && TASKS_STOPPED.test(said[2] ?? "")) {
    const stamp = SAID_AT.exec(step.content ?? "")?.[1];
    cutOff(read, stamp ?? step.created_at, {
      tasks: true,
      ...(read.input === undefined ? {} : { before: read.input }),
    });
    return;
  }
  const ended = taskEnd(step);
  if (!ended) {
    return;
  }
  const { task: sender, words } = ended;
  const toolUseId = read.tasks.get(sender);
  if (toolUseId) {
    read.tasks.delete(sender);
    read.entries.push(
      resultEntry(
        read.sessionId,
        `${toolUseId}:result`,
        toolUseId,
        words,
        false,
        step.created_at
      )
    );
    return;
  }
  // A task whose start this read did not see (a compaction between).
  read.entries.push(
    entry(
      read.sessionId,
      "system",
      id,
      {
        type: "system",
        subtype: "task_notification",
        uuid: id,
        session_id: read.sessionId,
        task_id: sender,
        status: "completed",
        summary: words,
      },
      step.created_at
    )
  );
};

const checkpoint = (read: Reading, step: AgyStep, id: string): void => {
  const made = read.compactions.get(step.step_index);
  if (!made) {
    return;
  }
  const { boundary, summary } = compactionRows(read.sessionId, made);
  read.awaiting = [];
  read.entries.push(
    entry(
      read.sessionId,
      "system",
      `${id}:boundary`,
      boundary,
      step.created_at
    ),
    entry(read.sessionId, "user", id, summary.message, step.created_at, {
      compactSummary: true,
    })
  );
};

const errorMessage = (read: Reading, step: AgyStep, id: string): void => {
  const words = step.error ?? step.content ?? "";
  read.entries.push(
    entry(
      read.sessionId,
      "assistant",
      id,
      { role: "assistant", content: [{ type: "text", text: words }] },
      step.created_at,
      { error: words }
    )
  );
};

/** Each step type's rows; a type agy 1.5.18 does not write has none. */
const STEP_ROWS: Readonly<
  Record<string, (read: Reading, step: AgyStep, id: string) => void>
> = {
  USER_INPUT: userInput,
  PLANNER_RESPONSE: plannerResponse,
  GENERIC: toolResult,
  SYSTEM_MESSAGE: systemMessage,
  CHECKPOINT: checkpoint,
  ERROR_MESSAGE: errorMessage,
};

/**
 * The name of the row step `index` of conversation `sessionId` is drawn as:
 * its prompt, its reply's words, its notice. It names the conversation, as
 * agy numbers every one's steps from 0 and the hub finds a send by its row's
 * name alone (core `NeutralSystemMessage.storedAs`).
 */
export const stepRow = (sessionId: string, index: number): string =>
  `agy-${sessionId}-${index}`;

/** The name of the row of what the model thought in the reply {@link stepRow} names. */
export const thinkingRow = (row: string): string => `${row}:thinking`;

/**
 * The steps as transcript entries, oldest first, every compaction where it
 * happened. Each row has the name its live one had, so a transcript read
 * again finds the rows it was drawn as: agy names a part of its reply by its
 * step live too (agy-runtime.ts {@link stepRow}). It stores no call's id:
 * one CawCo's note names (`calls`) has its live one, any other is CawCo's
 * own (`agy-<conversation>-<step>-<n>`), and a call's results follow in their order.
 */
export const agyEntries = (
  steps: readonly AgyStep[],
  as: ReadAs
): SessionMessage[] => {
  const read: Reading = {
    sessionId: as.sessionId,
    entries: [],
    awaiting: [],
    calls: [...(as.calls ?? [])],
    compactions: new Map(
      compactions(steps).map((made) => [made.step.step_index, made])
    ),
    denied: new Set(
      (as.calls ?? []).flatMap(({ denied, id }) => (denied ? [id] : []))
    ),
    input: undefined,
    lastAt: undefined,
    tasks: new Map(),
  };
  const stops = [...(as.stops ?? [])].sort((a, b) => a.at - b.at);
  const stopsUntil = (until: number) => {
    while (stops.length > 0 && (stops[0]?.at ?? until) <= until) {
      const stop = stops.shift();
      if (stop) {
        read.entries.push(stopEntry(as.sessionId, stop));
      }
    }
  };
  // A cancel is placed by the last step agy had made when it was sent, as a
  // step's time is whole seconds: a prompt sent in the cancel's own second
  // is after it.
  const cancels = [...(as.cancels ?? [])].sort((a, b) => a.after - b.after);
  const cancelsBefore = (index: number) => {
    while (cancels.length > 0 && (cancels[0]?.after ?? index) < index) {
      const cancel = cancels.shift();
      if (cancel) {
        cutOff(read, new Date(cancel.at).toISOString(), { tasks: true });
      }
    }
  };
  // The line of a turn a cancel cut stands at that turn's end: before the
  // next prompt after its own, whose step agy may write only once the cancel
  // was sent.
  const lines = cancels.flatMap(({ at, from }) =>
    from === undefined ? [] : [{ at, from, begun: false }]
  );
  const linesBefore = (index: number) => {
    for (const line of lines.filter(({ begun }) => begun)) {
      lines.splice(lines.indexOf(line), 1);
      read.entries.push(
        interruptedEntry(
          as.sessionId,
          cancelRow(as.sessionId, line.at),
          new Date(line.at).toISOString()
        )
      );
    }
    for (const line of lines) {
      line.begun = line.from < index;
    }
  };
  for (const step of steps) {
    const at = step.created_at ? Date.parse(step.created_at) : Number.NaN;
    if (!Number.isNaN(at)) {
      stopsUntil(at);
    }
    cancelsBefore(step.step_index);
    if (step.type === "USER_INPUT") {
      linesBefore(step.step_index);
    }
    STEP_ROWS[step.type]?.(read, step, stepRow(as.sessionId, step.step_index));
    read.lastAt = step.created_at ?? read.lastAt;
  }
  stopsUntil(Number.POSITIVE_INFINITY);
  cancelsBefore(Number.POSITIVE_INFINITY);
  linesBefore(Number.POSITIVE_INFINITY);
  return read.entries;
};

/** The steps of the transcript at `path`; none when it is not there. */
export const readAgySteps = async (path: string): Promise<AgyStep[]> =>
  agySteps(await readFile(path, "utf8").catch(unlessGone("")));

/**
 * The span asked of `entries`: `whole`, every one; `chain`, what the model
 * holds now, from its last compaction's summary on.
 */
export const agySpan = (
  entries: SessionMessage[],
  span: TranscriptSpan
): SessionMessage[] => {
  if (span === "whole") {
    return entries;
  }
  const last = entries.findLastIndex((one) => one.compactSummary);
  return last >= 0 ? entries.slice(last) : entries;
};

/** The window `ask` names of `entries`, widened back to a turn's start (codex-history.ts `windowOf`). */
export const agyWindow = (
  entries: SessionMessage[],
  ask: WindowAsk
): TranscriptWindow => windowOf(entries, ask);
