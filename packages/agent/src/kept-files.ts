/**
 * What a session's own folder (own-folders.ts) held that is in no
 * repository, and that no tool makes again: the files and folders git
 * ignores that its session wrote (an edited `.env`, a `dev.db`, a `build`
 * with something written by hand in it), its empty folders, and anything
 * its removal found on no list. As the folder is removed they are moved
 * beside its record (core `ownFolderKeptDir`) in one rename, all that is
 * left of it (own-folder-removal.ts), and moved back as it is cut again: on
 * the one filesystem a home is, so an entry is in the folder or beside the
 * record whenever the agent ends, and neither step copies it. What the
 * system will not let go of on the way ends beside them, under a name of
 * its own ({@link strand}), and is said: it keeps nothing from waking.
 */

import { lstat } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname } from "node:path";
import { makeFolder } from "@cawco/core/folders";
import type { FolderLeft } from "@cawco/core/injected";
import { ownFolderKeptDir } from "@cawco/core/paths/own-folder";
import {
  type Bytes,
  bytesOf,
  filesUnder,
  mergeInto,
  moveEntry,
  pathIn,
  refusal,
  shown,
  statAt,
} from "./byte-names";
import { besideName } from "./own-folder-path";
import { removeTree } from "./remove-tree";

/** Where what was kept of the folder at `path` is on this machine. */
export const keptDirOf = (path: string): string =>
  ownFolderKeptDir(homedir(), path);

/**
 * What is kept of the folder at `path`, as its inventory named it (`tops`,
 * folder-inventory.ts `kept`: a folder whole, ending in `/`), and anything
 * past those by itself.
 */
export const keptOf = async (
  path: string,
  tops: readonly Bytes[]
): Promise<Bytes[]> => {
  const dir = bytesOf(keptDirOf(path));
  const there: Bytes[] = [];
  for (const top of tops) {
    if (await statAt(pathIn(dir, top.replace(TRAILING_SLASH, "")))) {
      there.push(top);
    }
  }
  const named = new Set(there);
  const past = (await filesUnder(dir)).filter(
    (file) =>
      !(
        named.has(file) ||
        there.some((top) => top.endsWith("/") && file.startsWith(top))
      )
  );
  return [...there, ...past];
};

/** A folder's entry ends in it. */
const TRAILING_SLASH = /\/$/u;

/** Told what of a folder could not be put where it belongs, before it is moved there. */
export type LeftNoted = (left: FolderLeft) => Promise<void>;

/** The entries `names` of the folder at `path`, which the system would not let go of where they are, in `from`, moved beside what is kept of the folder with all else `from` has: one rename, which nothing set on what is in it refuses. */
const strand = async (
  path: string,
  from: Bytes,
  names: readonly Bytes[],
  noted: LeftNoted
): Promise<void> => {
  const at = besideName(keptDirOf(path), "left");
  const left = names.map(shown);
  await noted({ at, names: left });
  try {
    await moveEntry(from, bytesOf(at));
  } catch (error) {
    refusal(error);
    await noted({ at: shown(from), names: left });
  }
};

/** What is left at `left` of the folder at `path` moved beside its record; nothing when nothing is. */
export const keepLeft = async (
  path: string,
  left: Bytes,
  noted: LeftNoted
): Promise<void> => {
  if (!(await statAt(left))) {
    return;
  }
  const kept = bytesOf(keptDirOf(path));
  await makeFolder(dirname(keptDirOf(path)));
  if (!(await statAt(kept))) {
    await moveEntry(left, kept);
    return;
  }
  const refused = await mergeInto(left, kept);
  if (refused.length > 0) {
    await strand(path, left, refused, noted);
  }
};

/** Whether what is kept of the folder at `path` can be moved there by a rename: both are on one disk. */
export const keepsOnOneDisk = async (path: string): Promise<boolean> => {
  const beside = dirname(keptDirOf(path));
  await makeFolder(beside);
  const [from, to] = await Promise.all([lstat(path), lstat(beside)]);
  return from.dev === to.dev;
};

/** What was kept of the folder at `path` moved into it, where it stands now (`dir`). */
export const putBack = async (
  path: string,
  dir: string,
  noted: LeftNoted
): Promise<void> => {
  const kept = bytesOf(keptDirOf(path));
  const refused = await mergeInto(kept, bytesOf(dir));
  if (refused.length > 0) {
    await strand(path, kept, refused, noted);
  }
};

/** What was kept of the folder at `path` gone with its records. */
export const dropKept = (path: string): Promise<void> =>
  removeTree(keptDirOf(path));
