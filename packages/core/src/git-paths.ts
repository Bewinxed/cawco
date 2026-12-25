/**
 * How git is asked for one of its own folders. A folder's name may end in a
 * line break or a blank, and so may git's answer: read with its end trimmed,
 * it names the folder beside it. So `git rev-parse` is asked for the path and
 * then for a word of its own, and the path is all that stands before that word
 * ({@link gitPathOf}), however the answer's end is treated on its way.
 */

/** Asked after a path: `true` or `false`, on a line of its own. */
const THEN = "--is-inside-work-tree";

/** Asks for the top of the checkout git runs in. */
export const TOP_ASKED = ["rev-parse", "--show-toplevel", THEN] as const;

/** Asks for the git directory a checkout shares with its linked worktrees. */
export const COMMON_ASKED = [
  "rev-parse",
  "--path-format=absolute",
  "--git-common-dir",
  THEN,
] as const;

/** Asks for the git directory of the checkout git runs in. */
export const GIT_DIR_ASKED = [
  "rev-parse",
  "--path-format=absolute",
  "--git-dir",
  THEN,
] as const;

/** The path in what git said to {@link TOP_ASKED}, {@link COMMON_ASKED} or {@link GIT_DIR_ASKED}; empty when it said none. */
export const gitPathOf = (said: string): string => {
  const ended = said.trimEnd();
  return ended.slice(0, Math.max(ended.lastIndexOf("\n"), 0));
};
