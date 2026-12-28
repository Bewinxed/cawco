/**
 * The renames no `node:fs` call makes: one that never replaces what stands
 * at the new name, and one that exchanges two names in one step, by the
 * system's own calls (rename(2) `renameat2`; macOS's `renamex_np`).
 */
import { dlopen, FFIType, ptr, read } from "bun:ffi";
import { NUL, nameBytes } from "./text-names";

/** What `renameat2` (Linux) and `renamex_np` (macOS) take besides two names: fail with EEXIST where something stands, or exchange the two. */
export const NOREPLACE = process.platform === "darwin" ? 4 : 1;
export const EXCHANGE = 2;
const AT_FDCWD = -100;

const openLinux = () =>
  dlopen("libc.so.6", {
    renameat2: {
      args: [
        FFIType.i32,
        FFIType.ptr,
        FFIType.i32,
        FFIType.ptr,
        FFIType.u32,
      ] as const,
      returns: FFIType.i32,
    },
    __errno_location: { args: [] as const, returns: FFIType.ptr },
  });
const openDarwin = () =>
  dlopen("libSystem.B.dylib", {
    renamex_np: {
      args: [FFIType.ptr, FFIType.ptr, FFIType.u32] as const,
      returns: FFIType.i32,
    },
    __error: { args: [] as const, returns: FFIType.ptr },
  });
let linux: ReturnType<typeof openLinux> | undefined;
let darwin: ReturnType<typeof openDarwin> | undefined;

/** As Linux and macOS number them; the same number is no two of these. */
const ERRNO: Record<number, string> = {
  1: "EPERM",
  2: "ENOENT",
  13: "EACCES",
  16: "EBUSY",
  17: "EEXIST",
  18: "EXDEV",
  20: "ENOTDIR",
  21: "EISDIR",
  22: "EINVAL",
  28: "ENOSPC",
  30: "EROFS",
  31: "EMLINK",
  38: "ENOSYS",
  39: "ENOTEMPTY",
  45: "ENOTSUP",
  66: "ENOTEMPTY",
  78: "ENOSYS",
  95: "ENOTSUP",
  102: "ENOTSUP",
};

/** What `errno` is called. */
export const errnoName = (errno: number): string =>
  ERRNO[errno] ?? `errno ${errno}`;

/** One rename with `flag`: the errno's name when it fails. */
const renameWith = (
  flag: number,
  from: string,
  to: string
): string | undefined => {
  const a = Buffer.concat([nameBytes(from), NUL]);
  const b = Buffer.concat([nameBytes(to), NUL]);
  let code: number;
  let errno: number;
  if (process.platform === "darwin") {
    darwin ??= openDarwin();
    code = darwin.symbols.renamex_np(ptr(a), ptr(b), flag);
    errno = code === 0 ? 0 : read.i32(darwin.symbols.__error() ?? 0, 0);
  } else {
    linux ??= openLinux();
    code = linux.symbols.renameat2(AT_FDCWD, ptr(a), AT_FDCWD, ptr(b), flag);
    errno = code === 0 ? 0 : read.i32(linux.symbols.__errno_location() ?? 0, 0);
  }
  return code === 0 ? undefined : errnoName(errno);
};

/** One rename that fails rather than replace what stands at `to`: the errno's name when it fails. */
export const renameExclusive = (from: string, to: string): string | undefined =>
  renameWith(NOREPLACE, from, to);

/** What stands at `a` and at `b` exchanged in one step, so neither name is ever free: the errno's name when it fails. */
export const exchange = (a: string, b: string): string | undefined =>
  renameWith(EXCHANGE, a, b);

/** What a disk answers whose rename takes no such flag. */
export const NO_FLAG: ReadonlySet<string | undefined> = new Set([
  "EINVAL",
  "ENOSYS",
  "ENOTSUP",
]);
