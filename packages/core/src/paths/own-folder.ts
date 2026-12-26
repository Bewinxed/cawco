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

/** What retired folders held: all that is in it, a session put there. */
export const ownFoldersKeptDir = (home: string): string =>
  posix.join(ownFolderRecordsDir(home), "kept");

/** What a retired folder held that its repository does not, each entry at its path in the folder: beside the records, by the folder's name, which is its own among them. */
export const ownFolderKeptDir = (home: string, folder: string): string =>
  posix.join(ownFoldersKeptDir(home), posix.basename(folder));

/** What git kept for a retired folder alone (agent own-folder-git.ts): its HEAD's reflog and the commits only that names, by the folder's name as {@link ownFolderKeptDir}. */
export const ownFolderGitDir = (home: string, folder: string): string =>
  posix.join(ownFolderRecordsDir(home), "git", posix.basename(folder));
