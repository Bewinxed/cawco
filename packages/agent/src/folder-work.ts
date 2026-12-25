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

/** What starts a commit's line in the log below: no path starts with it. */
const COMMIT_LINE = "\u0001";
/** git's paths as they are written, whatever their letters. */
const PLAIN_PATHS = ["-c", "core.quotePath=off"] as const;

const linesOf = (out: string): string[] => out.split("\n").filter(Boolean);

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
          ...PLAIN_PATHS,
          "log",
          // A commit the base carries by another id is landed.
          "--cherry-pick",
          "--right-only",
          "--no-merges",
          "--no-renames",
          "--name-only",
          `--format=${COMMIT_LINE}%cI`,
          `${against}...HEAD`,
          "--",
          ...only,
        ]),
    git([
      ...PLAIN_PATHS,
      "diff",
      "--name-only",
      "--no-renames",
      "--no-ext-diff",
      "--no-relative",
      "HEAD",
      "--",
      ...only,
    ]),
    git([
      ...PLAIN_PATHS,
      "ls-files",
      "--others",
      "--exclude-standard",
      "--full-name",
      "--",
      ...(only.length > 0 ? only : [":/"]),
    ]),
    // As it is written: a workspace's git rewrites the address it fetches from.
    git(["config", "--get", "remote.origin.url"]).catch(() => ""),
  ]);
  const commits: FolderWork["commits"] = [];
  for (const line of linesOf(log)) {
    if (line.startsWith(COMMIT_LINE)) {
      commits.push({ at: line.slice(COMMIT_LINE.length), files: [] });
    } else {
      commits.at(-1)?.files.push(line);
    }
  }
  const dirty = [...linesOf(tracked), ...linesOf(untracked), ...mocks];
  return {
    commits,
    dirty: { at: await writtenAt(root, dirty), files: dirty },
    origin: origin.trim() || null,
  };
}
