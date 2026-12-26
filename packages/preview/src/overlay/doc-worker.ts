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
 * (credit.ts); one no press lets is put back as the doc holds it. The
 * person's words on a pin are kept the same way, only as an act of theirs
 * in the overlay's own tools made them (credit.ts `unsaid`), and only where
 * the hub will keep them ({@link vouches}). What the device kept of the doc
 * is taken only when its seal, the key's HMAC of what it holds of the
 * person's ({@link SEALED}), is the worker's own: a script of the page's may
 * write the page's IndexedDB, never a seal.
 *
 * Built into the overlay's bundle as text (preview proxy.ts
 * `bundleScript`), and started from it as a blob (artifact.ts).
 */

import { bytesToBase64 } from "@cawco/core/base64";
import {
  type ChoiceChange,
  type ChoiceEntry,
  changedEntry,
} from "@cawco/core/choices";
import {
  honourDeletions,
  indexEntries,
  isSendControl,
} from "@cawco/core/comments/model";
import {
  ARTIFACT_GONE,
  RESYNC_MS,
  reopenStalled,
  type ShownDocument,
  type StallWatch,
  unkeyedDocName,
  watchSilence,
} from "@cawco/core/doc-link";
import { MIRRORED_MAPS, mapsOf } from "@cawco/core/doc-maps";
import { getMeta } from "@cawco/core/doc-meta";
import {
  carryOver,
  docSwap,
  heldDoc,
  MESSAGE_REPLACED,
  neverRetired,
  oneDoc,
  type Retired,
  retire,
  retiredFrom,
  type Taken,
} from "@cawco/core/doc-swap";
import {
  sealedWrites,
  WRITE_KEY_HEADER,
  WRITE_KEY_PARAM,
} from "@cawco/core/page-writes";
import { sameSaid } from "@cawco/core/typed-words";
import { cutShort } from "@cawco/core/words/helpers";
import { pageWritesWords } from "@cawco/core/words/page-writes";
import { hmac } from "@noble/hashes/hmac.js";
import { sha256 } from "@noble/hashes/sha2.js";
import { readVarUint } from "lib0/decoding";
import { createEncoder, toUint8Array, writeVarUint } from "lib0/encoding";
import { IndexeddbPersistence } from "y-indexeddb";
import { readAuthMessage } from "y-protocols/auth";
import { messageYjsSyncStep2, writeSyncStep1 } from "y-protocols/sync";
import { messageAuth, messageSync, WebsocketProvider } from "y-websocket";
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
  CREDIT_MS,
  type Credits,
  canonical,
  credit,
  credited,
  noCredits,
  type Press,
  pressOf,
  sendPressed,
  stands,
  unsaid,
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
import { createKeeping } from "./keeping";
import { oldCopies, openOldCopy } from "./old-copy";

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
const credits: Credits = noCredits();
/** When the witness last told of a press that rubs ink out (`performance.now()`). */
let rubbedAt = Number.NEGATIVE_INFINITY;

/** Whether the hub keeps the person's words from this page (core page-writes.ts): it holds its key. */
const vouches = (): boolean => writeKey !== null;

const textEncoder = new TextEncoder();
/** `bytes` sealed with the page's write key: its HMAC-SHA256, base64url (hub artifacts/write-key.ts reads it); null where the worker holds none. By noble: Web Crypto stands in no page on plain http. */
const sealOf = (bytes: Uint8Array): string | null =>
  writeKey === null
    ? null
    : bytesToBase64(hmac(sha256, textEncoder.encode(writeKey), bytes))
        .replaceAll("+", "-")
        .replaceAll("/", "_")
        .replaceAll("=", "");

/** The origins of the transactions the worker makes for the page. */
const PAGE = Symbol("page");
const SEED = Symbol("seed");
const REPLICA = Symbol("replica");
/** What an earlier load left of the person's, put back (keeping.ts). */
const RETURNED = Symbol("returned");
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
 * artifacts sync.ts `electPlacer`); and whether the person is writing in a
 * field of it (`writing`), which holds back the Send the page makes by
 * itself (hub artifacts service `sendAnswered`).
 */
const tellShown = (on: WebsocketProvider) =>
  on.awareness.setLocalState({
    shown: shown.visibilityState === "visible",
    writing: writing && shown.visibilityState === "visible",
  });
let writing = false;

// ---- The doc ---------------------------------------------------------------

let doc = heldDoc();
let generation = 0;
/** The page's last write batch applied to the doc. */
let seq = 0;
let provider: WebsocketProvider | null = null;
/** The keepalive of {@link provider}'s socket. */
let resync: ReturnType<typeof setInterval> | undefined;
let quiet: StallWatch | null = null;
let kept: IndexeddbPersistence | null = null;
let joined: Extract<ToWorker, { type: "join" }> | null = null;
let replicating = false;
/** The doc the page's replica was last handed whole: only then does it take that one's changes. */
let handed: number | null = null;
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
  if ((kept && origin === kept) || origin === RETURNED) {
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

/** What the person typed and picked, kept on the device until the hub holds it. */
const keeping = createKeeping({
  pageHash: () => getMeta(doc, "pageHash") ?? null,
  sentAt: () =>
    getMeta(doc, "sentBy") === "hub" ? null : (getMeta(doc, "sentAt") ?? null),
  state: () => doc.getMap<ChoiceEntry>("state"),
  synced: () => provider?.synced === true,
  write: (field, entry) => {
    doc.transact(() => {
      doc.getMap("state").set(field, entry);
    }, RETURNED);
    askHub();
  },
});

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
    if ("state" in set) {
      const from = originOf(transaction);
      for (const [key, entry] of Object.entries(set.state)) {
        stands(credits, key, entry as ChoiceEntry);
        keeping.stands(
          key,
          entry as ChoiceEntry,
          from === "remote" || from === "seed"
        );
      }
    }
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
    if (handed === at && own === doc && origin !== REPLICA) {
      post({ type: "replica", generation: at, update });
    }
  });
};
watch(doc, generation);

/** The doc's whole state for the page's replica, when it asked for it; `taken`, what was carried onto it of the one it took the place of. */
const handReplica = (taken?: Taken) => {
  if (replicating) {
    handed = generation;
    post({
      type: "replica",
      generation,
      update: encodeStateAsUpdate(doc),
      taken,
    });
  }
};

/** The key a device copy's seal is kept under, in its own store (y-indexeddb's `custom`). */
const SEAL = "cawco-seal";

/** What a doc holds of the person's own, which a device copy's seal stands for: their answers, and their words on its pins. */
const SEALED = ["state", "pins", "entries", "resolves", "gone"] as const;

/** What a doc holds of the person's ({@link SEALED}) sealed with the page's write key; null where the worker holds none. */
const personsSeal = (of: Doc): string | null =>
  sealOf(
    textEncoder.encode(
      canonical(SEALED.map((name) => of.getMap(name).toJSON()))
    )
  );

/**
 * Whether what the device kept at `name` may be taken: it holds nothing of
 * the person's, or the seal kept beside it is its own under the page's
 * write key, which only this worker writes ({@link keepSealed}). One a
 * script of the page's wrote into the page's IndexedDB carries no such
 * seal, and the device's copy is let go whole (false). Throws where it
 * can't be read to its seal: the copy is not taken. With no key there is nothing
 * to seal with: the copy is taken, and the hub, which keeps no pick from a
 * socket without one, refuses what it would add.
 */
const deviceCopyHolds = async (name: string): Promise<boolean> => {
  if (writeKey === null) {
    return true;
  }
  const staging = new Doc();
  const read = new IndexeddbPersistence(name, staging);
  try {
    // A database that won't open throws here: its copy is never taken.
    await read._db;
    await read.whenSynced;
    const none = SEALED.every((map) => staging.getMap(map).size === 0);
    const sealed: unknown = await read.get(SEAL);
    const holds = none || sealed === personsSeal(staging);
    if (!holds) {
      await read.clearData();
    }
    return holds;
  } finally {
    staging.destroy();
  }
};

/** The device copy's seal kept current: written as what it stands for changes, whoever changed it. */
const keepSealed = (own: IndexeddbPersistence, of: Doc) => {
  if (writeKey === null) {
    return;
  }
  const seal = async () => {
    const sealed = personsSeal(of);
    if (sealed !== null && kept === own) {
      await own.set(SEAL, sealed);
    }
  };
  const sealNow = () => {
    seal().catch(() => undefined);
  };
  sealNow();
  for (const name of SEALED) {
    of.getMap(name).observe(sealNow);
  }
};

/**
 * The joined doc kept on the device from now on, and what the device kept
 * of it merged in, once its seal holds ({@link deviceCopyHolds}). A copy
 * that can't be read to its seal is never taken: the doc is kept on no
 * device then.
 */
const keepOnDevice = async () => {
  // A page whose words the hub wouldn't keep has a copy of its own: beside it, a tab of its own that holds the key keeps what the person wrote there while the hub was away.
  const device =
    joined?.device &&
    (vouches() ? joined.device : unkeyedDocName(joined.device));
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

/** The doc's socket let go, and what watched it. */
const letLink = () => {
  quiet?.stop();
  quiet = null;
  clearInterval(resync);
  provider?.destroy();
  provider = null;
};

/** The doc that takes the held one's place once it holds the hub's ({@link replacedBy}). */
const swap = docSwap();

/** An empty doc numbered `at` in place of the one held; the device keeps the old one's no longer. */
const replaceDoc = (at: number) => {
  letLink();
  kept = null;
  swap.drop();
  // Its device copy lets go with it (y-indexeddb destroys on the doc's destroy).
  doc.destroy();
  hubHolds = new Map();
  const fresh = heldDoc();
  watch(fresh, at);
  doc = fresh;
  generation = at;
  handReplica();
};

const closedBecause = (
  host: string,
  event: { code: number; reason: string } | null
) =>
  event
    ? `Its link to ${host} closed (code ${event.code}${event.reason ? `: ${cutShort(event.reason, 80)}` : ""})`
    : `Its link to ${host} stopped answering`;

/** What of an old copy is the page's to take: the rest of what the person made on it, their picks only where the old seal proves them. */
const OLD_REST = new Set(["ink", "moved", "elements", "files"]);

/**
 * This artifact's copy from before the update core unsent-words.ts names,
 * read once the hub's doc is in, once: what of its ink, its drawing and its
 * picks the hub never had is written onto the doc. The person's words in it
 * are the dashboard's to take over (overlay unsent.ts). This move's alone,
 * and deleted with it.
 */
let oldRead = false;
const takeOld = async () => {
  const id = joined?.room;
  if (oldRead || !id) {
    return;
  }
  oldRead = true;
  if (!(await oldCopies()).includes(id)) {
    return;
  }
  const old = await openOldCopy(id);
  try {
    if (!(await old.wasTaken("rest")) && oneDoc(old.doc, doc)) {
      const state = canonical(old.doc.getMap("state").toJSON());
      const picked =
        writeKey !== null &&
        (await old.get(SEAL)) === sealOf(textEncoder.encode(state));
      carryOver(
        old.doc,
        doc,
        neverRetired(),
        CARRIED,
        (root) => OLD_REST.has(root) || (picked && root === "state")
      );
    }
    await old.taken("rest");
  } finally {
    old.close();
  }
};

/**
 * What was asked of the hub on the socket open now, and what it answered: it
 * answers each sync step 1 in turn, after every update sent before it, so an
 * answer says it holds those (or it refused one, and said so first).
 */
let asks: {
  answered: number;
  asked: number;
  waiting: { nth: number; of: ReturnType<typeof keeping.unsettled> }[];
} = { answered: 0, asked: 0, waiting: [] };

/** Asks the hub for its state, once more: what is written here by now is its own once it answers. */
const askHub = () => {
  const socket = provider?.wsconnected ? provider.ws : null;
  // While a replaced doc's next one comes, nothing written here is on the socket yet.
  if (!socket || swap.coming()) {
    return;
  }
  const encoder = createEncoder();
  writeVarUint(encoder, messageSync);
  writeSyncStep1(encoder, doc);
  socket.send(toUint8Array(encoder));
  asks.asked += 1;
  asks.waiting.push({ nth: asks.asked, of: keeping.unsettled() });
};
/** The hub answered one: what was written before it was asked is held. */
const hubAnswered = () => {
  asks.answered += 1;
  while (asks.waiting[0] && asks.waiting[0].nth <= asks.answered) {
    const [{ of }] = asks.waiting.splice(0, 1);
    keeping.settled(of);
  }
};

const connect = () => {
  if (!joined) {
    return;
  }
  const { params, room, url } = joined;
  const { host } = new URL(url);
  const key = keyFor(joined);
  const own = new WebsocketProvider(url, room, swap.coming() ?? doc, {
    disableBc: true,
    params: key === null ? params : { ...params, [WRITE_KEY_PARAM]: key },
  });
  provider = own;
  // Its own keepalive (core `RESYNC_MS`), asked here so each answer is known for what it answers.
  clearInterval(resync);
  resync = setInterval(askHub, RESYNC_MS);
  own.on("status", ({ status }: { status: string }) => {
    if (own === provider && status === "connected") {
      // The library asks once as its socket opens.
      asks = { answered: 0, asked: 1, waiting: [] };
    }
  });
  const synced = own.messageHandlers[messageSync];
  own.messageHandlers[messageSync] = (encoder, decoder, ...rest) => {
    const at = decoder.pos;
    const step = readVarUint(decoder);
    decoder.pos = at;
    synced?.(encoder, decoder, ...rest);
    if (own === provider && step === messageYjsSyncStep2) {
      hubAnswered();
    }
  };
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
      takeNext(own);
      // The hub replaced it once more meanwhile: the newer one is on its way.
      if (swap.coming()) {
        return;
      }
      post({ type: "synced" });
      keeping.synced();
      // What was written while the link was down went up as it opened.
      askHub();
      takeOld().catch((error: unknown) => {
        console.warn("[cawco] this page's old copy couldn't be read:", error);
      });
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
 * What the page wrote the hub would not keep: the page hears why, and the
 * worker goes on from the hub's doc in a fresh one, a new Yjs client on a socket of its own (Yjs
 * takes one client's updates in clock order only, so the old one's would
 * all wait on the refused write), the device's copy of the old one cleared
 * first so the refused write never comes back into it.
 */
const refused = (reason: string) => {
  const refusedCopy = kept;
  keeping.refused();
  replaceDoc(generation + 1);
  // The worker writes no pick but the person's press made: the hub's words for a script's are not said to them.
  post({
    type: "refused",
    generation,
    reason:
      reason === pageWritesWords.unkeyedPick
        ? pageWritesWords.notKeptHere
        : reason,
  });
  (refusedCopy?.clearData() ?? Promise.resolve())
    .catch(() => undefined)
    .then(() => {
      if (provider === null) {
        keepOnDeviceNow();
        connect();
      }
    });
};

/**
 * The hub replaced the doc: a fresh one is filled from the hub on a socket of
 * its own, and the page goes on in the one it holds meanwhile, on the device
 * too (core doc-swap.ts `docSwap`); what the person writes there is carried
 * across with the rest ({@link takeNext}).
 */
const replacedBy = (retired: Retired) => {
  letLink();
  watch(swap.begin(retired), generation + 1);
  connect();
};

/**
 * The doc that takes the replaced one's place holds the hub's: every write
 * the hub never took goes onto it by value (core `carryOver`), and the page
 * is handed it whole, once. The device lets its copy of the old one go
 * before it keeps the new one, so the old one never comes back into it.
 */
const takeNext = (from: WebsocketProvider) => {
  const taken = swap.whole(doc, (message) =>
    (from.ws as WebSocket | null)?.send(message as Uint8Array<ArrayBuffer>)
  );
  if (!taken) {
    return;
  }
  const stale = doc;
  const { doc: fresh, retired } = taken;
  const oldCopy = kept;
  kept = null;
  const cleared = oldCopy?.clearData() ?? Promise.resolve();
  keeping.replaced();
  doc = fresh;
  generation += 1;
  hubHolds = decodeStateVector(encodeStateVector(fresh));
  for (const [key, entry] of fresh.getMap<ChoiceEntry>("state")) {
    stands(credits, key, entry);
    keeping.stands(key, entry, true);
  }
  carryOver(stale, fresh, retired, CARRIED);
  // The page carries what it wrote on the old one that never came here (canvas-host replica.ts).
  handReplica({
    by: fresh.clientID,
    record: retire(stale, retired.founder, null),
  });
  stale.destroy();
  post({
    type: "replaced",
    generation,
    seq,
    set: mapsOf(fresh),
  });
  cleared.catch(() => undefined).then(keepOnDeviceNow);
};

/**
 * What the doc holds that the hub isn't known to ({@link hubHolds}), as one
 * update: the page's own writes, those the device's copy gave back, and the
 * doc's deletions (Yjs encodes a delete set whole). The page's write
 * batches reach the worker before the ask does, so the update holds every
 * pick the page shows.
 */
const unheardWrites = (): Uint8Array => {
  const coming = swap.coming();
  // The hub takes nothing of a doc it replaced: it is carried onto the next one first ({@link takeNext}).
  return coming
    ? encodeStateAsUpdate(coming)
    : encodeStateAsUpdate(doc, encodeStateVector(hubHolds));
};

/** Whether the page's write `op` to `state` says what the doc already holds: the worker's own keeping of what the person typed ({@link writeTyped}) came first, and there is nothing to keep, or to refuse. */
const saidAlready = (op: WriteOp): boolean =>
  op.map === "state" &&
  !("deleted" in op) &&
  sameSaid(
    op.value as ChoiceEntry,
    doc.getMap<ChoiceEntry>("state").get(op.key) ?? null
  );

/** Whether the page's write `op` to `state` is one no press the witness told of lets, at `at`. */
const unpressed = (op: WriteOp, at: number): boolean =>
  op.map === "state" &&
  !credited(
    credits,
    op.key,
    doc.getMap<ChoiceEntry>("state").get(op.key),
    "deleted" in op ? undefined : (op.value as ChoiceEntry),
    at
  );

/** `ops`, writes not kept, told to the page's mirror as the doc holds each key, so it stands as the doc does. */
const putBack = (ops: WriteOp[]) => {
  const set: Record<string, Record<string, unknown>> = {};
  const deleted: Record<string, string[]> = {};
  for (const { key, map: name } of ops) {
    const map = doc.getMap(name);
    if (map.has(key)) {
      set[name] ??= {};
      set[name][key] = plain(map.get(key));
    } else {
      deleted[name] ??= [];
      deleted[name].push(key);
    }
  }
  post({ type: "changes", generation, origin: "remote", seq, set, deleted });
};

/**
 * The page's writes, in one transaction, as plain values: each to `state`
 * only where a press the witness told of lets it, or where it says what
 * already stands ({@link saidAlready}), and each of the person's
 * words on a pin only where an act of theirs made it (credit.ts). One
 * nothing of theirs made is not written: the page's mirror is put back as
 * the doc stands, and the page told why ({@link putBack}). In the Apple
 * app the comment tools are the app's own, outside the page, and what its
 * host says there is believed.
 */
const write = (ops: WriteOp[]) => {
  const at = performance.now();
  const words = trust?.said.app
    ? []
    : unsaid(vouches() && at - rubbedAt < CREDIT_MS, ops, doc);
  const unlet = ops.filter((op) => unpressed(op, at));
  const picks = unlet.filter((op) => !saidAlready(op));
  const refusals = new Set([...words, ...picks]);
  const unkept = new Set([...refusals, ...unlet]);
  doc.transact(() => {
    for (const op of ops) {
      if (unkept.has(op)) {
        continue;
      }
      const map = doc.getMap(op.map);
      if ("deleted" in op) {
        map.delete(op.key);
      } else {
        map.set(op.key, op.value);
      }
    }
  }, PAGE);
  if (ops.some((op) => op.map === "state" && !unkept.has(op))) {
    askHub();
  }
  if (unkept.size > 0) {
    putBack([...unkept]);
  }
  if (refusals.size > 0) {
    post({
      type: "unkept",
      keys: picks.map((op) => op.key),
      reason:
        words.length > 0
          ? pageWritesWords.unkeyedWords
          : pageWritesWords.notPressed,
    });
  }
};

/** What waits for the link to stand synced (a held Send), each heard once it next does. */
const syncWaiters = new Set<() => void>();
/** Resolves once the link stands synced: at once when it does now, unless `fresh`, which waits for its next sync. */
const linkSynced = (fresh: boolean): Promise<void> =>
  !(fresh || swap.coming()) && provider?.synced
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
const sealedUnheard = (): string => {
  const update = unheardWrites();
  const writes = bytesToBase64(update);
  const seal = sealOf(update);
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
          writes: sealedUnheard(),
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

/** The longest what is typed waits to be written, ms, however steadily it is typed: past every pause the page itself keeps a field after (its longest 700 ms), and for a field gone before its own came. Our call. */
const WRITES_WITHIN_MS = 2000;
/** What was typed waits to be written. */
let waits = false;
/** Field `field` typed in: on the device now, and the hub's within {@link WRITES_WITHIN_MS}, whatever becomes of the field. */
const typed = (field: string, patch: Parameters<typeof keeping.typed>[1]) => {
  keeping.typed(field, patch);
  if (!waits) {
    waits = true;
    setTimeout(() => {
      waits = false;
      writeTyped();
    }, WRITES_WITHIN_MS);
  }
};

/** What was typed is written now: it has waited long enough, or the page is hidden, and may never be shown again. */
const writeTyped = () => {
  const at = performance.now();
  const state = doc.getMap<ChoiceEntry>("state");
  const now = keeping
    .waiting()
    .filter(([field, entry]) =>
      credited(credits, field, state.get(field), entry, at)
    );
  if (now.length > 0) {
    doc.transact(() => {
      for (const [field, entry] of now) {
        state.set(field, entry);
      }
    }, RETURNED);
    askHub();
  }
};

/** A field the page says is being typed in: kept on the device where the person's own press lets it be written so. */
const heardTyping = (change: ChoiceChange) => {
  const { choice } = change;
  const before = doc.getMap<ChoiceEntry>("state").get(choice);
  const after = changedEntry(before, change, "");
  if (!credited(credits, choice, before, after, performance.now(), true)) {
    return;
  }
  if ("note" in change) {
    typed(choice, { note: change.note });
  } else if ("value" in change) {
    typed(choice, { value: change.value });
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
    case "typing":
      heardTyping(message.change);
      return;
    case "writing":
      ({ writing } = message);
      if (provider) {
        tellShown(provider);
      }
      return;
    case "fields":
      keeping.fields(message.fields);
      return;
    case "reconnect":
      provider?.disconnect();
      provider?.connect();
      return;
    case "writes":
      post({ type: "writes", id: message.id, writes: sealedUnheard() });
      return;
    case "send":
      send(message.text, message.control).then((outcome) =>
        post({ type: "sent", id: message.id, outcome })
      );
      return;
    case "shown":
      if (!message.visible) {
        writeTyped();
      }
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

/** The page's write key, as the witness handed it once. */
let keyTaken = false;
const tookKey = (key: string | null) => {
  if (keyTaken || !trust?.said.keyed) {
    return;
  }
  keyTaken = true;
  writeKey = key;
  keyCame();
};

/** A press the witness saw: what it lets the page write, and what was typed in a card, kept on the device from now. */
const heardPress = (json: string) => {
  let press: Press;
  try {
    press = pressOf(JSON.parse(json));
  } catch {
    // Not a press the witness wrote.
    return;
  }
  credit(credits, press, performance.now());
  for (const { credit: one, key } of press) {
    if (one.kind !== "typed") {
      continue;
    }
    // None where a script had a hand in it (credit.ts `Typed`).
    const text = credits.typed.get(key)?.[one.field];
    if (typeof text === "string") {
      typed(key, one.field === "note" ? { note: text } : { words: text });
    }
  }
};

/** The dashboard's port, and the witness's word for it: used only by a page the hub keeps words from. */
const heardKeeper = (keeper: MessagePort, own: string) => {
  keyReady.then(() => {
    if (vouches()) {
      keeping.keeper(keeper, own);
    }
  });
};

/** What the witness's port carries: the page's write key, a press it saw, one that rubs ink out, or what the page says. */
const heardOnPort = (data: unknown) => {
  if (typeof data !== "object" || data === null) {
    return;
  }
  if ("key" in data) {
    tookKey(typeof data.key === "string" ? data.key : null);
    return;
  }
  if ("press" in data && typeof data.press === "string") {
    heardPress(data.press);
    return;
  }
  if ("keeper" in data && data.keeper instanceof MessagePort) {
    heardKeeper(data.keeper, "own" in data ? String(data.own) : "");
    return;
  }
  if ("rubs" in data) {
    rubbedAt = performance.now();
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
      app: data.app === true,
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
