/**
 * A file in a session's workspace or a project's place, by the tree's id and
 * its path there (hub routes/workspaces.ts), as the file viewer reads it: as
 * it stands on its machine now.
 */
import { hub } from "#lib/platform/hub.js";
import { hubFile } from "#lib/platform/hub-file.js";
import type { FileSource } from "./viewer/file-viewer";

export const treeFile = (tree: string, path: string): FileSource => {
  const route = hub.api.workspaces({ id: tree }).file;
  return {
    file: hubFile(route, { path }),
    view: hubFile(route, { path, view: true }),
  };
};
