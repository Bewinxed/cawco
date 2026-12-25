/**
 * Files a delegate changed that its folder has otherwise too, as they are
 * told to it: by a landing that refuses them (hub landing-run.ts
 * `conflictText`), and by a workspace made again with the files it had
 * changed (core injected.ts `CheckoutMove`).
 */
import { fenced } from "../fence";
import { unhandled } from "../unhandled";
import type { ChangeVersion, WorkspaceConflict } from "../workspace/controls";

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
      return ` a link to ${version.target}`;
    case "folder":
      return " a folder";
    case "gone":
      return " deleted";
    default:
      return unhandled("version", version);
  }
};

export const folderConflictWords = {
  /** Each file, the version in the folder now and the delegate's. */
  versions: (conflicts: readonly WorkspaceConflict[], folder: string): string =>
    conflicts
      .map(
        (each) =>
          `### ${each.path}\n\nIn ${folder} now:${versionWords(each.yours)}\n\nYours:${versionWords(each.delegate)}`
      )
      .join("\n\n"),
  /** What a workspace made again says of them: nothing when there is none. */
  putBack: (
    conflicts: readonly WorkspaceConflict[] | undefined,
    folder: string
  ): string =>
    conflicts?.length
      ? ` ${conflicts.length === 1 ? "A file you changed" : `${conflicts.length} files you changed`} may have changed in ${folder} too since you started. Yours is what you see at the path, and the folder keeps its own. Both are below.\n\n${folderConflictWords.versions(conflicts, folder)}\n`
      : "",
};
