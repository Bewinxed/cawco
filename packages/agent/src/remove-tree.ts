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
 * `cloneStores`, `cp -c -R`, modes kept: Go's module cache is read-only by
 * design), and what its installs wrote there; from 2026-12-05 Mac
 * workspaces failed to retire with "ENOTEMPTY: directory not empty, rm
 * '~/.cawco/tmp/<id8>'" on every try, the refusal never reaching the chmod
 * below. There a file or folder Locked in the Finder, or whose access list
 * forbids its deletion, refuses too (file-locks.ts).
 */
import { chmod, lstat, readdir, rm } from "node:fs/promises";
import { join } from "node:path";
import { liftLocks } from "./file-locks";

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

/**
 * Everything under `dir` (`dir` too) unlocked, and every folder given its
 * owner's read, write and search bits where it lacks one, each before it is
 * read, so a folder of no read is walked too. A link is never followed: only
 * the tree itself changes.
 */
const ownerMayRemove = async (dir: string): Promise<void> => {
  liftLocks(Buffer.from(dir));
  const info = await lstat(dir).catch(() => undefined);
  if (!info?.isDirectory()) {
    return;
  }
  if (ownerBits(info.mode) !== 0o7) {
    const mode = permissionBits(info.mode);
    await chmod(dir, mode - ownerBits(mode) * 0o100 + 0o700);
  }
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const inner = join(dir, entry.name);
    if (entry.isDirectory()) {
      await ownerMayRemove(inner);
    } else {
      liftLocks(Buffer.from(inner));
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
  await ownerMayRemove(path);
  await rm(path, { recursive: true, force: true });
};
