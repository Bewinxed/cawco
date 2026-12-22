/**
 * What a session's own folder (own-folders.ts), a linked worktree of the
 * person's repository, holds that would be lost with it, where it stands,
 * and the two ways its work is taken along: a carry (carry.ts) of what a
 * person let go, and the uncommitted changes of a checkout just copied here
 * laid on a folder cut from it. git runs on this host, where the folder's
 * session ran, once no session runs in it.
 */

import { lstat, rm, writeFile } from "node:fs/promises";
import { basename, join } from "node:path";
import { makeFolder } from "@cawco/core/folders";
import { isSecretFileName } from "@cawco/core/paths/host-policy";
import { workspaceCarriesDir } from "@cawco/core/paths/workspace";
import { type Ran, runCaptured } from "@cawco/core/run-captured";
import {
  SAFE_GIT_ENV,
  SAFE_GIT_SHELL,
  safeGitArgv,
} from "@cawco/core/safe-git";
import { hostEnvironment } from "@cawco/core/session-env";
import { shellQuote } from "@cawco/core/shell-quote";
import { holdingWords } from "@cawco/core/words/workspace-holding";
import type {
  FolderStood,
  WorkspaceHolding,
} from "@cawco/core/workspace/controls";
import { IGNORED_STATUS } from "@cawco/core/workspace-policy";
import {
  type CarryHeld,
  carryFolder,
  carryReadme,
  carrySteps,
  copyStrays,
  LOST_COMMITS,
  ownFilesOnly,
} from "./carry";
import { infoExcludeOf } from "./checkout-exclude";
import { placedAsMade } from "./fleet";
import type { Git } from "./git/run";
import { straysAmong } from "./stand-ins";

const TRAILING_SLASH = /\/$/u;
/** The letters `git status --porcelain` gives a renamed or copied path. */
const RENAMED = /[RC]/u;

/** git in the worktree at `path`, its stdout as it wrote it; an exit past `exits` throws its stderr. */
const gitIn = async (
  path: string,
  args: readonly string[],
  { exits = [0], input }: { exits?: readonly number[]; input?: string } = {}
): Promise<Ran> => {
  const ran = await runCaptured(safeGitArgv(args), {
    cwd: path,
    env: { ...hostEnvironment(), ...SAFE_GIT_ENV },
    ...(input === undefined ? {} : { input }),
  });
  if (!exits.includes(ran.code)) {
    throw new Error(
      `git ${args[0]} failed in ${path}: ${ran.stderr.trim() || `exit ${ran.code}`}`
    );
  }
  return ran;
};

/** What a worktree holds: its {@link CarryHeld}, the paths kept out of git by no `.gitignore` alone, and everything git ignores there. */
export interface WorktreeHeld extends CarryHeld {
  excluded: string[];
  /** Every path git ignores in it, a folder ignored whole as one, its trailing slash kept. */
  ignored: string[];
}

/** Whether `held` is nothing: the worktree can go. */
export const heldNothing = (held: WorktreeHeld): boolean =>
  held.ahead === 0 && held.dirty === 0 && held.excluded.length === 0;

/** `held` as a workspace's holding is told ({@link WorkspaceHolding}), `bytes` its size. */
export const holdingOf = (
  { ahead, dirty, excluded, stashes }: WorktreeHeld,
  bytes: number
): WorkspaceHolding => ({
  ahead,
  bytes,
  dirty,
  stashes,
  ...(excluded.length > 0 ? { excluded } : {}),
});

/**
 * Of `ignored`, the paths only the repository's own `info/exclude` keeps out
 * of git, as a clone's own excludes hold it (core workspace-policy.ts
 * `excludedPaths`): notes the person keeps out of git unshared. What CawCo
 * placed there goes with the folder (fleet.ts `placedAsMade`), and so does a
 * secret file, which came from the checkout and comes again from it
 * (workspace.ts `copyOwnSecrets`).
 */
const excludedAmong = async (
  path: string,
  ignored: readonly string[]
): Promise<string[]> => {
  const exclude = ignored.length > 0 ? await infoExcludeOf(path) : undefined;
  if (!exclude) {
    return [];
  }
  // Exit 1: none of them ignored, which a path listed a moment ago and gone
  // since can be.
  const { stdout } = await gitIn(
    path,
    ["check-ignore", "-v", "-z", "--stdin"],
    { exits: [0, 1], input: `${ignored.join("\0")}\0` }
  );
  const fields = stdout.split("\0");
  const own: string[] = [];
  for (let at = 0; at + 3 < fields.length; at += 4) {
    const entry = fields[at + 3].replace(TRAILING_SLASH, "");
    if (fields[at] === exclude && !isSecretFileName(basename(entry))) {
      own.push(entry);
    }
  }
  return own.length > 0
    ? await straysAmong(path, await placedAsMade(path), own)
    : [];
};

/**
 * What would be lost with a session's own folder, the worktree at `path`:
 * the commits on its HEAD that no branch or remote of its repository has,
 * its `git status` entries (untracked files included, whatever the person's
 * config shows), and the files only the repository's own `info/exclude`
 * keeps out of git ({@link excludedAmong}). Its branches and its stash are
 * its repository's and stay; what a `.gitignore` covers goes with it, as
 * with a workspace's clone.
 */
export const worktreeHeld = async (path: string): Promise<WorktreeHeld> => {
  const [ahead, status] = await Promise.all([
    gitIn(path, ["rev-list", "--count", ...LOST_COMMITS.worktree.split(" ")]),
    gitIn(path, IGNORED_STATUS),
  ]);
  const ignored: string[] = [];
  let dirty = 0;
  const entries = status.stdout.split("\0");
  for (let at = 0; at < entries.length; at += 1) {
    const entry = entries[at];
    if (entry.startsWith("!! ")) {
      ignored.push(entry.slice("!! ".length));
    } else if (entry) {
      dirty += 1;
      // A rename's or a copy's entry is followed by the path it came from.
      at += RENAMED.test(entry.slice(0, 2)) ? 1 : 0;
    }
  }
  return {
    ahead: Number(ahead.stdout.trim()),
    dirty,
    excluded: await excludedAmong(path, ignored),
    ignored,
    stashes: 0,
  };
};

/** Where the worktree at `path` stands now, `ignored` what git ignores in it: what a cut again starts from. */
export const stoodAt = async (
  path: string,
  ignored: string[]
): Promise<FolderStood> => {
  const [commit, branch] = await Promise.all([
    gitIn(path, ["rev-parse", "--verify", "HEAD^{commit}"]),
    // Exit 1: on no branch.
    gitIn(path, ["symbolic-ref", "--quiet", "--short", "HEAD"], {
      exits: [0, 1],
    }),
  ]);
  const on = branch.stdout.trim();
  return {
    commit: commit.stdout.trim(),
    ...(on ? { branch: on } : {}),
    ...(ignored.length > 0 ? { ignored } : {}),
  };
};

/** {@link carrySteps} run in the checkout at `path`, into the new folder `carry`. */
const carryFrom = async (
  path: string,
  carry: string,
  held: CarryHeld
): Promise<void> => {
  const ran = await runCaptured(
    [
      "sh",
      "-c",
      `${SAFE_GIT_SHELL}${carrySteps(shellQuote(carry), held, [], "worktree")}`,
    ],
    { cwd: path, env: { ...hostEnvironment(), ...SAFE_GIT_ENV } }
  );
  if (ran.code !== 0) {
    throw new Error(ran.stderr.trim() || `exit ${ran.code}`);
  }
};

/**
 * What the worktree at `path` holds (`held`) saved to a carry named by `id`,
 * its folder answered. One that cannot be written whole is taken away
 * again and thrown: nothing is removed then.
 */
export const carryWorktree = async (
  id: string,
  path: string,
  held: WorktreeHeld
): Promise<string> => {
  const carry = carryFolder(id);
  await makeFolder(workspaceCarriesDir(), { mode: 0o700 });
  try {
    await carryFrom(path, carry, held);
    const left =
      held.excluded.length > 0
        ? await copyStrays(path, held.excluded, join(carry, "excluded"))
        : [];
    await ownFilesOnly(carry);
    await writeFile(
      join(carry, "README.md"),
      await carryReadme({
        title: `The folder of session ${id}, saved before it was discarded`,
        checkout: "worktree",
        path,
        words: holdingWords(holdingOf(held, 0)),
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
  const { stdout } = await gitIn(from, [
    "status",
    "--porcelain",
    "--untracked-files=normal",
  ]);
  if (stdout.trim() === "") {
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
