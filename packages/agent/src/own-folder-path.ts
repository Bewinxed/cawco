/**
 * How a session's own folder (own-folders.ts) comes to its path. A program
 * the session left behind may write there by name while the folder is away,
 * many times a second, so nothing is ever made at the path itself: git
 * checks the folder out beside it ({@link cuttingOf}), everything kept is
 * put in it there, and one last step takes the path ({@link takePath}).
 * Where the disk can exchange two names in one step (rename-flags.ts), no
 * writer can come between.
 *
 * Whatever stood at the path goes beside it under a name of its own
 * ({@link setAside}), which is on the folder's record before it is there,
 * so its session is told of each one however many tries it took.
 */
import { rename } from "node:fs/promises";
import { basename, dirname, join, resolve } from "node:path";
import { errnoCode, unlessGone } from "@cawco/core/absent";
import { writeStateFile } from "@cawco/core/state-file";
import { spawnWords } from "@cawco/core/words/spawn";
import {
  bytesOf,
  dropEmpty,
  dropFolders,
  holdsFiles,
  moveEntry,
  permissionsOf,
  statAt,
  whileOpen,
} from "./byte-names";
import { programsIn } from "./folder-use";
import { exchange, NO_FLAG, renameExclusive } from "./rename-flags";
import { warn } from "./session-log";

/** The folder beside every session's own that folders are cut in. */
const CUTTING = ".cawco-cutting";

/** Where the folder at `path` is cut: under its own name, which git calls its worktree by, in a folder beside it. */
export const cuttingOf = (path: string): string =>
  join(dirname(path), CUTTING, basename(path));

/** The one line of a worktree's `.git` file (gitrepository-layout(5)). */
const GIT_FILE = /^gitdir: (.+)\n?$/u;

/** The git directory the `.git` file in the folder at `dir` names, and whether by a path from there (`worktree.useRelativePaths`); undefined when it has none. */
const namedIn = async (
  dir: string
): Promise<{ gitDir: string; relative: boolean } | undefined> => {
  const file = join(dir, ".git");
  const named = (await statAt(bytesOf(file)))?.isFile()
    ? GIT_FILE.exec(await Bun.file(file).text())?.[1]
    : undefined;
  return named
    ? { gitDir: resolve(dir, named), relative: resolve(named) !== named }
    : undefined;
};

/** Whether the git directory the worktree at `path` names is there. */
export const namesRepository = async (path: string): Promise<boolean> => {
  const named = await namedIn(path);
  return (
    named !== undefined && (await statAt(bytesOf(named.gitDir))) !== undefined
  );
};

/** Whether the folder being cut at `cutting` is git's whole checkout: it holds the worktree's lock until it is (builtin/worktree.c `add_worktree`). */
export const isWholeCut = async (cutting: string): Promise<boolean> => {
  const named = await namedIn(cutting);
  return (
    named !== undefined &&
    (await statAt(bytesOf(named.gitDir))) !== undefined &&
    (await statAt(bytesOf(join(named.gitDir, "locked")))) === undefined
  );
};

/** git's file `file` written again whole, at the permissions it has. */
const rewritten = async (file: string, text: string): Promise<void> => {
  const found = await statAt(bytesOf(file));
  await writeStateFile(file, text, {
    ...(found ? { mode: permissionsOf(found) } : {}),
  });
};

/**
 * The worktree at `cutting` told to its repository, and its repository to
 * it, as they are once it is at its own path, before it is: git finds it by
 * these alone, so no moment follows the rename in which it does not. Run
 * again, it changes nothing.
 */
const pointed = async (cutting: string): Promise<{ relative: boolean }> => {
  const named = await namedIn(cutting);
  if (!named) {
    throw new Error(
      `${cutting} is no git worktree, so it was not put in place.`
    );
  }
  const { gitDir, relative } = named;
  const record = join(gitDir, "gitdir");
  const at = await Bun.file(record).text();
  const own = at.replace(`/${CUTTING}/`, "/");
  if (own !== at) {
    await rewritten(record, own);
  }
  if (relative) {
    // By its full path, which holds in both places.
    await rewritten(join(cutting, ".git"), `gitdir: ${gitDir}\n`);
  }
  return { relative };
};

/** Told where something of the path's was moved, before it is there. */
export type Noted = (found: string) => Promise<void>;

/** How many names one moment may give before they are told apart by a number. */
let nth = 0;

/** A name of its own beside `path` for something of that folder's, `what` it is. */
export const besideName = (path: string, what: string): string => {
  nth += 1;
  return `${path}.${what}-${new Date().toISOString().replaceAll(":", "")}-${nth}`;
};

/** What stands at `at`, which was written at the path `path` of a folder that was away, moved beside that path whole; folders with nothing in them go. */
export const setAside = async (
  at: string,
  path: string,
  noted: Noted
): Promise<void> => {
  const bytes = bytesOf(at);
  const there = await statAt(bytes);
  if (!there) {
    return;
  }
  if (there.isDirectory() && !(await holdsFiles(bytes))) {
    await dropFolders(bytes);
    if (!(await statAt(bytes))) {
      return;
    }
  }
  const found = besideName(path, "found");
  await noted(found);
  await moveEntry(bytes, bytesOf(found)).catch(unlessGone(undefined));
  warn(
    `[own-folders] ${path} was written in while its folder was away: that is in ${found}`
  );
};

/** How often a path another program keeps making is tried for, on a disk that can't exchange two names; on one that can, only a path that comes and goes takes a second. */
const TRIES = 8;

/** What a rename answers when something stands at the new name. */
const TAKEN: ReadonlySet<string | undefined> = new Set([
  "EEXIST",
  "ENOTDIR",
  "ENOTEMPTY",
]);

/** `exchange` of `from` and `path`, whatever keeps the person who has both from moving what stands at `path`: the errno's name when it fails. */
const exchanged = async (
  from: string,
  path: string
): Promise<string | undefined> => {
  const [a, b] = [bytesOf(from), bytesOf(path)];
  try {
    await whileOpen({
      act: () => {
        const code = exchange(from, path);
        return code === undefined
          ? Promise.resolve()
          : Promise.reject(Object.assign(new Error(code), { code }));
      },
      folders: [a, b],
      now: (at) => (at === a ? b : a),
    });
  } catch (error) {
    const code = errnoCode(error);
    if (code === undefined) {
      throw error;
    }
    return code;
  }
};

/** `from` renamed to `path` where nothing stands: whether it was. */
const renamedTo = async (from: string, path: string): Promise<boolean> => {
  let failed = renameExclusive(from, path);
  if (NO_FLAG.has(failed)) {
    failed = await rename(from, path).then(() => undefined, errnoCode);
  }
  if (failed === undefined) {
    return true;
  }
  if (TAKEN.has(failed)) {
    return false;
  }
  throw new Error(`Renaming ${from} to ${path} failed (${failed}).`);
};

/** The folder at `from`, whole, put at its own path `path` in one step, whatever writes there meanwhile; what stood there is moved beside it. Refused, with `from` as it was, when the path can't be had. */
export const takePath = async (
  from: string,
  path: string,
  noted: Noted
): Promise<void> => {
  for (let tried = 0; tried < TRIES; tried += 1) {
    if (!(await statAt(bytesOf(path)))) {
      if (await renamedTo(from, path)) {
        return;
      }
      continue;
    }
    const failed = await exchanged(from, path);
    if (failed === undefined) {
      // What stood at the path is where the folder was.
      await setAside(from, path, noted);
      return;
    }
    if (NO_FLAG.has(failed)) {
      await setAside(path, path, noted);
    } else if (failed !== "ENOENT") {
      throw new Error(`Renaming ${from} to ${path} failed (${failed}).`);
    }
  }
  throw new Error(
    spawnWords.folderPathTaken(path, await programsIn(path).catch(() => []))
  );
};

/** What is left at `cuttingOf(path)` once its folder is at `path`, by a try cut short as it took it: what stood at the path. Moved beside it, and the folder that held it gone. */
export const clearLeftCut = async (
  path: string,
  noted: Noted
): Promise<void> => {
  const cutting = cuttingOf(path);
  await setAside(cutting, path, noted);
  await dropEmpty(bytesOf(dirname(cutting)));
};

/** The folder cut at `cuttingOf(path)` put at `path` ({@link takePath}); answers whether its `.git` named its repository by a path from there, which `git worktree repair` writes again. */
export const placeCut = async (
  path: string,
  noted: Noted
): Promise<{ relative: boolean }> => {
  const cutting = cuttingOf(path);
  const how = await pointed(cutting);
  await takePath(cutting, path, noted);
  await dropEmpty(bytesOf(dirname(cutting)));
  return how;
};
