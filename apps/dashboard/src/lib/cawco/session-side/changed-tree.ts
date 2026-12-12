/**
 * The files a session changed as the tree they stand in (the pane's
 * Changes): folders over their files, a folder that holds one folder and
 * nothing else folded into it (`apps/dashboard/src`), as a review's file
 * tree compacts them, folders before files and each by name.
 */
import type { FolderChangedFile } from "@cawco/core/session/controls";

export type ChangedNode =
  | { kind: "folder"; key: string; name: string; kids: ChangedNode[] }
  | { kind: "file"; key: string; name: string; file: FolderChangedFile };

interface Building {
  files: FolderChangedFile[];
  folders: Map<string, Building>;
}

const building = (): Building => ({ files: [], folders: new Map() });

function nodesOf(at: Building, path: string): ChangedNode[] {
  const folders = [...at.folders.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([name, inner]): ChangedNode => {
      let shown = name;
      let into = inner;
      // A folder holding one folder and no file is one row.
      while (into.files.length === 0 && into.folders.size === 1) {
        const [[next, deeper]] = [...into.folders.entries()];
        shown = `${shown}/${next}`;
        into = deeper;
      }
      const key = path ? `${path}/${shown}` : shown;
      return { kind: "folder", key, name: shown, kids: nodesOf(into, key) };
    });
  const files = [...at.files]
    .sort((a, b) => a.path.localeCompare(b.path))
    .map((file): ChangedNode => ({
      kind: "file",
      key: file.path,
      name: file.path.slice(file.path.lastIndexOf("/") + 1),
      file,
    }));
  return [...folders, ...files];
}

/** The changed files as their tree's roots. */
export function changedTree(
  files: readonly FolderChangedFile[]
): ChangedNode[] {
  const root = building();
  for (const file of files) {
    const parts = file.path.split("/");
    let at = root;
    for (const part of parts.slice(0, -1)) {
      let next = at.folders.get(part);
      if (!next) {
        next = building();
        at.folders.set(part, next);
      }
      at = next;
    }
    at.files.push(file);
  }
  return nodesOf(root, "");
}
