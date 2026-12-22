/**
 * What a session's own folder (own-folders.ts), a linked worktree of the
 * person's repository, holds that would be lost with it, where it stands,
 * and the two ways its work is taken along: a carry (carry.ts) of what a
 * person let go, and the uncommitted changes of a checkout just copied here
 * laid on a folder cut from it. git runs on this host, where the folder's
 * session ran, once no session runs in it.
 */

import { lstat, realpath, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { unlessGone } from "@cawco/core/absent";
import { makeFolder } from "@cawco/core/folders";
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
import { keptDirOf, type Placed, rewritten } from "./kept-files";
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

/** What a worktree holds: its {@link CarryHeld}, and what git ignores there that CawCo did not place, each by its path in it. */
export interface WorktreeHeld extends CarryHeld {
  /** The folders only the repository's own `info/exclude` keeps out of git: work, which keeps the worktree. */
  excluded: string[];
  /** Every other folder git ignores whole: it goes with the worktree, and its session is told. */
  ignored: string[];
  /** The files git ignores that its session wrote: kept as the worktree goes (kept-files.ts). */
  own: string[];
}

/** Whether `held` is nothing that keeps the worktree: its session's own ignored files go beside its record. */
export const heldNothing = (held: WorktreeHeld): boolean =>
  held.ahead === 0 && held.dirty === 0 && held.excluded.length === 0;

/** `held` as a workspace's holding is told ({@link WorkspaceHolding}), `bytes` its size; with `files`, the session's own, where nothing would put them back. */
export const holdingOf = (
  { ahead, dirty, excluded, stashes }: Omit<WorktreeHeld, "ignored" | "own">,
  bytes: number,
  files: readonly string[] = []
): WorkspaceHolding => ({
  ahead,
  bytes,
  dirty,
  stashes,
  // Each a folder, which its trailing slash says.
  ...(excluded.length > 0
    ? { excluded: excluded.map((path) => `${path}/`) }
    : {}),
  ...(files.length > 0 ? { ignored: [...files] } : {}),
});

/** Of `folders`, those the repository's own `info/exclude` alone keeps out of git: notes the person keeps unshared, as a clone's own excludes hold it (core workspace-policy.ts `excludedPaths`). */
const excludedAmong = async (
  path: string,
  folders: readonly string[]
): Promise<ReadonlySet<string>> => {
  const exclude = folders.length > 0 ? await infoExcludeOf(path) : undefined;
  if (!exclude) {
    return new Set();
  }
  // Exit 1: none of them ignored, which a path listed a moment ago and gone
  // since can be.
  const { stdout } = await gitIn(
    path,
    ["check-ignore", "-v", "-z", "--stdin"],
    { exits: [0, 1], input: `${folders.join("\0")}\0` }
  );
  const fields = stdout.split("\0");
  const own = new Set<string>();
  for (let at = 0; at + 3 < fields.length; at += 4) {
    if (fields[at] === exclude) {
      own.add(fields[at + 3]);
    }
  }
  return own;
};

/**
 * What git ignores in the worktree at `path` (`listed`, as `git status`
 * names it: a file by itself, a folder a rule matches whole as one), less
 * what CawCo put there: the project's rows (fleet.ts `placedAsMade`) and the
 * checkout's secret files still as they were `placed`. A folder that holds
 * something of either is read inside, so what its session wrote beside it is
 * found.
 */
const ignoredIn = async (
  path: string,
  listed: readonly string[],
  placed: Placed
): Promise<Pick<WorktreeHeld, "excluded" | "ignored" | "own">> => {
  if (listed.length === 0) {
    return { excluded: [], ignored: [], own: [] };
  }
  const folder = await realpath(path);
  const strays = await straysAmong(
    path,
    [
      ...(await placedAsMade(path)),
      ...Object.keys(placed).map((file) => join(folder, file)),
    ],
    listed.map((entry) => entry.replace(TRAILING_SLASH, ""))
  );
  const own = await rewritten(path, placed);
  const folders: string[] = [];
  for (const entry of strays) {
    const found = await lstat(join(path, entry)).catch(unlessGone(undefined));
    if (found) {
      (found.isDirectory() ? folders : own).push(entry);
    }
  }
  const excluded = await excludedAmong(path, folders);
  return {
    excluded: folders.filter((entry) => excluded.has(entry)),
    ignored: folders.filter((entry) => !excluded.has(entry)),
    own,
  };
};

/**
 * What would be lost with a session's own folder, the worktree at `path`:
 * the commits on its HEAD that no branch or remote of its repository has,
 * its `git status` entries (untracked files included, whatever the person's
 * config shows), and what git ignores there that CawCo did not place
 * ({@link ignoredIn}). Its branches and its stash are its repository's and
 * stay.
 */
export const worktreeHeld = async (
  path: string,
  placed: Placed = {}
): Promise<WorktreeHeld> => {
  const [ahead, status] = await Promise.all([
    gitIn(path, ["rev-list", "--count", ...LOST_COMMITS.worktree.split(" ")]),
    gitIn(path, IGNORED_STATUS),
  ]);
  const listed: string[] = [];
  let dirty = 0;
  const entries = status.stdout.split("\0");
  for (let at = 0; at < entries.length; at += 1) {
    const entry = entries[at];
    if (entry.startsWith("!! ")) {
      listed.push(entry.slice("!! ".length));
    } else if (entry) {
      dirty += 1;
      // A rename's or a copy's entry is followed by the path it came from.
      at += RENAMED.test(entry.slice(0, 2)) ? 1 : 0;
    }
  }
  return {
    ahead: Number(ahead.stdout.trim()),
    dirty,
    stashes: 0,
    ...(await ignoredIn(path, listed, placed)),
  };
};

/** The branch the worktree at `path` is on; undefined on none. */
export const branchAt = async (path: string): Promise<string | undefined> => {
  // Exit 1: on no branch.
  const { stdout } = await gitIn(
    path,
    ["symbolic-ref", "--quiet", "--short", "HEAD"],
    { exits: [0, 1] }
  );
  return stdout.trim() || undefined;
};

/** Where the worktree at `path` stands now: what a cut again starts from, with the folders that go (`ignored`) and the files that are kept (`kept`). */
export const stoodAt = async (
  path: string,
  { ignored, kept }: { ignored: string[]; kept: string[] }
): Promise<FolderStood> => {
  const [commit, branch] = await Promise.all([
    gitIn(path, ["rev-parse", "--verify", "HEAD^{commit}"]),
    branchAt(path),
  ]);
  return {
    commit: commit.stdout.trim(),
    ...(branch ? { branch } : {}),
    ...(ignored.length > 0 ? { ignored } : {}),
    ...(kept.length > 0 ? { kept } : {}),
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
 * What a session's own folder at `path` leaves saved to a carry named by
 * `id`, its folder answered: `held`, what the worktree holds, with its
 * session's ignored files; and `kept`, those already beside its record, of a
 * folder that is gone (`held` undefined, `stood` where it was) or was
 * retiring. One that cannot be written whole is taken away again and
 * thrown: nothing is removed then.
 */
export const carryWorktree = async (
  id: string,
  path: string,
  {
    held,
    kept,
    stood,
  }: {
    held: WorktreeHeld | undefined;
    kept: readonly string[];
    stood?: FolderStood;
  }
): Promise<string> => {
  const carry = carryFolder(id);
  await makeFolder(workspaceCarriesDir(), { mode: 0o700 });
  try {
    if (held) {
      await carryFrom(path, carry, held);
    } else {
      await makeFolder(carry, { mode: 0o700 });
      await writeFile(join(carry, "head"), `${stood?.commit ?? ""}\n`);
    }
    const own = held?.own ?? [];
    // One in both was written in the folder since: the folder's is the later.
    const beside = kept.filter((file) => !own.includes(file));
    const left = [
      ...(held?.excluded.length
        ? await copyStrays(path, held.excluded, join(carry, "excluded"))
        : []),
      ...(own.length > 0
        ? await copyStrays(path, own, join(carry, "ignored"))
        : []),
      ...(beside.length > 0
        ? await copyStrays(keptDirOf(path), beside, join(carry, "ignored"))
        : []),
    ];
    await ownFilesOnly(carry);
    await writeFile(
      join(carry, "README.md"),
      await carryReadme({
        title: `The folder of session ${id}, saved before it was discarded`,
        checkout: "worktree",
        path,
        words: holdingWords(
          holdingOf(held ?? NOTHING_HELD, 0, [...own, ...beside])
        ),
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

/** A folder that is gone holds nothing itself. */
export const NOTHING_HELD = {
  ahead: 0,
  dirty: 0,
  excluded: [],
  stashes: 0,
} satisfies Omit<WorktreeHeld, "ignored" | "own">;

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
