/**
 * Codex's stored threads as search documents (agent search/host.ts), read
 * through its own app-server as every read of them is (codex-history.ts).
 * A document is one item of a thread, by the id its transcript row has, so
 * a hit opens at that row.
 *
 * Starting an app-server costs about 200 ms (Codex 0.180.0, build-box), and
 * a sync runs ahead of searches too, so none is started until a thread's
 * file is newer than the last read. A thread whose file is, is read whole:
 * the index holds a record once however often it is given.
 */
import { readdir, stat } from "node:fs/promises";
import { join } from "node:path";
import { isGone } from "@cawco/core/absent";
import { codexStoreDir } from "@cawco/core/paths/harnesses";
import {
  TOOL_OUTPUT_CHARS,
  type TranscriptDoc,
  userAuthor,
} from "@cawco/jsonl-parser";
import {
  callId,
  inStore,
  storedThreads,
  turnsOf,
  userText,
} from "./codex-history";
import { toolResultOf, toolUseOf } from "./codex-items";
import type * as V2 from "./codex-protocol/v2.gen";

/** When the file at `path` was last written, epoch ms; 0 for one gone since it was listed. */
const writtenAt = async (path: string): Promise<number> => {
  try {
    return (await stat(path)).mtimeMs;
  } catch (error) {
    if (isGone(error)) {
      return 0;
    }
    throw error;
  }
};

/** When a thread here was last written, epoch ms; 0 with none stored. */
const newestThread = async (): Promise<number> => {
  const root = join(codexStoreDir(), "sessions");
  let files: string[];
  try {
    files = (await readdir(root, { recursive: true, withFileTypes: true }))
      .filter((entry) => entry.isFile())
      .map((entry) => join(entry.parentPath, entry.name));
  } catch (error) {
    if (isGone(error)) {
      return 0;
    }
    throw error;
  }
  let newest = 0;
  for (const file of files) {
    newest = Math.max(newest, await writtenAt(file));
  }
  return newest;
};

/** A tool's answer in words: its text, or its text parts'. */
const outputWords = (content: unknown): string => {
  if (typeof content === "string") {
    return content;
  }
  return Array.isArray(content)
    ? content
        .flatMap((part: { text?: unknown } | null) =>
          typeof part?.text === "string" ? [part.text] : []
        )
        .join("\n")
    : "";
};

/** What an item said, by whom; undefined for one with no words to find. */
const wordsOf = (
  item: V2.ThreadListItem
):
  | Pick<
      TranscriptDoc,
      "author" | "id" | "output" | "role" | "text" | "thinking" | "tools"
    >
  | undefined => {
  if (item.type === "userMessage") {
    const said = userAuthor(userText(item.content));
    return said?.text ? { ...said, id: item.id, role: "user" } : undefined;
  }
  const own = { author: "agent", role: "assistant", text: "" } as const;
  if (item.type === "agentMessage") {
    return item.text ? { ...own, id: item.id, text: item.text } : undefined;
  }
  if (item.type === "reasoning") {
    const thinking = [...item.summary, ...item.content].join("\n\n");
    return thinking ? { ...own, id: item.id, thinking } : undefined;
  }
  const call = toolUseOf(item);
  if (!call) {
    return;
  }
  const output = outputWords(toolResultOf(item)?.content)
    .trim()
    .slice(0, TOOL_OUTPUT_CHARS);
  return {
    ...own,
    id: callId(item),
    tools: call.name,
    ...(output ? { output } : {}),
  };
};

/** A thread's items with words to find, as documents. */
const docsOf = (
  thread: V2.Thread,
  items: readonly V2.ThreadListItem[]
): TranscriptDoc[] =>
  items.flatMap((item) => {
    const words = wordsOf(item);
    const at = item.startedAtMs ?? item.completedAtMs;
    return words
      ? [
          {
            ...words,
            harness: "codex",
            sessionId: thread.id,
            cwd: thread.cwd,
            ...(typeof at === "number"
              ? { timestamp: new Date(at).toISOString() }
              : {}),
          },
        ]
      : [];
  });

/**
 * Every message of every thread written since `since`, as documents, and the
 * newest write seen before the read: the next `since`. None, and no Codex
 * started, when no thread was. A subagent's thread is not one a person opens
 * and is left out, as the catalog leaves it out.
 */
export const readCodexDocs = async (
  since: number
): Promise<{ docs: TranscriptDoc[]; watermark: number }> => {
  const newest = await newestThread();
  if (newest <= since) {
    return { docs: [], watermark: since };
  }
  const docs = await inStore(async (peer) => {
    const read: TranscriptDoc[][] = [];
    for (const thread of await storedThreads(peer)) {
      if (thread.path !== null && (await writtenAt(thread.path)) > since) {
        const turns = await turnsOf(peer, thread.id);
        read.push(...turns.map(({ items }) => docsOf(thread, items)));
      }
    }
    return read.flat();
  });
  return { docs, watermark: newest };
};
