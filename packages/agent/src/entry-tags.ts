/**
 * What an entry of a folder workspace has past its content and permissions
 * (file-attributes.ts, with an access list and a lock: here its tags), as a
 * landing tells the delegate's from the folder's own. A tag is a change of
 * the delegate's by itself, on a file it wrote nothing in too. What a
 * landing sets are the tags the delegate set; the folder's others stay. One
 * the delegate took off stays there, and is said.
 */
import { chmod } from "node:fs/promises";
import { type Bytes, onDisk, permissionsOf, statAt } from "./byte-names";
import {
  accessAttributes,
  attributesOf,
  type FileAttribute,
  isAccess,
  isHeldFast,
  setAttribute,
} from "./file-attributes";
import { locksOf } from "./file-locks";

/** Every tag of what stands at `path`; none for one gone. */
export const tagsAt = (path: Bytes): FileAttribute[] => {
  const locks = locksOf(onDisk(path));
  return [...attributesOf(path), ...(locks ? accessAttributes(locks) : [])];
};

/** The delegate's tags of an entry, and what they are told from. */
interface TagsOf {
  /** What the entry had as the delegate began; undefined where nothing tells. */
  began: readonly FileAttribute[] | undefined;
  /** Whether it is the very entry it began with, so a tag it lacks was taken off: one written anew never had it. */
  isSame: boolean;
  mine: readonly FileAttribute[];
  /** What the folder's has now. */
  theirs: readonly FileAttribute[];
}

/** Of the delegate's tags those to set in the folder, and whether one stays otherwise there: someone changed it too, the delegate took it off, or nothing tells whose it is. */
export const tagsOwed = ({
  isSame,
  mine,
  theirs,
  began,
}: TagsOf): { owed: FileAttribute[]; stays: boolean } => {
  const [has, had, own] = [theirs, began ?? [], mine].map(
    (tags) => new Map(tags)
  );
  const owed: FileAttribute[] = [];
  let stays = false;
  for (const [name, value] of mine) {
    const now = has?.get(name);
    if (now === value || (began && had?.get(name) === value)) {
      continue;
    }
    if (began && now === had?.get(name)) {
      owed.push([name, value]);
    } else {
      stays = true;
    }
  }
  const isOff = theirs.some(
    ([name, value]) => had?.get(name) === value && !own?.has(name)
  );
  return { owed, stays: stays || (isSame && isOff) };
};

/** The tags of the delegate's file that takes the place of the folder's: its own, over those of the folder's that it did not have a say in. An access list goes with the permissions, which are the delegate's. */
export const tagsOver = ({
  isSame,
  mine,
  theirs,
  began,
}: TagsOf): FileAttribute[] => {
  const had = new Map(began);
  const has = new Map(theirs);
  const tags = new Map(
    theirs.filter(([name]) => !(isAccess(name) || (isSame && had.has(name))))
  );
  for (const [name, value] of mine) {
    // One it left as it was is the folder's to have changed.
    const now = had.get(name) === value ? has.get(name) : value;
    if (now !== undefined) {
      tags.set(name, now);
    }
  }
  return [...tags];
};

/** Those of `tags` that a file takes with it into its place, or, with `after`, those that would hold it where it is. */
export const tagsOn = (
  tags: readonly FileAttribute[],
  after: boolean
): FileAttribute[] => tags.filter(([name]) => isHeldFast(name) === after);

/**
 * `tags` set on the file or folder at `path`, and its permissions `mode`, or
 * those it has: writable for that long where its owner may not write it, what
 * says who may do what last. Answers why a tag could not be set; that keeps
 * no other from it, nor the permissions.
 */
export const setTags = async (
  path: Bytes,
  tags: readonly FileAttribute[],
  mode?: number
): Promise<unknown> => {
  const found = await statAt(path);
  if (!(found?.isFile() || found?.isDirectory())) {
    return;
  }
  const has = permissionsOf(found);
  const wanted = mode ?? has;
  let failed: unknown;
  const set = (which: (name: string) => boolean): void => {
    for (const [name, value] of tags.filter(([one]) => which(one))) {
      try {
        setAttribute(path, name, value);
      } catch (error) {
        failed ??= error;
      }
    }
  };
  const isClosed = Math.floor(has / 0o200) % 2 === 0;
  if (isClosed && tags.length > 0) {
    await chmod(onDisk(path), has + 0o200);
  }
  set((name) => !isAccess(name));
  if (wanted !== has || (isClosed && tags.length > 0)) {
    await chmod(onDisk(path), wanted);
  }
  set(isAccess);
  return failed;
};
