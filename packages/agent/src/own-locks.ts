/**
 * What keeps an entry of a tree from being renamed or taken away on macOS
 * whatever its permissions say, by an open file, or by its name in an open
 * folder: Locked and append-only (chflags(2)) and an access list that denies
 * something (acl(3)). A rename counts as a deletion of the old name. A file
 * may have a list from the moment it is made: a folder hands its own down to
 * what comes into it, a clone among it (clonefile(2)).
 *
 * file-locks.ts does the same by path, for a tree nobody writes in meanwhile.
 * Here one may: no call follows a link, and none has to open the entry, which
 * its list may forbid to its owner too. It may forbid even that its owner
 * reads the list, or asks what the entry is; that both are changed it can't
 * (xnu bsd/vfs/vfs_subr.c `vnode_authorize_simple`: of an entry's rights its
 * owner is always given `KAUTH_VNODE_WRITE_SECURITY`, and no other).
 *
 * getattrlistat(2) and setattrlistat(2) (<unistd.h>, <sys/attr.h>), and
 * fgetattrlist(2) and fsetattrlist(2) of an open file, take and answer a list
 * as `struct kauth_filesec` (<sys/kauth.h>); one of `KAUTH_FILESEC_NOACL`
 * entries takes it off (xnu bsd/vfs/vfs_attrlist.c `setattrlist_internal`).
 *
 * Linux has neither for a person to set, and nothing here does anything there.
 */
import { dlopen, FFIType, ptr, read as readAt } from "bun:ffi";
import { denies, isFixed, withoutFixed } from "./file-locks";
import { nameBytes } from "./text-names";

/** What of an entry's flags and access list forbids something, each undefined where it doesn't. */
export interface Guard {
  flags: number | undefined;
  /** As {@link Found.list} is read. */
  list: Buffer | undefined;
}

const isDarwin = process.platform === "darwin";

const open = () =>
  dlopen("libSystem.B.dylib", {
    fgetattrlist: {
      args: [
        FFIType.i32,
        FFIType.ptr,
        FFIType.ptr,
        FFIType.u64,
        FFIType.u32,
      ] as const,
      returns: FFIType.i32,
    },
    fsetattrlist: {
      args: [
        FFIType.i32,
        FFIType.ptr,
        FFIType.ptr,
        FFIType.u64,
        FFIType.u32,
      ] as const,
      returns: FFIType.i32,
    },
    getattrlistat: {
      args: [
        FFIType.i32,
        FFIType.ptr,
        FFIType.ptr,
        FFIType.ptr,
        FFIType.u64,
        FFIType.u64,
      ] as const,
      returns: FFIType.i32,
    },
    __error: { args: [] as const, returns: FFIType.ptr },
    setattrlistat: {
      args: [
        FFIType.i32,
        FFIType.ptr,
        FFIType.ptr,
        FFIType.ptr,
        FFIType.u64,
        FFIType.u32,
      ] as const,
      returns: FFIType.i32,
    },
  }).symbols;
let opened: ReturnType<typeof open> | undefined;
const system = (): ReturnType<typeof open> => {
  opened ??= open();
  return opened;
};

/** `errno` of a call the system refuses: EPERM, EACCES. */
const REFUSED: ReadonlySet<number> = new Set([1, 13]);

/** A path is from the folder this process is in, or from the root (sys/fcntl.h `AT_FDCWD`). */
export const BY_PATH = -2;

/** `ATTR_CMN_FLAGS` and `ATTR_CMN_EXTENDED_SECURITY` (<sys/attr.h>). */
const FLAGS = 0x4_00_00;
const SECURITY = 0x40_00_00;
/** `FSOPT_NOFOLLOW`: a link itself. */
const NOFOLLOW = 1;
/** `struct attrlist`: `ATTR_BIT_MAP_COUNT` and a word unused, `commonattr`, then four more words. */
const asking = (common: number): Uint32Array =>
  new Uint32Array([5, common, 0, 0, 0, 0]);

/** An answer is its length, the flags, and where the list is: how far from here (`struct attrreference`), and how long. */
const FLAGS_AT = 4;
const LIST_AT = 8;
/** Room for the longest list there is: `KAUTH_ACL_MAX_ENTRIES`, 128 of 24 bytes. */
const ANSWER_BYTES = 4096;

/** `struct kauth_filesec` with no list: its magic number and, past two ids of 16 bytes, `KAUTH_FILESEC_NOACL`. */
const noList = (): Buffer => {
  const none = Buffer.alloc(44);
  none.writeUInt32LE(0x01_2c_c1_6d, 0);
  none.writeUInt32LE(0xff_ff_ff_ff, 36);
  return none;
};

/** What an entry has, undefined where its disk keeps none or it is gone. */
interface Found {
  flags: number;
  /** Its access list, a `struct kauth_filesec`; undefined with none. */
  list: Buffer | undefined;
}

/** What a call said of an entry in `answer`, `code` what the call answered; `closed` for one whose list lets nobody ask. */
const foundIn = (
  answer: Buffer,
  code: number
): Found | "closed" | undefined => {
  if (code !== 0) {
    const at = system().__error();
    return at && REFUSED.has(readAt.i32(at, 0)) ? "closed" : undefined;
  }
  const from = LIST_AT + answer.readInt32LE(LIST_AT);
  const size = answer.readUInt32LE(LIST_AT + 4);
  return {
    flags: answer.readUInt32LE(FLAGS_AT),
    list:
      size > 0 ? Buffer.from(answer.subarray(from, from + size)) : undefined,
  };
};

/** `value` as a call takes it: flags as they are, a list by where it is, after that. */
const given = (value: Buffer | number): Buffer => {
  if (typeof value === "number") {
    const flags = Buffer.alloc(4);
    flags.writeUInt32LE(value, 0);
    return flags;
  }
  const at = Buffer.alloc(8);
  at.writeInt32LE(at.length, 0);
  at.writeUInt32LE(value.length, 4);
  return Buffer.concat([at, value]);
};

/** The calls about one entry, however it is named. Each says whether it did it. */
interface Entry {
  read: () => Found | "closed" | undefined;
  set: (attribute: number, value: Buffer | number) => boolean;
}

const openFile = (fd: number): Entry => ({
  read: () => {
    const answer = Buffer.alloc(ANSWER_BYTES);
    const asked = asking(FLAGS + SECURITY);
    return foundIn(
      answer,
      system().fgetattrlist(fd, ptr(asked), ptr(answer), answer.length, 0)
    );
  },
  set: (attribute, value) => {
    const asked = asking(attribute);
    const taken = given(value);
    return (
      system().fsetattrlist(fd, ptr(asked), ptr(taken), taken.length, 0) === 0
    );
  },
});

const namedIn = (folder: number, name: string): Entry => {
  const at = Buffer.concat([nameBytes(name), Buffer.from([0])]);
  return {
    read: () => {
      const answer = Buffer.alloc(ANSWER_BYTES);
      const asked = asking(FLAGS + SECURITY);
      return foundIn(
        answer,
        system().getattrlistat(
          folder,
          ptr(at),
          ptr(asked),
          ptr(answer),
          answer.length,
          NOFOLLOW
        )
      );
    },
    set: (attribute, value) => {
      const asked = asking(attribute);
      const taken = given(value);
      return (
        system().setattrlistat(
          folder,
          ptr(at),
          ptr(asked),
          ptr(taken),
          taken.length,
          NOFOLLOW
        ) === 0
      );
    },
  };
};

/** What {@link lifted} takes off is read first, but for an entry that lets nobody ask: then nothing of it can be put back. */
const unlocked = (entry: Entry): Found | undefined => {
  const found = entry.read();
  if (found !== "closed") {
    return found;
  }
  if (!entry.set(SECURITY, noList())) {
    // Locked too, which keeps its list from being changed.
    entry.set(FLAGS, 0);
    entry.set(SECURITY, noList());
  }
  const now = entry.read();
  return now === "closed" ? undefined : now;
};

/** What forbids something of an entry taken off it, `found` as it was read, and answered; undefined when nothing does. What can't be taken off, the step that needs it says. */
const lifted = (
  entry: Entry,
  found: Found | "closed" | undefined
): Guard | undefined => {
  if (!found || found === "closed") {
    return;
  }
  const flags = isFixed(found.flags) ? found.flags : undefined;
  const list = denies(found.list) ? found.list : undefined;
  if (flags === undefined && list === undefined) {
    return;
  }
  // First: nothing else of a Locked entry can be changed.
  if (flags !== undefined) {
    entry.set(FLAGS, withoutFixed(flags));
  }
  if (list) {
    entry.set(SECURITY, noList());
  }
  return { flags, list };
};

/** {@link Guard} taken off the open file or folder `fd`, to be put back ({@link putGuard}). One whose list lets nobody read it keeps it. */
export const liftOpen = (fd: number): Guard | undefined => {
  if (!isDarwin) {
    return;
  }
  const entry = openFile(fd);
  return lifted(entry, entry.read());
};

/** Whatever forbids something taken for good off the entry `name` of the open folder `folder`, or of {@link BY_PATH}, a link's own: for what is CawCo's to take away alone, as what can't be read goes as well. */
export const liftAt = (folder: number, name: string): void => {
  if (isDarwin) {
    const entry = namedIn(folder, name);
    lifted(entry, unlocked(entry));
  }
};

/** What {@link liftOpen} took off the open file or folder `fd` set on it again, the flags last; whether all of it is. */
export const putGuard = (fd: number, { flags, list }: Guard): boolean => {
  const entry = openFile(fd);
  const hasList = list === undefined || entry.set(SECURITY, list);
  return (flags === undefined || entry.set(FLAGS, flags)) && hasList;
};

/** `act` with what forbids something taken off the open file or folder `fd`, and that set on it again whatever comes of it; one that didn't get all of it back is said, by its path `at`. */
export const whileLifted = async (
  fd: number,
  at: string,
  act: () => Promise<void>
): Promise<void> => {
  const guard = liftOpen(fd);
  try {
    await act();
  } finally {
    if (guard && !putGuard(fd, guard)) {
      console.warn(
        `[files] ${at} did not get all of its access list and flags back`
      );
    }
  }
};
