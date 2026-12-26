/**
 * What the person sent that waits for a machine that is away, as its row
 * says it: a message (MessageRow), an answer to an ask (NoticeRun), a page's
 * comments or picks (SystemLine). The hub keeps it however long that is, and
 * it goes by itself (core `SendRecord.kept`); which machine is the board's
 * word now, never the send's.
 */
import { awaySendWords } from "@cawco/core/words/held-sends";
import {
  instanceIndex,
  machineGone,
  machineName,
} from "../stores/board.svelte";
import { sessionsState } from "../stores/sessions.svelte";
import type { Message } from "../types";

/** "queued until build-box is back" for a send that waits for a machine that is away; null for any other. */
export function queuedUntilBack(message: Message | undefined): string | null {
  if (message?.state !== "pending") {
    return null;
  }
  const { instanceId } = message;
  const machineId =
    instanceIndex.byId.get(instanceId)?.machineId ??
    sessionsState.sessions[instanceId]?.machineId ??
    "";
  return machineGone(machineId)
    ? awaySendWords.queuedUntilBack(machineName(machineId))
    : null;
}
