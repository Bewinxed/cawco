/**
 * What each Configure editor has changed and not saved, by the editor's
 * path (`/config/rules/<id>`, `/config/hooks/new`, `/config/memory/CLAUDE.md`).
 * Leaving an editor, for another page or by a reload, and coming back puts
 * the edits back where they were; a save or Cancel ends them.
 *
 * Each tab keeps its own: a record is one tab's edits in one editor, so two
 * tabs in one editor never write over each other, and a save ends the draft
 * of the tab that saved. A draft whose tab is gone (closed, crashed) is
 * offered by the editor it was made in to the next tab that opens it with no
 * edits of its own, and becomes that tab's. Whether a tab is gone is asked of
 * the tabs themselves: each open one answers on a channel. Web Locks would
 * say it outright, but exist only in a secure context, and the dashboard is
 * opened over plain http too (platform/id.ts). A tab too busy to answer can
 * have its draft taken while it still holds the edits: it is told, and
 * writes them again as its own.
 *
 * Kept the way the composer keeps a conversation's unsent message
 * (draft-store.ts): IndexedDB, read back
 * before anything is written (the untouched form an editor opens with never
 * replaces what was stored), written at most every 250ms and at once when
 * the page goes away or the editor closes, and held by the browser's quota:
 * a write it refuses (`QuotaExceededError`) drops the draft edited longest
 * ago and is tried again. It is its own database rather than
 * a second store in the composer's: adding a store to that one is a version
 * upgrade, which a tab still open on the previous build blocks until it
 * reloads. The same holds of this one's store, so a record's key, `path`,
 * names the editor and the tab in one string.
 */

import { transcriptWords } from "@cawco/core/words/transcript";
import { untrack } from "svelte";
import { on } from "svelte/events";
import { SvelteSet } from "svelte/reactivity";
import { type ZodType, z } from "zod";
import { IconFileCode } from "#lib/icons.js";
import { newId } from "#lib/platform/id.js";
import {
  readJson,
  stored,
  store as storeLocally,
  unstore,
  writeJson,
} from "#lib/platform/storage.js";
import { toast } from "#lib/platform/toasts.js";
import { result } from "../idb";
import { keepsDrafts } from "../reload.svelte";
import { accountsStore } from "../stores/accounts.svelte";
import { MAIN } from "./memory";
import type { SectionSlug } from "./sections";
import type { ConfigStore } from "./store.svelte";

const DB_NAME = "cawco-editors";
const DB_VERSION = 1;
const STORE = "drafts";
/** How long an edit waits to be written, so typing writes once. */
const WRITE_MS = 250;

/** How long the other tabs have to say they are open. Our call: a tab answers in a few ms unless its page is busy. */
const ANSWER_MS = 150;
/** This tab's name, kept in its storage only from the page's leaving to its return, so a tab duplicated from an open one has none to copy. */
const TAB_KEY = "cawco:editor-drafts-tab";
/** This tab's drafts, carried in its storage the same way: a tab opened while this one reloads finds nobody answering for them and may take them. */
const CARRIED_KEY = "cawco:editor-drafts";
const Carried = z.array(z.tuple([z.string(), z.unknown()]));

interface DraftRecord {
  /** The editor's path; absent on one written before each tab kept its own, whose `path` is the editor's. */
  editor?: string;
  fields: unknown;
  /** The record's key ({@link keyOf}). */
  path: string;
  /** The tab that wrote it; absent on one from before. */
  tab?: string;
  /** When it was last written, for eviction. */
  updatedAt: number;
}

const keyOf = (editor: string, tab: string): string => `${editor}\n${tab}`;
const editorOf = ({ editor, path }: DraftRecord): string => editor ?? path;

/** What the tabs say to each other: who is open, an open one's answer, and a draft taken from `tab`. */
type Said = { says: "who" } | { says: "here" | "took"; tab: string };

/** A read-write transaction on the drafts, and the promise of its commit. */
const writing = (db: IDBDatabase): [IDBTransaction, Promise<void>] => {
  const transaction = db.transaction(STORE, "readwrite");
  return [
    transaction,
    new Promise<void>((resolve, reject) => {
      transaction.oncomplete = () => resolve();
      transaction.onabort = () => reject(transaction.error);
    }),
  ];
};

/** Whether `error` is the browser refusing a write for want of room. */
const isQuotaError = (error: unknown): boolean =>
  error instanceof DOMException && error.name === "QuotaExceededError";

/** The stored draft edited longest ago, other than one whose key is in `inFlight`, dropped; its editor, or null when there is none. */
async function dropOldest(
  db: IDBDatabase,
  inFlight: ReadonlySet<string>
): Promise<string | null> {
  const [transaction, committed] = writing(db);
  const store = transaction.objectStore(STORE);
  const [oldest] = (await result<DraftRecord[]>(store.getAll()))
    .filter((one) => !inFlight.has(one.path))
    .sort((a, b) => a.updatedAt - b.updatedAt);
  if (oldest) {
    store.delete(oldest.path);
  }
  await committed;
  return oldest ? editorOf(oldest) : null;
}

let opening: Promise<IDBDatabase> | null = null;

function database(): Promise<IDBDatabase> {
  opening ??= new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      request.result.createObjectStore(STORE, { keyPath: "path" });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  return opening;
}

/** Every editor's unsaved fields, as this tab read them back and as edited since. */
class EditorDrafts {
  /** The editors holding a draft, this tab's or a gone one's: what the rail and the lists read. */
  readonly paths = new SvelteSet<string>();
  /** The stored drafts have been read back, or the browser keeps none. */
  ready = $state(false);
  /** This tab's drafts, by editor. */
  readonly #fields = new Map<string, unknown>();
  /** Changes not written yet, by editor; null is a deletion. */
  readonly #unwritten = new Map<string, unknown>();
  /** The editors where a gone tab left a draft, as last asked. */
  #left = new Set<string>();
  #tab = "";
  #channel: BroadcastChannel | null = null;
  /** The browser refused the database: nothing is written. */
  #refused = false;
  #timer: ReturnType<typeof setTimeout> | undefined;
  /** The write in flight, settled once its transaction has committed. */
  #writing: Promise<void> = Promise.resolve();

  /**
   * The drafts, started: this tab's read back, a page hidden writing
   * every change waiting, and a reload this tab does itself waiting for
   * them (reload.svelte.ts `keepsDrafts`). The app starts it once
   * (start.ts `startApp`); making the store starts none of it, and until
   * then nothing is read back and an edit is held in the page alone, not
   * written (`ready` is false). Returns its stop.
   */
  start(): () => void {
    this.#tab = stored("session", TAB_KEY) ?? newId();
    const carried = readJson(CARRIED_KEY, Carried, [], "session");
    const here = () => {
      unstore("session", TAB_KEY);
      unstore("session", CARRIED_KEY);
    };
    here();
    const channel = new BroadcastChannel(DB_NAME);
    this.#channel = channel;
    channel.onmessage = ({ data }: MessageEvent<Said>) => this.#hear(data);
    this.#all()
      .then(
        (records) => {
          const own = new Map(
            records
              .filter(({ tab }) => tab === this.#tab)
              .map((one) => [editorOf(one), one.fields])
          );
          for (const [editor, fields] of carried) {
            if (!(own.has(editor) || this.#unwritten.has(editor))) {
              this.#unwritten.set(editor, fields);
            }
            own.set(editor, fields);
          }
          for (const [editor, fields] of own) {
            // Forgotten while the read was in flight (a Cancel that quick).
            if (this.#unwritten.get(editor) !== null) {
              this.#fields.set(editor, fields);
              this.paths.add(editor);
            }
          }
          this.ready = true;
          this.flush();
          return this.#leftBehind();
        },
        (error: unknown) => {
          // A browser that refuses the database (private mode) keeps no
          // editor drafts: nothing is restored and nothing is written.
          console.warn(
            "[drafts] IndexedDB refused to open; drafts are off",
            error
          );
          this.#refused = true;
          this.ready = true;
          return [];
        }
      )
      .then((left) => {
        this.#left = new Set(left.map(editorOf));
        for (const editor of this.#left) {
          this.paths.add(editor);
        }
      });
    const leaves = () => {
      this.flush();
      storeLocally("session", TAB_KEY, this.#tab);
      writeJson(CARRIED_KEY, [...this.#fields], "session");
    };
    const offHide = on(window, "pagehide", leaves);
    // Back from the browser's page cache: the tab is this page's again.
    const offShow = on(window, "pageshow", here);
    // A reload this tab does itself waits for every edit to be written.
    const release = keepsDrafts(() => this.settled());
    return () => {
      leaves();
      offHide();
      offShow();
      release();
      channel.close();
    };
  }

  /** Every stored draft, every tab's. */
  async #all(): Promise<DraftRecord[]> {
    const db = await database();
    return result<DraftRecord[]>(
      db.transaction(STORE).objectStore(STORE).getAll()
    );
  }

  #say(said: Said): void {
    this.#channel?.postMessage(said);
  }

  #hear(said: Said): void {
    if (said.says === "who") {
      this.#say({ says: "here", tab: this.#tab });
    } else if (said.says === "took" && said.tab === this.#tab) {
      // Taken as a gone tab's while this one still holds them.
      for (const [editor, fields] of this.#fields) {
        this.#unwritten.set(editor, fields);
      }
      this.flush();
    }
  }

  /** Which of `tabs` are open: each has {@link ANSWER_MS} to say so, less once all have. */
  #open(tabs: ReadonlySet<string>): Promise<ReadonlySet<string>> {
    const open = new Set<string>();
    const channel = this.#channel;
    if (tabs.size === 0 || !channel) {
      return Promise.resolve(open);
    }
    return new Promise((resolve) => {
      const end = () => {
        clearTimeout(wait);
        channel.removeEventListener("message", hear);
        resolve(open);
      };
      const wait = setTimeout(end, ANSWER_MS);
      const hear = ({ data }: MessageEvent<Said>) => {
        if (data.says === "here" && tabs.has(data.tab)) {
          open.add(data.tab);
          if (open.size === tabs.size) {
            end();
          }
        }
      };
      channel.addEventListener("message", hear);
      this.#say({ says: "who" });
    });
  }

  /** The drafts gone tabs left, in `editor` or in all, the newest first. */
  async #leftBehind(editor?: string): Promise<DraftRecord[]> {
    const others = (await this.#all()).filter(
      (one) =>
        one.tab !== this.#tab &&
        (editor === undefined || editorOf(one) === editor)
    );
    const open = await this.#open(
      new Set(others.flatMap(({ tab }) => tab ?? []))
    );
    return others
      .filter(({ tab }) => tab === undefined || !open.has(tab))
      .sort((a, b) => b.updatedAt - a.updatedAt);
  }

  /** `record` made this tab's, in one transaction; undefined when another tab took it first. */
  async #take(record: DraftRecord): Promise<unknown> {
    const editor = editorOf(record);
    const [transaction, committed] = writing(await database());
    const all = transaction.objectStore(STORE);
    const now: DraftRecord | undefined = await result(all.get(record.path));
    if (now) {
      all.delete(record.path);
      const own: DraftRecord = {
        path: keyOf(editor, this.#tab),
        editor,
        tab: this.#tab,
        fields: now.fields,
        updatedAt: now.updatedAt,
      };
      all.put(own);
    }
    await committed;
    if (!now) {
      return;
    }
    this.#fields.set(editor, now.fields);
    if (record.tab) {
      this.#say({ says: "took", tab: record.tab });
    }
    return now.fields;
  }

  /**
   * The newest draft a gone tab left in `editor`, now this tab's;
   * undefined for none. Not taken once `wanted` says no: an edit made
   * while the tabs were asked is the newer one.
   */
  async offer(editor: string, wanted: () => boolean): Promise<unknown> {
    const left = await this.#leftBehind(editor);
    while (left.length > 0 && wanted()) {
      const [newest] = left.splice(0, 1);
      const fields = await this.#take(newest);
      if (fields !== undefined) {
        this.#mark(editor, left.length > 0);
        return fields;
      }
    }
    this.#mark(editor, left.length > 0);
  }

  /** Whether a gone tab's draft waits in `editor`, and so whether it holds one. */
  #mark(editor: string, left: boolean): void {
    if (left) {
      this.#left.add(editor);
    } else {
      this.#left.delete(editor);
    }
    if (left || this.#fields.has(editor)) {
      this.paths.add(editor);
    } else {
      this.paths.delete(editor);
    }
  }

  /** Writes every change waiting; resolves once the write has committed. */
  settled(): Promise<void> {
    this.flush();
    return this.#writing;
  }

  /** This tab's draft in the editor at `path`. */
  get(path: string): unknown {
    return this.#fields.get(path);
  }

  /** Holds `fields` as `path`'s draft, or drops it for null; written shortly. */
  put(path: string, fields: unknown): void {
    if (fields === null) {
      if (this.#fields.has(path)) {
        this.forget(path);
      }
      return;
    }
    this.#fields.set(path, fields);
    this.paths.add(path);
    this.#unwritten.set(path, fields);
    this.#timer ??= setTimeout(() => this.flush(), WRITE_MS);
  }

  /** Drops this tab's draft in `path`, stored or not yet read back; one a gone tab left there waits on. */
  forget(path: string): void {
    this.#fields.delete(path);
    this.#mark(path, this.#left.has(path));
    this.#unwritten.set(path, null);
    this.#timer ??= setTimeout(() => this.flush(), WRITE_MS);
  }

  /** Writes every change waiting, dropping the oldest drafts while the browser has no room for it. */
  flush(): void {
    clearTimeout(this.#timer);
    this.#timer = undefined;
    if (this.#unwritten.size === 0 || !this.ready || this.#refused) {
      return;
    }
    const changes = [...this.#unwritten].map(
      ([editor, fields]) =>
        ({ editor, fields, key: keyOf(editor, this.#tab) }) as const
    );
    this.#unwritten.clear();
    this.#writing = database().then(async (db) => {
      const inFlight = new Set(changes.map(({ key }) => key));
      const dropped: string[] = [];
      const now = Date.now();
      for (;;) {
        const [transaction, committed] = writing(db);
        const all = transaction.objectStore(STORE);
        for (const { editor, fields, key } of changes) {
          if (fields === null) {
            all.delete(key);
          } else {
            const record: DraftRecord = {
              path: key,
              editor,
              tab: this.#tab,
              fields,
              updatedAt: now,
            };
            all.put(record);
          }
        }
        try {
          await committed;
          break;
        } catch (error) {
          // A write the browser refused for want of room drops the draft
          // edited longest ago, not one being written now, and is tried again.
          const old = isQuotaError(error)
            ? await dropOldest(db, inFlight)
            : null;
          if (!old) {
            throw error;
          }
          dropped.push(old);
        }
      }
      for (const path of dropped) {
        toast.info(transcriptWords.editorDraftDropped(path), {
          icon: IconFileCode,
        });
      }
    });
  }
}

export const drafts = new EditorDrafts();

/**
 * One field set in a canonical text: keys in order, an absent key the same
 * as an undefined one. Two sets with the same text hold the same values.
 */
const canonical = (value: unknown): string =>
  JSON.stringify(value, (_key, inner: unknown) =>
    inner && typeof inner === "object" && !Array.isArray(inner)
      ? Object.fromEntries(
          Object.entries(inner).sort(([a], [b]) => (a < b ? -1 : 1))
        )
      : inner
  );

/** The fields hold what is saved: nothing of them is a draft. */
export const sameFields = (a: unknown, b: unknown): boolean =>
  canonical(a) === canonical(b);

/**
 * Keeps an editor's unsaved fields under `path` while it is open, and puts
 * a stored draft back when it opens, this tab's or else one a gone tab left
 * there, read with `shape` (one that no longer reads is not put back). `unsaved` returns the fields to keep,
 * or null while they are what is saved (reading them all, so any edit is
 * heard); `restore` takes stored fields back into the form. Called while
 * the editor is created. `restored` turns true once the stored draft is
 * back (or there was none); `drop` forgets the draft and stops keeping it,
 * for Cancel and for a new row once it is created.
 */
export function keepDraft<T>(
  path: string,
  shape: ZodType<T>,
  unsaved: () => T | null,
  restore: (fields: T) => void
): { drop: () => void; readonly restored: boolean } {
  let restored = $state(false);
  let dropped = false;

  const bringBack = (kept: unknown) => {
    const read = shape.safeParse(kept);
    // Edits made while the stored drafts were being read are the newer ones.
    if (read.success && unsaved() === null) {
      restore(read.data);
    }
    restored = true;
  };
  let asked = false;
  let gone = false;
  $effect(() => () => {
    gone = true;
  });
  const find = () => {
    asked = true;
    const own = drafts.get(path);
    if (own !== undefined) {
      bringBack(own);
      return;
    }
    const wanted = () => !(gone || dropped) && unsaved() === null;
    drafts.offer(path, wanted).then(bringBack, (error: unknown) => {
      console.warn("[drafts] the drafts other tabs left did not read", error);
      bringBack(undefined);
    });
  };
  // Read back already (the usual case): the editor's first frame is the
  // draft. Otherwise it comes back as soon as the read lands.
  if (drafts.ready) {
    untrack(find);
  }
  $effect(() => {
    if (drafts.ready && !asked) {
      untrack(find);
    }
  });

  $effect(() => {
    if (!restored) {
      return;
    }
    const fields = unsaved();
    if (!dropped) {
      drafts.put(path, fields === null ? null : $state.snapshot(fields));
    }
  });

  // The editor closing writes what it holds at once.
  $effect(() => () => drafts.flush());

  return {
    drop() {
      dropped = true;
      drafts.forget(path);
      drafts.flush();
    },
    get restored() {
      return restored;
    },
  };
}

const SECTION = /^\/config\/([^/]+)\/(.+)$/u;

/** The editor at `path` is for a row that still exists, or for a new one. */
function live(store: ConfigStore, slug: string, key: string): boolean {
  if (key === "new") {
    return slug !== "memory";
  }
  const fleet = store.fleet.value;
  switch (slug) {
    case "rules":
      return store.rules.value?.some((row) => row.id === key) ?? false;
    case "hooks":
      return store.hooks.value?.some((row) => row.id === key) ?? false;
    case "delegate-types":
      return store.types.value?.some((row) => row.name === key) ?? false;
    case "mcp":
      return fleet?.config.mcp.some((row) => row.name === key) ?? false;
    case "subagents":
      return fleet?.agents.some((row) => row.name === key) ?? false;
    case "memory":
      return (
        key === MAIN ||
        (fleet?.memoryDocs.some((doc) => doc.path === key) ?? false)
      );
    case "accounts":
      return (
        accountsStore.accounts?.accounts.some(
          (account) => account.id === key
        ) ?? false
      );

    default:
      return false;
  }
}

/**
 * A section holds an editor with unsaved changes. A draft left for a row
 * deleted since does not count: there is nothing left to save it to.
 */
export function unsavedIn(store: ConfigStore, slug: SectionSlug): boolean {
  for (const path of drafts.paths) {
    const match = SECTION.exec(path);
    if (
      match?.[1] === slug &&
      live(store, slug, decodeURIComponent(match[2]))
    ) {
      return true;
    }
  }
  return false;
}
