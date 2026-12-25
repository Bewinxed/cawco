/**
 * The diff a landing put on origin, read in the checkout its workspace was
 * cut from: what finished work's report draws in place (linked.ts).
 */
import type { CommandResult } from "@cawco/core/commands/controls";
import type { MachinePath } from "@cawco/core/machine-path";
import { SAFE_GIT_SHELL } from "@cawco/core/safe-git";
import { shellQuote } from "@cawco/core/shell-quote";
import { linkedWords } from "@cawco/core/words/linked";

/** Runs a command in a folder of a machine; rejects with why it could not. */
export type RunOn = (
  machineId: string,
  cwd: string,
  cmd: string,
  timeoutMs?: number
) => Promise<CommandResult>;

/** A fetch of origin's branches and two diffs; past this the machine is not going to answer. */
const DIFF_READ_MS = 60_000;
/** The line between {@link readDiff}'s file list and its patch. */
const PATCH_MARK = "cawco-patch";
/** A `git diff --numstat` line: lines added, lines removed (`-` each for a binary file), the path. */
const NUMSTAT = /^(-|\d+)\t(-|\d+)\t(.+)$/u;

/** Where a landing went, as its work item's row has it. */
export interface LandingAt {
  /** The workspace's base branch: what `onto` is on, or what a pushed branch left. */
  base: string;
  /** The branch it was pushed to, for a push to a branch of its own; undefined for one on the base. */
  branch?: string;
  machineId: string;
  /** The base commit it was rebased onto (work_items.landed_onto); null for a push to a branch. */
  onto: string | null;
  /** The checkout its workspace was cut from (workspaces.repo_root): its origin is where the landing went. */
  root: MachinePath;
  sha: string;
}

/** One file a landing changed: its lines added and removed, null each for a binary file. */
export interface LandedFile {
  added: number | null;
  path: string;
  removed: number | null;
}

/** The diff a landing put on origin ({@link landedDiff}). */
export interface LandedDiff {
  /** Every file it changed, in git's order. */
  files: LandedFile[];
  /** The patch, its first `limit` bytes; longer than `limit` when there was more. */
  patch: string;
  /** What was diffed: `from..sha`. */
  range: string;
}

/** A `git diff --numstat` line as a file's change; undefined for a line that names no file. */
export const numstatOf = (line: string): LandedFile | undefined => {
  const [, added, removed, path] = NUMSTAT.exec(line) ?? [];
  return path === undefined
    ? undefined
    : {
        added: added === "-" ? null : Number(added),
        path,
        removed: removed === "-" ? null : Number(removed),
      };
};

/** The remote-tracking ref of origin's branch `ref`, and the refspec that fetches it there: nothing the person works on moves. */
export const originRef = (ref: string): { at: string; spec: string } => ({
  at: shellQuote(`refs/remotes/origin/${ref}`),
  spec: shellQuote(`+refs/heads/${ref}:refs/remotes/origin/${ref}`),
});

/** What a command that failed said last, or its exit code. */
export const lastSaid = (ran: CommandResult): string =>
  (ran.stderr || ran.stdout).trim().split("\n").at(-1) ||
  linkedWords.gitExited(ran.exitCode);

/**
 * The read of a landing in its checkout, run at its top: the commit the
 * diff starts from, each file's `--numstat` line, {@link PATCH_MARK}, then
 * the patch's first `limit + 1` bytes. The landed commit is fetched from
 * origin when the checkout lacks it. A push to a branch is diffed from
 * where it left the base (`merge-base`).
 */
const readDiff = (at: LandingAt, limit: number): string => {
  const base = originRef(at.base);
  const specs = [base, ...(at.branch ? [originRef(at.branch)] : [])]
    .map((ref) => ref.spec)
    .join(" ");
  const from = at.onto
    ? shellQuote(at.onto)
    : `"$(git merge-base ${base.at} "$s")"`;
  // A branch's diff starts where it left the base, so the base is fetched too.
  const baseMissing = at.onto
    ? ""
    : ` || ! git rev-parse -q --verify ${base.at} >/dev/null`;
  return `${SAFE_GIT_SHELL}s=${shellQuote(at.sha)}
if ! git cat-file -e "$s^{commit}" 2>/dev/null${baseMissing}; then git fetch --quiet --no-tags origin ${specs} || exit 4; fi
git cat-file -e "$s^{commit}" 2>/dev/null || { echo ${shellQuote(linkedWords.notOnOrigin(at.sha))} >&2; exit 5; }
f=${from}
[ -n "$f" ] || { echo ${shellQuote(linkedWords.noSharedHistory(at.sha, at.base))} >&2; exit 6; }
printf '%s\\n' "$f"
git diff --numstat -M "$f" "$s" -- || exit 7
echo ${PATCH_MARK}
git diff --no-color --no-ext-diff --no-textconv -M "$f" "$s" -- | head -c ${limit + 1}`;
};

/**
 * The diff a landing put on origin: `onto..sha` for a landing on its base,
 * from where a pushed branch left the base for one pushed to a branch of
 * its own. Its patch is its first `limit` bytes and one more, so a reader
 * knows when there was more; its file list is whole. Why it could not be
 * read, in git's or the hub's words, when it was not.
 */
export const landedDiff = async (
  deps: { online: (machineId: string) => boolean; run: RunOn },
  at: LandingAt,
  limit: number
): Promise<LandedDiff | { unread: string }> => {
  if (!deps.online(at.machineId)) {
    return { unread: linkedWords.machineAway };
  }
  const read = await deps
    .run(at.machineId, at.root, readDiff(at, limit), DIFF_READ_MS)
    .catch((error: unknown) => ({
      exitCode: -1,
      stdout: "",
      stderr: error instanceof Error ? error.message : String(error),
    }));
  if (read.exitCode !== 0) {
    return { unread: lastSaid(read) };
  }
  const mark = read.stdout.indexOf(`\n${PATCH_MARK}\n`);
  if (mark === -1) {
    return { unread: linkedWords.diffUnsaid };
  }
  const [from = "", ...stats] = read.stdout.slice(0, mark).split("\n");
  return {
    range: `${from}..${at.sha}`,
    patch: read.stdout.slice(mark + PATCH_MARK.length + 2),
    files: stats.flatMap((line) => numstatOf(line) ?? []),
  };
};
