/**
 * THE ONE WAY CawCo WRITES A FILE IT KEEPS, AND READS ONE BACK.
 *
 * A machine that loses power with a file half written keeps whatever the
 * disk held: on 2026-10-14 build-box hung and was reset, and a workspace's
 * `create.json` came back as 53 NUL bytes (allocated, never flushed). Every
 * spawn read every workspace's `create.json`, so that one record failed
 * every spawn on the machine.
 *
 * So every file CawCo keeps (its records, configs, scripts, stores, and what
 * it writes for a harness to read) is written here: whole into a temporary
 * file beside it, flushed to the disk, renamed over the target, and the
 * directory flushed so the rename itself survives. A crash at any instant
 * leaves the old content or the new, never a mix and never NULs. On ext4,
 * APFS and the rest a rename within one directory is atomic, and the fsync
 * before it is what makes the new content's blocks reach the disk before the
 * name points at them.
 *
 * And every record CawCo reads back goes through {@link readRecord}: a file
 * that is there but does not parse (NULs, a cut-off write from before this
 * module, a hand edit) is a {@link DamagedRecord} that names the file and
 * why, so a reader over many records skips that one and says so, and the
 * rest proceed.
 */

import { createHash, randomUUID } from "node:crypto";
import {
  closeSync,
  fchmodSync,
  fsyncSync,
  linkSync,
  openSync,
  readFileSync,
  renameSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { link, open, readFile, rename, unlink } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import { z } from "zod";
import { isGone } from "./absent";
import { besideName, NAME_BYTES } from "./beside-name";
import { makeFolder, makeFolderSync } from "./folders";
import { shortId } from "./short-id";
import { isAlive, listedPid } from "./signal-wall";

export interface StateWriteOptions {
  /**
   * Places the file only where nothing is (a hard link, which fails with
   * `EEXIST` on an existing path, where a rename would replace it).
   */
  exclusive?: boolean;
  /**
   * The file's folder is taken as it is, never made: a write into a folder
   * that is gone fails (`ENOENT`). For a file written into a workspace's
   * clone, which nothing but its create makes (a deleted clone stays gone).
   */
  inPlace?: true;
  /** The file's exact mode, umask or not; absent, a new file's default (0o666 under the umask). */
  mode?: number;
  /**
   * Where the temporary file is made, when not beside the target: a folder
   * on the same disk whose stray files nothing reads (a project folder's
   * `.git`, beside a tree whose every file is committed).
   */
  scratchDir?: string;
}

const DEFAULT_MODE = 0o666;

/**
 * The bytes a temporary file's name holds past its target's own
 * ({@link temporaryFor}), at the longest process id: a name made to be
 * written by this module leaves them of a file name's 255.
 */
// @limit external: a process id is at most 4194304 on Linux (PID_MAX_LIMIT, proc_sys_kernel(5)), 99998 on macOS
export const TEMPORARY_ROOM = "..cawco-4194304-01234567.tmp".length;

/**
 * The name `<name><ext>` of a file this module writes, for a `name` as long
 * as what it names (a folder's encoded path): its hash in its place when the
 * whole would not fit.
 */
export const fittingName = (name: string, ext: string): string =>
  Buffer.byteLength(name + ext) + TEMPORARY_ROOM <= NAME_BYTES
    ? `${name}${ext}`
    : `${createHash("sha256").update(name).digest("hex")}${ext}`;

/** Where a write to `path` goes until it is whole: beside it, or in `scratchDir`, by a name that {@link isStrayTemporary} knows once its writer is gone. For one that streams, until {@link placeStreamedFile}. */
export const temporaryFor = (path: string, scratchDir?: string): string =>
  join(
    scratchDir ?? dirname(path),
    besideName(
      basename(path),
      `.cawco-${process.pid}-${shortId(randomUUID())}.tmp`
    )
  );

const TEMPORARY = /^\.(.+)\.cawco-(\d+)-[0-9a-f]{8}\.tmp$/u;

/** The name of the file a temporary one of this module's is becoming, or that name's hash where it is too long for one ({@link besideName}); undefined for any other name. */
export const stateTemporaryTarget = (name: string): string | undefined =>
  TEMPORARY.exec(name)?.[1];

/**
 * Whether `name` is a write that never finished: a temporary file of this
 * module's whose writer is gone (a crash, a SIGKILL). Nothing reads one, and
 * the agent's sweep removes it. Its writer is asked of the kernel (signal 0,
 * the signal wall's `isAlive`, which needs no process reader: this module
 * is the srt host's too); one not this user's to signal is alive all the
 * same. One named by a pid no process can have here (0, 1) was never this
 * module's, and is no write of its; one past any pid is no process.
 */
export const isStrayTemporary = (name: string): boolean => {
  const named = TEMPORARY.exec(name)?.[2];
  if (named === undefined) {
    return false;
  }
  const pid = Number(named);
  if (pid <= 1) {
    return false;
  }
  return !(Number.isSafeInteger(pid) && isAlive(listedPid(pid)));
};

const toBytes = (data: string | Uint8Array): Uint8Array =>
  typeof data === "string" ? Buffer.from(data) : data;

/** Flushes a directory, so a rename or link made in it survives a crash. */
const syncDir = async (dir: string): Promise<void> => {
  const handle = await open(dir, "r");
  try {
    await handle.sync();
  } finally {
    await handle.close();
  }
};

const syncDirSync = (dir: string): void => {
  const fd = openSync(dir, "r");
  try {
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
};

/** `error` with the path it is about, which the system's refusal of a write to an open file (ENOSPC) leaves out. */
const named = (error: unknown, path: string): unknown =>
  error instanceof Error && !("path" in error)
    ? Object.assign(error, { path })
    : error;

/**
 * Writes `data` to `path` whole or not at all, and durably (module doc),
 * its folder made first when it is not there.
 */
export const writeStateFile = async (
  path: string,
  data: string | Uint8Array,
  options: StateWriteOptions = {}
): Promise<void> => {
  if (!options.inPlace) {
    await makeFolder(dirname(path));
  }
  const temporary = temporaryFor(path, options.scratchDir);
  const handle = await open(temporary, "wx", options.mode ?? DEFAULT_MODE);
  try {
    try {
      await handle.writeFile(toBytes(data));
      if (options.mode !== undefined) {
        await handle.chmod(options.mode);
      }
      await handle.sync();
    } finally {
      await handle.close();
    }
    if (options.exclusive) {
      await link(temporary, path);
      await unlink(temporary);
    } else {
      await rename(temporary, path);
    }
  } catch (error) {
    await unlink(temporary).catch(() => undefined);
    throw named(error, path);
  }
  await syncDir(dirname(path));
};

/**
 * {@link writeStateFile} for content too large to hold in memory, which its
 * writer has streamed into `temporary` (on `path`'s disk) and closed:
 * flushed, renamed over `path`, and the directory flushed.
 */
export const placeStreamedFile = async (
  temporary: string,
  path: string
): Promise<void> => {
  const handle = await open(temporary, "r+");
  try {
    await handle.sync();
  } finally {
    await handle.close();
  }
  await makeFolder(dirname(path));
  await rename(temporary, path);
  await syncDir(dirname(path));
};

/** {@link writeStateFile}, synchronously: for the few writers that cannot wait. */
export const writeStateFileSync = (
  path: string,
  data: string | Uint8Array,
  options: StateWriteOptions = {}
): void => {
  if (!options.inPlace) {
    makeFolderSync(dirname(path));
  }
  const temporary = temporaryFor(path, options.scratchDir);
  const fd = openSync(temporary, "wx", options.mode ?? DEFAULT_MODE);
  try {
    try {
      writeFileSync(fd, toBytes(data));
      if (options.mode !== undefined) {
        fchmodSync(fd, options.mode);
      }
      fsyncSync(fd);
    } finally {
      closeSync(fd);
    }
    if (options.exclusive) {
      linkSync(temporary, path);
      unlinkSync(temporary);
    } else {
      renameSync(temporary, path);
    }
  } catch (error) {
    try {
      unlinkSync(temporary);
    } catch {
      // Already gone, or never made.
    }
    throw named(error, path);
  }
  syncDirSync(dirname(path));
};

/**
 * A record that is on disk and cannot be read as what it is: which file, and
 * why. What it belonged to does not run, and says so; nothing guesses what
 * it held.
 */
export class DamagedRecord extends Error {
  readonly file: string;
  readonly reason: string;
  constructor(file: string, reason: string, options?: { cause?: unknown }) {
    super(`${file} is damaged (${reason})`, options);
    this.name = "DamagedRecord";
    this.file = file;
    this.reason = reason;
  }
}

export const isDamagedRecord = (error: unknown): error is DamagedRecord =>
  error instanceof DamagedRecord;

const NUL = "\0";

/** What a record's text says is wrong with it, or nothing. */
const textProblem = (text: string): string | undefined => {
  if (text.length === 0) {
    return "it is empty";
  }
  if (text.includes(NUL)) {
    return text.replaceAll(NUL, "").length === 0
      ? `it is ${Buffer.byteLength(text)} NUL bytes`
      : "it holds NUL bytes";
  }
};

/**
 * `text`, a JSON record read from `file`, parsed and checked against
 * `schema`; a {@link DamagedRecord} when it does not parse or is not that
 * shape. The record's type is the schema's output: nothing is read back as
 * a type it was not checked against.
 */
export const parseRecord = <S extends z.ZodType>(
  file: string,
  text: string,
  schema: S
): z.output<S> => {
  const problem = textProblem(text);
  if (problem) {
    throw new DamagedRecord(file, problem);
  }
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch (error) {
    // biome-ignore lint/style/useErrorCause: the cause is passed, in the options third argument
    throw new DamagedRecord(
      file,
      error instanceof Error ? error.message : String(error),
      { cause: error }
    );
  }
  const parsed = schema.safeParse(value);
  if (!parsed.success) {
    throw new DamagedRecord(file, z.prettifyError(parsed.error), {
      cause: parsed.error,
    });
  }
  return parsed.data;
};

/** `text`, a one-value text record (a pid, an id), checked whole. */
const checkTextRecord = (file: string, text: string): string => {
  const problem = textProblem(text);
  if (problem) {
    throw new DamagedRecord(file, problem);
  }
  return text;
};

/**
 * The JSON record at `file`, checked against `schema`: undefined when there
 * is none, a {@link DamagedRecord} when there is one that does not parse or
 * is not that shape, and any other read failure as it is.
 */
export const readRecord = async <S extends z.ZodType>(
  file: string,
  schema: S
): Promise<z.output<S> | undefined> => {
  let text: string;
  try {
    text = await readFile(file, "utf8");
  } catch (error) {
    if (isGone(error)) {
      return;
    }
    throw error;
  }
  return parseRecord(file, text, schema);
};

/** {@link readRecord}, synchronously. */
export const readRecordSync = <S extends z.ZodType>(
  file: string,
  schema: S
): z.output<S> | undefined => {
  let text: string;
  try {
    text = readFileSync(file, "utf8");
  } catch (error) {
    if (isGone(error)) {
      return;
    }
    throw error;
  }
  return parseRecord(file, text, schema);
};

/** The one-value text record at `file` ({@link checkTextRecord}); undefined when there is none. */
export const readTextRecord = async (
  file: string
): Promise<string | undefined> => {
  let text: string;
  try {
    text = await readFile(file, "utf8");
  } catch (error) {
    if (isGone(error)) {
      return;
    }
    throw error;
  }
  return checkTextRecord(file, text);
};

/** {@link readTextRecord}, synchronously. */
export const readTextRecordSync = (file: string): string | undefined => {
  let text: string;
  try {
    text = readFileSync(file, "utf8");
  } catch (error) {
    if (isGone(error)) {
      return;
    }
    throw error;
  }
  return checkTextRecord(file, text);
};
