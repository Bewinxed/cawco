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
 * Only a disk of this machine's own is asked ({@link OWN_DISKS}). On a share
 * the answer means something else: NFS and SMB refuse a lease, with the same
 * EAGAIN, wherever the server lent the file to nobody
 * (fs/nfs/nfs4proc.c `nfs4_add_lease`, fs/smb/client/cifsfs.c
 * `cifs_setlease`), and a disk that a program serves (FUSE, sshfs among them)
 * gives one that knows nothing of who else reaches the files
 * (fs/fuse/file.c, `generic_setlease`).
 *
 * So nothing tells it there, nor of a file of another account's, nor on
 * macOS, whose own leases (`F_SETLEASE`, <sys/fcntl.h>) the system gives to
 * Apple's programs alone (xnu bsd/vfs/vfs_subr.c `allow_setlease`:
 * `com.apple.private.vfs.file-leases`, else EPERM).
 */
import { dlopen, FFIType, read } from "bun:ffi";
import { statfs } from "node:fs/promises";
import { type Folder, READ } from "./own-tree";

/** What fcntl(2) is asked (asm-generic/fcntl.h, linux/fcntl.h). */
const F_SETSIG = 10;
const F_SETLEASE = 1024;
const F_GETLEASE = 1025;
const F_RDLCK = 0;
/** `errno` of a file that is open to write, on a disk of this machine's own. */
const EAGAIN = 11;
/**
 * The file systems on which every program that can write a file does so
 * through this machine's kernel, as statfs(2) numbers them (linux/magic.h;
 * NTFS's and JFS's as fs/ntfs3/super.c and statfs(2) have them, ZFS's as
 * coreutils' stat.c): ext2 to ext4, btrfs, XFS, F2FS, bcachefs, ZFS, JFS,
 * exFAT, FAT, NTFS, tmpfs. Any other is taken not to be one: NFS, SMB, FUSE,
 * 9P, AFS, Ceph, a cluster's (GFS2, OCFS2), and whatever comes after them.
 */
const OWN_DISKS: ReadonlySet<number> = new Set([
  0xef_53, 0x91_23_68_3e, 0x58_46_53_42, 0xf2_f5_20_10, 0xca_45_1a_4e,
  0x2f_c1_2f_c1, 0x31_53_46_4a, 0x20_11_ba_b0, 0x4d_44, 0x73_66_74_6e,
  0x01_02_19_94,
]);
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

/** Whether the open file `fd` is on one of {@link OWN_DISKS}: asked of the file itself, as another disk may be mounted at its path by then. */
const isOnOwnDisk = async (fd: number): Promise<boolean> => {
  if (process.platform !== "linux") {
    return false;
  }
  const disk = await statfs(`/proc/self/fd/${fd}`).catch(() => undefined);
  return disk !== undefined && OWN_DISKS.has(disk.type);
};

/** A lease on the open file `fd`, which goes as that is closed; `open`, a program has the file open to write; undefined, nothing tells. */
const leaseOn = async (fd: number): Promise<Lease | "open" | undefined> => {
  if (!(await isOnOwnDisk(fd))) {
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
    return await act(await leaseOn(file.fd));
  } finally {
    await file.close();
  }
};
