/**
 * Whether a word of a program's command names something in a folder
 * (folder-use.ts), by what the word leads to on the disk as that program
 * sees it: from the program's own working folder, inside its own mounts,
 * every link in every part of it followed, and each folder on the way told
 * by its device and inode. So `python run.py`, a script behind a linked
 * folder, a path a sandbox has under another name and one typed in another
 * case on a Mac all lead where they lead.
 *
 * The walk is lstat(2) and readlink(2) alone, a part at a time. Not
 * realpath(3): on macOS that opens the file, and macOS asks the person
 * before anything of theirs in Documents or Downloads is opened; and on
 * Linux it would take a link's target in this process's mounts, not the
 * program's. Nothing on another computer's disk is asked, which may never
 * answer and would hold the agent with it ({@link Eyes.isRemote}).
 */
import { lstatSync, readlinkSync } from "node:fs";
import { type Bytes, onDisk } from "./byte-names";

/** What stands at a path: a link and where it leads, or anything else and whether it is the folder looked for. */
type Entry = { link: Bytes } | { isIt: boolean };

/** The folder looked for, by what it is on the disk. */
export interface Place {
  dev: bigint;
  ino: bigint;
}

/** A disk as some program sees it. */
export interface Eyes {
  /** What stands before a full path of the program's for this process to reach it: none where the two see the same. */
  base: string;
  /** Whether a path is on another computer's disk, or one a program answers for (FUSE), which is asked nothing: never on the folder's own disk or on the way to it. */
  isRemote: (path: Bytes) => boolean;
  /** Each path looked at, by its name without a link in it: programs that see one disk the same way share it. */
  known: Map<Bytes, Entry | undefined>;
}

/** The longest path a call takes, its end included (Linux <linux/limits.h>, macOS <sys/syslimits.h>): a longer word names nothing. */
// @limit external: PATH_MAX is 4096 on Linux (<linux/limits.h>) and 1024 on macOS (<sys/syslimits.h>)
const PATH_MAX = process.platform === "darwin" ? 1024 : 4096;

/** How many links one path is followed through before the system answers ELOOP. */
// @limit external: 40 on Linux (path_resolution(7)), 32 on macOS (<sys/param.h> MAXSYMLINKS)
const LINKS_AT_MOST = process.platform === "darwin" ? 32 : 40;

/** The folder `path` is in, `/` in itself. */
const above = (path: Bytes): Bytes =>
  path.slice(0, path.lastIndexOf("/")) || "/";

/** `name` in the folder `dir`. */
const below = (dir: Bytes, name: Bytes): Bytes =>
  dir === "/" ? `/${name}` : `${dir}/${name}`;

/** What stands at `path`, a full path with no link in it but at its end; undefined for nothing this process may look at. */
const look = (path: Bytes, place: Place, eyes: Eyes): Entry | undefined => {
  if (eyes.known.has(path)) {
    return eyes.known.get(path);
  }
  let entry: Entry | undefined;
  if (!eyes.isRemote(path)) {
    const at = onDisk(`${eyes.base}${path}`);
    try {
      const found = lstatSync(at, { bigint: true });
      entry = found.isSymbolicLink()
        ? { link: readlinkSync(at, { encoding: "buffer" }).toString("latin1") }
        : { isIt: found.dev === place.dev && found.ino === place.ino };
    } catch {
      // Nothing there, or nothing this process may look at.
    }
  }
  eyes.known.set(path, entry);
  return entry;
};

/** Whether `path`, a full path with no link in it, is the folder or in it. */
const isIn = (path: Bytes, place: Place, eyes: Eyes): boolean => {
  for (let at = path; ; at = above(at)) {
    const entry = look(at, place, eyes);
    if (entry && "isIt" in entry && entry.isIt) {
      return true;
    }
    if (at === "/") {
      return false;
    }
  }
};

/**
 * Whether `word` leads into the folder `place`, for a program that sees the
 * disk as `eyes` has it and works in `cwd`, a full path; undefined when
 * that is not known, and then only a full path is followed. The last part
 * may not be there (yet, or any more): the folder it would be in is.
 */
const leadsInto = (
  word: Bytes,
  cwd: Bytes | undefined,
  place: Place,
  eyes: Eyes
): boolean => {
  const from = word.startsWith("/") ? "/" : cwd;
  if (!(word && from) || word.length >= PATH_MAX) {
    return false;
  }
  let at = from;
  let links = 0;
  // Last first: what is still to be walked.
  const parts = word.split("/").reverse();
  for (let part = parts.pop(); part !== undefined; part = parts.pop()) {
    if (part === "" || part === ".") {
      continue;
    }
    if (part === "..") {
      at = above(at);
      continue;
    }
    const next = below(at, part);
    const entry = look(next, place, eyes);
    if (!entry) {
      break;
    }
    if ("isIt" in entry) {
      at = next;
      continue;
    }
    links += 1;
    if (links > LINKS_AT_MOST) {
      return false;
    }
    parts.push(...entry.link.split("/").reverse());
    if (entry.link.startsWith("/")) {
      at = "/";
    }
  }
  // Not even its first part there, it names nothing.
  return at !== cwd && isIn(at, place, eyes);
};

/** Whether any of `words`, a program's command, names something in the folder `place` ({@link leadsInto}): a word whole, or what an option is given with `=` (`--import=./hooks.ts`). */
export const namesInto = (
  words: readonly Bytes[],
  cwd: Bytes | undefined,
  place: Place,
  eyes: Eyes
): boolean =>
  words.some(
    (word) =>
      leadsInto(word, cwd, place, eyes) ||
      (word.includes("=") &&
        leadsInto(word.slice(word.indexOf("=") + 1), cwd, place, eyes))
  );
