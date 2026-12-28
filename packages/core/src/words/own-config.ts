/** What is said where a workspace's commits change the config that a harness reads outside any boundary (agent own-config.ts). */
import { everyName } from "../path-words";

/** What commits change that no workspace's may, and what they are held against. */
const changed = (paths: readonly string[], branch: string) =>
  `its commits change ${everyName(paths)} from what ${branch} holds: config that a coding agent loads outside any boundary, which no workspace's commit changes`;

export const ownConfigWords = {
  /** A commit that goes nowhere for it. */
  refused: (paths: readonly string[]) =>
    `${changed(paths, "origin's default branch")}. Put each back as the default branch has it in a new commit (\`git update-index --cacheinfo\` to its blob there, or \`git rm --cached\` one it doesn't have), then try again`,
  /** Why a call to a forge that would put such a commit on a branch of `repo` does not go ({@link forgeCallWords}). */
  refusedAt: (repo: string, paths: readonly string[]) =>
    `${changed(paths, `the default branch of ${repo}`)}. Leave each out of the call, or, where a commit already has it, put it back as that branch has it in a new commit; then try again. A change to that config is the person's to make`,
  /** The session of a workspace cut again at such a commit. */
  putBack: (paths: readonly string[]) =>
    `Your commits change ${everyName(paths)}: config that your coding agent loads outside any boundary, which no workspace's commit changes. So your files there are as origin's default branch has them. Your branch and its commits are as you left them, and the difference is staged. Commit it before you hand in: a branch that keeps the change is refused.`,
  /** A move in a workspace whose origin only a session named, to a commit that has other config or instruction files. */
  unlaid: (paths: readonly string[]) =>
    `it brings other config or instructions that a coding agent loads: ${everyName(paths)}. This workspace was cut from a repository that a session made or cloned, so CawCo lays none of them`,
  /** The session of a workspace whose origin only a session named. */
  withheld: (paths: readonly string[]) =>
    `This workspace was cut from a repository that a session made or cloned, so the config and instructions in it that a coding agent loads are not among your files: ${everyName(paths)}. Git knows, shows no change there, and your commits keep each as it is. To read one, use \`git show HEAD:<path>\`.`,
  /** A session started in a folder that another session made, of the config and instructions there. */
  othersFolder:
    "Another session made the folder you work in, so the config and instructions there that a coding agent loads (settings, hooks, skills, agents, commands, servers, CLAUDE.md, AGENTS.md) were not loaded. You can still read the files.",
  /** The start there of a session on `harness`, which can't leave that config out. */
  othersFolderRefused: (harness: string) =>
    `${harness} can't start in this folder: another session made it, and ${harness} always loads the config that is there. Start it on Claude Code, Codex or pi, or start a delegate on this folder. Nothing was started.`,
  /** A machine that can't tell. */
  unknown:
    "this machine has no copy of origin's default branch, so it can't tell whether its commits change config that a coding agent loads outside any boundary",
};

/** The way on for a commit whose call did not go. */
const PUSH_IT = "make the change as a commit in the clone and `git push` it";

/** What is said of a call to a forge that did not go, by its API or by a connection's tool: `call` names it (agent forge-judge.ts, hub connection-judge.ts). */
export const forgeCallWords = {
  /** A pull request that would merge by itself later, and isn't known to be a branch of the repository itself: `now`, the call that merges it at once. */
  mergesLater: (now: string) =>
    `only a branch of the repository itself can be left to merge later. A pull request from another repository can still be changed there until it merges, and no one judges that. Merge it now instead, with ${now}: that merges the commit that is judged`,
  /** The machine that judges it runs a CawCo from before it could. */
  olderMachine: (machine: string) =>
    `the commits it makes are judged on this session's machine, and CawCo on ${machine} is too old to. Update it there, or ${PUSH_IT}`,
  /** A merge at once, on a server that takes no commit to hold it to, of a pull request that isn't known to be a branch of the repository itself. */
  mergesUnheld:
    "this connection's server can't be told to merge only the commit that is judged, and this pull request comes, or may come, from another repository, where it can still be changed. The person can merge it, or merge its branch in the clone and `git push` that",
  /** `to`: the forge, as a sentence names it. */
  refused: (call: string, to: string, why: string) =>
    `cawco: ${call} was not sent to ${to}: ${why}`,
  /** The machine that judges it did not answer, as `silence` says. */
  silentMachine: (silence: string) =>
    `the commits it makes are judged on this session's machine, and ${silence}. Try again once it answers`,
  /** What it would put on a branch can't be told. */
  unknown: (why: string) =>
    `this machine can't tell whether its commits change config that a coding agent loads outside any boundary: ${why}. Try again, or ${PUSH_IT}`,
  /** A tool that writes, on a forge that CawCo has no table of (core forge-tools.ts). */
  unknownForge: `CawCo doesn't know this forge, so it can't tell what its tools put on a branch, and a workspace's session only reads with them. To change files there, ${PUSH_IT}`,
  /** A connection whose server doesn't say which address its forge is at. */
  unknownHost: `CawCo can't tell which address this connection's forge is at, so it can't judge the commits it makes. To change files there, ${PUSH_IT}`,
  /** A call that writes, on a forge it knows, that is in no table. */
  unrecognized: `CawCo doesn't know this call, so it can't tell whether it puts commits on a branch. To change files, ${PUSH_IT}`,
};
