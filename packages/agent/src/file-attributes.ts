/**
 * What a file carries past its content and permissions that git keeps none
 * of: the attributes a person or their programs set on it, its access list,
 * and on macOS its flags (Locked, hidden), by the system's own calls
 * (xattr(7), acl(5); on macOS xattr(2), and file-locks.ts for the other
 * two). What the system sets for itself (`security.*`, most of
 * `com.apple.*`: {@link APPLE_THEIRS}) is not read: it sets it again. A disk
 * that has none answers none.
 */
import { dlopen, FFIType, ptr, read } from "bun:ffi";
import { type Bytes, onDisk } from "./byte-names";
import { type Locks, setAcl, setTheirFlags, theirsOf } from "./file-locks";

/** One attribute of an entry: its name, and its value in base64. */
export type FileAttribute = [name: string, value: string];

const text = FFIType.ptr;
const openLinux = () =>
  dlopen("libc.so.6", {
    llistxattr: {
      args: [text, text, FFIType.u64] as const,
      returns: FFIType.i64,
    },
    lgetxattr: {
      args: [text, text, text, FFIType.u64] as const,
      returns: FFIType.i64,
    },
    lsetxattr: {
      args: [text, text, text, FFIType.u64, FFIType.i32] as const,
      returns: FFIType.i32,
    },
    __errno_location: { args: [] as const, returns: FFIType.ptr },
  });
const openDarwin = () =>
  dlopen("libSystem.B.dylib", {
    listxattr: {
      args: [text, text, FFIType.u64, FFIType.i32] as const,
      returns: FFIType.i64,
    },
    getxattr: {
      args: [text, text, text, FFIType.u64, FFIType.u32, FFIType.i32] as const,
      returns: FFIType.i64,
    },
    setxattr: {
      args: [text, text, text, FFIType.u64, FFIType.u32, FFIType.i32] as const,
      returns: FFIType.i32,
    },
    __error: { args: [] as const, returns: FFIType.ptr },
  });

/** The three calls, one shape on both systems: each answers a count, or less than 0. */
interface Calls {
  errno: () => number;
  get: (path: Buffer, name: Buffer, value: Buffer | null) => number;
  list: (path: Buffer, names: Buffer | null) => number;
  set: (path: Buffer, name: Buffer, value: Buffer, size: number) => number;
}

/** macOS's `XATTR_NOFOLLOW`: the link itself. */
const NOFOLLOW = 1;

const opened = (): Calls => {
  if (process.platform === "darwin") {
    const { symbols } = openDarwin();
    return {
      errno: () => read.i32(symbols.__error() ?? 0, 0),
      get: (path, name, value) =>
        Number(
          symbols.getxattr(
            ptr(path),
            ptr(name),
            value && ptr(value),
            value?.length ?? 0,
            0,
            NOFOLLOW
          )
        ),
      list: (path, names) =>
        Number(
          symbols.listxattr(
            ptr(path),
            names && ptr(names),
            names?.length ?? 0,
            NOFOLLOW
          )
        ),
      set: (path, name, value, size) =>
        symbols.setxattr(ptr(path), ptr(name), ptr(value), size, 0, NOFOLLOW),
    };
  }
  const { symbols } = openLinux();
  return {
    errno: () => read.i32(symbols.__errno_location() ?? 0, 0),
    get: (path, name, value) =>
      Number(
        symbols.lgetxattr(
          ptr(path),
          ptr(name),
          value && ptr(value),
          value?.length ?? 0
        )
      ),
    list: (path, names) =>
      Number(
        symbols.llistxattr(ptr(path), names && ptr(names), names?.length ?? 0)
      ),
    set: (path, name, value, size) =>
      symbols.lsetxattr(ptr(path), ptr(name), ptr(value), size, 0),
  };
};
let calls: Calls | undefined;

/** What an answer takes at first: the most a name list, and a value, may take on Linux (linux/limits.h `XATTR_LIST_MAX`, `XATTR_SIZE_MAX`). On macOS a resource fork takes what it takes. */
const ANSWER_BYTES = 65_536;

/** Where each call writes its answer: read before the next is made. */
let answer = Buffer.alloc(ANSWER_BYTES);

/** `ask`'s answer in {@link answer}, its size asked first (with no buffer): a resource fork that does not fit is answered in part, with no error (getxattr(2), `position`). Its bytes, or less than 0. */
const answered = (ask: (into: Buffer | null) => number): number => {
  const size = ask(null);
  if (size <= 0) {
    return size;
  }
  if (size > answer.length) {
    answer = Buffer.alloc(size);
  }
  return ask(answer);
};

/** What a disk that keeps no attributes answers: ENOTSUP, 95 on Linux and 45 on macOS. */
const NONE_KEPT = process.platform === "darwin" ? 45 : 95;
/** Nothing at the path, or no such attribute, any more. */
const GONE: ReadonlySet<number> = new Set(
  process.platform === "darwin" ? [2, 93] : [2, 61]
);

const cString = (value: Buffer | string): Buffer =>
  Buffer.concat([Buffer.from(value), Buffer.from([0])]);

/**
 * The attributes of Apple's names that are a person's, or a program's of
 * theirs: those its own table of them (copyfile xattr_flags.c
 * `defaultUnboxedPropertyTable`) has a copy keep (`XATTR_OPERATION_INTENT_COPY`:
 * neither "Keep only for backup" nor never kept): the label, the custom icon
 * and the like (`FinderInfo`), the resource fork, a text's encoding, that a
 * file came from outside (`quarantine`), and the tags, comments and other
 * Spotlight items under {@link APPLE_ITEMS}. Any other the system sets
 * itself, on what it runs or shows (`provenance`, `macl`,
 * `lastuseddate#PS`), or lets nobody else set (`security.`,
 * `root.installed`).
 */
const APPLE_THEIRS: ReadonlySet<string> = new Set([
  "com.apple.FinderInfo",
  "com.apple.ResourceFork",
  "com.apple.TextEncoding",
  "com.apple.quarantine",
]);
/** What every Spotlight item is under (`_kMDItemUserTags`, `kMDItemFinderComment`), and those of the same table that say how a file is shared, which iCloud sets: "Keep only for backup". */
const APPLE_ITEMS = "com.apple.metadata:";
const SHARING_ITEMS: ReadonlySet<string> = new Set([
  "kMDItemCollaborationIdentifier",
  "kMDItemFavoriteRank",
  "kMDItemIsShared",
  "kMDItemOwnerName",
  "kMDItemSharedItemCurrentUserRole",
]);

/** `name` without the properties written after it (xattr_name_with_flags(3): `name#PS`). */
const bareName = (name: string): string => name.replace(PROPERTIES, "");
const PROPERTIES = /#[^#]*$/u;

/** Whether attribute `name` of macOS is a person's to set. */
const isTheirsOnMac = (name: string): boolean => {
  const bare = bareName(name);
  if (!bare.startsWith("com.apple.")) {
    return true;
  }
  return bare.startsWith(APPLE_ITEMS)
    ? !SHARING_ITEMS.has(bare.slice(APPLE_ITEMS.length))
    : APPLE_THEIRS.has(bare);
};

/** Whether attribute `name` is a person's to set. Not what overlayfs notes of an entry of a view's own layer (`user.overlay.`). */
const isTheirs = (name: string): boolean =>
  process.platform === "darwin"
    ? isTheirsOnMac(name)
    : (name.startsWith("user.") && !name.startsWith(OVERLAY_MARKS)) ||
      isLinuxList(name);
const OVERLAY_MARKS = "user.overlay.";

/** Whether attribute `name` is Linux's access list of a file, or the one a folder gives what is made in it. */
const isLinuxList = (name: string): boolean =>
  name.startsWith("system.posix_acl_");

/** What an access list of macOS is kept as, the name the kernel keeps it by, which xattr(2) shows nobody (<sys/kauth.h> `KAUTH_FILESEC_XATTR`); its value is what acl_copy_ext_native(3) writes. */
const MAC_LIST = "com.apple.system.Security";
/** What a file's flags are kept as: no attribute has the name. The value is `st_flags`, a word. */
const MAC_FLAGS = "st_flags";

/** Whether `name` says who may do what to an entry, or that nobody may: such are set once everything else of it is. */
export const isAccess = (name: string): boolean =>
  isLinuxList(name) || name === MAC_LIST || name === MAC_FLAGS;

/** Whether `name` may keep what has it from being renamed: on macOS a lock, or an access list that denies it. */
export const isHeldFast = (name: string): boolean =>
  name === MAC_LIST || name === MAC_FLAGS;

/** `locks` as attributes, in the order they are set: of its flags those a person sets. */
export const accessAttributes = ({ acl, flags }: Locks): FileAttribute[] => {
  const own = theirsOf(flags);
  const word = Buffer.alloc(4);
  word.writeUInt32LE(own);
  return [
    ...(acl ? [[MAC_LIST, acl.toString("base64")] as FileAttribute] : []),
    ...(own > 0 ? [[MAC_FLAGS, word.toString("base64")] as FileAttribute] : []),
  ];
};

/** The person's attributes of what stands at `path`, a link's its own; none for one gone. Any other failure throws. */
export const attributesOf = (path: Bytes): FileAttribute[] => {
  calls ??= opened();
  const { get, list, errno: code } = calls;
  const at = cString(onDisk(path));
  const failed = (call: string): void => {
    const errno = code();
    if (errno !== NONE_KEPT && !GONE.has(errno)) {
      throw new Error(`${call} of ${onDisk(path)} failed: errno ${errno}`);
    }
  };
  const listed = answered((into) => list(at, into));
  if (listed < 0) {
    failed("listxattr");
  }
  const found: FileAttribute[] = [];
  const names = answer
    .subarray(0, Math.max(0, listed))
    .toString("utf8")
    .split("\0");
  for (const name of names) {
    if (!(name && isTheirs(name))) {
      continue;
    }
    const size = answered((into) => get(at, cString(name), into));
    if (size < 0) {
      failed("getxattr");
    } else {
      found.push([name, answer.subarray(0, size).toString("base64")]);
    }
  }
  return found;
};

/** {@link setAttribute} of one that xattr(2) sets. */
const setXattr = (path: Bytes, name: string, bytes: Buffer): void => {
  calls ??= opened();
  const { get, set, errno: code } = calls;
  const at = cString(onDisk(path));
  const size = answered((into) => get(at, cString(name), into));
  if (size >= 0 && answer.subarray(0, size).equals(bytes)) {
    return;
  }
  const done = set(
    at,
    cString(name),
    // An empty value has no address to give.
    bytes.length > 0 ? bytes : Buffer.alloc(1),
    bytes.length
  );
  if (done !== 0 && !GONE.has(code())) {
    throw new Error(
      `setxattr ${name} of ${onDisk(path)} failed: errno ${code()}`
    );
  }
};

/** Attribute `name` of what stands at `path` set to `value`, unless it is that already. Nothing for one gone. */
export const setAttribute = (
  path: Bytes,
  name: string,
  value: string
): void => {
  const bytes = Buffer.from(value, "base64");
  if (name === MAC_LIST) {
    setAcl(onDisk(path), bytes);
  } else if (name === MAC_FLAGS) {
    setTheirFlags(onDisk(path), bytes.readUInt32LE());
  } else {
    setXattr(path, name, bytes);
  }
};
