/**
 * A file a conversation carried, by where the hub keeps it
 * (`/api/files/<sha256>/named`, hub routes/files.ts), as the file viewer reads it.
 * Its bytes never change, so it has no copies and nothing edits it.
 */
import { hub } from "#lib/platform/hub.js";
import { hubFile } from "#lib/platform/hub-file.js";
import type { FileSource } from "./viewer/file-viewer";

export const attachedFile = (ref: string, name: string): FileSource => {
  const route = hub.api.files({
    hash: ref.slice(ref.lastIndexOf("/") + 1),
  }).named;
  return {
    file: hubFile(route, { name }),
    view: hubFile(route, { name, view: true }),
  };
};
