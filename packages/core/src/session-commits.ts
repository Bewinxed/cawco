/**
 * The commits a session's shell made, read from what git prints as it makes
 * one (hub session-commits.ts), as a pull request's opening is read
 * (session-pulls.ts): `[main 1a2b3c4] Its subject`, the branch or `detached
 * HEAD`, `(root-commit)` after a first one.
 */

/** `git … commit` in a shell call, its own options before it; never `git commit-tree` or `commit-graph`. */
const COMMITS =
  /\bgit\s+(?:-[cC]\s+(?:[^\s"']|"[^"]*"|'[^']*')+\s+|--?[\w-]+(?:=\S+)?\s+)*commit(?![\w-])/u;

/** Whether a shell call's command makes a commit. */
export const shellCommits = (command: string): boolean => COMMITS.test(command);

/** A commit told to print nothing (`-q`, `-qm`, `--quiet`), read up to where its command ends. */
const QUIET = /\bcommit\s(?:[^\n;&|]*\s)?(?:-[a-zA-Z]*q[a-zA-Z]*|--quiet)\b/u;
const AMENDS = /\s--amend\b/u;

/**
 * Whether a call's commit prints nothing and adds one: git fails the call
 * when there was nothing to commit, so one that went is a commit.
 */
export const commitsQuietly = (command: string): boolean =>
  QUIET.test(command) && !AMENDS.test(command);

/**
 * Git's line for a commit it made, its subject, and the next line's start:
 * ` Date:` after an amend, which rewrites one and adds none. A commit made
 * for another author says ` Author:` next; then its diffstat, ` 3 files
 * changed, 42 insertions(+), 7 deletions(-)`, either count left out at 0.
 */
const MADE =
  /^\[(?:detached HEAD|[^\s\]]+)(?: \(root-commit\))? ([0-9a-f]{7,64})\] (.*)(?:\n( Date: ))?(?:\n Author: .*)?(?:\n (\d+) files? changed(?:, (\d+) insertions?\(\+\))?(?:, (\d+) deletions?\(-\))?)?/gmu;

/** What a commit changed, as git's diffstat counts it. */
interface CommitStat {
  added: number;
  files: number;
  removed: number;
}

/** A commit git printed: its short name, its subject, and what it changed when git said. */
export interface PrintedCommit {
  sha: string;
  stat: CommitStat | null;
  subject: string;
}

/** The commits git says it made in `printed`, each once. */
export const commitsIn = (printed: string): PrintedCommit[] => {
  const made = new Map<string, PrintedCommit>();
  for (const [
    ,
    sha,
    subject,
    amended,
    files,
    added,
    removed,
  ] of printed.matchAll(MADE)) {
    if (sha && !amended) {
      made.set(sha, {
        sha,
        subject: (subject ?? "").trim(),
        stat: files
          ? {
              files: Number(files),
              added: Number(added ?? 0),
              removed: Number(removed ?? 0),
            }
          : null,
      });
    }
  }
  return [...made.values()];
};

/** The subject a quiet commit's command gives it, its first `-m` message's first line; null when it gives none there. */
const MESSAGE = /\s-[a-zA-Z]*m\s*(?:"((?:[^"\\]|\\.)*)"|'([^']*)')/u;
export const quietSubject = (command: string): string | null => {
  const [, double, single] = MESSAGE.exec(command) ?? [];
  const words = (double ?? single)?.split("\n")[0]?.trim();
  return words || null;
};

/** `git … push` in a shell call, its own options before it. */
const PUSHES =
  /\bgit\s+(?:-[cC]\s+(?:[^\s"']|"[^"]*"|'[^']*')+\s+|--?[\w-]+(?:=\S+)?\s+)*push(?![\w-])/u;

/** Whether a shell call's command pushes. */
export const shellPushes = (command: string): boolean => PUSHES.test(command);

/** Git's line for a ref a push updated: `   1a2b3c4..5d6e7f8  main -> main`, ` * [new branch]      feat -> feat`, a forced `+ …`. */
const PUSHED =
  /^\s*(?:[0-9a-f]{7,64}\.\.\.?[0-9a-f]{7,64}|\* \[new branch\]|\+ [0-9a-f]{7,64}\.\.\.[0-9a-f]{7,64})\s+\S+\s+->\s+(\S+)/gmu;

/** The branches git says a push updated in `printed`, each once. */
export const pushedIn = (printed: string): string[] => [
  ...new Set(
    [...printed.matchAll(PUSHED)].flatMap(([, branch]) =>
      branch ? [branch] : []
    )
  ),
];
