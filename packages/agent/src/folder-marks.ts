/**
 * THE ONE RECORD of what the entries of a folder have past their content,
 * kept while the folder is away and set on them again once it is made again:
 * a session's own folder (own-folders.ts), a delegate's clone (carry.ts).
 *
 * It records, of a file or a folder, its permission bits (chmod(2)'s whole
 * range) and its attributes (file-attributes.ts: a Finder tag, an access
 * list, a lock). Content, links, and what is a file and what a folder are
 * not its to say: a commit, a patch or a copy puts those back. A patch holds
 * one permission alone, whether a file is executable, and a folder's not at
 * all.
 *
 * So whatever is made again is made for its owner alone, a file at 600 and a
 * folder at 700, or stands in a folder that is; and {@link putMarks} opens
 * each to what it had. What the record does not name stays as it was made,
 * so it names all that is made closed: {@link marksOf} does for the entries
 * it is given. It is the last step that writes in the folder, before
 * anything runs there: what it sets may let nobody write an entry any more.
 */
import { chmod } from "node:fs/promises";
import { z } from "zod";
import {
  type Bytes,
  namesIn,
  onDisk,
  pathIn,
  permissionsOf,
  type Stat,
  statAt,
} from "./byte-names";
import { tagsAt } from "./entry-tags";
import { isAccess, setAttribute } from "./file-attributes";

/** What entries of a folder have, each by its path in it as bytes, the folder itself by none. */
export const MarksSchema = z.object({
  attributes: z.array(
    z.tuple([z.string(), z.array(z.tuple([z.string(), z.string()]))])
  ),
  modes: z.array(z.tuple([z.string(), z.number()])),
});
export type Marks = z.infer<typeof MarksSchema>;

/** A folder's entry may end in it, as git names one. */
const TRAILING_SLASH = /\/$/u;

/** The folders `path` is in, outermost first. */
const foldersOf = (path: Bytes): Bytes[] =>
  path
    .split("/")
    .slice(0, -1)
    .map((_, at, parts) => parts.slice(0, at + 1).join("/"));

/** Whether the way to `entry` of the folder at `dir` leads through a link, that folder's own name among it: past one, it is no entry of the folder, whatever stands there. */
const isPastLink = async (dir: Bytes, entry: Bytes): Promise<boolean> => {
  for (const folder of entry === "" ? [] : ["", ...foldersOf(entry)]) {
    if ((await statAt(pathIn(dir, folder)))?.isSymbolicLink()) {
      return true;
    }
  }
  return false;
};

/**
 * The {@link Marks} of `entries` of the folder at `dir`: the changed,
 * untracked and ignored paths `git status` lists, or any others. A folder
 * among them is recorded with everything in it, and each with the folders it
 * is in, which a patch makes anew. A link has none; an entry that is gone,
 * or that a link leads to, is left out. `had` says the permissions an entry had where they were
 * changed to read it.
 */
export const marksOf = async (
  dir: Bytes,
  entries: Iterable<Bytes>,
  had: (entry: Bytes) => number | undefined = () => undefined
): Promise<Marks> => {
  const modes = new Map<Bytes, number>();
  const attributes: Marks["attributes"] = [];
  const note = async (entry: Bytes, within: boolean): Promise<void> => {
    const at = pathIn(dir, entry);
    const found = await statAt(at);
    if (!(found?.isFile() || found?.isDirectory())) {
      return;
    }
    if (!modes.has(entry)) {
      modes.set(entry, had(entry) ?? permissionsOf(found));
      const own = tagsAt(at);
      if (own.length > 0) {
        attributes.push([entry, own]);
      }
    }
    if (within && found.isDirectory()) {
      for (const name of await namesIn(at)) {
        await note(pathIn(entry, name), true);
      }
    }
  };
  for (const named of entries) {
    const entry = named.replace(TRAILING_SLASH, "");
    if (await isPastLink(dir, entry)) {
      continue;
    }
    for (const folder of foldersOf(entry)) {
      await note(folder, false);
    }
    await note(entry, true);
  }
  return { attributes, modes: [...modes] };
};

/** Whether a folder's owner may read, write and search it. */
const isOpen = (mode: number): boolean =>
  Math.floor(mode / 0o100) % 0o10 === 0o7;

/** How many folders of the record's folder the entry is under, itself counted: none for that folder. */
const depthOf = (entry: Bytes): number =>
  entry === "" ? 0 : entry.split("/").length;

/**
 * `marks` set again on the entries of the folder at `dir` that are there,
 * whatever permissions they have now. The deepest go first and the folder
 * itself last, as a folder may be closed to its owner too: each gets its
 * attributes, then its permissions, which may let nobody write it, then what
 * says who may do what, as a chmod changes an access list. A folder that
 * stands closed to its owner, by an earlier run of this, is opened to them
 * alone first. An entry's failure stops no other: it stays, or is again,
 * closed to anyone but its owner, and is answered by its path with why. One
 * that a link leads to by now is no entry of the folder: it is left alone,
 * and answered too.
 */
export const putMarks = async (
  dir: Bytes,
  marks: Marks
): Promise<{ entry: Bytes; error: unknown }[]> => {
  const attributes = new Map(marks.attributes);
  const modes = new Map(marks.modes);
  const entries = [...new Set([...modes.keys(), ...attributes.keys()])].sort(
    (a, b) => depthOf(a) - depthOf(b)
  );
  const failed = new Map<Bytes, unknown>();
  const each = async (
    entry: Bytes,
    act: (at: Bytes, found: Stat) => Promise<void> | void
  ): Promise<void> => {
    const at = pathIn(dir, entry);
    try {
      // Read as it is set: what stood on the way a moment ago may not now.
      if (await isPastLink(dir, entry)) {
        throw new Error("a link stands on the way to it, so it was left alone");
      }
      const found = await statAt(at);
      if (found && !found.isSymbolicLink()) {
        await act(at, found);
      }
    } catch (error) {
      failed.set(entry, error);
    }
  };
  for (const entry of entries.filter((one) => modes.has(one))) {
    await each(entry, async (at, found) => {
      if (found.isDirectory() && !isOpen(permissionsOf(found))) {
        await chmod(onDisk(at), 0o700);
      }
    });
  }
  for (const entry of entries.toReversed()) {
    await each(entry, async (at, found) => {
      const had = attributes.get(entry) ?? [];
      const set = (which: (name: string) => boolean): void => {
        for (const [name, value] of had.filter(([one]) => which(one))) {
          setAttribute(at, name, value);
        }
      };
      set((name) => !isAccess(name));
      const mode = modes.get(entry);
      if (mode !== undefined && permissionsOf(found) !== mode) {
        await chmod(onDisk(at), mode);
      }
      try {
        set(isAccess);
      } catch (error) {
        // Its permissions alone would let in whom its list kept out.
        await chmod(onDisk(at), found.isDirectory() ? 0o700 : 0o600);
        throw error;
      }
    });
  }
  return [...failed].map(([entry, error]) => ({ entry, error }));
};
