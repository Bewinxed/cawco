import { cawcoToolOf } from "@cawco/core/cawco-tools";
import { NO_REPLY_TOOL } from "@cawco/core/no-reply";
import type {
  NeutralAssistantBlock,
  NeutralMessage,
} from "@cawco/core/session-messages";

/**
 * Whether `message` shows a turn of its session under way, so opens one: its
 * model's words or calls, or a prompt it was given. A tool's result alone
 * opens none, as the call it answers did: one that comes after the turn is a
 * command's that ran on past it (Codex says it at rest, agy as a cancel
 * closes its calls), and no turn's end would follow. Nor does a subagent's
 * frame, which runs on past its parent's turn when it is in the background
 * (Claude Code, OpenCode).
 */
export const showsTurn = (message: NeutralMessage): boolean => {
  if (message.type === "user") {
    const { content } = message.message;
    return (
      !message.parent_tool_use_id &&
      (typeof content === "string" ||
        content.some((block) => block.type !== "tool_result"))
    );
  }
  return (
    (message.type === "assistant" || message.type === "stream_event") &&
    !message.parent_tool_use_id
  );
};

/** What a turn said by its end, for whoever hears it end. */
export interface TurnWords {
  /** This hub heard the turn from its start; one that was open as the hub started said the rest to the hub before. */
  isWhole: boolean;
  /** Its last tool call was no_reply_needed. */
  onNoReply: boolean;
  /** Its final message: the text that followed its last tool call. */
  text: string | undefined;
}

/**
 * What each session's turn in flight has said and done, read from its own
 * assistant frames.
 *
 * One rule keeps it the turn's own: it starts empty when the turn starts
 * ({@link began}, sends.ts `turnUnderWay`). A turn that ends with no result
 * (its process died, slept or was stopped inside it, a limit's refusal whose
 * result never came) leaves nothing for the next turn to start with.
 *
 * - Its final message: the text frames that followed its last tool call. A
 *   tool call empties it, so what came before (narration of work still under
 *   way) never reaches the parent. It is a list because Claude emits one
 *   frame per content block, so one final message can arrive as several.
 * - Whether its last tool call was no_reply_needed: ended with no text after
 *   that call, the turn has nothing for the person, so its end is no news on
 *   any screen (db `noteTurnEnded`) and pushes nothing (push.ts
 *   `turnEnded`). On Claude Code and pi the call ends the turn (core
 *   no-reply.ts `END_TURN_META`): its tool result is the turn's last frame
 *   before a `success` result, with no assistant frame after it.
 * - When it last sent a request: its start (its first request goes as the
 *   turn begins), then each of its own assistant frames (each answers one
 *   request, the next following its tool results). Its prompt cache lives
 *   from there (keep-alive.ts `cacheState`), so a turn parked for hours on
 *   the person's answer reads cold. A subagent's requests are its own
 *   context's and keep none of it warm.
 */
export const turnState = (
  /** The sessions whose turn was open as this hub started: what it said until then went to the hub before. */
  open: Iterable<string>
) => {
  const partly = new Set(open);
  const said = new Map<string, string[]>();
  const endsOnNoReply = new Set<string>();
  const requested = new Map<string, number>();
  const forget = (instanceId: string): void => {
    said.delete(instanceId);
    endsOnNoReply.delete(instanceId);
    requested.delete(instanceId);
  };
  return {
    /** A turn of the session starts: it has said and done nothing yet, and its first request goes now. */
    began(instanceId: string): void {
      forget(instanceId);
      requested.set(instanceId, Date.now());
    },
    /** A turn's end, whatever ended it: what it said and did goes. */
    over(instanceId: string): void {
      forget(instanceId);
      partly.delete(instanceId);
    },
    /** When the turn in flight last sent a request, epoch ms; undefined when this hub heard none of it (it started before the hub did, or no turn is in flight). */
    requestAt: (instanceId: string): number | undefined =>
      requested.get(instanceId),
    /**
     * One of the turn's own assistant frames (not a subagent's). A tool call
     * means the turn goes on: everything said up to it, this frame's own text
     * included, was narration.
     */
    frame(instanceId: string, content: readonly NeutralAssistantBlock[]) {
      requested.set(instanceId, Date.now());
      const lastCall = content.findLast((block) => block.type === "tool_use");
      if (lastCall) {
        said.delete(instanceId);
        // OpenCode's `cawco_` and pi's bare name alike.
        if ((cawcoToolOf(lastCall.name) ?? lastCall.name) === NO_REPLY_TOOL) {
          endsOnNoReply.add(instanceId);
        } else {
          endsOnNoReply.delete(instanceId);
        }
        return;
      }
      const text = content
        .filter((block) => block.type === "text")
        .map((block) => block.text)
        .join("");
      if (text) {
        const parts = said.get(instanceId);
        if (parts) {
          parts.push(text);
        } else {
          said.set(instanceId, [text]);
        }
      }
    },
    /** The turn ended with its result: what it said, then forgotten. */
    ended(instanceId: string): TurnWords {
      const parts = said.get(instanceId);
      const words = {
        text: parts?.length ? parts.join("\n\n") : undefined,
        onNoReply: endsOnNoReply.has(instanceId),
        isWhole: !partly.delete(instanceId),
      };
      forget(instanceId);
      return words;
    },
  };
};
