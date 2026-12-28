/**
 * WHETHER A PROGRAM HAS A FILE OPEN TO WRITE, asked of the system, and
 * whoever opens it so from then on held off. A file that was moved out of its
 * place is still written by whoever has it open, so to read it once more
 * tells nothing of the write that comes a moment later; this does.
 *
 * Linux: a read lease (fcntl(2) `F_SETLEASE`, F_GETLEASE(2const)). The kernel
 * gives none while anyone has the file open to write or mapped so, itself
 * asked once more after the lease is noted (fs/locks.c `generic_add_lease`,
 * `lease_open_conflict`). While it stands, an open to write waits, 45 s at
 * most (`/proc/sys/fs/lease-break-time`), and the lease then says it is to go
 * ({@link Lease.isWhole}). Who only reads the file is let be. A write lease
 * would be refused for them too, an indexer or a backup among them.
 *
 * Nothing tells it where none is given: a disk that knows no leases, a file
 * of another account's, and macOS, whose own (`F_SETLEASE`, <sys/fcntl.h>)
 * the system gives to Apple's programs alone (xnu bsd/vfs/vfs_subr.c
 * `allow_setlease`: `com.apple.private.vfs.file-leases`, else EPERM). On a
 * share it speaks of the programs on this machine, and of no other.
 */
import { dlopen, FFIType, read } from "bun:ffi";
import { type Folder, READ } from "./own-tree";

/** What fcntl(2) is asked (asm-generic/fcntl.h, linux/fcntl.h). */
const F_SETSIG = 10;
const F_SETLEASE = 1024;
const F_GETLEASE = 1025;
const F_RDLCK = 0;
/** `errno` of a file that is open to write. */
const EAGAIN = 11;
/** What the kernel sends whoever holds a lease that is to go. By itself that is SIGIO, which ends a process that has no handler for it; this one does nothing to one (signal(7), "Ign"). */
const SIGURG = 23;

/** For as long as `act` of {@link whileLeased} runs: nobody writes in the file. */
export interface Lease {
  /** Whether that is so yet, and nobody waits to: false once someone opens it to write. */
  isWhole: () => boolean;
}

const open = () =>
  dlopen("libc.so.6", {
    fcntl: {
      args: [FFIType.i32, FFIType.i32, FFIType.i32] as const,
      returns: FFIType.i32,
    },
    __errno_location: { args: [] as const, returns: FFIType.ptr },
  }).symbols;
let system: ReturnType<typeof open> | undefined;

/** A lease on the open file `fd`, which goes as that is closed; `open`, a program has the file open to write; undefined, nothing tells. */
const leaseOn = (fd: number): Lease | "open" | undefined => {
  if (process.platform !== "linux") {
    return;
  }
  system ??= open();
  const { __errno_location, fcntl } = system;
  if (fcntl(fd, F_SETSIG, SIGURG) !== 0) {
    return;
  }
  if (fcntl(fd, F_SETLEASE, F_RDLCK) !== 0) {
    return read.i32(__errno_location() ?? 0, 0) === EAGAIN ? "open" : undefined;
  }
  return { isWhole: () => fcntl(fd, F_GETLEASE, 0) === F_RDLCK };
};

/** Of a link, which is never written in, only replaced. */
const ALWAYS: Lease = { isWhole: () => true };

/** `act` with the {@link Lease} on the entry `entry` of the open `folder`; with `open`, a program has it open to write; with undefined, nothing tells. */
export const whileLeased = async <T>(
  folder: Folder,
  entry: string,
  act: (lease: Lease | "open" | undefined) => Promise<T>
): Promise<T> => {
  if (!(await folder.stat(entry))?.isFile()) {
    return await act(ALWAYS);
  }
  // One this account may not read is no version anyone knows (place-where.ts).
  const file = await folder.open(entry, READ).catch(() => undefined);
  if (!file) {
    return await act(undefined);
  }
  try {
    return await act(leaseOn(file.fd));
  } finally {
    await file.close();
  }
};
