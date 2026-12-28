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
 * What came out is still written by a program that had it open, and what is
 * written after the look would go with it. So nothing is dropped, or saved
 * and then dropped, before the system says that nobody has it open to write
 * and holds off whoever would ({@link went}, file-lease.ts). With a program
 * at it, it goes back to its place, and the caller is told ({@link NotOwn}
 * "open"). Where the system doesn't tell, on macOS, on a share, for a file of
 * another account's, it stays beside its place until the caller's work is
 * done, and is read once more before it goes ({@link Place.later}).
 *
 * What can be lost all the same, and nothing here says so:
 *
 * - Linux: what a program writes that had looked the file up by its name
 *   before it was moved, and opens it only between the last question to the
 *   system and the unlink that is the very next call.
 * - Where the system doesn't tell: what a program that had the file open
 *   before it was moved writes in it after the second read. On a share that
 *   is any machine's program, and what one has written by then and not sent
 *   to the server yet is not in the second read either.
 * - Everywhere: an access list or an attribute (a Finder tag) someone gave the
 *   file. A version is its content and its permissions (version.ts), so with
 *   those alone changed the file is still what was to go, and they go with it.
 *
 * Whoever saves by a rename, as most editors do, or opens the file by its
 * name once it was moved, is in neither of the first two.
 *
 * A disk that exchanges no names (an exFAT stick, a network share) has what
 * stands there moved aside first, and the new one put where nothing is. One
 * with no way at all to put a file only where nothing is gets none
 * (own-tree.ts `named`).
 *
 * Whoever saves over the new file in the moment before the two go back has
 * the later version, which stays, and the one before it is handed to `keep`.
 *
 * The name `aside` that the one out of its place has is on the caller's
 * record before the first rename, with what was to go ({@link Place}), so
 * what an agent that ended on the way left is told from that
 * ({@link putRight}).
 */
import { errnoCode } from "@cawco/core/absent";
import { whileLeased } from "./file-lease";
import { type Folder, halfGone, NotOwn, named, setAside } from "./own-tree";
import { versionHere } from "./read-version";
import { NO_FLAG } from "./rename-flags";
import { steady } from "./steady";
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
  /** Saves the entry `aside`, which can't go back as someone has put another there by now, and has that on the caller's record: it is taken away after. */
  keep: (folder: Folder, aside: string) => Promise<void>;
  /** Told of the entry `aside`, which is to go and says `was`, where nothing tells whether a program still writes in it: the caller looks at it once more when all else is done ({@link dropLate}). */
  later: (was: Version | undefined) => void;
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
  { path }: Pick<Place, "path">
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

/** What became of the entry `aside` that was to go: it is `gone`; or it stays, as it is no version that goes (`other`), or as a program has it open to write (`open`). */
type Went = "gone" | "open" | "other";

/**
 * What is `aside` gone, where `isToGo` says so of what it is: read, and
 * `first` done, and it taken away, while nobody else writes in it (file-lease.ts).
 * Where the system doesn't tell, it goes {@link Place.later}. The one way
 * anything out of its place is dropped.
 */
const went = (
  folder: Folder,
  place: Place,
  isToGo: (version: Version | undefined) => boolean,
  first?: () => Promise<void>
): Promise<Went> =>
  whileLeased(folder, place.aside, async (lease) => {
    if (lease === "open") {
      return "open";
    }
    const version = await readHere(folder, place.aside, place);
    if (!isToGo(version)) {
      return "other";
    }
    await first?.();
    if (!lease) {
      place.later(version);
      return "gone";
    }
    if (!lease.isWhole()) {
      return "open";
    }
    await folder.unlink(place.aside);
    return "gone";
  });

/** What is `aside` saved, as it can't go back, and gone. One that a program goes on writing stays there, on the caller's record: that throws. */
export const keepAside = async (
  folder: Folder,
  place: Place
): Promise<void> => {
  const { aside, keep, path } = place;
  const isKept = (): Promise<void> => keep(folder, aside);
  try {
    await steady(async () => {
      if ((await went(folder, place, () => true, isKept)) === "open") {
        throw new NotOwn(path, "open");
      }
    });
  } catch (error) {
    if (error instanceof NotOwn && error.why === "open") {
      // Not to be tried from the start: what is out of its place is the next landing's to put right.
      throw Object.assign(new Error(error.message, { cause: error }), {
        code: "EBUSY",
      });
    }
    throw error;
  }
};

/** What {@link Place.later} was told of, which said `was`, read once more and gone: what someone wrote in it since is saved first. */
export const dropLate = async (
  folder: Folder,
  place: Pick<Place, "aside" | "keep" | "path">,
  was: Version | undefined
): Promise<void> => {
  const { aside, keep } = place;
  if (!(await folder.stat(aside))) {
    return;
  }
  if (was === undefined || (await readHere(folder, aside, place)) !== was) {
    await keep(folder, aside);
  }
  await folder.unlink(aside);
};

/** Why what stood in the place is there still. */
const stays = (came: "open" | "other", path: string): Error =>
  came === "open" ? new NotOwn(path, "open") : new ChangedMeanwhile(path);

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
  if (!(await isPutNew(folder, place.aside, place.to))) {
    await keepAside(folder, place);
  }
};

/** What came out of the place, now `aside`, exchanged back with `mine`, the caller's own there. */
const goesBackFor = async (
  folder: Folder,
  place: Place,
  mine: Version
): Promise<void> => {
  const { aside, to } = place;
  try {
    await folder.exchange(aside, to);
    const came = await went(folder, place, (version) => isMine(version, mine));
    if (came === "gone") {
      return;
    }
    // Somebody saved over the caller's, or is about to: theirs is the later.
    await folder.exchange(aside, to);
  } catch (error) {
    if (isGone(error)) {
      await goesBack(folder, place);
      return;
    }
    // Where no two are exchanged, the caller's stays in the place.
    if (!NO_FLAG.has(errnoCode(error))) {
      throw error;
    }
  }
  await keepAside(folder, place);
};

/** Refuses a folder in the place: it is no version of a file, and is not moved for a look. And a file that a program has open to write: it would only go back. */
const requireFree = async (
  folder: Folder,
  { path, to }: Place
): Promise<void> => {
  if ((await folder.stat(to))?.isDirectory()) {
    throw new ChangedMeanwhile(path);
  }
  const isOpen = (lease: unknown): Promise<boolean> =>
    Promise.resolve(lease === "open");
  if (await whileLeased(folder, to, isOpen)) {
    throw stays("open", path);
  }
};

/** The whole entry `half` of `folder`, which is `mine`, in its `place`, for what is to go; where something else stands, that stays, `half` goes, and it throws {@link ChangedMeanwhile}, or a {@link NotOwn} where a program has it open to write. */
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
    await requireFree(folder, place);
    // By its other name before the exchange: what has the first is the caller's own, always. A disk that puts nothing in a place safely says so here, with nothing moved.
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
  const came = await went(folder, place, (version) => version === stands);
  if (came !== "gone") {
    await goesBackFor(folder, place, mine);
    throw stays(came, path);
  }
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
  const { aside, keep, path, stands, to } = place;
  if (!(await isAside(folder, place))) {
    throw new ChangedMeanwhile(path);
  }
  /** Whether the new one is in the place; none while that was not tried. */
  const put: { is?: boolean } = {};
  let came: Went;
  try {
    came = await went(
      folder,
      place,
      (version) => version === stands,
      async () => {
        put.is = await isPutNew(folder, half, to);
        if (!put.is) {
          await keep(folder, aside);
        }
      }
    );
  } catch (error) {
    if (put.is === undefined) {
      await goesBack(folder, place);
    }
    throw error;
  }
  if (came !== "gone" && put.is === undefined) {
    await goesBack(folder, place);
    throw stays(came, path);
  }
  if (came !== "gone") {
    await keepAside(folder, place);
  }
  if (!put.is) {
    throw new ChangedMeanwhile(path);
  }
};

/** What stands in `place` moved aside; false where nothing is there any more. */
const isAside = async (folder: Folder, place: Place): Promise<boolean> => {
  await requireFree(folder, place);
  try {
    await setAside(folder, place.to, place.aside);
    return true;
  } catch (error) {
    if (isGone(error)) {
      return false;
    }
    throw error;
  }
};

/** What is to go from `place` gone, whoever took it; anything else stays, and it throws {@link ChangedMeanwhile}, or a {@link NotOwn} where a program has it open to write. */
export const takeWhere = async (
  folder: Folder,
  place: Place
): Promise<void> => {
  if (!(await isAside(folder, place))) {
    return;
  }
  const came = await went(folder, place, (version) => version === place.stands);
  if (came !== "gone") {
    await goesBack(folder, place);
    throw stays(came, place.path);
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
  const isThere = mine !== undefined && isMine(now, mine);
  // The caller's own: it never came to its place, or went back.
  const isOwn =
    mine !== undefined &&
    isMine(out, mine) &&
    (!isThere || (out === mine && now !== mine));
  const isPast = out === stands && (mine === undefined || isThere);
  if (
    (isOwn || isPast) &&
    (await went(folder, place, (version) => version === out)) === "gone"
  ) {
    return;
  }
  if (isThere) {
    await goesBackFor(folder, place, mine);
  } else {
    await goesBack(folder, place);
  }
};
