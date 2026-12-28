/**
 * What CawCo says of a project's story files outside its git (core
 * ui-mocks.ts): what a landing hears when two changes meet, what a report
 * and whoever judges the work read, and what a session hears of a story file
 * at the wrong place or of files it could not be given.
 */
import { type MockChange, mockChangeLines } from "../ui-mocks-record";

/** Lines for an agent, one each. */
const listed = (lines: readonly string[]): string =>
  lines.map((line) => `- ${line}`).join("\n");

/** The files that hold both versions of a change, for an agent. */
const both = (files: readonly string[]): string =>
  `${listed(files)}\n\nEach holds both versions where they overlap, between \`<<<<<<< landed\` and \`>>>>>>> yours\`. Leave what is right in each`;

/** `files` story files, counted. */
const count = (files: number): string =>
  `${files} story file${files === 1 ? "" : "s"}`;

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
  /** To a session whose code moved onto newer work, its own story changes merged with the newest: those that hold `two` versions, and each of `notes`' files, one side's version of which stands; nothing where neither has any. */
  followed: (
    two: readonly string[],
    notes: ReadonlyMap<string, string>
  ): string | undefined => {
    const said = [
      ...(two.length > 0
        ? [
            `These were changed by you and by work that landed since:\n${both(two)}.`,
          ]
        : []),
      ...(notes.size > 0
        ? [
            `In these one side's version stands:\n${listed([...notes].map(([path, note]) => `${path} (${note})`))}`,
          ]
        : []),
    ];
    return said.length > 0
      ? `Your code moved onto newer work, and CawCo brought the story files up to it.\n${said.join("\n\n")}`
      : undefined;
  },
  /** The same where they could not be brought up to it: every file is as it was. */
  unfollowed: (why: string) =>
    `Your code moved onto newer work, and CawCo could not bring the story files in \`.cawco/ui-mocks\` up to it: ${why}. They are as they were, so a check may fail in ones you never touched. CawCo tries again at your next git rebase, merge, pull, checkout or reset, and as you open a design with artifact_create.`,
  /** Why not: `files` still hold two versions of an earlier change. */
  unresolved: (files: readonly string[]) =>
    `these still hold both versions of an earlier change\n${both(files)}`,
  /** Why not, where nothing answered for the hub or the machine's agent. */
  unanswered: "CawCo did not answer",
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
  /** A new design on a story file at the one of its two places its repository does not use (`outside`: whether it keeps them out of git). */
  misplaced: (file: string, to: string, outside: boolean) =>
    `${file} is in the wrong place: this repository keeps its story files ${
      outside
        ? "outside git, in `.cawco/ui-mocks`"
        : "in git, beside their components"
    }. Move it to ${to}, with the files only it uses, then call again.`,
  /** The same on one written at both. */
  bothPlaces: (keep: string, other: string) =>
    `${keep} and ${other} are one story file in two places, and ${keep} is the right one. Bring into it what only the other has, remove the other, then call again.`,
  /** To a session whose folder could not be given its project's story files. */
  without: (why: string) =>
    `This project keeps its story files outside git, in \`.cawco/ui-mocks\`, and CawCo could not put them in your folder (${why}), so write or change none until it has: it tries again each time you open a design with artifact_create.`,
  /** To a session whose folder is a repository nothing names, `origin` as its git has it: it was given no story files, or the `changed` ones it was given before have nowhere to go. */
  unnamed: (origin: string, changed: number) =>
    `CawCo ${
      changed > 0
        ? `can't keep the ${count(changed)} changed here`
        : "put no story files in your folder"
    }, because it can't tell which repository this is: ${
      origin
        ? `its \`origin\` (${origin}) names no git host`
        : "it has no `origin`"
    }, and no folder of the project that CawCo can read now settles it. It can once one of them has this repository's address as its \`origin\`.${
      changed > 0
        ? ""
        : " Until then write or change none here, if the project keeps them outside git."
    }`,
  /** Why, where its machine's agent is from before it could. */
  olderHere:
    "this machine runs an older CawCo, which the person has to update first",
  /** To a session in a checkout nobody lands from, whose changed story files its project's folder did not take. */
  untaken: (why: string) =>
    `The story files you changed here are not in the project's folder yet: ${why}. They stay in your folder, and CawCo tries again as each of your turns ends.`,
  /** Why a tree's changed story files have nowhere to go: the folder they came from is gone. */
  nowhere: (dir: string, files: number) =>
    `the project's folder on the hub has no \`${dir}\` any more, so ${count(files)} changed here would be kept nowhere. Ask for that folder to be made again, then try again`,
  /** A landing's line where story files are all that went; `commits`, what is said of its commits. */
  landedAlone: (files: number, commits: string) =>
    `Landed ${count(files)} in the project's folder. ${commits}`,
};
