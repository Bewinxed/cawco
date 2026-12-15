/**
 * The first line of each reply a session wrote, kept as its stream says it
 * (the person's return reads them, return-recap.ts): a main-loop assistant
 * frame with words is the turn's reply so far, the next one replaces it,
 * and the turn's result keeps the last, by its record. A compaction's
 * summary, a subagent's words and a keep-alive ping (which leaves before
 * the observers, agent-socket ingest-ledger.ts) are none.
 */

import { replyHeadline } from "@cawco/core/return-recap";
import type { NeutralMessage } from "@cawco/core/session-messages";
import type { DbShape } from "./db";

export interface SessionRepliesDeps {
  readonly db: Pick<DbShape, "returnRecap">;
}

export const createSessionReplies = ({ db }: SessionRepliesDeps) => {
  /** Each session's reply in its turn so far: its record and its first line. */
  const replying = new Map<string, { line: string; record: string }>();

  return {
    /** A frame of a session's stream (agent-socket turn-flow.ts `observers`). */
    observe(instanceId: string, message: NeutralMessage): void {
      if (message.type === "result") {
        const reply = replying.get(instanceId);
        replying.delete(instanceId);
        if (reply) {
          db.returnRecap.noteReply({ instanceId, ...reply, at: new Date() });
        }
        return;
      }
      if (
        message.type !== "assistant" ||
        message.parent_tool_use_id ||
        message.compactSummary ||
        !message.uuid
      ) {
        return;
      }
      const words = message.message.content
        .flatMap((block) => (block.type === "text" ? [block.text] : []))
        .join("\n");
      const line = replyHeadline(words);
      if (line) {
        replying.set(instanceId, { line, record: message.uuid });
      }
    },
  };
};

export type SessionReplies = ReturnType<typeof createSessionReplies>;
