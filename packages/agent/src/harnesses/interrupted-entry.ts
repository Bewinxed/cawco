import {
  INTERRUPTED_TURN,
  type SessionMessage,
} from "@cawco/core/session-messages";

/**
 * A turn an interrupt cut, read back as the result its harness closed it with
 * live, under the same `uuid`: a reload draws the line the live turn drew
 * (core transcript-rules.ts). For a harness whose store holds no such result.
 */
export const interruptedEntry = (
  sessionId: string,
  uuid: string,
  timestamp: string | undefined
): SessionMessage => ({
  type: "system",
  uuid,
  session_id: sessionId,
  message: {
    type: "result",
    uuid,
    session_id: sessionId,
    subtype: "success",
    is_error: false,
    stop_reason: INTERRUPTED_TURN,
  },
  parent_tool_use_id: null,
  parent_agent_id: null,
  ...(timestamp ? { timestamp } : {}),
});
