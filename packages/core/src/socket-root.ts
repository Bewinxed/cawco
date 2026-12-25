/**
 * This agent's socket dir on macOS and the short names under it (a Unix
 * socket path has a small length limit), shared by the fleet paths and
 * sessiond's endpoint.
 */

import { lstatSync, readlinkSync, symlinkSync, unlinkSync } from "node:fs";
import { join } from "node:path";
import { errnoCode } from "./absent";
import { makeFolderSync } from "./folders";
import { darwinSocketRoot } from "./paths/roots";

/**
 * `root`, {@link darwinSocketRoot}, made if it is not there (a restart clears
 * `/private/tmp`) and then taken only as this user's own: a dir, not a link,
 * owned by this uid, with no group or other bits. `/private/tmp` is every
 * local user's to write, so a root someone else made first (to read or stand
 * in for a workspace's doors, or to point a short name elsewhere) is refused
 * in words that say what to remove. Its path.
 */
export const ownSocketRoot = (root: string = darwinSocketRoot()): string => {
  try {
    makeFolderSync(root, { mode: 0o700, exclusive: true });
  } catch (error) {
    if (errnoCode(error) !== "EEXIST") {
      throw error;
    }
  }
  const found = lstatSync(root);
  // biome-ignore lint/suspicious/noBitwiseOperators: a mode's permission bits
  const mode = found.mode & 0o777;
  // Its group and other bits: none.
  const open = mode % 0o100 !== 0;
  if (!found.isDirectory() || found.uid !== process.getuid?.() || open) {
    throw new Error(
      `${root} is not this user's own dir (a ${found.isDirectory() ? "dir" : "link or file"} owned by uid ${found.uid}, mode ${mode.toString(8)}): remove it, and the agent makes it again`
    );
  }
  return root;
};

/**
 * macOS's short name for a dir whose path is too long to hold a socket's:
 * `<root>/<name>` in {@link ownSocketRoot} `root`, a link to `target`, the dir
 * itself staying where it is. A socket bound or reached through it is the
 * file in `target`; only the path string handed to bind() and connect() is
 * short. Made, or made again (a restart clears `/private/tmp`), or pointed
 * back at `target`, before its path is returned, by whichever side asks
 * first. macOS's tmp_cleaner never takes it: it deletes regular files and
 * empty dirs three days old (`find … -type f … -delete`, `-type d … -empty`,
 * https://jrb.nz/posts/tmp-macos/), and a link is neither.
 */
export const shortLink = (
  name: string,
  target: string,
  root: string = darwinSocketRoot()
): string => {
  const link = join(ownSocketRoot(root), name);
  const pointsAt = (): string | undefined => {
    try {
      return readlinkSync(link);
    } catch (error) {
      const code = errnoCode(error);
      if (code === "ENOENT") {
        return;
      }
      if (code === "EINVAL") {
        throw new Error(
          `${link} is not a link (only this user writes ${root}): remove it, and the agent makes the link again`,
          { cause: error }
        );
      }
      throw error;
    }
  };
  const found = pointsAt();
  if (found === target) {
    return link;
  }
  if (found !== undefined) {
    unlinkSync(link);
  }
  try {
    symlinkSync(target, link);
  } catch (error) {
    // Another process made it first: it is right if it names the same dir.
    if (errnoCode(error) !== "EEXIST" || pointsAt() !== target) {
      throw error;
    }
  }
  return link;
};
