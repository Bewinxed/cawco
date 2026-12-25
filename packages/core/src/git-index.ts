/**
 * Git's index copied, for a git that is to read or change a copy of it
 * (`GIT_INDEX_FILE`) and not the repository's own.
 *
 * With its time: the index holds each file's size and time as git last read
 * it, and git takes a file whose two are the same for unchanged, unless it
 * was written in the moment the index was, or after. That moment is the
 * index file's own time ("racy git", git's Documentation/technical/
 * racy-git.txt). A copy with a time of its own says that every file was read
 * since, so an edit that kept a file's size, made as the index was written,
 * is taken for none; and a copy written back so, by any git after it, for
 * good.
 *
 * The time is read before the copy is made and cut to the millisecond: an
 * earlier one only has git read more files than it must, a later one hides
 * an edit. A shell script copies it with `cp -p`.
 */
import { copyFile, stat, utimes } from "node:fs/promises";

/** The index at `index` copied to `copy` with its time; one that is not there throws, as `copyFile` does. */
export const copyIndex = async (index: string, copy: string): Promise<void> => {
  const { mtimeMs } = await stat(index);
  await copyFile(index, copy);
  const at = Math.floor(mtimeMs) / 1000;
  await utimes(copy, at, at);
};
