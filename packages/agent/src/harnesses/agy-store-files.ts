/**
 * The files of agy's conversation stores: where each home keeps them, and a
 * conversation deleted from an account's home, every file agy keeps of it
 * and its rows in the store's shared files (the project's
 * `assets/b5b3ca96/REPORT.md` §5, §6).
 *
 * agy rebuilds a summary row from `jetbox_summaries_proto.pb` as it starts,
 * and an agy running on the same home may write that file back from what
 * it holds, so each deleted id is also kept in the home's own list
 * ({@link DELETED_LIST}), applied again before every agy launch on the
 * home and as each agy there ends ({@link applyAgyDeletes}).
 */
import { Database } from "bun:sqlite";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { readdir, readFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { unlessGone } from "@cawco/core/absent";
import {
  AGY_METHODS,
  type AgyAccountRecord,
  type AgyMethod,
} from "@cawco/core/harness/agy-account";
import { accountsRoot } from "@cawco/core/paths/claude";
import {
  AGY_APP_DATA,
  AGY_OWN_APP_DATA,
  AGY_SESSION_DIR_NAME,
  agyAccountHome,
  agyAccountRecord,
  agyKeptHome,
  agyKeptRoot,
  agyOwnHome,
  agySessionDir,
} from "@cawco/core/paths/harnesses";
import { writeStateFile } from "@cawco/core/state-file";
import { Option, Schema, Semaphore } from "effect";
import {
  type Absence,
  absentFrom,
  folderStore,
  lookAt,
  type Store,
} from "../conversation-store";
import { agyCarryFile } from "./agy-carry";
import { allAgyNotes, removeAgyNote } from "./agy-notes";
import { LENGTH_DELIMITED, wireField, wireFields } from "./proto-wire";

/** One agy home's store of conversations. */
export interface AgyStore {
  /** The account whose home it is; none for agy's own default home. */
  readonly accountId: string | undefined;
  /** Its app-data dir, where its conversations are. */
  readonly dir: string;
  readonly home: string;
  /** What the account's conversations were kept in as it left this machine (agy-move.ts `keepAgyConversations`): no agy runs on it. */
  readonly kept?: true;
}

const GcpPlaceSchema = Schema.Struct({
  project: Schema.String,
  location: Schema.String,
});

/** An account's record on its machine (core paths/harnesses.ts `agyAccountRecord`). */
const AccountRecordSchema = Schema.Struct({
  method: Schema.Literals(AGY_METHODS),
  gcp: Schema.optional(GcpPlaceSchema),
});

const decodeRecord = Schema.decodeUnknownOption(
  Schema.fromJsonString(AccountRecordSchema)
);

/** The record in `file`; none when it is not there, or doesn't read. */
const recordAt = (file: string): AgyAccountRecord | undefined => {
  try {
    return Option.getOrUndefined(decodeRecord(readFileSync(file, "utf8")));
  } catch {
    return undefined;
  }
};

/** Account `accountId`'s record on this machine as it is now; none when it has none, or one that doesn't read. */
export const agyRecordOn = (accountId: string): AgyAccountRecord | undefined =>
  recordAt(agyAccountRecord(accountId));

/** The store of account `accountId`'s home. */
export const accountStore = (accountId: string): AgyStore => {
  const home = agyAccountHome(accountId);
  return { accountId, home, dir: join(home, AGY_APP_DATA) };
};

/** Where account `accountId`'s conversations are kept once it leaves this machine. */
export const keptStore = (accountId: string): AgyStore => {
  const home = agyKeptHome(accountId);
  return { accountId, home, dir: join(home, AGY_APP_DATA), kept: true };
};

/** The method a kept store's account signed in by: its record's `method` alone, never a place or a credential. */
const keptMethodFile = (store: AgyStore): string =>
  join(store.home, "method.json");

/** Kept store `store` says its account signed in by `method`; none when its record named none. */
export const noteKeptMethod = async (
  store: AgyStore,
  method: AgyMethod | undefined
): Promise<void> => {
  if (method) {
    await writeStateFile(
      keptMethodFile(store),
      `${JSON.stringify({ method })}\n`,
      { mode: 0o600 }
    );
  }
};

/** The method the account of store `store` signs in by; none when nothing here says. */
export const agyStoreMethod = (store: AgyStore): AgyMethod | undefined =>
  recordAt(
    store.kept ? keptMethodFile(store) : agyAccountRecord(store.accountId ?? "")
  )?.method;

/** The accounts whose conversations are kept here ({@link keptStore}). */
const keptAccountIds = (): string[] => {
  try {
    return readdirSync(agyKeptRoot()).toSorted();
  } catch {
    return [];
  }
};

/** The store of agy's own default home. */
export const ownStore = (): AgyStore => {
  const home = agyOwnHome();
  return { accountId: undefined, home, dir: join(home, AGY_OWN_APP_DATA) };
};

/** The accounts with an Antigravity record on this machine. */
export const agyAccountIds = (): string[] => {
  try {
    return readdirSync(accountsRoot(), { withFileTypes: true })
      .filter(
        (entry) =>
          entry.isDirectory() && existsSync(agyAccountRecord(entry.name))
      )
      .map((entry) => entry.name)
      .toSorted();
  } catch {
    return [];
  }
};

/** Every store on this machine: each account's, what an account that left kept, then agy's own when it has one. */
export const allStores = (): AgyStore[] => [
  ...agyAccountIds().map(accountStore),
  ...keptAccountIds().map(keptStore),
  ...(existsSync(ownStore().dir) ? [ownStore()] : []),
];

/** The conversation ids `store` holds: each `brain/<id>/` dir. */
export const conversationIds = async (store: AgyStore): Promise<string[]> =>
  (await readdir(join(store.dir, "brain")).catch(unlessGone([]))).filter(
    (name) => !name.startsWith(".")
  );

/** The transcript of conversation `id` in agy's app-data dir `store`. */
export const agyTranscriptPath = (store: string, id: string): string =>
  join(
    store,
    "brain",
    id,
    ".system_generated",
    "logs",
    "transcript_full.jsonl"
  );

/** The summaries file of store `dir`, agy's index of its conversations. */
export const summariesFile = (dir: string): string =>
  join(dir, "conversation_summaries.db");

/**
 * One change of the stores' files at a time in this agent: the scrub opens
 * each conversation's database (agy-scrub.ts), and a move renames it
 * (agy-move.ts), which SQLite must not have open.
 */
export const agyStoresHeld = Semaphore.makeUnsafe(1);

// ------------------------------------------------------------ delete

/** The ids deleted from a home, applied again at each launch there: in the home, beside the store, which agy reads nothing of. */
const DELETED_LIST = "cawco-deleted.json";

const DeletedSchema = Schema.Array(Schema.String);
const decodeDeleted = Schema.decodeUnknownOption(
  Schema.fromJsonString(DeletedSchema)
);

const deletedListOf = (home: string): string => join(home, DELETED_LIST);

/** The ids deleted from `home`. */
const readDeleted = async (home: string): Promise<string[]> => [
  ...Option.getOrElse(
    decodeDeleted(
      await readFile(deletedListOf(home), "utf8").catch(unlessGone(""))
    ),
    () => []
  ),
];

/**
 * agy's `jetbox_summaries_proto.pb` without the entries of `ids`: the file
 * is a repeated field 1, each a map entry whose own field 1 is the
 * conversation id (§5). Every other field is kept byte for byte. Undefined
 * when it holds none of them.
 */
const withoutEntries = (
  bytes: Uint8Array,
  ids: ReadonlySet<string>
): Uint8Array | undefined => {
  const kept: Uint8Array[] = [];
  let dropped = 0;
  for (const one of wireFields(bytes)) {
    if (one.wire !== LENGTH_DELIMITED) {
      throw new Error(
        "jetbox_summaries_proto.pb holds a field CawCo can't read"
      );
    }
    const key =
      one.field === 1 && one.body ? wireField(one.body, 1) : undefined;
    const named =
      key?.wire === LENGTH_DELIMITED && key.body
        ? new TextDecoder().decode(key.body)
        : undefined;
    if (named !== undefined && ids.has(named)) {
      dropped += 1;
    } else {
      kept.push(bytes.subarray(one.start, one.end));
    }
  }
  return dropped > 0 ? Buffer.concat(kept) : undefined;
};

/** The ids of `ids` that `dir`'s summaries hold rows of, removed there. */
const dropSummaryRows = (dir: string, ids: readonly string[]): void => {
  const file = summariesFile(dir);
  if (!existsSync(file) || ids.length === 0) {
    return;
  }
  const database = new Database(file);
  try {
    database.run("PRAGMA busy_timeout = 5000");
    const marks = ids.map(() => "?").join(", ");
    database.run(
      `DELETE FROM conversation_summaries WHERE conversation_id IN (${marks})`,
      [...ids]
    );
  } finally {
    database.close();
  }
};

/** The conversations `ids` kept out of store `dir`'s shared files: their summary rows and their jetbox entries removed. */
const dropFromShared = async (
  dir: string,
  ids: readonly string[]
): Promise<void> => {
  if (ids.length === 0) {
    return;
  }
  dropSummaryRows(dir, ids);
  const jetbox = join(dir, "jetbox_summaries_proto.pb");
  const bytes = await Bun.file(jetbox).bytes().catch(unlessGone(undefined));
  const without = bytes && withoutEntries(bytes, new Set(ids));
  if (without) {
    await writeStateFile(jetbox, without);
  }
};

/**
 * The conversations deleted from account store `store` kept out of agy's
 * shared files. Run before every agy launch on the home and as each agy
 * there ends.
 */
export const applyAgyDeletes = async (store: AgyStore): Promise<void> => {
  await dropFromShared(store.dir, await readDeleted(store.home));
};

/**
 * Conversation `id` kept out of account store `store` from now on: its id
 * added to the home's deleted list, which every agy launch on the home and
 * every agy's end there applies ({@link applyAgyDeletes}), and applied now.
 * The one way to keep a deleted conversation from coming back: call it for
 * one whose files are removed while an agy may still run on the home.
 */
export const keepAgyDeleted = async (
  store: AgyStore,
  id: string
): Promise<void> => {
  const deleted = await readDeleted(store.home);
  if (!deleted.includes(id)) {
    await writeStateFile(
      deletedListOf(store.home),
      `${JSON.stringify([...deleted, id])}\n`
    );
  }
  await dropFromShared(store.dir, [id]);
};

/** Conversation `id` kept out of account store `store` no more ({@link keepAgyDeleted}): it was moved back in. */
export const unkeepAgyDeleted = async (
  store: AgyStore,
  id: string
): Promise<void> => {
  const deleted = await readDeleted(store.home);
  if (deleted.includes(id)) {
    await writeStateFile(
      deletedListOf(store.home),
      `${JSON.stringify(deleted.filter((one) => one !== id))}\n`
    );
  }
};

/**
 * Conversation `id`'s database in store `store`: what agy resumes it from. A
 * conversation without it is gone to agy, its `brain/` dir there or not
 * (measured, agy 1.5.29).
 */
export const conversationDatabase = (store: AgyStore, id: string): string =>
  join(store.dir, "conversations", `${id}.db`);

/** What agy's databases of conversations end in. */
const DATABASE = ".db";

/** Store `store` as one of conversations: its databases, one each. */
export const conversationsOf = (store: AgyStore): Store =>
  folderStore({
    depth: 0,
    harness: "agy",
    idOf: (name) =>
      name.endsWith(DATABASE) ? name.slice(0, -DATABASE.length) : undefined,
    root: join(store.dir, "conversations"),
    // agy's own home is the person's, which CawCo never writes.
    ...(store.accountId === undefined ? { unmarked: true } : {}),
  });

/** Whether conversation `id`, which no store holds, is gone (conversation-store.ts): `store` is the one it ran in. */
export const agyAbsent = (store: AgyStore, id: string): Promise<Absence> =>
  absentFrom(conversationsOf(store), id);

/** What each of `stores` holds put on record (conversation-store.ts). */
export const noteAgyStores = async (
  stores: readonly AgyStore[]
): Promise<void> => {
  for (const store of stores) {
    await lookAt(conversationsOf(store));
  }
};

/**
 * Every file agy, and CawCo beside it, keeps of conversation `id` in store
 * `store`: its database with the companions SQLite left it, its title,
 * CawCo's carried record of it, and last its `brain/` dir, by which a store
 * is known to hold it.
 */
export const conversationFiles = (store: AgyStore, id: string): string[] => {
  const database = conversationDatabase(store, id);
  return [
    `${database}-wal`,
    `${database}-shm`,
    database,
    join(store.dir, "annotations", `${id}.pbtxt`),
    agyCarryFile(store.home, id),
    join(store.dir, "brain", id),
  ];
};

/**
 * Conversation `id` of account store `store` deleted: every file agy keeps
 * of it (its `brain/` dir, its conversation database, its title, CawCo's
 * carried record of it), its rows in the store's shared files, the session
 * dir it ran in ({@link sessionDirOf}), and CawCo's note of it. A conversation the person had (`remember`) has its id kept in
 * the home's deleted list too, so no agy running there brings it back; one
 * CawCo made only to read the account's models, with no agy left running
 * on it, needs none.
 */
export const deleteAgyConversation = async (
  store: AgyStore,
  id: string,
  remember = true
): Promise<void> => {
  if (remember) {
    await keepAgyDeleted(store, id);
  }
  for (const path of [
    join(store.dir, "presence", `${id}.lock`),
    ...conversationFiles(store, id),
  ]) {
    await rm(path, { recursive: true, force: true });
  }
  await dropFromShared(store.dir, [id]);
  const dir = await sessionDirOf(store, id);
  if (dir) {
    await rm(dir, { recursive: true, force: true });
  }
  await removeAgyNote(id);
};

/**
 * The session dir conversation `id` of account store `store` ran in, as
 * CawCo's note of it names (agy-notes.ts); none when it names none, or
 * when another conversation of the account runs in it too (one a session
 * went on in after Google refused its first).
 */
export const sessionDirOf = async (
  store: AgyStore,
  id: string
): Promise<string | undefined> => {
  const { accountId } = store;
  const notes = await allAgyNotes();
  const dir = notes.get(id)?.dir;
  if (!(accountId && dir && AGY_SESSION_DIR_NAME.test(dir))) {
    return undefined;
  }
  const shared = [...notes].some(
    ([other, note]) =>
      other !== id && note.accountId === accountId && note.dir === dir
  );
  return shared ? undefined : agySessionDir(accountId, dir);
};

// ------------------------------------------------------------ implicit

/**
 * The implicit trajectories store `store` holds: agy's
 * `implicit/<uuid>.pb`, one written as each signed-in agy's language
 * server starts, about 110 ms after its ACP server does and before any
 * session opens (agy 1.5.18, the project's `assets/8a34ae57/`,
 * 2026-11-26). Its name is a fresh UUID and its contents are encrypted, so
 * whose it is is read only from when it appeared.
 */
export const implicitTrajectories = async (
  store: AgyStore
): Promise<Set<string>> =>
  new Set(
    (await readdir(join(store.dir, "implicit")).catch(unlessGone([])))
      .filter((name) => name.endsWith(".pb"))
      .map((name) => name.slice(0, -".pb".length))
  );

/** The implicit trajectories `ids` of store `store` removed: each a workspace only CawCo opened, with no agy left running in it. */
export const deleteImplicitTrajectories = async (
  store: AgyStore,
  ids: Iterable<string>
): Promise<void> => {
  for (const id of ids) {
    await rm(join(store.dir, "implicit", `${id}.pb`), { force: true });
  }
};

/** Every transcript agy wrote on this machine, of every account's home and of agy's own: what search indexes. */
export const listAgyTranscripts = async (): Promise<string[]> => {
  const paths: string[] = [];
  for (const store of allStores()) {
    for (const id of await conversationIds(store)) {
      const path = agyTranscriptPath(store.dir, id);
      if (existsSync(path)) {
        paths.push(path);
      }
    }
  }
  return paths;
};
