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
 *
 * The checkout's secret files the cut copied in are told from the session's
 * own by the hash of what it copied: those still so go, and come again from
 * the checkout.
 */

import { lstat, readFile, rename, rm, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { unlessGone } from "@cawco/core/absent";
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
import { gitLive } from "./git/run";
import { besideName } from "./own-folder-path";
import { removeTree } from "./remove-tree";
import { copyWithMode, isOwnSecret, ownSecretsIn } from "./workspace";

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

/** The hash of the file at `path`, or that something else stands there, which is no file CawCo placed; undefined when nothing does. */
const hashAt = async (path: string): Promise<string | undefined> => {
  const found = await lstat(path).catch(unlessGone(undefined));
  if (!found) {
    return;
  }
  return found.isFile()
    ? new Bun.CryptoHasher("sha256").update(await readFile(path)).digest("hex")
    : "no file";
};

/**
 * Every secret file a folder is known to have had, by its path
 * (own-folder-records.ts `placed`): the hash of what the cut placed, while
 * it is the cut's; {@link OWN} once the session wrote it, changed it or
 * deleted it, which it stays whatever comes after. So one that is known and
 * not there was deleted, in whatever order it was edited, deleted, written
 * again and slept on.
 */
export type Placed = Readonly<Record<string, string>>;

/** In a {@link Placed}: the session's own, or deleted by it. No file has it for a hash. */
export const OWN = "";

/**
 * The checkout at `from`'s own secret files in the folder at `path`, at the
 * same paths and modes, each whole or not there; answers the hash of each it
 * placed. One that stands there already is left: it is the session's, or a
 * cut's the agent did not live to finish, which is the checkout's own by its
 * hash, else what `before` says of it. `instead` is a folder whose files go
 * in place of the checkout's: the kept ones of a retired folder this one is
 * forked from. Never one of `deleted`, which the session deleted: it stays in
 * the answer, so the next retirement knows it too.
 */
export const placeSecrets = async (
  from: string,
  path: string,
  {
    before,
    deleted = [],
    instead,
  }: { before?: Placed; deleted?: readonly string[]; instead?: string } = {}
): Promise<Record<string, string>> => {
  const sources = new Map(
    (await ownSecretsIn(from, gitLive())).map((file) => [
      file,
      join(from, file),
    ])
  );
  for (const found of instead ? await filesUnder(bytesOf(instead)) : []) {
    const file = shown(found);
    if (
      instead &&
      !file.endsWith("/") &&
      bytesOf(file) === found &&
      isOwnSecret(file)
    ) {
      sources.set(file, join(instead, file));
    }
  }
  const placed: Record<string, string> = Object.fromEntries(
    deleted.map((file) => [file, OWN])
  );
  const making = `${path}.cawco-secret`;
  for (const [file, source] of sources) {
    const target = join(path, file);
    const there = await hashAt(target);
    if (there === undefined && file in placed) {
      continue;
    }
    if (there === undefined) {
      await copyWithMode(source, making);
      const hash = await hashAt(making);
      await makeFolder(dirname(target));
      await rename(making, target);
      if (hash) {
        placed[file] = hash;
      }
      continue;
    }
    const known = before?.[file];
    const hash =
      known !== OWN && there === (await hashAt(source)) ? there : known;
    if (hash !== undefined) {
      placed[file] = hash;
    }
  }
  await rm(making, { force: true });
  return placed;
};

/**
 * Of the secret files `placed` in the folder at `path`, those that go with
 * it: as they were placed, at the permissions the checkout at `root` has
 * them by, and there still to come from. Any other is the session's to keep.
 */
export const stillPlaced = async (
  root: string,
  path: string,
  placed: Placed
): Promise<string[]> => {
  const found = await Promise.all(
    Object.entries(placed).map(async ([file, hash]) => {
      const [here, there] = await Promise.all([
        lstat(join(path, file)).catch(unlessGone(undefined)),
        // The file a link in the checkout names, as the cut copied it.
        stat(join(root, file)).catch(unlessGone(undefined)),
      ]);
      return here?.isFile() &&
        there?.isFile() &&
        here.mode === there.mode &&
        (await hashAt(join(path, file))) === hash
        ? [file]
        : [];
    })
  );
  return found.flat();
};

/** What the folder at `path` has had of secret files, `known` with every one that is there now and that it does not name: those are the session's. */
export const withOwnSecrets = async (
  path: string,
  known: Placed
): Promise<Record<string, string>> => ({
  ...Object.fromEntries(
    (await ownSecretsIn(path, gitLive())).map((file) => [file, OWN])
  ),
  ...known,
});

/**
 * The secret files the session of the folder at `path` deleted: each it is
 * known to have had (`placed`) that is there no more. With no record of what was placed
 * (one from another machine), every one the checkout at `root` has and the
 * folder does not, so the folder comes back as it was left either way.
 */
export const deletedSecrets = async (
  root: string,
  path: string,
  placed: Placed | undefined
): Promise<string[]> => {
  const files = placed
    ? Object.keys(placed)
    : await ownSecretsIn(root, gitLive());
  const found = await Promise.all(
    files.map(async (file) =>
      (await statAt(bytesOf(join(path, file)))) ? [] : [file]
    )
  );
  return found.flat();
};

/** The secret files of the checkout at `root` that stand in the folder at `path` byte for byte: what a record from another machine, or from before it was kept, would have said was placed. */
export const placedAsIn = async (
  root: string,
  path: string
): Promise<Placed> => {
  const same = await Promise.all(
    (await ownSecretsIn(root, gitLive())).map(async (file) => {
      const [here, there] = await Promise.all([
        hashAt(join(path, file)),
        hashAt(join(root, file)),
      ]);
      return here !== undefined && here === there
        ? [[file, here] as const]
        : [];
    })
  );
  return Object.fromEntries(same.flat());
};
