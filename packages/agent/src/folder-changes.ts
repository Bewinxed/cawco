/**
 * What a session's working folder holds that its base does not, for the
 * session's own pane (its Changes): `folderChanges` names the files and
 * their lines added and removed, `folderFileSides` one file's text on
 * either side (core session/controls.ts `CONTROL_FOLDER_CHANGES`,
 * `CONTROL_FOLDER_FILE_SIDES`). Read-only git in the folder, as
 * `gitChanges` runs it (session.ts): in a workspace's clone inside its
 * boundary, whose config and hooks are the workspace's to write; in a
 * person's own folder on the host. The working tree's own text is read off
 * the disk.
 */
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { errnoCode } from "@cawco/core/absent";
import { SAFE_GIT, SAFE_GIT_SHELL } from "@cawco/core/safe-git";
import type {
  FolderChangedFile,
  FolderChanges,
  FolderFileSides,
} from "@cawco/core/session/controls";
import { shellQuote } from "@cawco/core/shell-quote";
import { runHubCommand } from "./hub-command";
import { cloneHolding } from "./workspace-records";

/** git's own exit code for "not a git repository". */
const GIT_NOT_A_REPO = 128;
/** The exit code a command stopped for going quiet ends with (hub-command.ts). */
const COMMAND_TIMED_OUT = 124;
/** git's empty tree: the base of a branch with no commit yet. */
const EMPTY_TREE = "4b825dc642cb6eb9a060e54bf8d69288fbee4904";
/**
 * How far into a file git looks for a NUL to call it binary
 * (`buffer_is_binary`, xdiff-interface.c: FIRST_FEW_BYTES).
 */
// @limit external: git reads a file as binary by a NUL in its first 8000 bytes (git xdiff-interface.c, FIRST_FEW_BYTES)
const BINARY_PROBE = 8000;

/** A git command run in `dir`, as `gitChanges` runs one. */
async function gitIn(dir: string) {
  const workspace = await cloneHolding(dir);
  return (args: string) =>
    workspace
      ? runHubCommand(dir, `${SAFE_GIT_SHELL}git ${args}`, undefined, workspace)
      : runHubCommand(dir, `${SAFE_GIT} ${args}`, undefined);
}

const unread = (exitCode: number): FolderChanges => ({
  repo: "unread",
  exitCode,
  ...(exitCode === COMMAND_TIMED_OUT ? { quiet: true as const } : {}),
});

/** NUL-ended fields, the last empty one dropped. */
const fields = (out: string): string[] => {
  const all = out.split("\0");
  return all.at(-1) === "" ? all.slice(0, -1) : all;
};

const isBinary = (bytes: Buffer): boolean =>
  bytes.subarray(0, BINARY_PROBE).includes(0);

/** A working-tree file's bytes; null where there is none. */
async function bytesAt(path: string): Promise<Buffer | null> {
  try {
    return await readFile(path);
  } catch (error) {
    if (errnoCode(error) === "ENOENT" || errnoCode(error) === "EISDIR") {
      return null;
    }
    throw error;
  }
}

/** The lines a text has, as git counts them: a last line with no newline counts too. */
const linesOf = (text: string): number =>
  text.length === 0
    ? 0
    : text.split("\n").length - (text.endsWith("\n") ? 1 : 0);

type Git = Awaited<ReturnType<typeof gitIn>>;
interface Status {
  from?: string;
  status: FolderChangedFile["status"];
}

/** One status letter of `--name-status` as the pane names it. */
const STATUS: Record<string, FolderChangedFile["status"]> = {
  A: "added",
  D: "deleted",
};

/**
 * Where the folder's branch will land, and where it left that: the merge
 * base with the remote's default branch, else with HEAD's upstream; a branch
 * standing on neither, or with no commit yet, is read against HEAD (or the
 * empty tree) alone.
 */
async function baseOf(
  git: Git,
  branch: string | null
): Promise<{ base: string; against: string | null }> {
  const head = await git("rev-parse --verify --quiet HEAD");
  if (head.exitCode !== 0) {
    return { base: EMPTY_TREE, against: null };
  }
  for (const ref of ["origin/HEAD", "@{upstream}"]) {
    const named = await git(
      `rev-parse --abbrev-ref --symbolic-full-name ${shellQuote(ref)}`
    );
    const name = named.stdout.trim();
    if (named.exitCode !== 0 || !name || name === branch) {
      continue;
    }
    const merged = await git(`merge-base HEAD ${shellQuote(name)}`);
    if (merged.exitCode === 0 && merged.stdout.trim()) {
      return { base: merged.stdout.trim(), against: name };
    }
  }
  return { base: head.stdout.trim(), against: null };
}

/** Each path's status and its path at the base, from `diff --name-status -z -M`. */
function statusesOf(out: string): Map<string, Status> {
  const status = new Map<string, Status>();
  const named = fields(out);
  let at = 0;
  while (at < named.length) {
    const code = named[at] ?? "";
    if (code.startsWith("R") || code.startsWith("C")) {
      const to = named[at + 2] ?? "";
      status.set(
        to,
        code.startsWith("R")
          ? { status: "renamed", from: named[at + 1] ?? "" }
          : { status: "added" }
      );
      at += 3;
    } else {
      status.set(named[at + 1] ?? "", { status: STATUS[code] ?? "modified" });
      at += 2;
    }
  }
  return status;
}

const countOf = (field: string): number | null =>
  field === "-" ? null : Number(field);

/** The tracked files `diff --numstat -z -M` counts, each with its status. */
function trackedOf(
  out: string,
  status: Map<string, Status>
): FolderChangedFile[] {
  const files: FolderChangedFile[] = [];
  const counted = fields(out);
  let at = 0;
  while (at < counted.length) {
    const [added = "-", removed = "-", inline = ""] = (counted[at] ?? "").split(
      "\t"
    );
    // A rename's two paths follow its counts, each NUL-ended.
    const path = inline === "" ? (counted[at + 2] ?? "") : inline;
    at += inline === "" ? 3 : 1;
    const known = status.get(path) ?? { status: "modified" as const };
    files.push({
      path,
      status: known.status,
      ...(known.from ? { from: known.from } : {}),
      added: countOf(added),
      removed: countOf(removed),
    });
  }
  return files;
}

/** The untracked files, each added whole: its lines counted off the disk. */
async function untrackedOf(
  root: string,
  out: string
): Promise<FolderChangedFile[]> {
  const files: FolderChangedFile[] = [];
  for (const path of fields(out)) {
    const bytes = await bytesAt(join(root, path));
    const text = bytes && !isBinary(bytes) ? bytes.toString("utf8") : null;
    files.push({
      path,
      status: "added",
      added: text === null ? null : linesOf(text),
      removed: text === null ? null : 0,
    });
  }
  return files;
}

/** `CONTROL_FOLDER_CHANGES`: the files folder `dir` changed against its base. */
export async function folderChanges(dir: string): Promise<FolderChanges> {
  const git = await gitIn(dir);
  const top = await git("rev-parse --show-toplevel");
  if (top.exitCode === GIT_NOT_A_REPO) {
    return { repo: false };
  }
  if (top.exitCode !== 0) {
    return unread(top.exitCode);
  }
  const named = await git("symbolic-ref --quiet --short HEAD");
  const branch = named.exitCode === 0 ? named.stdout.trim() || null : null;
  const { base, against } = await baseOf(git, branch);
  const numstat = await git(`diff --numstat -z -M ${shellQuote(base)} --`);
  const names = await git(`diff --name-status -z -M ${shellQuote(base)} --`);
  const untracked = await git(
    "ls-files --others --exclude-standard -z --full-name"
  );
  const failed = [numstat, names, untracked].find((run) => run.exitCode !== 0);
  if (failed) {
    return unread(failed.exitCode);
  }
  const files = [
    ...trackedOf(numstat.stdout, statusesOf(names.stdout)),
    ...(await untrackedOf(top.stdout.trim(), untracked.stdout)),
  ].sort((a, b) => a.path.localeCompare(b.path));
  return { repo: true, base, against, branch, files };
}

/** `CONTROL_FOLDER_FILE_SIDES`: file `path`'s text at `base` (as `from` where it was renamed) and in the working tree. */
export async function folderFileSides(
  dir: string,
  base: string,
  path: string,
  from: string | null
): Promise<FolderFileSides> {
  const git = await gitIn(dir);
  const top = await git("rev-parse --show-toplevel");
  if (top.exitCode !== 0) {
    throw new Error(`git rev-parse --show-toplevel exited ${top.exitCode}`);
  }
  const root = top.stdout.trim();
  const shown = await git(`show ${shellQuote(`${base}:${from ?? path}`)}`);
  const before = shown.exitCode === 0 ? shown.stdout : "";
  const after = await bytesAt(join(root, path));
  if (after && isBinary(after)) {
    return { binary: true };
  }
  if (before.includes("\0")) {
    return { binary: true };
  }
  return { binary: false, before, after: after?.toString("utf8") ?? "" };
}
