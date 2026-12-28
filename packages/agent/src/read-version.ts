/** What stands at a path of a tree now (version.ts), read by the entry itself: no link on the way there is followed, or at its end. */
import { createHash } from "node:crypto";
import { errnoCode } from "@cawco/core/absent";
import { Semaphore } from "effect";
import { permissionsOf } from "./byte-names";
import { runPromise } from "./daemon-runtime";
import {
  type Folder,
  inItsFolder,
  NotOwn,
  type ReadEntry,
  withEntryIn,
} from "./own-tree";
import { steadily } from "./steady";
import { nameBytes } from "./text-names";
import { folderVersion, GONE, OTHER, type Version, versionOf } from "./version";

/** What the file or link that was read as `made` is, with the permissions `mode`. */
const versionRead = async (made: ReadEntry, mode: number): Promise<Version> => {
  const hash = createHash("sha256");
  if ("link" in made) {
    hash.update(nameBytes(made.link));
    return versionOf("link", mode, hash.digest("hex"));
  }
  await made.bytes({
    writeFile: (part) => {
      hash.update(part);
      return Promise.resolve();
    },
  });
  return versionOf("file", mode, hash.digest("hex"));
};

/** What `entry` of the open `folder` is, which is `path` of the tree. Throws a {@link NotOwn} for one that changed as it was read, and as the system does for one that can't be. */
export const versionHere = async (
  folder: Folder,
  entry: string,
  path: string
): Promise<Version> => {
  const there = await folder.stat(entry);
  if (!there) {
    return GONE;
  }
  if (there.isDirectory()) {
    return folderVersion(permissionsOf(there));
  }
  return there.isFile() || there.isSymbolicLink()
    ? await withEntryIn(folder, entry, path, (made, found) =>
        versionRead(made, permissionsOf(found))
      )
    : OTHER;
};

/** Whether `error` says that a folder on the way to an entry is not there, or is none: then that entry is not either. */
const hasNoWay = (error: unknown): boolean =>
  errnoCode(error) === "ENOENT" ||
  (error instanceof NotOwn && error.why === "link");

/** How many are read at once: each holds a megabyte of its file. */
const reads = Semaphore.makeUnsafe(32);

/** What the tree at `root` has at `path`, read again where it is being written ({@link steadily}). */
export const versionAt = (root: string, path: string): Promise<Version> =>
  runPromise(
    reads.withPermit(
      steadily(async () => {
        try {
          return await inItsFolder(root, path, false, (folder, entry) =>
            versionHere(folder, entry, path)
          );
        } catch (error) {
          if (hasNoWay(error)) {
            return GONE;
          }
          throw error;
        }
      })
    )
  );
