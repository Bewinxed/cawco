/**
 * What keeps an entry of a person's own from being moved, removed or changed
 * on macOS whatever its permissions say: the flags they set on it
 * (chflags(2): Locked in the Finder is `UF_IMMUTABLE`) and its access list
 * (acl(3)), which may forbid its deletion even to its owner. unlink(2) and
 * rename(2) answer EPERM for the flags and EACCES for the list. Its owner may
 * always change both (xnu bsd/vfs/vfs_subr.c `vnode_authorize_simple`: "If we
 * are the file owner, we automatically have some rights"; a flag of the
 * system's, `SF_*`, takes root), so CawCo takes them off for the one step that needs it and sets
 * them again.
 *
 * Linux has neither for a person to set: its access lists are attributes
 * (file-attributes.ts), and forbid the owner nothing its permissions don't.
 * There every entry has none.
 *
 * Every signature is Apple's published header's: `getattrlist`
 * (<unistd.h>, <sys/attr.h>), `lchflags`, `chmodx_np` (<sys/stat.h>),
 * `acl_*` (<sys/acl.h>), `filesec_*` (<sys/fcntl.h>).
 */
import { dlopen, FFIType, ptr, read } from "bun:ffi";

/** What of an entry's flags and access list a person set. */
export interface Locks {
  /** Its access list, as acl_copy_ext_native(3) writes one. */
  acl: Buffer | undefined;
  /** Its `st_flags`, all of them. */
  flags: number;
}

/** `st_flags` (<sys/stat.h>). Those its owner sets: not to be dumped, Locked, to be appended to only, opaque in a union, hidden. */
const UF_IMMUTABLE = 0x2;
const UF_APPEND = 0x4;
const THEIR_FLAGS: readonly number[] = [
  0x1,
  UF_IMMUTABLE,
  UF_APPEND,
  0x8,
  0x80_00,
];
/** Those that let nobody but the system move or remove it: `UF_DATAVAULT`, `SF_IMMUTABLE`, `SF_APPEND`, `SF_RESTRICTED`, `SF_NOUNLINK`. */
const SYSTEM_FLAGS: readonly number[] = [
  0x80, 0x2_00_00, 0x4_00_00, 0x8_00_00, 0x10_00_00,
];

/** Whether the single bit `bit` (a power of two) is set in the unsigned `bits`. */
const hasBit = (bits: number, bit: number): boolean =>
  Math.floor(bits / bit) % 2 === 1;

/** Those of `flags` a person sets. */
const theirsOf = (flags: number): number =>
  THEIR_FLAGS.reduce((sum, bit) => (hasBit(flags, bit) ? sum + bit : sum), 0);

/** `struct attrlist` (<sys/attr.h>) asking for `ATTR_CMN_OBJTYPE` (0x8) and `ATTR_CMN_FLAGS` (0x40000): `bitmapcount` 5, `reserved`, `commonattr`, then four more words, 24 bytes. */
const ASKED = new Uint32Array([5, 0x4_00_08, 0, 0, 0, 0]);
/** Its answer, each a word, in the order of their bits: the length of it all, the type and the flags. */
const ANSWER_SIZE = 12;
/** `VLNK` (<sys/vnode.h> `enum vtype`). */
const IS_LINK = 5;
/** `FSOPT_NOFOLLOW`: the link itself. */
const NOFOLLOW = 1;
/** `ACL_TYPE_EXTENDED` (<sys/acl.h>). */
const EXTENDED = 0x1_00;
/** `FILESEC_ACL`, and `_FILESEC_REMOVE_ACL` in place of a list (<sys/fcntl.h>). */
const FILESEC_ACL = 5;
const REMOVE_ACL = 1;
/**
 * `struct kauth_filesec` (<sys/kauth.h>), what acl_copy_ext_native(3)
 * writes: `fsec_magic`, two 16-byte ids, `acl_entrycount` and `acl_flags`,
 * then an entry of 24 bytes each: an id, `ace_flags`, whose low four bits
 * are its kind, and `ace_rights`.
 */
const ACL_COUNT = 36;
const ACL_ENTRIES = 44;
const ACL_ENTRY = 24;
const ACE_FLAGS = 16;
const ACE_KINDS = 16;
const ACE_DENY = 2;

const open = () =>
  dlopen("libSystem.B.dylib", {
    getattrlist: {
      args: [
        FFIType.ptr,
        FFIType.ptr,
        FFIType.ptr,
        FFIType.u64,
        FFIType.u32,
      ] as const,
      returns: FFIType.i32,
    },
    lchflags: {
      args: [FFIType.ptr, FFIType.u32] as const,
      returns: FFIType.i32,
    },
    acl_get_link_np: {
      args: [FFIType.ptr, FFIType.i32] as const,
      returns: FFIType.ptr,
    },
    acl_set_link_np: {
      args: [FFIType.ptr, FFIType.i32, FFIType.ptr] as const,
      returns: FFIType.i32,
    },
    acl_size: { args: [FFIType.ptr] as const, returns: FFIType.i64 },
    acl_copy_ext_native: {
      args: [FFIType.ptr, FFIType.ptr, FFIType.i64] as const,
      returns: FFIType.i64,
    },
    acl_copy_int_native: {
      args: [FFIType.ptr] as const,
      returns: FFIType.ptr,
    },
    acl_free: { args: [FFIType.ptr] as const, returns: FFIType.i32 },
    filesec_init: { args: [] as const, returns: FFIType.ptr },
    filesec_set_property: {
      args: [FFIType.ptr, FFIType.i32, FFIType.u64] as const,
      returns: FFIType.i32,
    },
    filesec_free: { args: [FFIType.ptr] as const, returns: FFIType.void },
    chmodx_np: {
      args: [FFIType.ptr, FFIType.ptr] as const,
      returns: FFIType.i32,
    },
    __error: { args: [] as const, returns: FFIType.ptr },
  }).symbols;
let opened: ReturnType<typeof open> | undefined;
const system = (): ReturnType<typeof open> => {
  opened ??= open();
  return opened;
};

const errno = (): number => {
  const at = system().__error();
  return at ? read.i32(at, 0) : 0;
};
/** ENOENT: nothing at the path, or no access list on it. ENOTSUP: a disk that keeps none, or a link. */
const NONE: ReadonlySet<number> = new Set([2, 45]);

const cString = (path: Buffer): Buffer =>
  Buffer.concat([path, Buffer.from([0])]);

const failed = (call: string, path: Buffer): Error =>
  new Error(`${call} of ${path} failed: errno ${errno()}`);

/** The flags of what stands at `at`, a path ended in NUL, and whether that is a link; undefined when nothing does, or its disk keeps none. */
const flagsAt = (
  at: Buffer
): { flags: number; isLink: boolean } | undefined => {
  const answer = Buffer.alloc(ANSWER_SIZE);
  if (
    system().getattrlist(
      ptr(at),
      ptr(ASKED),
      ptr(answer),
      answer.length,
      NOFOLLOW
    ) !== 0
  ) {
    if (NONE.has(errno())) {
      return;
    }
    throw failed("getattrlist", at);
  }
  if (answer.readUInt32LE(0) !== ANSWER_SIZE) {
    throw new Error(
      `getattrlist of ${at} answered ${answer.readUInt32LE(0)} bytes, not ${ANSWER_SIZE}`
    );
  }
  return {
    flags: answer.readUInt32LE(8),
    isLink: answer.readUInt32LE(4) === IS_LINK,
  };
};

/** The access list of what stands at `at`; undefined when it has none. */
const aclAt = (at: Buffer): Buffer | undefined => {
  const acl = system().acl_get_link_np(ptr(at), EXTENDED);
  if (!acl) {
    if (NONE.has(errno())) {
      return;
    }
    throw failed("acl_get_link_np", at);
  }
  try {
    const size = Number(system().acl_size(acl));
    // One whose entries were all taken off again is none (chmod(1) leaves it).
    if (size <= ACL_ENTRIES) {
      return;
    }
    const bytes = Buffer.alloc(size);
    if (
      Number(system().acl_copy_ext_native(ptr(bytes), acl, size)) !== size ||
      size !== ACL_ENTRIES + bytes.readUInt32LE(ACL_COUNT) * ACL_ENTRY
    ) {
      throw new Error(`the access list of ${at} did not read whole`);
    }
    return bytes;
  } finally {
    system().acl_free(acl);
  }
};

/** Whether an entry with `flags` can't be renamed or taken away for them, and its owner may take those off. */
export const isFixed = (flags: number): boolean =>
  hasBit(flags, UF_IMMUTABLE) || hasBit(flags, UF_APPEND);

/** `flags` without those that {@link isFixed} is about. */
export const withoutFixed = (flags: number): number =>
  [UF_IMMUTABLE, UF_APPEND].reduce(
    (left, bit) => (hasBit(left, bit) ? left - bit : left),
    flags
  );

/** Whether an access list denies anybody anything: one that only allows stops nothing. */
export const denies = (acl: Buffer | undefined): boolean => {
  for (
    let at = ACL_ENTRIES;
    acl && at + ACL_ENTRY <= acl.length;
    at += ACL_ENTRY
  ) {
    if (acl.readUInt32LE(at + ACE_FLAGS) % ACE_KINDS === ACE_DENY) {
      return true;
    }
  }
  return false;
};

/** The flags and access list of what stands at `path`; undefined when it has none a person or the system set, or nothing is there. Of a link its own flags alone: no call sets a link's access list (acl_set_link_np(3), ENOTSUP). */
export const locksOf = (path: Buffer): Locks | undefined => {
  if (process.platform !== "darwin") {
    return;
  }
  const at = cString(path);
  const found = flagsAt(at);
  if (!found) {
    return;
  }
  const { flags, isLink } = found;
  const acl = isLink ? undefined : aclAt(at);
  const isAny =
    theirsOf(flags) > 0 ||
    acl !== undefined ||
    SYSTEM_FLAGS.some((bit) => hasBit(flags, bit));
  return isAny ? { acl, flags } : undefined;
};

/** Whether `locks` may stop the entry that has them from being moved or removed. */
export const isLocked = ({ acl, flags }: Locks): boolean =>
  isFixed(flags) || denies(acl);

/** Whether only the system may take `locks` off. */
export const isSystemLocked = ({ flags }: Locks): boolean =>
  SYSTEM_FLAGS.some((bit) => hasBit(flags, bit));

/** `flags` in place of those a person sets on what stands at `at`: the system's own (a compressed file's) stay as they are. */
const setFlags = (at: Buffer, flags: number): void => {
  const now = flagsAt(at)?.flags;
  if (now === undefined || theirsOf(now) === theirsOf(flags)) {
    return;
  }
  if (system().lchflags(ptr(at), now - theirsOf(now) + theirsOf(flags)) !== 0) {
    throw failed("lchflags", at);
  }
};

/** What stands at `at` with no access list, as `chmod -N` leaves it (file_cmds chmod/chmod_acl.c). */
const dropAcl = (at: Buffer): void => {
  const security = system().filesec_init();
  if (!security) {
    throw failed("filesec_init", at);
  }
  try {
    if (
      system().filesec_set_property(security, FILESEC_ACL, REMOVE_ACL) !== 0 ||
      system().chmodx_np(ptr(at), security) !== 0
    ) {
      throw failed("chmodx_np", at);
    }
  } finally {
    system().filesec_free(security);
  }
};

/** The access list `acl`, bytes {@link aclAt} read, set on what stands at `path`, unless it has that one. */
export const setAcl = (path: Buffer, acl: Buffer): void => {
  const at = cString(path);
  if (flagsAt(at) === undefined || aclAt(at)?.equals(acl)) {
    return;
  }
  if (
    acl.length < ACL_ENTRIES ||
    acl.length !== ACL_ENTRIES + acl.readUInt32LE(ACL_COUNT) * ACL_ENTRY
  ) {
    throw new Error(`the access list kept of ${path} is not whole`);
  }
  const made = system().acl_copy_int_native(ptr(acl));
  if (!made) {
    throw failed("acl_copy_int_native", at);
  }
  try {
    if (system().acl_set_link_np(ptr(at), EXTENDED, made) !== 0) {
      throw failed("acl_set_link_np", at);
    }
  } finally {
    system().acl_free(made);
  }
};

/** The flags a person had on `path` set there again. */
export const setTheirFlags = (path: Buffer, flags: number): void =>
  setFlags(cString(path), flags);

/** Everything {@link liftLocks} took off set on what stands at `path` now; nothing when nothing does. */
export const setLocks = (path: Buffer, { acl, flags }: Locks): void => {
  if (acl) {
    setAcl(path, acl);
  }
  // Last: nothing of a Locked file can be changed.
  setTheirFlags(path, flags);
};

/**
 * What stops the entry at `path` from being moved or removed taken off it:
 * answers what it had, to be set again ({@link setLocks}); undefined when
 * nothing did, or it isn't this person's to take off, which the step itself
 * then says.
 */
export const liftLocks = (path: Buffer): Locks | undefined => {
  const at = cString(path);
  let locks: Locks | undefined;
  try {
    locks = locksOf(path);
    if (!(locks && isLocked(locks))) {
      return;
    }
    setFlags(at, 0);
  } catch {
    return;
  }
  if (denies(locks.acl)) {
    try {
      dropAcl(at);
    } catch {
      // The step says what still stops it; the flags are set again after it.
    }
  }
  return locks;
};
