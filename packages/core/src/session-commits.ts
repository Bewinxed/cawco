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

/** Git's line for a commit it made, and the next line's start: ` Date:` after an amend, which rewrites one and adds none. */
const MADE =
  /^\[(?:detached HEAD|[^\s\]]+)(?: \(root-commit\))? ([0-9a-f]{7,64})\] .*(?:\n( Date: ))?/gmu;

/** The commits git says it made in `printed`, by short name, each once. */
export const commitsIn = (printed: string): string[] => [
  ...new Set(
    [...printed.matchAll(MADE)].flatMap(([, sha, amended]) =>
      sha && !amended ? [sha] : []
    )
  ),
];
