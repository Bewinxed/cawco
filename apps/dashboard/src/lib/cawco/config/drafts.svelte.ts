/**
 * What each Configure editor has changed and not saved, by the editor's
 * path (`/config/rules/<id>`, `/config/hooks/new`, `/config/memory/CLAUDE.md`).
 * Leaving an editor, for another page or by a reload, and coming back puts
 * the edits back where they were; a save or Cancel ends them.
 *
 * Kept the way the composer keeps a conversation's unsent message
 * (draft-store.ts): IndexedDB, one record per key, read back
 * before anything is written (the untouched form an editor opens with never
 * replaces what was stored), written at most every 250ms and at once when
 * the page goes away or the editor closes, and held by the browser's quota:
 * a write it refuses (`QuotaExceededError`) drops the draft edited longest
 * ago and is tried again. It is its own database rather than
 * a second store in the composer's: adding a store to that one is a version
 * upgrade, which a tab still open on the previous build blocks until it
 * reloads.
 */

import { transcriptWords } from "@cawco/core/words/transcript";
import { untrack } from "svelte";
import { on } from "svelte/events";
import { SvelteSet } from "svelte/reactivity";
import type { ZodType } from "zod";
import { IconFileCode } from "#lib/icons.js";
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

interface DraftRecord {
  fields: unknown;
  path: string;
  /** When it was last written, for eviction. */
  updatedAt: number;
}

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

/** The stored draft edited longest ago, other than a path in `changes`, dropped; its path, or null when there is none. */
async function dropOldest(
  db: IDBDatabase,
  changes: readonly [string, unknown][]
): Promise<string | null> {
  const inFlight = new Set(changes.map(([path]) => path));
  const [transaction, committed] = writing(db);
  const store = transaction.objectStore(STORE);
  const [oldest] = (await result<DraftRecord[]>(store.getAll()))
    .filter((one) => !inFlight.has(one.path))
    .sort((a, b) => a.updatedAt - b.updatedAt);
  if (oldest) {
    store.delete(oldest.path);
  }
  await committed;
  return oldest?.path ?? null;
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

/** Every editor's unsaved fields, as read back and as edited since. */
class EditorDrafts {
  /** The paths holding a draft: what the rail and the lists read. */
  readonly paths = new SvelteSet<string>();
  /** The stored drafts have been read back. */
  ready = $state(false);
  readonly #fields = new Map<string, unknown>();
  /** Changes not written yet, by path; null is a deletion. */
  readonly #unwritten = new Map<string, unknown>();
  #timer: ReturnType<typeof setTimeout> | undefined;
  /** The write in flight, settled once its transaction has committed. */
  #writing: Promise<void> = Promise.resolve();

  /**
   * The drafts, started: the stored ones read back, a page hidden writing
   * every change waiting, and a reload this tab does itself waiting for
   * them (reload.svelte.ts `keepsDrafts`). The app starts it once
   * (start.ts `startApp`); making the store starts none of it, and until
   * then nothing is read back and an edit is held in the page alone, not
   * written (`ready` is false). Returns its stop.
   */
  start(): () => void {
    database()
      .then((db) =>
        result<DraftRecord[]>(db.transaction(STORE).objectStore(STORE).getAll())
      )
      .then(
        (records) => {
          for (const record of records) {
            // Forgotten while the read was in flight (a Cancel that quick).
            if (this.#unwritten.get(record.path) !== null) {
              this.#fields.set(record.path, record.fields);
              this.paths.add(record.path);
            }
          }
          this.ready = true;
          this.flush();
        },
        (error: unknown) => {
          // A browser that refuses the database (private mode) keeps no
          // editor drafts: nothing is restored and nothing is written.
          console.warn(
            "[drafts] IndexedDB refused to open; drafts are off",
            error
          );
        }
      );
    const offHide = on(window, "pagehide", () => this.flush());
    // A reload this tab does itself waits for every edit to be written.
    const release = keepsDrafts(() => this.settled());
    return () => {
      offHide();
      release();
    };
  }

  /** Writes every change waiting; resolves once the write has committed. */
  settled(): Promise<void> {
    this.flush();
    return this.#writing;
  }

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

  /** Drops `path`'s draft, stored or not yet read back. */
  forget(path: string): void {
    this.#fields.delete(path);
    this.paths.delete(path);
    this.#unwritten.set(path, null);
    this.#timer ??= setTimeout(() => this.flush(), WRITE_MS);
  }

  /** Writes every change waiting, dropping the oldest drafts while the browser has no room for it. */
  flush(): void {
    clearTimeout(this.#timer);
    this.#timer = undefined;
    if (this.#unwritten.size === 0 || !this.ready) {
      return;
    }
    const changes = [...this.#unwritten];
    this.#unwritten.clear();
    this.#writing = database().then(async (db) => {
      const dropped: string[] = [];
      const now = Date.now();
      for (;;) {
        const [transaction, committed] = writing(db);
        const store = transaction.objectStore(STORE);
        for (const [path, fields] of changes) {
          if (fields === null) {
            store.delete(path);
          } else {
            const record: DraftRecord = { path, fields, updatedAt: now };
            store.put(record);
          }
        }
        try {
          await committed;
          break;
        } catch (error) {
          // A write the browser refused for want of room drops the draft
          // edited longest ago, not one being written now, and is tried again.
          const old = isQuotaError(error)
            ? await dropOldest(db, changes)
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
 * a stored draft back when it opens, read with `shape` (one that no longer
 * reads is not put back). `unsaved` returns the fields to keep,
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

  const bringBack = () => {
    const stored = shape.safeParse(drafts.get(path));
    // Edits made while the stored drafts were being read are the newer ones.
    if (stored.success && unsaved() === null) {
      restore(stored.data);
    }
    restored = true;
  };
  // Read back already (the usual case): the editor's first frame is the
  // draft. Otherwise it comes back as soon as the read lands.
  if (drafts.ready) {
    untrack(bringBack);
  }
  $effect(() => {
    if (drafts.ready && !restored) {
      untrack(bringBack);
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
