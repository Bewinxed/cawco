/** What a workspace holds, in words. */

import { namedAndMore } from "@cawco/providers/names";
import type { WorkspaceHolding } from "../workspace/controls";

const counted = (count: number, one: string, many: string): string =>
  `${count} ${count === 1 ? one : many}`;

/** `paths` counted and the first of them named: "2 files git is told to pass over (.env.shared and a.ts)". */
const countedNamed = (
  paths: readonly string[],
  one: string,
  many: string
): string => `${counted(paths.length, one, many)} (${namedAndMore(paths)})`;

/** What holds a folder besides its commits, its changes and its ignored files ({@link WorkspaceHolding} `also`), each in words. */
export const heldWords = {
  /** A message git has ready for the next commit, with nothing else under way (`merge --squash`, `cherry-pick -n`). */
  message: "a commit message git has ready",
  /** Conflicts git still watches with nothing else under way (a `stash pop` that met one, with rerere on). */
  conflict: "a conflict not settled yet",
  /** A git operation stopped in it: "a rebase under way". */
  underWay: (operation: string) => `a ${operation} under way`,
  /** On a branch made with no history (`git switch --orphan`), nothing committed on it. */
  unborn: "a branch with no commit yet",
  /** Its repository was deleted, so git can't say which of its files are anywhere else. */
  repositoryGone: (root: string, files: number) =>
    `${counted(files, "file", "files")}, maybe the last copy, as its repository ${root} is gone`,
  /** Put away before its repository was deleted, so only what was kept of it is left. */
  restGone: (root: string) => `the rest of it gone with its repository ${root}`,
  /** What was kept of a folder put away, and where: "2 ignored files in ~/.cawco/…". */
  keptIn: (what: string, where: string) => `${what} in ${where}`,
  /** The commits kept of a folder put away. */
  commitBundle: "a git bundle of its commits",
  /** The repositories of the submodules checked out in it, which are deleted with it. */
  submodules: "a submodule's own repository",
  /** Something in its git directory CawCo does not know. */
  gitFile: (name: string) => `${name} in its git folder`,
  /** Files git was told not to look at (`skip-worktree`, `assume-unchanged`). */
  flagged: (paths: readonly string[]) =>
    countedNamed(
      paths,
      "file git is told to pass over",
      "files git is told to pass over"
    ),
  /** Files git reads as unchanged through a filter, though the repository would give back others. */
  filtered: (paths: readonly string[]) =>
    countedNamed(
      paths,
      "file whose changes a git filter leaves out",
      "files whose changes a git filter leaves out"
    ),
  repositories: (paths: readonly string[]) =>
    countedNamed(
      paths,
      "repository of its own in it",
      "repositories of their own in it"
    ),
  unread: (paths: readonly string[]) =>
    countedNamed(
      paths,
      "entry that can't be read",
      "entries that can't be read"
    ),
  /** A socket, a pipe, a device. */
  special: (paths: readonly string[]) =>
    countedNamed(
      paths,
      "entry that is no file, folder or link",
      "entries that are no file, folder or link"
    ),
  /** On macOS, what CawCo can't unlock, or won't: a lock of the system's or of another user's, or one a file outside the folder shares. */
  locked: (paths: readonly string[]) =>
    countedNamed(
      paths,
      "locked entry CawCo can't unlock",
      "locked entries CawCo can't unlock"
    ),
  /** The folder itself is Locked in the Finder, or its access list forbids something. */
  folderLocked: "a lock on the folder itself",
  /** Why a clone is not read ({@link WorkspaceHolding} `refused`): folders in it that can't be opened, each by its whole path, those of another user with whose. */
  closed: (own: readonly string[], others: readonly string[]) =>
    [
      ...(own.length > 0
        ? [
            `${namedAndMore(own)} can't be opened with the permissions ${own.length === 1 ? "it has" : "they have"} (\`chmod -R u+rwX\` opens ${own.length === 1 ? "it" : "them"})`,
          ]
        : []),
      ...(others.length > 0
        ? [
            `${namedAndMore(others)} can't be opened, as ${others.length === 1 ? "it belongs" : "they belong"} to another user (\`sudo chown -R\` to yours opens ${others.length === 1 ? "it" : "them"}, or delete ${others.length === 1 ? "it" : "them"} with sudo)`,
          ]
        : []),
    ].join(", and "),
  /** The same, where the look itself failed: in the system's words. */
  unlooked: (why: string) =>
    `not all of its folders could be gone into (${why})`,
  /** What git says of a clone it can't read any more: its files are taken as they stand, the `.git` folder among them. */
  damaged: (why: string) => `a .git folder that git can't read (${why})`,
  /** Neither tracked, untracked nor ignored as git tells it. */
  unlisted: (paths: readonly string[]) =>
    countedNamed(paths, "entry git doesn't list", "entries git doesn't list"),
  mounted: (paths: readonly string[]) =>
    countedNamed(paths, "disk mounted in it", "disks mounted in it"),
  /** Programs, and containers that have it mounted. */
  programs: (programs: readonly string[]) =>
    `${namedAndMore(programs)} running in it`,
  /** Of the files it changed, after their count: those someone else has deleted in its folder. */
  goneSince: (paths: readonly string[], folder: string) =>
    `${paths.length} of them deleted in ${folder} by someone else since the work began (${namedAndMore(paths)})`,
  /** Its machine clears nothing that holds work until an update of CawCo has proved itself there. */
  trying: "an update CawCo is still trying out on that computer",
  /** A landing of it that stopped partway in the person's `folder`. */
  landingCut: (folder: string) => `an unfinished landing in ${folder}`,
  /** What it holds changed between two readings of it. */
  meanwhile: "files written in it just now",
  /** Its machine would not put it away by itself: nothing makes it again. */
  noWayBack: (why: string) => `no way to bring it back (${why})`,
  repositoryDeleted: "its .git is gone or no longer a repository",
  nowRepository: (folder: string) => `${folder} is in a git repository now`,
  /** The clone's work was landed by the workspace cut from it, so it is made again nowhere. */
  wentOn: "its work went on in another workspace, which landed it",
  stageCopy: "a preview's copy is made again without what changed in it",
  /** What of it is kept is kept by a rename, which `kept`, on another disk, cannot take. */
  otherDisk: (kept: string) =>
    `what git ignores, which can't be kept in ${kept}: that is on another disk`,
};

/** What a workspace holds that is nowhere else, in words: "2 commits on no remote, 3 changed files, 1 stash, 2 excluded files", or the clone CawCo did not read and why. */
export const holdingWords = (holding: WorkspaceHolding): string => {
  if (holding.refused) {
    return `a clone CawCo did not read: ${holding.refused}`;
  }
  const excluded = holding.excluded ?? [];
  const folders = excluded.filter((path) => path.endsWith("/")).length;
  const files = excluded.length - folders;
  const ignored = holding.ignored ?? [];
  const ignoredFolders = ignored.filter((path) => path.endsWith("/")).length;
  const ignoredFiles = ignored.length - ignoredFolders;
  return (
    [
      holding.ahead > 0 &&
        counted(holding.ahead, "commit on no remote", "commits on no remote"),
      holding.dirty > 0 &&
        counted(holding.dirty, "changed file", "changed files"),
      holding.stashes > 0 && counted(holding.stashes, "stash", "stashes"),
      files > 0 && counted(files, "excluded file", "excluded files"),
      folders > 0 && counted(folders, "excluded folder", "excluded folders"),
      ignoredFiles > 0 &&
        counted(ignoredFiles, "ignored file", "ignored files"),
      ignoredFolders > 0 &&
        counted(ignoredFolders, "ignored folder", "ignored folders"),
      holding.landingCut && heldWords.landingCut(holding.landingCut.folder),
      ...(holding.also ?? []),
      holding.strays &&
        `${counted(holding.strays, "entry", "entries")} of its own in a folder that is no git clone`,
    ]
      .filter(Boolean)
      .join(", ") || "nothing unlanded"
  );
};

/** A size on disk in words: "1.4 GB", "312 MB", "18 KB". */
export const sizeWords = (bytes: number): string => {
  if (bytes >= 1e9) {
    return `${(bytes / 1e9).toFixed(1)} GB`;
  }
  if (bytes >= 1e6) {
    return `${Math.round(bytes / 1e6)} MB`;
  }
  return `${Math.max(1, Math.round(bytes / 1e3))} KB`;
};
