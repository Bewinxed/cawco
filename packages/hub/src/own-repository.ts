/**
 * How the hub makes the repositories it keeps for itself: a project's or an
 * area's folder (project-folder.ts) and the bare ones it serves
 * (git-remote.ts).
 *
 * Making one takes several git commands, and the hub can die inside any of
 * them. So a repository counts as made only by what the last step leaves,
 * which one rename puts there: a folder's branch at its first commit, a bare
 * one's `http.receivepack`; never by a `.git` or a `HEAD`. Short of that
 * every step is run again, over what the cut one left: `git init` "will not
 * overwrite things that are already there" (git-init(1)), so nothing is
 * taken out first but the locks of the git that was cut ({@link dropLocks}).
 *
 * One that holds history is past its making whatever it lacks, damaged some
 * other way, and is never made again ({@link holdsHistory}).
 */
import { closeSync } from "node:fs";
import { lstat, open, readdir, rm } from "node:fs/promises";
import { basename, join } from "node:path";
import { constants, inflateSync } from "node:zlib";
import { unlessGone } from "@cawco/core/absent";
import { openDirLock, tryLock, tryShare, unlock } from "@cawco/core/flock";

const LOCK = ".lock";
/** A folder of loose objects: the first two hex digits of their ids. */
const LOOSE = /^[0-9a-f]{2}$/u;
/** Enough of a loose object, deflated, to hold a commit's `tree` and `parent` lines. */
// @limit external: "commit <size>\0", "tree <id>\n" and "parent <id>\n" are under 200 bytes with sha256 ids (git's object format), and deflate adds at most 5 bytes a block
const HEAD_BYTES = 512;
const LATER_COMMIT = /^commit \d+\0tree [0-9a-f]+\nparent /u;

/** The names in `dir`; none when it is not there. */
const namesIn = (dir: string): Promise<string[]> =>
  readdir(dir).catch(unlessGone<string[]>([]));

/** Every file under `gitDir`'s `refs`, from `refs`. */
const refFiles = async (gitDir: string): Promise<string[]> => {
  const refs = join(gitDir, "refs");
  const found = await readdir(refs, {
    recursive: true,
    withFileTypes: true,
  }).catch(unlessGone([]));
  return found
    .filter((one) => !one.isDirectory())
    .map((one) => join(one.parentPath, one.name));
};

/** Whether the loose object at `path` is a commit made on another; one that can't be read is taken for one. */
const isLaterCommit = async (path: string): Promise<boolean> => {
  const file = await open(path);
  try {
    const { buffer, bytesRead } = await file.read(
      Buffer.alloc(HEAD_BYTES),
      0,
      HEAD_BYTES,
      0
    );
    const head = inflateSync(buffer.subarray(0, bytesRead), {
      finishFlush: constants.Z_SYNC_FLUSH,
    });
    return LATER_COMMIT.test(head.toString("latin1"));
  } catch {
    return true;
  } finally {
    await file.close();
  }
};

/**
 * Whether the repository at `gitDir` holds more than a making leaves: a ref,
 * a pack, or a commit on another. A making cut just before its branch was
 * put at the first commit leaves that commit, which no other was made on. Read
 * from the files, since git reads nothing of a repository that lost its
 * `HEAD`. A `gitDir` that is no folder (a linked worktree's file) is not the
 * hub's making.
 */
export const holdsHistory = async (gitDir: string): Promise<boolean> => {
  const there = await lstat(gitDir).catch(unlessGone(undefined));
  if (!there) {
    return false;
  }
  if (!there.isDirectory()) {
    return true;
  }
  const objects = join(gitDir, "objects");
  const [top, refs, packs, folders] = await Promise.all([
    namesIn(gitDir),
    refFiles(gitDir),
    namesIn(join(objects, "pack")),
    namesIn(objects),
  ]);
  if (
    top.includes("packed-refs") ||
    refs.some((path) => !path.endsWith(LOCK)) ||
    packs.some((name) => name.endsWith(".pack"))
  ) {
    return true;
  }
  for (const folder of folders.filter((name) => LOOSE.test(name))) {
    for (const name of await namesIn(join(objects, folder))) {
      // One still being written (`tmp_obj_…`) is no object yet.
      if (
        !name.startsWith("tmp_") &&
        (await isLaterCommit(join(objects, folder, name)))
      ) {
        return true;
      }
    }
  }
  return false;
};

/**
 * What a git that moves refs holds: every lock at `gitDir` and on its refs,
 * and the new packed-refs it writes under that file's lock, which git makes
 * only where none stands (refs/packed-backend.c).
 */
const locksIn = async (gitDir: string): Promise<string[]> => {
  const [top, refs] = await Promise.all([namesIn(gitDir), refFiles(gitDir)]);
  return [...top.map((name) => join(gitDir, name)), ...refs].filter(
    (path) => path.endsWith(LOCK) || basename(path) === "packed-refs.new"
  );
};

/**
 * Takes out the locks a git left at `gitDir` when it was cut: the next one
 * is refused while they stand. Only for a repository not made yet, which
 * nothing but the hub's making works in, one at a time.
 */
export const dropLocks = async (gitDir: string): Promise<void> => {
  const locks = await locksIn(gitDir);
  await Promise.all(locks.map((path) => rm(path, { force: true })));
};

/** Takes out the lock at `path` when it was taken before this hub began. */
const dropOlder = async (path: string): Promise<void> => {
  const lock = await lstat(path).catch(unlessGone(undefined));
  if (lock && lock.mtimeMs < performance.timeOrigin) {
    await rm(path, { force: true });
  }
};

/**
 * Takes out the locks on the refs of a made repository whose git died with an
 * earlier hub: `git commit` moves the branch and only then lets go of
 * `HEAD.lock`, and every commit after one cut between the two is refused.
 * Sessions commit there too, so a lock goes only when it was taken before
 * this hub began: a git holds one on a ref for milliseconds. The index's is
 * left alone, which a session's `git commit` holds while its message is
 * written.
 */
export const dropDeadRefLocks = async (gitDir: string): Promise<void> => {
  for (const path of await locksIn(gitDir)) {
    if (basename(path) !== "index.lock") {
      await dropOlder(path);
    }
  }
};

/**
 * `spawn` starts a git that writes to the served repository at `gitDir`, with
 * the descriptor it is given among the child's own (`stdio`): a share of the
 * folder's lock, which that git and all it starts hold until the last of them
 * ends, the maintenance a push leaves running included, whatever becomes of
 * the hub.
 */
export const whileItLives = <T>(
  gitDir: string,
  spawn: (share: number) => T
): T => {
  const fd = openDirLock(gitDir);
  try {
    tryShare(fd);
    return spawn(fd);
  } finally {
    closeSync(fd);
  }
};

/**
 * Takes out the ref locks a push to the served repository at `gitDir` left
 * when it died with an earlier hub, each of which refuses every later push
 * to its branch, and the lock of the maintenance it had begun, under which
 * git packs the repository no more and says nothing (builtin/gc.c). Answers
 * false, having touched nothing, while a git that began one still lives
 * ({@link whileItLives}): what it holds is its own.
 */
export const dropCutPush = async (gitDir: string): Promise<boolean> => {
  const fd = openDirLock(gitDir);
  if (!tryLock(fd)) {
    closeSync(fd);
    return false;
  }
  try {
    await dropDeadRefLocks(gitDir);
    await dropOlder(join(gitDir, "objects", "maintenance.lock"));
    return true;
  } finally {
    unlock(fd);
  }
};
