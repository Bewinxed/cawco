/**
 * What a checkout's git directory and index say of work `git status` does
 * not show, read the same for a session's own folder (folder-inventory.ts)
 * and a delegate's clone (workspace.ts `holding`): each before it is
 * deleted.
 *
 * The git directory is read by what may be there and not by what may not:
 * a name past {@link RESTING} is an operation under way, a submodule's
 * repository, a lock, or something this build does not know, and holds the
 * checkout. So nothing is lost to an operation nobody listed: a rebase
 * stopped with a clean tree, and a merge whose result is HEAD's own tree,
 * were (2026-12-23).
 */
import { readFile } from "node:fs/promises";
import { unlessGone } from "@cawco/core/absent";
import { heldWords } from "@cawco/core/words/workspace-holding";
import {
  type Bytes,
  namesIn,
  onDisk,
  pathIn,
  shown,
  statAt,
} from "./byte-names";

/** What a checkout is to its repository: a linked worktree, whose git directory is its own part of one, or a clone, the whole of one. */
export type Checkout = "clone" | "worktree";

/**
 * What a git directory may hold with nothing under way in it, by git's own
 * source (2.56):
 * - `HEAD`, `index`, `logs`; a worktree's `commondir` and `gitdir`
 *   (builtin/worktree.c `add_worktree`), a clone's own stores and settings
 *   (gitrepository-layout(5), path.c `common_list`);
 * - `ORIG_HEAD`, `FETCH_HEAD`, `COMMIT_EDITMSG`: written by a reset, a fetch
 *   and a commit, and never taken away;
 * - `REBASE_HEAD` and `AUTO_MERGE`: written as a rebase stops (sequencer.c
 *   `write_rebase_head`) and as one picks a commit (merge-ort.c), and left
 *   when it ends; an operation under way has its own names beside them
 *   ({@link OPERATIONS});
 * - `fsmonitor--daemon` and its socket: git's own file watcher's
 *   (builtin/fsmonitor--daemon.c), which hold nothing of anyone's;
 * - OpenCode's `opencode`, the project id it keeps in the repository's
 *   common directory.
 */
const RESTING: Record<Checkout, ReadonlySet<Bytes>> = (() => {
  const both = [
    "AUTO_MERGE",
    "COMMIT_EDITMSG",
    "FETCH_HEAD",
    "HEAD",
    "ORIG_HEAD",
    "REBASE_HEAD",
    "fsmonitor--daemon",
    "fsmonitor--daemon.ipc",
    "index",
    "logs",
  ];
  return {
    worktree: new Set([...both, "commondir", "gitdir", "refs"]),
    clone: new Set([
      ...both,
      "branches",
      "config",
      "config.worktree",
      "description",
      "gc.log",
      "gc.pid",
      "hooks",
      "info",
      "lfs",
      "lost-found",
      "objects",
      "opencode",
      "packed-refs",
      "refs",
      "remotes",
      "rr-cache",
      "shallow",
    ]),
  };
})();

/** The part of an index split in two that both share (read-cache.c `write_shared_index`). */
const SHARED_INDEX = /^sharedindex\.[0-9a-f]+$/u;

/** Whether nothing but folders is under `path`: a folder git makes and leaves (a worktree's `refs`, a clone's `modules`). */
const onlyFolders = async (path: Bytes): Promise<boolean> => {
  if (!(await statAt(path))?.isDirectory()) {
    return false;
  }
  for (const name of await namesIn(path)) {
    if (!(await onlyFolders(pathIn(path, name)))) {
      return false;
    }
  }
  return true;
};

/** The names in the git directory at `gitDir` that a `checkout` at rest does not have, a worktree's reflogs past its HEAD's among them. */
export const unrestedIn = async (
  gitDir: Bytes,
  checkout: Checkout
): Promise<Bytes[]> => {
  const names = (await namesIn(gitDir)).filter(
    (name) => !(RESTING[checkout].has(name) || SHARED_INDEX.test(name))
  );
  if (checkout === "worktree") {
    // What is under these says more than their own names: its HEAD's reflog
    // is at rest, and `refs/bisect` is a bisect's.
    for (const dir of ["logs", "refs"]) {
      for (const under of await namesIn(pathIn(gitDir, dir)).catch(
        unlessGone([])
      )) {
        const name = pathIn(dir, under);
        if (name !== "logs/HEAD") {
          names.push(name);
        }
      }
    }
  }
  const found: Bytes[] = [];
  for (const name of names) {
    const path = pathIn(gitDir, name);
    // The conflicts rerere watches: written empty by every commit once it is
    // on (rerere.c `setup_rerere`), and filled while one is open.
    const settled =
      name === "MERGE_RR" && (await statAt(path))?.size === BigInt(0);
    if (!(settled || (await onlyFolders(path)))) {
      found.push(name);
    }
  }
  return found.sort();
};

/** The operation a name in a git directory says is under way, by git's own files for it (wt-status.c `wt_status_get_state`). */
const OPERATIONS: Readonly<Record<string, string>> = {
  BISECT_ANCESTORS_OK: "bisect",
  BISECT_EXPECTED_REV: "bisect",
  BISECT_FIRST_PARENT: "bisect",
  BISECT_HEAD: "bisect",
  BISECT_LOG: "bisect",
  BISECT_NAMES: "bisect",
  BISECT_RUN: "bisect",
  BISECT_START: "bisect",
  BISECT_TERMS: "bisect",
  CHERRY_PICK_HEAD: "cherry-pick",
  MERGE_AUTOSTASH: "merge",
  MERGE_HEAD: "merge",
  MERGE_MODE: "merge",
  REVERT_HEAD: "revert",
  "rebase-merge": "rebase",
  "refs/bisect": "bisect",
  "refs/rewritten": "rebase",
};

/**
 * What any operation that stops leaves beside its own files, which names no
 * operation, each in the words for it standing alone: the message the next
 * commit will have (sequencer.c `do_pick_commit` writes MERGE_MSG for a
 * rebase, a cherry-pick and a revert as a merge does), and the conflicts
 * rerere watches.
 */
const BESIDE: ReadonlyMap<Bytes, string> = new Map([
  ["MERGE_MSG", heldWords.message],
  ["MERGE_RR", heldWords.conflict],
  ["SQUASH_MSG", heldWords.message],
]);

/** The operation `name` in the git directory at `gitDir` says is under way; undefined for a name that says none. */
const operationOf = async (
  gitDir: Bytes,
  name: Bytes
): Promise<string | undefined> => {
  const at = pathIn(gitDir, name);
  if (name === "rebase-apply") {
    // Shared with `git am`, which marks its own (builtin/am.c `am_setup`).
    return (await statAt(pathIn(at, "applying"))) ? "git am" : "rebase";
  }
  if (name === "sequencer") {
    // Several commits picked or reverted, stopped between two of them: its
    // list says which (sequencer.c `sequencer_get_last_command`).
    const todo = await readFile(onDisk(pathIn(at, "todo")), "latin1").catch(
      unlessGone("")
    );
    return todo.trimStart().startsWith("revert") ? "revert" : "cherry-pick";
  }
  return OPERATIONS[name];
};

/** Names of {@link unrestedIn} the git directory at `gitDir` in words: each operation under way once, and any other by its name. */
export const unrestedWords = async (
  gitDir: Bytes,
  names: readonly Bytes[]
): Promise<string[]> => {
  const operations = new Set<string>();
  const others = new Set<string>();
  for (const name of names) {
    const operation = await operationOf(gitDir, name);
    if (operation) {
      operations.add(operation);
    } else if (name === "modules") {
      others.add(heldWords.submodules);
    } else if (!BESIDE.has(name)) {
      others.add(heldWords.gitFile(shown(name)));
    }
  }
  if (operations.has("rebase")) {
    // Its own steps: it picks each commit, and makes each merge again.
    operations.delete("cherry-pick");
    operations.delete("merge");
  }
  for (const name of operations.size === 0 ? names : []) {
    const words = BESIDE.get(name);
    if (words) {
      others.add(words);
    }
  }
  return [...[...operations].map(heldWords.underWay), ...others];
};

/** One entry of a checkout's index. */
export interface IndexEntry {
  /** Whether git was told to take the file as unchanged (`assume-unchanged`). */
  assumed: boolean;
  /** Whether git was told not to look at the file ({@link IndexEntry.assumed}, {@link IndexEntry.skipped}), so its status never shows an edit of it. */
  flagged: boolean;
  /** Its mode in octal, as git writes it: {@link SUBMODULE}, a link's, a file's. */
  mode: string;
  oid: string;
  /** Whether git was told to leave the file out of the work tree (`skip-worktree`). */
  skipped: boolean;
}

/** The mode of a submodule's entry. */
export const SUBMODULE = "160000";
/** The mode of a link's entry. */
export const SYMLINK = "120000";

/** The arguments {@link indexOf} reads the answer of. */
export const INDEX_LISTING = ["ls-files", "-v", "-s", "-z"] as const;

/** `H 100644 <oid> 0` before the tab: git-ls-files(1) `-v` over `-s`, its tag lower case for `assume-unchanged` and `S` for `skip-worktree`. */
const INDEX_LINE = /^(\S) (\d+) ([0-9a-f]+) \d\t([\s\S]+)$/u;

/** The index {@link INDEX_LISTING} listed, by path; an entry it does not know throws. */
export const indexOf = (listed: Bytes): Map<Bytes, IndexEntry> => {
  const entries = new Map<Bytes, IndexEntry>();
  for (const line of listed.split("\0")) {
    if (!line) {
      continue;
    }
    const read = INDEX_LINE.exec(line);
    if (!read) {
      throw new Error(`git ls-files answered ${shown(line)}`);
    }
    const [, tag, mode, oid, path] = read;
    // git-ls-files(1): `S` for skip-worktree, lower case for assume-unchanged.
    const skipped = tag.toUpperCase() === "S";
    const assumed = tag !== tag.toUpperCase();
    entries.set(path, {
      assumed,
      flagged: skipped || assumed,
      mode,
      oid,
      skipped,
    });
  }
  return entries;
};

/** Of an index's submodules, those of the checkout at `dir` with something in their folder: a checkout leaves each an empty one, and no `git status` of ours looks inside every one that is not (`ignore = all`, one never initialised). */
export const filledSubmodules = async (
  dir: Bytes,
  index: ReadonlyMap<Bytes, IndexEntry>
): Promise<Bytes[]> => {
  const filled: Bytes[] = [];
  for (const [path, { mode }] of index) {
    if (mode !== SUBMODULE) {
      continue;
    }
    const at = pathIn(dir, path);
    const found = await statAt(at);
    if (found && !(found.isDirectory() && (await namesIn(at)).length === 0)) {
      filled.push(path);
    }
  }
  return filled;
};
