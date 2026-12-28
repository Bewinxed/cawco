/**
 * A FILE PUT IN A PLACE, OR TAKEN FROM ONE, ONLY WHERE WHAT STOOD THERE IS
 * WHAT WAS TO GO FOR IT. To look first and rename then loses what someone
 * saves between the two. So the look is at what came out: the new file and
 * the one in its place are exchanged in one rename, and the one that came out
 * is read. Where it is what was to go, it goes. Where it isn't, the two are
 * exchanged back, so the place has again what it had, and that is said
 * ({@link ChangedMeanwhile}). What is there no more can't be looked at, so
 * a new file takes a place only by the rename that replaces nothing, and one
 * to be taken away is moved aside first, and read there.
 *
 * What came out is read to its end, and its size and times once more after
 * that: a program that had it open and wrote into it meanwhile made another
 * of it, which goes back too.
 *
 * A disk that exchanges no names (an exFAT stick, a network share) has what
 * stands there moved aside first, and the new one put where nothing is.
 *
 * Whoever saves over the new file in the moment before the two go back has
 * the later version, which stays, and the one before it is handed to `keep`.
 * No version of anyone's but the caller's own is ever dropped.
 *
 * The name `aside` that the one out of its place has is on the caller's
 * record before the first rename, with what was to go ({@link Place}), so
 * what an agent that ended on the way left is told from that
 * ({@link putRight}).
 */
import { errnoCode } from "@cawco/core/absent";
import { type Folder, halfGone, named } from "./own-tree";
import { versionHere } from "./read-version";
import { NO_FLAG } from "./rename-flags";
import { GONE, saysAs, type Version } from "./version";

/** A path where something else stands than what was to go, or came there on the way: it stays. */
export class ChangedMeanwhile extends Error {
  readonly path: string;
  constructor(path: string, options?: ErrorOptions) {
    super(`${path} changed as it was being landed`, options);
    this.path = path;
  }
}

/** A place in an open folder, and what may go from it. */
export interface Place {
  /** What the one that is out of its place is called there. Nothing is ever put over one that has it. */
  aside: string;
  /** Saves the entry `aside`, which can't go back as someone has put another there by now: it is taken away after. */
  keep: (folder: Folder, aside: string) => Promise<void>;
  /** The path of the tree it is, for words. */
  path: string;
  /** What is to go, as it was read; {@link GONE} for nothing. */
  stands: Version;
  to: string;
}

/** What `entry` is now; undefined where it can't be read, or is being written: then it is no version anyone knows, and stays whole. */
const readHere = async (
  folder: Folder,
  entry: string,
  { path }: Place
): Promise<Version | undefined> => {
  try {
    return await versionHere(folder, entry, path);
  } catch {
    // Said by whoever reads it to show it.
  }
};

/** Whether `version` says what `mine` does: the caller's own, by its content, as it gets its permissions last on some disks (own-tree.ts `Says.guard`). */
const isMine = (version: Version | undefined, mine: Version): boolean =>
  version !== undefined && saysAs(version, mine);

const isGone = (error: unknown): boolean => errnoCode(error) === "ENOENT";

/** `entry` called `to`, which nothing is; false where something came there. */
const isPutNew = async (
  folder: Folder,
  entry: string,
  to: string
): Promise<boolean> => {
  try {
    await named(folder, entry, to, true);
    return true;
  } catch (error) {
    if (errnoCode(error) === "EEXIST") {
      return false;
    }
    throw error;
  }
};

/** What is `aside` called what it was, or, where another is by now, kept. */
const goesBack = async (folder: Folder, place: Place): Promise<void> => {
  const { aside, keep, to } = place;
  if (!(await isPutNew(folder, aside, to))) {
    await keep(folder, aside);
    await folder.unlink(aside);
  }
};

/** What came out of the place, now `aside`, exchanged back with `mine`, the caller's own there. */
const goesBackFor = async (
  folder: Folder,
  place: Place,
  mine: Version
): Promise<void> => {
  const { aside, keep, to } = place;
  try {
    await folder.exchange(aside, to);
    if (isMine(await readHere(folder, aside, place), mine)) {
      await halfGone(folder, aside);
      return;
    }
    // Somebody saved over the caller's: theirs is the later.
    await folder.exchange(aside, to);
  } catch (error) {
    if (!isGone(error)) {
      throw error;
    }
    await goesBack(folder, place);
    return;
  }
  await keep(folder, aside);
  await folder.unlink(aside);
};

/** Refuses a folder in the place: it is no version of a file, and is not moved for a look. */
const requireNoFolder = async (
  folder: Folder,
  { path, to }: Place
): Promise<void> => {
  if ((await folder.stat(to))?.isDirectory()) {
    throw new ChangedMeanwhile(path);
  }
};

/** The whole entry `half` of `folder`, which is `mine`, in its `place`, for what is to go; where something else stands, that stays, `half` goes, and it throws {@link ChangedMeanwhile}. */
export const putWhere = async (
  folder: Folder,
  half: string,
  mine: Version,
  place: Place
): Promise<void> => {
  const { aside, path, stands, to } = place;
  try {
    if (stands === GONE) {
      if (!(await isPutNew(folder, half, to))) {
        throw new ChangedMeanwhile(path);
      }
      return;
    }
    await requireNoFolder(folder, place);
    // By its other name before the exchange: what has the first is the caller's own, always.
    await named(folder, half, aside, true);
    const refused = await notExchanged(folder, place, mine);
    if (refused !== undefined) {
      await folder.rename(aside, half, false);
      if (!NO_FLAG.has(errnoCode(refused))) {
        throw isGone(refused)
          ? new ChangedMeanwhile(path, { cause: refused })
          : refused;
      }
      await putPast(folder, half, place);
      return;
    }
  } catch (error) {
    await halfGone(folder, half);
    throw error;
  }
  if ((await readHere(folder, aside, place)) !== stands) {
    await goesBackFor(folder, place, mine);
    throw new ChangedMeanwhile(path);
  }
  await folder.unlink(aside);
};

/** What `mine`, now `aside`, exchanged with what stands in its place; answers the error where the two were not. A share may say it failed once it was done, so what is `aside` then says which. */
const notExchanged = async (
  folder: Folder,
  place: Place,
  mine: Version
): Promise<unknown> => {
  try {
    await folder.exchange(place.aside, place.to);
  } catch (error) {
    return isMine(await readHere(folder, place.aside, place), mine)
      ? error
      : undefined;
  }
};

/** {@link putWhere} on a disk that exchanges no two names. */
const putPast = async (
  folder: Folder,
  half: string,
  place: Place
): Promise<void> => {
  const { aside, keep, path, to } = place;
  if (!(await isAside(folder, place))) {
    throw new ChangedMeanwhile(path);
  }
  let isPut: boolean;
  try {
    isPut = await isPutNew(folder, half, to);
  } catch (error) {
    await goesBack(folder, place);
    throw error;
  }
  if (!isPut) {
    await keep(folder, aside);
    await folder.unlink(aside);
    throw new ChangedMeanwhile(path);
  }
  await folder.unlink(aside);
};

/** What is to go from `place` moved aside; false where nothing is there any more. Anything else goes back, and throws. */
const isAside = async (folder: Folder, place: Place): Promise<boolean> => {
  const { aside, path, stands, to } = place;
  await requireNoFolder(folder, place);
  try {
    await named(folder, to, aside, true);
  } catch (error) {
    if (isGone(error)) {
      return false;
    }
    throw error;
  }
  if ((await readHere(folder, aside, place)) !== stands) {
    await goesBack(folder, place);
    throw new ChangedMeanwhile(path);
  }
  return true;
};

/** What is to go from `place` gone, whoever took it; anything else stays, and it throws {@link ChangedMeanwhile}. */
export const takeWhere = async (
  folder: Folder,
  place: Place
): Promise<void> => {
  if (await isAside(folder, place)) {
    await folder.unlink(place.aside);
  }
};

/**
 * What an agent that ended in {@link putWhere}, `mine` what it was putting
 * there, or in {@link takeWhere}, `mine` undefined, left of `place` put right:
 * what was to go goes once the other is in its place, and anything else goes
 * back or is kept.
 */
export const putRight = async (
  folder: Folder,
  place: Place,
  mine: Version | undefined
): Promise<void> => {
  const { aside, stands, to } = place;
  if (!(await folder.stat(aside))) {
    return;
  }
  const out = await readHere(folder, aside, place);
  const now = await readHere(folder, to, place);
  if (mine !== undefined && out === mine && now !== mine) {
    // It never came to its place, or went back.
    await halfGone(folder, aside);
    return;
  }
  const isThere = mine !== undefined && isMine(now, mine);
  if (out === stands && (mine === undefined || isThere)) {
    await folder.unlink(aside);
  } else if (isThere) {
    await goesBackFor(folder, place, mine);
  } else if (mine !== undefined && isMine(out, mine)) {
    await halfGone(folder, aside);
  } else {
    await goesBack(folder, place);
  }
};
