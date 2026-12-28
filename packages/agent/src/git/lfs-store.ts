/**
 * The large files that commits of a repository on this computer name by a
 * pointer, and those that its own LFS store has.
 */
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { isGone } from "@cawco/core/absent";
import { makeFolder } from "@cawco/core/folders";
import { type Bytes, bytesOf, statAt, textOf } from "../byte-names";
import { inRepository } from "../own-folder-git";
import { isNoFile, readOwn, withEntry } from "../own-tree";
import { LFS_POINTER, POINTER_MAX } from "./lfs";

/** Where git-lfs keeps the objects of the repository at `gitDir`. */
export const lfsStoreOf = (gitDir: string): string =>
  join(gitDir, "lfs", "objects");

/** An object's path in a store. */
// @limit external: git-lfs keeps an object at lfs/objects/<first 2 hex of its oid>/<next 2>/<oid> (git-lfs docs/spec.md, Local Storage)
const storedAt = (oid: string): string =>
  join(oid.slice(0, 2), oid.slice(2, 4), oid);

const linesOf = (text: string): string[] => text.split("\n").filter(Boolean);

/** What `git cat-file --batch` says of a blob before its bytes. */
const BLOB = /^([0-9a-f]+) blob (\d+)$/u;

/** Those of the blobs `ids` of the repository at `gitDir` that are pointers, each with its large file's path in a store. */
const pointersAmong = async (
  gitDir: string,
  ids: readonly string[]
): Promise<Map<string, string>> => {
  const found = new Map<string, string>();
  if (ids.length === 0) {
    return found;
  }
  const said = await inRepository(
    gitDir,
    ["cat-file", "--batch"],
    ids.map((id) => `${id}\n`).join("")
  );
  for (let at = 0; at < said.length;) {
    const end = said.indexOf("\n", at);
    const [, id, size] = BLOB.exec(said.slice(at, end)) ?? [];
    if (id === undefined) {
      throw new Error(
        `git cat-file answered "${said.slice(at, end)}" of a blob in ${gitDir}`
      );
    }
    const next = end + 1 + Number(size);
    const oid = LFS_POINTER.exec(said.slice(end + 1, next))?.[1];
    if (oid !== undefined) {
      found.set(id, storedAt(oid));
    }
    at = next + 1;
  }
  return found;
};

/** Whether the store of the repository at `gitDir` lacks the large file `stored`, its path in a store. */
const isLacked = async (gitDir: string, stored: string): Promise<boolean> =>
  (await statAt(bytesOf(join(lfsStoreOf(gitDir), stored)))) === undefined;

/** The large files that the commits and trees `from` of the repository at `gitDir`, but for what `tips` reach, name by a pointer, each by its path in a store. */
const namedIn = async (
  gitDir: string,
  from: readonly string[],
  tips: readonly string[]
): Promise<string[]> => {
  const objects = await inRepository(
    gitDir,
    ["rev-list", "--objects", "--no-object-names", "--stdin"],
    [...from, ...tips.map((id) => `^${id}`)].map((id) => `${id}\n`).join("")
  );
  const sized = await inRepository(
    gitDir,
    ["cat-file", "--batch-check=%(objecttype) %(objectsize) %(objectname)"],
    objects
  );
  const small = linesOf(sized).flatMap((line) => {
    const [type, size, id] = line.split(" ");
    return type === "blob" && Number(size) < POINTER_MAX ? [id] : [];
  });
  return [...new Set((await pointersAmong(gitDir, small)).values())];
};

/** What is no file of the repository's own is no large file of it. */
const unlessNoFile = (error: unknown): void => {
  if (!(isNoFile(error) || isGone(error))) {
    throw error;
  }
};

/** The large files that `from` names and `tips` do not ({@link namedIn}), those the store of the repository at `gitDir` has, copied into `into` by their path in a store. One that is there already stays. */
export const copyLargeFiles = async (
  gitDir: string,
  into: string,
  from: readonly string[],
  tips: readonly string[]
): Promise<void> => {
  if (!(await statAt(bytesOf(lfsStoreOf(gitDir))))) {
    return;
  }
  for (const file of await namedIn(gitDir, from, tips)) {
    const to = join(into, file);
    if (await statAt(bytesOf(to))) {
      continue;
    }
    await makeFolder(dirname(to));
    await withEntry(gitDir, `lfs/objects/${file}`, async (made) => {
      if ("copyTo" in made) {
        await made.copyTo(to);
      }
    }).catch(unlessNoFile);
  }
};

/** How many of the large files of the commit `at` the store of the repository at `gitDir` lacks: a checkout has their pointers. */
export const lackedLargeFiles = async (
  gitDir: string,
  at: string
): Promise<number> => {
  const named = await namedIn(gitDir, [`${at}^{tree}`], []);
  const lacks = await Promise.all(named.map((file) => isLacked(gitDir, file)));
  return lacks.filter(Boolean).length;
};

/** An entry of `git ls-tree -r -l -z` that is a blob: its mode, id, size and path. */
const TREE_BLOB = /^(\d+) blob ([0-9a-f]+) +(\d+)\t(.+)$/su;

/** Whether the file `path` of the checkout at `root` is a pointer now. */
const isPointerNow = async (root: string, path: Bytes): Promise<boolean> => {
  // One larger than a pointer, a link, or one that is written meanwhile is none.
  const now = await readOwn(root, textOf(path), POINTER_MAX).catch(
    () => undefined
  );
  return now !== undefined && LFS_POINTER.test(now.bytes.toString("latin1"));
};

/**
 * What a move of the checkout at `root` to `commit` writes of large files that
 * its store lacks, as a tree made in its repository that holds those entries
 * of the commit's and nothing else: each at a path that HEAD has another
 * version of, or none, and each that is a pointer in the checkout now, which
 * `git lfs checkout` would lay. Undefined where there is none, so there is
 * nothing to fetch. `git lfs fetch <remote> <tree>` brings exactly those
 * (commands/command_fetch.go `fetchRef`, which lists any tree by `git
 * ls-tree`), and passes over what the repository's own settings exclude.
 */
export const largeFilesToFetch = async (
  root: string,
  commit: string
): Promise<string | undefined> => {
  const gitDir = join(root, ".git");
  const listed = await inRepository(gitDir, [
    "ls-tree",
    "-r",
    "-l",
    "-z",
    commit,
  ]);
  const small = listed.split("\0").flatMap((entry) => {
    const [, mode, id, size, path] = TREE_BLOB.exec(entry) ?? [];
    return path !== undefined && Number(size) < POINTER_MAX
      ? [{ id, mode, path }]
      : [];
  });
  const pointers = await pointersAmong(gitDir, [
    ...new Set(small.map(({ id }) => id)),
  ]);
  const changed = new Set(
    (
      await inRepository(gitDir, [
        "diff-tree",
        "-r",
        "-z",
        "--name-only",
        "--no-renames",
        "HEAD",
        commit,
      ])
    ).split("\0")
  );
  const wanted = await Promise.all(
    small.map(async ({ id, mode, path }) => {
      const stored = pointers.get(id);
      return stored !== undefined &&
        (await isLacked(gitDir, stored)) &&
        (changed.has(path) || (await isPointerNow(root, path)))
        ? [`${mode} ${id}\t${path}\0`]
        : [];
    })
  );
  const entries = wanted.flat();
  return entries.length === 0 ? undefined : await treeOf(gitDir, entries);
};

/** A tree of `entries`, each as `git update-index --index-info` reads it, made in the repository at `gitDir` through an index of its own. */
const treeOf = async (
  gitDir: string,
  entries: readonly Bytes[]
): Promise<string> => {
  const dir = await mkdtemp(join(tmpdir(), "cawco-lfs-tree-"));
  try {
    const index = join(dir, "index");
    await inRepository(
      gitDir,
      ["update-index", "-z", "--index-info"],
      entries.join(""),
      index
    );
    return (
      await inRepository(gitDir, ["write-tree"], undefined, index)
    ).trim();
  } finally {
    await rm(dir, { force: true, recursive: true });
  }
};
