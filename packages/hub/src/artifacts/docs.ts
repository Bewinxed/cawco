/**
 * Artifacts' live documents (Projects spec §5.10, D23): one Yjs doc per
 * artifact, loaded from its update log on first use, kept while a client is
 * joined or it was used lately, and dropped when idle; the log reloads it
 * whole.
 *
 * Every update the doc takes, from a joined client or from the hub, is
 * appended to the log at the artifact's next seq, with what it changed and
 * who changed it (`changes`, what `artifact_read`'s `since` and the
 * delivery to the session read): a page's `state` keys, by whoever's client
 * wrote them; a canvas's element ids, by the `by` each element carries (a
 * screen writes the agent's converted elements too). It is sent to every
 * other joined client.
 *
 * Whatever the hub reads of a doc on every update is read off what that
 * update's transaction wrote (doc-parts.ts `mapKeysOf`): the `state` keys,
 * the elements, the pins it touched (each pin read again alone,
 * {@link ArtifactDocs.pins}), and whether it moved a part Needs you's facts
 * are read from ({@link ArtifactDocs.factsStamp}). Nothing on an update's
 * way reads the whole doc.
 *
 * The log is replaced by one snapshot, the doc's whole state, once it holds
 * {@link COMPACT_AT} updates, or has grown to {@link COMPACT_GROWTH} times
 * the snapshot it started from ({@link owesSnapshot}), and the doc has
 * stood quiet {@link COMPACT_QUIET_MS}: y-indexeddb's practice (9.0.12,
 * src/y-indexeddb.js: `PREFERRED_TRIM_SIZE = 500`, and `storeState`, which
 * writes `Y.encodeStateAsUpdate(doc)` and drops the updates before it, is
 * debounced by `_storeTimeout = 1000` after each update past it); y-leveldb
 * trims at the same size (0.2.0, `PREFERRED_TRIM_SIZE`, `flushDocument`).
 * Both count updates alone, and a count lets a log of large updates grow
 * past any size: a design graph's 291 updates held 214 MB for a 2.4 MB doc
 * (2026-12-10), each open of it a 2.7 s hold. So the log's bytes count
 * too: once they reach twice the snapshot's (at least
 * {@link COMPACT_FLOOR_BYTES}), a snapshot costs about what the log grew
 * by, as an array that doubles pays for each copy with the writes before it.
 * A snapshot costs the whole doc (95 ms for a 13 MB page, 177 ms for a
 * 19,000-element canvas), so it runs on the hub's admission once the
 * person's burst is over, never inside an update.
 *
 * A snapshot keeps every deleted item (Yjs drops none: core doc-swap.ts),
 * so a doc whose history outweighs its content is shed instead
 * (shed.ts): the log becomes a new doc holding its live values alone, and
 * every joined client is told it was replaced ({@link ArtifactClient.replaced})
 * and let go, to join the new doc afresh. A device that joins later with
 * the old doc is told the same as it syncs ({@link ArtifactDocs.outdated}).
 * An artifact with a held next version is shed together with it, the held
 * doc made again on the parent's new one with its own writes since the fork
 * (shed.ts `shedForked`), so merging it in reads what its maker changed.
 */
import type { CanvasAuthor } from "@cawco/core/canvas";
import type { ChoiceEntry } from "@cawco/core/choices";
import {
  dropRepeatedFiles,
  type EntryIndex,
  entryPin,
  honourDeletions,
  indexEntries,
  type Pin,
  readPinAt,
  readPins,
  splitWholePins,
} from "@cawco/core/comments/model";
import { RESYNC_MS } from "@cawco/core/doc-link";
import { mapsOf, PIN_MAPS } from "@cawco/core/doc-maps";
import { getMeta } from "@cawco/core/doc-meta";
import {
  clearOfRetired,
  namesRetired,
  type Retired,
  readRetired,
  updateNamesRetired,
} from "@cawco/core/doc-swap";
import { keepTuned, TUNED_MAP, type TunedRecord } from "@cawco/core/tuned";
import { docSwapWords } from "@cawco/core/words/doc-swap";
import {
  type AbstractType,
  applyUpdate,
  Doc,
  encodeStateAsUpdate,
  encodeStateVector,
  type Transaction,
  type Array as YArray,
  type YEvent,
  Map as YMap,
} from "yjs";
import type { ArtifactRow, ArtifactsDb, LogSize } from "../db/artifacts";
import type { HubLifetimeShape, HubTimer } from "../lifetime";
import {
  addedTo,
  elementIdOf,
  elementsOf,
  FACT_MAPS,
  MAPS,
  mapKeysOf,
} from "./doc-parts";
import { drawsOut } from "./draws-out";
import { createGate, type Gate, type Refuses } from "./gate";
import { marksDigest } from "./owed";
import {
  type Shed,
  type ShedInput,
  shedForked,
  shedLine,
  shedOf,
} from "./shed";

/**
 * A component's tuned timing written as a choice entry (the canvas page's
 * old timeline wrote `state.tuned`, a list of records) moved into the doc's
 * `tuned` map, a move each (core tuned.ts), once, as the hub's own update.
 * Whether it moved any.
 */
function moveTunedOut(doc: Doc): boolean {
  const state = doc.getMap<ChoiceEntry>("state");
  const entry = state.get(TUNED_MAP);
  if (!entry || getMeta(doc, "kind") !== "component") {
    return false;
  }
  const records = Array.isArray(entry.value)
    ? entry.value.filter(
        (one: unknown): one is TunedRecord =>
          typeof one === "object" &&
          one !== null &&
          "move" in one &&
          typeof one.move === "string"
      )
    : [];
  keepTuned(doc, records, entry.pageHash, entry.at);
  state.delete(TUNED_MAP);
  return true;
}

/** Updates the log holds before it becomes one snapshot: y-indexeddb's and y-leveldb's `PREFERRED_TRIM_SIZE`. */
export const COMPACT_AT = 500;

/** How many times its first update's size (the snapshot it starts from) the log grows to before it becomes one snapshot: a doubling ({@link owesSnapshot}). */
const COMPACT_GROWTH = 2;

/** The bytes under which a log is never made a snapshot for its size: 1 MB reads back in about 13 ms (72653e85's 214 MB log loaded in 2,693 ms, 2026-12-10). */
export const COMPACT_FLOOR_BYTES = 1_000_000;

/** How long a doc stands quiet before its log becomes one snapshot: y-indexeddb's `_storeTimeout`. */
export const COMPACT_QUIET_MS = 1000;

/** How long a doc no client holds stays loaded after its last use. Our choice. */
export const IDLE_MS = 5 * 60_000;

/** Who made a change: a person through a joined client, or the hub (an agent's tool, a build). */
type ChangeOrigin = { client: ArtifactClient } | "agent" | "hub";

/** A joined client: the hub sends it every update another made. */
export interface ArtifactClient {
  /**
   * A page in an agent's browser (hub-auth.ts, a `browser` caller, or a
   * preview opened with a session's pass): what it writes is the agent's,
   * and it writes no pick and no comment (artifacts/gate.ts).
   */
  agent?: true;
  /** Sends it the hub's beat (sync.ts): a message it applies as nothing, every {@link RESYNC_MS}. */
  beat: () => void;
  /** Ends its socket: the artifact was removed ({@link ArtifactDocs.drop}). */
  close: () => void;
  /**
   * A page's main view: the id its overlay joined with (the socket's
   * `placer` query), and whether its page is shown now (Page Visibility, as
   * its awareness state says: sync.ts `readPresence`). One shown view writes
   * where the marks stand (core `DocMeta.placer`).
   */
  placer?: MainView;
  /**
   * What it may not write, and why (artifacts/gate.ts): an agent's
   * browser's, or a page's socket that holds no write key (core
   * page-writes.ts), whose script no press of the person's stands behind.
   */
  refuses?: Refuses;
  /**
   * Tells it the doc it holds was replaced, with `retired`, the record of
   * what the hub let go (core doc-swap.ts `MESSAGE_REPLACED`), and ends its
   * socket: nothing more it sends is kept, and it joins the new doc afresh.
   */
  replaced: (retired: Uint8Array) => void;
  /** A canvas's host page, which can convert the agent's writes (the socket's `screen` query). */
  screen: boolean;
  send: (update: Uint8Array) => void;
  /** The person is writing in a field of its page now, as its awareness state says (sync.ts `readPresence`). */
  writing?: boolean;
}

/** A page's main view among an artifact's clients ({@link ArtifactClient.placer}). */
export interface MainView {
  id: string;
  /** Its page is shown (`document.visibilityState`), until its awareness says otherwise. */
  shown: boolean;
}

/** Whether a log is owed its snapshot: it holds {@link COMPACT_AT} updates, or its bytes grew {@link COMPACT_GROWTH} times the snapshot it started from, past {@link COMPACT_FLOOR_BYTES}. */
export const logOwesSnapshot = ({ bytes, count, first }: LogSize): boolean =>
  count >= COMPACT_AT ||
  (count > 1 &&
    bytes >= COMPACT_FLOOR_BYTES &&
    bytes >= COMPACT_GROWTH * first);

/** Whether a loaded doc's log is owed its snapshot: it holds what its doc dropped as it loaded, or by its size ({@link logOwesSnapshot}). */
const owesSnapshot = ({ bytes, logged, stale }: Loaded): boolean =>
  stale ||
  logOwesSnapshot({ bytes: bytes.logged, count: logged, first: bytes.first });

interface Loaded {
  /** The bytes its log holds, and the first update's among them: the snapshot it started from, when it was compacted. */
  bytes: { first: number; logged: number };
  clients: Set<ArtifactClient>;
  /** The log's snapshot, owed once the doc stands quiet ({@link COMPACT_QUIET_MS}). */
  compacting?: HubTimer;
  doc: Doc;
  /** The check of a person's updates (gate.ts): made by the first one, let go with the last client or a refusal. */
  gate?: Gate;
  idle?: HubTimer;
  /** How many updates its log holds. */
  logged: number;
  /** Its pins, each read again once a change touched it ({@link keepPins}). */
  pins: PinsKept;
  /** What the hub let go each time it replaced the doc (core doc-swap.ts `Retired`), as kept and as read; null for a doc never replaced. */
  retired: { bytes: Uint8Array; read: Retired } | null;
  /** Its log holds what its doc dropped as it loaded (draws-out.ts): a load's change is kept by the snapshot alone. */
  stale: boolean;
}

/** What one transaction of a doc wrote, as its update is kept. */
interface Changed {
  elements: Map<string, CanvasAuthor>;
  /** It moved a part Needs you's facts, and what the doc owes, are read from. */
  facts: boolean;
  keys: string[];
}

/** A doc's pins whole, kept as it takes each transaction: what {@link ArtifactDocs.pins} hands out. */
interface PinsKept {
  /** Every pin now: those a change touched since the last read are read again, alone. */
  read: () => ReadonlyMap<string, Pin>;
  /** A transaction wrote `keys` (doc-parts.ts `mapKeysOf`): the pins they name are read again at the next read. */
  touched: (keys: ReadonlyMap<string, ReadonlySet<string>>) => void;
}

/**
 * `doc`'s pins, read whole once (core `readPins`) at the first read, and
 * after it each pin a transaction touched read again at its own entry keys
 * (core `readPinAt`, `entries` the doc's {@link EntryIndex}): a reply on a
 * pin of a thread-heavy page reads that pin's thread, not every pin's.
 */
const keepPins = (doc: Doc, entries: EntryIndex): PinsKept => {
  let pins: Map<string, Pin> | undefined;
  const touched = new Set<string>();
  return {
    touched: (keys) => {
      if (!pins) {
        return;
      }
      for (const name of PIN_MAPS) {
        for (const key of keys.get(name) ?? []) {
          touched.add(name === "entries" ? entryPin(key) : key);
        }
      }
    },
    read: () => {
      if (!pins) {
        pins = readPins(doc);
        touched.clear();
        return pins;
      }
      for (const id of touched) {
        const pin = readPinAt(doc, id, entries.keysOf(id));
        if (pin) {
          pins.set(id, pin);
        } else {
          pins.delete(id);
        }
      }
      touched.clear();
      return pins;
    },
  };
};

export interface ArtifactDocs {
  /** The artifact's doc, loaded from its log when it is not in memory. */
  doc: (id: string) => Doc;
  /** The artifact was removed: every joined client's socket is ended and its doc let go. */
  drop: (id: string) => void;
  /**
   * When a change last moved a part of the artifact's doc Needs you's
   * facts are read from (doc-parts.ts `FACT_MAPS`), as a stamp unique in
   * this hub's life, 0 for a doc no change moved since the hub started:
   * facts read at the same stamp stand (facts.ts `factsOf`). Read without
   * loading the doc; an unloaded doc keeps the stamp it had.
   */
  factsStamp: (id: string) => number;
  /** Artifact `to`'s doc made a copy of `from`'s whole, as one update of `to`'s, by the hub: a held next version's start. */
  fork: (from: string, to: string) => void;
  /** The artifacts whose docs a client holds joined now. */
  held: () => string[];
  /** Whether the artifact's doc is in memory now: its log moves only through it. */
  isLoaded: (id: string) => boolean;
  /** Starts sending `client` every update another makes. */
  join: (id: string, client: ArtifactClient) => Doc;
  leave: (id: string, client: ArtifactClient) => void;
  /**
   * What `from`'s doc holds that `to`'s does not, applied to `to`'s as one
   * transaction made by `origin`: a held next version merged into its
   * artifact. `from` forked from `to`, so what changed on `to` since (the
   * person's picks) stays beside it.
   */
  merge: (from: string, to: string, origin: ChangeOrigin) => void;
  /**
   * Whether the artifact's own page stands before the person now, wherever a
   * dashboard frames it: a main view joined ({@link ArtifactClient.placer})
   * whose page is shown, an agent's browser's left out.
   */
  onScreen: (id: string) => boolean;
  /**
   * The record of what the hub let go (core doc-swap.ts `Retired`), to tell
   * a client its doc was replaced, when what it sent names a client of a
   * replaced doc: its sync step 1's state vector (`vector`) or an update it
   * sent (`update`). Null when it holds the doc the hub holds.
   */
  outdated: (
    id: string,
    sent: { vector: Map<number, number> } | { update: Uint8Array }
  ) => Uint8Array | null;
  /**
   * Every pin of the artifact's doc, whole (core `readPins`), as it stands
   * now: each pin read again only once a change touched one of its parts.
   * Read it at once; it moves with the doc.
   */
  pins: (id: string) => ReadonlyMap<string, Pin>;
  /** The main views joined to the artifact now, in the order they joined ({@link ArtifactClient.placer}). */
  placers: (id: string) => MainView[];
  /**
   * Why `update`, from a client (`refuses`: what it may not write,
   * {@link ArtifactClient.refuses}), may not be applied to the
   * artifact's doc; null when it may, the caller applying it next (sync.ts
   * `takeUpdate`). Read by the doc's gate (gate.ts), which costs the update,
   * not the doc: made from the doc once, it takes every update the doc
   * takes after.
   */
  problem: (
    id: string,
    update: Uint8Array,
    refuses: Refuses | null
  ) => string | null;
  /** How many screens (canvas host pages) are joined to the artifact now. */
  screens: (id: string) => number;
  /**
   * What a page's overlay starts from before it joins, its tag's data: the
   * whole doc as one base64 Yjs update (`state`, for its doc worker) and its
   * mirrored maps as JSON (`maps`, for the page's mirror, core doc-maps.ts).
   */
  seed: (id: string) => { maps: string; state: string };
  /** Runs `change` as one transaction on the artifact's doc, made by `origin`. */
  transact: (
    id: string,
    origin: ChangeOrigin,
    change: (doc: Doc) => void
  ) => void;
  /** The artifacts a view is joined to now ({@link viewers} above none). */
  viewed: () => string[];
  /** How many views (a page's overlay, a pane, a canvas's host) are joined to the artifact now. */
  viewers: (id: string) => number;
  /** Whether the person is writing in a field of the artifact's page now, wherever it is open ({@link ArtifactClient.writing}). */
  writing: (id: string) => boolean;
  /** `client`'s page says whether the person writes in it now. */
  wrote: (id: string, client: ArtifactClient, writing: boolean) => void;
}

/** The joined client an update came from; none for the hub's own. */
const clientOf = (origin: unknown): ArtifactClient | undefined =>
  origin &&
  typeof origin === "object" &&
  "client" in origin &&
  isClient(origin.client)
    ? origin.client
    : undefined;

/** Whether `value` is a joined client: what a socket's origin carries (sync.ts). */
const isClient = (value: unknown): value is ArtifactClient =>
  typeof value === "object" &&
  value !== null &&
  "send" in value &&
  typeof value.send === "function";

/** The id and author of a canvas element's map, when it holds one. */
const elementOf = (
  map: YMap<unknown>
): { id: string; by: CanvasAuthor } | null => {
  const id = elementIdOf(map);
  return id === undefined
    ? null
    : { id, by: map.get("by") === "person" ? "person" : "agent" };
};

/**
 * The canvas elements a transaction on `elements` added or changed: the
 * entries it inserted (read off its own structs, doc-parts.ts `addedTo`)
 * and those its deep events changed within.
 */
const elementsIn = (
  elements: YArray<YMap<unknown>>,
  events: YEvent<AbstractType<unknown>>[],
  transaction: Transaction
): { id: string; by: CanvasAuthor }[] =>
  [
    ...addedTo(transaction, elements),
    ...events.flatMap((event) =>
      event.target === elements ? [] : [event.target]
    ),
  ].flatMap((map) => {
    const element = map instanceof YMap ? elementOf(map) : null;
    return element ? [element] : [];
  });

export const createArtifactDocs = (deps: {
  /** A page's `state` changed at `keys` (a pick, a note), by `by`: its project's Decisions tab hears of it, and Decision rules of a settled card picked again. */
  changed?: (id: string, keys: string[], by: CanvasAuthor) => void;
  db: ArtifactsDb;
  /** The hub's lifetime: each doc's idle timer runs on it. */
  lifetime: HubLifetimeShape;
  /** Any update the doc took, from anyone, and whose it was: what waits on the person in it may have moved (Needs you). */
  updated?: (id: string, by: CanvasAuthor) => void;
  /** The person writes in no field of the artifact's page any more ({@link ArtifactDocs.writing}). */
  wroteLast: (id: string) => void;
}): ArtifactDocs => {
  const loaded = new Map<string, Loaded>();
  const isWriting = (id: string): boolean =>
    [...(loaded.get(id)?.clients ?? [])].some((client) => client.writing);
  /** Each doc's facts stamp ({@link ArtifactDocs.factsStamp}), kept while it is unloaded. */
  const stamps = new Map<string, number>();
  let stamped = 0;

  /*
   * Every joined client hears the hub every RESYNC_MS, whatever its page's
   * timers do. A hidden tab's chained timers run once a minute (Chromium's
   * intensive wake-up throttling, which an open WebSocket doesn't exempt:
   * chromium commit b3ca8d2), so y-websocket's own resync goes out once a
   * minute and its 30 s no-message check, on the same wake-up, would find
   * the link a minute quiet and close it. Its check is a constant, not an
   * option (y-websocket 3.1.0 `messageReconnectTimeout`), and the socket's
   * pings never reach the page's script; a message does.
   */
  deps.lifetime.every("doc resync", RESYNC_MS, () => {
    for (const entry of loaded.values()) {
      for (const client of entry.clients) {
        client.beat();
      }
    }
  });

  const sleep = (id: string, entry: Loaded) => {
    deps.lifetime.cancel(entry.idle);
    if (entry.clients.size > 0) {
      return;
    }
    entry.idle = deps.lifetime.after("doc unloaded when idle", IDLE_MS, () => {
      if (entry.clients.size === 0) {
        loaded.delete(id);
        unload(entry);
      }
    });
  };

  /** A doc let go: its gate, its owed snapshot and the doc. */
  const unload = (entry: Loaded) => {
    deps.lifetime.cancel(entry.idle);
    deps.lifetime.cancel(entry.compacting);
    letGate(entry);
    entry.doc.destroy();
  };

  /**
   * The log of `id` replaced by one snapshot once the doc stands quiet
   * {@link COMPACT_QUIET_MS} (see the top): each update past
   * {@link COMPACT_AT} pushes it back; it runs on the hub's admission,
   * background, while the doc is still the one loaded.
   */
  const compactWhenQuiet = (id: string, entry: Loaded) => {
    deps.lifetime.cancel(entry.compacting);
    entry.compacting = deps.lifetime.after(
      "doc log quiet",
      COMPACT_QUIET_MS,
      () => {
        entry.compacting = undefined;
        deps.lifetime.jobs.want({
          key: `doc log ${id}`,
          name: "doc log compacted",
          priority: "background",
          run: () => {
            if (loaded.get(id) === entry && owesSnapshot(entry)) {
              compact(id, entry);
            }
          },
        });
      }
    );
  };

  /**
   * The log of `id` replaced by one snapshot: the doc as it stands, or, when
   * its history outweighs its content, a new doc of its live values (shed.ts),
   * every client told it was replaced and the doc let go, to load anew. A
   * doc with a held next version is shed with it, the held one made again on
   * the parent's new doc with its writes since the fork (shed.ts
   * `shedForked`), so {@link ArtifactDocs.merge} still reads what its maker
   * changed.
   */
  const compact = (id: string, entry: Loaded) => {
    const own = shedInput(entry);
    const row = deps.db.get(id);
    const fork = row ? forkOf(row) : null;
    if (fork) {
      const sheds = shedForked(
        fork.parent === id ? own : shedInput(load(fork.parent)),
        fork.held === id ? own : shedInput(load(fork.held))
      );
      if (sheds) {
        replace([
          { id: fork.parent, shed: sheds.parent },
          { id: fork.held, shed: sheds.held },
        ]);
        return;
      }
    } else if (row) {
      const shed = shedOf(own.doc, own.whole, own.before);
      if (shed) {
        replace([{ id, shed }]);
        return;
      }
    }
    deps.db.compact(id, own.whole);
    entry.logged = 1;
    entry.bytes = { first: own.whole.length, logged: own.whole.length };
    entry.stale = false;
  };

  /** The artifact `row` and its held next version, or the held version and the artifact it is held for; null when it has neither. */
  const forkOf = (
    row: ArtifactRow
  ): { held: string; parent: string } | null => {
    if (row.heldFor !== null) {
      return { held: row.id, parent: row.heldFor };
    }
    const held = deps.db.heldOf(row.id);
    return held ? { held: held.id, parent: row.id } : null;
  };

  /** A loaded doc as a shed reads it (shed.ts `ShedInput`). */
  const shedInput = (entry: Loaded): ShedInput => ({
    before: entry.retired?.bytes ?? null,
    doc: entry.doc,
    whole: encodeStateAsUpdate(entry.doc),
  });

  /** Each of `sheds` kept as its artifact's log in one write, then each doc let go and every client of it told it was replaced. */
  const replace = (sheds: { id: string; shed: Shed }[]) => {
    deps.db.shed(
      sheds.map(({ id, shed }) => ({
        id,
        snapshot: shed.live,
        retired: shed.retired,
      }))
    );
    for (const { id, shed } of sheds) {
      console.log(shedLine(id, shed));
      const entry = loaded.get(id);
      if (!entry) {
        continue;
      }
      loaded.delete(id);
      const clients = [...entry.clients];
      entry.clients.clear();
      unload(entry);
      for (const client of clients) {
        client.replaced(shed.retired);
      }
    }
  };

  /** The doc's gate let go: a refusal left it holding what the doc never took, or nobody writes. */
  const letGate = (entry: Loaded) => {
    entry.gate?.destroy();
    entry.gate = undefined;
  };

  /** One update the doc took: kept in the log, by who made it, and sent to every other client. */
  const keep = (
    id: string,
    entry: Loaded,
    update: Uint8Array,
    origin: unknown,
    changed: Changed
  ) => {
    const client = clientOf(origin);
    const by: CanvasAuthor = client && !client.agent ? "person" : "agent";
    deps.db.append(
      id,
      update,
      {
        ...Object.fromEntries(changed.keys.map((key) => [key, by])),
        ...Object.fromEntries(changed.elements),
      },
      {
        moved: changed.facts,
        read: (row) => marksDigest(row, entry.doc, entry.pins.read().values()),
      }
    );
    for (const other of entry.clients) {
      if (other !== client) {
        other.send(update);
      }
    }
    entry.logged += 1;
    entry.bytes.logged += update.length;
    if (owesSnapshot(entry)) {
      compactWhenQuiet(id, entry);
    }
    if (changed.keys.length > 0) {
      deps.changed?.(id, changed.keys, by);
    }
    deps.updated?.(id, by);
  };

  const load = (id: string): Loaded => {
    const known = loaded.get(id);
    if (known) {
      sleep(id, known);
      return known;
    }
    const doc = new Doc();
    const kept = deps.db.retired(id);
    const retired = kept ? { bytes: kept, read: readRetired(kept) } : null;
    // A client the replaced docs held names them: the hub's own is never one.
    clearOfRetired(doc, retired?.read ?? null);
    for (const name of MAPS) {
      doc.getMap(name);
    }
    const elements = elementsOf(doc);
    const updates = deps.db.updates(id);
    for (const update of updates) {
      applyUpdate(doc, update, "load");
    }
    // Made before honourDeletions' watch, so its entry observer hears a change first (core `honourDeletions`).
    const entries = indexEntries(doc);
    const entry: Loaded = {
      doc,
      clients: new Set(),
      logged: updates.length,
      stale: false,
      bytes: {
        first: updates[0]?.length ?? 0,
        logged: updates.reduce((sum, one) => sum + one.length, 0),
      },
      pins: keepPins(doc, entries),
      retired,
    };
    const roots = new Map<unknown, string>(
      MAPS.map((name) => [doc.getMap(name), name])
    );
    // What a transaction changed, read before its update is emitted.
    let changed: Changed = {
      facts: false,
      keys: [],
      elements: new Map(),
    };
    // The elements it added or changed, heard before its `afterTransaction`
    // (Yjs calls observers first).
    let touched = new Map<string, CanvasAuthor>();
    elements.observeDeep((events, transaction) => {
      for (const element of elementsIn(elements, events, transaction)) {
        touched.set(element.id, element.by);
      }
    });
    doc.on("afterTransaction", (transaction: Transaction) => {
      const keys = mapKeysOf(transaction, roots);
      const facts = FACT_MAPS.some((name) => keys.has(name));
      if (facts) {
        stamped += 1;
        stamps.set(id, stamped);
      }
      entry.pins.touched(keys);
      changed = {
        facts,
        // A component's tuned timing reads as the one `tuned` entry of its state (core tuned.ts `tunedEntryOf`): a change to it is that key's.
        keys: [
          ...(keys.get("state") ?? []),
          ...(keys.has(TUNED_MAP) ? [TUNED_MAP] : []),
        ],
        elements: touched,
      };
      touched = new Map();
    });
    doc.on("update", (update: Uint8Array, origin: unknown) => {
      if (origin !== "load") {
        entry.gate?.follow(update);
        keep(id, entry, update, origin, changed);
      }
    });
    // A doc written while each pin was one whole value is split into its
    // parts once, here, as the hub's own update: kept in the log like any
    // other, so every client joining reads the parts, and the next load
    // finds nothing to split. An entry stored with one file twice is written
    // again the same way, so no person's write meets a doc the gate refuses.
    let whole = 0;
    let repeated = 0;
    let tunedOut = false;
    doc.transact(() => {
      whole = splitWholePins(doc);
      repeated = dropRepeatedFiles(doc);
      tunedOut = moveTunedOut(doc);
    }, "hub");
    // Its draws, once kept in the doc, kept beside it (draws-out.ts), as a
    // change of the load's own: no update kept or told, so nothing reads
    // the artifact again for a key nobody reads, and the log, which still
    // holds them, owes its snapshot of the doc without them ({@link owesSnapshot}).
    if (drawsOut(id, doc, deps.db.draws, "load")) {
      entry.stale = true;
      console.log(
        `[artifacts] ${id}: its draws, kept in its doc, are kept beside it now`
      );
    }
    if (tunedOut) {
      console.log(
        `[artifacts] ${id}: its tuned timing, kept as a choice entry, is kept in its tuned map now`
      );
    }
    if (repeated > 0) {
      console.log(
        `[artifacts] ${id}: ${repeated} thread entries that held one file twice hold it once now`
      );
    }
    if (whole > 0) {
      console.log(
        `[artifacts] ${id}: ${whole} pin(s) written whole are kept in their parts now`
      );
    }
    // A pin deleted on any device stays deleted here: a write that reached
    // the hub before its tombstone (a page placing its pins on a stale load,
    // a delivery's stamp, an agent's reply) is undone as the tombstone lands,
    // and that undoing is kept and sent like any update.
    honourDeletions(doc, entries);
    loaded.set(id, entry);
    sleep(id, entry);
    // A log already past its size, as one kept before the log counted bytes.
    if (owesSnapshot(entry)) {
      compactWhenQuiet(id, entry);
    }
    return entry;
  };

  return {
    doc: (id) => load(id).doc,
    drop: (id) => {
      const entry = loaded.get(id);
      if (!entry) {
        return;
      }
      loaded.delete(id);
      stamps.delete(id);
      const clients = [...entry.clients];
      entry.clients.clear();
      for (const client of clients) {
        client.close();
      }
      unload(entry);
    },
    factsStamp: (id) => stamps.get(id) ?? 0,
    fork: (from, to) => {
      const whole = encodeStateAsUpdate(load(from).doc);
      const { doc } = load(to);
      doc.transact(() => applyUpdate(doc, whole), "hub");
    },
    merge: (from, to, origin) => {
      const { doc } = load(to);
      const missing = encodeStateAsUpdate(
        load(from).doc,
        encodeStateVector(doc)
      );
      doc.transact(() => applyUpdate(doc, missing), origin);
    },
    join: (id, client) => {
      const entry = load(id);
      entry.clients.add(client);
      deps.lifetime.cancel(entry.idle);
      return entry.doc;
    },
    isLoaded: (id) => loaded.has(id),
    held: () =>
      [...loaded].flatMap(([id, entry]) =>
        entry.clients.size > 0 ? [id] : []
      ),
    writing: isWriting,
    wrote: (id, client, writing) => {
      if ((client.writing ?? false) === writing) {
        return;
      }
      client.writing = writing;
      if (!(writing || isWriting(id))) {
        deps.wroteLast(id);
      }
    },
    leave: (id, client) => {
      const entry = loaded.get(id);
      if (entry?.clients.delete(client)) {
        if (client.writing && !isWriting(id)) {
          deps.wroteLast(id);
        }
        // Nobody joined writes: the gate's copy of the doc goes with them.
        if (entry.clients.size === 0) {
          letGate(entry);
        }
        sleep(id, entry);
      }
    },
    outdated: (id, sent) => {
      const { retired } = load(id);
      if (!retired) {
        return null;
      }
      const old =
        "vector" in sent
          ? namesRetired(retired.read, sent.vector)
          : updateNamesRetired(retired.read, sent.update);
      return old ? retired.bytes : null;
    },
    pins: (id) => load(id).pins.read(),
    problem: (id, update, refuses) => {
      const entry = load(id);
      // Writes made on a replaced doc: its client takes the new one (sync.ts), and keeps them by value.
      if (entry.retired && updateNamesRetired(entry.retired.read, update)) {
        return docSwapWords.copyReplaced;
      }
      entry.gate ??= createGate(entry.doc);
      const why = entry.gate.problem(update, refuses);
      if (why) {
        letGate(entry);
      }
      return why;
    },
    placers: (id) =>
      [...(loaded.get(id)?.clients ?? [])].flatMap((client) =>
        client.placer ? [client.placer] : []
      ),
    onScreen: (id) =>
      [...(loaded.get(id)?.clients ?? [])].some(
        (client) => !client.agent && client.placer?.shown === true
      ),
    screens: (id) =>
      [...(loaded.get(id)?.clients ?? [])].filter((client) => client.screen)
        .length,
    viewers: (id) => loaded.get(id)?.clients.size ?? 0,
    viewed: () =>
      [...loaded].flatMap(([id, entry]) =>
        entry.clients.size > 0 ? [id] : []
      ),
    seed: (id) => {
      const { doc } = load(id);
      return {
        state: Buffer.from(encodeStateAsUpdate(doc)).toString("base64"),
        maps: JSON.stringify(mapsOf(doc)),
      };
    },
    transact: (id, origin, change) => {
      const { doc } = load(id);
      doc.transact(() => change(doc), origin);
    },
  };
};
