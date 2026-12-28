/**
 * One pass over a folder, on a thread of its own (baseline-worker.ts): every
 * entry looked at, each file read that no earlier table knows as it is now,
 * and the table of it all written (baseline-table.ts). It reads the smallest
 * files first, so what is left when its time is up is the large ones.
 */
import {
  type BigIntStats,
  closeSync,
  constants,
  lstatSync,
  openSync,
  readdirSync,
  readlinkSync,
  readSync,
  writeSync,
} from "node:fs";
import { KIND, pathHash, Rows, Table } from "./baseline-table";
import { spelled } from "./kept-out";
import { diskName, nameIn, textName } from "./text-names";

/** What a pass is asked. */
export interface PassAsk {
  folder: string;
  /** Earlier tables of the folder, by which a file that did not change is not read again; one that is not there says nothing. */
  from: readonly string[];
  /** Where it writes its table. */
  into: string;
  /** Paths of the folder no workspace's work carries: each is noted as unread, and not gone into. */
  left: readonly string[];
  /** It may take this long, in milliseconds; null for as long as it takes. */
  within: number | null;
}

/** What a pass came to. */
export interface PassSaid {
  /** The bytes it read of files. */
  bytes: number;
  /** Every entry the folder has. */
  entries: number;
  /** Whether the folder is otherwise than the first of {@link PassAsk.from} says; where it isn't, that table stands and none was written. */
  isChanged: boolean;
  /** Whether its time was up before it had looked at every folder. */
  isCut: boolean;
  /** The files it had no time to read. */
  late: number;
  /** The files it read. */
  read: number;
  /** How long it looked, read and wrote, in milliseconds. */
  tookMs: { looked: number; read: number; wrote: number };
}

/** How much of a file is read at once. */
const PIECE_BYTES = 256 * 1024;

/** An entry of the folder, and its row. */
interface Noted {
  path: string;
  row: number;
}

/** A file that is to be read. */
interface Unread extends Noted {
  size: number;
}

/** What is unread by its size, each group holding files at most twice as large as the one before. */
class BySize {
  /** One for each power of two a size may have. */
  readonly #groups: Unread[][] = Array.from({ length: 65 }, () => []);

  add(unread: Unread): void {
    this.#groups[Math.ceil(Math.log2(unread.size + 1))]?.push(unread);
  }

  *[Symbol.iterator](): Generator<Unread> {
    for (const group of this.#groups) {
      yield* group;
    }
  }
}

/** The names in the folder at `path`, each as text that gives back its bytes; undefined where it can't be read. */
const namesOf = (path: string): string[] | undefined => {
  try {
    const names = readdirSync(diskName(path), { encoding: "utf8" });
    // Decoded, a name that is no UTF-8 is another's: those are read once more, as bytes.
    return names.some((name) => name.includes("\u{fffd}"))
      ? readdirSync(diskName(path), { encoding: "buffer" }).map(textName)
      : names;
  } catch {
    // Closed, or gone since its name was read.
  }
};

/** What is at `path`; `gone` where nothing is any more, and undefined where the system doesn't say, as in a folder that may be listed and not gone into. */
const entryAt = (path: string): BigIntStats | "gone" | undefined => {
  try {
    return (
      lstatSync(diskName(path), { bigint: true, throwIfNoEntry: false }) ??
      "gone"
    );
  } catch {
    // Said by its folder, of which not all is known then.
  }
};

const kindOf = (found: BigIntStats): (typeof KIND)[keyof typeof KIND] => {
  if (found.isFile()) {
    return KIND.file;
  }
  if (found.isDirectory()) {
    return KIND.folder;
  }
  return found.isSymbolicLink() ? KIND.link : KIND.other;
};

// biome-ignore lint/suspicious/noBitwiseOperators: open(2) takes its flags as one bit set
const READ = constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK;

const piece = Buffer.allocUnsafe(PIECE_BYTES);
/** Where a hash is written: Bun takes no smaller room than that of its longest. */
const sum = new Uint8Array(64);
const ID_BYTES = 32;

/** The hash of `bytes`, there until the next one. */
const hashed = (bytes: Uint8Array): Uint8Array => {
  Bun.CryptoHasher.hash("sha256", bytes, sum);
  return sum.subarray(0, ID_BYTES);
};

/** The hash of the file at `path`, of `size` bytes and no more; undefined where it can't be read, or changed since it was looked at, and `late` once `isOver` says so. */
const contentOf = (
  path: string,
  size: number,
  isOver: () => boolean
): Uint8Array | "late" | undefined => {
  const file = openSync(diskName(path), READ);
  try {
    // One byte more than it has is asked for, which says that it ends there.
    const first = readSync(file, piece, 0, Math.min(size + 1, PIECE_BYTES), 0);
    if (first === size && first < PIECE_BYTES) {
      return hashed(piece.subarray(0, first));
    }
    const hasher = new Bun.CryptoHasher("sha256");
    let at = 0;
    for (let got = first; got > 0 && at <= size;) {
      hasher.update(piece.subarray(0, got));
      at += got;
      if (isOver()) {
        return "late";
      }
      got = readSync(file, piece, 0, Math.min(size + 1 - at, PIECE_BYTES), at);
    }
    if (at === size) {
      hasher.digest(sum);
      return sum.subarray(0, ID_BYTES);
    }
  } finally {
    closeSync(file);
  }
};

/** The table at `path`, read whole; undefined with none there. */
const tableAt = async (path: string): Promise<Table | undefined> => {
  try {
    return Table.of(await Bun.file(path).arrayBuffer());
  } catch {
    // None yet: the folder's first pass.
  }
};

/** Every entry of the folder as it is looked at: its rows, and what of it is to be read. */
interface Looked {
  isCut: boolean;
  rows: Rows;
  unread: BySize;
}

const lookedAt = (
  { folder, left }: PassAsk,
  tables: readonly Table[],
  isOver: () => boolean
): Looked => {
  const skipped = new Set(left.map(spelled));
  const rows = new Rows();
  const unread = new BySize();
  const folders: Noted[] = [];
  /** Notes the entry at `path`; answers whether the system said what is there. */
  const note = (path: string): boolean => {
    const found = entryAt(nameIn(folder, path));
    if (!found || found === "gone") {
      return found === "gone";
    }
    const kind = kindOf(found);
    const row = rows.add(
      pathHash(path),
      kind,
      Number(found.mode % 0o1_0000n),
      found
    );
    if (skipped.has(spelled(path))) {
      return true;
    }
    if (kind === KIND.folder) {
      folders.push({ path, row });
    } else if (kind === KIND.link) {
      linkRead(rows, row, nameIn(folder, path));
    } else if (kind === KIND.file) {
      const isKnown = tables.some(
        (table) =>
          found.ctimeNs < table.tells &&
          found.mtimeNs < table.tells &&
          rows.knowFrom(row, table)
      );
      if (!isKnown) {
        unread.add({ path, row, size: Number(found.size) });
      }
    }
    return true;
  };
  note("");
  for (let next = folders.pop(); next; next = folders.pop()) {
    if (isOver()) {
      return { isCut: true, rows, unread };
    }
    const names = namesOf(nameIn(folder, next.path));
    let isKnown = names !== undefined;
    for (const name of names ?? []) {
      isKnown = note(nameIn(next.path, name)) && isKnown;
    }
    // Only one of which every entry is noted says of a name it lacks that nothing was there.
    if (isKnown) {
      rows.know(next.row);
    }
  }
  return { isCut: false, rows, unread };
};

const linkRead = (rows: Rows, row: number, path: string): void => {
  try {
    rows.know(
      row,
      hashed(readlinkSync(diskName(path), { encoding: "buffer" }))
    );
  } catch {
    // Another by now: it stays unread.
  }
};

/** `parts` written into the open `file`, each whole. */
const written = (file: number, parts: Iterable<Uint8Array>): void => {
  for (const part of parts) {
    for (let at = 0; at < part.length;) {
      at += writeSync(file, part, at);
    }
  }
};

export const pass = async (ask: PassAsk): Promise<PassSaid> => {
  const began = Date.now();
  const start = performance.now();
  const { folder, from, into, within } = ask;
  const isOver = (): boolean =>
    within !== null && performance.now() - start > within;
  const [first, ...others] = await Promise.all(from.map(tableAt));
  const tables = [first, ...others].filter((one) => one !== undefined);
  const { isCut, rows, unread } = lookedAt(ask, tables, isOver);
  const looked = performance.now();
  const said = { bytes: 0, late: 0, read: 0 };
  for (const { path, row, size } of unread) {
    if (isOver()) {
      said.late += 1;
      continue;
    }
    try {
      const id = contentOf(nameIn(folder, path), size, isOver);
      if (id === "late") {
        said.late += 1;
      } else if (id) {
        rows.know(row, id);
        said.bytes += size;
        said.read += 1;
      }
    } catch {
      // Closed to this account, or gone: nothing says what it had.
    }
  }
  const read = performance.now();
  const isChanged = said.read > 0 || !(first && rows.isAs(first));
  if (isChanged) {
    const file = openSync(into, "wx", 0o600);
    try {
      written(file, rows.parts(began, folder));
    } finally {
      closeSync(file);
    }
  }
  return {
    ...said,
    entries: rows.count,
    isChanged,
    isCut,
    tookMs: {
      looked: looked - start,
      read: read - looked,
      wrote: performance.now() - read,
    },
  };
};
