/**
 * Files a delegate changed that its folder has otherwise too, as they are
 * told to it: by a landing that refuses them (hub landing-run.ts
 * `conflictText`), and by a workspace made again with the files it had
 * changed (core injected.ts `CheckoutMove`).
 */
import { namedAndMore } from "@cawco/providers/names";
import { fenced } from "../fence";
import { pathWords } from "../path-words";
import { unhandled } from "../unhandled";
import type {
  ChangedPath,
  ChangeVersion,
  LandedPart,
  ReplacedKept,
  WorkspaceConflict,
} from "../workspace/controls";

/** One version of the file, as it is shown. */
const versionWords = (version: ChangeVersion): string => {
  switch (version.kind) {
    case "text":
      return fenced(version.text);
    case "binary":
      return ` binary, ${version.bytes} bytes`;
    case "large":
      return ` ${version.bytes} bytes, too large to show here`;
    case "link":
      return ` a link to ${pathWords(version.target)}`;
    case "folder":
      return " a folder";
    case "gone":
      return " deleted";
    default:
      return unhandled("version", version);
  }
};

/** Whether the folder has the file no more. */
const isGone = ({ yours }: WorkspaceConflict): boolean => yours.kind === "gone";

/** Whether nothing tells if the folder changed there at all, or had the file. */
const isUnsure = ({ unsure }: WorkspaceConflict): boolean => unsure === true;

/** Whether the disk is what keeps it from the folder, and no one's change. */
const isStuck = ({ stuck }: WorkspaceConflict): boolean => stuck === true;

/** The permissions of both versions, where they are not the same. */
const modesWords = ({ modes }: WorkspaceConflict, folder: string): string => {
  const said = (mode: number): string => mode.toString(8).padStart(3, "0");
  return modes
    ? `\n\nTheir permissions differ: ${said(modes.yours)} in ${folder}, ${said(modes.delegate)} in yours.`
    : "";
};

/** Why nothing tells that ({@link isUnsure}). */
const NOT_KEPT =
  "CawCo has no full record of the folder as it was when you started, so what may have happened can't be told for certain.";

/** What became in `folder` of the files `conflicts` a workspace made again has its own of: those that are gone there, those that may be, and those that may be others. */
const since = (
  conflicts: readonly WorkspaceConflict[],
  folder: string
): string => {
  const files = (count: number): string =>
    count === 1 ? "A file you changed" : `${count} files you changed`;
  const allGone = conflicts.filter(isGone);
  const maybeGone = allGone.filter(isUnsure).length;
  const gone = allGone.length - maybeGone;
  const others = conflicts.length - allGone.length;
  return [
    ...(gone > 0
      ? [
          `${files(gone)} ${gone === 1 ? "was" : "were"} deleted in ${folder} by someone else since you started.`,
        ]
      : []),
    ...(maybeGone > 0
      ? [
          `${files(maybeGone)} may have been deleted in ${folder} by someone else since you started.`,
        ]
      : []),
    ...(others > 0
      ? [
          `${files(others)} may have changed in ${folder} too since you started.`,
        ]
      : []),
    ...(conflicts.some(isUnsure) ? [NOT_KEPT] : []),
  ].join(" ");
};

/** What someone else did `where` with the files `conflicts`, all of them known of or none. */
const changedWords = (
  conflicts: readonly WorkspaceConflict[],
  where: string
): string => {
  const gone = conflicts.filter(isGone).length;
  const [files, were] =
    conflicts.length === 1
      ? ["a file", "was"]
      : [`${conflicts.length} files`, "were"];
  const [also, been] = conflicts.some(isUnsure)
    ? ["may also have been", "may have been"]
    : [`${were} also`, were];
  let done = `${also} changed`;
  if (gone > 0) {
    done =
      gone === conflicts.length
        ? `${been} deleted`
        : `${also} changed or deleted`;
  }
  return `${files} you changed ${done} by someone else ${where}`;
};

/** {@link changedWords} of those it is known of, then of those it may be. */
const alsoChanged = (
  conflicts: readonly WorkspaceConflict[],
  where: string
): string =>
  [conflicts.filter((one) => !isUnsure(one)), conflicts.filter(isUnsure)]
    .filter((alike) => alike.length > 0)
    .map((alike, at) => changedWords(alike, at === 0 ? where : "there"))
    .join(", and ");

/** What of `changed` was written and what deleted, counted. */
const writtenAndDeleted = (changed: readonly ChangedPath[]): string => {
  const deleted = changed.filter((one) => one.change === "delete").length;
  const written = changed.length - deleted;
  return [
    ...(written > 0 ? [`${written} written`] : []),
    ...(deleted > 0 ? [`${deleted} deleted`] : []),
  ].join(" and ");
};

/** The most paths a report lists of one thing: the rest are counted. */
const LISTED = 50;

const listed = (paths: readonly string[]): string =>
  fenced(
    [
      ...paths.slice(0, LISTED).map(pathWords),
      ...(paths.length > LISTED ? [`and ${paths.length - LISTED} more`] : []),
    ].join("\n")
  );

/**
 * What an error that stops a landing comes to: a `full` disk, or the
 * account's share of it (`quota`); one that can only be read; an entry
 * `closed` to CawCo, there or by the delegate itself (`ownClosed`); a disk that takes no `link`, no name so `long`, no such
 * `name`, no file so `large`; one that `fails`; an entry `used` by something;
 * too many files `open` on the computer; a file being written all the while
 * (`writing`), or that `went` meanwhile; or any `other`.
 */
export type LandingStopSort =
  | "closed"
  | "fails"
  | "full"
  | "large"
  | "link"
  | "long"
  | "name"
  | "open"
  | "other"
  | "ownClosed"
  | "quota"
  | "readOnly"
  | "used"
  | "went"
  | "writing";

/** An error that stopped a landing. */
export interface LandingStop {
  /** Whether the landing before stopped there too, for the same. */
  isAgain: boolean;
  /** Where in the folder; none as the folder's own versions were saved. */
  path: string | undefined;
  /** The system's words. */
  said: string;
  sort: LandingStopSort;
}

/** What is wrong, `disk` the one it is about. */
const stopWhy = ({ said, sort }: LandingStop, disk: string): string => {
  switch (sort) {
    case "closed":
      return "CawCo may not open or change it there, as the file or the folder it is in is locked or belongs to another account";
    case "fails":
      return `${disk} answers with an error (${said})`;
    case "full":
      return `${disk} is full`;
    case "large":
      return `it is larger than ${disk} takes`;
    case "link":
      return `${disk} takes no links`;
    case "long":
      return `its name is longer than ${disk} takes`;
    case "name":
      return `${disk} doesn't take a name with these characters`;
    case "open":
      return "the computer has too many files open";
    case "other":
      return said;
    case "ownClosed":
      return "the permissions it has in your workspace let nobody read it";
    case "quota":
      return `CawCo's account has used up its share of ${disk}`;
    case "readOnly":
      return `${disk} can only be read`;
    case "used":
      return "something there is using it";
    case "went":
      return "it went or became something else as it was being landed";
    case "writing":
      return "it is being written all the time, so it can't be landed whole";
    default:
      return unhandled("stop", sort);
  }
};

const GOES_ON = "call finish_item again, and the rest goes on from there";
/** For what no one can put right from inside the workspace. */
const byPerson = (act: string): string =>
  `You can't put that right from your workspace: someone with access to the computer has to ${act}. After that ${GOES_ON}. Until then it stops there each time, so hand in \`blocked\` with this.`;
/** For what may be over by itself. */
const bySelf = (when: string, isAgain: boolean): string =>
  `${when} ${GOES_ON}.${isAgain ? " If it stops there once more, hand in `blocked` with this." : ""}`;

/** What gets a landing past what stopped it. */
const stopNext = ({ isAgain, sort }: LandingStop): string => {
  switch (sort) {
    case "closed":
      return byPerson("unlock it or let CawCo's account in");
    case "fails":
      return byPerson("see to the disk");
    case "full":
    case "quota":
      return byPerson("make room there");
    case "readOnly":
      return byPerson("make it writable");
    case "large":
      return `Make it smaller or leave it out, then ${GOES_ON}.`;
    case "link":
      return `Put a file in its place or leave it out, then ${GOES_ON}.`;
    case "long":
    case "name":
      return `Give it another name in your workspace, then ${GOES_ON}.`;
    case "ownClosed":
      return `Let its owner read it, then ${GOES_ON}.`;
    case "open":
      return bySelf("In a minute,", isAgain);
    case "used":
      return bySelf("Once it is let go,", isAgain);
    case "went":
      return bySelf("If it is as you want it now,", isAgain);
    case "writing":
      return `Stop what writes it, or keep it out of the folder's work, then ${GOES_ON}.`;
    case "other":
      return isAgain
        ? "Calling finish_item again changes nothing by itself. If you can put it right in your workspace, do that first; if not, hand in `blocked` with this."
        : `Now ${GOES_ON}.`;
    default:
      return unhandled("stop", sort);
  }
};

export const folderConflictWords = {
  /** What a delegate reads as it starts in a folder that CawCo had no time to read whole (agent baseline.ts): how many files are unknown, or, `isCut`, that nobody knows how many. */
  notRead: (
    { files, isCut }: { files: number; isCut: boolean },
    folder: string
  ): string =>
    `CawCo could not note all of ${folder} before you started${isCut ? "" : `: ${files} of its largest files ${files === 1 ? "was" : "were"} not read`}. If you change ${isCut ? "a file it had not come to" : "one of those"}, it can't tell whether someone else changed it too, so your landing asks you to settle that first.`,
  /**
   * What a delegate reads of a landing that conflicts held off (agent
   * folder-landing.ts): both versions of each, and the two ways to settle
   * one, in finish_item's own terms. `landed`: what went before the landing
   * met one on its way. `part`: how far it and those before it have come.
   */
  heldOff: (
    conflicts: readonly WorkspaceConflict[],
    folder: string,
    landed: readonly ChangedPath[],
    part: LandedPart | undefined
  ): string => {
    if (conflicts.some(isStuck)) {
      return folderConflictWords.stuck(conflicts, folder, landed, part);
    }
    return [
      landed.length > 0
        ? `${folderConflictWords.landedPart(part ?? { there: landed.length }, folder)} Then ${alsoChanged(conflicts, "there")} as it was being landed, so it and the rest were left.`
        : `Not landed: ${alsoChanged(conflicts, `in ${folder}`)} since you started, so nothing ${part ? "more " : ""}was written there.${conflicts.some(isUnsure) ? ` ${NOT_KEPT}` : ""}${part ? ` ${folderConflictWords.landedPart(part, folder)}` : ""}`,
      [
        "Each is below as the folder has it now and as you left it; there is no common version to merge from. Settle each, then call finish_item again.",
        ...(conflicts.some(isGone)
          ? [
              "Where a file was deleted there and should stay so, delete yours too. Where it should come back, name the path in finish_item's `replace`.",
            ]
          : []),
        ...(conflicts.some((one) => isGone(one) && isUnsure(one))
          ? [
              "Where the folder has no such file because yours is new, name its path in `replace` too.",
            ]
          : []),
        ...(conflicts.every(isGone)
          ? ["Handing in the same version again settles nothing."]
          : [
              "Where the folder's version should stand, or both merged, write that at its path. Where yours should take the folder's place, a deletion too, name the path in finish_item's `replace`. Handing in the same version again settles nothing. What you replace is saved in a carry first.",
            ]),
        ...(conflicts.length > 1
          ? [
              "A folder named in `replace` stands for each of these files that is in it.",
            ]
          : []),
      ].join(" "),
      folderConflictWords.versions(conflicts, folder),
    ].join("\n\n");
  },
  /** What a delegate reads where the folder's disk takes no file safely: that it was left out, and how it gets there all the same. */
  stuck: (
    conflicts: readonly WorkspaceConflict[],
    folder: string,
    landed: readonly ChangedPath[],
    part: LandedPart | undefined
  ): string => {
    const there = part ?? (landed.length > 0 ? { there: landed.length } : null);
    return [
      `Not landed: ${conflicts.map(({ path }) => pathWords(path)).join(", ")}. The disk ${folder} is on can't put a file in a place, or take one away, without the chance of replacing what someone saves there at that moment, so CawCo doesn't there.`,
      ...(there ? [folderConflictWords.landedPart(there, folder)] : []),
      `Calling finish_item again comes to the same, for this and for every other file you changed. Copy those to $TMPDIR/outputs/, take your changes to them back in your workspace, and say in your summary which they are, and which you deleted: someone with access to the computer has to put them in ${folder}.`,
    ].join(" ");
  },
  /** How far a landing came that is not whole; `total` is not known of an agent from before it was counted. */
  landedPart: (
    { there, total }: Pick<LandedPart, "there"> & Partial<LandedPart>,
    folder: string
  ): string =>
    `Landed in part: ${total === undefined ? "" : `${there} of `}${total ?? there} ${(total ?? there) === 1 ? "path" : "paths"} ${there === 1 ? "is" : "are"} in ${folder}.`,
  /** What a delegate reads of an error that stopped its landing: where, what is wrong there, how far it came, and what gets it further. */
  stopped: (
    stop: LandingStop,
    part: LandedPart | undefined,
    folder: string
  ): string =>
    [
      stop.path === undefined
        ? `Not landed: what this would replace in ${folder} couldn't be saved first, so nothing more there changed: ${stopWhy(stop, "the disk it is saved on")}.`
        : `Landing stopped at ${pathWords(stop.path)}: ${stopWhy(stop, "the disk it goes to")}.`,
      ...(stop.isAgain
        ? ["The landing before stopped there too, for the same reason."]
        : []),
      part
        ? folderConflictWords.landedPart(part, folder)
        : `None of your changes is in ${folder} yet.`,
      stopNext(stop),
    ].join(" "),
  /** What a delegate reads in place of a landing: files were put back in its workspace, and no landing has said so yet. */
  unread: (lines: readonly string[], folder: string): string =>
    `Not landed yet: nothing more was written in ${folder}, as files were put back in your workspace. ${lines.join(" ")} See that they are as you want them, then call finish_item again.`,
  /** What landed, counted: a landing can be thousands of paths, and the ones that need someone are named after it. */
  landed: (
    changed: readonly ChangedPath[],
    folder: string,
    machine: string
  ): string =>
    `Landed: ${changed.length} ${changed.length === 1 ? "path" : "paths"} of this workspace's changes ${changed.length === 1 ? "is" : "are"} in ${folder} on ${machine}, ${writtenAndDeleted(changed)}.`,
  /** What a landing put in the folder though someone had deleted it there: nothing when it put none. */
  back: (paths: readonly string[] | undefined, folder: string): string =>
    paths?.length
      ? `\nBack in ${folder}, though someone else deleted ${paths.length === 1 ? "it" : "them"} there since the work began:${listed(paths)}`
      : "",
  /** What a landing left out: nothing when nothing was. */
  refused: (paths: readonly string[] | undefined, folder: string): string =>
    paths?.length
      ? `\nNot written to ${folder}: each of these is another name for a place your sandbox keeps you from, such as the person's logins, by a link or by another spelling.${listed(paths)}`
      : "",
  /** What stays of the folders a landing deleted: nothing when nothing does. */
  left: (paths: readonly string[] | undefined, folder: string): string =>
    paths?.length
      ? `\nLeft in ${folder}, in folders this work deleted, since someone put or changed each there after it began, or may have:${listed(paths)}`
      : "",
  /** The folders whose permissions a landing left as they are, though the delegate's has others: nothing when there is none. */
  unsure: (paths: readonly string[] | undefined, folder: string): string =>
    paths?.length
      ? `\nPermissions left as they are in ${folder}: each of these folders has others in your workspace, and someone changed them in ${folder} too, or may have.${listed(paths)}`
      : "",
  /** What a landing replaced of the folder's own, and where each is kept. */
  kept: (
    kept: readonly ReplacedKept[] | undefined,
    folder: string,
    machine: string
  ): string =>
    (kept ?? [])
      .map(
        ({ carry, paths }) =>
          `\nReplaced or deleted in ${folder}, the folder's own version of each kept on ${machine} in ${carry}/replaced:${listed(paths)}`
      )
      .join(""),
  /** The same in a line, of a landing that stopped part way, for whoever is told that it did: some of them may stand there yet. */
  keptOfStopped: (kept: readonly ReplacedKept[], folder: string): string => {
    const count = new Set(kept.flatMap(({ paths }) => paths)).size;
    const carries = namedAndMore(kept.map(({ carry }) => `${carry}/replaced`));
    return count === 1
      ? `The version ${folder} had of a file it was replacing or deleting is in ${carries}.`
      : `The versions ${folder} had of ${count} files it was replacing or deleting are in ${carries}.`;
  },
  /** A landing on a machine whose agent is from before what a landing replaces was kept. */
  olderAgent: (machine: string): string =>
    `Not landed: ${machine} runs an older CawCo, which keeps nothing of what a landing replaces. Your changes stay in your workspace. Call finish_item again once CawCo is updated there, or hand in \`blocked\` with this.`,
  /** Each file, the version in the folder now and the delegate's. */
  versions: (conflicts: readonly WorkspaceConflict[], folder: string): string =>
    conflicts
      .map(
        (each) =>
          `### ${pathWords(each.path)}\n\n${each.again ? `Someone else ${isGone(each) ? "deleted" : "changed"} it in ${folder} again since you were last shown it.\n\n` : ""}In ${folder} now:${isGone(each) && isUnsure(each) ? " no such file" : versionWords(each.yours)}\n\nYours:${versionWords(each.delegate)}${modesWords(each, folder)}`
      )
      .join("\n\n"),
  /** What a workspace made again says of them, each by its name: its next landing shows both versions. Nothing when there is none. */
  putBack: (
    conflicts: readonly WorkspaceConflict[] | undefined,
    folder: string
  ): string =>
    conflicts?.length
      ? ` ${since(conflicts, folder)} Yours is what you see at the path, and the folder stays as it is. finish_item shows you both versions of each, to settle there:${listed(conflicts.map(({ path }) => path))}\n`
      : "",
};
