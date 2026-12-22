/**
 * What git keeps for a session's own folder alone, and loses with it: its
 * HEAD's reflog and the commits only that names (the ones a `reset --hard`
 * left, a rebase's old ones). Every other commit is on a branch or a remote
 * by the time a folder goes (folder-inventory.ts `ahead`). As the folder is
 * removed they are written beside its record (core `ownFolderGitDir`):
 * - `reflog.bundle`: those commits, named as a carry names them (carry.ts
 *   {@link REFLOG_BUNDLE});
 * - `files/`: the reflog, and the few files of a git directory at rest that
 *   only git's commands write ({@link LASTING}).
 *
 * As the folder is cut again they are put in the worktree git made for it.
 * The person's repository gets no ref for any of it.
 */
import { copyFile, rm } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { unlessGone } from "@cawco/core/absent";
import { makeFolder } from "@cawco/core/folders";
import { ownFolderGitDir } from "@cawco/core/paths/own-folder";
import { SAFE_GIT_ENV, safeGitArgv } from "@cawco/core/safe-git";
import { hostEnvironment } from "@cawco/core/session-env";
import { placeStreamedFile } from "@cawco/core/state-file";
import {
  bytesOf,
  dropEmpty,
  namesIn,
  pathIn,
  runBytes,
  shown,
  statAt,
} from "./byte-names";
import { REFLOG_BUNDLE } from "./carry";
import type { WorktreeAt } from "./folder-inventory";
import { removeTree } from "./remove-tree";

/** Where what git kept for the folder at `path` alone is, on this machine. */
export const gitKeptOf = (path: string): string =>
  ownFolderGitDir(homedir(), path);

/** The files of a worktree's git directory at rest (git-rest.ts) that say what its session did, which a new worktree starts without. */
const LASTING = [
  "COMMIT_EDITMSG",
  "FETCH_HEAD",
  "ORIG_HEAD",
  "REBASE_HEAD",
  "logs/HEAD",
] as const;

/** The git directory the repository at `common` keeps for the worktree at `path`, wherever its folder is now; undefined when it keeps none. */
export const entryOf = async (
  common: string,
  path: string
): Promise<string | undefined> => {
  const entries = bytesOf(join(common, "worktrees"));
  for (const name of await namesIn(entries).catch(unlessGone([]))) {
    const gitDir = shown(pathIn(entries, name));
    const points = await textAt(join(gitDir, "gitdir"));
    // From its own folder, when git was told to write it so.
    if (points && resolve(gitDir, points.trim()) === join(path, ".git")) {
      return gitDir;
    }
  }
};

/** What the repository at `common` keeps for the worktree at `path` gone, as `git worktree remove` takes it (builtin/worktree.c `delete_git_dir`): git's own command refuses while anything else stands at the path. The file that says which worktree it is of goes last, so one cut short is found again. */
export const dropEntry = async (
  common: string,
  path: string
): Promise<void> => {
  const gitDir = await entryOf(common, path);
  if (gitDir) {
    for (const name of await namesIn(bytesOf(gitDir))) {
      if (name !== "gitdir") {
        await removeTree(join(gitDir, shown(name)));
      }
    }
    await removeTree(gitDir);
    await dropEmpty(bytesOf(dirname(gitDir)));
  }
};

/** The two commits a reflog's line went between. */
const REFLOG_LINE = /^([0-9a-f]{40,64}) ([0-9a-f]{40,64}) /u;
/** A file that names one commit. */
const COMMIT_FILE = /^([0-9a-f]{40,64})\s*$/u;
/** The id of no commit, a reflog's first line's. */
const NO_COMMIT = /^0+$/u;

/** The text file at `path`; empty when nothing is there. */
const textAt = async (path: string): Promise<string> =>
  (await statAt(bytesOf(path))) ? await Bun.file(path).text() : "";

/** git in the repository at `gitDir`, its exit thrown with its stderr. */
const inRepository = async (
  gitDir: string,
  args: readonly string[],
  input?: string
): Promise<string> => {
  const ran = await runBytes(safeGitArgv([`--git-dir=${gitDir}`, ...args]), {
    cwd: gitDir,
    env: { ...hostEnvironment(), ...SAFE_GIT_ENV },
    ...(input === undefined ? {} : { input }),
  });
  if (ran.code !== 0) {
    throw new Error(
      `git ${args[0]} failed in ${gitDir}: ${ran.stderr.trim() || `exit ${ran.code}`}`
    );
  }
  return ran.stdout;
};

/** Each of `lines` ended, as git reads a list on its stdin. */
const listed = (lines: readonly string[]): string =>
  lines.map((line) => `${line}\n`).join("");

/** The commits the git directory at `gitDir` names that its repository `common` has and no branch, remote or tag reaches, with what does reach. */
const onlyNamed = async (
  { common, gitDir }: Pick<WorktreeAt, "common" | "gitDir">,
  names: readonly string[]
): Promise<{ commits: string[]; reached: string[] }> => {
  const [reflog, ...single] = await Promise.all(
    ["logs/HEAD", ...names].map((name) => textAt(join(gitDir, name)))
  );
  const named = new Set(
    [
      ...reflog
        .split("\n")
        .flatMap((line) => REFLOG_LINE.exec(line)?.slice(1) ?? []),
      ...single.flatMap((text) => COMMIT_FILE.exec(text)?.[1] ?? []),
    ].filter((id) => !NO_COMMIT.test(id))
  );
  if (named.size === 0) {
    return { commits: [], reached: [] };
  }
  const [types, refs] = await Promise.all([
    // One git has let go of is answered `<id> missing`.
    inRepository(
      common,
      ["cat-file", "--batch-check=%(objectname) %(objecttype)"],
      listed([...named])
    ),
    inRepository(common, [
      "for-each-ref",
      "--format=%(objectname)",
      "refs/heads",
      "refs/remotes",
      "refs/tags",
    ]),
  ]);
  const commits = types
    .split("\n")
    .flatMap((line) =>
      line.endsWith(" commit") ? [line.slice(0, line.indexOf(" "))] : []
    );
  const reached = [...new Set(refs.split("\n").filter(Boolean))].map(
    (id) => `^${id}`
  );
  const count =
    commits.length > 0
      ? await inRepository(
          common,
          ["rev-list", "--count", "--stdin"],
          listed([...commits, ...reached])
        )
      : "0";
  return Number(count.trim()) > 0
    ? { commits, reached }
    : { commits: [], reached };
};

/**
 * The commits only the worktree of `at` names, written to the bundle `file`;
 * answers whether there were any. A bundle holds commits by a ref of each,
 * so the refs are made in a repository of its own, which borrows the
 * person's objects and goes again. `names`: the files beside the reflog that
 * name a commit.
 */
export const bundleNamed = async (
  at: Pick<WorktreeAt, "common" | "gitDir">,
  file: string,
  names: readonly string[] = ["ORIG_HEAD", "REBASE_HEAD"]
): Promise<boolean> => {
  const { common } = at;
  const { commits, reached } = await onlyNamed(at, names);
  if (commits.length === 0) {
    return false;
  }
  const making = `${file}.making`;
  await rm(making, { recursive: true, force: true });
  await makeFolder(making);
  try {
    const format = await inRepository(common, [
      "rev-parse",
      "--show-object-format",
    ]);
    await inRepository(making, [
      "init",
      "--quiet",
      "--bare",
      "--template=",
      `--object-format=${format.trim()}`,
      making,
    ]);
    await makeFolder(join(making, "objects", "info"));
    await Bun.write(
      join(making, "objects", "info", "alternates"),
      `${join(common, "objects")}\n`
    );
    // A shallow clone's history ends where this says.
    await copyFile(join(common, "shallow"), join(making, "shallow")).catch(
      unlessGone(undefined)
    );
    await inRepository(
      making,
      ["update-ref", "--stdin"],
      listed(commits.map((id, nth) => `create refs/reflog/${nth} ${id}`))
    );
    const bundle = join(making, REFLOG_BUNDLE);
    await inRepository(
      making,
      ["bundle", "create", "--quiet", bundle, "--all", "--stdin"],
      listed(reached)
    );
    await placeStreamedFile(bundle, file);
  } finally {
    await rm(making, { recursive: true, force: true });
  }
  return true;
};

/** What git keeps for the folder at `path` alone, its worktree read at `at`, written beside its record in place of anything there. */
export const keepGit = async (path: string, at: WorktreeAt): Promise<void> => {
  const kept = gitKeptOf(path);
  await dropGitKept(path);
  await makeFolder(kept);
  await bundleNamed(at, join(kept, REFLOG_BUNDLE));
  for (const name of LASTING) {
    const target = join(kept, "files", name);
    await makeFolder(dirname(target));
    await copyFile(join(at.gitDir, name), target).catch(unlessGone(undefined));
  }
};

/**
 * What {@link keepGit} wrote for the folder at `path` put in its worktree
 * `at`, cut again: the commits in the repository first, so the reflog names
 * none it lacks. Answers why, when the repository would not take them, with
 * nothing put back. Run again, it does the same.
 */
export const putGitBack = async (
  path: string,
  at: WorktreeAt
): Promise<string | undefined> => {
  const kept = gitKeptOf(path);
  const bundle = join(kept, REFLOG_BUNDLE);
  if (await statAt(bytesOf(bundle))) {
    const refused = await inRepository(at.common, [
      "bundle",
      "unbundle",
      bundle,
    ]).then(
      () => undefined,
      (error: Error) => error.message
    );
    if (refused) {
      return refused;
    }
  }
  for (const name of LASTING) {
    await makeFolder(dirname(join(at.gitDir, name)));
    await copyFile(join(kept, "files", name), join(at.gitDir, name)).catch(
      unlessGone(undefined)
    );
  }
};

/** Whether {@link keepGit} found commits only the folder at `path` named. */
export const keptCommits = async (path: string): Promise<boolean> =>
  (await statAt(bytesOf(join(gitKeptOf(path), REFLOG_BUNDLE)))) !== undefined;

/** What git kept for the folder at `path` alone gone with its records. */
export const dropGitKept = (path: string): Promise<void> =>
  rm(gitKeptOf(path), { recursive: true, force: true });

/** Whether the worktree of `at` names a commit no branch, remote or tag does, by its reflog or its files `names`. */
export const namesAlone = async (
  at: Pick<WorktreeAt, "common" | "gitDir">,
  names: readonly string[]
): Promise<boolean> => (await onlyNamed(at, names)).commits.length > 0;
