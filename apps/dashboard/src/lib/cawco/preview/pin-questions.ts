/**
 * The questions a pin's thread carries (tsk-521): each agent reply's open
 * question (core `ThreadEntry.ask`), as PinCard draws it under its reply,
 * and its answer, sent as the asking session's own card sends it. The same
 * question waits in Needs you and in his conversation; answered anywhere, it
 * leaves them all. They are the fleet store's asks, drawn by the
 * conversation's question card, so the app hands them in (pane-fleet.ts
 * `threadQuestions`, CommentChip): a pane with no fleet store loads neither.
 */

import type { Pin } from "@cawco/core/comments/model";
import { asksStore } from "../stores/asks.svelte";
import { submitCommand } from "../stores/commands.svelte";
import type { PinQuestions } from "../transcript/ask-cards";
import Prompt from "../transcript/Prompt.svelte";

/** The open questions of `pin`'s thread, and how each is answered. */
export const pinQuestions = (pin: Pin): PinQuestions => {
  const rows = asksStore.pinQuestions(pin.thread.map((entry) => entry.ask));
  return {
    Card: Prompt,
    questions: Object.fromEntries(
      Object.entries(rows).map(([id, row]) => [id, row.request])
    ),
    onanswer: (ask, result) => {
      const row = rows[ask];
      return row
        ? submitCommand(row.instanceId, row.machineId, {
            kind: "permission.answer",
            intent: { requestId: ask, result },
          })
        : null;
    },
  };
};
