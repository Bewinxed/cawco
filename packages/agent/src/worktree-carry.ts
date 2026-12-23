/**
 * The two ways the work of a session's own folder (own-folders.ts), a linked
 * worktree of the person's repository, is taken along: a carry (carry.ts) of
 * what a person let go, and the uncommitted changes of a checkout just
 * copied here laid on a folder cut from it. git runs on this host, where the
 * folder's session ran, once no session runs in it.
 */

import { lstat, rename, rm, writeFile } from "node:fs/promises";
import { basename, join } from "node:path";
import { makeFolder } from "@cawco/core/folders";
import { workspaceCarriesDir } from "@cawco/core/paths/workspace";
import { runCaptured } from "@cawco/core/run-captured";
import {
  SAFE_GIT_ENV,
  SAFE_GIT_SHELL,
  safeGitArgv,
} from "@cawco/core/safe-git";
import { hostEnvironment } from "@cawco/core/session-env";
import { shellQuote } from "@cawco/core/shell-quote";
import { holdingWords } from "@cawco/core/words/workspace-holding";
import type { FolderStood } from "@cawco/core/workspace/controls";
import { type Bytes, bytesOf, shown } from "./byte-names";
import {
  type CarryHeld,
  type CarrySource,
  carryFolder,
  carryReadme,
  carrySteps,
  copyApart,
  copyStrays,
  ownFilesOnly,
  REFLOG_BUNDLE,
} from "./carry";
import {
  type FolderInventory,
  holdingOf,
  type WorktreeAt,
} from "./folder-inventory";
import type { Git } from "./git/run";
import { unrestedIn } from "./git-rest";
import { keptDirOf } from "./kept-files";
import {
  bundleIsAlone,
  bundleNamed,
  entryOf,
  gitKeptOf,
  namesAlone,
} from "./own-folder-git";

/** {@link carrySteps} run in the checkout at `path`, into the new folder `carry`; `skip` is left out of its patch. */
const carryFrom = async (
  path: string,
  carry: string,
  held: CarryHeld,
  skip: readonly string[] = []
): Promise<void> => {
  const ran = await runCaptured(
    [
      "sh",
      "-c",
      `${SAFE_GIT_SHELL}${carrySteps(shellQuote(carry), held, skip, "worktree")}`,
    ],
    { cwd: path, env: { ...hostEnvironment(), ...SAFE_GIT_ENV } }
  );
  if (ran.code !== 0) {
    throw new Error(ran.stderr.trim() || `exit ${ran.code}`);
  }
};

/** Every file of the folder at `path` whose repository `root` is gone, saved to a carry named by `id`; answers the carry's folder. */
export const carryAlone = (
  id: string,
  path: string,
  {
    files,
    remade,
    root,
  }: { files: readonly Bytes[]; remade: readonly Bytes[]; root: string }
): Promise<string> =>
  intoCarry(
    id,
    path,
    async (carry) => ({
      left: await copyStrays(path, files, join(carry, "files")),
      words: "",
    }),
    { remade: remade.map(shown), repositoryGone: root }
  );

/** The carry of the folder at `path`, named by `id`, written by `fill`, which answers what it did not copy and what the carry holds in words. One that cannot be written whole is taken away again and thrown: nothing is removed then. */
const intoCarry = async (
  id: string,
  path: string,
  fill: (carry: string) => Promise<{ left: string[]; words: string }>,
  checkout: CarrySource = "worktree"
): Promise<string> => {
  const carry = carryFolder(id);
  await makeFolder(workspaceCarriesDir(), { mode: 0o700 });
  try {
    const { left, words } = await fill(carry);
    await ownFilesOnly(carry);
    await writeFile(
      join(carry, "README.md"),
      await carryReadme({
        title: `The folder of session ${id}, saved before it was removed`,
        checkout,
        path,
        words,
        folder: carry,
        left,
      })
    );
  } catch (error) {
    await rm(carry, { recursive: true, force: true });
    throw new Error(
      `${path} was not removed: its carry could not be written. ${error instanceof Error ? error.message : String(error)}`,
      { cause: error }
    );
  }
  return carry;
};

/** Everything a session's own folder at `path` holds that nothing brings back, as `inventory` read it at `at`, saved to a carry named by `id`; answers the carry's folder. */
export const carryWorktree = (
  id: string,
  path: string,
  at: WorktreeAt,
  inventory: FolderInventory
): Promise<string> =>
  intoCarry(id, path, async (carry) => {
    const { ahead, apart, dirty, kept } = inventory;
    // git takes a repository of its own as a commit's name alone, and fails
    // on one with no commit yet: `copyApart` has each whole.
    const skip = apart.flatMap((one) =>
      one.from === "folder" ? [shown(one.path)] : []
    );
    await carryFrom(path, carry, { ahead, dirty, stashes: 0 }, skip);
    await bundleNamed(at, join(carry, REFLOG_BUNDLE));
    return {
      left: [
        ...(await copyApart(apart, at, carry)),
        ...(kept.length > 0
          ? await copyStrays(path, kept, join(carry, "ignored"))
          : []),
      ],
      words: holdingWords(holdingOf(inventory, 0, kept)),
    };
  });

/** Where `stood` says a folder that is gone was, written in its carry as a checkout's own is. */
const headOf = async (
  carry: string,
  stood: FolderStood | undefined
): Promise<void> => {
  await writeFile(join(carry, "head"), `${stood?.commit ?? ""}\n`);
  if (stood?.branch) {
    await writeFile(join(carry, "branch"), `${stood.branch}\n`);
  }
};

/** What is kept (`kept`) of the folder at `path`, which is gone, and what was written at its path since (`strays`), saved to a carry named by `id`, with the commits only its reflog named; answers the carry's folder. */
export const carryKept = (
  id: string,
  path: string,
  {
    common,
    kept,
    stood,
    strays,
  }: {
    /** Its repository's git directory; undefined when that is gone. */
    common: string | undefined;
    kept: readonly Bytes[];
    stood: FolderStood | undefined;
    strays: readonly Bytes[];
  }
): Promise<string> =>
  intoCarry(id, path, async (carry) => {
    await makeFolder(carry, { mode: 0o700 });
    await headOf(carry, stood);
    const written = strays.map((stray) => ({
      from: "folder" as const,
      path: stray,
    }));
    if (await bundleIsAlone(path, common)) {
      await rename(
        join(gitKeptOf(path), REFLOG_BUNDLE),
        join(carry, REFLOG_BUNDLE)
      );
    }
    return {
      left: [
        ...(kept.length > 0
          ? await copyStrays(keptDirOf(path), kept, join(carry, "ignored"))
          : []),
        ...(await copyApart(written, { dir: path, gitDir: path }, carry)),
        ...(common === undefined
          ? [
              "the rest of the folder, which its repository would have brought back: that is gone",
            ]
          : []),
      ],
      words: holdingWords({
        ...holdingOf({ ahead: 0, also: [], dirty: 0 }, 0, kept),
        ...(strays.length > 0 ? { strays: strays.length } : {}),
      }),
    };
  });

/**
 * What the repository at `common` keeps for a worktree at `path` whose
 * folder was removed by hand, saved to a carry before its entry goes: the
 * commits only that names, its HEAD's among them, and an operation or a
 * submodule's repository left in it. Undefined when there is none of either.
 */
export const carryEntry = async (
  path: string,
  common: string
): Promise<string | undefined> => {
  const gitDir = await entryOf(common, path);
  if (!gitDir) {
    return;
  }
  const at = { common, gitDir };
  const apart = (await unrestedIn(bytesOf(gitDir), "worktree")).map(
    (entry) => ({ from: "git" as const, path: entry })
  );
  const names = ["HEAD", "ORIG_HEAD", "REBASE_HEAD"];
  if (apart.length === 0 && !(await namesAlone(at, names))) {
    return;
  }
  return await intoCarry(basename(path), path, async (carry) => {
    await makeFolder(carry, { mode: 0o700 });
    await bundleNamed(at, join(carry, REFLOG_BUNDLE), names);
    return {
      left: await copyApart(apart, { dir: path, gitDir }, carry),
      words: "what only its entry in the repository named",
    };
  });
};

/** The commits only the folder at `path`'s reflog named, as its removal kept them, moved to a carry; undefined when every one of them is on a branch, a remote or a tag of the repository at `common` (gone when undefined). */
export const carryCommits = async (
  path: string,
  stood: FolderStood | undefined,
  common: string | undefined
): Promise<string | undefined> =>
  (await bundleIsAlone(path, common))
    ? await intoCarry(basename(path), path, async (carry) => {
        await makeFolder(carry, { mode: 0o700 });
        await headOf(carry, stood);
        await rename(
          join(gitKeptOf(path), REFLOG_BUNDLE),
          join(carry, REFLOG_BUNDLE)
        );
        return { left: [], words: "commits only its reflog named" };
      })
    : undefined;

/**
 * The uncommitted and untracked changes of the checkout `from` laid on the
 * worktree at `path`, cut at the commit `from` is on: the patch a carry
 * holds of them (carry.ts), applied whole or not at all (`git apply` is
 * atomic). `from` is only read. `git` runs with what the worktree was
 * checked out with.
 */
export const layUnsaved = async (
  from: string,
  path: string,
  git: Git
): Promise<void> => {
  const status = await runCaptured(
    safeGitArgv(["status", "--porcelain", "--untracked-files=normal"]),
    { cwd: from, env: { ...hostEnvironment(), ...SAFE_GIT_ENV } }
  );
  if (status.code !== 0) {
    throw new Error(
      `git status failed in ${from}: ${status.stderr.trim() || `exit ${status.code}`}`
    );
  }
  if (status.stdout.trim() === "") {
    return;
  }
  const carry = `${path}.cawco-unsaved`;
  await rm(carry, { recursive: true, force: true });
  try {
    await carryFrom(from, carry, { ahead: 0, dirty: 1, stashes: 0 });
    const patch = join(carry, "uncommitted.patch");
    // Empty when all git lists is a mode or a line ending its filters undo.
    if ((await lstat(patch)).size > 0) {
      await git(path, "apply", "--whitespace=nowarn", patch);
    }
  } finally {
    await rm(carry, { recursive: true, force: true });
  }
};
