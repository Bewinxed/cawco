/**
 * What an agy session's judge decided of each call, held by the host, and
 * the answer to each ask agy raises, read from it. A call runs on a decision
 * here and on nothing else.
 *
 * agy runs a call whose `PreToolUse` hook failed (missing, killed, timed
 * out, unreadable) as if there were no hook: its changelog, 1.5.25,
 * "Changed user and workspace `PreToolUse` hooks in `hooks.json` to fail
 * open on execution errors". So the hook alone holds nothing. Each agy
 * CawCo starts runs under `toolPermission: "strict"` (agy-launch.ts
 * `settingsOf`), where agy asks its client (`session/request_permission`)
 * before every command, file read, file write, MCP tool and workflow,
 * whatever its hook answered and once a call: `allow`, `auto_approve`,
 * `force_ask` and a failed hook each raised one ask on agy 1.5.18 to 1.5.32.
 * The ask is answered from the judge's decision on that call, and refused
 * when there is none.
 *
 * Until 1.6.2 the ask shows the call as the model made it, not as the hook
 * rewrote it, so an `allow` whose rewrite agy never took would run a workspace's
 * command outside its boundary. What agy took shows in the hook itself: it
 * is listed twice (agy-hook.ts), and agy hands its second run the call as
 * the first left it. An ask is allowed only when the last run was handed
 * the call as its decision has it run ({@link AgyDecisions.asked}).
 *
 * Some tools agy never asks about under any setting (`manage_task`,
 * `search_web`, `update_steps`, `list_resources`, `read_resource`,
 * `generate_image`, its subagent tools): a failed hook lets those through. Two runs stand between,
 * as agy skips a failed one for the next, and a call that still completes
 * with no decision stops the session ({@link AgyDecisions.ran}).
 */
import { isDeepStrictEqual } from "node:util";
import type {
  RequestPermissionRequest,
  RequestPermissionResponse,
} from "@agentclientprotocol/sdk";
import { unhandled } from "@cawco/core/unhandled";
import type { AgyAnswer, AgyHookInput } from "./agy-judge";

/** The judge's decision on one call. */
interface Decision {
  /** The decision, which every run of the hook on the call is answered with. */
  readonly answer: Promise<AgyAnswer>;
  /** Whether the person allowed it, where the decision was to ask them. */
  approved: boolean;
  /** The call as agy first handed it. */
  readonly call: AgyHookInput;
  /** Whether the call has ended: its decision answers for no other. */
  ended: boolean;
  /** The arguments agy handed the last run of the hook on it. */
  last: Readonly<Record<string, unknown>>;
  /** Whether the judge rewrote its command line. */
  rewrote: boolean;
  /** {@link answer}, once the judge gave it. */
  settled: AgyAnswer | undefined;
}

/** What an ask of agy's is answered by: allowed, the person's choice, or refused. */
export type AgyAskAnswer = "allow" | "person" | "refuse";

/** What ran of a call that completed. */
export interface AgyRan {
  /** Whether a decision of the judge's, or the person's answer where it asked them, let it run. */
  readonly allowed: boolean;
  /** Whether the judge rewrote its command line. */
  readonly rewrote: boolean;
}

/** The arguments of a call, as agy handed them. */
const argsOf = (call: AgyHookInput): Readonly<Record<string, unknown>> =>
  call.toolCall.args ?? {};

/** The arguments `decision` has its call run with: agy's, with the judge's rewrite merged in as agy merges it. */
const decidedArgs = ({
  call,
  settled,
}: Decision): Readonly<Record<string, unknown>> => ({
  ...argsOf(call),
  ...(settled && settled.decision !== "deny" ? settled.overwrite : {}),
});

/** Whether `call` is the one `decision` was made on, as it was handed first or as the decision rewrote it. */
const sameCall = (decision: Decision, call: AgyHookInput): boolean =>
  !decision.ended &&
  decision.call.toolCall.name === call.toolCall.name &&
  (isDeepStrictEqual(argsOf(call), argsOf(decision.call)) ||
    isDeepStrictEqual(argsOf(call), decidedArgs(decision)));

/**
 * The decisions of one agy process's judge, by each call's id as its hook
 * is handed it (`toolCall.id`). Over ACP a session's own call goes by that
 * id, and its subagent's by `<conversation>:<id>`, the conversation its hook
 * names (read on agy 1.5.27 to 1.5.32 in an image run).
 */
export class AgyDecisions {
  readonly #held = new Map<string, Decision>();

  /** The decision on the call ACP names `toolCallId`. */
  #on(toolCallId: string): Decision | undefined {
    const own = this.#held.get(toolCallId);
    if (own) {
      return own;
    }
    const at = toolCallId.indexOf(":");
    const held = this.#held.get(toolCallId.slice(at + 1));
    return at > 0 && held?.call.conversationId === toolCallId.slice(0, at)
      ? held
      : undefined;
  }

  /**
   * The answer to a run of the hook on `call`: the decision already made on
   * it, where an earlier run asked, else `judge`'s. A judge that throws
   * (the workspace's policy unreadable, say) denies, with why.
   */
  decide(
    call: AgyHookInput,
    judge: () => Promise<AgyAnswer>
  ): Promise<AgyAnswer> {
    const { id } = call.toolCall;
    const held = this.#held.get(id);
    if (held && sameCall(held, call)) {
      held.last = argsOf(call);
      return held.answer;
    }
    const judged = async (): Promise<AgyAnswer> => {
      const answer = await judge().catch((error: unknown): AgyAnswer => ({
        decision: "deny",
        reason: `cawco: this call did not run, because its judge could not answer it: ${error instanceof Error ? error.message : String(error)}`,
      }));
      decision.settled = answer;
      decision.rewrote ||=
        answer.decision !== "deny" &&
        answer.overwrite?.CommandLine !== undefined;
      return answer;
    };
    const decision: Decision = {
      answer: Promise.resolve().then(judged),
      approved: false,
      call,
      ended: false,
      // A call handed again in other arguments is judged again, and a
      // command already in its boundary's form needs no second rewrite.
      rewrote: held !== undefined && !held.ended && held.rewrote,
      last: argsOf(call),
      settled: undefined,
    };
    this.#held.set(id, decision);
    return decision.answer;
  }

  /**
   * What agy's ask about call `toolCallId` is answered by: its decision, when agy
   * holds the call as decided. A call whose rewrite agy was not seen to take
   * is refused, as is one with no decision.
   */
  asked(toolCallId: string): AgyAskAnswer {
    const decision = this.#on(toolCallId);
    if (
      !decision ||
      decision.ended ||
      !isDeepStrictEqual(decision.last, decidedArgs(decision))
    ) {
      return "refuse";
    }
    switch (decision.settled?.decision) {
      case "allow":
        return "allow";
      case "force_ask":
        return "person";
      case "deny":
      case undefined:
        return "refuse";
      default:
        return unhandled("decision", decision.settled);
    }
  }

  /** The arguments of call `toolCallId` as the model made it: from 1.6.2 agy names a call as the hook rewrote it. */
  made(toolCallId: string): Readonly<Record<string, unknown>> | undefined {
    const decision = this.#on(toolCallId);
    return decision && argsOf(decision.call);
  }

  /** The person allowed call `toolCallId`, which the judge had agy ask them about. */
  approve(toolCallId: string): void {
    const decision = this.#on(toolCallId);
    if (decision) {
      decision.approved = true;
    }
  }

  /** Call `toolCallId` ended without running. */
  ended(toolCallId: string): void {
    const decision = this.#on(toolCallId);
    if (decision) {
      decision.ended = true;
    }
  }

  /** Call `toolCallId` completed: whether it was let run, and whether rewritten. */
  ran(toolCallId: string): AgyRan {
    const decision = this.#on(toolCallId);
    if (!decision) {
      return { allowed: false, rewrote: false };
    }
    decision.ended = true;
    const { approved, rewrote, settled } = decision;
    return {
      allowed:
        settled?.decision === "allow" ||
        (settled?.decision === "force_ask" && approved),
      rewrote,
    };
  }

  /** Every decision forgotten: its agy has ended. */
  clear(): void {
    this.#held.clear();
  }
}

/**
 * The options an ask of agy's offers for this one call. One that would also
 * hold for later calls (`allow_always`) is never taken: agy would stop
 * asking about them.
 */
export const onceOptions = (
  params: RequestPermissionRequest
): {
  readonly allow: string | undefined;
  readonly reject: string | undefined;
} => ({
  allow: params.options.find((option) => option.kind === "allow_once")
    ?.optionId,
  reject: params.options.find((option) => option.kind === "reject_once")
    ?.optionId,
});

/** The answer that takes `option`; cancelled, which runs nothing, when the ask offered none. */
export const taking = (
  option: string | undefined
): RequestPermissionResponse => ({
  outcome:
    option === undefined
      ? { outcome: "cancelled" }
      : { outcome: "selected", optionId: option },
});

/** The answer to an ask in a run no person watches (the hook check, an image run): allowed only when the judge allowed the call. */
export const unattendedAnswer = (
  decisions: AgyDecisions,
  params: RequestPermissionRequest
): RequestPermissionResponse => {
  const { allow, reject } = onceOptions(params);
  return taking(
    decisions.asked(params.toolCall.toolCallId) === "allow" ? allow : reject
  );
};
