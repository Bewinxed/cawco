/**
 * What stands where a workspace's clone was cut and isn't provably CawCo's
 * own is never deleted: it is renamed whole into a folder of its own beside
 * the carries, `~/.cawco/carries/found-<id8>-<time>/`, as `folder`, with a
 * README that says where it stood and since when. One rename reads nothing and
 * leaves nothing out: a folder nobody may open goes as it is, and a link goes
 * as the link. Where one rename can't take it (another disk, a disk mounted
 * in it) or something works in it, it stays, and that is thrown in words.
 *
 * It is no carry. Every reader of those looks for a name that begins with a
 * workspace's whole id (carry.ts `carriesOf`), so none, of any build, puts it
 * back into a workspace or clears it.
 */
import {
  lstat,
  readdir,
  readFile,
  readlink,
  realpath,
  rename,
  rm,
  rmdir,
  writeFile,
} from "node:fs/promises";
import { dirname, join } from "node:path";
import { errnoCode, unlessGone } from "@cawco/core/absent";
import { makeFolder } from "@cawco/core/folders";
import { isPoolPath } from "@cawco/core/object-pool";
import { pathWords } from "@cawco/core/path-words";
import { workspaceCarriesDir } from "@cawco/core/paths/workspace";
import { shortId } from "@cawco/core/short-id";
import { foundWords } from "@cawco/core/words/found-folder";
import type { FoundFolder } from "@cawco/core/workspace/controls";
import { andList } from "@cawco/providers/names";
import { bytesOf, moveEntry, shown, unlessNotThere } from "./byte-names";
import { readmeOf } from "./carry";
import { mountsIn } from "./folder-inventory";
import { programsIn } from "./folder-use";
import { entriesAt, entryWords } from "./interrupted-cut";

const FOUND = "found-";

/** What stood there, in the folder made for it. */
const heldIn = (found: string): string => join(found, "folder");

/** What a rename answers when the two names are on different disks, or `from` is where a disk is mounted. */
const OTHER_DISK: ReadonlySet<string | undefined> = new Set(["EXDEV", "EBUSY"]);

/** Throws while a program works in the folder at `path`. */
export const unusedNow = async (path: string): Promise<void> => {
  const programs = await programsIn(await realpath(path));
  if (programs.length > 0) {
    throw new Error(
      foundWords.stays(foundWords.programsInIt(andList(programs)))
    );
  }
};

/** The object pool the clone at `clone` borrows from, as its alternates file says (core object-pool.ts); undefined when it names none. */
const borrowedBy = async (clone: string): Promise<string | undefined> =>
  (
    await readFile(
      join(clone, ".git", "objects", "info", "alternates"),
      "utf8"
    ).catch(unlessNotThere(""))
  )
    .split("\n")
    .map(dirname)
    .find(isPoolPath);

/** The pools that what was found borrows from: kept while it stands (object-pool.ts `reclaimPools`). */
export const foundPools = async (): Promise<string[]> => {
  const names = await readdir(workspaceCarriesDir()).catch(
    unlessGone<string[]>([])
  );
  const pools = await Promise.all(
    names
      .filter((name) => name.startsWith(FOUND))
      .map((name) => borrowedBy(heldIn(join(workspaceCarriesDir(), name))))
  );
  return pools.filter((pool) => pool !== undefined);
};

/** What stands at `path`, in words, and whether it is a folder: a link as the link, never what it leads to. */
export const whatStandsAt = async (
  path: string
): Promise<{ holds: string; isFolder: boolean }> => {
  const info = await lstat(path);
  if (info.isDirectory()) {
    const names = await entriesAt(path).catch(() => undefined);
    const listed = names
      ? entryWords(names.map(pathWords))
      : foundWords.unlisted;
    return {
      holds: names?.length === 0 ? foundWords.empty : listed,
      isFolder: true,
    };
  }
  return {
    holds: info.isSymbolicLink()
      ? foundWords.link(pathWords(await readlink(path)))
      : foundWords.file,
    isFolder: false,
  };
};

/** What stands at `path`, where workspace `id`'s clone was cut, moved whole out of the way (the module's doc); where it is now. Thrown, with all of it as it was, when it stays. */
export const setAside = async (
  id: string,
  path: string
): Promise<FoundFolder> => {
  const { holds, isFolder } = await whatStandsAt(path);
  const mounted = isFolder ? await mountsIn(path) : [];
  if (mounted.length > 0) {
    throw new Error(
      foundWords.stays(foundWords.mounted(andList(mounted.map(shown))))
    );
  }
  const time = new Date().toISOString();
  const at = join(
    workspaceCarriesDir(),
    `${FOUND}${shortId(id)}-${time.replaceAll(":", "")}`
  );
  await makeFolder(workspaceCarriesDir(), { mode: 0o700 });
  await makeFolder(at, { exclusive: true, mode: 0o700 });
  try {
    await writeFile(
      readmeOf(at),
      foundWords.readme({
        from: path,
        holds,
        id,
        pool: isFolder ? await borrowedBy(path) : undefined,
        time,
      })
    );
    if (isFolder) {
      // Asked last: whoever began to work in it since keeps it.
      await unusedNow(path);
      await moveEntry(bytesOf(path), bytesOf(heldIn(at)));
    } else {
      await rename(path, heldIn(at));
    }
  } catch (error) {
    await rm(readmeOf(at), { force: true });
    await rmdir(at);
    throw OTHER_DISK.has(errnoCode(error))
      ? new Error(
          foundWords.stays(foundWords.otherDisk(workspaceCarriesDir())),
          { cause: error }
        )
      : error;
  }
  console.info(
    `[workspace] ${id}: ${holds} stood at ${path}, where its clone was cut, and whose that is isn't known: moved whole to ${at}`
  );
  return { at, holds };
};
