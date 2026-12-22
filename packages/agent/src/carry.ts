/**
 * A carry: work that is nowhere else, saved before the checkout holding it
 * is deleted because a person chose to let it go: a workspace's clone
 * archived with `discard` (workspace.ts `discardWorkspace`, git on this host
 * once its boundary is closed), or the folder a deleted session left behind
 * (worktree-held.ts `carryWorktree`). Each is a folder in
 * `~/.cawco/carries` (core paths `workspaceCarriesDir`), named by the
 * workspace or session id and the time, holding, each only when there is
 * something to put there:
 * - `commits.bundle`: the commits the checkout alone had, with its refs
 *   (`git fetch`);
 * - `commits/`: those on HEAD as a patch series (`git am`);
 * - `uncommitted.patch`: every changed, deleted and untracked file against
 *   HEAD (`git apply`), read through a copy of the index so the checkout's
 *   own is untouched;
 * - `stashes/<n>.patch`: each stash entry with its untracked files (a
 *   clone's; a worktree shares its repository's stash, which outlives it);
 * - `excluded/`: a checkout's files kept out of git only by its own excludes
 *   (core harness.ts `WorkspaceHolding` `excluded`), each at its path in it,
 *   copied as they are ({@link copyStrays});
 * - `ignored/`: the files git ignores that a session wrote in its own
 *   folder, each at its path in it, copied the same way;
 * - `head` and `branch`: the commit and branch it was on;
 * - `README.md`: what it is and how to take each part back.
 *
 * Files a tracked `.gitignore` covers in a clone are no part of one: they go
 * with it.
 *
 * A workspace whose folder is no git clone any more (its clone deleted by
 * hand) has no git to read: archived with `discard`, its own entries are
 * copied into its carry as they are, on this host ({@link copyStrays}),
 * beside the README.
 */

import { constants } from "node:fs";
import {
  copyFile,
  lstat,
  readdir,
  readFile,
  readlink,
  stat,
} from "node:fs/promises";
import { dirname, join } from "node:path";
import { unlessGone } from "@cawco/core/absent";
import { makeFolder } from "@cawco/core/folders";
import { workspaceCarriesDir } from "@cawco/core/paths/workspace";
import { SAFE_GIT_SHELL } from "@cawco/core/safe-git";
import { shellQuote } from "@cawco/core/shell-quote";
import { carryWords, type FolderCopy } from "@cawco/core/words/carry";

/** What a checkout holds that is nowhere else. */
export interface CarryHeld {
  ahead: number;
  dirty: number;
  stashes: number;
}

/**
 * Which commits a checkout takes with it when it goes. A clone takes its
 * local branches too; a worktree leaves them in its repository, so only
 * what HEAD has past every branch and remote is lost.
 */
export type CarryCheckout = "clone" | "worktree";

/**
 * What a carry was saved from: a checkout; a workspace's folder that is no
 * git clone any more (stand-ins.ts `noRepositoryAt`), whose own entries are
 * copied as they are ({@link copyStrays}); or a folder workspace's view or
 * copy of its folder (layer.ts), whose change set is copied
 * (workspace.ts `carryChanged`) and whose folder is left as it was.
 */
export type CarrySource =
  | CarryCheckout
  | "folder"
  | (FolderCopy & { /** The workspace's id. */ id: string });

/**
 * Copies `entries` (paths in the folder `from`: one that is no git clone, or
 * a clone's excluded files, which git does not carry) into the new carry
 * folder `folder`, each at the path it had there, on this host: no git and
 * no boundary run in a folder that is no clone. A dir is walked
 * and a regular file copied; anything else (a link, a socket) is not, being
 * no file of the carry's own ({@link ownFilesOnly}), and is answered by its
 * path and what it is, for the README. An entry gone since it was listed
 * (ENOENT as it is read or copied) is not carried and is no error: nothing
 * of anyone's is there to lose. Any other error fails the copy.
 */
export const copyStrays = async (
  from: string,
  entries: readonly string[],
  folder: string
): Promise<string[]> => {
  const left: string[] = [];
  const copy = async (entry: string): Promise<void> => {
    const source = join(from, entry);
    const target = join(folder, entry);
    const found = await lstat(source).catch(unlessGone(undefined));
    if (!found) {
      return;
    }
    if (found.isDirectory()) {
      const names = await readdir(source).catch(unlessGone(undefined));
      if (!names) {
        return;
      }
      await makeFolder(target, { mode: 0o700 });
      for (const name of names) {
        await copy(join(entry, name));
      }
    } else if (found.isFile()) {
      await makeFolder(dirname(target), { mode: 0o700 });
      await copyFile(source, target, constants.COPYFILE_EXCL).catch(
        unlessGone(undefined)
      );
    } else if (found.isSymbolicLink()) {
      const to = await readlink(source).catch(unlessGone(undefined));
      if (to !== undefined) {
        left.push(`${entry}: a link to ${to}`);
      }
    } else {
      left.push(`${entry}: neither a file nor a folder`);
    }
  };
  // The whole path: `folder` may be a part of a carry not yet made (a folder
  // workspace's `<carry>/changes`, workspace.ts `carryChanged`). Made one
  // level at a time, every folder workspace's carry failed on 2026-10-29
  // with ENOENT, and its workspace was tried again every minute.
  await makeFolder(folder, { mode: 0o700 });
  for (const entry of entries) {
    await copy(entry);
  }
  return left;
};

/** The rev-list arguments naming the commits a checkout alone has. */
export const LOST_COMMITS: Record<CarryCheckout, string> = {
  clone: "HEAD --branches --not --remotes",
  worktree: "HEAD --not --remotes --branches",
};

/** A new carry's folder for the workspace or session `id`. */
export const carryFolder = (id: string): string =>
  join(
    workspaceCarriesDir(),
    `${id}-${new Date().toISOString().replaceAll(":", "")}`
  );

/**
 * The shell steps (after {@link SAFE_GIT_SHELL}, in the checkout) that
 * write a carry into the folder `folder` names, a shell word; `skip`,
 * paths `git status` passes over, are left out of the uncommitted diff.
 */
export const carrySteps = (
  folder: string,
  held: CarryHeld,
  skip: readonly string[],
  checkout: CarryCheckout
): string => {
  const excluded = skip
    .map((path) => shellQuote(`:(exclude,literal)${path}`))
    .join(" ");
  const steps = [
    "set -e",
    `d=${folder}`,
    'mkdir -m 700 "$d"',
    'git rev-parse HEAD > "$d"/head',
    'git symbolic-ref -q --short HEAD > "$d"/branch || true',
  ];
  if (held.ahead > 0) {
    steps.push(
      `git bundle create --quiet "$d"/commits.bundle ${LOST_COMMITS[checkout]}`,
      `git format-patch --quiet --binary -o "$d"/commits HEAD --not --remotes${checkout === "worktree" ? " --branches" : ""}`
    );
  }
  if (held.dirty > 0) {
    steps.push(
      'cp "$(git rev-parse --git-path index)" "$d"/index',
      `GIT_INDEX_FILE="$d"/index git add -A -- . ${excluded}`,
      'GIT_INDEX_FILE="$d"/index git diff --cached --binary HEAD > "$d"/uncommitted.patch',
      'rm "$d"/index'
    );
  }
  if (held.stashes > 0) {
    steps.push(
      'mkdir -m 700 "$d"/stashes',
      'n=0; while git rev-parse -q --verify "stash@{$n}" > /dev/null; do git stash show --include-untracked -p --binary "stash@{$n}" > "$d"/stashes/$n.patch; n=$((n + 1)); done'
    );
  }
  return steps.join("\n");
};

/** A carry's folder: every entry in it a folder or a regular file of one link, else it is not the carry's own. */
export const ownFilesOnly = async (dir: string): Promise<void> => {
  const info = await lstat(dir);
  if (!info.isDirectory()) {
    throw new Error(`${dir} is not a folder of the carry's own`);
  }
  for (const entry of await readdir(dir)) {
    const path = join(dir, entry);
    const one = await lstat(path);
    if (one.isDirectory()) {
      await ownFilesOnly(path);
    } else if (!one.isFile() || one.nlink !== 1) {
      throw new Error(`${path} is not a file of the carry's own`);
    }
  }
};

/** A file the carry's git wrote, trimmed; empty when it wrote none. */
const carried = (dir: string, name: string): Promise<string> =>
  readFile(join(dir, name), "utf8").then(
    (text) => text.trim(),
    () => ""
  );

/** The README of the carry in `folder`: what it holds and how each part is taken back. */
export const carryReadme = async ({
  title,
  checkout,
  path,
  words,
  folder,
  left = [],
}: {
  /** "Workspace <id>, saved before it was archived". */
  title: string;
  checkout: CarrySource;
  path: string;
  words: string;
  folder: string;
  /** A folder's entries not copied ({@link copyStrays}). */
  left?: readonly string[];
}): Promise<string> => {
  if (typeof checkout === "object") {
    return [
      `# ${title}`,
      "",
      carryWords.folderReadme(
        checkout.id,
        checkout,
        words,
        new Date().toISOString()
      ),
      ...(left.length > 0
        ? ["", "Not copied:", ...left.map((one) => `- ${one}`)]
        : []),
      "",
    ].join("\n");
  }
  if (checkout === "folder") {
    return [
      `# ${title}`,
      "",
      `Its folder ${path}, which was no git clone any more, held ${words} when a person let it go, on ${new Date().toISOString()}. Each of them is in this folder at the path it had there; the folder is gone.`,
      ...(left.length > 0
        ? ["", "Not copied:", ...left.map((one) => `- ${one}`)]
        : []),
      "",
    ].join("\n");
  }
  const [head, branch] = await Promise.all([
    carried(folder, "head"),
    carried(folder, "branch"),
  ]);
  const has = (name: string): Promise<boolean> =>
    stat(join(folder, name)).then(
      () => true,
      () => false
    );
  const [bundle, commits, uncommitted, stashes, excluded, ignored] =
    await Promise.all(
      [
        "commits.bundle",
        "commits",
        "uncommitted.patch",
        "stashes",
        "excluded",
        "ignored",
      ].map(has)
    );
  return [
    `# ${title}`,
    "",
    `Its ${checkout} ${path} held ${words} when it went, on ${new Date().toISOString()}, on ${branch || "no branch"} at ${head || "an unread commit"}. This folder is that work; the ${checkout} is gone.`,
    "",
    bundle &&
      `- \`commits.bundle\`: the commits only the ${checkout} had (\`${LOST_COMMITS[checkout]}\`). In a clone of the repository: \`git fetch ${folder}/commits.bundle 'HEAD:refs/heads/carry'\`.`,
    commits &&
      `- \`commits/\`: the commits on HEAD among them, as patches: \`git am ${folder}/commits/*.patch\`.`,
    uncommitted &&
      `- \`uncommitted.patch\`: every changed, deleted and untracked file against ${head || "HEAD"}: \`git apply ${folder}/uncommitted.patch\` at that commit.`,
    stashes &&
      "- `stashes/<n>.patch`: stash entry n, untracked files included: `git apply`.",
    excluded &&
      `- \`excluded/\`: the files the ${checkout}'s own excludes kept out of git, each at its path in it: \`cp -a ${folder}/excluded/. <a clone>\`.`,
    ignored &&
      `- \`ignored/\`: the files git ignores that its session wrote, each at its path in it: \`cp -a ${folder}/ignored/. <a checkout>\`.`,
    ...(left.length > 0
      ? ["", "Not copied:", ...left.map((one) => `- ${one}`)]
      : []),
    "",
  ]
    .filter((line): line is string => line !== false)
    .join("\n");
};
