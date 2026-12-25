/**
 * A CLAUDE CODE FORK'S OWN CONVERSATION, WRITTEN BEFORE ITS PROCESS STARTS.
 * Launched on `--fork-session`, the CLI holds what it forked in its memory
 * alone until the fork's first message: a process that ended before then
 * left nothing, and its origin may since have gone on, been rewound, been
 * compacted or been deleted, so no later fork of it is sure to hold the
 * same. The Agent SDK's `forkSession` writes the same conversation down at
 * once, under an id of its own ("Copies transcript messages from the source
 * session into a new session file", sdk.d.ts 0.3.337), and the fork is from
 * then on a stored conversation its CLI resumes, as OpenCode's, pi's and
 * Codex's are. The model is asked with the same messages either way
 * (compared on 2.1.358: a fork at the end and at an earlier message, its
 * origin at rest and mid-turn).
 *
 * Run on the agent's stores thread (stores/ops.ts): the origin's transcript
 * is read and written whole.
 */
import { readFile } from "node:fs/promises";
import {
  forkSession,
  type SessionStoreEntry,
} from "@anthropic-ai/claude-agent-sdk";
import { claudeLineOf } from "@cawco/core/claude-lines";
import { isRecord } from "@cawco/core/is-record";
import { writeStateFile } from "@cawco/core/state-file";
import { completeLines, parseRecords } from "@cawco/jsonl-parser";

export interface ClaudeFork {
  /** The message it ends on, itself included; none: the conversation's end. */
  atMessage?: string;
  /** Where the fork's transcript goes, named for `sessionId`. */
  file: string;
  /** The origin's transcript, and the conversation it is of. */
  origin: { file: string; sessionKey: string };
  /** The fork's own id. */
  sessionId: string;
}

/** Writes `fork`'s transcript: there whole and on disk once this returns, or not at all. */
export const writeClaudeFork = async ({
  origin,
  atMessage,
  file,
  sessionId,
}: ClaudeFork): Promise<void> => {
  const copied: SessionStoreEntry[] = [];
  await forkSession(origin.sessionKey, {
    ...(atMessage ? { upToMessageId: atMessage } : {}),
    sessionStore: {
      // A last line without its newline is one its CLI is still writing.
      load: async () => {
        const bytes = completeLines(await readFile(origin.file));
        return Array.from(parseRecords(bytes)).flatMap(({ record }) => {
          const line = claudeLineOf(record);
          return line ? [line] : [];
        });
      },
      append: (_key, entries) => {
        for (const entry of entries) {
          copied.push(entry);
        }
        return Promise.resolve();
      },
    },
  });
  await writeStateFile(file, ownLines(copied, sessionId), { mode: 0o600 });
};

const UUID = /[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}/gu;

/**
 * The copy's lines as the fork keeps them: each record under its origin's
 * name, as `--fork-session` keeps it, where the SDK names each anew. The hub
 * finds a send by its record's name alone (core
 * `NeutralSystemMessage.storedAs`), so a fork shows its origin's messages as
 * the sends they were: who sent each, its pictures and its files. Every name
 * the SDK made is random and in the copy alone, so it is put back wherever a
 * line says it. The whole is under the id CawCo picked, which its
 * workspace's boundary may have been cut for (first-session.ts), and without
 * the "… (fork)" title the SDK gives a copy, as CawCo names its sessions
 * itself.
 */
const ownLines = (
  copied: readonly SessionStoreEntry[],
  sessionId: string
): string => {
  const names = new Map<string, string>();
  for (const { uuid, forkedFrom } of copied) {
    if (
      uuid &&
      isRecord(forkedFrom) &&
      typeof forkedFrom.messageUuid === "string"
    ) {
      names.set(uuid, forkedFrom.messageUuid);
    }
  }
  return copied
    .filter((entry) => entry.type !== "custom-title")
    .map(
      (entry) =>
        `${JSON.stringify({ ...entry, sessionId }).replace(UUID, (id) => names.get(id) ?? id)}\n`
    )
    .join("");
};
