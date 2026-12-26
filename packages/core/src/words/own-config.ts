/** What is said where a workspace's commits change the config that a harness reads outside any boundary (agent own-config.ts). */
import { everyName } from "../path-words";

export const ownConfigWords = {
  /** A commit that goes nowhere for it. */
  refused: (paths: readonly string[]) =>
    `its commits change ${everyName(paths)} from what origin's default branch holds: config that a coding agent loads outside any boundary, which no workspace's commit changes. Put each back as the default branch has it in a new commit (\`git update-index --cacheinfo\` to its blob there, or \`git rm --cached\` one it doesn't have), then try again`,
  /** The session of a workspace cut again at such a commit. */
  putBack: (paths: readonly string[]) =>
    `Your commits change ${everyName(paths)}: config that your coding agent loads outside any boundary, which no workspace's commit changes. So your files there are as origin's default branch has them. Your branch and its commits are as you left them, and the difference is staged. Commit it before you hand in: a branch that keeps the change is refused.`,
  /** A machine that can't tell. */
  unknown:
    "this machine has no copy of origin's default branch, so it can't tell whether its commits change config that a coding agent loads outside any boundary",
};
