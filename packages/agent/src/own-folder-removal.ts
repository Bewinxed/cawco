/**
 * How a session's own folder (own-folders.ts) is taken away once everything
 * in it is accounted for (folder-inventory.ts), so that a write nobody saw,
 * or an agent that ends at any step, loses nothing.
 *
 * 1. The folder is renamed beside itself ({@link asideOf}) and read again
 *    there, where nothing that knows its path writes. Anything other than
 *    the first reading puts it back.
 * 2. What goes is written down ({@link Leaving}), each file with what was
 *    read of it.
 * 3. Its `.git` file goes: from here on it is no worktree, and is only
 *    finished, never put back ({@link leave}). Each thing on the list goes,
 *    a file only while it is still what was read. Nothing removes the folder
 *    as a whole: whatever is left is what was kept, and what nobody listed.
 * 4. What is left is moved beside the record in one rename (kept-files.ts).
 *
 * An agent that ended before step 3 left a whole worktree beside its path,
 * and one that ended after it left the list to go on by ({@link standsAside}).
 */
import { join } from "node:path";
import { makeFolder } from "@cawco/core/folders";
import { readRecord, writeStateFile } from "@cawco/core/state-file";
import { z } from "zod";
import {
  bytesOf,
  dropEmpty,
  dropFile,
  moveEntry,
  pathIn,
  shown,
  statAt,
} from "./byte-names";
import { type FolderInventory, markOf } from "./folder-inventory";
import { keepLeft } from "./kept-files";
import { gitKeptOf } from "./own-folder-git";
import { removeTree } from "./remove-tree";
import { warn } from "./session-log";

/** Where the folder at `path` stands from its rename until it is gone. */
export const asideOf = (path: string): string => `${path}.cawco-aside`;

/** Where what is only to be deleted stands while it is: nothing in it is ever put back. */
export const goingOf = (path: string): string => `${path}.cawco-removing`;

/** What goes with a folder, as it was read just before ({@link FolderInventory}), each path as bytes. */
const LeavingSchema = z.object({
  files: z.array(z.tuple([z.string(), z.string()])),
  folders: z.array(z.string()),
  modes: z.array(z.tuple([z.string(), z.number()])),
  remade: z.array(z.string()),
});
export type Leaving = z.infer<typeof LeavingSchema>;

const leavingFile = (path: string): string =>
  join(gitKeptOf(path), "leaving.json");

/** What `inventory` read of the folder at `path` that goes, written down beside its record. */
export const listLeaving = (
  path: string,
  { files, folders, modes, remade }: FolderInventory
): Promise<void> =>
  writeStateFile(
    leavingFile(path),
    JSON.stringify({ files, folders, modes, remade })
  );

/** What {@link listLeaving} wrote for the folder at `path`; undefined when nothing did. */
export const leavingOf = (path: string): Promise<Leaving | undefined> =>
  readRecord(leavingFile(path), LeavingSchema);

/** How far a removal of the folder at `path` that was cut short had come: `whole`, the worktree stands beside its path; `leaving`, it is being taken apart. Undefined when none was. */
export const standsAside = async (
  path: string
): Promise<"leaving" | "whole" | undefined> => {
  const aside = bytesOf(asideOf(path));
  if (!(await statAt(aside))) {
    return;
  }
  return (await statAt(pathIn(aside, ".git"))) ? "whole" : "leaving";
};

/**
 * The folder beside `path` taken apart by its list, and what is left of it
 * moved beside its record (steps 3 and 4 of the module doc). Run again after
 * it was cut short, it goes on. Without a list it throws, and leaves the
 * folder as it is.
 */
export const leave = async (path: string): Promise<void> => {
  const list = await leavingOf(path);
  if (!list) {
    throw new Error(
      `${asideOf(path)} is there with no list of what of it may go, so it stays.`
    );
  }
  const aside = bytesOf(asideOf(path));
  const going = goingOf(path);
  await dropFile(pathIn(aside, ".git"));
  await makeFolder(going);
  // Each in one rename, so none is ever there in part.
  for (const [at, folder] of list.remade.entries()) {
    if (await statAt(pathIn(aside, folder))) {
      await moveEntry(
        pathIn(aside, folder),
        pathIn(bytesOf(going), `${process.pid}-${Date.now()}-${at}`)
      );
    }
  }
  for (const [file, mark] of list.files) {
    const found = await statAt(pathIn(aside, file));
    if (found && markOf(found) === mark) {
      await dropFile(pathIn(aside, file));
    } else if (found) {
      warn(
        `${path}: ${shown(file)} was written as the folder went, so it is kept`
      );
    }
  }
  for (const folder of list.folders) {
    await dropEmpty(pathIn(aside, folder));
  }
  await dropEmpty(aside);
  await keepLeft(path, aside);
  await removeTree(going);
};
