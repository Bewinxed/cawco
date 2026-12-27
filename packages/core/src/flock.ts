/**
 * Locks that prove a process alive across pid namespaces: `flock(2)` on a
 * file every party opens by path. A workspace's processes run in a pid
 * namespace of their own, so a pid read from a file names nobody, or
 * someone else, in another workspace or on the host; a file's lock is the
 * same lock wherever it is opened, and the kernel frees it when its holder
 * ends, a SIGKILL included. Users: the fleet's browsers (agent
 * browser/), a workspace's lock (agent workspace.ts), and the git of a push to
 * a repository the hub serves (hub own-repository.ts).
 */
import { dlopen, FFIType } from "bun:ffi";
import { closeSync, constants, fstatSync, openSync, statSync } from "node:fs";
import { until } from "./until";

/** `LOCK_EX | LOCK_NB` (2 | 4, the same on Linux and macOS): take it now or not at all. */
const LOCK_EX_NOW = 6;
/** `LOCK_SH | LOCK_NB` (1 | 4, the same on both). */
const LOCK_SH_NOW = 5;
const LOCK_UN = 8;
/**
 * O_CLOEXEC, which node:fs does not name (Linux's 0o2000000, macOS's
 * 0x1000000): no child a holder starts, however it starts it, keeps the
 * lock past the holder.
 */
const CLOEXEC = process.platform === "darwin" ? 0x1_00_00_00 : 0o200_0000;

interface Libc {
  flock: (fd: number, operation: number) => number;
}
let libc: Libc | undefined;
const loadLibc = (): Libc => {
  libc ??= dlopen(
    process.platform === "darwin" ? "libSystem.B.dylib" : "libc.so.6",
    {
      flock: { args: [FFIType.i32, FFIType.i32], returns: FFIType.i32 },
    }
  ).symbols;
  return libc;
};

/**
 * `path` opened read-write and close-on-exec, made when `create` and
 * missing (never truncated); flag bits apart, so summed.
 */
export const openLockFile = (path: string, create: boolean): number =>
  openSync(
    path,
    constants.O_RDWR + CLOEXEC + (create ? constants.O_CREAT : 0),
    0o666
  );

/**
 * Directory `path` opened read-only and close-on-exec, for its lock: every
 * process that opens the same directory meets the same lock, and nothing is
 * written into it.
 */
export const openDirLock = (path: string): number =>
  openSync(path, constants.O_RDONLY + constants.O_DIRECTORY + CLOEXEC);

/** Takes `fd`'s file's lock now, or answers false: another holds it. */
export const tryLock = (fd: number): boolean =>
  loadLibc().flock(fd, LOCK_EX_NOW) === 0;

/**
 * Takes a share of `fd`'s file's lock now, beside any other share, or answers
 * false: one holds it alone. A child given `fd` as one of its own (a spawn's
 * `stdio`) keeps the share, and so does every process it starts, until the
 * last of them ends: closed here once the child has it (`closeSync`, never
 * {@link unlock}, which lets it go for them all), the share stands for just
 * as long as they live.
 */
export const tryShare = (fd: number): boolean =>
  loadLibc().flock(fd, LOCK_SH_NOW) === 0;

/** How often a wait for a lock another process holds looks again. */
const LOCK_POLL_MS = 100;

/**
 * Takes `fd`'s file's lock once whoever holds it lets it go, waiting at most
 * until `deadline` (epoch ms); answers false when it is still held then. The
 * kernel offers no wait that leaves the event loop running, so it looks every
 * {@link LOCK_POLL_MS}.
 */
export const lockBy = async (fd: number, deadline: number): Promise<boolean> =>
  until(() => tryLock(fd), { deadline, every: LOCK_POLL_MS });

/**
 * Takes `fd`'s file's lock once whoever holds it lets it go, however long
 * that takes: for a lock whose holder lets it go when its work ends, or the
 * kernel does as its process ends. Looked at every {@link LOCK_POLL_MS}, as
 * {@link lockBy}.
 */
export const lockWhenFree = async (fd: number): Promise<void> => {
  await until(() => tryLock(fd), {
    deadline: Number.POSITIVE_INFINITY,
    every: LOCK_POLL_MS,
  });
};

/** Takes a share of `fd`'s file's lock ({@link tryShare}) once nobody holds it alone, however long that takes, as {@link lockWhenFree}. */
export const shareWhenFree = async (fd: number): Promise<void> => {
  await until(() => tryShare(fd), {
    deadline: Number.POSITIVE_INFINITY,
    every: LOCK_POLL_MS,
  });
};

/**
 * Whether `path` still names the file open as `fd`: whoever waited on a lock
 * file its holder deleted holds a lock no newcomer meets, and opens `path`
 * again.
 */
export const isStillAt = (fd: number, path: string): boolean => {
  const at = statSync(path, { throwIfNoEntry: false });
  const held = fstatSync(fd);
  return at?.ino === held.ino && at.dev === held.dev;
};

/** Lets `fd`'s lock go and closes it. */
export const unlock = (fd: number): void => {
  loadLibc().flock(fd, LOCK_UN);
  closeSync(fd);
};
