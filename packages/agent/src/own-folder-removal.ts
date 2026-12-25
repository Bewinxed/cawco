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
 *    as a whole: whatever is left is what was kept, what nobody listed, and
 *    what the system would not let go of.
 * 4. What is left is moved beside the record in one rename (kept-files.ts).
 *
 * The folders a tool makes again are only renamed out of the way here, and
 * deleted once the folder's turn is over ({@link emptyTrash}): its session
 * may be asked for meanwhile.
 *
 * An agent that ended before step 3 left a whole worktree beside its path,
 * and one that ended after it left the list to go on by ({@link standsAside}).
 * Either way the next launch gets the folder whole: put back, or finished
 * and cut again with everything kept of it. With the list lost too, all that
 * is left of it is kept, and laid over the checkout it is cut from again.
 */
import { readdir, rename, unlink } from "node:fs/promises";
import { join } from "node:path";
import { unlessGone } from "@cawco/core/absent";
import { makeFolder } from "@cawco/core/folders";
import { readRecord, writeStateFile } from "@cawco/core/state-file";
import { z } from "zod";
import {
  type Bytes,
  bytesOf,
  dropEmpty,
  dropFile,
  forEach,
  moveEntry,
  onDisk,
  pathIn,
  refusal,
  shown,
  statAt,
} from "./byte-names";
import { type FolderInventory, markOf } from "./folder-inventory";
import { MarksSchema } from "./folder-marks";
import { keepLeft, type LeftNoted } from "./kept-files";
import { gitKeptOf } from "./own-folder-git";
import { removeTree } from "./remove-tree";
import { errorText, warn } from "./session-log";

/** Where the folder at `path` stands from its rename until it is gone. */
export const asideOf = (path: string): string => `${path}.cawco-aside`;

/** Where what is only to be deleted is gathered as the folder at `path` is taken apart: nothing in it is ever put back. */
const goingOf = (path: string): string => `${path}.cawco-removing`;
const GOING = goingOf("");

/** What marks a folder that is only waiting to be deleted. */
const TRASH = ".cawco-trash-";

/** A place of its own beside `path`, on its disk, for what is only to be deleted. */
export const trashOf = (path: string): string =>
  `${path}${TRASH}${process.pid}-${Date.now()}`;

/** What {@link leave} was gathering in `dir` (`~/.worktrees`) as this agent's last process ended, by the path of each folder, that no folder beside it waits for. */
export const leftGoing = async (dir: string): Promise<string[]> => {
  const left: string[] = [];
  for (const name of (await readdir(dir).catch(unlessGone([]))).filter((one) =>
    one.endsWith(GOING)
  )) {
    left.push(join(dir, name.slice(0, -GOING.length)));
  }
  return left;
};

/** What was gathered for the folder at `path` made trash; nothing when nothing was. */
export const goingToTrash = (path: string): Promise<void> =>
  rename(goingOf(path), trashOf(path)).catch(unlessGone(undefined));

/** How far down trash is deleted tree by tree: a package's own folder in a `node_modules` (`<folder>/node_modules/<package>`, `<folder>/node_modules/.bun/<package>`). */
const TREES_DOWN = 3;

/** The folder at `path` emptied a tree at a time, each once `calm` settles. What refuses is left for the removal of the whole, which opens it or says why. */
const emptied = async (
  path: string,
  down: number,
  calm: () => Promise<void>
): Promise<void> => {
  for (const entry of await readdir(path, { withFileTypes: true })) {
    const inner = join(path, entry.name);
    if (down > 0 && entry.isDirectory()) {
      await emptied(inner, down - 1, calm).catch(() => undefined);
    }
    await calm();
    await removeTree(inner).catch(() => undefined);
  }
};

/**
 * Everything in `dir` (`~/.worktrees`) that waits to be deleted, deleted:
 * whole trees of packages, which take many times what the rest of a removal
 * does. Nothing waits for it, and it waits for `calm` between one tree and
 * the next: a folder cut again beside it shares the disk with it. One that
 * can't be deleted keeps no other: it is thrown once they are.
 */
export const emptyTrash = async (
  dir: string,
  calm: () => Promise<void>
): Promise<void> => {
  const failed: unknown[] = [];
  for (const name of await readdir(dir).catch(unlessGone([]))) {
    if (name.includes(TRASH)) {
      const trash = join(dir, name);
      try {
        await emptied(trash, TREES_DOWN, calm);
        await removeTree(trash);
      } catch (error) {
        failed.push(error);
      }
    }
  }
  if (failed.length > 0) {
    throw failed[0];
  }
};

/** What goes with a folder, as it was read just before ({@link FolderInventory}), each path as bytes. */
const LeavingSchema = MarksSchema.extend({
  files: z.array(z.tuple([z.string(), z.string()])),
  folders: z.array(z.string()),
  /** What stays, as the inventory named it. */
  kept: z.array(z.string()).default([]),
  remade: z.array(z.string()),
});
export type Leaving = z.infer<typeof LeavingSchema>;

/** The file {@link listLeaving} writes, beside what git kept for the folder. */
export const LEAVING = "leaving.json";

const leavingFile = (path: string): string => join(gitKeptOf(path), LEAVING);

/** What `inventory` read of the folder at `path` that goes, written down beside its record. */
export const listLeaving = (
  path: string,
  { attributes, files, folders, kept, modes, remade }: FolderInventory
): Promise<void> =>
  writeStateFile(
    leavingFile(path),
    JSON.stringify({ attributes, files, folders, kept, modes, remade })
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

/** `error`, for which `entry` of the folder at `path` stays with what is kept: the system refuses to let it go. Any other is thrown. */
const staysFor =
  (path: string, entry: Bytes) =>
  (error: unknown): void =>
    warn(
      `${path}: ${shown(entry)} could not be removed, so it is kept: ${errorText(refusal(error))}`
    );

/**
 * The folder beside `path` taken apart by its list, and what is left of it
 * moved beside its record (steps 3 and 4 of the module doc). Run again after
 * it was cut short, it goes on. Without a list nothing of it is known to be
 * anywhere else, so all of it is kept. An entry the system refuses to let go
 * is kept too, and never stops the rest.
 */
export const leave = async (path: string, noted: LeftNoted): Promise<void> => {
  const aside = bytesOf(asideOf(path));
  const list = await leavingOf(path);
  await dropFile(pathIn(aside, ".git"));
  if (!list) {
    warn(
      `${asideOf(path)} is there with no list of what of it may go, so all of it is kept`
    );
    await keepLeft(path, aside, noted);
    // What an earlier run had gathered was on the list it had.
    await goingToTrash(path);
    return;
  }
  const going = goingOf(path);
  await makeFolder(going);
  // Each in one rename, so none is ever there in part.
  for (const [at, folder] of list.remade.entries()) {
    if (await statAt(pathIn(aside, folder))) {
      await moveEntry(
        pathIn(aside, folder),
        pathIn(bytesOf(going), `${process.pid}-${Date.now()}-${at}`)
      ).catch(staysFor(path, folder));
    }
  }
  // Those the system does not let go of as they are, which are opened one at a time.
  const closed: string[] = [];
  await forEach(list.files, async ([file, mark]) => {
    const found = await statAt(pathIn(aside, file));
    if (found && markOf(found) === mark) {
      await unlink(onDisk(pathIn(aside, file))).catch((error: unknown) => {
        refusal(error);
        closed.push(file);
      });
    } else if (found) {
      warn(
        `${path}: ${shown(file)} was written as the folder went, so it is kept`
      );
    }
  });
  for (const file of closed) {
    await dropFile(pathIn(aside, file)).catch(staysFor(path, file));
  }
  for (const folder of list.folders) {
    await dropEmpty(pathIn(aside, folder)).catch(staysFor(path, folder));
  }
  await dropEmpty(aside).catch(staysFor(path, ""));
  await keepLeft(path, aside, noted);
  await goingToTrash(path);
};
