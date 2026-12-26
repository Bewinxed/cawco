/**
 * What a session on a plan's task is doing, for its row there (PlanWorker):
 * the last thing it said in the turn it is in, in its own words, else the
 * last thing it did. Read off its transcript, whose frames stream here while
 * a row that shows it stands (`followDoing`); until those arrive, the tool
 * its pulse names (core protocol.ts `SessionPulse.currentTool`).
 */
import { detach } from "@cawco/core/detach";
import { transcriptWords } from "@cawco/core/words/transcript";
import { describeTool } from "#lib/components/features/tool-cards/descriptors.js";
import { plainMarkdown, plainStreaming } from "../plain-markdown";
import { asksStore } from "../stores/asks.svelte";
import { sessionsStore } from "../stores/sessions.svelte";
import { unwatchDelegate, watchDelegate } from "../stores/subscriptions.svelte";
import { readTranscript } from "../stores/transcript-reads.svelte";
import type { Message } from "../types";

/**
 * The last line of words as the person reads them: written through the
 * transcript's own renderer and read back flat (plain-markdown.ts), so a
 * reference reads as its label, a link as its text, code without its
 * backticks. A row of one line holds words, never a chip.
 */
const lastLine = (text: string): string =>
  text
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .at(-1) ?? "";

/** The messages that say a turn, or its session, failed. */
const FAILURES: ReadonlySet<string> = new Set([
  "result.error",
  "ui.error",
  "ui.session_error",
]);

/** What message `m` says its session did, a tool's verb and what it acted on or a turn that failed; empty for any other. */
function didIn(m: Message): string {
  const meta = m.metadata ?? {};
  if (FAILURES.has(m.type)) {
    const said = (meta.resultErrors ?? [])
      .map((error) => error.trim())
      .filter(Boolean)
      .join(" ");
    return `${meta.errorTitle ?? transcriptWords.turnFailed} ${said || m.content.trim()}`;
  }
  if (m.type !== "tool.use" && m.type !== "tool.handoff") {
    return "";
  }
  const { detail, label, object } = describeTool(
    meta.toolName,
    meta.toolInput,
    typeof meta.toolResult === "string" ? meta.toolResult : undefined,
    meta.toolStatus ?? "pending"
  );
  // A message's first line is markdown, any other argument as it was called.
  return `${label} ${
    meta.handoffKind === "handoff"
      ? plainMarkdown(object ?? "")
      : (object ?? detail ?? "")
  }`;
}

/** Follows session `id` for as long as its row stands; answers its stop. */
export function followDoing(id: string): () => void {
  watchDelegate(id);
  detach(readTranscript(id), "readTranscript");
  return () => unwatchDelegate(id);
}

/** What session `id` is doing, in one line; empty while nothing says. */
export function doingOf(id: string): string {
  const held = sessionsStore.session(id);
  const saying = held?.streaming
    ? lastLine(plainStreaming(held.streaming))
    : "";
  if (saying) {
    return saying;
  }
  const messages = held?.messages ?? [];
  let did = "";
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    // Past what it was last told, its words are of the turn before.
    if (messages[i].type.startsWith("user")) {
      break;
    }
    const said =
      messages[i].type === "assistant"
        ? lastLine(plainMarkdown(messages[i].content))
        : "";
    if (said) {
      return said;
    }
    did ||= didIn(messages[i]).trim();
  }
  if (did) {
    return did;
  }
  const tool = asksStore.currentToolOf(id);
  return tool ? `${tool.name} ${tool.glance}`.trim() : "";
}
