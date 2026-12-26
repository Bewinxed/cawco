/**
 * Files a delegate changed that its folder has otherwise too, as they are
 * told to it: by a landing that refuses them (hub landing-run.ts
 * `conflictText`), and by a workspace made again with the files it had
 * changed (core injected.ts `CheckoutMove`).
 */
import { fenced } from "../fence";
import { pathWords } from "../path-words";
import { unhandled } from "../unhandled";
import type {
  ChangedPath,
  ChangeVersion,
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

/** What the folder did with a file the delegate changed. */
type Done = "also changed" | "deleted" | "locked";
const doneTo = ({ locked, yours }: WorkspaceConflict): Done => {
  if (locked) {
    return "locked";
  }
  return yours.kind === "gone" ? "deleted" : "also changed";
};
const isDone =
  (done: Done) =>
  (one: WorkspaceConflict): boolean =>
    doneTo(one) === done;

/** "a, b or c". */
const orList = (all: readonly string[]): string =>
  [all.slice(0, -1).join(", "), all.at(-1)].filter(Boolean).join(" or ");

/** What `conflicts` are, by what the folder did: "a file you changed was deleted in <folder> since you started". */
const whatMet = (
  conflicts: readonly WorkspaceConflict[],
  where: string,
  when: string
): string => {
  const did = (["also changed", "deleted", "locked"] as const).filter((done) =>
    conflicts.some(isDone(done))
  );
  const isOne = conflicts.length === 1;
  const files = isOne ? "a file" : `${conflicts.length} files`;
  if (did.length === 1 && did[0] === "locked") {
    return `${files} you changed ${isOne ? "is" : "are"} locked ${where}`;
  }
  return `${files} you changed ${isOne ? "was" : "were"} ${orList(did)} ${where} ${when}`;
};

/** How each of what the folder did is settled, the person's state first. */
const SETTLED: Record<Done, string> = {
  deleted:
    "Where a file was deleted there and should stay so, delete yours too. Where it should come back, name the path in finish_item's `replace`.",
  "also changed":
    "Where the folder's version should stand, or both merged, write that at its path. Where yours should take the folder's place, a deletion too, name the path in finish_item's `replace`. What you replace is saved in a carry first.",
  locked:
    "Where a file is locked there, it stays as it is: call finish_item again and the rest lands without it. If yours is needed there, save it under another name first, or have the file unlocked, and say so in your summary.",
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
   * met one on its way.
   */
  heldOff: (
    conflicts: readonly WorkspaceConflict[],
    folder: string,
    landed: readonly ChangedPath[]
  ): string =>
    [
      landed.length > 0
        ? `Landed in part: ${landed.length} ${landed.length === 1 ? "path" : "paths"} in ${folder}, ${writtenAndDeleted(landed)}. Then ${whatMet(conflicts, "there", "as it was being landed")}, so it and the rest were left.`
        : `Not landed: ${whatMet(conflicts, `in ${folder}`, "since you started")}, so nothing was written there.`,
      [
        "Each is below as the folder has it now and as you left it; there is no common version to merge from. Settle each, then call finish_item again.",
        ...(["deleted", "also changed", "locked"] as const)
          .filter((done) => conflicts.some(isDone(done)))
          .map((done) => SETTLED[done]),
        ...(conflicts.every(isDone("locked"))
          ? []
          : [
              "Handing in the same version of any other again settles nothing.",
            ]),
      ].join(" "),
      folderConflictWords.versions(conflicts, folder),
    ].join("\n\n"),
  /** What a delegate reads in place of a landing: files were put back in its workspace since it last ran a command there. */
  unread: (lines: readonly string[], folder: string): string =>
    `Not landed yet: nothing was written in ${folder}, as files were put back in your workspace and you had not been told. ${lines.join(" ")} See that they are as you want them, then call finish_item again.`,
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
      ? `\nBack in ${folder}, though deleted there since the work began:${listed(paths)}`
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
  /** What a landing left as it was, being locked there: nothing when there is none. */
  locked: (paths: readonly string[] | undefined, folder: string): string =>
    paths?.length
      ? `\nNot changed in ${folder}, since each is locked there; what this work made of it is in its workspace alone:${listed(paths)}`
      : "",
  /** The folders whose permissions a landing left as they are, though the delegate's has others: nothing when there is none. */
  unsure: (paths: readonly string[] | undefined, folder: string): string =>
    paths?.length
      ? `\nPermissions left as they are in ${folder}: each of these folders has others in your workspace, and it is locked in ${folder}, or changed there too, so it isn't known whose they are.${listed(paths)}`
      : "",
  /** The entries whose tags a landing left as they are: nothing when there is none. */
  untagged: (paths: readonly string[] | undefined, folder: string): string =>
    paths?.length
      ? `\nTags, attributes and locks left as they are in ${folder}, though these have others in your workspace: someone changed them there too, one was only taken off, or the disk keeps none.${listed(paths)}`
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
  /** A landing on a machine whose agent is from before what a landing replaces was kept. */
  olderAgent: (machine: string): string =>
    `Not landed: ${machine} runs an older CawCo, which keeps nothing of what a landing replaces. Your changes stay in your workspace. Call finish_item again once CawCo is updated there, or hand in \`blocked\` with this.`,
  /** Each file, the version in the folder now and the delegate's. */
  versions: (conflicts: readonly WorkspaceConflict[], folder: string): string =>
    conflicts
      .map(
        (each) =>
          `### ${pathWords(each.path)}\n\nIn ${folder} now${each.locked ? ", locked" : ""}:${versionWords(each.yours)}\n\nYours:${versionWords(each.delegate)}`
      )
      .join("\n\n"),
  /** What a workspace made again says of them: nothing when there is none. */
  putBack: (
    conflicts: readonly WorkspaceConflict[] | undefined,
    folder: string
  ): string =>
    conflicts?.length
      ? ` ${conflicts.length === 1 ? "A file you changed" : `${conflicts.length} files you changed`} may have changed${conflicts.some(isDone("deleted")) ? ", or been deleted," : ""} in ${folder} too since you started. Yours is what you see at the path, and the folder keeps its own. Both are below.\n\n${folderConflictWords.versions(conflicts, folder)}\n`
      : "",
};
