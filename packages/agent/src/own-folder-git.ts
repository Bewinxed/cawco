/**
 * What git keeps for one checkout alone, and loses with it, kept while the
 * checkout is away and put back as it is cut again: for a session's own
 * folder here, for a delegate's clone in its carry (clone-history.ts).
 *
 * A session's own folder: its
 * HEAD's reflog, the commits only that names (the ones a `reset --hard`
 * left, a rebase's old ones), and its hold on the commit it is on, which a
 * branch may be all that is left to keep (folder-inventory.ts `ahead`). As
 * the folder is removed they are written beside its record (core
 * `ownFolderGitDir`):
 * - `reflog.bundle`: those commits, but for what the default branch holds,
 *   named as a carry names them (carry.ts {@link REFLOG_BUNDLE});
 * - `files/`: the reflog, and the few files of a git directory at rest that
 *   only git's commands write ({@link LASTING}).
 *
 * As the folder is cut again they are put in the worktree git made for it.
 * The person's repository gets no ref for any of it.
 */
import { copyFile, rm, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { isGone, unlessGone } from "@cawco/core/absent";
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
import { bytesOnDisk, roomSaid, saysNoRoom } from "./disk-full";
import type { WorktreeAt } from "./folder-inventory";
import { isNoFile, readOwn, withEntry } from "./own-tree";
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
    const points = await textAt(gitDir, "gitdir");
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

/** The most one of git's own text files is read of: past any reflog. */
const TEXT_MOST = 256 * 1024 * 1024;

/** The text file `name` in the folder `gitDir` that git keeps for a checkout, read as its own (own-tree.ts): a session may write there. Empty when nothing is there, or no file of it. */
const textAt = async (gitDir: string, name: string): Promise<string> => {
  const read = await readOwn(gitDir, name, TEXT_MOST).catch(
    (error: unknown) => {
      if (isNoFile(error)) {
        return;
      }
      throw error;
    }
  );
  return read?.bytes.toString("utf8") ?? "";
};

/** git in the repository at `gitDir`, its exit thrown with its stderr; `index`, the index file it works in, for one that is not the checkout's. */
export const inRepository = async (
  gitDir: string,
  args: readonly string[],
  input?: string,
  index?: string
): Promise<string> => {
  const ran = await runBytes(safeGitArgv([`--git-dir=${gitDir}`, ...args]), {
    cwd: gitDir,
    env: {
      ...hostEnvironment(),
      ...SAFE_GIT_ENV,
      ...(index === undefined ? {} : { GIT_INDEX_FILE: index }),
    },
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

/** Of `names`, those the repository at `common` has as a commit: one git has let go of is answered `<id> missing`. */
const commitsAmong = async (
  common: string,
  names: readonly string[]
): Promise<string[]> =>
  names.length === 0
    ? []
    : (
        await inRepository(
          common,
          ["cat-file", "--batch-check=%(objectname) %(objecttype)"],
          listed(names)
        )
      )
        .split("\n")
        .flatMap((line) =>
          line.endsWith(" commit") ? [line.slice(0, line.indexOf(" "))] : []
        );

/** Every commit the git directory at `gitDir` names, by its reflog and its files `names`, that its repository still has. */
const namedIn = async (
  { common, gitDir }: Pick<WorktreeAt, "common" | "gitDir">,
  names: readonly string[]
): Promise<string[]> => {
  const [reflog, ...single] = await Promise.all(
    ["logs/HEAD", ...names].map((name) => textAt(gitDir, name))
  );
  const named = new Set([
    ...reflog
      .split("\n")
      .flatMap((line) => REFLOG_LINE.exec(line)?.slice(1) ?? []),
    ...single.flatMap((text) => COMMIT_FILE.exec(text)?.[1] ?? []),
  ]);
  return await commitsAmong(
    common,
    [...named].filter((id) => !NO_COMMIT.test(id))
  );
};

/** The tips of every branch, remote branch and tag of the repository at `common`. */
const refTips = async (common: string): Promise<string[]> => {
  const tips = await inRepository(common, [
    "for-each-ref",
    "--format=%(objectname)",
    "refs/heads",
    "refs/remotes",
    "refs/tags",
  ]);
  return [...new Set(tips.split("\n").filter(Boolean))];
};

/** Where a repository's default branch may be, the first there is: its remote's, else its own, else the one it is on. */
const DEFAULTS = [
  "refs/remotes/origin/HEAD",
  "refs/remotes/origin/main",
  "refs/remotes/origin/master",
  "refs/heads/main",
  "refs/heads/master",
  "HEAD",
] as const;

/** The tip of the default branch of the repository at `common`: the one branch nobody deletes once its work is merged. None in a repository with no commit on any of {@link DEFAULTS}. */
const defaultTip = async (common: string): Promise<string[]> => {
  const tips = await commitsAmong(
    common,
    DEFAULTS.map((name) => `${name}^{commit}`)
  );
  return tips.slice(0, 1);
};

/** Whether any of `commits` is reached from none of `tips`. */
const pastTips = async (
  common: string,
  commits: readonly string[],
  tips: readonly string[]
): Promise<boolean> =>
  commits.length > 0 &&
  Number(
    (
      await inRepository(
        common,
        // With its objects: a tag's own is past `tips` though its commit is not.
        ["rev-list", "--objects", "--count", "--stdin"],
        listed([...commits, ...tips.map((id) => `^${id}`)])
      )
    ).trim()
  ) > 0;

/** The bytes a bundle of `commits` of the repository at `common` takes, but for what `tips` reach: their objects as the repository packs them. */
const bundleBytes = async (
  common: string,
  commits: readonly string[],
  tips: readonly string[]
): Promise<number> =>
  commits.length === 0
    ? 0
    : bytesOnDisk([
        Number(
          (
            await inRepository(
              common,
              ["rev-list", "--objects", "--disk-usage", "--stdin"],
              listed([...commits, ...tips.map((id) => `^${id}`)])
            )
          ).trim()
        ),
      ]);

/** {@link bundleBytes} of every commit the worktree of `at` names past its repository's refs, `head` with them: what a carry's bundles take. */
export const carriedCommitBytes = async (
  at: Pick<WorktreeAt, "common" | "gitDir">,
  head: string
): Promise<number> =>
  await bundleBytes(
    at.common,
    [...new Set([...(head ? [head] : []), ...(await namedIn(at, NAMING))])],
    await refTips(at.common)
  );

/**
 * `commits` of the repository at `common`, but for what `tips` reach,
 * written to the bundle `file`; answers whether there were any. A bundle
 * holds commits by a ref of each, so the refs are made in a repository of
 * its own, which borrows the person's objects and goes again.
 */
const bundled = async (
  common: string,
  commits: readonly string[],
  tips: readonly string[],
  file: string
): Promise<boolean> => {
  if (!(await pastTips(common, commits, tips))) {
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
      listed(tips.map((id) => `^${id}`))
    );
    await placeStreamedFile(bundle, file);
  } finally {
    await rm(making, { recursive: true, force: true });
  }
  return true;
};

/** The files of a worktree's git directory, beside its reflog, that name a commit at rest. */
const NAMING = ["ORIG_HEAD", "REBASE_HEAD"] as const;

/** The commits only the worktree of `at` names, by its reflog and its files `names`, written to the bundle `file`: those no branch, remote or tag reaches. Answers whether there were any. */
export const bundleNamed = async (
  at: Pick<WorktreeAt, "common" | "gitDir">,
  file: string,
  names: readonly string[] = NAMING
): Promise<boolean> =>
  await bundled(
    at.common,
    await namedIn(at, names),
    await refTips(at.common),
    file
  );

/**
 * What git keeps for a checkout alone, its git directory read at `at`,
 * written into the new folder `kept`: `commits` with those its reflog
 * names, less what `tips` reach, in one bundle, and the {@link LASTING}
 * files. `path` is the checkout's, for the words of a full disk. Answers
 * whether there were any commits past `tips`.
 */
export const keepHistory = async (
  kept: string,
  at: Pick<WorktreeAt, "common" | "gitDir">,
  {
    commits,
    path,
    tips,
  }: { commits: readonly string[]; path: string; tips: readonly string[] }
): Promise<boolean> => {
  await makeFolder(kept);
  const all = [...new Set([...commits, ...(await namedIn(at, NAMING))])];
  const any = await roomSaid(
    {
      act: "put away",
      need: () => bundleBytes(at.common, all, tips),
      path,
      places: [kept],
    },
    () => bundled(at.common, all, tips, join(kept, REFLOG_BUNDLE))
  );
  for (const name of LASTING) {
    const target = join(kept, "files", name);
    await makeFolder(dirname(target));
    // Read as its own: a session may have put a link there.
    await withEntry(at.gitDir, name, async (made) => {
      if ("copyTo" in made) {
        await made.copyTo(target);
      }
    }).catch((error: unknown) => {
      if (!(isNoFile(error) || isGone(error))) {
        throw error;
      }
    });
  }
  return any;
};

/**
 * What git keeps for the folder at `path` alone, its worktree read at `at`
 * with its HEAD on `commit`, written beside its record in place of anything
 * there ({@link keepHistory}). With the commits its reflog names goes
 * `commit` itself: while the folder stands its worktree keeps that from
 * git's gc, and once it is gone only a branch does, which is deleted when
 * its work is merged. So the bundle leaves out what the default branch holds
 * and nothing else.
 */
export const keepGit = async (
  path: string,
  at: WorktreeAt,
  commit: string
): Promise<void> => {
  await dropGitKept(path);
  await keepGitIn(gitKeptOf(path), path, at, commit);
};

/** What {@link keepGit} keeps, written into the folder `kept`: a carry's, for one cleared while it held work (worktree-carry.ts). */
export const keepGitIn = async (
  kept: string,
  path: string,
  at: WorktreeAt,
  commit: string
): Promise<void> => {
  await keepHistory(kept, at, {
    commits: [commit],
    path,
    tips: await defaultTip(at.common),
  });
};

/** The commits each ref of the bundle at `file` names. */
const bundleHeads = async (common: string, file: string): Promise<string[]> =>
  (await inRepository(common, ["bundle", "list-heads", file]))
    .split("\n")
    .filter(Boolean)
    .map((line) => line.slice(0, line.indexOf(" ")));

/** The commits {@link keepHistory} bundled into `kept` put in the repository at `common`, which may have lost any of them to its gc; nothing when it has them all. A repository that lacks what they build on refuses them, and that is thrown. `path` is the checkout's, for the words of a full disk. */
export const putHistoryCommits = async (
  kept: string,
  path: string,
  common: string
): Promise<void> => {
  const bundle = join(kept, REFLOG_BUNDLE);
  if (!(await bundleIn(kept))) {
    return;
  }
  const heads = await bundleHeads(common, bundle);
  if ((await commitsAmong(common, heads)).length < heads.length) {
    await roomSaid(
      {
        act: "made",
        need: async () => bytesOnDisk([(await stat(bundle)).size]),
        path,
        places: [common],
      },
      () => inRepository(common, ["bundle", "unbundle", bundle])
    );
  }
};

/** The commits {@link keepGit} bundled for the folder at `path` put in the repository at `common` ({@link putHistoryCommits}). */
const putCommitsBack = (path: string, common: string): Promise<void> =>
  putHistoryCommits(gitKeptOf(path), path, common);

/** The {@link LASTING} files {@link keepHistory} copied into `kept` put in the git directory at `gitDir`, over what its cut wrote there. */
export const putHistoryFiles = async (
  kept: string,
  gitDir: string
): Promise<void> => {
  for (const name of LASTING) {
    await makeFolder(dirname(join(gitDir, name)));
    await copyFile(join(kept, "files", name), join(gitDir, name)).catch(
      unlessGone(undefined)
    );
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
  const refused = await putCommitsBack(path, at.common).then(
    () => undefined,
    (error: Error) => {
      if (saysNoRoom(error)) {
        throw error;
      }
      return error.message;
    }
  );
  if (refused) {
    return refused;
  }
  await putHistoryFiles(gitKeptOf(path), at.gitDir);
};

/** Whether {@link keepHistory} bundled any commits into `kept`. */
const bundleIn = async (kept: string): Promise<boolean> =>
  (await statAt(bytesOf(join(kept, REFLOG_BUNDLE)))) !== undefined;

/** Whether {@link keepGit} bundled any commits of the folder at `path`. */
const keptCommits = (path: string): Promise<boolean> =>
  bundleIn(gitKeptOf(path));

/** Whether the commits bundled for the folder at `path` hold any that no branch, remote or tag of the repository at `common` reaches now, or that it has lost; with the repository gone (`common` undefined), whether there are any. */
export const bundleIsAlone = async (
  path: string,
  common: string | undefined
): Promise<boolean> => {
  if (!(await keptCommits(path))) {
    return false;
  }
  if (common === undefined) {
    return true;
  }
  const heads = await bundleHeads(common, join(gitKeptOf(path), REFLOG_BUNDLE));
  const here = await commitsAmong(common, heads);
  return (
    here.length < heads.length ||
    (await pastTips(common, here, await refTips(common)))
  );
};

/** What git kept for the folder at `path` alone gone with its records. */
export const dropGitKept = (path: string): Promise<void> =>
  rm(gitKeptOf(path), { recursive: true, force: true });

/** Whether the worktree of `at` names a commit no branch, remote or tag does, by its reflog or its files `names`. */
export const namesAlone = async (
  at: Pick<WorktreeAt, "common" | "gitDir">,
  names: readonly string[] = NAMING
): Promise<boolean> =>
  await pastTips(at.common, await namedIn(at, names), await refTips(at.common));
