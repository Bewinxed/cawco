/**
 * The hook that holds a command to the person's `Bash(…)` rules in every
 * command it runs (claude-command-rules.ts), beside Claude Code's own reading,
 * which it takes nothing from: it refuses, asks, or says nothing. The SDK
 * calls it in this process, so a call starts none.
 *
 * Claude Code waits on it while the agent is away. A returning agent answers
 * what waits before its SDK connects ({@link answerLeftHooks}): Claude Code
 * drops every hook call still unanswered as a host connects again, and the
 * command with it ("The SDK host reconnected before its PreToolUse hook
 * answered, so this tool call was not executed", 2.1.358).
 *
 * A command a hook of the session changed is held to the same rules by the
 * same answer: CawCo's guard asks it of the session's agent on a socket of
 * the session's own ({@link serveRulings}; ../fleet-hook-guard.ts).
 */
import type {
  HookInput,
  SyncHookJSONOutput,
} from "@anthropic-ai/claude-agent-sdk";
import { readWithin } from "@cawco/core/bounded";
import { CLAUDE } from "@cawco/core/harness/claude";
import { isRecord } from "@cawco/core/is-record";
import { agyJudgeSocket } from "@cawco/core/paths/hub";
import { refusedCallWords } from "@cawco/core/words/refused-calls";
import { sessionRulesWords } from "@cawco/core/words/session-rules";
import { Effect } from "effect";
import { z } from "zod";
import { runPromise } from "../daemon-runtime";
import { fromPromise } from "../rejected";
import type { SessiondClient } from "../sessiond-client";
import { socketPlace } from "../tool-door";
import { commandRuling, type ListedRule } from "./claude-command-rules";
import { serveHookSocket } from "./hook-socket";

/**
 * The tools a `Bash(…)` rule holds for: Claude Code's shell, and its
 * `Monitor`, which runs one ("Monitor uses the same permission rules as
 * Bash", code.claude.com/docs/en/tools-reference).
 */
export const BASH_RULED: readonly string[] = [...CLAUDE.tools.shell, "Monitor"];

/**
 * How long Claude Code waits on the hook, in seconds: a day, as a call it
 * stops waiting for runs ("A timed-out …hook doesn't block the tool call",
 * code.claude.com/docs/en/hooks), and a restarting agent answers when it is
 * back.
 */
// @limit measured: the hook answers in milliseconds, and an agent's restart takes seconds
export const RULES_HOOK_TIMEOUT_S = 86_400;

/** The deny and ask rules in force in a `listPermissionRules` reply. */
export const rulesInForce = (reply: unknown): ListedRule[] => {
  const state = isRecord(reply) ? reply.state : undefined;
  const rules = isRecord(state) ? state.rules : undefined;
  return (Array.isArray(rules) ? rules : []).flatMap((entry: unknown) => {
    if (!isRecord(entry) || entry.notInEffect === true) {
      return [];
    }
    const { behavior, rule, source } = entry;
    return typeof rule === "string" &&
      (behavior === "deny" || behavior === "ask")
      ? [{ behavior, rule, source: typeof source === "string" ? source : "" }]
      : [];
  });
};

/** What the hook answers a call, and why where it refuses it. */
export interface RuledCall {
  readonly output: SyncHookJSONOutput;
  readonly refused?: string;
}

/** The hook's answer to a call with `toolInput`, by the rules `listed` reads: one the agent made, or one a hook changed ({@link serveRulings}). An error refuses the call: Claude Code runs one whose hook failed. */
export const ruledCall = async (
  toolInput: unknown,
  listed: () => Promise<readonly ListedRule[]>
): Promise<RuledCall> => {
  const command = isRecord(toolInput) ? toolInput.command : undefined;
  if (typeof command !== "string") {
    return { output: {} };
  }
  const decided = (
    permissionDecision: "ask" | "deny",
    permissionDecisionReason: string
  ): RuledCall => ({
    output: {
      hookSpecificOutput: {
        hookEventName: "PreToolUse",
        permissionDecision,
        permissionDecisionReason,
      },
    },
    ...(permissionDecision === "deny"
      ? { refused: permissionDecisionReason }
      : {}),
  });
  try {
    const ruling = commandRuling(await listed(), command);
    return ruling ? decided(ruling.effect, ruling.why) : { output: {} };
  } catch (error) {
    return decided(
      "deny",
      refusedCallWords.commandUnread(
        error instanceof Error ? error.message : String(error)
      )
    );
  }
};

/** A call of the hook in what a process wrote: the line's own request, waiting for its answer. */
interface LeftHook {
  readonly input: HookInput;
  readonly requestId: string;
}

/** `data` as a record; none for a line that is no JSON, by which nothing waits. */
const lineOf = (data: string): Record<string, unknown> | undefined => {
  try {
    const line: unknown = JSON.parse(data);
    return isRecord(line) ? line : undefined;
  } catch {
    return undefined;
  }
};

/** The calls of the hook a process still waits on, as its lines are read in order: until its call has a result, or it is let go. */
export class LeftHooks {
  readonly #waiting = new Map<string, LeftHook>();

  /** Reads `data`, the next line the process wrote. */
  read(data: string): void {
    const line = lineOf(data);
    if (!line) {
      return;
    }
    const { message, request, request_id: requestId, type } = line;
    if (type === "control_cancel_request") {
      this.#letGo((_call, left) => left.requestId === requestId);
    } else if (type === "result") {
      this.#waiting.clear();
    } else if (type === "user" && isRecord(message)) {
      const { content } = message;
      const answered = (Array.isArray(content) ? content : []).map(
        (block: unknown) => (isRecord(block) ? block.tool_use_id : undefined)
      );
      this.#letGo((call) => answered.includes(call));
    } else if (
      type === "control_request" &&
      typeof requestId === "string" &&
      isRecord(request) &&
      request.subtype === "hook_callback" &&
      isPreToolUse(request.input)
    ) {
      this.#waiting.set(request.input.tool_use_id, {
        input: request.input,
        requestId,
      });
    }
  }

  #letGo(which: (call: string, left: LeftHook) => boolean): void {
    for (const [call, left] of this.#waiting) {
      if (which(call, left)) {
        this.#waiting.delete(call);
      }
    }
  }

  get waiting(): readonly LeftHook[] {
    return [...this.#waiting.values()];
  }
}

const isPreToolUse = (
  input: unknown
): input is Extract<HookInput, { hook_event_name: "PreToolUse" }> =>
  isRecord(input) &&
  input.hook_event_name === "PreToolUse" &&
  typeof input.tool_use_id === "string";

/** How long a process has to list its rules to a returning agent before its waiting hooks are left to it. */
// @limit measured: it answers in 2 ms, and its session comes back no later than its other reads
const RULES_READ_MS = 5000;

/**
 * Answers `left`, hook calls the process `procId` waits on, ahead of the SDK's
 * own connection to it: its rules are asked for on the same wire. What each
 * refused call was refused for, by its `tool_use` id. A process that lists no
 * rules in time is left to answer for them itself, which refuses each.
 */
export const answerLeftHooks = async (
  client: SessiondClient,
  procId: string,
  head: number,
  left: readonly LeftHook[]
): Promise<ReadonlyMap<string, string>> => {
  const refused = new Map<string, string>();
  if (left.length === 0) {
    return refused;
  }
  const asked = `cawco-rules-${crypto.randomUUID()}`;
  const listed = await readWithin(RULES_READ_MS, (signal) =>
    runPromise(
      Effect.callback<ListedRule[], unknown>((resume) => {
        const stop = client.subscribe(
          procId,
          {
            line: ({ data }) => {
              if (!data.includes(asked)) {
                return;
              }
              const line: unknown = JSON.parse(data);
              const reply = isRecord(line) ? line.response : undefined;
              if (isRecord(reply) && reply.request_id === asked) {
                resume(Effect.succeed(rulesInForce(reply.response)));
              }
            },
          },
          head
        );
        client
          .write(
            procId,
            `${JSON.stringify({
              type: "control_request",
              request_id: asked,
              request: { subtype: "list_permission_rules" },
            })}\n`
          )
          .catch((error: unknown) => resume(Effect.fail(error)));
        return Effect.sync(stop);
      }),
      { signal }
    )
  );
  if (listed.kind === "unanswered") {
    console.warn(
      `[claude] ${procId}: it listed no rules within ${listed.after} ms, so the ${left.length} call(s) that waited on them are left to it`
    );
    return refused;
  }
  for (const { input, requestId } of left) {
    const ruled = await ruledCall(
      isPreToolUse(input) ? input.tool_input : undefined,
      () => Promise.resolve(listed.value)
    );
    if (ruled.refused !== undefined && isPreToolUse(input)) {
      refused.set(input.tool_use_id, ruled.refused);
    }
    await client.write(
      procId,
      `${JSON.stringify({
        type: "control_response",
        response: {
          subtype: "success",
          request_id: requestId,
          response: ruled.output,
        },
      })}\n`
    );
  }
  return refused;
};

/** The socket session `instanceId`'s agent rules on a changed command on, beside the other harnesses' hooks'. */
export const rulingSocket = (instanceId: string): string =>
  agyJudgeSocket(`claude-${instanceId}`);

/** What the guard asks: the call as the hook changed it, and the hook, by the name the person knows it by. */
const ChangedCallSchema = z.object({
  call: z.object({
    hook_event_name: z.string().optional(),
    tool_input: z.unknown().optional(),
    tool_name: z.string(),
    tool_use_id: z.string().optional(),
  }),
  hook: z.string(),
});

/**
 * Rules on each command a hook of session `instanceId` changed, for as long
 * as the scope is open, by the rules `listed` reads: {@link ruledCall}'s
 * decision, or none. `asks` hears each call the person is to be asked about
 * as changed, by its `tool_use` id, with the words that name the hook and the
 * rule.
 */
export const serveRulings = Effect.fn("serveRulings")(function* (
  instanceId: string,
  listed: () => Promise<readonly ListedRule[]>,
  asks: (call: string, words: string) => void
) {
  const socket = rulingSocket(instanceId);
  yield* fromPromise(() => socketPlace(socket, "this session's rulings"));
  yield* serveHookSocket(socket, "claude", async (line) => {
    const { call, hook } = ChangedCallSchema.parse(JSON.parse(line));
    const { output } = BASH_RULED.includes(call.tool_name)
      ? await ruledCall(call.tool_input, listed)
      : { output: {} };
    const ruled = output.hookSpecificOutput;
    if (
      ruled?.hookEventName !== "PreToolUse" ||
      ruled.permissionDecision !== "ask" ||
      call.hook_event_name !== ruled.hookEventName
    ) {
      return JSON.stringify(ruled ?? {});
    }
    const words = sessionRulesWords.changedAsk(
      hook,
      ruled.permissionDecisionReason ?? ""
    );
    if (call.tool_use_id !== undefined) {
      asks(call.tool_use_id, words);
    }
    return JSON.stringify({ ...ruled, permissionDecisionReason: words });
  });
});
