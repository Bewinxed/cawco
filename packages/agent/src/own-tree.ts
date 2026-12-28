/**
 * FILES OF A TREE THAT A SESSION WRITES, as the agent reads and writes them:
 * a clone, a view's own layer, a place's checkout. What is reached is the
 * tree's own entry by each name on the way, and never what a link leads to.
 *
 * On Linux each folder is opened from the one it is in, and the last step is
 * made in the folder that was opened (`/proc/self/fd/<fd>/<name>`), so a
 * folder that is another by then changes nothing: moved meanwhile, it takes
 * the file with it, to where whoever moved it may write anyway. macOS has no
 * such names: there one open refuses a link anywhere on its way
 * (`O_NOFOLLOW_ANY`), and what is made, renamed or taken away in a folder is
 * so by the handle of that folder (linkat(2), mkdirat(2), renameatx_np(2),
 * symlinkat(2), unlinkat(2)). Where another folder of the tree's own is put in the place of
 * one on the way there, what gets the name may be a file of whoever did that.
 *
 * An entry is made beside its place and renamed into it, so its place never
 * holds a part of it. A file is a new one each time, with the group of the
 * one it takes the place of; an access list or an attribute that one had is
 * on it only where the caller sets it ({@link Says.dress}, {@link
 * Says.guard}). What forbids that a file is renamed or taken away comes onto
 * it last, once it has its name. None runs with
 * its owner's rights, whatever the one before did, as write(2) itself takes
 * that from a file.
 *
 * The root of a tree is a folder that nobody who writes in the tree can put
 * another in the place of: a clone's or a view's own is held by its
 * boundary's mount, a checkout's lies in a folder of the person's. Where
 * that folder is one a session writes in as well, the root is the outer one,
 * and the path goes on from there. No open here makes or empties a file whose
 * handle is only looked at afterwards.
 */
import { dlopen, FFIType, read } from "bun:ffi";
import { randomBytes } from "node:crypto";
import {
  type BigIntStats,
  chmodSync,
  closeSync,
  constants,
  type Dirent,
  fstatSync,
  lstatSync,
  openSync,
  realpathSync,
  type Stats,
} from "node:fs";
import {
  copyFile,
  type FileHandle,
  link,
  lstat,
  mkdir,
  open,
  readdir,
  readlink,
  realpath,
  rename,
  rmdir,
  symlink,
  unlink,
} from "node:fs/promises";
import { relative } from "node:path";
import { errnoCode, unlessGone } from "@cawco/core/absent";
import { liftAt, liftOpen, putGuard, whileLifted } from "./own-locks";
import {
  EXCHANGE,
  errnoName,
  exchange,
  NO_FLAG,
  NOREPLACE,
  renameExclusive,
} from "./rename-flags";
import { diskName, NUL, nameBytes, nameIn, textName } from "./text-names";

const isLinux = process.platform === "linux";

/** open(2) on Linux: the entry itself, whatever its permissions (asm-generic/fcntl.h `O_PATH`). */
const O_PATH = 0x20_00_00;
/** open(2) on macOS: no link anywhere on the way (sys/fcntl.h `O_NOFOLLOW_ANY`). */
const O_NOFOLLOW_ANY = 0x20_00_00_00;
/** The longest a link of macOS's is (sys/syslimits.h `PATH_MAX`). */
const PATH_MAX = 1024;
/** A path is from the folder this process is in, or from the root (macOS's sys/fcntl.h `AT_FDCWD`). */
const AT_FDCWD = -2;
/** fstatat(2) and fchmodat(2) on macOS: a link itself (sys/fcntl.h `AT_SYMLINK_NOFOLLOW`). */
const AT_SYMLINK_NOFOLLOW = 0x20;
/** unlinkat(2) on macOS: a folder (sys/fcntl.h `AT_REMOVEDIR`). */
const AT_REMOVEDIR = 0x80;

// biome-ignore-start lint/suspicious/noBitwiseOperators: open(2) takes its flags as one bit set
const FOLDER =
  constants.O_DIRECTORY |
  (isLinux ? O_PATH | constants.O_NOFOLLOW : O_NOFOLLOW_ANY);
/** Linux: whatever a name is, to be given permissions, a link among it, which takes none (chmod(2): EOPNOTSUPP). */
const ITSELF = O_PATH | constants.O_NOFOLLOW;
const OWN = isLinux ? constants.O_NOFOLLOW : O_NOFOLLOW_ANY;
export const READ = constants.O_RDONLY | constants.O_NONBLOCK | OWN;
const WRITE = constants.O_WRONLY | constants.O_NONBLOCK | OWN;
const NEW = constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | OWN;
const MORE = constants.O_WRONLY | constants.O_APPEND | OWN;
// biome-ignore-end lint/suspicious/noBitwiseOperators: open(2) takes its flags as one bit set

/** Why an entry is not one of the tree's that may be read or written: said to whoever asked for it. */
const WHY = {
  busy: "somebody keeps writing in it",
  changed: "it changed while it was read",
  folder: "a folder stands there",
  gone: "it was taken away meanwhile",
  kind: "it is no file",
  large: "it is too large",
  link: "it is a link, or something on the way to it is no folder",
  names: "the file has another name elsewhere",
  open: "a program has it open to write",
  over: "its disk puts no file in a place without the chance of replacing what someone saves there at that moment",
  stands: "something stands there",
};
export type NotOwnWhy = keyof typeof WHY;
export class NotOwn extends Error {
  /** {@link WHY}, in words. */
  readonly reason: string;
  readonly why: NotOwnWhy;
  constructor(path: string, why: NotOwnWhy) {
    super(`${path}: ${WHY[why]}`);
    this.reason = WHY[why];
    this.why = why;
  }
}

/** Whether `error` says that no file of the tree's own is there: a link is on the way, or it is of another kind. One too large, or that changes, is one. */
export const isNoFile = (error: unknown): boolean =>
  error instanceof NotOwn && (error.why === "link" || error.why === "kind");

/** What the system answers of a link where none is followed, or of a file where a folder is asked for. */
const LINKED = new Set(["ELOOP", "ENOTDIR"]);
/** What it answers of a socket, or of a pipe nobody reads. */
const NO_FILE = new Set(["ENXIO", "EOPNOTSUPP", "EISDIR"]);

/** `error` of a call about `path` as what it says of the entry. */
const asOwn = (path: string, error: unknown): unknown => {
  const code = errnoCode(error) ?? "";
  if (LINKED.has(code)) {
    return new NotOwn(path, "link");
  }
  if (NO_FILE.has(code)) {
    return new NotOwn(path, "kind");
  }
  return code === "EEXIST" ? new NotOwn(path, "stands") : error;
};

const unless =
  (known: string) =>
  (error: unknown): void => {
    if (errnoCode(error) !== known) {
      throw error;
    }
  };

const noop = (): void => undefined;

const NAME = FFIType.ptr;
/** fstatat(2) on macOS by the name its `struct stat` of 64-bit inodes has there: Intel's own `fstatat` has the older one (sys/stat.h `__DARWIN_INODE64`). */
const FSTATAT = process.arch === "x64" ? "fstatat$INODE64" : "fstatat";
/** macOS's `struct stat` (sys/stat.h, 64-bit inodes): its size, and where `st_dev` (int32), `st_mode` (uint16) and `st_ino` (uint64) are in it. */
const STAT = { dev: 0, ino: 8, mode: 4, size: 144 } as const;
const openSystem = () =>
  dlopen("libSystem.B.dylib", {
    [FSTATAT]: {
      args: [FFIType.i32, NAME, FFIType.ptr, FFIType.i32] as const,
      returns: FFIType.i32,
    },
    fclonefileat: {
      args: [FFIType.i32, FFIType.i32, NAME, FFIType.u32] as const,
      returns: FFIType.i32,
    },
    fchmodat: {
      args: [FFIType.i32, NAME, FFIType.i32, FFIType.i32] as const,
      returns: FFIType.i32,
    },
    linkat: {
      args: [FFIType.i32, NAME, FFIType.i32, NAME, FFIType.i32] as const,
      returns: FFIType.i32,
    },
    mkdirat: {
      args: [FFIType.i32, NAME, FFIType.i32] as const,
      returns: FFIType.i32,
    },
    renameatx_np: {
      args: [FFIType.i32, NAME, FFIType.i32, NAME, FFIType.u32] as const,
      returns: FFIType.i32,
    },
    readlinkat: {
      args: [FFIType.i32, NAME, FFIType.ptr, FFIType.u64] as const,
      returns: FFIType.i64,
    },
    symlinkat: {
      args: [NAME, FFIType.i32, NAME] as const,
      returns: FFIType.i32,
    },
    unlinkat: {
      args: [FFIType.i32, NAME, FFIType.i32] as const,
      returns: FFIType.i32,
    },
    __error: { args: [] as const, returns: FFIType.ptr },
  });
let system: ReturnType<typeof openSystem> | undefined;

/** A folder of a tree while it is open, and what is done to an entry of it, by its name there. Every name is text (text-names.ts). */
export interface Folder {
  /** Where `entry` is, for a call that takes a path and follows no link at its end. */
  at: (entry: string) => Buffer | string;
  close: () => Promise<void>;
  /** What is in it, by name and kind. */
  entries: () => Promise<Dirent[]>;
  /** `one` and `other`, both there, each called what the other was, in one step. */
  exchange: (one: string, other: string) => Promise<void>;
  /** The descriptor it is open by. */
  fd: number;
  /** The file or link `entry` by the name `to` too, only where nothing is. */
  link: (entry: string, to: string) => Promise<void>;
  /** What is in it, by name. */
  list: () => Promise<string[]>;
  /** The folder `entry`, made where nothing is. */
  makeFolder: (entry: string, mode?: number) => Promise<void>;
  /** `entry` of it as the entry `to` of `other`, in the place of what is. */
  moveTo: (entry: string, other: Folder, to: string) => Promise<void>;
  open: (entry: string, flags: number, mode?: number) => Promise<FileHandle>;
  /** Where the link `entry` leads, as its text is. */
  readlink: (entry: string) => Promise<string>;
  /**
   * The file or folder `entry`, never what a link leads to, given the
   * permissions `to` makes of those it has (its mode's last four octal
   * digits), or left as it is where `to` makes none: what it was given, and
   * what it has afterwards, undefined where that is another entry by then.
   * Its permissions are read and set by two system calls with nothing of
   * this process's between them, and then read again. No call compares
   * and sets them, so a change by someone else between those two is still
   * overwritten; the reading after shows one made after them.
   */
  remode: (
    entry: string,
    to: (had: number) => number | undefined
  ) => Promise<Remoded | undefined>;
  /** The empty folder `entry` gone. */
  removeFolder: (entry: string) => Promise<void>;
  /** `from` called `to`: in the place of what is, or, `isNew`, only where nothing is. */
  rename: (from: string, to: string, isNew: boolean) => Promise<void>;
  /** What `entry` is, a link as the link itself; undefined with none. */
  stat: (entry: string) => Promise<BigIntStats | undefined>;
  /** `entry` made a link that leads to `target`. */
  symlink: (target: string, entry: string) => Promise<void>;
  /** The file or link `entry` gone. */
  unlink: (entry: string) => Promise<void>;
  /** What the system is told the folder is, by which its answers name what is in it. */
  way: string;
}

/** What {@link Folder.remode} gave an entry, and what that entry has afterwards; `now` undefined, what stands there by then is another. */
interface Remoded {
  now: number | undefined;
  set: number;
}

/** The permissions a `st_mode` holds, with those that let a file run with its owner's or group's rights and the sticky one ({@link permissions} has none of those three). */
const modeBits = (mode: number): number => mode % 0o1_0000;

/** The failure of a call about `entry` that answered `code`, one of {@link errnoName}. */
const failed = (code: string, entry: string): Error =>
  Object.assign(new Error(`${entry}: ${code}`), { code });

/** What a call about `entry` came to that answered `code`; undefined, it did it. */
const settled = (code: string | undefined, entry: string): Promise<void> =>
  code === undefined ? Promise.resolve() : Promise.reject(failed(code, entry));

/** What is the same on both systems for `folder`, whose entries are under the path `way`. */
const under = (folder: FileHandle, way: string) => {
  const at = (entry: string) => diskName(nameIn(way, entry));
  return {
    at,
    close: () => folder.close(),
    fd: folder.fd,
    entries: () => readdir(diskName(way), { withFileTypes: true }),
    list: async () =>
      (await readdir(diskName(way), { encoding: "buffer" })).map(textName),
    open: (entry: string, flags: number, mode?: number) =>
      open(at(entry), flags, mode),
    stat: (entry: string) =>
      lstat(at(entry), { bigint: true }).catch(unlessGone(undefined)),
    way,
  };
};

const onLinux = (folder: FileHandle): Folder => {
  const way = `/proc/self/fd/${folder.fd}`;
  const all = under(folder, way);
  const { at } = all;
  return {
    ...all,
    exchange: (one, other) =>
      settled(exchange(nameIn(way, one), nameIn(way, other)), other),
    link: (entry, to) => link(at(entry), at(to)),
    makeFolder: (entry, mode) =>
      mkdir(at(entry), { mode }).then(noop, unless("EEXIST")),
    moveTo: (entry, other, to) => rename(at(entry), other.at(to)),
    readlink: async (entry) =>
      textName(await readlink(at(entry), { encoding: "buffer" })),
    removeFolder: (entry) => rmdir(at(entry)),
    rename: (from, to, isNew) =>
      isNew
        ? settled(renameExclusive(nameIn(way, from), nameIn(way, to)), to)
        : rename(at(from), at(to)),
    // The one entry is held by its descriptor throughout (open(2) `O_PATH`:
    // fstat(2) takes it, and chmod(2) takes it by its name under /proc), and
    // each call is a synchronous one, so nothing runs between them.
    remode: (entry, to) =>
      Promise.try(() => {
        const inner = openSync(at(entry), ITSELF);
        try {
          const set = to(modeBits(fstatSync(inner).mode));
          if (set === undefined) {
            return;
          }
          chmodSync(`/proc/self/fd/${inner}`, set);
          return { now: modeBits(fstatSync(inner).mode), set };
        } finally {
          closeSync(inner);
        }
      }),
    symlink: (target, entry) => symlink(diskName(target), at(entry)),
    unlink: (entry) => unlink(at(entry)),
  };
};

const onDarwin = (folder: FileHandle, path: string): Folder => {
  system ??= openSystem();
  const {
    __error,
    [FSTATAT]: fstatat,
    fchmodat,
    linkat,
    mkdirat,
    readlinkat,
    renameatx_np,
    symlinkat,
    unlinkat,
  } = system.symbols;
  const { fd } = folder;
  // Given to a call as the bytes themselves, which are held for as long as it runs.
  const text = (entry: string) => Buffer.concat([nameBytes(entry), NUL]);
  const failure = () => errnoName(read.i32(__error() ?? 0, 0));
  const done = (code: number, entry: string) =>
    settled(code === 0 ? undefined : failure(), entry);
  return {
    ...under(folder, path),
    exchange: (one, other) =>
      done(renameatx_np(fd, text(one), fd, text(other), EXCHANGE), other),
    link: (entry, to) => done(linkat(fd, text(entry), fd, text(to), 0), to),
    makeFolder: (entry, mode = 0o777) =>
      done(mkdirat(fd, text(entry), mode), entry).catch(unless("EEXIST")),
    moveTo: (entry, other, to) =>
      done(renameatx_np(fd, text(entry), other.fd, text(to), 0), entry),
    readlink: async (entry) => {
      const target = Buffer.alloc(PATH_MAX);
      const size = Number(readlinkat(fd, text(entry), target, PATH_MAX));
      await settled(size < 0 ? failure() : undefined, entry);
      return textName(target.subarray(0, size));
    },
    removeFolder: (entry) =>
      done(unlinkat(fd, text(entry), AT_REMOVEDIR), entry),
    rename: (from, to, isNew) =>
      done(
        renameatx_np(fd, text(from), fd, text(to), isNew ? NOREPLACE : 0),
        to
      ),
    // No descriptor holds an entry without reading it here, so both calls
    // name it in the open folder, and the device and inode read before and
    // after say whether that name was the one entry throughout.
    remode: (entry, to) =>
      Promise.try(() => {
        const name = text(entry);
        const stat = Buffer.alloc(STAT.size);
        const look = () => {
          if (fstatat(fd, name, stat, AT_SYMLINK_NOFOLLOW) !== 0) {
            throw failed(failure(), entry);
          }
          return {
            dev: stat.readInt32LE(STAT.dev),
            ino: stat.readBigUInt64LE(STAT.ino),
            mode: modeBits(stat.readUInt16LE(STAT.mode)),
          };
        };
        const had = look();
        const set = to(had.mode);
        if (set === undefined) {
          return;
        }
        if (fchmodat(fd, name, set, AT_SYMLINK_NOFOLLOW) !== 0) {
          throw failed(failure(), entry);
        }
        const now = look();
        const isSame = now.dev === had.dev && now.ino === had.ino;
        return { now: isSame ? now.mode : undefined, set };
      }),
    symlink: (target, entry) =>
      done(symlinkat(text(target), fd, text(entry)), entry),
    unlink: (entry) => done(unlinkat(fd, text(entry), 0), entry),
  };
};

/** The folder that is open as `folder`, whose path is `path`. */
const asFolder = (folder: FileHandle, path: string): Folder =>
  isLinux ? onLinux(folder) : onDarwin(folder, path);

/** `entry` of `folder` open, which is `path` of the tree. */
const opened = (
  folder: Folder,
  entry: string,
  path: string,
  flags: number
): Promise<FileHandle> =>
  folder.open(entry, flags).catch((error: unknown) => {
    throw asOwn(path, error);
  });

/** The names of `path`, in a tree: none empty, `.` or `..`. */
const namesOf = (path: string): string[] => {
  const names = path.split("/");
  if (names.some((name) => name === "" || name === "." || name === "..")) {
    throw new Error(`${path} is no path in a tree`);
  }
  return names;
};

/** `error` of a call in an open folder, whose names begin with `way` there, with each as it is in the tree, where that folder is `over`. */
const inTree = (error: unknown, way: string, over: string): unknown => {
  if (error instanceof Error && "path" in error) {
    const named = (text: string): string =>
      text.replaceAll(`${way}/`, () => (over === "" ? "" : `${over}/`));
    error.message = named(error.message);
    error.path = typeof error.path === "string" ? named(error.path) : undefined;
  }
  return error;
};

/** `act` in the folder that the entry `path` of the tree at `root` is in, with its last name; `isMade`, each folder on the way that is missing is made. */
export const inItsFolder = async <T>(
  root: string,
  path: string,
  isMade: boolean,
  act: (folder: Folder, entry: string) => Promise<T>
): Promise<T> => {
  const names = namesOf(path);
  const last = names.pop() ?? "";
  let at = textName(await realpath(diskName(root), { encoding: "buffer" }));
  let folder = asFolder(await open(diskName(at), FOLDER), at);
  let over = "";
  try {
    for (const name of names) {
      if (isMade) {
        await folder.makeFolder(name);
      }
      const next = await opened(folder, name, path, FOLDER);
      await folder.close();
      at = nameIn(at, name);
      over = nameIn(over, name);
      folder = asFolder(next, at);
    }
    return await act(folder, last);
  } catch (error) {
    throw inTree(error, folder.way, over);
  } finally {
    await folder.close();
  }
};

/**
 * The file `path` of the tree at `root` open to read. On macOS that is one
 * open of its whole path, which no folder on the way has to be open to list
 * for.
 */
const fileOf = async (root: string, path: string): Promise<FileHandle> => {
  if (isLinux) {
    return await inItsFolder(root, path, false, (folder, entry) =>
      opened(folder, entry, path, READ)
    );
  }
  const at = await wholePath(root, path);
  return await open(at, READ).catch((error: unknown) => {
    throw asOwn(path, error);
  });
};

/** Where `path` of the tree at `root` is, by its whole path. */
const wholePath = async (
  root: string,
  path: string
): Promise<Buffer | string> => {
  const top = textName(await realpath(diskName(root), { encoding: "buffer" }));
  return diskName(nameIn(top, namesOf(path).join("/")));
};

/** `act` with the regular file `path` of the tree at `root`, open to read, and what it is. Throws a {@link NotOwn} for anything else, and ENOENT for nothing. */
const withOwn = async <T>(
  root: string,
  path: string,
  act: (file: FileHandle, found: BigIntStats) => Promise<T>
): Promise<T> => {
  const file = await fileOf(root, path);
  try {
    const found = await file.stat({ bigint: true });
    if (!found.isFile()) {
      throw new NotOwn(path, "kind");
    }
    return await act(file, found);
  } finally {
    await file.close();
  }
};

/** The permissions of `mode`, without what lets a file run with its owner's or its group's rights. */
const permissions = (mode: number): number => mode % 0o1000;

/** What takes a file's content, a part at a time, each after the last: another file, or whoever reads it. A part is overwritten once it is taken. */
interface Sink {
  writeFile: (part: Buffer) => Promise<void>;
}

/** What is at a path of a tree ({@link withEntry}): where a link leads; or a file's permissions, and its content, for another file or whoever reads it, or copied to a new file of a folder nobody else writes in. */
export type ReadEntry =
  | { link: string }
  | {
      bytes: (into: Sink) => Promise<void>;
      copyTo: (path: string) => Promise<void>;
      mode: number;
    };

/** How much of a file is read at once. */
const CHUNK_BYTES = 1024 * 1024;

/** The first `size` bytes of `file` written into `into`, a part at a time; whether it had them and no more. */
const poured = async (
  file: FileHandle,
  size: number,
  into: Sink
): Promise<boolean> => {
  const chunk = Buffer.alloc(Math.min(size + 1, CHUNK_BYTES));
  let at = 0;
  while (at <= size) {
    const most = Math.min(chunk.length, size + 1 - at);
    const { bytesRead } = await file.read(chunk, 0, most, at);
    if (bytesRead === 0) {
      break;
    }
    await into.writeFile(chunk.subarray(0, bytesRead));
    at += bytesRead;
  }
  return at === size;
};

/** What `file` says from its beginning, where it is `size` bytes and no more; undefined where it isn't. */
const wholeOf = async (
  file: FileHandle,
  size: number
): Promise<Buffer | undefined> => {
  const bytes = Buffer.alloc(size + 1);
  let at = 0;
  while (at <= size) {
    const { bytesRead } = await file.read(bytes, at, size + 1 - at, at);
    if (bytesRead === 0) {
      break;
    }
    at += bytesRead;
  }
  return at === size ? bytes.subarray(0, size) : undefined;
};

/** A file of a tree as it was read, all of it by one handle. */
export interface OwnFile {
  bytes: Buffer;
  mode: number;
  /** How many names it has, on its whole disk. */
  names: number;
}

/**
 * The path in the tree at `root` of what `path` there leads to: a project
 * may link its own files among themselves, and what reads one reads that
 * path. Undefined where nothing is, and where it leads out of the tree. What
 * is there may be another by the next moment, so it is read as any other
 * ({@link readOwn}).
 */
export const pathInside = (root: string, path: string): string | undefined => {
  const real = (at: string) =>
    textName(realpathSync(diskName(at), { encoding: "buffer" }));
  try {
    const inside = relative(real(root), real(nameIn(root, path)));
    return inside === ".." || inside.startsWith("../") ? undefined : inside;
  } catch {
    // Nothing is there, or nobody may look.
    return undefined;
  }
};

/** What {@link pathInside} finds, and what that is; undefined where there is neither, or nobody may look. */
export const foundInside = (
  root: string,
  path: string
): { found: Stats; path: string } | undefined => {
  const inside = pathInside(root, path);
  if (inside === undefined) {
    return;
  }
  try {
    return {
      found: lstatSync(diskName(nameIn(root, inside))),
      path: inside,
    };
  } catch {
    // Gone since, or its folder is closed.
    return undefined;
  }
};

/** Whether nothing is at `path`, whose folder is there. Throws where nobody may look, or a file is in the folder's place. */
const isMissing = (path: string): boolean =>
  lstatSync(diskName(path), { throwIfNoEntry: false }) === undefined;

/** {@link pathInside} of a `path` that may not be there yet, or not all of it: what is missing goes on from what is there. Undefined where a link on the way leads out of the tree, to its root, or nowhere, and where a file or a closed folder is on the way. */
export const wayInside = (root: string, path: string): string | undefined => {
  let way = "";
  const names = namesOf(path);
  for (const [depth, name] of names.entries()) {
    const next = nameIn(way, name);
    try {
      if (isMissing(nameIn(root, next))) {
        return [next, ...names.slice(depth + 1)].join("/");
      }
    } catch {
      // Nothing of the tree's can be there.
      return undefined;
    }
    const inside = pathInside(root, next);
    if (!inside) {
      return;
    }
    way = inside;
  }
  return way;
};

/** The whole of the regular file `path` of the tree at `root`, one of `most` bytes at most; undefined where nothing is. Throws a {@link NotOwn} for anything else, and for one that changed as it was read. */
export const readOwn = (
  root: string,
  path: string,
  most: number
): Promise<OwnFile | undefined> =>
  withOwn(root, path, async (file, found) => {
    if (found.size > most) {
      throw new NotOwn(path, "large");
    }
    const bytes = await wholeOf(file, Number(found.size));
    const since = await file.stat({ bigint: true });
    if (!bytes || since.mtimeNs !== found.mtimeNs) {
      throw new NotOwn(path, "changed");
    }
    return {
      bytes,
      mode: permissions(Number(found.mode)),
      names: Number(found.nlink),
    };
  }).catch(unlessGone(undefined));

/** Up to `length` bytes of the regular file `path` of the tree at `root` from `at`: fewer only where it ends first. Throws a {@link NotOwn} for anything else, and ENOENT for nothing. */
export const rangeOwn = (
  root: string,
  path: string,
  at: number,
  length: number
): Promise<Buffer> =>
  withOwn(root, path, async (file) => {
    const range = Buffer.alloc(length);
    let done = 0;
    while (done < length) {
      const left = length - done;
      const { bytesRead } = await file.read(range, done, left, at + done);
      if (bytesRead === 0) {
        break;
      }
      done += bytesRead;
    }
    return range.subarray(0, done);
  });

/** How an entry comes to its place. */
interface Laid {
  /**
   * What it is called, in its folder, until it is whole: a name on the
   * caller's record, by which it clears what an agent that was ended left.
   * Without one it has a name of its own ({@link HALF}), and the files that
   * were left so in the folder go first.
   */
  half?: string;
  /** It is on the disk before it has its name: for one that a person has nowhere else. */
  isFlushed?: boolean;
  /** Puts it in its place `to`, whole and called `half` in the open `folder`, for a caller that says what may go for it (place-where.ts). Where that is to stay this throws, with nothing left of `half`. */
  place?: (folder: Folder, half: string, to: string) => Promise<void>;
}

/** What a file is to say, and how it comes to: `bytes` themselves, or what writes them into the file as it is made. */
export interface Says extends Laid {
  bytes: Buffer | ((into: Sink) => Promise<void>);
  /** Given the file, whole but not by its name yet, for what else it is to have: its times, an attribute. */
  dress?: (file: FileHandle) => Promise<void>;
  /**
   * Given the same file by its name, last of all, for what may forbid that it
   * is renamed or taken away: an access list, then flags. Until it has its
   * name nobody but its owner may open such a file, then it gets its
   * permissions, then this: never one that is more open than it is to be.
   */
  guard?: (file: FileHandle) => Promise<void>;
}

/** What an entry is made of: a file's content and permissions, or where a link leads, as its text is. */
export type OwnEntry = (Says & { mode: number }) | (Laid & { link: string });

/** The entry `path` of the tree at `root` as it is there: what one like it is made of, a file's content read as that one is written, and what it is. Throws a {@link NotOwn} for what is no file and no link, and ENOENT for nothing. */
export const withEntry = async <T>(
  root: string,
  path: string,
  act: (made: ReadEntry, found: BigIntStats) => Promise<T>
): Promise<T> => {
  const there = await lstat(await wholePath(root, path), { bigint: true });
  if (there.isSymbolicLink()) {
    return await act({ link: await readOwnLink(root, path) }, there);
  }
  return await withOwn(root, path, (file, found) =>
    act(asRead(file, found, path), found)
  );
};

/** The open `file`, which is `path` of a tree and was `found`, as one like it is made of it. */
const asRead = (
  file: FileHandle,
  found: BigIntStats,
  path: string
): ReadEntry => {
  const isSame = async (isWhole: boolean): Promise<void> => {
    const { mtimeNs, size } = await file.stat({ bigint: true });
    if (!isWhole || mtimeNs !== found.mtimeNs || size !== found.size) {
      throw new NotOwn(path, "changed");
    }
  };
  const bytes = async (into: Sink): Promise<void> =>
    await isSame(await poured(file, Number(found.size), into));
  const copyTo = async (to: string): Promise<void> => {
    await copied(file, to, bytes);
    await isSame(true);
  };
  return { bytes, copyTo, mode: Number(found.mode) };
};

/** {@link withEntry} of the file or link `entry` of the open `folder`, which is `path` of the tree. */
export const withEntryIn = async <T>(
  folder: Folder,
  entry: string,
  path: string,
  act: (made: ReadEntry, found: BigIntStats) => Promise<T>
): Promise<T> => {
  const there = await folder.stat(entry);
  if (there?.isSymbolicLink()) {
    return await act({ link: await linkIn(folder, entry, path) }, there);
  }
  if (!there?.isFile()) {
    throw new NotOwn(path, there ? "kind" : "gone");
  }
  const file = await opened(folder, entry, path, READ).catch(
    (error: unknown) => {
      // It was a file a moment ago.
      throw isNoFile(error) ? new NotOwn(path, "changed") : error;
    }
  );
  try {
    const found = await file.stat({ bigint: true });
    return await act(asRead(file, found, path), found);
  } finally {
    await file.close();
  }
};

/** What a disk answers that shares no blocks between two files (clonefile(2)). */
const NO_CLONE = new Set(["ENOTSUP", "EXDEV"]);

/** The open `file` copied to the new file `to`, by the same blocks where the disk can, else as `bytes` reads it. `to` is in a folder nobody else writes in. */
const copied = async (
  file: FileHandle,
  to: string,
  bytes: (into: Sink) => Promise<void>
): Promise<void> => {
  if (isLinux) {
    // biome-ignore lint/suspicious/noBitwiseOperators: copyFile takes its flags as one bit set
    const flags = constants.COPYFILE_EXCL | constants.COPYFILE_FICLONE;
    await copyFile(`/proc/self/fd/${file.fd}`, to, flags);
    return;
  }
  system ??= openSystem();
  const { symbols } = system;
  const at = Buffer.concat([nameBytes(to), NUL]);
  const code =
    symbols.fclonefileat(file.fd, AT_FDCWD, at, 0) === 0
      ? undefined
      : errnoName(read.i32(symbols.__error() ?? 0, 0));
  if (code === undefined || !NO_CLONE.has(code)) {
    await settled(code, to);
    // Locked as the file is, it could not be given its permissions.
    liftAt(AT_FDCWD, to);
    return;
  }
  const made = await open(to, "wx", 0o600);
  try {
    await bytes(made);
  } finally {
    await made.close();
  }
};

/** Where the link `entry` of `folder` leads, which is `path` of the tree. */
const linkIn = async (
  folder: Folder,
  entry: string,
  path: string
): Promise<string> => {
  try {
    return await folder.readlink(entry);
  } catch (error) {
    throw errnoCode(error) === "EINVAL" ? new NotOwn(path, "changed") : error;
  }
};

/** Where the link `path` of the tree at `root` leads, as its text is; throws ENOENT for nothing, and a {@link NotOwn} for what is no link. */
export const readOwnLink = (root: string, path: string): Promise<string> =>
  inItsFolder(root, path, false, (folder, entry) =>
    linkIn(folder, entry, path)
  );

/** A name that nothing has. */
const newName = (): string => `.cawco-${randomBytes(8).toString("hex")}`;
const HALF = /^\.cawco-[0-9a-f]{16}$/u;

/** How long ago a {@link HALF} was last touched before nobody can still be writing it: by the time no call can set, as it may have another's own by then. */
const LEFT_MS = 5 * 60_000;

/** How many names are tried where one is taken. */
const TRIES = 5;

/** What the system answers of an entry that is closed to its owner by its access list or its flags, or by those of the folder it is in: macOS alone (own-locks.ts). */
const isForbidden = (error: unknown): boolean =>
  !isLinux && ["EACCES", "EPERM"].includes(errnoCode(error) ?? "");

/**
 * `act`, which takes `entry` away from `folder`, and where that is forbidden
 * once more with what forbids it taken off: the entry's own, which goes with
 * it, then the folder's for that long. A file with another name keeps its own
 * by that one ({@link whileLifted}): a package's file may be one with the
 * person's store. For what is CawCo's own alone.
 */
const freely = async (
  folder: Folder,
  entry: string,
  act: () => Promise<void>
): Promise<void> => {
  if (await isDone(act)) {
    return;
  }
  const inFolder = async (): Promise<void> => {
    if (!(await isDone(act))) {
      await whileLifted(folder.fd, folder.way, act);
    }
  };
  if (!(await isNamedTwice(folder, entry))) {
    liftAt(folder.fd, entry);
    await inFolder();
    return;
  }
  const file = await folder.open(entry, READ);
  try {
    await whileLifted(file.fd, `${folder.way}/${entry}`, inFolder);
  } finally {
    await file.close();
  }
};

/** Whether `act` went; false where the system forbids it ({@link isForbidden}). */
const isDone = async (act: () => Promise<void>): Promise<boolean> => {
  try {
    await act();
    return true;
  } catch (error) {
    if (isForbidden(error)) {
      return false;
    }
    throw error;
  }
};

/** Whether `entry` of `folder` is a file with another name. One that lets nobody ask is taken as one with none. */
const isNamedTwice = async (
  folder: Folder,
  entry: string
): Promise<boolean> => {
  const found = await folder.stat(entry).catch(() => undefined);
  return found?.isFile() === true && found.nlink > 1n;
};

/** Each file that {@link halfGone} said stays, by its folder and its name: it is met again with every file that comes there. */
const saidToStay = new Set<string>();

/** The file `half` of `folder`, which never came to its place, gone; one that stays is said, once. */
export const halfGone = async (folder: Folder, half: string): Promise<void> => {
  try {
    await freely(folder, half, () => folder.unlink(half));
  } catch (error) {
    const at = `${folder.way}/${half}`;
    if (errnoCode(error) !== "ENOENT" && !saidToStay.has(at)) {
      saidToStay.add(at);
      console.warn(
        `[files] ${half}, a file that was not finished, stays in ${folder.way}: ${error instanceof Error ? error.message : String(error)}`
      );
    }
  }
};

/** The files in `folder` that an agent that was ended had not made whole gone from there, those `age` old and more. One that can't be taken away stays. */
const leftCleared = async (folder: Folder, age: number): Promise<void> => {
  const names = await folder.list().catch(() => []);
  for (const entry of names.filter((name) => HALF.test(name))) {
    const found = await looked(folder, entry).catch(noop);
    if (found?.isFile() && Date.now() - Number(found.ctimeMs) >= age) {
      await halfGone(folder, entry);
    }
  }
};

/** What an agent that was ended left beside the file `path` of the tree at `root` gone, where nobody writes in that folder now. Where there is no such folder it left nothing. */
export const clearBeside = async (
  root: string,
  path: string
): Promise<void> => {
  try {
    await inItsFolder(root, path, false, (folder) => leftCleared(folder, 0));
  } catch (error) {
    if (!(error instanceof NotOwn || errnoCode(error) === "ENOENT")) {
      throw error;
    }
  }
};

/** Of `mode`, the group's permissions no more than everyone's: for a file that has another group than it was given them for. */
const groupless = (mode: number): number => {
  const group = Math.trunc(mode / 0o10) % 0o10;
  // biome-ignore lint/suspicious/noBitwiseOperators: permissions are bits
  const both = group & (mode % 0o10);
  return mode - (group - both) * 0o10;
};

/** `file`, just made, given the permissions `mode` and the group `group`; where the system doesn't give it that one, {@link groupless}. Answers those it has. */
const shared = async (
  file: FileHandle,
  mode: number,
  group: bigint | undefined
): Promise<number> => {
  const { gid, uid } = await file.stat();
  const isKept =
    group === undefined ||
    BigInt(gid) === group ||
    (await file.chown(uid, Number(group)).then(
      () => true,
      () => false
    ));
  const given = isKept ? mode : groupless(mode);
  await file.chmod(given);
  return given;
};

/** An entry that is whole, but not by its name yet. */
interface Begun {
  close: () => Promise<void>;
  /** What it gets once it has its name ({@link Says.guard}): most have all of it before. Answers a file's permissions. */
  finish: () => Promise<number | undefined>;
  half: string;
}

/** The new `file`, whole, open to read alone where a lease may be asked of it later (file-lease.ts): that is refused of a file its own maker has open to write. One whose permissions let nobody read it stays as it is. */
const asWritten = async (file: FileHandle): Promise<FileHandle> => {
  const whole = isLinux
    ? await open(`/proc/self/fd/${file.fd}`, constants.O_RDONLY).catch(noop)
    : undefined;
  if (!whole) {
    return file;
  }
  await file.close();
  return whole;
};

/** `made` whole as the entry `half` of `folder`, which isn't there yet; one that can't be made whole goes again. */
const begun = async (
  folder: Folder,
  half: string,
  made: OwnEntry,
  group: bigint | undefined
): Promise<Begun> => {
  if ("link" in made) {
    await folder.symlink(made.link, half);
    // What the folder hands down to it would keep it from its name.
    liftAt(folder.fd, half);
    return {
      close: () => Promise.resolve(),
      finish: () => Promise.resolve(undefined),
      half,
    };
  }
  let file = await folder.open(half, NEW, 0o600);
  try {
    const handed = liftOpen(file.fd);
    if (typeof made.bytes === "function") {
      await made.bytes(file);
    } else {
      await file.writeFile(made.bytes);
    }
    const isLast = handed !== undefined || made.guard !== undefined;
    const permitted = () => shared(file, permissions(made.mode), group);
    const given = isLast ? undefined : await permitted();
    await made.dress?.(file);
    if (made.isFlushed) {
      await file.sync();
    }
    file = await asWritten(file);
    const finish = async (): Promise<number> => {
      if (given !== undefined) {
        return given;
      }
      const last = await permitted();
      if (handed && !putGuard(file.fd, handed)) {
        throw new Error("the access list its folder gives it could not be set");
      }
      await made.guard?.(file);
      return last;
    };
    return { close: () => file.close(), finish, half };
  } catch (error) {
    await file.close();
    await halfGone(folder, half);
    throw error;
  }
};

/** {@link begun} by the name the caller has for it, or by one that nothing has. */
const halfOf = async (
  folder: Folder,
  made: OwnEntry,
  group: bigint | undefined
): Promise<Begun> => {
  const { half: called } = made;
  if (called !== undefined) {
    await freely(folder, called, () => folder.unlink(called)).catch(
      unless("ENOENT")
    );
    return await begun(folder, called, made, group);
  }
  await leftCleared(folder, LEFT_MS);
  for (let left = TRIES; ; left -= 1) {
    try {
      return await begun(folder, newName(), made, group);
    } catch (error) {
      if (errnoCode(error) !== "EEXIST" || left === 1) {
        throw error;
      }
    }
  }
};

/** What a disk answers that gives no file a second name (link(2)). */
const NO_LINK: ReadonlySet<string | undefined> = new Set([
  "EMLINK",
  "ENOSYS",
  "ENOTSUP",
  "EOPNOTSUPP",
  "EPERM",
]);

/** `entry` of `folder` by the name `to` too. Throws EEXIST where something has that name, and a {@link NotOwn} where the disk gives no file a second one. */
const linked = async (
  folder: Folder,
  entry: string,
  to: string
): Promise<void> => {
  try {
    await folder.link(entry, to);
  } catch (error) {
    const code = errnoCode(error);
    if (code === "EEXIST") {
      // A share may say so of the very link it made (link(2), BUGS).
      const [one, other] = [await folder.stat(entry), await folder.stat(to)];
      if (one && other && one.ino === other.ino && one.dev === other.dev) {
        return;
      }
    }
    throw NO_LINK.has(code) ? new NotOwn(to, "over") : error;
  }
};

/** `act`, a rename that replaces nothing; false on a disk that has none, where nothing was done. */
const isExclusive = async (act: () => Promise<void>): Promise<boolean> => {
  try {
    await act();
    return true;
  } catch (error) {
    if (NO_FLAG.has(errnoCode(error))) {
      return false;
    }
    throw error;
  }
};

/**
 * The whole entry `half` of `folder`, the caller's own, called `to`: in the
 * place of what is, or, `isNew`, only where nothing is, which throws EEXIST
 * otherwise. A disk whose every rename replaces (a share) gives it that name
 * as a second one, which never does, and then the first goes. One that gives
 * no file two names has no way that is sure to replace nothing, so nothing is
 * done there, and a {@link NotOwn} says so. What stands at `to` is never
 * taken away here, whatever failed: it may be someone's.
 */
export const named = async (
  folder: Folder,
  half: string,
  to: string,
  isNew: boolean
): Promise<void> => {
  if (!isNew) {
    await folder.rename(half, to, false);
    return;
  }
  if (!(await isExclusive(() => folder.rename(half, to, true)))) {
    await linked(folder, half, to);
    await halfGone(folder, half);
  }
};

/**
 * Someone else's `entry` of `folder` out of its place, called `aside`, a name
 * that only the caller gives and nothing has. By one rename, whatever the
 * disk: with a second name, and then the first gone, what someone saved at
 * the first in between would go. Not where it could not be put back
 * ({@link named}): that throws, with nothing moved.
 */
export const setAside = async (
  folder: Folder,
  entry: string,
  aside: string
): Promise<void> => {
  if (!(await isExclusive(() => folder.rename(entry, aside, true)))) {
    await linked(folder, entry, aside);
    await folder.unlink(aside);
    await folder.rename(entry, aside, false);
  }
};

/** The whole entry `half` of `folder` in its place `to` there, which is `path` of the tree; gone where it can't be. */
const placed = async (
  folder: Folder,
  half: string,
  to: string,
  path: string,
  { place }: OwnEntry,
  isNew: boolean
): Promise<void> => {
  if (place) {
    await place(folder, half, to);
    return;
  }
  try {
    if ((await folder.stat(to))?.isDirectory()) {
      throw new NotOwn(path, "folder");
    }
    await named(folder, half, to, isNew);
  } catch (error) {
    await halfGone(folder, half);
    throw error;
  }
};

/** `made` as the entry `to` of `folder`, which is `path` of the tree: in the place of the file or link that is there, or, `isNew`, only where nothing is. Throws a {@link NotOwn} where a folder is. Answers the permissions a file got. */
export const laid = async (
  folder: Folder,
  to: string,
  path: string,
  made: OwnEntry,
  isNew = false
): Promise<number | undefined> => {
  try {
    const before = isNew ? undefined : await folder.stat(to);
    const group = before?.isFile() ? before.gid : undefined;
    const { close, finish, half } = await halfOf(folder, made, group);
    try {
      await placed(folder, half, to, path, made, isNew);
      return await finish().catch((error: unknown) => {
        throw new Error(
          `${path} is in its place, but only its owner can open it, as its permissions or its access list could not be set: ${error instanceof Error ? error.message : String(error)}`,
          { cause: error }
        );
      });
    } finally {
      await close();
    }
  } catch (error) {
    throw asOwn(path, error);
  }
};

/**
 * The file `path` of the tree at `root` with what it `says`, and the
 * permissions it has. The file is there, a regular one with no other name;
 * throws a {@link NotOwn} for anything else, and ENOENT for none.
 */
export const writeOwn = (
  root: string,
  path: string,
  says: Says
): Promise<void> =>
  inItsFolder(root, path, false, async (folder, entry) => {
    const file = await opened(folder, entry, path, WRITE);
    try {
      const found = await file.stat();
      if (!found.isFile()) {
        throw new NotOwn(path, "kind");
      }
      if (found.nlink !== 1) {
        throw new NotOwn(path, found.nlink === 0 ? "gone" : "names");
      }
      await laid(folder, entry, path, { ...says, mode: found.mode });
    } finally {
      await file.close();
    }
  });

/** The new file `path` of the tree at `root` with what it `says` and the permissions `mode`, the folders it is in made. Throws a {@link NotOwn} where something stands. */
export const makeOwn = (
  root: string,
  path: string,
  says: Says & { mode: number }
): Promise<void> =>
  inItsFolder(root, path, true, async (folder, entry) => {
    await laid(folder, entry, path, says, true);
  });

/** `made` as the entry `path` of the tree at `root`, in the place of the file or link that is there, the folders it is in made. Throws a {@link NotOwn} where a folder is. */
export const putOwn = (
  root: string,
  path: string,
  made: OwnEntry
): Promise<void> =>
  inItsFolder(root, path, true, async (folder, entry) => {
    await laid(folder, entry, path, made);
  });

/**
 * One piece of the file `path` of the tree at `root`, which comes in several:
 * `bytes` put at the end of what is there of it by the name `half`, which the
 * first, `at` 0, makes; `whole`, on the last, the permissions it is given as
 * it takes its name, in the place of the file or link that is there. Answers
 * how much there was before: nothing is written where that is not `at`. A
 * list the folder hands down that forbids something is taken off and stays
 * off, unlike with {@link laid}: it is an input, in a session's own folder.
 */
export const pieceOwn = (
  root: string,
  path: string,
  {
    at,
    bytes,
    half,
    whole,
  }: {
    at: number;
    bytes: Buffer;
    half: string;
    whole: number | undefined;
  }
): Promise<number> =>
  inItsFolder(root, path, true, async (folder, entry) => {
    if (at === 0) {
      await freely(folder, half, () => folder.unlink(half)).catch(
        unless("ENOENT")
      );
    }
    try {
      const file = await folder.open(half, at === 0 ? NEW : MORE, 0o600);
      try {
        // What the folder hands down to it would keep it from its name.
        liftOpen(file.fd);
        const { nlink, size } = await file.stat();
        if (nlink !== 1) {
          throw new NotOwn(path, "names");
        }
        if (size !== at) {
          return size;
        }
        await file.writeFile(bytes);
        if (whole !== undefined) {
          await file.chmod(permissions(whole));
          await file.sync();
          await folder.rename(half, entry, false);
        }
        return at;
      } finally {
        await file.close();
      }
    } catch (error) {
      throw asOwn(path, error);
    }
  });

/** What `entry` of `folder` is, which is CawCo's own to take away; one that lets nobody ask is opened first. */
const looked = async (
  folder: Folder,
  entry: string
): Promise<BigIntStats | undefined> => {
  try {
    return await folder.stat(entry);
  } catch (error) {
    if (!isForbidden(error)) {
      throw error;
    }
    liftAt(folder.fd, entry);
    return await folder.stat(entry);
  }
};

/** The folder `entry` of `folder` open; undefined where it is there no more. */
const entered = async (
  folder: Folder,
  entry: string
): Promise<Folder | undefined> => {
  const inner = await folder
    .open(entry, FOLDER)
    .catch(unlessGone<undefined>(undefined));
  return inner && asFolder(inner, textName(Buffer.from(folder.at(entry))));
};

/** Whether the folder `entry` of `folder` went, or had gone, as one with nothing in it does. */
const isRemoved = async (folder: Folder, entry: string): Promise<boolean> => {
  try {
    await freely(folder, entry, () => folder.removeFolder(entry));
  } catch (error) {
    const code = errnoCode(error);
    if (code === "ENOTEMPTY" || code === "EEXIST") {
      return false;
    }
    unless("ENOENT")(error);
  }
  return true;
};

/** Whether a folder's permissions `mode` keep its owner from reading it or taking anything from it. */
const isClosed = (mode: number): boolean =>
  Math.floor(mode / 0o100) % 0o10 !== 0o7;

/** The folder `entry` of `folder` open to its owner: its own tools may have closed it, by its permissions, its access list or its flags, and it is on its way out. */
const letOpen = async (folder: Folder, entry: string): Promise<void> => {
  liftAt(folder.fd, entry);
  await folder
    .remode(entry, (had) => (isClosed(had) ? 0o700 : undefined))
    .catch(unless("ENOENT"));
};

/** The names of what holds more, moved up out of a folder ({@link emptied}), and why the first of what stays there does. */
interface Emptied {
  stays?: unknown;
  up: string[];
}

/** `entry` of `inner` gone, or, a folder that holds something, moved into `top`: answers the name it has there. */
const risen = async (
  inner: Folder,
  top: Folder,
  entry: string
): Promise<string | undefined> => {
  const found = await looked(inner, entry);
  if (!found?.isDirectory()) {
    await freely(inner, entry, () => inner.unlink(entry));
    return;
  }
  if (await isRemoved(inner, entry)) {
    return;
  }
  await letOpen(inner, entry);
  const name = newName();
  await freely(inner, entry, () => inner.moveTo(entry, top, name));
  return name;
};

/**
 * What is in `inner` gone, but for the folders that hold something: each of
 * those is moved into `top`. One that can't be keeps no other from it.
 */
const emptied = async (inner: Folder, top: Folder): Promise<Emptied> => {
  const out: Emptied = { up: [] };
  for (const entry of await inner.list().catch(unlessGone([]))) {
    try {
      const name = await risen(inner, top, entry);
      out.up.push(...(name === undefined ? [] : [name]));
    } catch (error) {
      if (errnoCode(error) !== "ENOENT") {
        out.stays ??= Object.assign(
          new Error(
            `${entry} can't be taken away: ${error instanceof Error ? error.message : String(error)}`,
            { cause: error }
          ),
          { code: errnoCode(error) }
        );
      }
    }
  }
  return out;
};

/** How many folders in one another are taken away at most: a path has 4096 bytes, so none can name half as many. Past it somebody makes more as fast as they go. */
const DEEPEST = 10_000;

/** The folder `one` of `top` emptied ({@link emptied}), and gone where nothing stays in it. */
const cleared = async (top: Folder, one: string): Promise<Emptied> => {
  const inner = await entered(top, one);
  if (!inner) {
    return { up: [] };
  }
  let out: Emptied;
  try {
    out = await emptied(inner, top);
  } finally {
    await inner.close();
  }
  // Something came there meanwhile: it is gone through once more.
  return out.stays === undefined && !(await isRemoved(top, one))
    ? { up: [...out.up, one] }
    : out;
};

/**
 * `entry` of `folder` gone, a folder with all that is in it. However deep it
 * is, three folders are open at once: what holds something is moved up into
 * `entry` itself, and emptied from there. What somebody else took away
 * meanwhile is gone as well. What can't be taken away stays with the folders
 * it is in, the rest goes, and then it throws for that.
 */
const allCleared = async (folder: Folder, entry: string): Promise<void> => {
  const found = await looked(folder, entry);
  if (!found?.isDirectory()) {
    await freely(folder, entry, () => folder.unlink(entry)).catch(
      unless("ENOENT")
    );
    return;
  }
  await letOpen(folder, entry);
  const top = await entered(folder, entry);
  if (!top) {
    return;
  }
  let stays: unknown;
  try {
    const first = await emptied(top, top);
    let folders = first.up;
    ({ stays } = first);
    for (let left = DEEPEST; folders.length > 0; left -= 1) {
      if (left === 0) {
        throw new NotOwn(entry, "busy");
      }
      const next: string[] = [];
      for (const one of folders) {
        const out = await cleared(top, one);
        stays ??= out.stays;
        next.push(...out.up);
      }
      folders = next;
    }
  } finally {
    await top.close();
  }
  if (stays !== undefined) {
    throw stays;
  }
  if (!(await isRemoved(folder, entry))) {
    throw new NotOwn(entry, "busy");
  }
};

/**
 * What is at `path` of the tree at `root` gone, a folder with all that is in
 * it, whatever forbids that. For a tree of CawCo's own alone: one that is
 * stopped half way leaves folders under other names than they had, and what
 * locked them is off. Throws a {@link NotOwn} where something on the way there
 * is no folder, or where somebody keeps writing in it.
 *
 * It takes as long as there is much in it, however deep that is: on macOS,
 * where some of its calls hold the event loop, 1.0 s for 2,000 folders in one
 * another with files beside them, no single call longer than 0.6 ms, where
 * `/bin/rm` took 63 s (macOS 27.0.1, APFS, 2026-12-26).
 */
export const clearOwn = async (root: string, path: string): Promise<void> => {
  try {
    await inItsFolder(root, path, false, allCleared);
  } catch (error) {
    // Only of the way there: what is gone in it is no failure of the clearing's.
    if (errnoCode(error) !== "ENOENT") {
      throw asOwn(path, error);
    }
  }
};

/** The file `path` of the tree at `root` gone, which is CawCo's own and never came to its place, whatever forbids that; nothing where none is there, or a folder. */
export const takeHalf = async (root: string, path: string): Promise<void> => {
  try {
    await inItsFolder(root, path, false, async (folder, entry) => {
      if ((await looked(folder, entry))?.isDirectory() === false) {
        await freely(folder, entry, () => folder.unlink(entry));
      }
    });
  } catch (error) {
    if (!(error instanceof NotOwn || errnoCode(error) === "ENOENT")) {
      throw error;
    }
  }
};

/** The file or link `path` of the tree at `root` gone. Throws a {@link NotOwn} where a folder stands there, or something on the way there is none. */
export const takeOwn = async (root: string, path: string): Promise<void> => {
  try {
    await inItsFolder(root, path, false, async (folder, entry) => {
      if ((await folder.stat(entry))?.isDirectory()) {
        throw new NotOwn(path, "folder");
      }
      await folder.unlink(entry);
    });
  } catch (error) {
    if (errnoCode(error) !== "ENOENT") {
      throw asOwn(path, error);
    }
  }
};

/** The file or link `path` of the tree at `root` gone; a folder stays, and where the way there is no folder of the tree's there is nothing. */
export const removeOwn = async (root: string, path: string): Promise<void> => {
  try {
    await takeOwn(root, path);
  } catch (error) {
    if (!(error instanceof NotOwn)) {
      throw error;
    }
  }
};

/** The file or folder `path` of the tree at `root` readable to its owner, and a folder open to go into, where it isn't: its own tools may have closed it. */
export const letRead = (root: string, path: string): Promise<void> =>
  inItsFolder(root, path, false, async (folder, entry) => {
    const found = await folder.stat(entry);
    const needs = found?.isDirectory() ? 0o700 : 0o400;
    if (!found || found.isSymbolicLink()) {
      return;
    }
    await folder.remode(entry, (had) => {
      // biome-ignore lint/suspicious/noBitwiseOperators: permissions are bits
      const mode = permissions(had) | needs;
      return mode === permissions(had) ? undefined : mode;
    });
  });

/** The entry `path` of the tree at `root`, a folder with all that is in it, as `to`, where nothing is yet; the folders over that are made. */
export const moveOwn = (
  root: string,
  path: string,
  to: string
): Promise<void> =>
  inItsFolder(root, path, false, (folder, entry) =>
    inItsFolder(root, to, true, (other, name) =>
      folder.moveTo(entry, other, name)
    )
  );

/** What is in the folder `path` of the tree at `root`, the empty path for `root` itself: each by its name and kind, a link as a link. Throws a {@link NotOwn} where something on the way there is no folder. */
export const listOwn = (root: string, path: string): Promise<Dirent[]> =>
  inItsFolder(root, nameIn(path, "_"), false, (folder) => folder.entries());
