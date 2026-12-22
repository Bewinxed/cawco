/**
 * The dashboard's side of the one-time move of the person's unsent words
 * (core unsent-words.ts, which names its parts and says when it is all
 * deleted): this move's alone.
 *
 * It reads: each preview origin that stood at the update (the hub's
 * `/api/unsent-origins`), once, through the page at core `UNSENT_PATH` in a
 * frame no one sees. It writes: this dashboard's own database
 * {@link DB_NAME}, a record a comment, drafts alone, which the pane lists as
 * unsent (pane-doc `unsent`) and only the person's Send or Delete ends. An
 * origin's old copy is let go only once those records are on disk, so a tab
 * closed midway moves the rest next time; and what a record has taken once,
 * sent or deleted since, it never takes again, so two tabs moving at once
 * keep each draft once.
 */
import {
  PREVIEW_LOCKED_MESSAGE,
  previewRoute,
} from "@cawco/core/preview/routes";
import {
  lacking,
  readDraft,
  UNSENT_FOUND,
  UNSENT_KEPT,
  UNSENT_MOVED,
  UNSENT_PATH,
  type UnsentDraft,
} from "@cawco/core/unsent-words";
import { z } from "zod";
import { hub } from "#lib/platform/hub.js";
import { hubAsk } from "#lib/platform/hub-read.js";
import { readJson, store, stored, writeJson } from "#lib/platform/storage.js";
import { done, result } from "../idb";
import { enterBeside } from "./pass";

/** Its own, apart from the app's `cawco`: a new version of that one waits for every open tab of before the update to close. */
const DB_NAME = "cawco-unsent";
const DRAFTS = "drafts";
/** Set once a draft was ever kept here: a pane reads no database without it. */
const KEPT_FLAG = "cawco-unsent-kept";
/** The ports already read. */
const READ_PORTS = "cawco-unsent-ports";
/** How long an origin's page has to answer, ms: past it, the origin is read as the dashboard next starts. Our call, as long as the pane's own probe of an origin. */
const ANSWER_MS = 10_000;

/** One comment's drafts as kept: every entry ever taken, by id, and what of them still waits. */
interface Kept {
  artifact: string;
  /** Null once all of it was sent or deleted. */
  draft: UnsentDraft | null;
  key: string;
  taken: string[];
}

let opening: Promise<IDBDatabase> | null = null;
const database = (): Promise<IDBDatabase> => {
  opening ??= new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => {
      request.result
        .createObjectStore(DRAFTS, { keyPath: "key" })
        .createIndex("artifact", "artifact");
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  return opening;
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
const changed = (artifact: string) => {
  tell(artifact);
  channel().postMessage(artifact);
};

/** Hears each artifact whose drafts changed; answers the stop. */
export function onUnsent(hear: (artifact: string) => void): () => void {
  channel();
  hearing.add(hear);
  return () => hearing.delete(hear);
}

/** Artifact `id`'s drafts, as last kept. */
export async function unsentOf(id: string): Promise<UnsentDraft[]> {
  if (!stored("local", KEPT_FLAG)) {
    return [];
  }
  const db = await database();
  const all: Kept[] = await result(
    db.transaction(DRAFTS).objectStore(DRAFTS).index("artifact").getAll(id)
  );
  return all.flatMap(({ draft }) => draft ?? []);
}

/** A write of the drafts, resolved once it is on disk (`strict`: the browser's own word that it is flushed). */
async function written(
  write: (drafts: IDBObjectStore) => Promise<void>
): Promise<void> {
  const db = await database();
  const transaction = db.transaction(DRAFTS, "readwrite", {
    durability: "strict",
  });
  await Promise.all([
    done(transaction),
    write(transaction.objectStore(DRAFTS)),
  ]);
}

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

/** Each of `found` kept, its entries never taken before alone. */
async function keep(found: UnsentDraft[]): Promise<void> {
  await written(async (drafts) => {
    for (const draft of found) {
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
    }
  });
  store("local", KEPT_FLAG, "1");
}

/** The page at core `UNSENT_PATH` on `origin`, unseen: what it says next of `type`, within {@link ANSWER_MS}. */
class OldStores {
  readonly #frame: HTMLIFrameElement;
  readonly #origin: string;

  constructor(origin: string, frame: HTMLIFrameElement) {
    this.#origin = origin;
    this.#frame = frame;
    frame.hidden = true;
  }

  /** `act`, and the page's answer of `type`; one turned away for no pass enters once and loads again (pass.ts). */
  heard(type: string, act: () => void): Promise<Record<string, unknown>> {
    return new Promise((resolve, reject) => {
      let entered = false;
      const end = () => {
        clearTimeout(wait);
        removeEventListener("message", hear);
      };
      const fail = (why: string) => {
        end();
        reject(new Error(`${this.#origin}: ${why}`));
      };
      const wait = setTimeout(
        () => fail(`no answer in ${ANSWER_MS / 1000} s`),
        ANSWER_MS
      );
      const hear = ({ data, origin, source }: MessageEvent) => {
        if (
          source !== this.#frame.contentWindow ||
          origin !== this.#origin ||
          typeof data !== "object" ||
          data === null
        ) {
          return;
        }
        if (data.type === type) {
          end();
          resolve(data);
        } else if (data.type === PREVIEW_LOCKED_MESSAGE && !entered) {
          entered = true;
          enterBeside(this.#origin).then((refused) => {
            if (refused === null) {
              this.#load();
            } else {
              fail(refused);
            }
          });
        }
      };
      addEventListener("message", hear);
      act();
    });
  }

  readonly #load = () => {
    this.#frame.src = `${this.#origin}${UNSENT_PATH}`;
  };

  /** What the origin kept, as its page says it: any script that ever ran on the origin could have written it. */
  read(): Promise<Record<string, unknown>> {
    return this.heard(UNSENT_FOUND, () => {
      this.#load();
      document.body.append(this.#frame);
    });
  }

  /** The old copies of `artifacts` let go. */
  letGo(artifacts: string[]): Promise<Record<string, unknown>> {
    return this.heard(UNSENT_MOVED, () =>
      this.#frame.contentWindow?.postMessage(
        { type: UNSENT_KEPT, artifacts },
        this.#origin
      )
    );
  }

  close() {
    this.#frame.remove();
  }
}

/** Those of `said`, drafts as the origin at `port` told them, that are of artifacts it served, kept here on disk; their artifacts' ids. */
async function take(port: number, said: unknown): Promise<string[]> {
  const found = (Array.isArray(said) ? said : []).flatMap(
    (one) => readDraft(one) ?? []
  );
  const counts = Map.groupBy(found, (draft) => draft.artifact);
  if (counts.size === 0) {
    return [];
  }
  // Only the artifacts this origin served: its stores may name any other's (hub unsent-origins.ts `held`).
  const held = await hubAsk(
    hub.api["unsent-origins"]({ port }).held.post({
      artifacts: [...counts].map(([id, { length }]) => ({ id, count: length })),
    })
  );
  if (!held.ok) {
    throw new Error(`port ${port}: the hub didn't say whose they are`);
  }
  if (held.value.length > 0) {
    await keep(found.filter(({ artifact }) => held.value.includes(artifact)));
    for (const id of held.value) {
      changed(id);
    }
  }
  return held.value;
}

/** What `origin` at `port` kept, moved: kept here first, then let go there. */
async function moveFrom(port: number, origin: string): Promise<void> {
  const stores = new OldStores(origin, document.createElement("iframe"));
  try {
    const { drafts } = await stores.read();
    const held = await take(port, drafts);
    if (held.length > 0) {
      await stores.letGo(held);
    }
  } finally {
    stores.close();
  }
}

/** Each origin of before the update as this browser reaches it, by its port; null when the hub didn't say. */
async function origins(): Promise<Map<number, string> | null> {
  const asked = await hubAsk(hub.api["unsent-origins"].get());
  return asked.ok
    ? new Map(
        asked.value.flatMap(({ address, port }) => {
          const route = previewRoute(address, location);
          return route ? [[port, route.origin] as const] : [];
        })
      )
    : null;
}

/** The ports already read, by any tab. */
const readPorts = () => readJson(READ_PORTS, z.array(z.number()), []);

/** Every origin not read yet, read one after another. Whether all of them have been. */
export async function moveUnsent(): Promise<boolean> {
  const all = await origins();
  if (!all) {
    return false;
  }
  let whole = true;
  for (const [port, origin] of all) {
    if (readPorts().includes(port)) {
      continue;
    }
    try {
      await moveFrom(port, origin);
      writeJson(READ_PORTS, [...new Set([...readPorts(), port])]);
    } catch (error) {
      whole = false;
      console.warn("[unsent] read again as CawCo next opens:", error);
    }
  }
  return whole;
}

/**
 * What a page's own tab hands over as it comes here with artifact `id`'s
 * drafts in its address: kept on disk, then the tab sent on to the page's
 * origin, which lets them go and sends it back (preview overlay/unsent.ts
 * `handedOver`). The origin is the browser's word for where the tab came
 * from, so no other site's drafts are taken.
 */
export async function takeHanded(id: string): Promise<void> {
  const said = decodeURIComponent(location.hash.slice(1));
  history.replaceState(history.state, "", location.pathname);
  const from = document.referrer && new URL(document.referrer).origin;
  const at = [...((await origins()) ?? [])].find(([, one]) => one === from);
  if (!(at && (await take(at[0], JSON.parse(said))).includes(id))) {
    return;
  }
  const on = document.createElement("a");
  on.href = `${from}${UNSENT_PATH}#${encodeURIComponent(id)}`;
  on.referrerPolicy = "origin";
  on.click();
}
