/**
 * What the person wrote on a page and has not sent, on this device: comments
 * waiting to be sent or deleted (`draft`), which the pane lists as unsent
 * (pane-doc `unsent`), and what they typed or picked that the hub isn't known
 * to hold yet (`typed`, typed-words.ts). One database for both, a record
 * each, so words that can't go back where they were typed become a comment in
 * the one write that lets their record go.
 */
import type { TypedRecord } from "@cawco/core/typed-words";
import { lacking, type UnsentDraft } from "@cawco/core/unsent-words";
import { store, stored } from "#lib/platform/storage.js";
import { done, result } from "../idb";

/** Its own, apart from the app's `cawco`: a new version of that one waits for every open tab of before the update to close. */
const DB_NAME = "cawco-unsent";
const DRAFTS = "drafts";
/** Set once a draft was ever kept here: a pane reads no database without it. */
const KEPT_FLAG = "cawco-unsent-kept";

/** One comment's drafts as kept: every entry ever taken, by id, and what of them still waits. */
interface Kept {
  artifact: string;
  /** Null once all of it was sent or deleted. */
  draft: UnsentDraft | null;
  key: string;
  taken: string[];
  /** What was typed or picked in one field of one load of the page; its `draft` is null. */
  typed?: TypedKept;
}

/** One field's record, as {@link Kept} holds it. */
export interface TypedKept {
  /** What its comment is made under, should it come to one: the same whichever tab makes it. */
  ids: { entry: string; pin: string };
  /** The load of the page it was typed on, by a name of its own. */
  load: string;
  record: TypedRecord;
}

let opening: Promise<IDBDatabase> | null = null;
/** The connection is over (the browser closed it, a new version waits): the next read or write opens another. */
const closed = (): void => {
  opening = null;
};
const database = (): Promise<IDBDatabase> => {
  opening ??= new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => {
      request.result
        .createObjectStore(DRAFTS, { keyPath: "key" })
        .createIndex("artifact", "artifact");
    };
    request.onsuccess = () => {
      const db = request.result;
      db.onclose = closed;
      db.onversionchange = () => {
        db.close();
        closed();
      };
      resolve(db);
    };
    request.onerror = () => {
      closed();
      reject(request.error);
    };
  });
  return opening;
};
/** `work` on the database, once more on a connection of its own where it fails: one that failed or was closed under it would fail every read and write after. Each of them stands however often it is made. */
const onDatabase = async <T>(
  work: (db: IDBDatabase) => Promise<T>
): Promise<T> => {
  try {
    return await work(await database());
  } catch {
    closed();
    return await work(await database());
  }
};

/** The panes to tell, here and in this browser's other tabs, that artifact `id`'s drafts changed. */
const hearing = new Set<(artifact: string) => void>();
let tabs: BroadcastChannel | null = null;
const channel = (): BroadcastChannel => {
  if (!tabs) {
    tabs = new BroadcastChannel(DB_NAME);
    tabs.onmessage = ({ data }: MessageEvent<unknown>) => tell(String(data));
  }
  return tabs;
};
const tell = (artifact: string) => {
  for (const hear of hearing) {
    hear(artifact);
  }
};
export const changed = (artifact: string) => {
  tell(artifact);
  channel().postMessage(artifact);
};

/** Hears each artifact whose drafts changed; answers the stop. */
export function onUnsent(hear: (artifact: string) => void): () => void {
  channel();
  hearing.add(hear);
  return () => hearing.delete(hear);
}

/** Everything kept of artifact `id`. */
const keptOf = (id: string): Promise<Kept[]> =>
  onDatabase((db) =>
    result(
      db.transaction(DRAFTS).objectStore(DRAFTS).index("artifact").getAll(id)
    )
  );

/** Artifact `id`'s drafts, as last kept. */
export async function unsentOf(id: string): Promise<UnsentDraft[]> {
  if (!stored("local", KEPT_FLAG)) {
    return [];
  }
  const all = await keptOf(id);
  return all.flatMap(({ draft }) => draft ?? []);
}

/** A write of the drafts, resolved once it is on disk (`strict`: the browser's own word that it is flushed). */
const written = (
  write: (drafts: IDBObjectStore) => Promise<void>
): Promise<void> =>
  onDatabase(async (db) => {
    const transaction = db.transaction(DRAFTS, "readwrite", {
      durability: "strict",
    });
    await Promise.all([
      done(transaction),
      write(transaction.objectStore(DRAFTS)),
    ]);
  });

/** What waits of comments `pins` of artifact `id` ends: sent, held by the hub, or deleted. */
export async function endUnsent(id: string, pins: string[]): Promise<void> {
  await written(async (drafts) => {
    for (const pin of pins) {
      const kept: Kept | undefined = await result(drafts.get(`${id}:${pin}`));
      if (kept) {
        drafts.put({ ...kept, draft: null } satisfies Kept);
      }
    }
  });
  changed(id);
}

/** `draft` put among `drafts`, its entries never taken before alone. */
const putDraft = async (
  drafts: IDBObjectStore,
  draft: UnsentDraft
): Promise<void> => {
  const key = `${draft.artifact}:${draft.pin.id}`;
  const kept: Kept | undefined = await result(drafts.get(key));
  const taken = kept?.taken ?? [];
  const more = lacking(draft, taken);
  if (more.length > 0) {
    const pin = kept?.draft?.pin ?? { ...draft.pin, thread: [] };
    drafts.put({
      key,
      artifact: draft.artifact,
      taken: [...taken, ...more.map((entry) => entry.id)],
      draft: {
        ...draft,
        ...kept?.draft,
        pin: { ...pin, thread: [...pin.thread, ...more] },
      },
    } satisfies Kept);
  }
};

/** Each of `found` kept, its entries never taken before alone. */
export async function keep(found: UnsentDraft[]): Promise<void> {
  await written(async (drafts) => {
    for (const draft of found) {
      await putDraft(drafts, draft);
    }
  });
  store("local", KEPT_FLAG, "1");
}

/** What was typed on artifact `id` that no load has settled, each by its key. */
export async function typedOf(
  id: string
): Promise<{ key: string; typed: TypedKept }[]> {
  const all = await keptOf(id);
  return all.flatMap(({ key, typed }) => (typed ? [{ key, typed }] : []));
}

/**
 * Typed records of artifact `id` kept as they stand, or let go (null), each
 * by its key, all of them or none. Asked and committed in one step, so the
 * browser has them whatever becomes of this page the next moment, and
 * `relaxed`: a disk's own flush, many times a key's, would hold back the keys
 * after it, and only the machine losing power needs one.
 */
export async function putTyped(
  id: string,
  records: readonly (readonly [key: string, typed: TypedKept | null])[]
): Promise<void> {
  const db = await database();
  try {
    const transaction = db.transaction(DRAFTS, "readwrite", {
      durability: "relaxed",
    });
    const drafts = transaction.objectStore(DRAFTS);
    for (const [key, typed] of records) {
      if (typed) {
        drafts.put({
          artifact: id,
          draft: null,
          key,
          taken: [],
          typed,
        } satisfies Kept);
      } else {
        drafts.delete(key);
      }
    }
    transaction.commit();
    await done(transaction);
  } catch (error) {
    // Made again by its keeper, of what is typed by then: made again here, it would stand over what came after it.
    closed();
    throw error;
  }
}

/** Typed record `key` let go for `draft`, what of it couldn't go back: both on disk at once. The page is told after ({@link drafted}). */
export const draftTyped = (key: string, draft: UnsentDraft): Promise<void> =>
  written(async (drafts) => {
    drafts.delete(key);
    await putDraft(drafts, draft);
  });

/** A comment of artifact `id` was made of what was typed on it. */
export const drafted = (id: string): void => {
  store("local", KEPT_FLAG, "1");
  changed(id);
};
