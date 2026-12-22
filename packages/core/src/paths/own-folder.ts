/**
 * Where a machine keeps what it knows of the folders of their own its
 * sessions run in (agent own-folders.ts), under the home `home`: the hub
 * names the same places on a computer it moves a folder to (hub
 * folder-moves.ts).
 */
import { posix } from "node:path";

/** Each session's record of its folder. */
export const ownFolderRecordsDir = (home: string): string =>
  posix.join(home, ".cawco", "scratch-worktrees");

/** The files a retired folder's session wrote that git ignores, each at its path in the folder: beside the records, by the folder's name, which is its own among them. */
export const ownFolderKeptDir = (home: string, folder: string): string =>
  posix.join(ownFolderRecordsDir(home), "kept", posix.basename(folder));
