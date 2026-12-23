/**
 * What a file carries past its content and permissions that git keeps none
 * of: the attributes a person's programs set on it (`user.*`) and its access
 * list, by the system's own calls (xattr(7), acl(5); on macOS xattr(2)).
 * What the system sets for itself (`security.*`, `com.apple.*`) is not read:
 * it sets it again. A disk that has none answers none.
 */
import { dlopen, FFIType, ptr, read } from "bun:ffi";
import { type Bytes, onDisk } from "./byte-names";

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
  get: (path: Buffer, name: Buffer, value: Buffer) => number;
  list: (path: Buffer, names: Buffer) => number;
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
            ptr(value),
            value.length,
            0,
            NOFOLLOW
          )
        ),
      list: (path, names) =>
        Number(
          symbols.listxattr(ptr(path), ptr(names), names.length, NOFOLLOW)
        ),
      set: (path, name, value, size) =>
        symbols.setxattr(ptr(path), ptr(name), ptr(value), size, 0, NOFOLLOW),
    };
  }
  const { symbols } = openLinux();
  return {
    errno: () => read.i32(symbols.__errno_location() ?? 0, 0),
    get: (path, name, value) =>
      Number(symbols.lgetxattr(ptr(path), ptr(name), ptr(value), value.length)),
    list: (path, names) =>
      Number(symbols.llistxattr(ptr(path), ptr(names), names.length)),
    set: (path, name, value, size) =>
      symbols.lsetxattr(ptr(path), ptr(name), ptr(value), size, 0),
  };
};
let calls: Calls | undefined;

/** The most a name list, and a value, may take (linux/limits.h `XATTR_LIST_MAX`, `XATTR_SIZE_MAX`). */
// @limit external: linux/limits.h: XATTR_LIST_MAX and XATTR_SIZE_MAX are both 65536
const ATTRIBUTE_MAX = 65_536;

/** Where each call writes its answer: read before the next is made. */
const answer = Buffer.alloc(ATTRIBUTE_MAX);

/** What a disk that keeps no attributes answers: ENOTSUP, 95 on Linux and 45 on macOS. */
const NONE_KEPT = process.platform === "darwin" ? 45 : 95;
/** Nothing at the path, or no such attribute, any more. */
const GONE: ReadonlySet<number> = new Set(
  process.platform === "darwin" ? [2, 93] : [2, 61]
);

const cString = (value: Buffer | string): Buffer =>
  Buffer.concat([Buffer.from(value), Buffer.from([0])]);

/** Whether attribute `name` is a person's to set. */
const isTheirs = (name: string): boolean =>
  process.platform === "darwin"
    ? !name.startsWith("com.apple.")
    : name.startsWith("user.") || isAccessList(name);

/** Whether attribute `name` is Linux's access list of a file, or the one a folder gives what is made in it. */
export const isAccessList = (name: string): boolean =>
  name.startsWith("system.posix_acl_");

/** The person's attributes of what stands at `path`, a link's its own; none for one gone. Any other failure throws. */
export const attributesOf = (path: Bytes): FileAttribute[] => {
  calls ??= opened();
  const at = cString(onDisk(path));
  const failed = (call: string): FileAttribute[] => {
    const errno = calls?.errno() ?? 0;
    if (errno === NONE_KEPT || GONE.has(errno)) {
      return [];
    }
    throw new Error(`${call} of ${onDisk(path)} failed: errno ${errno}`);
  };
  const listed = calls.list(at, answer);
  if (listed < 0) {
    return failed("listxattr");
  }
  const found: FileAttribute[] = [];
  const names = answer.subarray(0, listed).toString("utf8").split("\0");
  for (const name of names) {
    if (!(name && isTheirs(name))) {
      continue;
    }
    const size = calls.get(at, cString(name), answer);
    if (size < 0) {
      failed("getxattr");
    } else {
      found.push([name, answer.subarray(0, size).toString("base64")]);
    }
  }
  return found;
};

/** `attributes` set on what stands at `path`. */
export const setAttributes = (
  path: Bytes,
  attributes: readonly FileAttribute[]
): void => {
  calls ??= opened();
  for (const [name, value] of attributes) {
    const bytes = Buffer.from(value, "base64");
    const set = calls.set(
      cString(onDisk(path)),
      cString(name),
      // An empty value has no address to give.
      bytes.length > 0 ? bytes : Buffer.alloc(1),
      bytes.length
    );
    if (set !== 0 && !GONE.has(calls.errno())) {
      throw new Error(
        `setxattr ${name} of ${onDisk(path)} failed: errno ${calls.errno()}`
      );
    }
  }
};
