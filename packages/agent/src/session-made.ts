/**
 * Whether this host may run git in a folder ({@link hostGitProblem}), by whose
 * repository it is in (workspace-records.ts `madeBy`). A session writes
 * everything in one it made: its config, its hooks, where its `.git` leads.
 * The person's own is theirs, and is never looked at. And whether what a
 * harness loads from a folder is only a session's word ({@link
 * isOthersFolder}).
 */
import { lstat, readFile, realpath } from "node:fs/promises";
import { dirname, isAbsolute, join } from "node:path";
import { recordedPool } from "@cawco/core/object-pool";
import { workspaceScratchRoot } from "@cawco/core/paths/roots";
import { repositoryConfigProblem } from "@cawco/core/safe-git";
import type { WorkspaceRef } from "@cawco/core/workspace/controls";
import { workspaceIdKindOf } from "@cawco/core/workspace-id";
import { isGitDir } from "./git-dir";
import { madeBy } from "./workspace-records";

/** A repository as git finds it from a folder in it. */
interface Repository {
  /** The folder whose config git reads: `gitDir`'s own, or the one its `commondir` names. */
  common: string;
  gitDir: string;
  /** The folder that has the `.git`, or is a repository's itself. */
  top: string;
}

const realOf = (path: string): Promise<string> =>
  realpath(path).catch(() => path);

/** Where `text`, a path a file of git's holds, leads from `folder`: followed as the system does, since a `..` after a link is over where that one leads. */
const ledTo = (folder: string, text: string): Promise<string> =>
  realOf(isAbsolute(text) ? text : `${folder}/${text}`);

/** What git takes from the end of a path it reads from a file. */
const LINE_ENDS = /[\r\n]+$/u;
const GIT_FILE = "gitdir: ";

/** The repository's folder that the `.git` in `top` is or names; undefined with none there. */
const gitDirOf = async (top: string): Promise<string | undefined> => {
  const dotGit = join(top, ".git");
  // What can't be read is there for git no more than for this.
  if (!(await lstat(dotGit).catch(() => undefined))) {
    return (await isGitDir(top)) ? top : undefined;
  }
  const real = await realOf(dotGit);
  // A folder says nothing, and is itself.
  const text = await readFile(real, "utf8").then(
    (said) => said.replace(LINE_ENDS, ""),
    () => ""
  );
  return text.startsWith(GIT_FILE)
    ? await ledTo(top, text.slice(GIT_FILE.length))
    : real;
};

/** The repository git finds from the real path `folder` up, read without git; it looks no higher than a scratch folder, as git doesn't (core paths/roots.ts `scratchGitEnv`). */
const repositoryFrom = async (
  folder: string
): Promise<Repository | undefined> => {
  const ceiling = await realOf(workspaceScratchRoot());
  for (let top = folder; ; top = dirname(top)) {
    const gitDir = await gitDirOf(top);
    if (gitDir !== undefined) {
      const named = await readFile(join(gitDir, "commondir"), "utf8").catch(
        () => undefined
      );
      const common =
        named === undefined
          ? gitDir
          : await ledTo(gitDir, named.replace(LINE_ENDS, ""));
      return { common, gitDir, top };
    }
    if (dirname(top) === top || dirname(top) === ceiling) {
      return;
    }
  }
};

/** Whether all git reads of the repository is in the folder it was found in: no link and no file of git's leads elsewhere. */
const isWhole = ({ common, gitDir, top }: Repository): boolean =>
  common === gitDir && (gitDir === top || gitDir === join(top, ".git"));

/** Why git must not run in `repository`, which a session of `workspace` made or led somewhere. */
const problemOf = async (
  repository: Repository,
  workspace: WorkspaceRef | undefined
): Promise<string | undefined> => {
  const { common, gitDir, top } = repository;
  const own = workspace && (await realOf(join(workspace.path, ".git")));
  // A linked worktree of the workspace's own repository, whose config no session writes.
  const isLinked = common === own && dirname(gitDir) === join(own, "worktrees");
  if (!(isLinked || isWhole(repository))) {
    return `${join(top, ".git")} leads to ${common}, and a session may have led it there, so CawCo does not run git through it`;
  }
  // A place's is the person's.
  if (isLinked && workspace && workspaceIdKindOf(workspace.id) === "place") {
    return;
  }
  return await repositoryConfigProblem(
    common,
    workspace && (await recordedPool(workspace.id))
  );
};

/**
 * Why git must not run on this host in the folder `dir`: the repository it is
 * in is a session's, or leads to where sessions write, and its config, its
 * alternates or its `.git` is more than a checkout needs (core safe-git.ts
 * `repositoryConfigProblem`). Read without git. Nothing where git may run: in
 * a repository of the person's, whose config is theirs, and in none.
 */
export const hostGitProblem = async (
  dir: string
): Promise<string | undefined> => {
  const repository = await repositoryFrom(await realOf(dir));
  if (!repository) {
    return;
  }
  const { common, gitDir, top } = repository;
  for (const path of isWhole(repository) ? [top] : [top, gitDir, common]) {
    const made = await madeBy(path);
    if (made) {
      return await problemOf(repository, made.workspace);
    }
  }
};

const within = (path: string, root: string): boolean =>
  path === root || path.startsWith(`${root}/`);

/**
 * Whether the config a harness finds in the folder `dir`, where a session is
 * started, is only another session's word: a session made the folder
 * (workspace-records.ts `madeBy`), and it is in no copy that CawCo cut, whose
 * config its boundary keeps as origin's default branch has it (core
 * clone-denies.ts), or in a repository of its own within one.
 */
export const isOthersFolder = async (dir: string): Promise<boolean> => {
  const real = await realOf(dir);
  const made = await madeBy(real);
  if (!made) {
    return false;
  }
  const copy = made.workspace && (await realOf(made.workspace.path));
  if (copy === undefined || !within(real, copy)) {
    return true;
  }
  const top = (await repositoryFrom(real))?.top;
  return top !== undefined && top !== copy && within(top, copy);
};
