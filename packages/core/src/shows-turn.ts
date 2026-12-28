import type { NeutralMessage } from "./session-messages";

/**
 * Whether `message` shows a turn of its session under way, so opens one: its
 * model's words or calls, or a prompt it was given. A tool's result alone
 * opens none, as the call it answers did: one that comes after the turn is a
 * command's that ran on past it (Codex says it at rest, agy as a cancel
 * closes its calls), and no turn's end would follow. Nor does a subagent's
 * frame, which runs on past its parent's turn when it is in the background
 * (Claude Code, OpenCode). Read by the hub for the turn it records as open,
 * and by the machine for the one it keeps (agent open-turns.ts).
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
