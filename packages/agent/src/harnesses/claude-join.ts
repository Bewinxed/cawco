/**
 * TWO VERSIONS OF ONE CLAUDE CODE TRANSCRIPT, EACH WITH LINES THE OTHER
 * LACKS, MADE ONE. Every line of a conversation names the one before it
 * (`parentUuid`), and Claude Code gives the model the chain back from the
 * last. A process whose file is put back older under it, or taken from under
 * it by a clean-up, goes on from lines that are then in the other version
 * alone: resumed from its own, the conversation starts at its first line
 * after that, all before it lost to the model (run on 2.1.358). Whichever
 * version is taken, that is so; with the lines of both, the chain is whole
 * again (run too).
 *
 * So the join is the older version whole, then what the newer has and it has
 * not, in order: the newest line stays the last, which is where the
 * conversation goes on. Two that went on apart are two branches of one file,
 * as a rewind leaves them. A line that names no record of its own (a title,
 * a mode, the last prompt) says what is so from there on, so every one after
 * the first new line is taken, said before or not. Joined again, the same
 * two add nothing.
 *
 * Run on the agent's stores thread (stores/ops.ts): both are read whole.
 */
import { constants } from "node:fs";
import { copyFile, open, rm } from "node:fs/promises";

export interface ClaudeJoin {
  /** No process writes the newer: a last line without its newline is whole. Else its CLI is still writing it, and it is left for the next join. */
  ended: boolean;
  newer: string;
  older: string;
  /** Where the join is written: a path of its own. */
  to: string;
}

const NEWLINE = 0x0a;

/** How much is gathered before it is written. Ours. */
const WRITE_BYTES = 1024 * 1024;

interface Line {
  bytes: Uint8Array;
  /** Its newline is written. */
  ended: boolean;
}

/** The lines of the file at `path`, without their newlines. */
async function* linesOf(path: string): AsyncGenerator<Line> {
  let rest: Uint8Array = new Uint8Array();
  for await (const chunk of Bun.file(path).stream()) {
    const bytes = rest.length > 0 ? Buffer.concat([rest, chunk]) : chunk;
    let from = 0;
    for (
      let at = bytes.indexOf(NEWLINE);
      at !== -1;
      at = bytes.indexOf(NEWLINE, from)
    ) {
      yield { bytes: bytes.subarray(from, at), ended: true };
      from = at + 1;
    }
    rest = bytes.slice(from);
  }
  if (rest.length > 0) {
    yield { bytes: rest, ended: false };
  }
}

const digestOf = (line: Uint8Array): string =>
  new Bun.CryptoHasher("sha256").update(line).digest("base64");

/** Whether a line is a record of the conversation, with a name of its own. */
const RECORD = Buffer.from('"uuid"');
const isRecordLine = (line: Uint8Array): boolean =>
  Buffer.from(line.buffer, line.byteOffset, line.length).includes(RECORD);

/** Writes the join of `newer` into `older` at `to`; how many lines the newer added. */
export const joinClaude = async ({
  ended,
  newer,
  older,
  to,
}: ClaudeJoin): Promise<number> => {
  /** How many times the older has each line, less those met in the newer. */
  const held = new Map<string, number>();
  let torn = false;
  for await (const line of linesOf(older)) {
    const digest = digestOf(line.bytes);
    held.set(digest, (held.get(digest) ?? 0) + 1);
    torn = !line.ended;
  }
  await rm(to, { force: true });
  await copyFile(older, to, constants.COPYFILE_FICLONE);
  await using out = await open(to, "a");
  let added = 0;
  let waiting: Uint8Array[] = torn ? [Buffer.of(NEWLINE)] : [];
  let size = 0;
  const write = async (): Promise<void> => {
    await out.appendFile(Buffer.concat(waiting));
    waiting = [];
    size = 0;
  };
  for await (const line of linesOf(newer)) {
    if (!(line.ended || ended)) {
      break;
    }
    const digest = digestOf(line.bytes);
    const left = held.get(digest) ?? 0;
    if (left > 0) {
      held.set(digest, left - 1);
    }
    if (left > 0 && (added === 0 || isRecordLine(line.bytes))) {
      continue;
    }
    added += 1;
    waiting.push(line.bytes, Buffer.of(NEWLINE));
    size += line.bytes.length + 1;
    if (size >= WRITE_BYTES) {
      await write();
    }
  }
  await write();
  await out.sync();
  return added;
};
