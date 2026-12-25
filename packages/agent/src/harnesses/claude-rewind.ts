/**
 * A CLAUDE CODE REWIND, WRITTEN INTO ITS CONVERSATION BEFORE ITS PROCESS
 * STARTS. Launched with `resumeSessionAt`, the CLI holds the rewind in its
 * memory alone until the next message ("Claude Code saves the rewound
 * conversation together with that prompt",
 * https://code.claude.com/docs/en/checkpointing): a process that ended
 * before then, however it ended, left a conversation that read whole again,
 * and the turns taken away went back to the model. It also refuses a point
 * behind a compaction ("No message found with message.uuid").
 *
 * So the rewind is lines added to the transcript, as pi's is one entry
 * (pi-runtime.ts), and the CLI resumes the conversation as any other: a
 * record hung from the message it goes back to, and Claude Code's own
 * `last-prompt` line naming that record, which is how the CLI finds the end
 * it resumes from. Nothing is taken out: the turns left stay in the file, on
 * a branch no reader follows. The model is asked with the same messages as
 * with `resumeSessionAt` (compared on 2.1.358 and on the floor, 2.1.326).
 *
 * Behind a compaction the CLI reads nothing before its last boundary but
 * what that boundary keeps, so there a boundary goes before the record,
 * one that keeps the conversation as it stood at the message and hangs it
 * from itself: the shape the SDK reads as "a boundary written by rewinding behind
 * a compaction" (sdk.d.ts 0.3.337, `ForkSessionOptions.upToMessageId`). The
 * model is asked with what the SDK's own fork at that message holds.
 *
 * Neither line is documented for writing, and Claude Code updates by itself,
 * so a rewind is never taken on trust: until something is said after it,
 * every start names the record as its `resumeSessionAt` ({@link rewoundEnd}),
 * which takes "any chain-entry UUID" (sdk.d.ts 0.3.337). A CLI that reads the
 * record asks the model with the same messages as without; one that doesn't
 * refuses to start, and never reads the whole conversation instead.
 *
 * Run on the agent's stores thread (stores/ops.ts), once no process has the
 * conversation open: the CLI writes its `last-prompt` as it ends too.
 */
import { open } from "node:fs/promises";
import { type ClaudeRecord, claudeRecordOf } from "@cawco/core/claude-lines";
import { ReverseReader, typeFilter } from "@cawco/jsonl-parser";
import { type RewindPoint, rewindAt } from "./claude-transcript";

export interface ClaudeRewind {
  /** The message the conversation goes back to: its last from now on. */
  atMessage: string;
  /** Its transcript. */
  file: string;
  /** This rewind's own id: a transcript that has it is back there already, whatever was said since. */
  rewindId: string;
  /** The conversation it is of. */
  sessionId: string;
}

/** The record hung from the message, which draws no row (claude-transcript.ts `toSDKMessage`). */
const REWOUND = "cawco_rewind";

/** What every record of a session says of where it was written, as the message's own says it. */
const placeOf = ({
  cwd,
  entrypoint,
  gitBranch,
  userType,
  version,
}: ClaudeRecord): Record<string, unknown> => ({
  cwd,
  entrypoint,
  gitBranch,
  userType,
  version,
});

/**
 * The lines a rewind to `atMessage` is ({@link RewindPoint}), in order: its
 * own record last, so a transcript that has that one has them all, whatever
 * cut the write short.
 */
const linesOf = (
  { atMessage, rewindId, sessionId }: ClaudeRewind,
  { behind, record }: RewindPoint
): object[] => {
  const recordOf = (uuid: string) => ({
    isSidechain: false,
    type: "system",
    isMeta: true,
    level: "info",
    uuid,
    timestamp: new Date().toISOString(),
    sessionId,
    ...placeOf(record),
  });
  const rewound = {
    parentUuid: atMessage,
    ...recordOf(rewindId),
    subtype: REWOUND,
    content: "",
  };
  return [
    ...(behind
      ? [boundaryOf(atMessage, recordOf(crypto.randomUUID()), behind)]
      : []),
    { type: "last-prompt", leafUuid: rewindId, sessionId },
    rewound,
  ];
};

/** The boundary that keeps the conversation as it stood at `atMessage`, `kept`, hung from itself. */
const boundaryOf = <R extends { uuid: string }>(
  atMessage: string,
  record: R,
  { kept, lastSaid }: NonNullable<RewindPoint["behind"]>
) => ({
  parentUuid: null,
  logicalParentUuid: lastSaid,
  ...record,
  subtype: "compact_boundary",
  content: "Conversation rewound",
  compactMetadata: {
    trigger: "manual",
    preTokens: 0,
    durationMs: 0,
    preservedSegment: {
      headUuid: kept[0],
      anchorUuid: record.uuid,
      tailUuid: atMessage,
    },
    preservedMessages: {
      anchorUuid: record.uuid,
      uuids: kept,
      allUuids: kept,
    },
  },
});

/** A rewind nothing was said after yet: the conversation's end. */
export interface RewoundEnd {
  /** The message it went back to. */
  atMessage: string;
  /** The rewind's own record. */
  rewindId: string;
}

/** The lines that say whether a conversation went on after a rewind. */
const SAID_OR_REWOUND = typeFilter("user", "assistant", "system");

/** The rewind the transcript at `path` ends on, read back from its end; none once a message follows it, or when it has none. */
export const rewoundEnd = async (
  path: string
): Promise<RewoundEnd | undefined> => {
  const reader = new ReverseReader(path, { prefilter: SAID_OR_REWOUND });
  for (;;) {
    const read = await reader.more(1);
    for (const { record } of reader.records.slice(0, read).reverse()) {
      const line = claudeRecordOf(record);
      if (!line || line.isSidechain) {
        continue;
      }
      if (line.subtype === REWOUND && line.parentUuid) {
        return { atMessage: line.parentUuid, rewindId: line.uuid };
      }
      if (line.type !== "system") {
        return;
      }
    }
    if (reader.spent) {
      return;
    }
  }
};

const NEWLINE = 10;

/** Writes `rewind` at its transcript's end, once, on disk once this returns. */
export const writeClaudeRewind = async (
  rewind: ClaudeRewind
): Promise<void> => {
  if (await rewindAt(rewind.file, rewind.rewindId)) {
    return;
  }
  const point = await rewindAt(rewind.file, rewind.atMessage);
  if (!point) {
    throw new Error(
      `Claude Code's conversation ${rewind.sessionId} has no message ${rewind.atMessage} to go back to.`
    );
  }
  const lines = linesOf(rewind, point)
    .map((one) => `${JSON.stringify(one)}\n`)
    .join("");
  const file = await open(rewind.file, "a+");
  try {
    const { size } = await file.stat();
    // A CLI killed mid-write leaves its last line without its end.
    const { buffer } = await file.read({
      buffer: Buffer.alloc(1),
      position: size - 1,
    });
    await file.appendFile(buffer[0] === NEWLINE ? lines : `\n${lines}`);
    await file.sync();
  } finally {
    await file.close();
  }
};
