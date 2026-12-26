/**
 * What each Configure editor has changed and not saved, by the editor's
 * path (`/config/rules/<id>`, `/config/hooks/new`, `/config/memory/CLAUDE.md`).
 * Leaving an editor, for another page or by a reload, and coming back puts
 * the edits back where they were; a save or Cancel ends them.
 *
 * Each tab keeps its own, and one a gone tab left is offered to the next that
 * opens its editor: the way every unsent word here is kept (kept-drafts.ts),
 * read back before anything is written (the untouched form an editor opens
 * with never replaces what was stored), written at most every 250ms and at
 * once when the page goes away or the editor closes. In its own database
 * rather than a second store in the composer's: adding a store to that one is
 * a version upgrade, which a tab still open on the previous build blocks
 * until it reloads.
 */

import { detach } from "@cawco/core/detach";
import { transcriptWords } from "@cawco/core/words/transcript";
import { untrack } from "svelte";
import { on } from "svelte/events";
import { SvelteSet } from "svelte/reactivity";
import { type ZodType, z } from "zod";
import { IconFileCode } from "#lib/icons.js";
import { keepsDrafts } from "#lib/platform/reload.svelte.js";
import { toast } from "#lib/platform/toasts.js";
import { openOneStore } from "../idb";
import { KeptDrafts, leftBehind } from "../kept-drafts";
import { accountsStore } from "../stores/accounts.svelte";
import { onTaken, tab } from "../tabs";
import { MAIN } from "./memory";
import type { SectionSlug } from "./sections";
import type { ConfigStore } from "./store.svelte";

const DB_NAME = "cawco-editors";
const STORE = "drafts";
/** How long an edit waits to be written, so typing writes once. */
const WRITE_MS = 250;

/** A record as the store holds it: `path` is its key, `editor` the box of one written before every box was called that. */
const DraftRecordSchema = z.object({
  box: z.string().optional(),
  editor: z.string().optional(),
  fields: z.unknown().nonoptional(),
  path: z.string(),
  tab: z.string().optional(),
  taken: z.boolean().optional(),
  took: z.string().optional(),
  updatedAt: z.number(),
});
type DraftRecord = z.output<typeof DraftRecordSchema>;

let opening: Promise<IDBDatabase> | null = null;

function database(): Promise<IDBDatabase> {
  opening ??= openOneStore(DB_NAME, STORE, "path");
  return opening;
}

const kept = new KeptDrafts<DraftRecord>({
  notes: "editors",
  words: ({ fields }) => fields,
  lay: (fields) => ({ fields, path: "", updatedAt: 0 }),
  open: database,
  store: STORE,
  read: (raw) => {
    const { data } = DraftRecordSchema.safeParse(raw);
    return data && { ...data, box: data.box ?? data.editor };
  },
  keyOf: ({ path }) => path,
  under: (path, record) => ({ ...record, path }),
  dropped: (record) => {
    toast.info(transcriptWords.editorDraftDropped(kept.boxOf(record)), {
      icon: IconFileCode,
    });
  },
});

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
  /** The browser refused the database: nothing is written. */
  #refused = false;
  #timer: ReturnType<typeof setTimeout> | undefined;
  /** The write in flight, settled once it is stored. */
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
    kept
      .all()
      .then(
        (records) => {
          for (const record of records.filter((one) => one.tab === tab())) {
            const editor = kept.boxOf(record);
            // Forgotten while the read was in flight (a Cancel that quick).
            if (this.#unwritten.get(editor) !== null) {
              this.#fields.set(editor, record.fields);
              this.paths.add(editor);
              if (record.taken && !this.#unwritten.has(editor)) {
                // Taken while this tab reloaded: it is this tab's again.
                this.#unwritten.set(editor, record.fields);
              }
            }
          }
          this.ready = true;
          this.flush();
          return leftBehind(records);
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
        this.#left = new Set(left.map((one) => kept.boxOf(one)));
        for (const editor of this.#left) {
          this.paths.add(editor);
        }
      });
    const offHide = on(window, "pagehide", () => this.flush());
    // A phone may close an app it put away with no pagehide.
    const offAway = on(document, "visibilitychange", () => {
      if (document.hidden) {
        this.flush();
      }
    });
    // A reload this tab does itself waits for every edit to be written.
    const release = keepsDrafts(() => this.settled());
    // Taken as a gone tab's while this one still holds them.
    const offTaken = onTaken(() => {
      for (const [editor, fields] of this.#fields) {
        this.#unwritten.set(editor, fields);
      }
      this.flush();
    });
    return () => {
      this.flush();
      offHide();
      offAway();
      release();
      offTaken();
    };
  }

  /**
   * The newest draft a gone tab left in `editor`, now this tab's;
   * undefined for none. Not taken once `wanted` says no: an edit made
   * while the tabs were asked is the newer one.
   */
  async offer(editor: string, wanted: () => boolean): Promise<unknown> {
    const opened = await kept.open(editor, wanted);
    if (opened) {
      this.#fields.set(editor, opened.fields);
    }
    detach(
      kept
        .all(editor)
        .then((records) => leftBehind(records))
        .then((left) => this.#mark(editor, left.length > 0)),
      "left"
    );
    return opened?.fields;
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
    const now = Date.now();
    const changes = [...this.#unwritten].map(
      ([editor, fields]) =>
        [
          editor,
          fields === null ? null : { path: editor, fields, updatedAt: now },
        ] as const
    );
    this.#unwritten.clear();
    this.#writing = kept.write(changes);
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

  const bringBack = (found: unknown) => {
    const read = shape.safeParse(found);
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
    drafts
      .offer(path, wanted)
      .then(bringBack)
      .catch((error: unknown) => {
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
