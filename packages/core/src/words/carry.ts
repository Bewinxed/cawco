/**
 * What a folder workspace's carry is said to be: the files its delegate
 * changed in its private view or copy of a folder that is no git
 * repository, saved as the workspace retires with its work landing none.
 * Only the view or copy goes; the folder itself is never touched by it.
 */

import { namedAndMore } from "@cawco/providers/names";
import { everyName, pathWords } from "../path-words";
import type { IgnoredSaved } from "../workspace/controls";
import { sizeWords } from "./workspace-holding";

/**
 * How a folder workspace held its folder (agent layer.ts `LayerForm`): a
 * Linux view of the folder at its own path (`overlay`), or a macOS copy of
 * it at a path of its own (`copy`). The hub reads it from the workspace's
 * row (workspaces.ts `ownCopy`), the agent from its layer record.
 */
type FolderForm = "overlay" | "copy";

/** A folder workspace's view or copy: its form, the folder, and where it worked. */
export interface FolderCopy {
  /** The folder the workspace was made from. */
  folder: string;
  form: FolderForm;
  /** Where it worked: the folder itself (overlay), or its copy (copy). */
  path: string;
  /** The machine whose CawCo has to be updated before the workspace can be made again with the files it changed. Absent when it can be as it is. */
  updateFirst?: string;
}

/** What a carry says it holds that its workspace did not get back (core workspace/controls.ts `CarryLeft`). */
interface Left {
  at: string;
  what: string;
  why: string;
}

/** "Its view of <folder> is gone" or "Its copy <path> of <folder> is gone", in `its` case. */
const goneWords = (its: "Its" | "its", { form, folder, path }: FolderCopy) =>
  form === "overlay"
    ? `${its} view of ${folder} is gone`
    : `${its} copy ${path} of ${folder} is gone`;

/** Where the delegate finds every path of which it is told some. */
const allIn = (list: string | undefined): string =>
  list === undefined ? "" : ` (all of them are listed in ${list})`;

/** To a session in a workspace, after words that name a carry: its boundary hides CawCo's own folders from it. */
const CLOSED_TO_YOU =
  "Your workspace can't open CawCo's own folders: if you need what is kept there, name its path in your report, so the person can take it out.";

export const carryWords = {
  closedToYou: CLOSED_TO_YOU,
  /** What the session that goes on in a workspace made again is told did not come back; nothing when all of it did. */
  notPutBack: (left: readonly Left[]) =>
    left.length === 0
      ? ""
      : ` Not put back: ${left.map(({ at, what, why }) => `${what} (${why}; see ${at})`).join("; ")}.`,
  /** The same, to one that goes on in a workspace, which can't look there itself. */
  notPutBackThere: (left: readonly Left[]) =>
    left.length === 0 ? "" : `${carryWords.notPutBack(left)} ${CLOSED_TO_YOU}`,
  /** A clone's stash, in a carry of a build that kept it as patches alone. */
  stash: "your stash",
  savedAsPatches: "it was saved as patches",
  /** One stash entry, by its message. */
  stashEntry: (message: string) => `the stash entry “${message}”`,
  /** The commits of a clone besides the one it is on. */
  otherCommits: "your other branches, tags, stash and reflog",
  /** What a clone's git directory held of an operation under way. */
  notRestarted: "CawCo doesn't start one again",
  /** What a carry's README says it could not copy. */
  /** Why a folder would not come back as it is (core `WorkspaceHolding.notBack`), after "because". */
  notBack: {
    noCommit:
      "it is on a branch with no commit yet, so nothing could make it again",
    noFolder: (path: string) =>
      `the folder that was at ${path} is gone, and these files were written there since, so nothing could make it again`,
    noGit: "git can't read it any more, so nothing could make it again",
    repositoryGone: (root: string) =>
      `its repository ${root} is gone, so nothing could make it again`,
    viewOfRepository:
      "it is a view of a git repository, and CawCo makes none of those any more",
  },
  /** What a carry holds, before where it is. */
  itsWork: "what it held",
  /** A carry deleted since its workspace was put away. */
  itsContents: "what its carry held",
  carryGone: "that folder was deleted",
  /** Work a workspace was known to hold that its machine found nowhere as it was put away. */
  lost: "gone when your workspace was put away, and no copy was found",
  /** The same, with carries that may have some of it. */
  lostSince:
    "gone when your workspace was put away, and no whole copy was found",
  /** The part of it a poorer copy lacks: `short`, what that has. */
  rest: (holds: string) => `the rest of ${holds}`,
  restWhy: (short: string) => `what was saved has ${short || "less"}`,
  notCopied: "what its README lists as not copied",
  /** What git ignored of the clone, all of it or `named`. */
  ignoredOnes: (named?: string) =>
    named ? `files git ignores (${named})` : "the files git ignores",
  somethingThere: "something else is there now",
  /** Of a carry that doesn't say what the folder had as its work began. */
  maybeSomethingThere:
    "nothing says whether someone changed them in the folder since",
  /** Why something is not back in a workspace made again by a CawCo from before a carry had this `part` of it. */
  olderLeaves: (part: string) =>
    `kept in ${part} there, which an older CawCo doesn't read`,
  oddNames: (named: string) => `files whose names are no UTF-8 (${named})`,
  oddDeleted: (named: string) =>
    `files you deleted whose names are no UTF-8 (${named})`,
  madeFolders: (named: string) => `folders you made (${named})`,
  /** Folders by their names before again: `path`, as the delegate spelled each, and its last name before, `was`. */
  respelled: (folders: readonly { path: string; was: string }[]) =>
    `your spelling of folder names (${namedAndMore(
      folders.map(
        ({ path, was }) =>
          `${pathWords(path)} is called ${pathWords(was)} again`
      )
    )})`,
  /** Attributes of files past their permissions, a Finder tag among them. */
  tags: (named: string) => `the tags and attributes of ${named}`,
  untoldBack: "word of which files CawCo had put back for you",
  /** Files git ignores that came back from an earlier carry, the clone put away since by an agent that keeps none. */
  laterIgnored: (named: string) =>
    `what you changed since in files git ignores (${named})`,
  olderKeptNone:
    "an older CawCo put your workspace away and kept none of them, so each is back as it was before that",
  /** To the delegate of a folder made again: work of an earlier carry that an older CawCo had gone on without is there again, `named`, or none of it as it was put back; `loose`, the carries of what it changed after that, which nothing puts back ({@link carryWords.looseWork}). Empty with neither. */
  earlierBack: (
    carry: string,
    named: string,
    loose: readonly string[],
    list: string | undefined
  ) => {
    if (named === "" && loose.length === 0) {
      return "";
    }
    if (named === "") {
      return `An older CawCo had made this workspace again without some of its work. What was changed after that is not back, and lies as it was then in ${loose.join(" and ")}.`;
    }
    const but =
      loose.length > 0
        ? `; only what you changed after that is not, and lies as it was then in ${loose.join(" and ")}`
        : "";
    const back = `It is back from ${carry}: ${named}${allIn(list)}${but}. If you removed or changed any of them since, do it again.`;
    return `An older CawCo had made your workspace again without some of your work. ${back}${loose.length > 0 ? ` ${CLOSED_TO_YOU}` : ""}`;
  },
  earlierOnes: (named: string) => `earlier versions of your work (${named})`,
  wentOnWithout:
    "an older CawCo went on without them, and other work of that time is in the folder since",
  looseWork: "files of your workspace, saved as they lay",
  looseWhy:
    "an older CawCo had lost track of what they were changed from, so none was put back",
  /** A part of a carry that a later build wrote and this one does not know. */
  unknownPart: (name: string) => `what is in ${pathWords(name)}`,
  laterBuild: "a newer CawCo saved it, and this one can't put it back",
  writtenMeanwhile:
    "a program wrote them while your clone was made again; yours are back",
  /** A secret file of the checkout's (`.env`) that both the delegate and the checkout changed. */
  checkoutSecret: (file: string) => `the checkout's newer ${file}`,
  ownStands: "yours was changed too, and stands",
  permissions: (named?: string) =>
    named ? `the permissions of ${named}` : "the files' permissions",
  staysClosed: "they couldn't be set, so each is open to you alone",
  /** What of the files git ignores a carry has, for the session told of it. */
  ignoredSaved: ({ bytes, count, largest }: IgnoredSaved) => {
    const named = largest.map(
      (one) => `${pathWords(one.path)}, ${sizeWords(one.bytes)}`
    );
    const more = count - largest.length;
    return `It has ${count === 1 ? "one file or folder" : `${count} files and folders`} git ignores that no tool makes again too, ${sizeWords(bytes)}: ${named.join("; ")}${more > 0 ? `; and ${more} more` : ""}.`;
  },
  notSaved: "it couldn't be saved",
  withWhy: (path: string, why: string) => `${pathWords(path)} (${why})`,
  notFolder: (path: string) => `${pathWords(path)} is no folder there now`,
  notSame: "it doesn't read as the carry has it",
  /**
   * To the delegate of a view whose archive was cut short while it deleted
   * it, once the view is whole again: which files were missing and are back,
   * and which of its own have an earlier version in the carry. Empty when
   * there is nothing to say.
   */
  cutShortBack: ({
    carry,
    earlier,
    list,
    missing,
    named,
    unsaved,
    unsure,
  }: {
    carry: string | null;
    earlier: readonly string[];
    /** Where all that were missing are listed, when `named` does not name them all. */
    list: string | undefined;
    missing: readonly string[];
    named: string;
    unsaved: boolean;
    unsure: readonly string[];
  }) => {
    const names = (paths: readonly string[]) =>
      namedAndMore(paths.map(pathWords));
    const said = [
      missing.length > 0 &&
        `${missing.length === 1 ? "One file was" : `${missing.length} files were`} missing from your folder, because CawCo was cut short as it put the folder away, and ${missing.length === 1 ? "is" : "are"} back from ${carry}: ${named}${allIn(list)}. If you had deleted ${missing.length === 1 ? "it" : "any of them"} yourself, delete ${missing.length === 1 ? "it" : "that one"} again.`,
      earlier.length > 0 &&
        `${everyName(earlier)} ${earlier.length === 1 ? "was" : "were"} changed in the workspace after CawCo had saved ${earlier.length === 1 ? "it" : "them"}: the newer ${earlier.length === 1 ? "version stands, and the one before is" : "versions stand, and the ones before are"} in ${carry}/changes.`,
      unsure.length > 0 && `${carryWords.deletedUnsure(names(unsure))}.`,
      unsaved && `What ${carry}/README.md lists as not copied is not back.`,
      // News alone is read with the landing too, by whoever asked for the work.
      (missing.length > 0 || unsure.length > 0) &&
        (earlier.length > 0 || unsaved) &&
        CLOSED_TO_YOU,
    ];
    return said.filter(Boolean).join(" ");
  },
  /** What such a view may lack, among what it holds and as what its session did not get back. */
  cutShortMissing: "files that may be missing",
  cutShortUnread: (carry: string, why: string) =>
    `CawCo was cut short as it put this folder away, so files may be missing from it, and the carry that has them all, ${carry}, can't be read: ${why}`,
  cutShortFailed: (carry: string, failed: readonly string[]) =>
    `CawCo was cut short as it put this folder away, and ${failed.length === 1 ? "a file" : `${failed.length} files`} could not be put back from ${carry}: ${namedAndMore(failed)}`,
  excludedFiles: "files your own excludes kept out of git",
  ignoredFiles: "files git ignores",
  unseenFiles: "files git doesn't show in its status",
  passedOver: "git's marks on the files it passes over",
  changedFiles: "the files you changed",
  /** Files a folder workspace's carry says it deleted, not deleted again. */
  deletedFiles: "files you deleted",
  /** Why none of them was: the list, of an older build, may read as other files. `named` what it reads as. */
  deletedUnsure: (named: string) =>
    `Its list doesn't say for certain which files it names, so none was deleted again. It reads as: ${named}. Delete again those you had deleted`,
  /** Why some of the files a carry names stay as the folder has them. */
  notInFolder: (named: string) =>
    `Each is left as the folder has it, since a folder on its way is now a link or a file, or its path leads out of the folder: ${named}`,
  /** A workspace not made again: its carry changed more than it holds. */
  strayed: (carry: string, named: string) =>
    `The workspace was not made again: putting ${carry} back changed what it doesn't hold: ${named}. The folder and the carry are as they were`,
  /** A clone's uncommitted diff. */
  changes: "your uncommitted changes",
  staged: "which of your changes were staged",
  changesRefused: "your changes did not apply",
  /**
   * The notice to the session that started a folder workspace's work, as it
   * retires with the files it changed in a carry (hub workspaces.ts
   * `carryNotice`): `ws` its handle, `title` its latest item's.
   */
  folderNotice: (
    ws: string,
    title: string,
    carry: string,
    machine: string,
    copy: FolderCopy,
    also: readonly string[] = []
  ) =>
    `Workspace ${ws} of “${title}” retired: its work lands none, so the files it changed${also.map((words) => `, ${words},`).join("")} were saved to the carry ${carry} on ${machine} (its README says how to take each one back). ${goneWords("Its", copy)}; the folder itself is as it was. A handoff or a follow-up to it starts a new ${copy.form === "overlay" ? "view" : "copy"} with those files${carryWords.onceUpdated(copy)}.`,
  /** After words that a folder workspace comes back with its files: what has to happen first, when the CawCo on its machine can't do that. */
  onceUpdated: (copy: Pick<FolderCopy, "updateFirst"> | undefined): string =>
    copy?.updateFirst
      ? `, but only once CawCo on ${copy.updateFirst} is updated, as the one there is too old to put its files back`
      : "",
  /** That notice's headline. */
  folderHeadline: (ws: string, carry: string, machine: string) =>
    `Workspace ${ws} retired; its work is in the carry ${carry} on ${machine}.`,
  /** The end of the hub's log line for a folder workspace retired (hub workspaces.ts `closeSettled`). */
  folderGone: (copy: FolderCopy) =>
    `${goneWords("its", copy)}; the folder is untouched`,
  /** The README of a carry of what a landing replaced in a folder (agent folder-landing.ts `saveFirst`). */
  replacedReadme: (id: string, folder: string, time: string) =>
    [
      `# What a landing of workspace ${id} replaced in ${folder}`,
      "",
      `Saved on ${time}, before it was replaced there. \`replaced/\` holds each file as the folder had it, at its path there; \`replaced.links\`, when there is one, each link's target and path.`,
      "",
    ].join("\n"),
  /** The README of the carry of a folder workspace that held no work of its own as it was put away (agent workspace.ts `keepStart`). */
  begunReadme: (id: string, folder: string, time: string) =>
    [
      `# What workspace ${id} of ${folder} goes on from`,
      "",
      `Saved on ${time}, as it was put away with no work of its own. \`baseline\` says what each file of the folder was as the work began, so that a change someone else makes there is known for theirs when the workspace is made again. No file's content is in it.`,
      "",
    ].join("\n"),
  /**
   * The body of a folder workspace's carry README (agent carry.ts
   * `carryReadme`): `id` the workspace's, `words` what it held ("3 changed
   * files"), `time` when it was let go.
   */
  folderReadme: (id: string, copy: FolderCopy, words: string, time: string) =>
    [
      copy.form === "overlay"
        ? `Workspace ${id} worked on a private view of the folder ${copy.folder} and held ${words} when it was let go, on ${time}.`
        : `Workspace ${id} worked on a private copy ${copy.path} of the folder ${copy.folder} and held ${words} when it was let go, on ${time}.`,
      "Each file it wrote is in `changes/` at the path it had there, or in `changes.bytes/` where a name on it is no UTF-8, whatever became of the file in the folder since. Each file it deleted itself is named in `deleted.json`.",
      copy.form === "overlay"
        ? `The view is gone; ${copy.folder} itself is as it was.`
        : `The copy is gone; ${copy.folder} itself is as it was.`,
    ].join(" "),
};
