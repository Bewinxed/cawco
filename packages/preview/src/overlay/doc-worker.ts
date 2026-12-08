/**
 * The overlay's doc worker: the artifact's Yjs doc in a realm of its own,
 * so the page's holds no Yjs of CawCo's (doc-wire.ts). A previewed app that
 * imports Yjs loads its one copy, and Yjs's "Yjs was already imported"
 * never hears of ours; a page with none loads none.
 *
 * It holds the doc the hub keeps (Projects spec §5.10, D23), joined over
 * the y-websocket protocol on a socket of its own, the copy kept on the
 * device (y-indexeddb, per artifact, in the page's origin's IndexedDB), and
 * the sweep that keeps a deleted pin deleted (core comments.ts
 * `honourDeletions`). Every transaction's changes to the maps the page
 * reads go to its mirror (mirror.ts), and the page's writes come back as
 * batches of plain values. A canvas's host page, which runs a Yjs of its
 * own, takes the doc's whole state and its changes as bytes.
 *
 * It is where a page's answers are the person's own (core page-writes.ts):
 * it holds the page's write key, which no script of the page's ever sees,
 * opens the socket with it and posts the Send with it, and hears the page
 * on the overlay's witness's port alone (witness.ts). A write of the
 * page's to `state` is kept only when a press the witness told of lets it
 * (credit.ts); one no press lets is put back as the doc holds it. What the
 * device kept of the doc is taken only when its seal, the key's HMAC of
 * its `state`, is the worker's own: a script of the page's may write the
 * page's IndexedDB, never a seal.
 *
 * Built into the overlay's bundle as text (preview proxy.ts
 * `bundleOverlay`), and started from it as a blob (artifact.ts).
 */

import { bytesToBase64 } from "@cawco/core/base64";
import type { ChoiceEntry } from "@cawco/core/choices";
import {
  honourDeletions,
  indexEntries,
  isSendControl,
  lostWrites,
} from "@cawco/core/comments/model";
import {
  ARTIFACT_GONE,
  RESYNC_MS,
  reopenStalled,
  type ShownDocument,
  type StallWatch,
  watchSilence,
} from "@cawco/core/doc-link";
import { MIRRORED_MAPS } from "@cawco/core/doc-maps";
import { getMeta } from "@cawco/core/doc-meta";
import {
  carryOver,
  clearOfRetired,
  MESSAGE_REPLACED,
  type Retired,
  retiredFrom,
} from "@cawco/core/doc-swap";
import {
  sealedWrites,
  WRITE_KEY_HEADER,
  WRITE_KEY_PARAM,
} from "@cawco/core/page-writes";
import { cutShort } from "@cawco/core/words/helpers";
import { IndexeddbPersistence } from "y-indexeddb";
import { readAuthMessage } from "y-protocols/auth";
import { messageAuth, WebsocketProvider } from "y-websocket";
import {
  AbstractType,
  applyUpdate,
  Doc,
  decodeStateVector,
  encodeStateAsUpdate,
  encodeStateVector,
  encodeStateVectorFromUpdate,
  type Transaction,
  type Map as YMap,
} from "yjs";
import {
  type Credits,
  canonical,
  credit,
  credited,
  pressOf,
  sendPressed,
} from "./credit";
import {
  type ChangeOrigin,
  type FromWorker,
  SEND_HOLD_MS,
  type SendOutcome,
  type ToWorker,
  type Trust,
  type WriteOp,
} from "./doc-wire";

/** Attempts in a row that never opened, after which the link is said lost. */
const STALLS_LOST = 2;

const worker = globalThis as unknown as {
  addEventListener: (
    type: "message",
    listener: (event: MessageEvent<unknown>) => void
  ) => void;
};

/** The witness's word and port, once it came: the worker's one link to the page's realm. */
let trust: { port: MessagePort; said: Trust } | null = null;
/** The page's write key, once the witness handed it; null before, and where none came. */
let writeKey: string | null = null;
/** Settles once the key came, or the witness said none is coming: the doc's socket opens after it, so it opens with the key. */
let keyCame: () => void = () => undefined;
const keyReady = new Promise<void>((resolve) => {
  keyCame = resolve;
});
const post = (message: FromWorker) => trust?.port.postMessage(message);

/** A gateway's own answer for a hub it couldn't reach (cloudflared's 502, Cloudflare's 504 and 52x): the Send never reached the hub. */
const DOOR_FAILED = (answered: number) =>
  answered === 502 || answered === 504 || (answered >= 520 && answered <= 530);
/** Where an artifact's doc is synced: the listener's path, under the dashboard's preview prefix in its frame. */
const SYNC_PATH =
  /^\/(?:preview\/[^/]+\/[^/]+\/)?__cawco\/artifact\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/u;

const TRAILING_SLASH = /\/$/u;

/** The presses the witness told of, standing now. */
const credits: Credits = new Map();

const textEncoder = new TextEncoder();
/** The page's write key as an HMAC key, once the witness handed one. */
let sealKey: Promise<CryptoKey> | null = null;
/**
 * The witness handed a key, but this context seals nothing (Web Crypto
 * stands only in a secure context: a preview on plain HTTP): the device's
 * copy is never taken, and a Send carries its writes unsealed, whose picks
 * the hub keeps only from the socket.
 */
let unsealable = false;
/** `bytes` sealed with the page's write key: its HMAC-SHA256, base64url (hub artifacts/write-key.ts reads it). */
const sealOf = async (bytes: Uint8Array): Promise<string | null> => {
  if (!sealKey) {
    return null;
  }
  const mac = new Uint8Array(
    await crypto.subtle.sign("HMAC", await sealKey, new Uint8Array(bytes))
  );
  return bytesToBase64(mac)
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replaceAll("=", "");
};

/** The origins of the transactions the worker makes for the page. */
const PAGE = Symbol("page");
const SEED = Symbol("seed");
const REPLICA = Symbol("replica");
/** The person's writes on a replaced doc, written onto the fresh one (core `carryOver`): the page's own, as `local`. */
const CARRIED = Symbol("carried");

/** Whether the page is shown, as the page tells it: the silence watch reads it. */
const shownListeners = new Set<() => void>();
const shown: ShownDocument = {
  visibilityState: "visible",
  addEventListener: (_type, listener) => shownListeners.add(listener),
  removeEventListener: (_type, listener) => shownListeners.delete(listener),
};

/**
 * The hub told whether the page is shown, as the socket's awareness state
 * (`shown`): y-websocket sends it as the socket opens and again on each
 * change, and the hub names a shown main view to place the marks (hub
 * artifacts sync.ts `electPlacer`).
 */
const tellShown = (on: WebsocketProvider) =>
  on.awareness.setLocalStateField("shown", shown.visibilityState === "visible");

// ---- The doc ---------------------------------------------------------------

let doc = new Doc();
let generation = 0;
/** The page's last write batch applied to the doc. */
let seq = 0;
let provider: WebsocketProvider | null = null;
let quiet: StallWatch | null = null;
let kept: IndexeddbPersistence | null = null;
let joined: Extract<ToWorker, { type: "join" }> | null = null;
let replicating = false;
/**
 * What of the doc the hub is known to hold, as a state vector: the copy it
 * embedded in the page (`seed`) and every update it sent on the socket,
 * each client's clock the furthest either reached (the hub's doc holds
 * each client's updates in clock order, so it holds all below). The page's
 * own writes and the device's copy are never counted: the hub may lack them.
 */
let hubHolds = new Map<number, number>();

/** Update `update` came from the hub: what it holds reaches at least as far as it does. */
const heardFromHub = (update: Uint8Array) => {
  for (const [client, clock] of decodeStateVector(
    encodeStateVectorFromUpdate(update)
  )) {
    if (clock > (hubHolds.get(client) ?? 0)) {
      hubHolds.set(client, clock);
    }
  }
};

const originOf = (transaction: Transaction): ChangeOrigin => {
  const { origin } = transaction;
  if (origin === PAGE) {
    return "page";
  }
  if (origin === SEED) {
    return "seed";
  }
  if (origin === REPLICA) {
    return "replica";
  }
  if (kept && origin === kept) {
    return "kept";
  }
  return transaction.local ? "local" : "remote";
};

/** A map's value as the page holds it: plain data. */
const plain = (value: unknown): unknown =>
  value instanceof AbstractType ? value.toJSON() : value;

/** What one transaction changed of the mirrored maps (`named`, by their types): each key's value now, or its deletion. */
const changesOf = (
  transaction: Transaction,
  named: Map<unknown, { map: YMap<unknown>; name: string }>
) => {
  const set: Record<string, Record<string, unknown>> = {};
  const deleted: Record<string, string[]> = {};
  for (const [type, keys] of transaction.changed) {
    const mirrored = named.get(type);
    if (!mirrored) {
      continue;
    }
    const { map, name } = mirrored;
    for (const key of keys) {
      if (key === null) {
        continue;
      }
      if (map.has(key)) {
        set[name] ??= {};
        set[name][key] = plain(map.get(key));
      } else {
        deleted[name] ??= [];
        deleted[name].push(key);
      }
    }
  }
  return { set, deleted };
};

/** Every transaction on `own` that changed a mirrored map: its keys' values now, to the page. */
const watch = (own: Doc, at: number) => {
  honourDeletions(own, indexEntries(own));
  const named = new Map<unknown, { map: YMap<unknown>; name: string }>(
    MIRRORED_MAPS.map((name) => {
      const map = own.getMap(name);
      return [map, { map, name }];
    })
  );
  own.on("afterTransaction", (transaction: Transaction) => {
    if (own !== doc) {
      return;
    }
    const { set, deleted } = changesOf(transaction, named);
    if (Object.keys(set).length > 0 || Object.keys(deleted).length > 0) {
      post({
        type: "changes",
        generation: at,
        origin: originOf(transaction),
        seq,
        set,
        deleted,
      });
    }
  });
  own.on("update", (update: Uint8Array, origin: unknown) => {
    // y-websocket applies what the hub sends with its provider as the origin.
    if (
      own === doc &&
      (origin === SEED || origin instanceof WebsocketProvider)
    ) {
      heardFromHub(update);
    }
    if (replicating && own === doc && origin !== REPLICA) {
      post({ type: "replica", generation: at, update });
    }
  });
};
watch(doc, generation);

/** The doc's whole state for the page's replica, when it asked for it. */
const handReplica = () => {
  if (replicating) {
    post({ type: "replica", generation, update: encodeStateAsUpdate(doc) });
  }
};

/** The key a device copy's seal is kept under, in its own store (y-indexeddb's `custom`). */
const SEAL = "cawco-seal";

/** A doc's `state` sealed with the page's write key; null where the worker holds none. */
const stateSeal = (of: Doc): Promise<string | null> =>
  sealOf(textEncoder.encode(canonical(of.getMap("state").toJSON())));

/**
 * Whether what the device kept at `name` may be taken: it holds no
 * answer, or the seal kept beside it is its `state`'s under the page's
 * write key, which only this worker writes ({@link keepSealed}). One a
 * script of the page's wrote into the page's IndexedDB carries no such
 * seal, and the device's copy is let go whole (false). Throws where it
 * can't be read to its seal: the copy is not taken. With no key there is nothing
 * to seal with: the copy is taken, and the hub, which keeps no pick from a
 * socket without one, refuses what it would add.
 */
const deviceCopyHolds = async (name: string): Promise<boolean> => {
  if (unsealable) {
    throw new Error("This page can't seal its device copy here.");
  }
  if (!sealKey) {
    return true;
  }
  const staging = new Doc();
  const read = new IndexeddbPersistence(name, staging);
  try {
    // A database that won't open throws here: its copy is never taken.
    await read._db;
    await read.whenSynced;
    const answers = staging.getMap("state").size;
    const sealed: unknown = await read.get(SEAL);
    const holds = answers === 0 || sealed === (await stateSeal(staging));
    if (!holds) {
      await read.clearData();
    }
    return holds;
  } finally {
    staging.destroy();
  }
};

/** The device copy's seal kept current: written as the doc's `state` changes, whoever changed it. */
const keepSealed = (own: IndexeddbPersistence, of: Doc) => {
  if (!sealKey) {
    return;
  }
  const seal = async () => {
    const sealed = await stateSeal(of);
    if (sealed !== null && kept === own) {
      await own.set(SEAL, sealed);
    }
  };
  const sealNow = () => {
    seal().catch(() => undefined);
  };
  sealNow();
  of.getMap("state").observe(sealNow);
};

/**
 * The joined doc kept on the device from now on, and what the device kept
 * of it merged in, once its seal holds ({@link deviceCopyHolds}). A copy
 * that can't be read to its seal is never taken: the doc is kept on no
 * device then.
 */
const keepOnDevice = async () => {
  const device = joined?.device;
  const at = doc;
  const readable = device
    ? await deviceCopyHolds(device).then(
        () => true,
        () => false
      )
    : false;
  if (doc !== at || kept) {
    return;
  }
  if (!(device && readable)) {
    post({ type: "stored" });
    return;
  }
  const own = new IndexeddbPersistence(device, doc);
  kept = own;
  const loaded = () => {
    if (kept === own) {
      keepSealed(own, at);
      post({ type: "stored" });
    }
  };
  own.whenSynced.then(loaded);
  // A database that won't open gives nothing back: there is no copy to wait for.
  own._db.catch(loaded);
};
const keepOnDeviceNow = () => {
  keepOnDevice().catch(() => post({ type: "stored" }));
};

/**
 * A fresh doc numbered `next` in place of the one held; the device keeps
 * the old one's no longer. A doc the hub replaced stands for its carry
 * ({@link replacedBy}), and the fresh client is none of its record's
 * (`retired`).
 */
const replaceDoc = (next: number, retired: Retired | null = null) => {
  quiet?.stop();
  quiet = null;
  provider?.destroy();
  provider = null;
  kept = null;
  // Its device copy lets go with it (y-indexeddb destroys on the doc's destroy).
  if (replacing?.stale !== doc) {
    doc.destroy();
  }
  doc = new Doc();
  clearOfRetired(doc, retired);
  hubHolds = new Map();
  generation = next;
  watch(doc, generation);
  handReplica();
};

const closedBecause = (
  host: string,
  event: { code: number; reason: string } | null
) =>
  event
    ? `Its link to ${host} closed (code ${event.code}${event.reason ? `: ${cutShort(event.reason, 80)}` : ""})`
    : `Its link to ${host} stopped answering`;

const connect = () => {
  if (!joined) {
    return;
  }
  const { params, room, url } = joined;
  const { host } = new URL(url);
  const key = keyFor(joined);
  const own = new WebsocketProvider(url, room, doc, {
    disableBc: true,
    resyncInterval: RESYNC_MS,
    params: key === null ? params : { ...params, [WRITE_KEY_PARAM]: key },
  });
  provider = own;
  tellShown(own);
  post({ type: "connecting" });
  // An open socket silent for core `SILENT_MS` is lost now; the watch opens it again.
  quiet?.stop();
  const silence = watchSilence(
    own,
    () =>
      post({
        type: "lost",
        error: `Its link to ${host} stopped answering`,
        silent: true,
      }),
    shown
  );
  quiet = silence;
  // An attempt that never opens is tried again (core doc-link.ts); the
  // second in a row that never opened says the link is lost.
  const stalls = reopenStalled(own, (inRow) => {
    if (own === provider && inRow >= STALLS_LOST) {
      post({
        type: "lost",
        error: `Its link to ${host} didn't open`,
        silent: false,
      });
    }
  });
  own.on("sync", (isSynced: boolean) => {
    if (isSynced && own === provider) {
      // The hub's new doc is in: what the person wrote that it never took is written onto it.
      if (replacing) {
        const { stale, retired } = replacing;
        replacing = null;
        carryOver(stale, doc, retired, CARRIED);
        stale.destroy();
      }
      // The hub's doc is in after a refusal: what of the person's the
      // refused doc held that it doesn't is the page's to keep aside.
      if (refusing) {
        const { copy, reason } = refusing;
        refusing = null;
        post({ type: "refused-writes", writes: lostWrites(copy, doc), reason });
        copy.destroy();
      }
      post({ type: "synced" });
      for (const heard of syncWaiters) {
        heard();
      }
      syncWaiters.clear();
    }
  });
  // The hub's word that it would not keep a write of the page's (hub
  // artifacts/sync.ts `refusal`, y-protocols' permission denied): its socket
  // stays, and nothing more this client sends is kept there.
  own.messageHandlers[messageAuth] = (_encoder, decoder) =>
    readAuthMessage(decoder, doc, (_doc, reason) => {
      if (own === provider) {
        // Out of y-websocket's own message handling first.
        queueMicrotask(() => refused(reason));
      }
    });
  // The hub's word that the doc this holds was replaced (core doc-swap.ts).
  own.messageHandlers[MESSAGE_REPLACED] = (_encoder, decoder) => {
    const retired = retiredFrom(decoder);
    if (own === provider) {
      // Out of y-websocket's own message handling first.
      queueMicrotask(() => replacedBy(retired));
    }
  };
  own.on("connection-close", (event) => {
    if (own !== provider || stalls.reopening() || silence.reopening()) {
      return;
    }
    // The artifact was removed: nothing of it is kept on the device.
    if (event?.code === ARTIFACT_GONE) {
      kept?.clearData().catch(() => undefined);
      kept = null;
    }
    post({ type: "lost", error: closedBecause(host, event), silent: false });
  });
};

/**
 * What the page wrote the hub would not keep: once the hub's doc is in, the
 * page keeps aside every write of the person's it doesn't hold (core
 * `lostWrites`, said as `lost`), and the worker goes on from the
 * hub's doc in a fresh one, a new Yjs client on a socket of its own (Yjs
 * takes one client's updates in clock order only, so the old one's would
 * all wait on the refused write), the device's copy of the old one cleared
 * first so the refused write never comes back into it.
 */
/** A refusal's reason and a copy of the refused doc, until the hub's doc is in (core `lostWrites`). */
let refusing: { copy: Doc; reason: string } | null = null;
const refused = (reason: string) => {
  const refusedCopy = kept;
  const copy = new Doc();
  applyUpdate(copy, encodeStateAsUpdate(doc));
  refusing?.copy.destroy();
  refusing = { copy, reason };
  replaceDoc(generation + 1);
  post({ type: "refused", generation, reason });
  (refusedCopy?.clearData() ?? Promise.resolve())
    .catch(() => undefined)
    .then(() => {
      if (provider === null) {
        keepOnDeviceNow();
        connect();
      }
    });
};

/** The doc the hub replaced and its record, until the fresh doc has the hub's (core `carryOver`). */
let replacing: { stale: Doc; retired: Retired } | null = null;

/**
 * The hub replaced the doc (core doc-swap.ts): the old one is kept until
 * the fresh one has the hub's, to carry what the person wrote on it
 * across, and the worker goes on in a fresh doc on a socket of its own,
 * the device's copy of the old one cleared first, as after a refusal.
 */
const replacedBy = (retired: Retired) => {
  const oldCopy = kept;
  replacing?.stale.destroy();
  replacing = { stale: doc, retired };
  replaceDoc(generation + 1, retired);
  post({ type: "replaced", generation });
  (oldCopy?.clearData() ?? Promise.resolve())
    .catch(() => undefined)
    .then(() => {
      if (provider === null) {
        keepOnDeviceNow();
        connect();
      }
    });
};

/**
 * What the doc holds that the hub isn't known to ({@link hubHolds}), as one
 * update: the page's own writes, those the device's copy gave back, and the
 * doc's deletions (Yjs encodes a delete set whole). The page's write
 * batches reach the worker before the ask does, so the update holds every
 * pick the page shows.
 */
const unheardWrites = (): Uint8Array =>
  encodeStateAsUpdate(doc, encodeStateVector(hubHolds));

/**
 * The page's writes, in one transaction, as plain values: each to `state`
 * only where a press the witness told of lets it (credit.ts). One no press
 * lets is not written, and the page's mirror is told the doc's value at
 * that key, so it stands as the doc does.
 */
const write = (ops: WriteOp[]) => {
  const state = doc.getMap<ChoiceEntry>("state");
  const unpressed: string[] = [];
  const at = performance.now();
  doc.transact(() => {
    for (const op of ops) {
      const map = doc.getMap(op.map);
      if (
        op.map === "state" &&
        !credited(
          credits,
          op.key,
          state.get(op.key),
          "deleted" in op ? undefined : (op.value as ChoiceEntry),
          at
        )
      ) {
        unpressed.push(op.key);
        continue;
      }
      if ("deleted" in op) {
        map.delete(op.key);
      } else {
        map.set(op.key, op.value);
      }
    }
  }, PAGE);
  if (unpressed.length > 0) {
    const set: Record<string, unknown> = {};
    const deleted: string[] = [];
    for (const key of unpressed) {
      if (state.has(key)) {
        set[key] = plain(state.get(key));
      } else {
        deleted.push(key);
      }
    }
    post({
      type: "changes",
      generation,
      origin: "remote",
      seq,
      set: { state: set },
      deleted: { state: deleted },
    });
  }
};

/** What waits for the link to stand synced (a held Send), each heard once it next does. */
const syncWaiters = new Set<() => void>();
/** Resolves once the link stands synced: at once when it does now, unless `fresh`, which waits for its next sync. */
const linkSynced = (fresh: boolean): Promise<void> =>
  !fresh && provider?.synced
    ? Promise.resolve()
    : new Promise((resolve) => {
        syncWaiters.add(resolve);
      });

/** The page's write key, where the socket at `joined` may carry it: the page's own origin, at the artifact the key is for. */
const keyFor = (at: Extract<ToWorker, { type: "join" }>): string | null => {
  const said = trust?.said;
  if (!(writeKey && said?.artifact)) {
    return null;
  }
  const url = new URL(at.url);
  const path = `${url.pathname.replace(TRAILING_SLASH, "")}/${at.room}`;
  return url.host === said.host &&
    url.protocol === (said.protocol === "https:" ? "wss:" : "ws:") &&
    at.room === said.artifact &&
    SYNC_PATH.test(path)
    ? writeKey
    : null;
};

/** What the doc holds that the hub isn't known to, as a Send carries it: base64, sealed where the worker holds the key. */
const sealedUnheard = async (): Promise<string> => {
  const update = unheardWrites();
  const writes = bytesToBase64(update);
  const seal = await sealOf(update);
  return seal === null ? writes : sealedWrites(writes, seal);
};

/**
 * The person's Send (`cawco.send`), posted beside the doc's socket with
 * the page's write key, only when a press of the person's on a Send let it
 * (credit.ts `SEND`). It carries what the doc holds that the hub isn't
 * known to, sealed, which the hub applies before it reads the picks, so
 * what the page shows is what is sent. Held for the hub, never failed on a
 * link that is reopening: it posts once the link stands synced, and a post
 * the door dropped ({@link DOOR_FAILED}) goes again at the link's next
 * sync; only a hub not back within {@link SEND_HOLD_MS} holds it past.
 */
const send = async (
  text: string,
  control: string | null
): Promise<SendOutcome> => {
  if (!sendPressed(credits, performance.now())) {
    return { kind: "refused", why: "unpressed" };
  }
  const key = joined ? keyFor(joined) : null;
  const said = trust?.said;
  if (!(joined && key && said)) {
    return { kind: "refused", why: "unkeyed" };
  }
  const target = `${said.protocol}//${said.host}${new URL(joined.url).pathname.replace(TRAILING_SLASH, "")}/${joined.room}/send`;
  const abort = new AbortController();
  const timer = setTimeout(() => {
    abort.abort();
    for (const heard of syncWaiters) {
      heard();
    }
  }, SEND_HOLD_MS);
  try {
    let fresh = false;
    for (;;) {
      await linkSynced(fresh);
      if (abort.signal.aborted) {
        return { kind: "held" };
      }
      const response = await fetch(target, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          [WRITE_KEY_HEADER]: key,
        },
        body: JSON.stringify({
          ...(text ? { text } : {}),
          ...(isSendControl(control) ? { control } : {}),
          writes: await sealedUnheard(),
        }),
        signal: abort.signal,
      }).catch(() => null);
      if (abort.signal.aborted) {
        return { kind: "held" };
      }
      if (response?.ok) {
        return { kind: "sent" };
      }
      if (response && !DOOR_FAILED(response.status)) {
        return {
          kind: "answered",
          status: response.status,
          body: await response.text().catch(() => ""),
        };
      }
      fresh = true;
    }
  } finally {
    clearTimeout(timer);
  }
};

/** What the page says, on the witness's port. */
const said = (message: ToWorker) => {
  switch (message.type) {
    case "seed":
      try {
        applyUpdate(doc, message.update, SEED);
      } catch {
        // Not a Yjs update: the socket brings the doc instead.
      }
      return;
    case "join":
      joined = message;
      // The device's copy is read under the key's seal, and the socket opens with the key.
      keyReady.then(() => {
        keepOnDeviceNow();
        connect();
      });
      return;
    case "replace":
      replaceDoc(message.generation);
      return;
    case "write":
      ({ seq } = message);
      write(message.ops);
      return;
    case "reconnect":
      provider?.disconnect();
      provider?.connect();
      return;
    case "writes":
      sealedUnheard().then((writes) =>
        post({ type: "writes", id: message.id, writes })
      );
      return;
    case "send":
      send(message.text, message.control).then((outcome) =>
        post({ type: "sent", id: message.id, outcome })
      );
      return;
    case "shown":
      shown.visibilityState = message.visible ? "visible" : "hidden";
      for (const listener of shownListeners) {
        listener();
      }
      if (provider) {
        tellShown(provider);
      }
      return;
    case "replicate":
      replicating = true;
      handReplica();
      return;
    case "replica-update":
      // A canvas's host page alone keeps a replica; the hub keeps no pick on a canvas.
      if (
        message.generation === generation &&
        getMeta(doc, "kind") === "canvas"
      ) {
        applyUpdate(doc, message.update, REPLICA);
      }
      return;
    default:
      return;
  }
};

/** The page's write key, as the witness handed it once: its seal made from it, where this context can make one. */
let keyTaken = false;
const tookKey = (key: string | null) => {
  if (keyTaken || !trust?.said.keyed) {
    return;
  }
  keyTaken = true;
  writeKey = key;
  if (key !== null && !globalThis.crypto?.subtle) {
    unsealable = true;
  } else if (key !== null) {
    sealKey = crypto.subtle.importKey(
      "raw",
      textEncoder.encode(key),
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["sign"]
    );
  }
  keyCame();
};

/** What the witness's port carries: the page's write key, a press it saw, or what the page says. */
const heardOnPort = (data: unknown) => {
  if (typeof data !== "object" || data === null) {
    return;
  }
  if ("key" in data) {
    tookKey(typeof data.key === "string" ? data.key : null);
    return;
  }
  if ("press" in data && typeof data.press === "string") {
    try {
      credit(credits, pressOf(JSON.parse(data.press)), performance.now());
    } catch {
      // Not a press the witness wrote.
    }
    return;
  }
  if ("say" in data && typeof data.say === "object" && data.say !== null) {
    said(data.say as ToWorker);
  }
};

// The witness's first word, with its port, is the one message the worker
// takes on its own global: any after it, from whoever holds the worker, is
// none of the page's.
worker.addEventListener("message", (event) => {
  const data = event.data as Partial<Trust> | null;
  const [port] = event.ports;
  if (
    trust ||
    !port ||
    data?.type !== "trust" ||
    typeof data.host !== "string" ||
    typeof data.protocol !== "string"
  ) {
    return;
  }
  const keyed = data.keyed === true;
  trust = {
    port,
    said: {
      type: "trust",
      keyed,
      artifact: typeof data.artifact === "string" ? data.artifact : null,
      host: data.host,
      protocol: data.protocol,
    },
  };
  if (!keyed) {
    keyCame();
  }
  port.addEventListener("message", (heard) => heardOnPort(heard.data));
  port.start();
});
