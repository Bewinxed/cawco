/**
 * Whether what a carry (carry.ts) holds of git's reads back as what it was
 * saved from, asked before the checkout goes: the checkout is deleted on
 * this answer alone. The files a carry copies as they are are read back as
 * each is copied (carry.ts `copyStrays`).
 */
import { readFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { unlessGone } from "@cawco/core/absent";
import { makeFolder } from "@cawco/core/folders";
import { SAFE_GIT_ENV, safeGitArgv } from "@cawco/core/safe-git";
import { hostEnvironment } from "@cawco/core/session-env";
import { bytesOf, runBytes, statAt } from "./byte-names";
import { CHANGED_TREE, REFLOG_BUNDLE, STAGED_TREE } from "./carry";

/** The repository the check reads in, made in the carry and gone with the check. */
const CHECKING = "checking";

/** The trees of the carry `carry` its patches are read back against, by patch, read and gone from it. */
export const treesOf = async (carry: string): Promise<SavedTrees> => {
  const trees: Record<string, string> = {};
  for (const [name, patch] of [
    [CHANGED_TREE, "uncommitted.patch"],
    [STAGED_TREE, "staged.patch"],
  ] as const) {
    const file = join(carry, name);
    const tree = (await readFile(file, "utf8").catch(unlessGone(""))).trim();
    await rm(file, { force: true });
    if (tree) {
      trees[patch] = tree;
    }
  }
  return trees;
};

/** What each patch of a carry makes of the commit it was saved at, as a tree, by the patch's name. */
type SavedTrees = Readonly<Record<string, string>>;

/**
 * Throws unless the carry `carry` gives back what git had of a checkout on
 * `head`, whose repository is at `common`: its bundle unpacks whole, and each
 * of its patches, laid on `head`, makes the very tree it was saved of
 * (`trees`, {@link treesOf}). All of it is read in a repository of its own
 * that borrows the objects of `common`, so nothing is written there.
 */
export const requireReadable = async (
  carry: string,
  common: string,
  head: string,
  trees: SavedTrees
): Promise<void> => {
  const checking = join(carry, CHECKING);
  const git = async (...args: string[]): Promise<string> => {
    const ran = await runBytes(
      safeGitArgv([`--git-dir=${checking}`, ...args]),
      {
        cwd: carry,
        env: { ...hostEnvironment(), ...SAFE_GIT_ENV },
      }
    );
    if (ran.code !== 0) {
      throw new Error(
        `what was saved does not read back: git ${args[0]} said: ${ran.stderr.trim() || `exit ${ran.code}`}`
      );
    }
    return ran.stdout.trim();
  };
  try {
    await git(
      "init",
      "--quiet",
      "--bare",
      "--template=",
      `--object-format=${head.length === 40 ? "sha1" : "sha256"}`,
      checking
    );
    await makeFolder(join(checking, "objects", "info"));
    await Bun.write(
      join(checking, "objects", "info", "alternates"),
      `${join(common, "objects")}\n`
    );
    const bundle = join(carry, "history", REFLOG_BUNDLE);
    if (await statAt(bytesOf(bundle))) {
      await git("bundle", "unbundle", bundle);
    }
    await git("cat-file", "-e", `${head}^{commit}`);
    for (const [name, tree] of Object.entries(trees)) {
      const patch = join(carry, name);
      await git("read-tree", head);
      // Empty when all git lists is a mode or a line ending its filters undo.
      if ((await statAt(bytesOf(patch)))?.size) {
        await git("apply", "--cached", "--whitespace=nowarn", patch);
      }
      const made = await git("write-tree");
      if (made !== tree) {
        throw new Error(
          `what was saved does not read back: ${name} makes the tree ${made}, and what it was saved of is ${tree}`
        );
      }
    }
  } finally {
    await rm(checking, { force: true, recursive: true });
  }
};
