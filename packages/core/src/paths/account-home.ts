/**
 * The home folder the system holds for this process's account, whatever HOME
 * says: what tells the account's own CawCo from one run under a HOME of its
 * own (paths/roots.ts `darwinSocketRoot`). Asked of getpwuid(3), as neither
 * Node's `homedir()` nor Bun's `userInfo().homedir` answers it: both read HOME
 * (Bun 1.4.5: `HOME=/tmp/x` gives `/tmp/x` from each).
 *
 * `bun:ffi` is asked for as the lookup runs, never imported: drizzle-kit and
 * knip load the paths under Node (hub drizzle.config.ts), which has none.
 */
import type * as Ffi from "bun:ffi";

/** `struct passwd`'s `pw_dir` on 64-bit macOS (<pwd.h>): past two pointers, uid and gid, `pw_change`, `pw_class` and `pw_gecos`. */
const PW_DIR = 48;

const lookUp = (): string | undefined => {
  const uid = process.getuid?.();
  if (process.platform !== "darwin" || uid === undefined) {
    return;
  }
  try {
    const { CString, dlopen, FFIType, read } = process.getBuiltinModule(
      "bun:ffi"
    ) as typeof Ffi;
    const { symbols } = dlopen("libSystem.B.dylib", {
      getpwuid: { args: [FFIType.u32], returns: FFIType.ptr },
    });
    const entry = symbols.getpwuid(uid);
    const dir = entry ? read.ptr(entry, PW_DIR) : 0;
    // `read.ptr` answers an address as a plain number.
    return dir
      ? new CString(dir as Ffi.Pointer).toString() || undefined
      : undefined;
  } catch {
    // No lookup in this process: Node, or a sandbox that denies the directory service.
  }
};

let found: { home: string | undefined } | undefined;

/** macOS: the account's home folder, looked up once; undefined when the system answers none, and on every other platform. */
export const accountHome = (): string | undefined => {
  found ??= { home: lookUp() };
  return found.home;
};
