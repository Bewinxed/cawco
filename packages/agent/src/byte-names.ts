/**
 * Paths as the bytes they are. A file's name on Linux is any bytes but `/`
 * and NUL, and git writes them as they are with `-z`; read as UTF-8 text, a
 * name that is not is another name, at which nothing stands. So whatever
 * reads a folder to say what is in it (folder-inventory.ts) or moves and
 * copies what it found keeps each path as {@link Bytes}, and only the words
 * a person reads are decoded ({@link shown}).
 */
import {
  chmod,
  lstat,
  mkdir,
  open,
  readdir,
  readlink,
  realpath,
  rename,
  rmdir,
  unlink,
} from "node:fs/promises";
import { errnoCode, unlessGone } from "@cawco/core/absent";
import { makeFolder } from "@cawco/core/folders";
import { type Locks, liftLocks, setLocks } from "./file-locks";
import { diskName, isUnspoken, nameBytes, textName } from "./text-names";

/** A path, one character for each of its bytes (latin1): joined, split and compared as text, and the same bytes again as {@link onDisk}. A path of ASCII alone is itself. */
export type Bytes = string;

/** The text `path` as its bytes, one that has names which are no UTF-8 (text-names.ts) among them. */
export const bytesOf = (path: string): Bytes =>
  nameBytes(path).toString("latin1");

/** The bytes `path` as text that gives them back (text-names.ts `textName`). */
export const textOf = (path: Bytes): string => textName(onDisk(path));

/** `path` as a file call takes it. */
export const onDisk = (path: Bytes): Buffer => Buffer.from(path, "latin1");

/** `paths` as a file lists them for a command that takes them with `-0`, NUL after each. */
export const nulList = (paths: readonly Bytes[]): Buffer =>
  onDisk(paths.map((path) => `${path}\0`).join(""));

/** `path` as a person reads it: a byte that is no UTF-8 as U+FFFD, which another name may truly have. For words alone. */
export const shown = (path: Bytes): string => onDisk(path).toString("utf8");

/** `name` in the folder `dir`; `dir` itself for no name, and `name` alone for no folder. */
export const pathIn = (dir: Bytes, name: Bytes): Bytes =>
  dir && name ? `${dir}/${name}` : dir || name;

/** Whether `path` names an entry in a folder by its way down from it: no absolute path, no empty part, and none that stays or goes up. */
export const isFromFolder = (path: Bytes): boolean =>
  !path.includes("\0") &&
  path.split("/").every((part) => part !== "" && part !== "." && part !== "..");

/** What the system answers of a path at which nothing stands: it is gone, or what holds it is no folder. */
const NOT_THERE: ReadonlySet<string | undefined> = new Set([
  "ENOENT",
  "ENOTDIR",
]);

/** Whether `error`, of a read of a path, says that nothing stands there ({@link NOT_THERE}). */
export const isNotThere = (error: unknown): boolean =>
  NOT_THERE.has(errnoCode(error));

/** For a read of a path in one tree that another tree has: `none` when nothing stands there ({@link isNotThere}), a file or a deletion's mark in a folder's place included; any other failure stands. */
export const unlessNotThere =
  <T>(none: T) =>
  (error: unknown): T => {
    if (isNotThere(error)) {
      return none;
    }
    throw error;
  };

/** What stands at `path`, a link as the link itself; undefined when nothing does. Any other failure throws. */
export const statAt = (path: Bytes) =>
  lstat(onDisk(path), { bigint: true }).catch(unlessNotThere(undefined));

/** How many entries are looked at or removed at once: past this the disk's own queue is the wait. */
const AT_ONCE = 128;

/** `act` on each of `items`, {@link AT_ONCE} side by side; the first that fails fails it, once those beside it have ended. */
export const forEach = async <T>(
  items: readonly T[],
  act: (item: T) => Promise<void>
): Promise<void> => {
  for (let at = 0; at < items.length; at += AT_ONCE) {
    const ended = await Promise.allSettled(
      items.slice(at, at + AT_ONCE).map(act)
    );
    const failed = ended.find((one) => one.status === "rejected");
    if (failed) {
      throw failed.reason;
    }
  }
};

/** What {@link statAt} reads of an entry. */
export type Stat = NonNullable<Awaited<ReturnType<typeof statAt>>>;

/** The names in the folder at `path`. */
export const namesIn = async (path: Bytes): Promise<Bytes[]> =>
  (await readdir(onDisk(path), { encoding: "buffer" })).map((name) =>
    name.toString("latin1")
  );

/** The names in the folder at the text path `path` (text-names.ts), each as such text; none when no folder is there. */
export const namesAt = async (path: string): Promise<string[]> =>
  (
    await readdir(diskName(path), { encoding: "buffer" }).catch(
      unlessNotThere([])
    )
  ).map(textName);

/** Where the link at the text path `path` leads, as such text. */
export const targetAt = async (path: string): Promise<string> =>
  textName(await readlink(diskName(path), { encoding: "buffer" }));

/** The real path of the text path `path`, as such text: every link on the way followed. */
export const realPathOf = async (path: string): Promise<string> =>
  textName(await realpath(diskName(path), { encoding: "buffer" }));

/** The folder at the text path `path` made with permissions `mode`, the one it is in there already. */
export const folderMadeAt = (path: string, mode?: number): Promise<void> =>
  isUnspoken(path)
    ? mkdir(diskName(path), { mode })
    : makeFolder(path, { mode });

/** How much of a file is read at once. */
const CHUNK_BYTES = 256 * 1024;

/** The hash of the file at `path` by `hasher`, fed what it already holds. */
export const hashFile = async (
  path: Bytes,
  hasher: Bun.CryptoHasher
): Promise<string> => {
  const file = await open(onDisk(path), "r");
  try {
    const chunk = Buffer.allocUnsafe(CHUNK_BYTES);
    for (;;) {
      const { bytesRead } = await file.read(chunk, 0, chunk.length, null);
      if (bytesRead === 0) {
        return hasher.digest("hex");
      }
      hasher.update(chunk.subarray(0, bytesRead));
    }
  } finally {
    await file.close();
  }
};

/** Every entry under the folder at `dir` that is no folder, by its path in it, one by one; none when nothing is there. A folder its owner may not read is one, ending in `/`: what is in it is there all the same. */
async function* entriesUnder(dir: Bytes): AsyncGenerator<Bytes> {
  const waiting: Bytes[] = [""];
  for (let at = waiting.pop(); at !== undefined; at = waiting.pop()) {
    let names: Bytes[];
    try {
      names = await namesIn(pathIn(dir, at));
    } catch (error) {
      if (errnoCode(error) === "EACCES") {
        yield `${at}/`;
        continue;
      }
      names = unlessGone<Bytes[]>([])(error);
    }
    for (const name of names) {
      const path = pathIn(at, name);
      if ((await statAt(pathIn(dir, path)))?.isDirectory()) {
        waiting.push(path);
      } else {
        yield path;
      }
    }
  }
}

/** Every one of {@link entriesUnder} the folder at `dir`. */
export const filesUnder = async (dir: Bytes): Promise<Bytes[]> =>
  await Array.fromAsync(entriesUnder(dir));

/** Whether anything but folders is under the folder at `dir`: answered at the first. */
export const holdsFiles = async (dir: Bytes): Promise<boolean> => {
  for await (const _found of entriesUnder(dir)) {
    return true;
  }
  return false;
};

/** A mode's permission bits, chmod(2)'s whole range. */
export const permissionsOf = (found: Stat): number =>
  Number(found.mode % 0o1_0000n);

/** The permission bits `mode` with its owner's read, write and search all set; undefined when they are. */
const openedMode = (mode: number): number | undefined => {
  const owner = Math.floor(mode / 0o100) % 0o10;
  return owner === 0o7 ? undefined : mode + (0o7 - owner) * 0o100;
};

/** The folder `path` is in. */
const parentOf = (path: Bytes): Bytes =>
  path.slice(0, path.lastIndexOf("/")) || "/";

/** What a step answers whose entry or folder is closed to its owner for now: by permissions, or on macOS by its flags or access list (file-locks.ts). */
const CLOSED: ReadonlySet<string | undefined> = new Set(
  process.platform === "darwin" ? ["EACCES", "EPERM"] : ["EACCES"]
);

/** What a step answers that the system refuses, and would again if it were asked again: the entry stays where it is. */
const REFUSED: ReadonlySet<string | undefined> = new Set([
  "EACCES",
  "EBUSY",
  "EEXIST",
  "EISDIR",
  "ENAMETOOLONG",
  "ENOTDIR",
  "ENOTEMPTY",
  "EPERM",
  "EXDEV",
]);

/** `error` when the system refused the step ({@link REFUSED}); any other is thrown. */
export const refusal = (error: unknown): Error => {
  if (error instanceof Error && REFUSED.has(errnoCode(error))) {
    return error;
  }
  throw error;
};

/** The step {@link whileOpen} runs, by what it touches. */
interface Step {
  act: () => Promise<void>;
  /** The folders it reads, or makes or takes names in, and any it gives another parent. */
  folders: readonly Bytes[];
  /** Where one of them is once `act` has run; nowhere for one that went. */
  now?: (at: Bytes) => Bytes | undefined;
  /** What else it moves, replaces or removes. */
  others?: readonly Bytes[];
}

/** What {@link openAll} took off, to be given back. */
interface Opened {
  locks: [Bytes, Locks][];
  modes: [Bytes, number][];
}

/** What keeps the owner of `folders` and `others` from changing them taken off, each noted in `had` as it goes. */
const openAll = async (
  { folders, others = [] }: Step,
  had: Opened
): Promise<void> => {
  for (const at of new Set([...folders, ...others])) {
    const locks = liftLocks(onDisk(at));
    if (locks) {
      had.locks.push([at, locks]);
    }
  }
  for (const folder of folders) {
    const found = await statAt(folder);
    const mode = found?.isDirectory() ? permissionsOf(found) : undefined;
    const writable = mode === undefined ? undefined : openedMode(mode);
    if (mode !== undefined && writable !== undefined) {
      await chmod(onDisk(folder), writable);
      had.modes.push([folder, mode]);
    }
  }
};

/**
 * `step`'s act, and when what it touches is {@link CLOSED} to its owner, the
 * act again with each of them open for that long ({@link onceOpen}).
 */
export const whileOpen = async (step: Step): Promise<void> => {
  try {
    await step.act();
  } catch (error) {
    if (!CLOSED.has(errnoCode(error))) {
      throw error;
    }
    await onceOpen(step);
  }
};

/**
 * `step`'s act with each entry it touches open to its owner for that long, for
 * an act that says otherwise that it was refused. Its `folders` go outermost
 * first, as one is reached through those over it. Permissions, flags and
 * access lists are given back, the innermost first, wherever the act left
 * what had them, which `now` says.
 */
export const onceOpen = async (step: Step): Promise<void> => {
  const { act, now = (at) => at } = step;
  const had: Opened = { locks: [], modes: [] };
  let done = false;
  try {
    await openAll(step, had);
    await act();
    done = true;
  } finally {
    for (const [folder, mode] of had.modes.toReversed()) {
      const at = done ? now(folder) : folder;
      if (at !== undefined) {
        await chmod(onDisk(at), mode).catch(unlessGone(undefined));
      }
    }
    for (const [entry, locks] of had.locks) {
      const at = done ? now(entry) : entry;
      if (at !== undefined) {
        try {
          setLocks(onDisk(at), locks);
        } catch {
          // The step is done all the same. A folder put away has them on its
          // record, which gives them back last and says when it can't.
        }
      }
    }
  }
};

/** What stands at `path`, and everything under it, given its owner's read, and a folder its search too, where it lacks one, and unlocked (file-locks.ts); but for the folders `but` names. A link is left as it is; one of another user's throws. */
export const openToOwner = async (
  path: Bytes,
  but: ReadonlySet<Bytes>
): Promise<void> => {
  if (but.has(path)) {
    return;
  }
  const found = await statAt(path);
  liftLocks(onDisk(path));
  if (!(found?.isDirectory() || found?.isFile())) {
    return;
  }
  const mode = permissionsOf(found);
  const owner = Math.floor(mode / 0o100) % 0o10;
  // Read is 4 and search is 1.
  const lacks =
    (owner < 4 ? 4 : 0) + (found.isDirectory() && owner % 2 === 0 ? 1 : 0);
  if (lacks > 0) {
    await chmod(onDisk(path), mode + lacks * 0o100);
  }
  if (found.isDirectory()) {
    for (const name of await namesIn(path)) {
      await openToOwner(pathIn(path, name), but);
    }
  }
};

/** What rmdir(2) answers for a folder that holds something: POSIX allows either. */
const HOLDS_SOMETHING: ReadonlySet<string | undefined> = new Set([
  "EEXIST",
  "ENOTEMPTY",
]);

/** The folder at `path` removed when it is empty; one that holds something, or is gone, is left. */
export const dropEmpty = (path: Bytes): Promise<void> =>
  whileOpen({
    act: () =>
      rmdir(onDisk(path))
        .catch(unlessGone(undefined))
        .catch((error: unknown) => {
          if (!HOLDS_SOMETHING.has(errnoCode(error))) {
            throw error;
          }
        }),
    folders: [parentOf(path)],
    others: [path],
  });

/** The file or link at `path` removed; one that is gone is no error. */
export const dropFile = (path: Bytes): Promise<void> =>
  whileOpen({
    act: () => unlink(onDisk(path)).catch(unlessGone(undefined)),
    folders: [parentOf(path)],
    others: [path],
  });

/** What stands at `from` renamed to `to`, whole, over a file standing there. A folder changes parent only while its owner may write it (rename(2), EACCES: "needed to update the .. entry"). */
export const moveEntry = (from: Bytes, to: Bytes): Promise<void> =>
  whileOpen({
    act: () => rename(onDisk(from), onDisk(to)),
    folders: [parentOf(from), parentOf(to), from],
    now: (at) => {
      if (at === from) {
        return to;
      }
      // What stood there is gone, and its locks were its own.
      return at === to ? undefined : at;
    },
    others: [to],
  });

/** Every folder under the folder at `dir`, and `dir`, removed where nothing but folders is in it. */
export const dropFolders = async (dir: Bytes): Promise<void> => {
  for (const name of await namesIn(dir).catch(unlessGone([]))) {
    const path = pathIn(dir, name);
    if ((await statAt(path))?.isDirectory()) {
      await dropFolders(path);
    }
  }
  await dropEmpty(dir);
};

/** {@link namesIn} the folder at `path`, opened to its owner for that long where it is closed; none when nothing is there. */
const namesOpened = async (path: Bytes): Promise<Bytes[]> => {
  let names: Bytes[] = [];
  await whileOpen({
    act: async () => {
      names = await namesIn(path).catch(unlessGone<Bytes[]>([]));
    },
    folders: [path],
  });
  return names;
};

/**
 * Everything in the folder `from` moved into the folder `to`, each at its
 * path: a folder `to` has too is gone into, and anything else is one rename.
 * `from` goes with its last entry. Run again after it was cut short, it
 * moves what is left. Answers the path of each entry the system would not
 * let go of ({@link refusal}), or that would take the place of one `replaces`
 * says no to, which is where it was; the rest is moved.
 */
export const mergeInto = async (
  from: Bytes,
  to: Bytes,
  replaces: (path: Bytes, there: Stat) => Promise<boolean> = () =>
    Promise.resolve(true)
): Promise<Bytes[]> => {
  const refused: Bytes[] = [];
  const merge = async (dir: Bytes): Promise<void> => {
    for (const name of await namesOpened(pathIn(from, dir))) {
      const path = pathIn(dir, name);
      const [source, target] = [pathIn(from, path), pathIn(to, path)];
      try {
        const [moved, there] = await Promise.all([
          statAt(source),
          statAt(target),
        ]);
        if (moved?.isDirectory() && there?.isDirectory()) {
          await merge(path);
        } else if (moved && there && !(await replaces(path, there))) {
          refused.push(path);
        } else if (moved) {
          await moveEntry(source, target);
        }
      } catch (error) {
        refusal(error);
        refused.push(path);
      }
    }
    await dropEmpty(pathIn(from, dir)).catch(refusal);
  };
  await merge("");
  return refused;
};

/** A command's end, its stdout one character a byte. */
export interface ByteRan {
  code: number;
  stderr: string;
  stdout: Bytes;
}

/** `argv` run to its end in `cwd` with `env`, `input` its stdin, its stdout kept as the bytes it wrote. */
export const runBytes = async (
  argv: readonly string[],
  {
    cwd,
    env,
    input,
  }: {
    cwd: string;
    env: Record<string, string | undefined>;
    input?: Bytes;
  }
): Promise<ByteRan> => {
  const child = Bun.spawn([...argv], {
    cwd,
    env,
    stdin: input === undefined ? "ignore" : onDisk(input),
    stdout: "pipe",
    stderr: "pipe",
  });
  const [stdout, stderr, code] = await Promise.all([
    new Response(child.stdout).arrayBuffer(),
    new Response(child.stderr).text(),
    child.exited,
  ]);
  return { code, stderr, stdout: Buffer.from(stdout).toString("latin1") };
};
