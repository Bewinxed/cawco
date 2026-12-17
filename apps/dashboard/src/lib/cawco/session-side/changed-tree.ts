/**
 * The files a session changed by the folder each stands in (the pane's
 * Changes), one level deep.
 */
import type { FolderChangedFile } from "@cawco/core/session/controls";

export type ChangedNode =
  | { kind: "folder"; key: string; name: string; kids: ChangedNode[] }
  | { kind: "file"; key: string; name: string; file: FolderChangedFile };

/**
 * The changed files by the folder each stands in, one level deep: a
 * folder's whole path over its files, folders by path and files by name, as
 * a review's file list groups them where the tree's depth would leave no
 * room for a name (the pane's Changes beside its diffs).
 */
export function changedGroups(
  files: readonly FolderChangedFile[]
): ChangedNode[] {
  const byFolder = new Map<string, FolderChangedFile[]>();
  for (const file of files) {
    const slash = file.path.lastIndexOf("/");
    const folder = slash < 0 ? "" : file.path.slice(0, slash);
    byFolder.set(folder, [...(byFolder.get(folder) ?? []), file]);
  }
  return [...byFolder.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .flatMap(([folder, inside]): ChangedNode[] => {
      const kids = [...inside]
        .sort((a, b) => a.path.localeCompare(b.path))
        .map((file): ChangedNode => ({
          kind: "file",
          key: file.path,
          name: file.path.slice(file.path.lastIndexOf("/") + 1),
          file,
        }));
      return folder === ""
        ? kids
        : [{ kind: "folder", key: folder, name: folder, kids }];
    });
}
