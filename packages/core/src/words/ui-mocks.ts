/**
 * What CawCo says of a project's story files outside its git (core
 * ui-mocks.ts): what a landing hears when two changes meet, what a report
 * and whoever judges the work read.
 */
import { type MockChange, mockChangeLines } from "../ui-mocks-record";

/** Lines for an agent, one each. */
const listed = (lines: readonly string[]): string =>
  lines.map((line) => `- ${line}`).join("\n");

/** The files that hold both versions of a change, for an agent. */
const both = (files: readonly string[]): string =>
  `${listed(files)}\n\nEach holds both versions where they overlap, between \`<<<<<<< landed\` and \`>>>>>>> yours\`. Leave what is right in each`;

export const uiMocksWords = {
  /** To the session whose story files changed the same lines as landed work's; `code`: whether its code is on the base all the same. */
  overlap: (files: readonly string[], code: boolean) =>
    `${code ? "Your code is landed. Your story files are not" : "Not landed"}: these were changed by you and by work that landed since.\n${both(files)}, then call finish_item again.`,
  /** The same, in a checkout nobody lands from. */
  overlapHere: (files: readonly string[]) =>
    `These story files were changed here and by work that landed since:\n${both(files)}: they are kept once this folder's code is on its base branch with nothing uncommitted.`,
  /** To whoever hears of a merged pull request's work. */
  overlapMerged: (url: string, files: readonly string[]) =>
    `${url} is merged, and its story files are not in the project's folder: they were changed by work that landed since.\n${both(files)}. Its workspace is held with them: a handoff to its session to do that and call finish_item again keeps them.`,
  /** On a file's line: one side deleted it and the other changed it. */
  overDeletion:
    "deleted on one side and changed on the other: the changed file stands",
  /** On a file's line: no text, and both sides changed it. */
  overOther:
    "landed work changed it too, and it is no text: this one stands, the other is in the project folder's history",
  /** One file of the project's folder written at two places of a tree. */
  twice: (one: string, other: string) =>
    `${one} and ${other} are one story file in two places: keep one`,
  /** Why the folder does not take them. */
  unkept: (why: string) =>
    `the project's folder did not take its story files: ${why}`,
  /** A tree's story files that another writer changed as they were read: nothing was put in place. */
  moved: (path: string) =>
    `the story files in ${path} were written as they were read`,
  /** Why a checkout's own story files are not the newest. */
  unplaced: (path: string, why: string) =>
    `the story files were not put in ${path}: ${why}`,
  /** A path that is no story file, named among them. */
  notStory: (path: string) => `${path} is no story file's path`,
  /** To the hub's log, once for each machine: its agent can't put them in a checkout yet. */
  olderAgent: (machine: string) =>
    `${machine} runs an older CawCo: the story files in the folders its sessions work in stay as they are until it is updated`,
  /** The report's line on files that wait for their branch or pull request. */
  waits: (base: string) =>
    `Its story files stay in its workspace, and are kept once ${base} has this work.`,
  /** The report's heading over them. */
  changed: "Story files",
  /** To whoever judges a workspace's work, after how to read its commits; empty for one that changed none. Says each file's content by git's name for it, so it is another text once one changes. */
  judged: (changes: readonly MockChange[]) =>
    changes.length > 0
      ? `\n\nThe work also changed story files. Git ignores \`.cawco/ui-mocks\`, so they are in no commit and no patch, and stand in your clone as the work has them:\n${listed(
          mockChangeLines(changes).map((line, at) => {
            const { now, was } = changes[at] ?? {};
            return `${line} (${[was && `made from ${was}`, now && `now ${now}`].filter(Boolean).join(", ")})`;
          })
        )}\n\n\`git cat-file blob <what it was made from>\` prints that version.`
      : "",
  /** A states file written at both its places, as a canvas is made on it. */
  bothPlaces: (beside: string, mock: string) =>
    `${beside} and ${mock} are one states file in two places. Remove one, then call again.`,
};
