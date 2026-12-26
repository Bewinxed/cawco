/**
 * The one way this browser keeps unsent words, whichever box they are in:
 * the composer's and New Session's (draft-store.ts), Configure's editors'
 * (config/drafts.svelte.ts) and an ask's card's (ask-drafts.svelte.ts).
 *
 * Each tab keeps its own. A record is one tab's words in one box, under a key
 * naming both, so two tabs in one box never write over each other, and what
 * ends a draft (a send, a save, a Cancel) ends that tab's alone. One whose
 * tab is gone (closed, crashed, put away by the phone) is offered to the next
 * tab that opens its box with no words of its own there, the newest first.
 *
 * Taking one copies it to this tab and marks the original taken, which is
 * offered to no one else and deleted when the copy ends or is itself taken:
 * a draft opened again and again keeps one original, never one a time. A tab taken for gone
 * that was only reloading, frozen or slow to answer finds its record where
 * it left it, files and all, and has it back.
 *
 * The last key typed survives the page going. A write asked for as it goes is
 * dropped where the one before it is still landing (WebKit), so each write's
 * words are noted in localStorage, which is written at once, until they are
 * stored; the next read of the shelf lays what was left on what is stored
 * (`#layNotes`). A note is the last word on its record, a
 * draft that ended included, so none comes back. One over {@link NOTE_MOST}
 * is not noted: it is kept by its write alone.
 *
 * IndexedDB, because attachments are binary and large, held by the
 * browser's own quota: a write it refuses (`QuotaExceededError`) drops the
 * draft edited longest ago and is tried again, never dropping one being
 * written, and each dropped draft is named to the person. A write it refuses
 * for anything else (WebKit keeps no Blob in a private window) is made again
 * without what may be refused (`lighter`), so the words are never lost to
 * what stands with them. A record's key is
 * one string, the box and the tab, so the stores made before each tab kept
 * its own hold it as they are: raising a database's version waits on every
 * tab still open on the build before.
 */
import { detach } from "@cawco/core/detach";
import { z } from "zod";
import {
  parseJson,
  stored,
  storedKeys,
  store as storeNow,
  unstore,
} from "#lib/platform/storage.js";
import { result } from "./idb";
import { isGone, isOpen, sayTaken, tab } from "./tabs";

/** What every kept draft carries beside its words. */
export interface KeptRecord {
  /** The box the words are in; absent on one from before each tab kept its own, whose key is the box. */
  box?: string;
  /** The tab whose words they are; absent on one from before. */
  tab?: string;
  /** Another tab took them, this one gone as far as it knew. */
  taken?: boolean;
  /** The key of the draft this one was taken from. */
  took?: string;
  /** When it was last written, for eviction. */
  updatedAt: number;
}

/** Where one kind of draft is kept, and how its records read. */
export interface Shelf<R extends KeptRecord> {
  /** It holds none of the person's words, only where they stood: the tab's own, and offered to no other. */
  bare?: (record: R) => boolean;
  /** `record` was dropped for room: the person is told which. */
  dropped: (record: R) => void;
  keyOf: (record: R) => string;
  /** What {@link words} gave, laid on the record stored under its key, or on none: the record as it should stand; undefined for a note this build no longer reads. */
  lay: (words: unknown, on: R | undefined) => R | undefined;
  /** `record` without what a browser may refuse to keep: written so once it refused the whole. */
  lighter?: (record: R) => R;
  /** The name its notes go by, its own among the shelves. */
  notes: string;
  open: () => Promise<IDBDatabase>;
  /** A stored value as a record; undefined for one this build no longer reads. */
  read: (raw: unknown) => R | undefined;
  store: string;
  /** `record` under another key. */
  under: (key: string, record: R) => R;
  /** What of `record` is noted until it is stored, as JSON takes it: its words, and which attachments they stand with, never an attachment's bytes. */
  words: (record: R) => unknown;
}

/**
 * The longest note kept, in characters: past any draft typed by hand, a
 * fiftieth of what localStorage holds, and a millisecond to write. Our call.
 */
const NOTE_MOST = 100_000;

/** A record's words as this browser was last asked to store them. */
const NoteSchema = z.object({
  /** When, as the record says it (`updatedAt`): one stored since stands. */
  at: z.number(),
  box: z.string(),
  tab: z.string(),
  took: z.string().optional(),
  /** Null for a draft that ended. */
  words: z.unknown().nonoptional(),
});

/** After every tab's name, so a range up to it is a box's every record. */
const LAST = "\uffff";
const keyFor = (box: string, of: string): string => `${box}\n${of}`;

/** A read-write transaction on the shelf, and the promise of its commit. */
const writing = (
  db: IDBDatabase,
  store: string
): { all: IDBObjectStore; committed: Promise<void> } => {
  const transaction = db.transaction(store, "readwrite");
  return {
    all: transaction.objectStore(store),
    committed: new Promise<void>((resolve, reject) => {
      transaction.oncomplete = () => resolve();
      transaction.onabort = () => reject(transaction.error);
    }),
  };
};

/** Whether `error` is the browser refusing a write for want of room. */
const outOfRoom = (error: unknown): boolean =>
  error instanceof DOMException && error.name === "QuotaExceededError";

/** `records` as this tab may be offered them: another's and not taken, the newest first. */
const offered = <R extends KeptRecord>(records: R[]): R[] =>
  records
    .filter((one) => one.tab !== tab() && !one.taken)
    .sort((a, b) => b.updatedAt - a.updatedAt);

/** Those of `records` a gone tab left, each tab asked, the newest first. */
export async function leftBehind<R extends KeptRecord>(
  records: R[]
): Promise<R[]> {
  const from = offered(records);
  const gone = await Promise.all(
    from.map((one) => one.tab === undefined || isGone(one.tab))
  );
  return from.filter((_, at) => gone[at]);
}

export class KeptDrafts<R extends KeptRecord> {
  readonly #shelf: Shelf<R>;
  /** What each of this tab's drafts was taken from, by its box. */
  readonly #took = new Map<string, string>();

  constructor(shelf: Shelf<R>) {
    this.#shelf = shelf;
  }

  get #notes(): string {
    return `cawco-note:${this.#shelf.notes}:`;
  }

  /** Notes this tab's words in `box`, or null for a draft that ended, until they are stored; returns what to call once they are. */
  #note(box: string, record: R | null): () => void {
    const key = this.#notes + keyFor(box, tab());
    const said = JSON.stringify({
      at: record?.updatedAt ?? Date.now(),
      box,
      tab: tab(),
      took: this.#took.get(box),
      words: record && this.#shelf.words(record),
    } satisfies z.output<typeof NoteSchema>);
    if (said.length > NOTE_MOST) {
      unstore("local", key);
      return () => undefined;
    }
    storeNow("local", key, said);
    return () => {
      // A later write's note waits for its own.
      if (stored("local", key) === said) {
        unstore("local", key);
      }
    };
  }

  /**
   * What pages left noted, any tab's, stored before anything is read. Each
   * is the write its page asked for, so one laid beside a tab still making
   * it is that same write. A page's own writes need none of this: each is
   * newer than the note it replaces.
   */
  async #layNotes(): Promise<void> {
    const left = storedKeys("local").flatMap((key) => {
      const said = key.startsWith(this.#notes) ? stored("local", key) : null;
      const note = parseJson(said, NoteSchema.nullable(), null);
      return note ? [{ key, note, said }] : [];
    });
    if (left.length === 0) {
      return;
    }
    const { open, store } = this.#shelf;
    const { all, committed } = writing(await open(), store);
    for (const { key, note, said } of left) {
      await this.#lay(all, note, () => stored("local", key) === said);
    }
    await committed;
    for (const { key, said } of left) {
      if (stored("local", key) === said) {
        unstore("local", key);
      }
    }
  }

  /** `note` laid on what is stored, unless a record stored since stands, or by now it is not the last word (`last`). */
  async #lay(
    all: IDBObjectStore,
    { at, box, tab: of, took: noted, words }: z.output<typeof NoteSchema>,
    last: () => boolean
  ): Promise<void> {
    const { lay, read, under } = this.#shelf;
    const key = keyFor(box, of);
    const own = read(await result<unknown>(all.get(key)));
    const took = noted ?? own?.took;
    // Taken from a gone tab in a write that never landed: taken now, attachments and all.
    const from =
      own || !took ? undefined : read(await result<unknown>(all.get(took)));
    if (!last() || (own && own.updatedAt > at)) {
      return;
    }
    if (words === null) {
      all.delete(key);
      this.#endTaken(all, took);
      return;
    }
    const laid = lay(words, own ?? from);
    if (laid) {
      const { taken } = own ?? {};
      all.put(
        under(key, { ...laid, box, tab: of, taken, took, updatedAt: at })
      );
      if (from) {
        all.put({ ...from, taken: true, took: undefined });
      }
    }
  }

  boxOf(record: R): string {
    return record.box ?? this.#shelf.keyOf(record);
  }

  /** Every draft in `box`, or in all of them. */
  async all(box?: string): Promise<R[]> {
    const { open, read, store } = this.#shelf;
    // One that can't be laid stays noted, and holds nothing up.
    await this.#layNotes().catch(() => undefined);
    const range =
      box === undefined ? undefined : IDBKeyRange.bound(box, keyFor(box, LAST));
    const db = await open();
    const found: unknown[] = await result(
      db.transaction(store).objectStore(store).getAll(range)
    );
    const records = found.flatMap((one) => read(one) ?? []);
    for (const record of records) {
      if (record.tab === tab() && record.took) {
        this.#took.set(this.boxOf(record), record.took);
      }
    }
    return records;
  }

  #worded(records: R[]): R[] {
    const { bare } = this.#shelf;
    return bare ? records.filter((one) => !bare(one)) : records;
  }

  /** This tab's own words in `box`, and every tab's there. */
  async #own(box: string): Promise<{ own?: R; records: R[] }> {
    const records = await this.all(box);
    const own = records.find((one) => one.tab === tab());
    if (own?.taken) {
      // Taken while this tab reloaded: it is this tab's again.
      detach(this.write([[box, own]]), "write");
    }
    return { own, records };
  }

  /**
   * The words this tab opens `box` on: its own; else the newest a gone tab
   * left there, now this tab's. Nothing is taken once `wanted` says no.
   */
  async open(box: string, wanted: () => boolean): Promise<R | undefined> {
    const { own, records } = await this.#own(box);
    if (own || !wanted()) {
      return own;
    }
    for (const record of await leftBehind(this.#worded(records))) {
      if (!wanted()) {
        return;
      }
      const taken = await this.#take(record);
      if (taken) {
        return taken;
      }
    }
  }

  /**
   * {@link open}, never waiting for the other tabs, for a field a page loads
   * with: the words of a tab not heard of yet are here as soon as they are
   * read, and are taken behind that. `from` names that tab, which may turn up
   * (`giveBack`); `mine` says whether they were still there to take.
   */
  async openAtOnce(
    box: string,
    wanted: () => boolean
  ): Promise<
    | { from?: string; mine: Promise<boolean>; own: boolean; record: R }
    | undefined
  > {
    const { own, records } = await this.#own(box);
    if (own) {
      return { mine: Promise.resolve(true), own: true, record: own };
    }
    if (!wanted()) {
      return;
    }
    const [record] = offered(this.#worded(records)).filter(
      (one) => one.tab === undefined || !isOpen(one.tab)
    );
    if (record) {
      const mine = this.#take(record).then((taken) => taken !== undefined);
      return { from: record.tab, mine, own: false, record };
    }
    // Those left are of tabs last heard of as open: each is asked again.
    const later = await this.open(box, wanted);
    return later && { mine: Promise.resolve(true), own: false, record: later };
  }

  /** `record` copied to this tab and marked taken, in one transaction; undefined when another tab took it first. */
  async #take(record: R): Promise<R | undefined> {
    const { keyOf, open, read, store, under } = this.#shelf;
    const box = this.boxOf(record);
    const from = keyOf(record);
    this.#took.set(box, from);
    const { all, committed } = writing(await open(), store);
    const now = read(await result<unknown>(all.get(from)));
    const free = now && !now.taken ? now : undefined;
    const own =
      free &&
      under(keyFor(box, tab()), { ...free, box, tab: tab(), took: from });
    if (free && own) {
      this.#endTaken(all, free.took);
      all.put({ ...free, taken: true, took: undefined });
      all.put(own);
    }
    await committed;
    if (!own) {
      this.#took.delete(box);
    } else if (record.tab) {
      sayTaken(record.tab);
    }
    return own;
  }

  /** The draft taken in `box` goes back to the tab it was taken from, which is open after all. */
  async giveBack(box: string): Promise<void> {
    const { open, read, store } = this.#shelf;
    const from = this.#took.get(box);
    this.#took.delete(box);
    unstore("local", this.#notes + keyFor(box, tab()));
    const { all, committed } = writing(await open(), store);
    all.delete(keyFor(box, tab()));
    if (from) {
      const record = read(await result<unknown>(all.get(from)));
      if (record) {
        all.put({ ...record, taken: undefined });
      }
    }
    await committed;
  }

  /**
   * This tab's words in each box, or null for a draft that ended, and with
   * it what it was taken from. A write the browser refuses for want of room
   * drops the oldest other draft and is tried again, until it is kept or no
   * other is left to drop; one it refuses for anything else goes again as the
   * shelf's `lighter` leaves it.
   */
  async write(changes: readonly (readonly [box: string, R | null])[]) {
    const { dropped, lighter, open, store } = this.#shelf;
    // At once, before anything is waited for: the page may be going.
    const noted = changes.map(([box, record]) => this.#note(box, record));
    const db = await open();
    const inFlight = new Set(changes.map(([box]) => keyFor(box, tab())));
    const gone: R[] = [];
    let asked = changes;
    for (;;) {
      const refused = await this.#commit(writing(db, store), asked);
      if (refused === null) {
        break;
      }
      const full = outOfRoom(refused);
      const old = full ? await this.#dropOldest(inFlight) : null;
      if (old) {
        gone.push(old);
      } else if (!full && lighter && asked === changes) {
        asked = changes.map(([box, record]) => [
          box,
          record && lighter(record),
        ]);
      } else {
        throw refused;
      }
    }
    for (const done of noted) {
      done();
    }
    for (const [box, record] of changes) {
      if (!record) {
        this.#took.delete(box);
      }
    }
    for (const old of gone) {
      if (!(old.taken || this.#shelf.bare?.(old))) {
        dropped(old);
      }
    }
  }

  /** `changes` in one transaction: null once it is stored, else what the browser refused it with. */
  async #commit(
    { all, committed }: ReturnType<typeof writing>,
    changes: readonly (readonly [box: string, R | null])[]
  ): Promise<unknown> {
    try {
      for (const [box, record] of changes) {
        this.#put(all, box, record);
      }
      await committed;
      return null;
    } catch (error) {
      const { error: why } = all.transaction;
      // An abort can say no reason, which is no less a refusal.
      return (
        (outOfRoom(why) ? why : error) ??
        new DOMException("The browser dropped the write.", "AbortError")
      );
    }
  }

  #put(all: IDBObjectStore, box: string, record: R | null): void {
    const { under } = this.#shelf;
    const key = keyFor(box, tab());
    const took = this.#took.get(box);
    if (record) {
      const own = { ...record, box, tab: tab(), taken: undefined, took };
      all.put(under(key, own));
      return;
    }
    all.delete(key);
    this.#endTaken(all, took);
  }

  /** The draft under `from` was taken, and what took it is over. One its tab came back to and wrote again is that tab's, and stays. */
  #endTaken(all: IDBObjectStore, from: string | undefined): void {
    if (from === undefined) {
      return;
    }
    const asked = all.get(from);
    asked.onsuccess = () => {
      if (this.#shelf.read(asked.result)?.taken) {
        all.delete(from);
      }
    };
  }

  /** Every tab's draft in `box` ends: its words belong to one thing, which is over. */
  async end(box: string): Promise<void> {
    const { open, store } = this.#shelf;
    this.#took.delete(box);
    const notes = this.#notes + keyFor(box, "");
    for (const key of storedKeys("local")) {
      if (key.startsWith(notes)) {
        unstore("local", key);
      }
    }
    const { all, committed } = writing(await open(), store);
    all.delete(IDBKeyRange.bound(box, keyFor(box, LAST)));
    await committed;
  }

  /** A taken draft, whose words are kept where it was taken to, or else the one edited longest ago, dropped, none whose key is in `inFlight`; null when there is none. */
  async #dropOldest(inFlight: ReadonlySet<string>): Promise<R | null> {
    const { keyOf, open, read, store } = this.#shelf;
    const { all, committed } = writing(await open(), store);
    const found: unknown[] = await result(all.getAll());
    const [oldest] = found
      .flatMap((one) => read(one) ?? [])
      .filter((one) => !inFlight.has(keyOf(one)))
      .sort(
        (a, b) =>
          Number(b.taken ?? false) - Number(a.taken ?? false) ||
          a.updatedAt - b.updatedAt
      );
    if (oldest) {
      all.delete(keyOf(oldest));
    }
    await committed;
    return oldest ?? null;
  }
}
