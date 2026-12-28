/**
 * A step on a session's own folder (own-folders.ts) that failed because a
 * disk is full, said in those words. git does not always say it: a checkout
 * whose write fails ends in "unable to write file <path>" with no reason
 * (entry.c `write_entry`), and takes what it had written away again, so the
 * room is there once more when anybody looks. And a start that failed
 * because a file of CawCo's own could not be written ({@link startUnwritten}).
 */
import { access, constants, realpath } from "node:fs/promises";
import { dirname } from "node:path";
import { errnoCode } from "@cawco/core/absent";
import { isOwnPath } from "@cawco/core/folders";
import { freeBytes } from "@cawco/core/free-bytes";
import { lastOutput } from "@cawco/core/output-tail";
import { KindedError } from "@cawco/core/relaunch";
import { spawnWords } from "@cawco/core/words/spawn";
import { workWords } from "@cawco/core/words/work";
import { sizeWords } from "@cawco/core/words/workspace-holding";
import { Schema } from "effect";
import { bytesOf, statAt } from "./byte-names";
import { byPlace, mountOf, mountTable } from "./folder-use";
import { takesNoWrite } from "./private-files";
import { errorText, warn } from "./session-log";

/** A step that failed for want of room, in the words a person is told. */
class DiskFull extends Schema.TaggedError<DiskFull>()("DiskFull", {
  cause: Schema.Defect(),
  message: Schema.String,
}) {}

/** How a failure says there was no room, in the C locale git runs in: the system's words for ENOSPC, and git's own where a write took nothing (csum-file.c `flush`: "Out of diskspace"). */
const NO_SPACE =
  /no space left on device|out of disk ?space|disk (?:is )?full/iu;
/** The same for the person's share of a disk used up (EDQUOT). */
const NO_QUOTA = /disk quota exceeded/iu;

/** Whether `error` says the person's quota is used up. */
const saysNoQuota = (error: unknown): boolean =>
  errnoCode(error) === "EDQUOT" || NO_QUOTA.test(errorText(error));

/** Whether `error` says a disk had no room left for this person. */
export const saysNoRoom = (error: unknown): boolean =>
  error instanceof DiskFull ||
  errnoCode(error) === "ENOSPC" ||
  NO_SPACE.test(errorText(error)) ||
  saysNoQuota(error);

/** What a disk writes for files past their own blocks: a folder's entries, its record of each. */
const MARGIN = 0.1;
/** What a disk gives a file at least. */
const BLOCK_BYTES = 4096;

/** The bytes files of these `sizes` take on disk, each in whole blocks, {@link MARGIN} on top. */
export const bytesOnDisk = (sizes: Iterable<number>): number => {
  let sum = 0;
  for (const size of sizes) {
    sum += Math.ceil(size / BLOCK_BYTES) * BLOCK_BYTES;
  }
  return Math.ceil(sum * (1 + MARGIN));
};

/** Less than this free is a full disk, whatever a failure says of it: no file git makes of ours fits with its record. */
const NEXT_TO_NOTHING = 1024 * 1024;

/** The deepest folder at or above `path` that stands, by its real path. */
const standingAbove = async (path: string): Promise<string> => {
  let at = path;
  while (!(await statAt(bytesOf(at))) && dirname(at) !== at) {
    at = dirname(at);
  }
  return await realpath(at);
};

/** Of the disks `places` are on, the one with the least room: where it is mounted, and its free bytes. */
const fullest = async (
  places: readonly string[]
): Promise<{ disk: string; free: number } | undefined> => {
  const mounts = byPlace(await mountTable());
  const disks = await Promise.all(
    places.map(async (place) => {
      const real = await standingAbove(place);
      return {
        disk: mountOf(mounts, real)?.at ?? real,
        free: await freeBytes(real),
      };
    })
  );
  return disks.sort((a, b) => a.free - b.free)[0];
};

/** What a step wrote to, and what it was doing to the folder. */
interface Writing {
  act: "made" | "put away" | "saved";
  /** The bytes it writes ({@link bytesOnDisk}), read once it has failed. */
  need?: () => Promise<number>;
  path: string;
  places: readonly string[];
}

/** The fullest disk of `places`, where `cause` was for want of room there, with what `need` came to when that is more than it has; undefined when it was for something else. */
const shortOf = async (
  cause: unknown,
  { need, places }: Pick<Writing, "need" | "places">
): Promise<{ disk: string; free: number; needed?: number } | undefined> => {
  // A look that fails too takes nothing from the failure it is about.
  const [least, needed] = await Promise.all([
    fullest(places).catch(() => undefined),
    need?.().catch(() => undefined),
  ]);
  if (!least) {
    return;
  }
  const short = needed !== undefined && least.free < needed;
  return short || saysNoRoom(cause) || least.free < NEXT_TO_NOTHING
    ? { ...least, ...(short ? { needed } : {}) }
    : undefined;
};

/** `cause` as the full disk it was for ({@link roomSaid}); undefined when it was for something else, or says so already. */
const fullDisk = async (
  cause: unknown,
  { act, need, path, places }: Writing
): Promise<DiskFull | undefined> => {
  if (cause instanceof DiskFull) {
    return;
  }
  const short = await shortOf(cause, { need, places });
  if (!short) {
    return;
  }
  // Its end alone: git names every file it could not write.
  warn(`[own-folders] ${path}: ${lastOutput(errorText(cause))}`);
  return new DiskFull({
    cause,
    message: spawnWords.folderNoRoom(
      path,
      act,
      short.disk,
      sizeWords(short.free),
      short.needed === undefined ? undefined : sizeWords(short.needed),
      saysNoQuota(cause)
    ),
  });
};

/** `cause`, which ended the cut of a workspace that writes to `places`, as the full disk it was for, in words said of the cut (core words/work.ts `diskFull`); undefined when it was for something else. */
export const cutNoRoom = async (
  cause: unknown,
  places: readonly string[]
): Promise<Error | undefined> => {
  const short = await shortOf(cause, { places });
  return (
    short &&
    new Error(
      workWords.diskFull(short.disk, sizeWords(short.free), saysNoQuota(cause)),
      { cause }
    )
  );
};

/**
 * `work` on the session's folder at `path`, a failure for want of room
 * thrown as that, naming the fullest disk of `places` and what it has free:
 * one the system says, or any failure on a disk with less than `need`, the
 * bytes `work` had to write, or {@link NEXT_TO_NOTHING}. `act` is what was
 * being done to the folder. Any other failure stands.
 */
export const roomSaid = async <T>(
  said: Writing,
  work: () => Promise<T>
): Promise<T> => {
  try {
    return await work();
  } catch (error) {
    throw (await fullDisk(error, said)) ?? error;
  }
};

/** The part of `error` the system gave: itself, or what caused it, with its code. */
export const systemPart = (error: unknown): unknown => {
  let at = error;
  while (errnoCode(at) === undefined && at instanceof Error && at.cause) {
    at = at.cause;
  }
  return at;
};

/** The path a system's error is about, when it says one. */
const pathOf = (error: unknown): string | undefined =>
  error instanceof Error && "path" in error && typeof error.path === "string"
    ? error.path
    : undefined;

/** The folder that keeps `path` from being written, the deepest at or above it that stands; none when that takes a write, or is a file. */
const shutFolder = async (path: string): Promise<string | undefined> => {
  // One below a folder nothing may look into is not told from one that is gone.
  const at = await standingAbove(path).catch(() => dirname(path));
  const isFile = (await statAt(bytesOf(at)).catch(() => undefined))?.isFile();
  const takes = await access(at, constants.W_OK + constants.X_OK).then(
    () => true,
    () => false
  );
  return isFile || takes ? undefined : at;
};

/**
 * `error`, which ended a session's start, as a file that could not be
 * written, in the words a person is told: which disk is full, or which of
 * CawCo's own folders takes no write. Undefined when it was for something
 * else. Its kind keeps all the session was sent for its next start (core
 * relaunch.ts `not-written`).
 */
export const startUnwritten = async (
  error: unknown
): Promise<KindedError | undefined> => {
  if (error instanceof DiskFull) {
    return new KindedError("not-written", error.message);
  }
  const system = systemPart(error);
  const path = pathOf(system);
  if (path === undefined || !takesNoWrite(system)) {
    return;
  }
  if (saysNoRoom(system)) {
    // A look that fails too takes nothing from the failure it is about.
    const full = await fullest([path]).catch(() => undefined);
    return new KindedError(
      "not-written",
      spawnWords.startNoRoom(full?.disk ?? dirname(path), saysNoQuota(system))
    );
  }
  const folder = isOwnPath(path) ? await shutFolder(path) : undefined;
  return folder === undefined
    ? undefined
    : new KindedError(
        "not-written",
        spawnWords.startNotWritable(folder, errnoCode(system) ?? "")
      );
};
