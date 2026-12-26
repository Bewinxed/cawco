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
import { join } from "node:path";
import { BY_PATH, liftAt, whileLifted } from "./own-locks";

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
 * the tree itself changes. One that can't be opened keeps no other from it:
 * answers why, of the first such.
 */
const ownerMayRemove = async (dir: string): Promise<unknown> => {
  try {
    return await openedAll(dir);
  } catch (error) {
    return error;
  }
};

/** The entry at `path` of such a folder; answers why it can't be opened, when it can't. */
const opened = async (path: string, isFolder: boolean): Promise<unknown> => {
  if (isFolder) {
    return await ownerMayRemove(path);
  }
  // Linux has no lock of a person's to take off.
  if (process.platform === "darwin") {
    return await unlocked(path).then(
      () => undefined,
      (error: unknown) => error
    );
  }
};

const openedAll = async (dir: string): Promise<unknown> => {
  liftAt(BY_PATH, dir);
  const info = await lstat(dir).catch(() => undefined);
  if (!info?.isDirectory()) {
    return;
  }
  if (ownerBits(info.mode) !== 0o7) {
    const mode = permissionBits(info.mode);
    await chmod(dir, mode - ownerBits(mode) * 0o100 + 0o700);
  }
  let first: unknown;
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    // Each of them, whatever the ones before it said.
    const why = await opened(join(dir, entry.name), entry.isDirectory());
    first ??= why;
  }
  return first;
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

/**
 * Removes the tree at `path`, a link there as the link itself; nothing there
 * is no error. A tree with a folder its owner may not write or read (a Go
 * module cache, a layer's `.opencode`), or with a locked entry, has all of
 * them opened to their owner, then goes whole. Any other failure throws.
 */
export const removeTree = async (path: string): Promise<void> => {
  try {
    await rm(path, { recursive: true, force: true });
    return;
  } catch (error) {
    refused(error);
  }
  const closed = await ownerMayRemove(path);
  try {
    await rm(path, { recursive: true, force: true });
  } catch (error) {
    // That one names what stays; `rm` the top of the tree at most.
    throw closed ?? error;
  }
};
