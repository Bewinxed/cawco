/** What is said where a workspace's commits change the config that a harness reads outside any boundary (agent own-config.ts). */
import { everyName } from "../path-words";

/** What commits change that no workspace's may, and what they are held against. */
const changed = (paths: readonly string[], branch: string) =>
  `its commits change ${everyName(paths)} from what ${branch} holds: config that a coding agent loads outside any boundary, which no workspace's commit changes`;

export const ownConfigWords = {
  /** A commit that goes nowhere for it. */
  refused: (paths: readonly string[]) =>
    `${changed(paths, "origin's default branch")}. Put each back as the default branch has it in a new commit (\`git update-index --cacheinfo\` to its blob there, or \`git rm --cached\` one it doesn't have), then try again`,
  /** A call to GitHub's API that would put such a commit on a branch of `repo` (agent github-judge.ts). */
  refusedCall: (call: string, repo: string, paths: readonly string[]) =>
    `cawco: ${call} was not sent to GitHub: ${changed(paths, `the default branch of ${repo}`)}. Leave each out of the call, or, where a commit already has it, put it back as that branch has it in a new commit; then try again. A change to that config is the person's to make`,
  /** Such a call whose commits can't be told. */
  unknownCall: (call: string, why: string) =>
    `cawco: ${call} was not sent to GitHub, as this machine can't tell whether its commits change config that a coding agent loads outside any boundary: ${why}. Try again, or make the change as a commit in this clone and \`git push\` it`,
  /** The session of a workspace cut again at such a commit. */
  putBack: (paths: readonly string[]) =>
    `Your commits change ${everyName(paths)}: config that your coding agent loads outside any boundary, which no workspace's commit changes. So your files there are as origin's default branch has them. Your branch and its commits are as you left them, and the difference is staged. Commit it before you hand in: a branch that keeps the change is refused.`,
  /** A machine that can't tell. */
  unknown:
    "this machine has no copy of origin's default branch, so it can't tell whether its commits change config that a coding agent loads outside any boundary",
};
