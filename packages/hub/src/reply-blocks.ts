/**
 * An assistant frame's words as the hub reads its blocks (core
 * inline-blocks.ts): its text parts, joined as the transcript joins them;
 * null for a frame holding no `openui` fence, which neither block-picks.ts
 * nor block-stills.ts reads further.
 */
import { INLINE_BLOCK_LANG } from "@cawco/core/inline-blocks";
import type { NeutralAssistantMessage } from "@cawco/core/session-messages";

export const replyBlockText = (
  message: NeutralAssistantMessage
): string | null => {
  const text = message.message.content
    .flatMap((block) => (block.type === "text" ? [block.text] : []))
    .join("\n\n");
  return text.includes(INLINE_BLOCK_LANG) ? text : null;
};
