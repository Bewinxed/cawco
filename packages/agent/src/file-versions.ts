/**
 * Two versions of one file, as two places hold it: which of them goes on
 * from the other. What Claude Code and most harnesses write of a conversation
 * is appended to, so the version that begins with all of the other holds
 * everything the other does.
 */
import type { Stats } from "node:fs";
import { type FileHandle, open } from "node:fs/promises";

/** `first`: the first goes on from the second; `second`: the second does from the first; `apart`: each has what the other lacks. */
export type Versions = "apart" | "first" | "same" | "second";

/** How much of each is read at a time. Ours. */
const READ_BYTES = 1024 * 1024;

const readAt = async (
  file: FileHandle,
  into: Buffer,
  position: number
): Promise<Buffer> => {
  let length = 0;
  while (length < into.length) {
    const { bytesRead } = await file.read(
      into,
      length,
      into.length - length,
      position + length
    );
    if (bytesRead === 0) {
      break;
    }
    length += bytesRead;
  }
  return into.subarray(0, length);
};

/** Whether the files at `one` and `other` are the same for their first `length` bytes. */
const sameFor = async (
  one: string,
  other: string,
  length: number
): Promise<boolean> => {
  await using first = await open(one, "r");
  await using second = await open(other, "r");
  for (let at = 0; at < length; at += READ_BYTES) {
    const size = Math.min(READ_BYTES, length - at);
    const [here, there] = await Promise.all([
      readAt(first, Buffer.allocUnsafe(size), at),
      readAt(second, Buffer.allocUnsafe(size), at),
    ]);
    if (here.length !== size || !here.equals(there)) {
      return false;
    }
  }
  return true;
};

/** A file and what `lstat` says of it. */
export interface FileAt {
  readonly info: Stats;
  readonly path: string;
}

/** What `one` and `other` are to each other, read byte for byte unless they are one file by two names. */
export const versionsOf = async (
  one: FileAt,
  other: FileAt
): Promise<Versions> => {
  if (one.info.dev === other.info.dev && one.info.ino === other.info.ino) {
    return "same";
  }
  const length = Math.min(one.info.size, other.info.size);
  if (!(await sameFor(one.path, other.path, length))) {
    return "apart";
  }
  if (one.info.size === other.info.size) {
    return "same";
  }
  return one.info.size > other.info.size ? "first" : "second";
};
