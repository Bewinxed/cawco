/**
 * What git keeps for a delegate's clone alone, written into its carry
 * (carry.ts) before the clone is deleted, and put in the clone cut again
 * (workspace.ts `cutClone`): the same as is kept of a session's own folder
 * (own-folder-git.ts `keepHistory`: its commits, its reflog), and what a
 * clone has besides, its branches, tags and stash being its own. The commits
 * leave out what `origin`'s base branch holds and nothing else: any other
 * branch of `origin` may be deleted or pushed over while the clone is away.
 *
 * In the carry, `head` and `branch` (the commit and branch it was on), and
 * `history/`:
 * - `reflog.bundle` and `files/`, as {@link keepHistory} writes them, the
 *   commit of every branch, tag and stash entry in the bundle with the
 *   reflog's;
 * - `refs`: each branch and tag, `<id> <ref>`;
 * - `stashes`: each stash entry, newest first, `<id> <message>`;
 * - `exclude`: its `.git/info/exclude`;
 * - `skip-worktree` and `assume-unchanged`: the files git was told to pass
 *   over, NUL after each;
 * - `lfs/`: the large files its commits and changes name that its own LFS
 *   store held, by their path there: a commit has their pointers alone.
 */
import { constants } from "node:fs";
import { chmod, copyFile, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { isGone, unlessGone } from "@cawco/core/absent";
import { makeFolder } from "@cawco/core/folders";
import { COMMIT } from "@cawco/core/own-commits";
import { carryWords } from "@cawco/core/words/carry";
import type { CarryLeft } from "@cawco/core/workspace/controls";
import { namedAndMore } from "@cawco/providers/names";
import {
  type Bytes,
  bytesOf,
  filesUnder,
  nulList,
  onDisk,
  pathIn,
  shown,
  statAt,
} from "./byte-names";
import { requireReadable, treesOf } from "./carry-check";
import { mergeExclude } from "./checkout-exclude";
import { LFS_POINTER, POINTER_MAX } from "./git/lfs";
import type { Git } from "./git/run";
import {
  inRepository,
  keepHistory,
  putHistoryCommits,
  putHistoryFiles,
} from "./own-folder-git";
import { isNoFile, withEntry } from "./own-tree";

/** A carry's part with what git kept of its checkout; a carry of a build before it has none. */
export const HISTORY = "history";

/** The files of a clone git was told to pass over, by how it was told. */
export interface Flagged {
  assumed: readonly Bytes[];
  skipped: readonly Bytes[];
}

const NOT_FLAGGED: Flagged = { assumed: [], skipped: [] };

/** The file each of {@link Flagged} is listed in, and what git calls it. */
const FLAG_FILES = {
  assumed: "assume-unchanged",
  skipped: "skip-worktree",
} as const;

/** The lines of `text` that say something. */
const linesOf = (text: string): string[] => text.split("\n").filter(Boolean);

/** What the clone at `dir` is on and has a name for, read off its git directory. */
const standing = async (gitDir: string) => {
  const says = async (...args: string[]): Promise<string> =>
    (await inRepository(gitDir, args)).trim();
  const [head, branch, refs, stash] = await Promise.all([
    says("rev-parse", "--verify", "HEAD^{commit}"),
    // Nothing when it is on no branch.
    says("symbolic-ref", "-q", "--short", "HEAD").catch(() => ""),
    says(
      "for-each-ref",
      "--format=%(objectname) %(refname)",
      "refs/heads",
      "refs/tags"
    ),
    says("rev-parse", "-q", "--verify", "refs/stash").catch(() => ""),
  ]);
  return {
    branch: shown(branch),
    head,
    refs: linesOf(shown(refs)),
    stashes: stash
      ? linesOf(shown(await says("log", "-g", "--format=%H %gs", "refs/stash")))
      : [],
  };
};

/** The commits of `origin` a cut again has whatever became of any other branch: its `base`'s, or, for a stage clone, which lands on none, what its checkout sent it. */
const heldAnyway = async (
  gitDir: string,
  base: string | undefined
): Promise<string[]> =>
  linesOf(
    await inRepository(gitDir, [
      "for-each-ref",
      "--format=%(objectname)",
      base ? `refs/remotes/origin/${base}` : "refs/remotes",
    ])
  );

/**
 * What git keeps for the clone at `dir` alone written into the carry folder
 * `carry`, once nothing runs in it; `tree`, its uncommitted changes as a
 * tree, when it has some. All of it is read back before this answers
 * (carry-check.ts). Answers whether a clone cut again at `origin`'s
 * `base`, on `branch` (the one a cut makes), would lack any of it.
 */
export const keepCloneHistory = async (
  carry: string,
  {
    base,
    branch: own,
    dir,
    flagged = NOT_FLAGGED,
    tree,
  }: {
    base: string | undefined;
    branch: string;
    dir: string;
    flagged?: Flagged;
    tree?: string;
  }
): Promise<boolean> => {
  const gitDir = join(dir, ".git");
  const kept = join(carry, HISTORY);
  const [{ branch, head, refs, stashes }, tips] = await Promise.all([
    standing(gitDir),
    heldAnyway(gitDir, base),
  ]);
  const idsOf = (lines: readonly string[]): string[] =>
    lines.map((line) => line.slice(0, line.indexOf(" ")));
  const commits = [...new Set([head, ...idsOf(refs), ...idsOf(stashes)])];
  const any = await keepHistory(
    kept,
    { common: gitDir, gitDir },
    { commits, path: dir, tips }
  );
  await keepLargeFiles(
    gitDir,
    join(kept, "lfs"),
    tree ? [...commits, tree] : commits,
    tips
  );
  const texts = {
    [`${HISTORY}/refs`]: refs,
    [`${HISTORY}/stashes`]: stashes,
    branch: branch ? [branch] : [],
    head: [head],
  };
  for (const [name, lines] of Object.entries(texts)) {
    await writeFile(
      join(carry, name),
      lines.map((line) => `${line}\n`).join("")
    );
  }
  await keepFlags(kept, flagged);
  await keepExclude(gitDir, join(kept, "exclude"));
  await requireReadable(carry, gitDir, head, {
    ...(await treesOf(carry)),
    ...(tree ? { "uncommitted.patch": tree } : {}),
  });
  return (
    any ||
    branch !== own ||
    stashes.length > 0 ||
    refs.some((line) => line !== `${head} refs/heads/${own}`)
  );
};

/** What is no file of the clone's own is no part of its history. */
const unlessNoFile = (error: unknown): void => {
  if (!(isNoFile(error) || isGone(error))) {
    throw error;
  }
};

/** The `info/exclude` of the repository at `gitDir` copied to `to`, read as its own: a session may have put a link there. */
const keepExclude = async (gitDir: string, to: string): Promise<void> => {
  await withEntry(gitDir, "info/exclude", async (made) => {
    if ("copyTo" in made) {
      await made.copyTo(to);
      await chmod(to, 0o600);
    }
  }).catch(unlessNoFile);
};

/** The files git was told to pass over, listed in a carry's {@link HISTORY} `kept`. */
export const keepFlags = async (
  kept: string,
  { assumed, skipped }: Flagged
): Promise<void> => {
  for (const [name, paths] of [
    [FLAG_FILES.assumed, assumed],
    [FLAG_FILES.skipped, skipped],
  ] as const) {
    if (paths.length > 0) {
      await writeFile(join(kept, name), nulList(paths));
    }
  }
};

/** The large files that the commits and trees `from` of the repository at `gitDir`, but for what `tips` reach, name by a pointer and its LFS store has, copied into `into` by their path in the store. */
const keepLargeFiles = async (
  gitDir: string,
  into: string,
  from: readonly string[],
  tips: readonly string[]
): Promise<void> => {
  const store = join(gitDir, "lfs", "objects");
  if (!(await statAt(bytesOf(store)))) {
    return;
  }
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
    return;
  }
  const texts = await inRepository(
    gitDir,
    ["cat-file", "--batch"],
    small.map((id) => `${id}\n`).join("")
  );
  for (const [, oid] of texts.matchAll(new RegExp(LFS_POINTER, "gmu"))) {
    const file = join(oid.slice(0, 2), oid.slice(2, 4), oid);
    await makeFolder(dirname(join(into, file)));
    await withEntry(gitDir, `lfs/objects/${file}`, async (made) => {
      if ("copyTo" in made) {
        await made.copyTo(join(into, file));
      }
    }).catch(unlessNoFile);
  }
};

/** A carry as a cut again reads it: one of this machine's, of the workspace's own (workspace.ts `carryOf`). */
export interface Carried {
  /** The branch it was on; undefined for one on none. */
  branch: string | undefined;
  /** Its folder. */
  folder: string;
  /** The commit it was on; undefined for a folder workspace's carry. */
  head: string | undefined;
  /** What git kept of it; undefined for a carry of a build before it was, whose commits on no remote are in {@link Carried.bundle}. */
  history: string | undefined;
}

/** A file of a carry, trimmed; empty when it has none. */
const textIn = (folder: string, name: string): Promise<string> =>
  readFile(join(folder, name), "utf8").then(
    (text) => text.trim(),
    unlessGone("")
  );

/** The carry in `folder`, read. */
export const readCarried = async (folder: string): Promise<Carried> => {
  const [head, branch, history] = await Promise.all([
    textIn(folder, "head"),
    textIn(folder, "branch"),
    statAt(bytesOf(join(folder, HISTORY))),
  ]);
  return {
    branch: branch || undefined,
    folder,
    head: COMMIT.test(head) ? head : undefined,
    history: history ? join(folder, HISTORY) : undefined,
  };
};

/** The bundle of a carry of a build before {@link Carried} `history`. */
const oldBundleOf = async ({
  folder,
}: Carried): Promise<string | undefined> => {
  const bundle = join(folder, "commits.bundle");
  return (await statAt(bytesOf(bundle))) ? bundle : undefined;
};

/** `carried`'s commits and large files put in the clone at `path`, before anything of it is checked out. A clone that lacks what its commits build on refuses them, and that is thrown. */
export const putCommits = async (
  path: string,
  carried: Carried
): Promise<void> => {
  const gitDir = join(path, ".git");
  if (!carried.history) {
    const bundle = await oldBundleOf(carried);
    if (bundle) {
      await inRepository(gitDir, ["bundle", "unbundle", bundle]);
    }
    return;
  }
  await putHistoryCommits(carried.history, path, gitDir);
  const large = join(carried.history, "lfs");
  for (const file of await filesUnder(bytesOf(large))) {
    const to = join(gitDir, "lfs", "objects", shown(file));
    await makeFolder(dirname(to));
    await copyFile(
      onDisk(pathIn(bytesOf(large), file)),
      to,
      constants.COPYFILE_FICLONE
    );
  }
};

/** `carried`'s branches and tags, `<id> <ref>` each. */
const refsOf = async (carried: Carried, gitDir: string): Promise<string[]> => {
  if (carried.history) {
    return linesOf(await textIn(carried.history, "refs"));
  }
  const bundle = await oldBundleOf(carried);
  return bundle
    ? linesOf(
        shown(await inRepository(gitDir, ["bundle", "list-heads", bundle]))
      ).filter((line) => line.includes(" refs/heads/"))
    : [];
};

/** `error` in one line. */
const said = (error: unknown): string =>
  (error instanceof Error ? error.message : String(error))
    .trim()
    .replaceAll(/\s*\n\s*/gu, " ");

/**
 * The rest of what git kept of `carried` put in the clone at `path`, checked
 * out at its commit, before its boundary first starts: each branch and tag
 * but the branch it is on, its reflog, its stash and its excludes. `git`
 * runs in the clone. Answers what could not be put back.
 */
export const putCloneHistory = async (
  path: string,
  carried: Carried,
  git: Git
): Promise<CarryLeft[]> => {
  const gitDir = join(path, ".git");
  const left: CarryLeft[] = [];
  const on = `refs/heads/${carried.branch}`;
  for (const line of await refsOf(carried, gitDir)) {
    const [id = "", ref = ""] = line.split(" ");
    if (ref !== on) {
      await inRepository(gitDir, ["update-ref", ref, id]).catch((error) =>
        left.push({ at: carried.folder, what: ref, why: said(error) })
      );
    }
  }
  if (!carried.history) {
    if (await statAt(bytesOf(join(carried.folder, "stashes")))) {
      left.push({
        at: join(carried.folder, "stashes"),
        what: carryWords.stash,
        why: carryWords.savedAsPatches,
      });
    }
    return left;
  }
  await putHistoryFiles(carried.history, gitDir);
  // Oldest first: each stored goes on top.
  const stashes = linesOf(await textIn(carried.history, "stashes")).reverse();
  for (const line of stashes) {
    const at = line.indexOf(" ");
    const message = line.slice(at + 1);
    await git(path, "stash", "store", "-m", message, line.slice(0, at)).catch(
      (error) =>
        left.push({
          at: carried.folder,
          what: carryWords.stashEntry(message),
          why: said(error),
        })
    );
  }
  await mergeExclude(
    path,
    await readFile(join(carried.history, "exclude"), "latin1").catch(
      unlessGone("")
    )
  );
  return left;
};

/** Each list of files git is told to pass over again, once they are back in the clone: the file it is in, and the option of `git update-index` that says it. */
export const flagLists = async ({
  history,
}: Carried): Promise<{ file: string; option: string }[]> => {
  if (!history) {
    return [];
  }
  const lists = Object.values(FLAG_FILES).map((name) => ({
    file: join(history, name),
    option: `--${name}`,
  }));
  const there = await Promise.all(
    lists.map(({ file }) => statAt(bytesOf(file)))
  );
  return lists.filter((_, at) => there[at]);
};

/** The parts of a carry's `git-folder/`, which no cut again puts back: an operation under way, whose index went with the clone, and a submodule's repository. Named for the session. */
export const leftInGitFolder = (
  carry: string,
  words: readonly string[]
): CarryLeft[] =>
  words.length === 0
    ? []
    : [
        {
          at: join(carry, "git-folder"),
          what: namedAndMore(words),
          why: carryWords.notRestarted,
        },
      ];
