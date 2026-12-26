/**
 * One move of a file, a folder or a link between places of this machine that
 * may be on different disks: `~/.cawco`, `~/.claude`, a harness's home. A
 * rename crosses no disk (rename(2), EXDEV), and a person may keep any of
 * these on another one.
 */
import { createHash } from "node:crypto";
import {
  cp,
  lstat,
  open,
  readdir,
  readlink,
  rename,
  stat,
} from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import { errnoCode, unlessGone } from "@cawco/core/absent";
import { bytesOf, hashFile } from "./byte-names";
import { removeTree } from "./remove-tree";

/** Flushes `path` (a file or a folder) to the disk. */
export const flush = async (path: string): Promise<void> => {
  const handle = await open(path, "r");
  try {
    await handle.sync();
  } finally {
    await handle.close();
  }
};

/** Flushes what is at `path`, a folder after everything in it; links are left as they are. */
export const flushTree = async (path: string): Promise<void> => {
  const info = await lstat(path);
  if (info.isDirectory()) {
    for (const name of await readdir(path)) {
      await flushTree(join(path, name));
    }
  }
  if (info.isDirectory() || info.isFile()) {
    await flush(path);
  }
};

const hashOf = (path: string): Promise<string> =>
  hashFile(bytesOf(path), new Bun.CryptoHasher("sha256"));

/** Whether two paths lead to one folder or file, by a link or a mount on the way; not where nothing is at either. */
export const sameEntry = async (a: string, b: string): Promise<boolean> => {
  const [one, two] = await Promise.all(
    [a, b].map((path) => stat(path).catch(unlessGone(undefined)))
  );
  return (
    one !== undefined &&
    two !== undefined &&
    one.dev === two.dev &&
    one.ino === two.ino
  );
};

/** Whether two paths are one place: one name in one folder, reached two ways. Nothing is moved from the one to the other. */
export const samePlace = async (a: string, b: string): Promise<boolean> =>
  basename(a) === basename(b) && (await sameEntry(dirname(a), dirname(b)));

/**
 * Whether `at` holds everything `what` does: the same file, the same link, or
 * a folder with all of it and maybe more. Never one thing by two paths:
 * `what` is then the only one there is.
 */
const holdsAll = async (at: string, what: string): Promise<boolean> => {
  const there = await lstat(at).catch(unlessGone(undefined));
  if (!there) {
    return false;
  }
  const here = await lstat(what);
  if (here.dev === there.dev && here.ino === there.ino) {
    return false;
  }
  if (here.isDirectory()) {
    if (!there.isDirectory()) {
      return false;
    }
    for (const name of await readdir(what)) {
      if (!(await holdsAll(join(at, name), join(what, name)))) {
        return false;
      }
    }
    return true;
  }
  if (here.isSymbolicLink()) {
    return (
      there.isSymbolicLink() && (await readlink(at)) === (await readlink(what))
    );
  }
  return (
    here.isFile() &&
    there.isFile() &&
    here.size === there.size &&
    (await hashOf(at)) === (await hashOf(what))
  );
};

/** What stands at `path`, each entry of it by what every write moves: read again and the same, nothing was written there. */
const marksOf = async (path: string): Promise<string> => {
  const info = await lstat(path, { bigint: true });
  const own = `${path}\0${info.ino}\0${info.mode}\0${info.size}\0${info.mtimeNs}\0${info.ctimeNs}\n`;
  if (!info.isDirectory()) {
    return own;
  }
  const names = (await readdir(path)).sort();
  const inner = await Promise.all(
    names.map((name) => marksOf(join(path, name)))
  );
  return own + inner.join("");
};

const isStill = async (path: string, marks: string): Promise<boolean> =>
  (await marksOf(path).catch(unlessGone(undefined))) === marks;

/**
 * `from` gone, where it is still as `marks` ({@link marksOf}) has it; whether
 * it is. THE GAP THAT IS LEFT: something written into `from` between this
 * look and its removal goes with it, where a rename would have carried it.
 * No call closes that across disks; the look comes last, and reads no
 * content, so it is as short as it gets.
 */
const goneIfStill = async (from: string, marks: string): Promise<boolean> => {
  if (!(await isStill(from, marks))) {
    return false;
  }
  await removeTree(from);
  return true;
};

/**
 * Ends a move of `from` to `to` that was cut short once its copy stood whole,
 * which leaves as much of `from` as was not removed yet, all of it at `to`
 * too: that goes. Whether it did: anything else at `to`, or in `from`, stays.
 */
export const endMove = async (from: string, to: string): Promise<boolean> => {
  const marks = await marksOf(from);
  const held = await holdsAll(to, from).catch(unlessGone(false));
  return held && (await goneIfStill(from, marks));
};

/** Where the copy of `from` is made before it is called `to`: beside it, on its disk, by a name these two alone have, so the move asked for again finds what one cut short left. */
const copyOf = (from: string, to: string): string =>
  join(
    dirname(to),
    `.cawco-moving-${createHash("sha256").update(`${from}\0${to}`).digest("hex").slice(0, 16)}`
  );

/** `from` copied to `copy`, whole and on the disk, its {@link marksOf} as it was copied; undefined where it was written in meanwhile, an entry of it gone among that. */
const settledCopy = async (
  from: string,
  copy: string
): Promise<string | undefined> => {
  await removeTree(copy);
  try {
    const marks = await marksOf(from);
    await cp(from, copy, {
      recursive: true,
      preserveTimestamps: true,
      verbatimSymlinks: true,
    });
    await flushTree(copy);
    return (await isStill(from, marks)) ? marks : undefined;
  } catch (error) {
    return unlessGone(undefined)(error);
  }
};

/** How many copies a move makes of a `from` that is written in meanwhile before it leaves it where it is. Ours: one write in passing is past by the second, and what is written all the time never lets it settle. */
const COPIES = 3;

/**
 * `from` moved to `to`, whole or not at all, as a rename does it. Across
 * disks it is copied beside `to`, links as links and every mode as it is,
 * flushed to the disk, and only then called `to`; `from` goes last, and only
 * as it was copied: written in meanwhile, it is copied again, up to
 * {@link COPIES} times. So a copy that fails, is cut short by a full disk or
 * a loss of power, or never settles, leaves `from` as it is and nothing
 * called `to`; and a move cut short after that leaves `to` whole, and ends
 * when it is asked for again ({@link endMove}). Where the two are one place
 * under two mounts, nothing moves.
 */
export const relocate = async (from: string, to: string): Promise<void> => {
  try {
    await rename(from, to);
    return;
  } catch (error) {
    if (errnoCode(error) !== "EXDEV") {
      throw error;
    }
  }
  if ((await samePlace(from, to)) || (await endMove(from, to))) {
    return;
  }
  const copy = copyOf(from, to);
  try {
    for (let copies = 0; copies < COPIES; copies += 1) {
      const marks = await settledCopy(from, copy);
      if (marks === undefined) {
        continue;
      }
      await rename(copy, to);
      await flush(dirname(to));
      if (await goneIfStill(from, marks)) {
        return;
      }
      await rename(to, copy);
    }
    throw new Error(
      `${from} stays where it is: it was written in each time it was copied to ${to}.`
    );
  } catch (error) {
    // The move's own failure is the one to say; what is left of the copy goes with the next try.
    await removeTree(copy).catch(() => undefined);
    throw error;
  }
};
