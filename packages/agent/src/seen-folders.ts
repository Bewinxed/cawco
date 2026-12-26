/**
 * Each project checkout's folder as this machine last saw it standing: by
 * its path, its identity on disk (device, inode and birth time), kept in
 * CawCo's data dir (core `seenFoldersPath`); nothing is written into the
 * folder. Recorded each time the hub reads whether the checkout's folder
 * stands (core `CONTROL_FOLDERS_STAND`), so once a folder is moved or
 * renamed by hand within its disk, the folder found at its new path is
 * known as the same one (Locate folder, core `CONTROL_FOLDER_LOOK`): a
 * rename keeps all three, as Time Machine's sticky exclusion "follows a
 * file or directory" (tmutil(8)). A folder made again at the old path, or
 * a copy, has another inode or birth time.
 *
 * Beside them, each folder of a project or a session that was a disk of its
 * own as it was last seen or run in, the root of what was mounted there
 * ({@link diskAway}).
 */
import { readdir, realpath, stat } from "node:fs/promises";
import { dirname, normalize } from "node:path";
import { makeLock } from "@cawco/core/keyed-lock";
import { seenFoldersPath } from "@cawco/core/paths/cawco";
import { readRecord, writeStateFile } from "@cawco/core/state-file";
import { SeenFoldersSchema } from "./stored-shapes";

/** A folder's identity on disk, as `stat` read it: big numbers as their decimal strings. */
export interface SeenFolder {
  /** When it was recorded, ms since the epoch. */
  at: number;
  /** Its birth time, in nanoseconds; "0" where the filesystem keeps none. */
  born: string;
  dev: string;
  ino: string;
}

/** `seen-folders.json`: each checkout's folder by its normalised absolute path. */
export interface SeenFolders {
  folders: Record<string, SeenFolder>;
  /** When each folder that was a disk of its own was last seen so, ms since the epoch, by the same path. */
  mounts?: Record<string, number>;
}

/** The identity of the folder at `path` (a link to one as that folder), or undefined when no folder stands there. */
const folderIdentity = async (
  path: string
): Promise<Omit<SeenFolder, "at"> | undefined> => {
  const info = await stat(path, { bigint: true }).catch(() => undefined);
  return info?.isDirectory()
    ? {
        born: String(info.birthtimeNs),
        dev: String(info.dev),
        ino: String(info.ino),
      }
    : undefined;
};

/** The record; none yet, or one that does not read, reads as empty: it only ever tells, never refuses. */
const readSeen = async (): Promise<SeenFolders> =>
  (await readRecord(seenFoldersPath(), SeenFoldersSchema).catch(
    () => undefined
  )) ?? { folders: {} };

const writes = makeLock();

/** Whether `path`, links followed, is the root of a disk of its own: on another device than the folder it is in. */
const isDisk = async (path: string): Promise<boolean> => {
  const at = await realpath(path);
  const [own, above] = await Promise.all([stat(at), stat(dirname(at))]);
  return own.dev !== above.dev;
};

/**
 * Whether the folder at `path` stands empty in place of a disk that was there
 * when it was last seen: unmounted, it leaves the folder it was mounted on.
 * Told by three things at once, so a folder somebody emptied never reads so:
 * it was a disk's root, it is none now, and it holds nothing. A look that
 * fails is no such word.
 */
export const diskAway = async (path: string): Promise<boolean> => {
  const key = normalize(path);
  if ((await readSeen()).mounts?.[key] === undefined) {
    return false;
  }
  return await Promise.all([isDisk(key), readdir(key)]).then(
    ([disk, held]) => !disk && held.length === 0,
    () => false
  );
};

/** The folder at `path` is seen, or run in, as it stands now: kept while it is a disk of its own, and no more once it is a plain folder ({@link diskAway}). */
const noteDisk = async (file: SeenFolders, key: string): Promise<boolean> => {
  const disk = await isDisk(key).catch(() => undefined);
  if (disk === undefined || disk === (file.mounts?.[key] !== undefined)) {
    return false;
  }
  const { [key]: _was, ...others } = file.mounts ?? {};
  file.mounts = disk ? { ...others, [key]: Date.now() } : others;
  return true;
};

/** A session runs in the folder at `path` ({@link noteDisk}); one that can't be kept is said, and stops nothing. */
export const ranIn = (path: string): Promise<void> =>
  writes
    .run(async () => {
      const file = await readSeen();
      if (await noteDisk(file, normalize(path))) {
        await writeStateFile(
          seenFoldersPath(),
          `${JSON.stringify(file, null, 2)}\n`
        );
      }
    })
    .catch((error: unknown) =>
      console.warn(
        `[seen-folders] whether ${path} is a disk of its own was not kept: ${error instanceof Error ? error.message : String(error)}`
      )
    );

/**
 * Whether a folder stands at each of `paths`, in their order, each one
 * that does recorded as it stands now. The empty folder a disk left is none
 * ({@link diskAway}). A record that could not be written
 * is said, never thrown: the answer stands either way.
 */
export const foldersStand = async (
  paths: readonly string[]
): Promise<boolean[]> => {
  const seen = await Promise.all(
    paths.map(async (path) => {
      const key = normalize(path);
      const away = await diskAway(key);
      return { key, identity: away ? undefined : await folderIdentity(key) };
    })
  );
  const standing = seen.filter((one) => one.identity !== undefined);
  if (standing.length > 0) {
    await writes
      .run(async () => {
        const file = await readSeen();
        const at = Date.now();
        for (const { key, identity } of standing) {
          if (identity) {
            file.folders[key] = { ...identity, at };
            await noteDisk(file, key);
          }
        }
        await writeStateFile(
          seenFoldersPath(),
          `${JSON.stringify(file, null, 2)}\n`
        );
      })
      .catch((error: unknown) =>
        console.warn(
          `[seen-folders] the checkouts' folders stand, but were not recorded: ${error instanceof Error ? error.message : String(error)}`
        )
      );
  }
  return seen.map((one) => one.identity !== undefined);
};

/**
 * Whether the folder at `path` is the one last seen standing at `was`:
 * the same device, inode and birth time. Null when no folder was recorded
 * at `was`, or none stands at `path`.
 */
export const sameFolderAs = async (
  path: string,
  was: string
): Promise<boolean | null> => {
  const now = await folderIdentity(normalize(path));
  const then = (await readSeen()).folders[normalize(was)];
  if (!(now && then)) {
    return null;
  }
  return (
    now.dev === then.dev &&
    now.ino === then.ino &&
    (now.born === "0" || then.born === "0" || now.born === then.born)
  );
};

/** A folder stands at `path` (a link to one counts). */
export const folderStands = async (path: string): Promise<boolean> =>
  (await folderIdentity(normalize(path))) !== undefined;
