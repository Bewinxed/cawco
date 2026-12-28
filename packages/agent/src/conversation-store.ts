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
 * | has none, none on record, a conversation in it | a store found now, marked | is gone                 |
 * | has none, none on record, nothing in it   | never used here   | was never here, or its disk was away before CawCo first looked: a start or a delete, asked of one that ran, waits; a lookup answers that it is not held |
 *
 * And of a conversation on record in a store or a folder of one that can't
 * be read now, wherever it was found besides, that place may hold files of
 * it still ({@link lastSeen}).
 *
 * A folder in a store's place is never marked, however much is written into
 * it, as nothing tells it from the folder of a disk that is away: one a
 * person made anew, having deleted the folder itself, reads so too. One
 * emptied from inside keeps its mark, and is the store.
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
import { join } from "node:path";
import { errnoCode, isGone, unlessGone } from "@cawco/core/absent";
import { type HarnessKind, harnessName } from "@cawco/core/harness/kinds";
import { conversationStoresDir } from "@cawco/core/paths/harnesses";
import { conversationGone, KindedError } from "@cawco/core/relaunch";
import { writeStateFile } from "@cawco/core/state-file";
import { controlWords } from "@cawco/core/words/controls";
import { harnessWords } from "@cawco/core/words/harness";
import { Option, Schema } from "effect";
import { sameEntry } from "./relocate";

/** Whether a conversation that was not found is gone; `why` it can't be said, and `never` where nothing was ever seen stored. */
export type Absence =
  | { readonly proven: true }
  | { readonly never?: true; readonly proven: false; readonly why: string };

/** `store` holds no conversation at all, as said of it. */
export const holdsNone = (store: string): string =>
  `nothing is stored in ${store}, as when its disk is away`;

/** The folder at `store` is not the store that was there. */
const inItsPlace = (store: string): string =>
  `${store} isn't the folder it was, as when its disk is away`;

/** A conversation whose store can't be read now, so it can be neither found nor said to be gone (core `saysStoreUnread`). */
export class StoreUnread extends Error {
  /** Nothing was ever seen stored there ({@link Absence}). */
  readonly never: boolean;

  constructor(harness: HarnessKind, why: string, never = false) {
    super(controlWords.storeUnread(harnessName(harness), why));
    this.name = "StoreUnread";
    this.never = never;
  }
}

/** A delete or a move found none of the conversation: done when it is gone, else thrown ({@link StoreUnread}), as it may be back with its disk. */
export const provenAbsent = (harness: HarnessKind, absence: Absence): void => {
  if (!absence.proven) {
    throw new StoreUnread(harness, absence.why, absence.never);
  }
};

/** A lookup found none of the conversation: null when it is gone or its harness was never used here, else thrown ({@link StoreUnread}). */
export const notHeld = (harness: HarnessKind, absence: Absence): null => {
  if (!(absence.proven || absence.never)) {
    throw new StoreUnread(harness, absence.why);
  }
  return null;
};

/**
 * What a session is told that starts on a conversation its harness has none
 * of: that it is gone; else that the store can't be read, which is no word
 * on the conversation, and keeps all the session was sent for its next start
 * (core relaunch.ts `not-written`).
 */
export const conversationMissing = (
  harness: HarnessKind,
  absence: Absence
): KindedError =>
  absence.proven
    ? conversationGone()
    : new KindedError(
        "not-written",
        harnessWords.storeUnreadAtStart(harnessName(harness), absence.why)
      );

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
});
type StoreRecord = typeof StoreRecordSchema.Type;

const decodeRecord = Schema.decodeUnknownOption(
  Schema.fromJsonString(StoreRecordSchema)
);

const recordFile = (harness: HarnessKind, id: string): string =>
  join(conversationStoresDir(), harness, `${id}.json`);

/** Every store of `harness` on record here. */
const recordsOf = async (harness: HarnessKind): Promise<StoreRecord[]> => {
  const dir = join(conversationStoresDir(), harness);
  const records: StoreRecord[] = [];
  for (const name of await readdir(dir).catch(unlessGone<string[]>([]))) {
    const text = await readFile(join(dir, name), "utf8").catch(unlessGone(""));
    records.push(...Option.toArray(decodeRecord(text)));
  }
  return records;
};

/** The id of the store at `root` by its mark; none where it has none, or can't be read. */
const markAt = async (root: string): Promise<string | undefined> =>
  (await readFile(join(root, MARK), "utf8").catch(() => "")).trim() ||
  undefined;

/** A harness's folder of conversations. */
export interface StoreFolder {
  /** How many folders down `root` its conversations are. */
  readonly depth: number;
  readonly harness: HarnessKind;
  /** The conversation the file `name` is, if it is one's. */
  readonly idOf: (name: string) => string | undefined;
  readonly root: string;
  /** The person's own, which CawCo writes nothing into: it is taken for the store while it holds a conversation. */
  readonly unmarked?: true;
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

/** `record` as `walk` found its store now: a folder that did not read keeps what was on record of it. */
const readNow = (record: StoreRecord, walk: StoreWalk): StoreRecord => ({
  ...record,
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
 * store of its own: a folder of conversations in it has not changed since
 * before one of them was last there, so none of it was made in its place. A
 * disk that was away as CawCo first looked is back so.
 */
const isItsOwn = async (
  { harness, root }: Pick<StoreFolder, "harness" | "root">,
  known: readonly StoreRecord[],
  walk: StoreWalk
): Promise<boolean> => {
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
  { harness, root }: Pick<StoreFolder, "harness" | "root">,
  was: StoreRecord,
  walk: StoreWalk
): Promise<StoreLook> => {
  const { faults } = walk;
  const record = await foundAt(was, root);
  if (!record) {
    return { faults };
  }
  const now = readNow(record, walk);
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
    ...(unknown === undefined ? {} : { unknown }),
  };
};

/** What `walk` through the store at `root` comes to, by the marks and the records (module doc), which are kept as it found them. */
export const recorded = async (
  store: Pick<StoreFolder, "harness" | "root" | "unmarked">,
  walk: StoreWalk
): Promise<StoreLook> => {
  const { harness, root, unmarked } = store;
  const { faults } = walk;
  const records = await recordsOf(harness);
  const known = records.filter((one) => one.at.includes(root));
  const holds = [...walk.held.values()].some((ids) => ids.length > 0);
  const fault = faults.get("");
  let id = fault === undefined ? await markAt(root) : undefined;
  if (
    id === undefined &&
    known.length > 0 &&
    (fault !== undefined || !(await isItsOwn(store, known, walk)))
  ) {
    return { away: fault ?? inItsPlace(root), faults };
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
    return await putOnRecord(store, was, walk);
  }
  const [first] = faults.values();
  return {
    faults,
    ...(first === undefined ? {} : { unknown: first }),
    ...(holds || first !== undefined ? {} : { never: holdsNone(root) }),
  };
};

/**
 * Why each of the conversations `ids` may still have files in a place that
 * can't be read now: it is on record in a store that is not there, or in a
 * folder of one that did not read. `looks`: the stores just looked through.
 */
export const lastSeen = async (
  harness: HarnessKind,
  looks: readonly StoreLook[],
  ids: Iterable<string>
): Promise<Map<string, string>> => {
  const asked = new Set(ids);
  const seen = new Map<string, string>();
  for (const { at, held, id } of await recordsOf(harness)) {
    const looked = looks.filter((look) => look.id === id);
    let away: string | undefined;
    if (looked.length === 0) {
      const marks = await Promise.all(at.map(markAt));
      if (marks.includes(id)) {
        continue;
      }
      away = inItsPlace(at[0] ?? id);
    }
    for (const [folder, there] of Object.entries(held)) {
      const why =
        away ??
        looked
          .map((look) => faultOver(look.faults, folder))
          .find((fault) => fault !== undefined);
      if (why === undefined) {
        continue;
      }
      for (const one of there) {
        if (asked.has(one)) {
          seen.set(one, why);
        }
      }
    }
  }
  return seen;
};

/**
 * Whether a conversation found nowhere is gone: `own`, the stores it ran in
 * as far as the asker knows, `others`, the rest of its harness's here, and
 * `seen` why a place it was last seen in can't be read ({@link lastSeen}).
 */
export const absenceOf = (
  seen: string | undefined,
  own: readonly StoreLook[],
  others: readonly StoreLook[] = []
): Absence => {
  const why =
    seen ??
    own
      .map(({ away, faults }) => away ?? [...faults.values()][0])
      .find((one) => one !== undefined) ??
    others.map(({ unknown }) => unknown).find((one) => one !== undefined);
  if (why !== undefined) {
    return { proven: false, why };
  }
  const never = own.map((look) => look.never).find((one) => one !== undefined);
  return never === undefined
    ? { proven: true }
    : { never: true, proven: false, why: never };
};

/** The entries of the folder at `path`, or why it did not read. A link to a file is no folder of conversations, and nothing there at all holds none; a link that leads nowhere may lead to a disk away. */
const entriesAt = async (path: string): Promise<Dirent[] | string> => {
  try {
    return await readdir(path, { withFileTypes: true });
  } catch (error) {
    const none =
      errnoCode(error) === "ENOTDIR" ||
      (isGone(error) && !(await lstat(path).catch(unlessGone(undefined))));
    return none ? [] : wordsOf(error);
  }
};

/** `store` walked through. */
export const walkOf = async ({
  root,
  depth,
  idOf,
}: StoreFolder): Promise<StoreWalk> => {
  const walk: StoreWalk = { faults: new Map(), held: new Map() };
  const look = async (folder: string, left: number): Promise<void> => {
    const entries = await entriesAt(join(root, folder));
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

/** `store` looked through, and what is in it put on record: done wherever its conversations are listed, so the record is there when its disk is not. */
export const lookAt = async (store: StoreFolder): Promise<StoreLook> =>
  await recorded(store, await walkOf(store));

/** Whether conversation `id`, found nowhere, is gone from its harness: `store` is the one it ran in. */
export const absentFrom = async (
  store: StoreFolder,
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

/** Thrown where what is at `store`'s root is not the store that was ({@link StoreUnread}): what is put there is covered once its disk is back. */
export const refuseAway = async (store: StoreFolder): Promise<void> => {
  const { away } = await lookAt(store);
  if (away !== undefined) {
    throw new StoreUnread(store.harness, away);
  }
};

/** What is on record of every store in folder `path` forgotten, as CawCo took the conversations out and removed it. */
export const forgetStoresIn = async (path: string): Promise<void> => {
  const root = conversationStoresDir();
  for (const harness of await readdir(root).catch(unlessGone<string[]>([]))) {
    for (const name of await readdir(join(root, harness))) {
      const file = join(root, harness, name);
      const record = decodeRecord(
        await readFile(file, "utf8").catch(unlessGone(""))
      );
      if (
        Option.isSome(record) &&
        record.value.at.every((at) => at.startsWith(`${path}/`))
      ) {
        await rm(file, { force: true });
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
