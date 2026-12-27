/**
 * The one removal of a tree a workspace wrote: its clone, its scratch dir
 * (its commands' `TMPDIR`), its state dir, its git door's dir, the caches of
 * its own, a stage clone cut again. Any of them may hold folders their
 * owner's own tools made read-only: Go leaves its module cache's folders
 * (`gopath/pkg/mod/**`) read-only, and on 2026-10-23 a discard of a
 * workspace whose scratch dir held one failed with "EACCES:
 * permission denied, rm '/home/you/.cawco/tmp/271eb386'" until a
 * `chmod -R u+w` by hand. CawCo makes one too: the read-only `.opencode`
 * stand-in (core workspace-policy.ts `OPENCODE_DIR`, 0555), in a clone and
 * in a workspace layer's upper, which may hold what was written there. Bun's
 * `rm` names only the top of the tree it was given for a refusal anywhere
 * below it, and removes nothing. On macOS it does not even name the
 * refusal: as Node's rimraf does there, a child it may not unlink or open
 * (EACCES, EPERM) is reported as its folder's ENOTEMPTY (Bun
 * src/runtime/node/node_fs.rs `zig_delete_tree`, "node reports the
 * containing directory's ENOTEMPTY on macOS"). A Mac workspace's scratch dir
 * holds its APFS clones of the host's package stores (host-stores.ts
 * `cloneStores`, modes kept: Go's module cache is read-only by
 * design), and what its installs wrote there; from 2026-12-05 Mac
 * workspaces failed to retire with "ENOTEMPTY: directory not empty, rm
 * '~/.cawco/tmp/<id8>'" on every try, the refusal never reaching the chmod
 * below. There a file or folder Locked in the Finder, or whose access list
 * forbids its deletion, or even that anyone looks at it, refuses too
 * (own-locks.ts).
 */
import { constants } from "node:fs";
import { chmod, lstat, open, readdir, rm, unlink } from "node:fs/promises";
import { join, resolve } from "node:path";
import { errnoCode, isGone } from "@cawco/core/absent";
import { NAMED_AT_MOST, pathWords } from "@cawco/core/path-words";
import { Schema } from "effect";
import { BY_PATH, liftAt, whileLifted } from "./own-locks";
import { inItsFolder } from "./own-tree";
import { folderOf, leafOf, nameIn } from "./text-names";

/**
 * What `rm` answers when a folder on the way refuses its owner: read-only,
 * or unreadable; on macOS, as its folder's ENOTEMPTY. Bun's `rm` tries a
 * folder again itself while something still writes in it (node_fs.rs
 * `need_to_retry`), so an ENOTEMPTY that reaches here is a refusal, or a
 * race the second `rm` below settles.
 */
const REFUSED: ReadonlySet<string> = new Set(
  process.platform === "darwin"
    ? ["EACCES", "EPERM", "ENOTEMPTY"]
    : ["EACCES", "EPERM"]
);

/** A mode's owner bits, and its permission bits (chmod(2)'s whole range). */
const ownerBits = (mode: number): number => Math.floor(mode / 0o100) % 0o10;
const permissionBits = (mode: number): number => mode % 0o1_0000;

// biome-ignore lint/suspicious/noBitwiseOperators: open(2) takes its flags as one bit set
const READ = constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK;

/** The file or link at `path` with nothing that forbids its removal. One with another name goes now, and its own stay with that one: a package's file may be one with the person's store. */
const unlocked = async (path: string): Promise<void> => {
  const found = await lstat(path).catch(() => undefined);
  if (!(found?.isFile() && found.nlink > 1)) {
    liftAt(BY_PATH, path);
    return;
  }
  const file = await open(path, READ);
  try {
    await whileLifted(file.fd, path, () => unlink(path));
  } finally {
    await file.close();
  }
};

/**
 * Everything under `dir` (`dir` too) unlocked, and every folder given its
 * owner's read, write and search bits where it lacks one, each before it is
 * read, so a folder of no read is walked too. A link is never followed: only
 * the tree itself changes. One that can't be opened keeps no other from it;
 * the removal of it says why ({@link takenAway}).
 */
const openToOwner = async (dir: string): Promise<void> => {
  liftAt(BY_PATH, dir);
  const info = await lstat(dir).catch(() => undefined);
  if (!info?.isDirectory()) {
    return;
  }
  if (ownerBits(info.mode) !== 0o7) {
    const mode = permissionBits(info.mode);
    await chmod(dir, mode - ownerBits(mode) * 0o100 + 0o700);
  }
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) {
      await openToOwner(path).catch(() => undefined);
    } else if (process.platform === "darwin") {
      // Linux has no lock of a person's to take off.
      await unlocked(path).catch(() => undefined);
    }
  }
};

/** Whether `error` is `rm`'s refusal by a folder on the way ({@link REFUSED}); any other is thrown. */
const refused = (error: unknown): true => {
  if (!(
    error instanceof Error &&
    "code" in error &&
    typeof error.code === "string" &&
    REFUSED.has(error.code)
  )) {
    throw error;
  }
  return true;
};

/** An entry that could not be removed, by its whole path, and why. */
const LeftSchema = Schema.Struct({ path: Schema.String, why: Schema.String });
type Left = typeof LeftSchema.Type;

/** A tree that went but for the entries `left`, and the folders they are in; its message names the first {@link NAMED_AT_MOST}. */
class TreeLeft extends Schema.TaggedError<TreeLeft>()("TreeLeft", {
  left: Schema.Array(LeftSchema),
  message: Schema.String,
}) {
  constructor(tree: string, left: readonly Left[]) {
    const named = left
      .slice(0, NAMED_AT_MOST)
      .map(({ path, why }) => `${pathWords(path)} (${why})`)
      .join(", ");
    const past = left.length - NAMED_AT_MOST;
    const more = past > 0 ? ` and ${past} more` : "";
    super({
      left,
      message: `${left.length === 1 ? "1 entry" : `${left.length} entries`} of ${tree} could not be removed, and the rest is gone: ${named}${more}`,
    });
  }
}

/**
 * The entry `path` of the folder `root` gone, a folder with all that is in
 * it, one entry at a time: one that can't be removed stays, with the folders
 * it is in, and keeps no other. Answers each that stays. A link on the way
 * is never followed (own-tree.ts `inItsFolder`).
 */
const takenAway = async (root: string, path: string): Promise<Left[]> => {
  try {
    const found = await inItsFolder(root, path, false, (folder, entry) =>
      folder.stat(entry)
    );
    if (!found?.isDirectory()) {
      await inItsFolder(root, path, false, (folder, entry) =>
        folder.unlink(entry)
      );
      return [];
    }
    const left: Left[] = [];
    // The folder itself, by any name in it.
    for (const name of await inItsFolder(
      root,
      nameIn(path, "_"),
      false,
      (folder) => folder.list()
    )) {
      left.push(...(await takenAway(root, nameIn(path, name))));
    }
    if (left.length === 0) {
      await inItsFolder(root, path, false, (folder, entry) =>
        folder.removeFolder(entry)
      );
    }
    return left;
  } catch (error) {
    return isGone(error)
      ? []
      : [
          {
            path: nameIn(root, path),
            why:
              errnoCode(error) ??
              (error instanceof Error ? error.message : String(error)),
          },
        ];
  }
};

/**
 * Removes the tree at `path`, a link there as the link itself; nothing there
 * is no error. A tree with a folder its owner may not write or read (a Go
 * module cache, a layer's `.opencode`), or with a locked entry, has all of
 * them opened to their owner, then goes whole. Where an entry can't be
 * removed even so, everything else goes, and a {@link TreeLeft} names what
 * stays: it is thrown, since who asked goes on as if the path were free. Any
 * other failure throws.
 */
export const removeTree = async (path: string): Promise<void> => {
  try {
    await rm(path, { recursive: true, force: true });
    return;
  } catch (error) {
    refused(error);
  }
  await openToOwner(path).catch(() => undefined);
  try {
    await rm(path, { recursive: true, force: true });
    return;
  } catch (error) {
    refused(error);
  }
  const whole = resolve(path);
  const left = await takenAway(folderOf(whole), leafOf(whole));
  if (left.length > 0) {
    throw new TreeLeft(path, left);
  }
};
