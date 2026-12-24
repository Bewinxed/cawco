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
  open,
  readdir,
  rename,
  rmdir,
  unlink,
} from "node:fs/promises";
import { errnoCode, unlessGone } from "@cawco/core/absent";

/** A path, one character for each of its bytes (latin1): joined, split and compared as text, and the same bytes again as {@link onDisk}. A path of ASCII alone is itself. */
export type Bytes = string;

/** The text `path` as its UTF-8 bytes. */
export const bytesOf = (path: string): Bytes =>
  Buffer.from(path, "utf8").toString("latin1");

/** `path` as a file call takes it. */
export const onDisk = (path: Bytes): Buffer => Buffer.from(path, "latin1");

/** `paths` as a file lists them for a command that takes them with `-0`, NUL after each. */
export const nulList = (paths: readonly Bytes[]): Buffer =>
  onDisk(paths.map((path) => `${path}\0`).join(""));

/** `path` as a person reads it: a byte that is no UTF-8 as U+FFFD. */
export const shown = (path: Bytes): string => onDisk(path).toString("utf8");

/** Where a byte that is no UTF-8 stands in a {@link textName}: U+DC80 to U+DCFF, halves of a pair no text holds alone. */
const LONE_BYTES = 0xdc_00;
const LONE = /[\u{dc80}-\u{dcff}]/u;

/**
 * A name as text that JSON carries and {@link diskName} gives back byte for
 * byte: itself, and one that is no UTF-8 with each byte past ASCII as a lone
 * surrogate (as Python's `surrogateescape` has them, PEP 383).
 */
export const textName = (name: Buffer): string => {
  const text = name.toString("utf8");
  return Buffer.from(text, "utf8").equals(name)
    ? text
    : Array.from(name, (byte) =>
        String.fromCharCode(byte < 0x80 ? byte : LONE_BYTES + byte)
      ).join("");
};

/** The {@link textName} or path of them `name` in the folder `dir`: Bun's `path.join` answers U+FFFD for a surrogate alone (1.4.5). */
export const nameIn = (dir: string, name: string): string =>
  dir.endsWith("/") ? `${dir}${name}` : `${dir}/${name}`;

/** A path of {@link textName}s as a file call takes it. */
export const diskName = (path: string): Buffer | string =>
  LONE.test(path)
    ? Buffer.concat(
        Array.from(path, (char) => {
          const code = char.charCodeAt(0);
          return LONE.test(char)
            ? Buffer.from([code - LONE_BYTES])
            : Buffer.from(char, "utf8");
        })
      )
    : path;

/** `name` in the folder `dir`; `dir` itself for no name, and `name` alone for no folder. */
export const pathIn = (dir: Bytes, name: Bytes): Bytes =>
  dir && name ? `${dir}/${name}` : dir || name;

/** What stands at `path`, a link as the link itself; undefined when nothing does. Any other failure throws. */
export const statAt = (path: Bytes) =>
  lstat(onDisk(path), { bigint: true }).catch(unlessGone(undefined));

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

/** The permission bits `mode` with its owner's read, write and search all set; undefined when its owner may write and search already. */
const openedMode = (mode: number): number | undefined => {
  const owner = Math.floor(mode / 0o100) % 0o10;
  // Write is 2 and search is 1.
  return owner % 4 === 3 ? undefined : mode + (0o7 - owner) * 0o100;
};

/** The folder `path` is in. */
const parentOf = (path: Bytes): Bytes =>
  path.slice(0, path.lastIndexOf("/")) || "/";

/**
 * `act`, and when one of `folders` refuses it because its owner may not
 * write there (EACCES), `act` again with each of them its owner's to write
 * for that long. A folder's permissions are given back wherever `act` left
 * it, which `now` says.
 */
const whileWritable = async (
  folders: readonly Bytes[],
  act: () => Promise<void>,
  now: (folder: Bytes) => Bytes = (folder) => folder
): Promise<void> => {
  try {
    await act();
    return;
  } catch (error) {
    if (errnoCode(error) !== "EACCES") {
      throw error;
    }
  }
  const opened: [Bytes, number][] = [];
  let done = false;
  try {
    for (const folder of folders) {
      const found = await statAt(folder);
      const mode = found?.isDirectory() ? permissionsOf(found) : undefined;
      const writable = mode === undefined ? undefined : openedMode(mode);
      if (mode !== undefined && writable !== undefined) {
        await chmod(onDisk(folder), writable);
        opened.push([folder, mode]);
      }
    }
    await act();
    done = true;
  } finally {
    for (const [folder, mode] of opened) {
      await chmod(onDisk(done ? now(folder) : folder), mode).catch(
        unlessGone(undefined)
      );
    }
  }
};

/** What stands at `path`, and everything under it, given its owner's read, and a folder its search too, where it lacks one; but for the folders `but` names. A link is left as it is; one of another user's throws. */
export const openToOwner = async (
  path: Bytes,
  but: ReadonlySet<Bytes>
): Promise<void> => {
  if (but.has(path)) {
    return;
  }
  const found = await statAt(path);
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
  whileWritable([parentOf(path)], () =>
    rmdir(onDisk(path))
      .catch(unlessGone(undefined))
      .catch((error: unknown) => {
        if (!HOLDS_SOMETHING.has(errnoCode(error))) {
          throw error;
        }
      })
  );

/** The file or link at `path` removed; one that is gone is no error. */
export const dropFile = (path: Bytes): Promise<void> =>
  whileWritable([parentOf(path)], () =>
    unlink(onDisk(path)).catch(unlessGone(undefined))
  );

/** What stands at `from` renamed to `to`, whole, over a file standing there. A folder changes parent only while its owner may write it (rename(2), EACCES: "needed to update the .. entry"). */
export const moveEntry = (from: Bytes, to: Bytes): Promise<void> =>
  whileWritable(
    [parentOf(from), parentOf(to), from],
    () => rename(onDisk(from), onDisk(to)),
    (folder) => (folder === from ? to : folder)
  );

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

/**
 * Everything in the folder `from` moved into the folder `to`, each at its
 * path: a folder `to` has too is gone into, and anything else is one rename.
 * `from` goes with its last entry. Run again after it was cut short, it
 * moves what is left.
 */
export const mergeInto = async (from: Bytes, to: Bytes): Promise<void> => {
  for (const name of await namesIn(from).catch(unlessGone([]))) {
    const source = pathIn(from, name);
    const target = pathIn(to, name);
    const [moved, there] = await Promise.all([statAt(source), statAt(target)]);
    if (moved?.isDirectory() && there?.isDirectory()) {
      await mergeInto(source, target);
    } else if (moved) {
      await moveEntry(source, target);
    }
  }
  await dropEmpty(from);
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
