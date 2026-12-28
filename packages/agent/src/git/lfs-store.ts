/**
 * The large files that commits of a repository on this computer name by a
 * pointer, and those that its own LFS store has.
 */
import { dirname, join } from "node:path";
import { isGone } from "@cawco/core/absent";
import { makeFolder } from "@cawco/core/folders";
import { bytesOf, statAt } from "../byte-names";
import { inRepository } from "../own-folder-git";
import { isNoFile, withEntry } from "../own-tree";
import { LFS_POINTER, POINTER_MAX } from "./lfs";

/** Where git-lfs keeps the objects of the repository at `gitDir`. */
export const lfsStoreOf = (gitDir: string): string =>
  join(gitDir, "lfs", "objects");

/** An object's path in a store. */
// @limit external: git-lfs keeps an object at lfs/objects/<first 2 hex of its oid>/<next 2>/<oid> (git-lfs docs/spec.md, Local Storage)
const storedAt = (oid: string): string =>
  join(oid.slice(0, 2), oid.slice(2, 4), oid);

const linesOf = (text: string): string[] => text.split("\n").filter(Boolean);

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
  if (small.length === 0) {
    return [];
  }
  const texts = await inRepository(
    gitDir,
    ["cat-file", "--batch"],
    small.map((id) => `${id}\n`).join("")
  );
  const oids = [...texts.matchAll(new RegExp(LFS_POINTER, "gmu"))].map(
    ([, oid]) => oid
  );
  return [...new Set(oids)].map(storedAt);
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
  const there = await Promise.all(
    named.map((file) => statAt(bytesOf(join(lfsStoreOf(gitDir), file))))
  );
  return there.filter((one) => !one).length;
};
