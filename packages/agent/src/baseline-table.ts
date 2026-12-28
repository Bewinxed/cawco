/**
 * THE TABLE OF WHAT A FOLDER HAS, one row a path, as baseline.ts keeps it on
 * disk: written whole by the pass that read the folder (baseline-pass.ts),
 * never changed in place, and read a few rows at a time by whoever asks what
 * stood at a path.
 *
 * The file: a head of {@link HEAD_BYTES} ({@link MAGIC}, how many rows, how
 * many slots, when its pass began), the rows of {@link ROW_BYTES}, the slots,
 * four bytes each, and the folder's own path to its end. A row is found by
 * the hash of its path, by way of the slot that hash falls on or the next
 * ones after it: each holds a row's number counted from one, and an empty one
 * ends the search. Two paths of one hash are answered as either, which can
 * make a conflict of a path and never hides one.
 *
 * Numbers are as the machine has them, little-endian on both it runs on: a
 * table stays on the machine that made it.
 */
import { open } from "node:fs/promises";
import { diskName, folderOf } from "./text-names";
import { folderVersion, GONE, type Version, versionOf } from "./version";

const MAGIC = Buffer.from("CawCoFT1");
const HEAD_BYTES = 64;
/** A row's words, 64 bits each: its path's hash; its size, two times and inode, by which a later pass knows it unchanged; its kind and permissions; then the hash of what it says. */
const ROW_WORDS = 10;
const ROW_BYTES = ROW_WORDS * 8;
const ID_AT = 48;
const ID_BYTES = 32;
/** The row's 32-bit words that hold its kind, and its permissions. */
const KIND_AT = 10;
const MODE_AT = 11;
/** The first and the last 32-bit word of a row's size, times and inode, and of all it says of its path. */
const STAT = [2, 9] as const;
const SAID = [KIND_AT, ROW_WORDS * 2 - 1] as const;

/** What a row is of. */
export const KIND = { file: 1, folder: 3, link: 2, other: 4 } as const;
type Kind = (typeof KIND)[keyof typeof KIND];
/** Beside its kind: all is known of it, a file or link read, a folder's every entry in the table. */
const KNOWN = 8;

/** The hash a path is found by. */
export const pathHash = (path: string): bigint =>
  Bun.hash.xxHash64(diskName(path));

/** What of an entry a later pass knows it by. */
interface Seen {
  ctimeNs: bigint;
  ino: bigint;
  mtimeNs: bigint;
  size: bigint;
}

/** The slots for `count` rows: twice as many at least, so a search ends soon. */
const slotsFor = (count: number): number => {
  let slots = 16;
  while (slots < count * 2) {
    slots *= 2;
  }
  return slots;
};

const headOf = (count: number, slots: number, began: number): Buffer => {
  const head = Buffer.alloc(HEAD_BYTES);
  MAGIC.copy(head);
  head.writeUInt32LE(count, 8);
  head.writeUInt32LE(slots, 12);
  head.writeDoubleLE(began, 16);
  return head;
};

interface Head {
  /** When the pass that wrote it began, epoch ms. */
  began: number;
  count: number;
  slots: number;
  /** Where the slots begin, and where the folder's path does. */
  slotsAt: number;
  tailAt: number;
}

/** What the head of a table says, whose file is `size` bytes; undefined for what is no table, or not all of one. */
const readHead = (head: Buffer, size: number): Head | undefined => {
  if (
    head.length < HEAD_BYTES ||
    !head.subarray(0, MAGIC.length).equals(MAGIC)
  ) {
    return;
  }
  const count = head.readUInt32LE(8);
  const slots = head.readUInt32LE(12);
  const slotsAt = HEAD_BYTES + count * ROW_BYTES;
  const tailAt = slotsAt + slots * 4;
  return slots >= count && size > tailAt
    ? { began: head.readDoubleLE(16), count, slots, slotsAt, tailAt }
    : undefined;
};

/** How many rows are made room for at once: 5 MB. */
const CHUNK_ROWS = 65_536;

interface Chunk {
  bytes: Uint8Array;
  halves: Uint32Array;
  words: BigUint64Array;
}

const newChunk = (): Chunk => {
  const room = new ArrayBuffer(CHUNK_ROWS * ROW_BYTES);
  return {
    bytes: new Uint8Array(room),
    halves: new Uint32Array(room),
    words: new BigUint64Array(room),
  };
};

/** The rows of a table being made. */
export class Rows {
  readonly #chunks: Chunk[] = [];
  count = 0;

  #of(row: number): { chunk: Chunk; at: number } {
    const chunk = this.#chunks[Math.floor(row / CHUNK_ROWS)];
    if (!chunk) {
      throw new Error(`the table has no row ${row}`);
    }
    return { at: row % CHUNK_ROWS, chunk };
  }

  /** A row for the path hashed `hash`; answers its number. */
  add(hash: bigint, kind: Kind, mode: number, seen: Seen): number {
    const row = this.count;
    if (row % CHUNK_ROWS === 0) {
      this.#chunks.push(newChunk());
    }
    this.count += 1;
    const { at, chunk } = this.#of(row);
    const word = at * ROW_WORDS;
    chunk.words[word] = hash;
    chunk.words[word + 1] = seen.size;
    chunk.words[word + 2] = seen.mtimeNs;
    chunk.words[word + 3] = seen.ctimeNs;
    chunk.words[word + 4] = seen.ino;
    chunk.halves[word * 2 + KIND_AT] = kind;
    chunk.halves[word * 2 + MODE_AT] = mode;
    return row;
  }

  /** All is known of `row`, whose content hashes to `id`; a folder has none. */
  know(row: number, id?: Uint8Array): void {
    const { at, chunk } = this.#of(row);
    const kind = at * ROW_WORDS * 2 + KIND_AT;
    chunk.halves[kind] = (chunk.halves[kind] ?? 0) + KNOWN;
    if (id) {
      chunk.bytes.set(id, at * ROW_BYTES + ID_AT);
    }
  }

  /** Whether `row` is of the file that `table` read already, unchanged since by its size, times and inode: then what that read is known of it too. */
  knowFrom(row: number, table: Table): boolean {
    const { at, chunk } = this.#of(row);
    const from = at * ROW_WORDS * 2;
    const id = table.idOf(chunk.halves, from);
    if (!id) {
      return false;
    }
    this.know(row, id);
    return true;
  }

  /** Whether `table` says the same of every path, and of no other. */
  isAs(table: Table): boolean {
    if (table.count !== this.count) {
      return false;
    }
    for (let row = 0; row < this.count; row += 1) {
      const { at, chunk } = this.#of(row);
      if (!table.says(chunk.halves, at * ROW_WORDS * 2)) {
        return false;
      }
    }
    return true;
  }

  /** The table's bytes in the order they are written, `began` when its pass did and `folder` what it is of. */
  *parts(began: number, folder: string): Generator<Uint8Array> {
    const slots = new Uint32Array(slotsFor(this.count));
    for (let row = 0; row < this.count; row += 1) {
      const { at, chunk } = this.#of(row);
      let slot = (chunk.halves[at * ROW_WORDS * 2] ?? 0) % slots.length;
      while (slots[slot] !== 0) {
        slot = (slot + 1) % slots.length;
      }
      slots[slot] = row + 1;
    }
    yield headOf(this.count, slots.length, began);
    for (const [n, { bytes }] of this.#chunks.entries()) {
      const rows = Math.min(this.count - n * CHUNK_ROWS, CHUNK_ROWS);
      yield bytes.subarray(0, rows * ROW_BYTES);
    }
    yield new Uint8Array(slots.buffer);
    yield Buffer.from(diskName(folder));
  }
}

/** How long before a pass began a file must have changed for its times to tell a later change from that one: some disks keep them by the second, or by two (FAT). */
const TELLING_MS = 2000;

/** A table read whole, for the pass after the one that made it. */
export class Table {
  readonly #bytes: Uint8Array;
  readonly #halves: Uint32Array;
  readonly #head: Head;
  readonly #slots: Uint32Array;
  /** The last change its times tell apart, in nanoseconds. */
  readonly tells: bigint;

  private constructor(bytes: ArrayBuffer, head: Head) {
    this.#bytes = new Uint8Array(bytes);
    this.#head = head;
    this.#halves = new Uint32Array(bytes, 0, head.slotsAt / 4);
    this.#slots = new Uint32Array(bytes, head.slotsAt, head.slots);
    this.tells = BigInt(Math.floor(head.began) - TELLING_MS) * 1_000_000n;
  }

  /** The table whose file is `bytes`; undefined for what is none. */
  static of(bytes: ArrayBuffer): Table | undefined {
    const head = readHead(
      Buffer.from(bytes, 0, Math.min(HEAD_BYTES, bytes.byteLength)),
      bytes.byteLength
    );
    return head && new Table(bytes, head);
  }

  get count(): number {
    return this.#head.count;
  }

  /** The hash of each file's and link's path. */
  pathsHeld(): BigUint64Array {
    const words = new BigUint64Array(
      this.#bytes.buffer,
      HEAD_BYTES,
      this.count * ROW_WORDS
    );
    const held = new BigUint64Array(this.count);
    let count = 0;
    for (let at = 0; at < words.length; at += ROW_WORDS) {
      const kind =
        (this.#halves[HEAD_BYTES / 4 + at * 2 + KIND_AT] ?? 0) % KNOWN;
      if (kind === KIND.file || kind === KIND.link) {
        held[count] = words[at] ?? 0n;
        count += 1;
      }
    }
    return held.slice(0, count);
  }

  /** Where this table has the path of the row at `from` of `halves`, by its words of 32 bits. */
  #at(halves: Uint32Array, from: number): number | undefined {
    const [slots, mine] = [this.#slots, this.#halves];
    for (
      let slot = (halves[from] ?? 0) % slots.length;
      ;
      slot = (slot + 1) % slots.length
    ) {
      const row = slots[slot] ?? 0;
      if (row === 0) {
        return;
      }
      const at = HEAD_BYTES / 4 + (row - 1) * ROW_WORDS * 2;
      if (mine[at] === halves[from] && mine[at + 1] === halves[from + 1]) {
        return at;
      }
    }
  }

  /** Whether the row at `from` of `halves` and the one here at `at` have the same words, from the `first` to the `last`. */
  #isSame(
    halves: Uint32Array,
    from: number,
    at: number,
    [first, last]: readonly [number, number]
  ): boolean {
    for (let word = first; word <= last; word += 1) {
      if (this.#halves[at + word] !== halves[from + word]) {
        return false;
      }
    }
    return true;
  }

  /** The hash this table has of the file that the row at `from` of `halves` is of: only where it was read, and is unchanged since by its size, times and inode. */
  idOf(halves: Uint32Array, from: number): Uint8Array | undefined {
    const at = this.#at(halves, from);
    return at !== undefined &&
      this.#halves[at + KIND_AT] === KIND.file + KNOWN &&
      this.#isSame(halves, from, at, STAT)
      ? this.#bytes.subarray(at * 4 + ID_AT, at * 4 + ID_AT + ID_BYTES)
      : undefined;
  }

  /** Whether this table says of a path what the row at `from` of `halves` does. */
  says(halves: Uint32Array, from: number): boolean {
    const at = this.#at(halves, from);
    return at !== undefined && this.#isSame(halves, from, at, SAID);
  }
}

/** What a row says of its path. */
interface Row {
  id: string;
  isKnown: boolean;
  kind: number;
  mode: number;
}

/** What {@link rowsIn} reads by: `length` bytes at `position`. */
type ReadAt = (length: number, position: number) => Promise<Buffer>;

/** How many slots are read at once: most searches end within. */
const SLOTS_READ = 16;

const rowIn = async (
  read: ReadAt,
  head: Head,
  path: string
): Promise<Row | undefined> => {
  const hash = pathHash(path);
  let from = Number(hash % BigInt(head.slots));
  for (let past = 0; past < head.slots;) {
    const length = Math.min(SLOTS_READ, head.slots - from);
    const slots = await read(length * 4, head.slotsAt + from * 4);
    for (let at = 0; at < length; at += 1) {
      const row = slots.readUInt32LE(at * 4);
      if (row === 0) {
        return;
      }
      const found = await read(ROW_BYTES, HEAD_BYTES + (row - 1) * ROW_BYTES);
      if (found.readBigUInt64LE(0) === hash) {
        const kind = found.readUInt32LE(KIND_AT * 4);
        return {
          id: found.toString("hex", ID_AT, ID_AT + ID_BYTES),
          isKnown: kind >= KNOWN,
          kind: kind % KNOWN,
          mode: found.readUInt32LE(MODE_AT * 4),
        };
      }
    }
    past += length;
    from = (from + length) % head.slots;
  }
};

/** What `row` had there; undefined where it was not read. */
const versionIn = ({ id, isKnown, kind, mode }: Row): Version | undefined => {
  switch (kind) {
    case KIND.folder:
      return folderVersion(mode);
    case KIND.file:
      return isKnown ? versionOf("file", mode, id) : undefined;
    case KIND.link:
      return isKnown ? versionOf("link", mode, id) : undefined;
    default:
      return;
  }
};

/**
 * What the folder that the table `file` is of had at `path`, from it, as its
 * pass read it: {@link GONE} where it had nothing, which only a folder over it
 * that was read to its end says; undefined where the table can't say, and with
 * no table there.
 */
export const versionInTable = async (
  file: string,
  path: string
): Promise<Version | undefined> => {
  const handle = await open(file, "r").catch(() => undefined);
  if (!handle) {
    return;
  }
  try {
    const read: ReadAt = async (length, position) => {
      const into = Buffer.alloc(length);
      const { bytesRead } = await handle.read(into, 0, length, position);
      return into.subarray(0, bytesRead);
    };
    const { size } = await handle.stat();
    const head = readHead(await read(HEAD_BYTES, 0), size);
    if (!head) {
      return;
    }
    const own = await rowIn(read, head, path);
    if (own) {
      return versionIn(own);
    }
    for (let over = path; over !== "";) {
      over = folderOf(over);
      const row = await rowIn(read, head, over);
      if (row) {
        return row.kind === KIND.folder && !row.isKnown ? undefined : GONE;
      }
    }
  } finally {
    await handle.close();
  }
};

/** The folder the table `file` is of; undefined for what is no table. */
export const folderOfTable = async (
  file: string
): Promise<Buffer | undefined> => {
  const bytes = Bun.file(file);
  const head = readHead(
    Buffer.from(await bytes.slice(0, HEAD_BYTES).arrayBuffer()),
    bytes.size
  );
  return head && Buffer.from(await bytes.slice(head.tailAt).arrayBuffer());
};
