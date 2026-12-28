/**
 * What a harness's store of conversations says of one that is not found in
 * it: the one rule every harness's start, delete, lookup and move goes by.
 *
 * A folder that reads is not yet the store. While its disk is away the
 * folder the disk stands in reads, empty, or with what was written there
 * meanwhile. So CawCo puts a mark of its own ({@link MARK}) into each store
 * it finds a conversation in, and keeps beside its own data, by that mark,
 * which conversations the store held when it was last read, folder by folder
 * ({@link StoreRecord}). From the two:
 *
 * | the folder                                | is                | a conversation not found in it       |
 * |-------------------------------------------|-------------------|--------------------------------------|
 * | has the mark                              | the store         | is gone, once every folder of it read |
 * | has none, and one is on record there      | in its place, as while its disk is away | may be in the store |
 * | has none, one on record there, but conversations in it older than the last look at that one | a store of its own, marked | is gone |
 * | has none, none on record, a conversation in it | a store found now, marked | is gone, but for what the hub names as having run there (below) |
 * | has none, and the person said that the one on record there is gone for good | what is there now | is gone          |
 * | has none, none on record, nothing in it   | never used here   | was never here, or its disk was away before CawCo first looked: a start or a delete, asked of one that ran, waits; a lookup answers that it is not held |
 *
 * And of a conversation on record in a store or a folder of one that can't
 * be read now, wherever it was found besides, that place may hold files of
 * it still ({@link lastSeen}).
 *
 * THE FIRST LOOK KNOWS OF NO MARK, so a folder with a conversation in it may
 * be the store, or stand in the place of one whose disk was away already.
 * What it can know is what the hub names as having run there: each of those
 * that is not in it is put on its record as {@link StoreRecord.unmet}, and
 * is never said to be gone by that store. It is once it is found anywhere,
 * or once the person says that nothing else was there ({@link giveUp}). A
 * folder that holds one of them is the store they were in, whenever it was
 * last written to.
 *
 * NOTHING STARTS ON A STORE THAT DOES NOT READ ({@link refuseShut}): asked
 * once before every start, whichever the harness (harness.ts `startsIn`), and
 * again while the session waits, until a start would hear of its
 * conversation ({@link hearsOf}).
 *
 * A folder in a store's place is never marked, however much is written into
 * it, as nothing tells it from the folder of a disk that is away: one a
 * person made anew, having deleted the folder itself, reads so too. One
 * emptied from inside keeps its mark, and is the store.
 *
 * Only the person can say that such a store is gone for good ({@link
 * giveUp}). Nothing waits on it from then on, no file is touched, and its
 * record stays, so that it is known by its mark should it come back: what
 * was deleted of it meanwhile ({@link noteDeleted}) is deleted from it then
 * ({@link deleteOwed}), and everything else in it is there again.
 *
 * OpenCode keeps its conversations in a database, not a file each: the
 * folder of each database is a store, marked the same, and what it holds is
 * read out of the database (harnesses/opencode.ts `opencodeStore`).
 */
import type { Dirent } from "node:fs";
import {
  lstat,
  readdir,
  readFile,
  rm,
  stat,
  utimes,
  writeFile,
} from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import { errnoCode, isGone, unlessGone } from "@cawco/core/absent";
import { type HarnessKind, harnessName } from "@cawco/core/harness/kinds";
import { makeLock } from "@cawco/core/keyed-lock";
import { conversationStoresDir } from "@cawco/core/paths/harnesses";
import { conversationGone, KindedError } from "@cawco/core/relaunch";
import { writeStateFile } from "@cawco/core/state-file";
import { controlWords } from "@cawco/core/words/controls";
import { harnessWords, storeWords } from "@cawco/core/words/harness";
import { Option, Schema } from "effect";
import { sameEntry } from "./relocate";

/** Why a place can't say what it holds; `store`, the root of the store that is not there, where that is why. */
export interface Unread {
  readonly store?: string;
  readonly why: string;
}

/** Whether a conversation that was not found is gone; why it can't be said, and `never` where nothing was ever seen stored. */
export type Absence =
  | { readonly proven: true }
  | (Unread & { readonly never?: true; readonly proven: false });

/** A conversation whose store can't be read now, so it can be neither found nor said to be gone (core frames.ts `ControlRefusal` `store-unread`). */
export class StoreUnread extends Error {
  readonly harness: HarnessKind;
  /** Nothing was ever seen stored there ({@link Absence}). */
  readonly never: boolean;
  /** The root of the store that is not there ({@link Unread}). */
  readonly store: string | undefined;
  readonly why: string;

  constructor(
    harness: HarnessKind,
    { never, store, why }: Unread & { readonly never?: true }
  ) {
    super(controlWords.storeUnread(harnessName(harness), why));
    this.name = "StoreUnread";
    this.harness = harness;
    this.never = never === true;
    this.store = store;
    this.why = why;
  }
}

/** A delete or a move found none of the conversation: done when it is gone, else thrown ({@link StoreUnread}), as it may be back with its disk. */
export const provenAbsent = (harness: HarnessKind, absence: Absence): void => {
  if (!absence.proven) {
    throw new StoreUnread(harness, absence);
  }
};

/** A lookup found none of the conversation: null when it is gone or its harness was never used here, else thrown ({@link StoreUnread}). */
export const notHeld = (harness: HarnessKind, absence: Absence): null => {
  if (!(absence.proven || absence.never)) {
    throw new StoreUnread(harness, absence);
  }
  return null;
};

/** What a session is told that can't start as its harness's store does not read, for `why`: no word on its conversation, and all it was sent waits for the store (core relaunch.ts `store-unread`). */
export const startWaits = (harness: HarnessKind, why: string): KindedError =>
  new KindedError(
    "store-unread",
    harnessWords.storeUnreadAtStart(harnessName(harness), why)
  );

/** What a session is told that starts on a conversation its harness has none of: that it is gone; else that the store can't be read ({@link startWaits}). */
export const conversationMissing = (
  harness: HarnessKind,
  absence: Absence
): KindedError =>
  absence.proven ? conversationGone() : startWaits(harness, absence.why);

const wordsOf = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

/** What CawCo's mark in a store is called: a file at its top, its text the store's id. No harness reads it, and Claude Code's clean-up leaves it (run on 2.1.358, the mark 80 days old). */
const MARK = ".cawco-store";

/** A store as it was last read. */
const StoreRecordSchema = Schema.Struct({
  /** The paths it was found at. */
  at: Schema.Array(Schema.String),
  /** The conversations in it, by the folder of it they are in. */
  held: Schema.Record(Schema.String, Schema.Array(Schema.String)),
  /** What its mark says. */
  id: Schema.String,
  /** The conversations the hub named that were not in it at the first look it named any (module doc); absent before that look. */
  unmet: Schema.optional(Schema.Array(Schema.String)),
});
type StoreRecord = typeof StoreRecordSchema.Type;

const decodeRecord = Schema.decodeUnknownOption(
  Schema.fromJsonString(StoreRecordSchema)
);

const recordFile = (harness: HarnessKind, id: string): string =>
  join(conversationStoresDir(), harness, `${id}.json`);

/** A conversation deleted, as its delete was asked (harness.ts `deleteSession`). */
const DeletedSchema = Schema.Struct({
  accountId: Schema.optional(Schema.NullOr(Schema.String)),
  dir: Schema.optional(Schema.String),
  id: Schema.String,
});
export type DeletedConversation = typeof DeletedSchema.Type;

/** The person's word that a store is gone for good: what was deleted of it since. It holds while the store is not there. */
const GivenUpSchema = Schema.Struct({ deleted: Schema.Array(DeletedSchema) });

const decodeGivenUp = Schema.decodeUnknownOption(
  Schema.fromJsonString(GivenUpSchema)
);

/** Beside the records, written by the agent's own thread alone, where the stores thread writes a record. */
const givenUpFile = (harness: HarnessKind, id: string): string =>
  join(conversationStoresDir(), harness, "given-up", `${id}.json`);

/** What was deleted of the store `id` since the person gave it up; undefined for one they did not. */
const givenUp = async (
  harness: HarnessKind,
  id: string
): Promise<readonly DeletedConversation[] | undefined> =>
  Option.getOrUndefined(
    decodeGivenUp(
      await readFile(givenUpFile(harness, id), "utf8").catch(unlessGone(""))
    )
  )?.deleted;

/** One change of what the person gave up at a time: many deletions end at once, and each adds to the same file. */
const givenUpTurns = makeLock();

const writeGivenUp = (
  harness: HarnessKind,
  id: string,
  deleted: readonly DeletedConversation[]
): Promise<void> =>
  writeStateFile(givenUpFile(harness, id), JSON.stringify({ deleted }));

/** Every store of `harness` on record here, by its record's file. */
const recordsOf = async (
  harness: string
): Promise<Map<string, StoreRecord>> => {
  const dir = join(conversationStoresDir(), harness);
  const records = new Map<string, StoreRecord>();
  for (const name of await readdir(dir).catch(unlessGone<string[]>([]))) {
    if (!name.endsWith(".json")) {
      continue;
    }
    const file = join(dir, name);
    const text = await readFile(file, "utf8").catch(unlessGone(""));
    const record = decodeRecord(text);
    if (Option.isSome(record)) {
      records.set(file, record.value);
    }
  }
  return records;
};

/** Whether the store of `record` is where it was last found. */
const isHere = async ({ at, id }: StoreRecord): Promise<boolean> =>
  (await Promise.all(at.map(markAt))).includes(id);

/** The id of the store at `root` by its mark; none where it has none, or can't be read. */
const markAt = async (root: string): Promise<string | undefined> =>
  (await readFile(join(root, MARK), "utf8").catch(() => "")).trim() ||
  undefined;

/** A harness's store of conversations. */
export interface Store {
  readonly harness: HarnessKind;
  readonly root: string;
  /** The person's own, which CawCo writes nothing into: it is taken for the store while it holds a conversation. */
  readonly unmarked?: true;
  readonly walk: () => Promise<StoreWalk>;
}

/** A store that is a folder with a file for each conversation. */
interface StoreFolder extends Omit<Store, "walk"> {
  /** How many folders down `root` its conversations are. */
  readonly depth: number;
  /** The conversation the file `name` is, if it is one's. */
  readonly idOf: (name: string) => string | undefined;
}

/** One walk through a store. Its folders are paths in its root, the root "". */
export interface StoreWalk {
  /** Why each folder that did not read did not. */
  readonly faults: Map<string, string>;
  /** The conversations in each folder that did. */
  readonly held: Map<string, string[]>;
}

/** What a walk through a store came to, by what is on record of it. Kept as data: the stores thread answers it. */
export interface StoreLook {
  /** Why what is at its root is not the store that was. */
  readonly away?: string;
  readonly faults: ReadonlyMap<string, string>;
  /** Its mark. */
  readonly id?: string;
  /** Why it holds nothing, where nothing was ever seen in it. */
  readonly never?: string;
  /** Why its root, which is there, did not read: whether it is the store that was is not known. */
  readonly refused?: string;
  readonly root: string;
  /** The hub never named what ran in it, so what is not in it is no word yet ({@link StoreRecord.unmet}). */
  readonly unasked?: true;
  /** Why a folder in it did not read whose conversations are not on record: any may be there. */
  readonly unknown?: string;
}

/** Whether folder `at` of a store is `folder` or in it. */
const isIn = (folder: string, at: string): boolean =>
  folder === "" || folder === at || at.startsWith(`${folder}/`);

/** Why the folder `at` of a store did not read, itself or one above it. */
const faultOver = (
  faults: ReadonlyMap<string, string>,
  at: string
): string | undefined => {
  for (const [folder, why] of faults) {
    if (isIn(folder, at)) {
      return why;
    }
  }
};

/**
 * A new mark put into the store at `root`; undefined where it takes no file.
 * One it has stays, so two looks at once agree on the first, but `over` puts
 * the new one in its place.
 */
const mark = async (
  root: string,
  over = false
): Promise<string | undefined> => {
  const file = join(root, MARK);
  const id = crypto.randomUUID();
  try {
    if (!over) {
      const taken = await writeFile(file, `${id}\n`, { flag: "wx" }).then(
        () => id,
        async (error: unknown) => {
          if (errnoCode(error) === "EEXIST") {
            return await markAt(root);
          }
          throw error;
        }
      );
      if (taken !== undefined) {
        return taken;
      }
      // One cut short as it was written, with nothing in it.
    }
    await writeStateFile(file, `${id}\n`, { inPlace: true });
    return id;
  } catch (error) {
    console.warn(
      `[conversation-store] ${root} takes no mark: ${wordsOf(error)}`
    );
  }
};

/** `record` of a store found at `root` too. A copy of a store that still stands elsewhere under the same mark is a store of its own, marked anew. */
const foundAt = async (
  record: StoreRecord,
  root: string
): Promise<StoreRecord | undefined> => {
  if (record.at.includes(root)) {
    return record;
  }
  const at = [root];
  for (const other of record.at) {
    if ((await markAt(other)) !== record.id) {
      continue;
    }
    if (!(await sameEntry(other, root))) {
      const id = await mark(root, true);
      return id ? { at: [root], held: {}, id } : undefined;
    }
    at.push(other);
  }
  return { ...record, at };
};

/** Whether `walk` found conversation `id`. */
const holdsOne = ({ held }: StoreWalk, id: string): boolean =>
  held.values().some((ids) => ids.includes(id));

/** `record` as `walk` found its store now: a folder that did not read keeps what was on record of it. `named`: what the hub says ran there, which the first look it is named to holds against it ({@link StoreRecord.unmet}). */
const readNow = (
  record: StoreRecord,
  walk: StoreWalk,
  named: ReadonlySet<string> | undefined
): StoreRecord => ({
  ...record,
  ...((record.unmet ?? named)
    ? {
        unmet: [...new Set(record.unmet ?? named)]
          .filter((id) => !holdsOne(walk, id))
          .toSorted(),
      }
    : {}),
  held: Object.fromEntries(
    [
      ...Object.entries(record.held).filter(
        ([folder]) => faultOver(walk.faults, folder) !== undefined
      ),
      ...[...walk.held].map(
        ([folder, ids]) => [folder, ids.toSorted()] as const
      ),
    ].filter(([, ids]) => ids.length > 0)
  ),
});

/** When a store was last looked at while it was there: its record is dated by each look. */
const lastHere = async (
  harness: HarnessKind,
  { id }: StoreRecord
): Promise<number> => (await stat(recordFile(harness, id))).mtimeMs;

/**
 * Whether the unmarked folder at `root`, where the stores `known` were, is a
 * store of its own: it holds a conversation one of them was named and never
 * had, or a folder of conversations in it has not changed since before one
 * of them was last there, so none of it was made in its place. A disk that
 * was away as CawCo first looked is back so.
 */
const isItsOwn = async (
  { harness, root }: Pick<Store, "harness" | "root">,
  known: readonly StoreRecord[],
  walk: StoreWalk
): Promise<boolean> => {
  if (known.some(({ unmet }) => unmet?.some((id) => holdsOne(walk, id)))) {
    return true;
  }
  const here = Math.max(
    ...(await Promise.all(known.map((one) => lastHere(harness, one))))
  );
  for (const [folder, ids] of walk.held) {
    if (ids.length === 0) {
      continue;
    }
    const info = await stat(join(root, folder)).catch(unlessGone(undefined));
    if (info && info.ctimeMs < here) {
      return true;
    }
  }
  return false;
};

/** `walk` through the marked store at `root` put on its record. */
const putOnRecord = async (
  { harness, root }: Pick<Store, "harness" | "root">,
  was: StoreRecord,
  walk: StoreWalk,
  named: ReadonlySet<string> | undefined
): Promise<StoreLook> => {
  const { faults } = walk;
  const record = await foundAt(was, root);
  if (!record) {
    return { faults, root };
  }
  const now = readNow(record, walk, named);
  const file = recordFile(harness, now.id);
  if (Bun.deepEquals(now, was)) {
    const date = new Date();
    await utimes(file, date, date);
  } else {
    await writeStateFile(file, JSON.stringify(now));
  }
  const onRecord = Object.keys(record.held);
  const unknown = [...faults].find(
    ([folder]) => !onRecord.some((at) => isIn(folder, at))
  )?.[1];
  return {
    faults,
    id: now.id,
    root,
    ...(now.unmet === undefined ? { unasked: true } : {}),
    ...(unknown === undefined ? {} : { unknown }),
  };
};

/** Whether anything is at `path`, whatever keeps it from being read; a link that leads nowhere is nothing. */
const isThere = (path: string): Promise<boolean> =>
  stat(path).then(
    () => true,
    (error: unknown) => !isGone(error)
  );

/** The stores on record at `root`: `known`, those a folder there is held against, and whether the person gave one up there (`given`). */
const knownAt = async (
  harness: HarnessKind,
  root: string,
  records: readonly StoreRecord[]
): Promise<{ given: boolean; known: StoreRecord[] }> => {
  const known: StoreRecord[] = [];
  let given = false;
  for (const one of records.filter(({ at }) => at.includes(root))) {
    if (await givenUp(harness, one.id)) {
      given = true;
    } else {
      known.push(one);
    }
  }
  return { given, known };
};

/** What `read`, a walk through the store at `root`, comes to, by the marks and the records (module doc), which are kept as it found them. `named`: the conversations the hub says ran in it, where the asker knows. */
export const recorded = async (
  store: Pick<Store, "harness" | "root" | "unmarked">,
  read: StoreWalk,
  named?: ReadonlySet<string>
): Promise<StoreLook> => {
  const { harness, root, unmarked } = store;
  const records = [...(await recordsOf(harness)).values()];
  const { given, known } = await knownAt(harness, root, records);
  const stands = await isThere(root);
  const walk = given && !stands ? { faults: new Map(), held: new Map() } : read;
  const { faults } = walk;
  const holds = [...walk.held.values()].some((ids) => ids.length > 0);
  const fault = faults.get("");
  let id = fault === undefined ? await markAt(root) : undefined;
  if (
    id === undefined &&
    known.length > 0 &&
    (fault !== undefined || !(await isItsOwn(store, known, walk)))
  ) {
    return {
      away: fault ?? storeWords.inItsPlace(root),
      faults,
      ...(stands && fault !== undefined ? { refused: fault } : {}),
      root,
    };
  }
  if (id === undefined && holds && !unmarked) {
    id = await mark(root);
  }
  if (id !== undefined) {
    const was = records.find((one) => one.id === id) ?? {
      at: [],
      held: {},
      id,
    };
    return await putOnRecord(store, was, walk, named);
  }
  const [first] = faults.values();
  return {
    faults,
    ...(stands && fault !== undefined ? { refused: fault } : {}),
    root,
    ...(first === undefined ? {} : { unknown: first }),
    ...(holds || given || first !== undefined
      ? {}
      : { never: storeWords.holdsNone(root) }),
  };
};

/** Why each folder of the store of `record` can't be read now, asked by its path; `looks`: the stores just looked through. None of one that is there and was not among them, nor of one the person gave up. */
const unreadOf = async (
  harness: HarnessKind,
  record: StoreRecord,
  looks: readonly StoreLook[]
): Promise<(folder: string) => Unread | undefined> => {
  const looked = looks.filter(({ id }) => id === record.id);
  if (looked.length > 0) {
    return (folder) => {
      const [why] = looked.flatMap(
        ({ faults }) => faultOver(faults, folder) ?? []
      );
      return why === undefined ? undefined : { why };
    };
  }
  if ((await isHere(record)) || (await givenUp(harness, record.id))) {
    return () => undefined;
  }
  const [refused] = looks.flatMap((look) =>
    look.refused !== undefined && record.at.includes(look.root)
      ? [look.refused]
      : []
  );
  if (refused !== undefined) {
    return () => ({ why: refused });
  }
  const [store = record.id] = record.at;
  return () => ({ store, why: storeWords.inItsPlace(store) });
};

/**
 * Why each of the conversations `ids` may still have files in a place that
 * can't be read now: it is on record in a store that is not there, and that
 * the person did not give up, or in a folder of one that did not read; or it
 * was named of a store, and is on no record as found ({@link
 * StoreRecord.unmet}).
 * `looks`: the stores just looked through.
 */
export const lastSeen = async (
  harness: HarnessKind,
  looks: readonly StoreLook[],
  ids: Iterable<string>
): Promise<Map<string, Unread>> => {
  const asked = new Set(ids);
  const seen = new Map<string, Unread>();
  const records = [...(await recordsOf(harness)).values()];
  const met = new Set(
    records.flatMap(({ held }) => Object.values(held).flat())
  );
  for (const record of records) {
    if (await givenUp(harness, record.id)) {
      continue;
    }
    const [root = record.id] = record.at;
    for (const id of asked.intersection(new Set(record.unmet))) {
      if (!met.has(id)) {
        seen.set(id, { store: root, why: storeWords.unmet(root) });
      }
    }
  }
  for (const record of records) {
    const unreadAt = await unreadOf(harness, record, looks);
    for (const [folder, there] of Object.entries(record.held)) {
      const unread = unreadAt(folder);
      if (unread) {
        for (const id of asked.intersection(new Set(there))) {
          seen.set(id, unread);
        }
      }
    }
  }
  return seen;
};

/** Why `look`'s store can't say what it holds, all of it or a folder in it. */
const unreadIn = ({
  away,
  faults,
  refused,
  root,
}: StoreLook): Unread | undefined => {
  const whole = away ?? faults.get("");
  if (whole !== undefined) {
    return refused === undefined
      ? { store: root, why: whole }
      : { why: refused };
  }
  const [why] = faults.values();
  return why === undefined ? undefined : { why };
};

/**
 * Whether a conversation found nowhere is gone: `own`, the stores it ran in
 * as far as the asker knows, `others`, the rest of its harness's here, and
 * `seen` why a place it was last seen in can't be read ({@link lastSeen}).
 */
export const absenceOf = (
  seen: Unread | undefined,
  own: readonly StoreLook[],
  others: readonly StoreLook[] = []
): Absence => {
  const [unread] = [
    ...(seen ? [seen] : []),
    ...own.flatMap((look) => unreadIn(look) ?? []),
    ...others.flatMap(({ unknown }) =>
      unknown === undefined ? [] : [{ why: unknown }]
    ),
  ];
  if (unread) {
    return { ...unread, proven: false };
  }
  const [never] = own.flatMap(({ never: why, root }) =>
    why === undefined ? [] : [{ store: root, why }]
  );
  return never ? { ...never, never: true, proven: false } : { proven: true };
};

/** Whether the way to `path`, where nothing is, ends in a link that leads nowhere, itself or a folder above it: it may lead to a disk that is away. */
const leadsNowhere = async (path: string): Promise<boolean> => {
  for (let at = path; ; at = dirname(at)) {
    const found = await lstat(at).catch(unlessGone(undefined));
    if (found) {
      return (
        found.isSymbolicLink() && (await stat(at).then(() => false, isGone))
      );
    }
    if (dirname(at) === at) {
      return false;
    }
  }
};

/** The entries of the folder at `path`: none where nothing is there, or only a file. Thrown, in words, where it does not read, a link that leads nowhere among them. */
export const folderEntries = async (path: string): Promise<Dirent[]> => {
  try {
    return await readdir(path, { withFileTypes: true });
  } catch (error) {
    if (
      errnoCode(error) === "ENOTDIR" ||
      (isGone(error) && !(await leadsNowhere(path)))
    ) {
      return [];
    }
    throw new Error(
      isGone(error)
        ? storeWords.leadsNowhere(path)
        : storeWords.unread(path, errnoCode(error) ?? wordsOf(error)),
      { cause: error }
    );
  }
};

/** Why the folder at `path` does not read; undefined where it does, or nothing is there. */
export const folderShut = (path: string): Promise<string | undefined> =>
  folderEntries(path).then(() => undefined, wordsOf);

/** A folder of conversations walked through. */
const walkOf = async ({
  root,
  depth,
  idOf,
}: Pick<StoreFolder, "depth" | "idOf" | "root">): Promise<StoreWalk> => {
  const walk: StoreWalk = { faults: new Map(), held: new Map() };
  const look = async (folder: string, left: number): Promise<void> => {
    const entries = await folderEntries(join(root, folder)).catch(wordsOf);
    if (typeof entries === "string") {
      walk.faults.set(folder, entries);
      return;
    }
    const ids: string[] = [];
    for (const entry of entries) {
      if (left > 0 && (entry.isDirectory() || entry.isSymbolicLink())) {
        await look(folder ? `${folder}/${entry.name}` : entry.name, left - 1);
        continue;
      }
      const id = idOf(entry.name);
      if (id !== undefined) {
        ids.push(id);
      }
    }
    walk.held.set(folder, ids);
  };
  await look("", depth);
  return walk;
};

/** The store a folder with a file for each conversation is. */
export const folderStore = ({ depth, idOf, ...store }: StoreFolder): Store => ({
  ...store,
  walk: () => walkOf({ depth, idOf, root: store.root }),
});

/** `store` looked through, and what is in it put on record: done wherever its conversations are listed, so the record is there when its disk is not. */
export const lookAt = async (store: Store): Promise<StoreLook> =>
  await recorded(store, await store.walk());

/** Whether conversation `id`, found nowhere, is gone from its harness: `store` is the one it ran in. */
export const absentFrom = async (
  store: Store,
  id: string
): Promise<Absence> => {
  const look = await lookAt(store);
  const seen = await lastSeen(store.harness, [look], [id]);
  return absenceOf(seen.get(id), [look]);
};

/** Whether conversation `id` is gone from its harness, of which nothing says where it ran, or whose files were just deleted where it was found: it is, unless it is on record in a store that is not there. */
export const absentAnywhere = async (
  harness: HarnessKind,
  id: string
): Promise<Absence> =>
  absenceOf((await lastSeen(harness, [], [id])).get(id), []);

/** Thrown where what is at `store`'s root does not read, or is not the store that was ({@link StoreUnread}): what is put there is covered once its disk is back. */
export const refuseAway = async (store: Store): Promise<void> => {
  const { away, faults, refused, root } = await lookAt(store);
  const why = away ?? faults.get("");
  if (why !== undefined) {
    throw new StoreUnread(
      store.harness,
      refused === undefined ? { store: root, why } : { why }
    );
  }
};

/** Why what is at `store`'s root is not the store that was; undefined while it is, or none ever was. */
export const standsIn = async (store: Store): Promise<string | undefined> =>
  (await markAt(store.root)) === undefined
    ? (await lookAt(store)).away
    : undefined;

/** Where a start keeps its conversation (harness.ts `startsIn`). */
export interface StartPlace {
  /** The folder of the store it writes in, where that is known before. */
  readonly folder?: string;
  /** Whether a start on conversation `id` hears of it, where more than the store says that. */
  readonly hears?: (id: string) => Promise<boolean>;
  /** Why the harness can't run there, though the store may read. */
  readonly shut?: () => Promise<string | undefined>;
  readonly store: Store;
}

/** Why nothing can start at `place` now: the store, the folder in it the start writes in, or one that conversation `id` was last seen in, does not read. */
const shutAt = async (
  { folder, shut, store }: StartPlace,
  id: string | undefined
): Promise<string | undefined> => {
  const { harness, root } = store;
  const records =
    id === undefined ? [] : [...(await recordsOf(harness)).values()];
  const folders = new Set([
    "",
    ...(folder === undefined ? [] : [folder]),
    ...records
      .filter(({ at }) => at.includes(root))
      .flatMap(({ held }) => Object.entries(held))
      .flatMap(([at, ids]) => (id && ids.includes(id) ? [at] : [])),
  ]);
  for (const one of folders) {
    const why = await folderShut(join(root, one));
    if (why !== undefined) {
      return why;
    }
  }
  return await shut?.();
};

/** Thrown where a start at `place`, on conversation `id` if it resumes one, can't read its store or write to it now ({@link startWaits}). */
export const refuseShut = async (
  place: StartPlace,
  id: string | undefined
): Promise<void> => {
  const why = await shutAt(place, id);
  if (why !== undefined) {
    throw startWaits(place.store.harness, why);
  }
};

/** Whether a start at `place` would hear of conversation `id` now, that it is there or that it is gone, or begin one, where it has none yet. */
export const hearsOf = async (
  place: StartPlace,
  id: string | null
): Promise<boolean> => {
  if ((await shutAt(place, id ?? undefined)) !== undefined) {
    return false;
  }
  if (id === null) {
    return true;
  }
  const { hears, store } = place;
  if (hears) {
    return await hears(id);
  }
  const walk = await store.walk();
  const look = await recorded(store, walk);
  const seen = await lastSeen(store.harness, [look], [id]);
  return holdsOne(walk, id) || absenceOf(seen.get(id), [look]).proven;
};

/**
 * The store of `harness` that was at `root` is gone for good, as the person
 * says: nothing waits on it any more, and what is at `root` now is the store
 * (module doc). No file of any store is touched. One that is back by now is
 * there, and is no store gone.
 */
export const giveUp = (harness: HarnessKind, root: string): Promise<void> =>
  givenUpTurns.run(() => giveUpNow(harness, root));

const giveUpNow = async (harness: HarnessKind, root: string): Promise<void> => {
  const records = [...(await recordsOf(harness)).values()];
  let known = false;
  for (const record of records.filter(({ at }) => at.includes(root))) {
    known = true;
    if (await givenUp(harness, record.id)) {
      continue;
    }
    if (await isHere(record)) {
      // What it was named and never had was nowhere else.
      await writeStateFile(
        recordFile(harness, record.id),
        JSON.stringify({ ...record, unmet: [] } satisfies StoreRecord)
      );
    } else {
      await writeGivenUp(harness, record.id, []);
    }
  }
  if (!known) {
    // One never seen: its disk was away before CawCo first looked.
    const id = crypto.randomUUID();
    await writeStateFile(
      recordFile(harness, id),
      JSON.stringify({ at: [root], held: {}, id } satisfies StoreRecord)
    );
    await writeGivenUp(harness, id, []);
  }
};

/** Conversation `one` of `harness` was deleted: owed too to each store the person gave up that it was last seen in, should that come back. */
export const noteDeleted = (
  harness: HarnessKind,
  one: DeletedConversation
): Promise<void> => givenUpTurns.run(() => noteDeletedNow(harness, one));

const noteDeletedNow = async (
  harness: HarnessKind,
  one: DeletedConversation
): Promise<void> => {
  for (const record of (await recordsOf(harness)).values()) {
    const deleted = await givenUp(harness, record.id);
    if (
      deleted &&
      !deleted.some(({ id }) => id === one.id) &&
      Object.values(record.held).some((ids) => ids.includes(one.id)) &&
      !(await isHere(record))
    ) {
      await writeGivenUp(harness, record.id, [...deleted, one]);
    }
  }
};

/** What was deleted of `harness`'s stores while the person had given them up, deleted by `run` from each that is back; one that fails is said, and tried at the next look. */
export const deleteOwed = (
  harness: HarnessKind,
  run: (one: DeletedConversation) => Promise<void>
): Promise<void> => givenUpTurns.run(() => deleteOwedNow(harness, run));

const deleteOwedNow = async (
  harness: HarnessKind,
  run: (one: DeletedConversation) => Promise<void>
): Promise<void> => {
  for (const record of (await recordsOf(harness)).values()) {
    const deleted = await givenUp(harness, record.id);
    if (!(deleted && (await isHere(record)))) {
      continue;
    }
    const left: DeletedConversation[] = [];
    for (const one of deleted) {
      try {
        await run(one);
      } catch (error) {
        left.push(one);
        console.warn(
          `[conversation-store] ${harness} conversation ${one.id}, deleted while its store was away, stays in it for now: ${wordsOf(error)}`
        );
      }
    }
    if (left.length > 0) {
      await writeGivenUp(harness, record.id, left);
    } else {
      await rm(givenUpFile(harness, record.id), { force: true });
    }
  }
};

/** The roots of every store of `harness` on record here, but of those the person gave up. */
export const rootsOnRecord = async (
  harness: HarnessKind
): Promise<string[]> => {
  const roots: string[] = [];
  for (const { at, id } of (await recordsOf(harness)).values()) {
    if (!(await givenUp(harness, id))) {
      roots.push(...at);
    }
  }
  return roots;
};

/** What is on record of every store in folder `path` forgotten, as CawCo took the conversations out and removed it. */
export const forgetStoresIn = async (path: string): Promise<void> => {
  const root = conversationStoresDir();
  for (const harness of await readdir(root).catch(unlessGone<string[]>([]))) {
    for (const [file, { at }] of await recordsOf(harness)) {
      if (at.every((one) => one.startsWith(`${path}/`))) {
        await rm(file, { force: true });
        await rm(join(root, harness, "given-up", basename(file)), {
          force: true,
        });
      }
    }
  }
};

/** Whether `entry` of folder `dir` is a folder, a link that leads to one too. */
export const isFolder = async (
  dir: string,
  entry: Dirent
): Promise<boolean> => {
  if (!entry.isSymbolicLink()) {
    return entry.isDirectory();
  }
  return await readdir(join(dir, entry.name)).then(
    () => true,
    (error: unknown) => {
      if (isGone(error) || errnoCode(error) === "ENOTDIR") {
        return false;
      }
      throw error;
    }
  );
};
