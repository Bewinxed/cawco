/**
 * What a repository's folder holds that its base branch does not, by file
 * (core session/controls.ts `FolderWork`): read of a live folder for the
 * files a session asks about (folder-changes.ts `folderWork`), and of a
 * clone held after its work ended, whole, as its boundary closes
 * (workspace.ts `holding`). One reading, whichever git runs it.
 */
import { lstat } from "node:fs/promises";
import { join } from "node:path";
import type { FolderWork } from "@cawco/core/folder-work";

/** git in the folder: its stdout for an argv; throws where git fails. */
type Git = (args: readonly string[]) => Promise<string>;

/** What starts a commit in the log below: no path starts with it. */
const COMMIT = "\u0001";

/** What git ends with a NUL each (`-z`): a path is written so as it is, a line break in it among the rest. */
const fields = (out: string): string[] => out.split("\0").filter(Boolean);

/** Each commit of {@link COMMIT}'s log with its files: a line break comes before a commit's first. */
const commitsOf = (log: string): FolderWork["commits"] =>
  log
    .split(COMMIT)
    .slice(1)
    .map((one) => {
      const [at = "", first = "", ...rest] = one.split("\0");
      return {
        at,
        files: [first.replace(FIRST_BREAK, ""), ...rest].filter(Boolean),
      };
    });
const FIRST_BREAK = /^\n/u;

/** When the newest of `files` under `root` was written; null where none is there. */
async function writtenAt(
  root: string,
  files: readonly string[]
): Promise<string | null> {
  const times = await Promise.all(
    files.map((file) =>
      lstat(join(root, file)).then(
        (found) => found.mtimeMs,
        // Deleted here: its change has no time of its own.
        () => 0
      )
    )
  );
  const newest = Math.max(0, ...times);
  return newest > 0 ? new Date(newest).toISOString() : null;
}

/**
 * The work of the repository at `root`, `files` of it alone where named.
 * `mocks`: the mock files it changed, which git ignores (ui-mocks.ts
 * `uiMocksChanged`): no commit of the code has them, so each is uncommitted
 * until its landing.
 * `against`: the branch it will land on, as its clone holds it
 * (`origin/main`); null where it stands on none, so none of its commits can
 * be told from it and only what is uncommitted is read.
 */
export async function folderWorkOf(
  git: Git,
  {
    against,
    files = [],
    mocks = [],
    root,
  }: {
    against: string | null;
    files?: readonly string[];
    mocks?: readonly string[];
    root: string;
  }
): Promise<FolderWork> {
  const only = files.map((file) => `:(top,literal)${file}`);
  const [log, tracked, untracked, origin] = await Promise.all([
    against === null
      ? ""
      : git([
          "log",
          "-z",
          // A commit the base carries by another id is landed.
          "--cherry-pick",
          "--right-only",
          "--no-merges",
          "--no-renames",
          "--name-only",
          `--format=${COMMIT}%cI`,
          `${against}...HEAD`,
          "--",
          ...only,
        ]),
    git([
      "diff",
      "--name-only",
      "-z",
      "--no-renames",
      "--no-ext-diff",
      "--no-relative",
      "HEAD",
      "--",
      ...only,
    ]),
    git([
      "ls-files",
      "-z",
      "--others",
      "--exclude-standard",
      "--full-name",
      "--",
      ...(only.length > 0 ? only : [":/"]),
    ]),
    // As it is written: a workspace's git rewrites the address it fetches from.
    git(["config", "--get", "remote.origin.url"]).catch(() => ""),
  ]);
  const dirty = [...fields(tracked), ...fields(untracked), ...mocks];
  return {
    commits: commitsOf(log),
    dirty: { at: await writtenAt(root, dirty), files: dirty },
    origin: origin.trim() || null,
  };
}
