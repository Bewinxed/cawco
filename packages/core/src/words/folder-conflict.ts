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

/** What became in `folder` of the files `conflicts` a workspace made again has its own of: those that are gone there, and those that may be others. */
const since = (
  conflicts: readonly WorkspaceConflict[],
  folder: string
): string => {
  const files = (count: number): string =>
    count === 1 ? "A file you changed" : `${count} files you changed`;
  const gone = conflicts.filter(isGone).length;
  const others = conflicts.length - gone;
  return [
    ...(gone > 0
      ? [
          `${files(gone)} ${gone === 1 ? "was" : "were"} deleted in ${folder} by someone else since you started.`,
        ]
      : []),
    ...(others > 0
      ? [
          `${files(others)} may have changed in ${folder} too since you started.`,
        ]
      : []),
  ].join(" ");
};

const alsoChanged = (
  conflicts: readonly WorkspaceConflict[],
  where: string
): string => {
  const gone = conflicts.filter(isGone).length;
  const [files, were] =
    conflicts.length === 1
      ? ["a file", "was"]
      : [`${conflicts.length} files`, "were"];
  let done = "also changed";
  if (gone > 0) {
    done = gone === conflicts.length ? "deleted" : "also changed or deleted";
  }
  return `${files} you changed ${were} ${done} by someone else ${where}`;
};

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

export const folderConflictWords = {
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
  ): string =>
    [
      landed.length > 0
        ? `${folderConflictWords.landedPart(part ?? { there: landed.length }, folder)} Then ${alsoChanged(conflicts, "there")} as it was being landed, so it and the rest were left.`
        : `Not landed: ${alsoChanged(conflicts, `in ${folder}`)} since you started, so nothing ${part ? "more " : ""}was written there.${part ? ` ${folderConflictWords.landedPart(part, folder)}` : ""}`,
      [
        "Each is below as the folder has it now and as you left it; there is no common version to merge from. Settle each, then call finish_item again.",
        ...(conflicts.some(isGone)
          ? [
              "Where a file was deleted there and should stay so, delete yours too. Where it should come back, name the path in finish_item's `replace`.",
            ]
          : []),
        ...(conflicts.every(isGone)
          ? ["Handing in the same version again settles nothing."]
          : [
              "Where the folder's version should stand, or both merged, write that at its path. Where yours should take the folder's place, a deletion too, name the path in finish_item's `replace`. Handing in the same version again settles nothing. What you replace is saved in a carry first.",
            ]),
      ].join(" "),
      folderConflictWords.versions(conflicts, folder),
    ].join("\n\n"),
  /** How far a landing came that is not whole; `total` is not known of an agent from before it was counted. */
  landedPart: (
    { there, total }: Pick<LandedPart, "there"> & Partial<LandedPart>,
    folder: string
  ): string =>
    `Landed in part: ${total === undefined ? "" : `${there} of `}${total ?? there} ${(total ?? there) === 1 ? "path" : "paths"} ${there === 1 ? "is" : "are"} in ${folder}.`,
  /** What a delegate reads after the error that stopped its landing part way. */
  stoppedPart: (part: LandedPart, folder: string): string =>
    `${folderConflictWords.landedPart(part, folder)} Call finish_item again, and the rest goes on from there.`,
  /** What a delegate reads of a file that something kept writing all the while it was to be landed. */
  writing: (path: string): string =>
    `${pathWords(path)} is being written all the time, so it can't be landed whole: stop what writes it, or keep it out of the folder's work.`,
  /** What a delegate reads of a file of its own that was gone, or something else, by the time it was to be landed. */
  other: (path: string): string =>
    `${pathWords(path)} went or became something else in your workspace as it was being landed.`,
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
      ? `\nLeft in ${folder}, in folders this work deleted, since someone put or changed them there after it began:${listed(paths)}`
      : "",
  /** The folders whose permissions a landing left as they are, though the delegate's has others: nothing when there is none. */
  unsure: (paths: readonly string[] | undefined, folder: string): string =>
    paths?.length
      ? `\nPermissions left as they are in ${folder}: each of these folders has others in your workspace, and it changed in ${folder} too, so it isn't known whose they are.${listed(paths)}`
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
          `### ${pathWords(each.path)}\n\nIn ${folder} now:${versionWords(each.yours)}\n\nYours:${versionWords(each.delegate)}`
      )
      .join("\n\n"),
  /** What a workspace made again says of them: nothing when there is none. */
  putBack: (
    conflicts: readonly WorkspaceConflict[] | undefined,
    folder: string
  ): string =>
    conflicts?.length
      ? ` ${since(conflicts, folder)} Yours is what you see at the path, and the folder stays as it is. Both versions are below.\n\n${folderConflictWords.versions(conflicts, folder)}\n`
      : "",
};
