/**
 * The page's hold on its artifact's document (Projects spec §5.10, D23): the
 * Yjs doc the hub keeps, joined over the y-websocket protocol on the path
 * its host names in `cawco:hello` (the dashboard's preview proxy in its
 * frame, the hub's preview listener straight in the app's web view). The
 * page's picks, notes, values and fields are the doc's `state`, written here
 * within the bounds the hub keeps (`@cawco/core/choices`), and every change
 * to it, this page's, another view's or the agent's, is heard back through
 * {@link Watchers}.
 *
 * The Yjs doc itself lives in the overlay's worker (doc-worker.ts), a realm
 * of its own, so the page's realm holds no Yjs of CawCo's: a previewed app
 * keeps its one copy of Yjs, or has none. The page holds the doc's mirror
 * (mirror.ts), which the overlay reads and writes as it read the doc; the
 * worker holds the doc's socket and the person's Send, and the page's write
 * key they carry, which no script of the page's sees (core page-writes.ts).
 * The overlay reaches the worker through its witness alone (witness.ts),
 * which tells it of each press of the person's: a pick, an answer, a note
 * or a Send no press made is refused here and again there.
 *
 * A page the hub serves carries its doc in the overlay's tag
 * (`data-artifact`, `data-state` for the worker, `data-maps` for the
 * mirror), so the page is filled from it before it paints, and the socket
 * only catches up.
 *
 * The doc is kept on the device too, per artifact (y-indexeddb, in the
 * worker): what the person marks while the link is down stays through a
 * reload and goes to the hub as the socket syncs again (the hub asks for
 * what it lacks on every open, artifacts/sync.ts). A write the hub refused
 * is cleared from the device with the doc that held it, and its reason said.
 * The person's own words are written here only where the comment tools are
 * the overlay's: a page in a tab of its own ({@link artifact.comment}). In
 * the dashboard's panel the dashboard writes them, on its own link; the page
 * draws the comment it hands over at once ({@link artifact.hold}). A browser that keeps no
 * IndexedDB keeps nothing on the device. Where the page may start no worker
 * (a Content-Security-Policy that refuses one), the page keeps no doc.
 */

import {
  MADE_ARTIFACT_KINDS,
  type MadeArtifactKind,
} from "@cawco/core/artifact-kinds";
import { base64ToBytes } from "@cawco/core/base64";
import {
  type ChoiceChange,
  type ChoiceEntry,
  changedEntry,
  choiceEntryProblem,
} from "@cawco/core/choices";
import {
  type CommentTarget,
  commentOn,
  deletePin,
  goneOf,
  newId,
  type Pin,
  readPins,
  replyToPin,
  resolvePin,
  writePin,
} from "@cawco/core/comments/model";
import { pageDocName, tendDeviceDocs } from "@cawco/core/doc-link";
import type { MapDoc } from "@cawco/core/doc-maps";
import { mapsOf, PIN_MAPS } from "@cawco/core/doc-maps";
import { docMeta } from "@cawco/core/doc-meta";
import { pageWaits } from "@cawco/core/held-sends";
import type { InkGroup } from "@cawco/core/ink";
import { pageByOf } from "@cawco/core/stage";
import { stillUnsent, type UnsentDraft } from "@cawco/core/unsent-words";
import { commentWords } from "@cawco/core/words/comments";
import { pageWritesWords } from "@cawco/core/words/page-writes";
import { here } from "./boot";
import { NO_ARTIFACT, type State } from "./bridge";
import type { Act } from "./credit";
import type { DeviceCopy, FromWorker, SendOutcome } from "./doc-wire";
import { faultSaid } from "./faults";
import { Mirror } from "./mirror";
import { refusedOf } from "./refused-words";
import { NOT_PRESSED, witness } from "./witness";

/** Where an artifact's doc is synced: the listener's path, under the dashboard's preview prefix in its frame. */
const SYNC_PATH =
  /^\/(?:preview\/[^/]+\/[^/]+\/)?__cawco\/artifact\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/u;

/** This page's id among the views of its artifact: the hub names one main view to place the marks (core `DocMeta.placer`). */
const PLACER = newId();

/**
 * Whether this page is a main view of a `kind` artifact: a person's own
 * page or panel, never a copy that only shows it (an artifact embedded in a
 * decision page, a sheet's Preview, the stage's render: a canvas page's
 * `by`, core `pageByOf`).
 */
const mainView = (kind: MadeArtifactKind): boolean =>
  here.tag?.dataset.embed === undefined &&
  (kind !== "component" ||
    pageByOf(new URLSearchParams(location.search)) === "panel");

export interface ArtifactRef {
  id: string;
  kind: MadeArtifactKind;
  name: string;
}

/**
 * The doc's link to the hub, as the page's host hears it (`cawco:sync`):
 * `connecting` until its socket first fails or syncs, `synced` while the
 * hub holds what the page holds, `lost` from a failed or closed socket
 * until it syncs again; `error` says why it was lost.
 */
export interface Link {
  error: string | null;
  /**
   * Lost to silence (core doc-link.ts `watchSilence`): its socket heard
   * nothing for `SILENT_MS`, so the host says it at once, the silence its
   * grace. Kept through the closes that follow until it syncs again.
   */
  silent: boolean;
  state: "connecting" | "synced" | "lost";
}

/** How long a lost link stands before the canvas refuses the pen: the brief's 5 s. */
const LOST_REFUSES_MS = 5000;

/**
 * The origin of the overlay's own placing writes: a pin's or an ink group's
 * anchor read again, or its mark moved aside (pins.ts and ink.ts `settle`),
 * written by the draw that placed them, which has drawn them already.
 */
export const PLACED = "placed";

export interface Watchers {
  /**
   * The ink, its moved groups or its pins changed, here or elsewhere; or the
   * doc was replaced. `placed`: by this page's own placing ({@link PLACED}),
   * which its draw has drawn already, so it draws nothing again.
   */
  ink: (placed: boolean) => void;
  /** The doc's link to the hub changed. */
  link: (link: Link) => void;
  /** The person's ink or pins changed in this page: what the hub delivers, with this page's pictures of them. */
  marked: () => void;
  /** `meta` changed: a new revision, a send. */
  meta: () => void;
  /** The hub would not keep what this page wrote; the doc was joined again from the hub's. */
  refused: (reason: string) => void;
  /**
   * `state` changed at `keys` (null: all of it); `remote` when another view,
   * the agent or the hub made the change, not this page.
   */
  state: (keys: Set<string> | null, remote: boolean) => void;
  /** The doc has the hub's state for the first time since it was joined. */
  synced: () => void;
  /** What of the person's this origin kept unsent from before (core unsent-words.ts), for the dashboard to take over. */
  unsent: (drafts: UnsentDraft[]) => void;
}

const sameEntry = (a: ChoiceEntry | undefined, b: ChoiceEntry): boolean =>
  !!a &&
  a.note === b.note &&
  a.options.join("\u0000") === b.options.join("\u0000") &&
  JSON.stringify(a.value) === JSON.stringify(b.value);

/**
 * The doc as a canvas's host page follows it (`window.cawcoArtifact`): which
 * doc of the worker's it is now, and its link, so the host page keeps its
 * own Yjs replica of it (canvas-host replica.ts) and says when the canvas
 * can't reach the hub.
 */
export interface ArtifactHold {
  /** Which doc this is: it moves when the doc is replaced (another artifact's, or one the hub refused). */
  generation: number;
  /** The doc has synced with the hub since it was joined. */
  hasSynced: boolean;
  /** The doc's link to the hub now. */
  link: Link;
  ref: ArtifactRef | null;
  /**
   * Whether what is written here would not reach the hub: before the doc
   * first synced, and once a lost link has stood {@link LOST_REFUSES_MS}.
   */
  refused: boolean;
  /** What the device kept of the doc is merged in, or there is none ({@link artifact.stored}). */
  stored: boolean;
  sync: string | null;
}

/**
 * What a canvas's host page takes from the overlay: the doc's hold now and
 * every one after, and the doc itself as Yjs updates (the host page runs
 * its own Yjs, which the overlay never brings into the page): its whole
 * state, then each change, and the host page's own changes back.
 */
export interface ArtifactGlobal {
  /** The doc's mirror: its maps as the overlay reads them. */
  readonly doc: MapDoc;
  /** Doc `generation`'s whole state, then each change to it, as Yjs updates; until the returned stop. */
  replicate: (
    heard: (generation: number, update: Uint8Array) => void
  ) => () => boolean;
  /** A change the host page made to doc `generation`, as a Yjs update. */
  send: (generation: number, update: Uint8Array) => void;
  subscribe: (holder: (hold: ArtifactHold) => void) => () => boolean;
}

/** The doc's worker has started here; false before, and where the page may start none. */
let running = false;
const tell = witness.say;

/** The worker's answers to the page's asks, by ask: its sealed writes (`writes`), a Send's outcome (`sent`). */
const writesAsked = new Map<number, (writes: string) => void>();
const sendsAsked = new Map<number, (outcome: SendOutcome) => void>();
let lastAsk = 0;
/** What the doc holds that the hub isn't known to (the page's writes, the device's copy's), as the worker seals it for a Send. */
const unheardWrites = (): Promise<string> =>
  new Promise((resolve) => {
    lastAsk += 1;
    writesAsked.set(lastAsk, resolve);
    tell({ type: "writes", id: lastAsk });
  });

const mirror = new Mirror((ops, seq) => tell({ type: "write", ops, seq }));
let watchers: Partial<Watchers> = {};
/**
 * What the device kept of the doc is merged in, or there is none to wait
 * for (no IndexedDB here, or it wouldn't open): until then the doc is the
 * hub's embedded copy alone, which may hold a pin the device deleted. False
 * until the artifact is joined: the device's copy is opened then.
 */
let stored = false;
/** The device gave the doc marks back (a reload while they hadn't reached the hub): their pictures are drawn once it syncs. */
let restored = false;
/** The artifact the page's doc is: told by the host, or embedded by the hub before that. */
let joined: ArtifactRef | null = null;
let seeded: string | null = null;
/** The kind the hub embedded with the doc, before the host names it. */
let seededKind: ArtifactRef["kind"] | null = null;
let syncPath: string | null = null;
const holders = new Set<(hold: ArtifactHold) => void>();
const replicas = new Set<(generation: number, update: Uint8Array) => void>();
let link: Link = { state: "connecting", error: null, silent: false };
/** The doc has synced with the hub since it was joined. */
let everSynced = false;
/** A lost link has stood {@link LOST_REFUSES_MS}. */
let lostLong = false;
let lostTimer: ReturnType<typeof setTimeout> | undefined;
const hold = (): ArtifactHold => ({
  generation: mirror.generation,
  hasSynced: everSynced,
  link,
  refused: !everSynced || lostLong,
  ref: joined,
  stored,
  sync: syncPath,
});
const handed = () => {
  for (const holder of holders) {
    holder(hold());
  }
};

/**
 * The link moved: the holders and the host hear it; a lost one refuses once
 * it has stood {@link LOST_REFUSES_MS}. A link lost to silence stays silent
 * through the closes after it, until it is no longer lost.
 */
const linked = (said: Omit<Link, "silent"> & { silent?: boolean }) => {
  const next: Link = {
    ...said,
    silent:
      said.state === "lost" &&
      (said.silent === true || (link.state === "lost" && link.silent)),
  };
  if (next.state === "synced") {
    everSynced = true;
  }
  if (next.state !== "lost") {
    clearTimeout(lostTimer);
    lostTimer = undefined;
    lostLong = false;
  } else if (lostTimer === undefined && !lostLong) {
    lostTimer = setTimeout(() => {
      lostTimer = undefined;
      lostLong = true;
      handed();
    }, LOST_REFUSES_MS);
  }
  if (
    next.state === link.state &&
    next.error === link.error &&
    next.silent === link.silent
  ) {
    return;
  }
  link = next;
  watchers.link?.(link);
  handed();
};

/**
 * The one global a canvas's host page takes the doc from: `subscribe` calls
 * back at once and again whenever the doc is replaced or joined, and
 * `replicate` hands it the doc as Yjs updates, so the page binds its own
 * Yjs doc to the one the overlay syncs and never opens a socket of its own.
 * `doc` is the mirror, what a probe reads the doc's maps from.
 */
const artifactGlobal: ArtifactGlobal = Object.freeze({
  get doc() {
    return mirror;
  },
  replicate: (replica: (generation: number, update: Uint8Array) => void) => {
    replicas.add(replica);
    tell({ type: "replicate" });
    return () => replicas.delete(replica);
  },
  send: (generation: number, update: Uint8Array) =>
    tell({ type: "replica-update", generation, update }),
  subscribe: (holder: (hold: ArtifactHold) => void) => {
    holders.add(holder);
    holder(hold());
    return () => holders.delete(holder);
  },
});
Object.defineProperty(window, "cawcoArtifact", { value: artifactGlobal });
/** "none": the host said this page has no artifact, so nothing is kept. "shown": another page only shows this one, and it keeps nothing ({@link artifact.show}). */
let status: "waiting" | "joined" | "none" | "shown" = "waiting";
let synced = false;
let whenSynced: () => void = () => undefined;
let syncedOnce = new Promise<void>((resolve) => {
  whenSynced = resolve;
});

// The mirror's own watchers: what the overlay hears of the doc.
mirror.getMap("state").observe((event) => {
  watchers.state?.(new Set([...event.keysChanged]), !event.transaction.local);
});
docMeta(mirror).observe(() => watchers.meta?.());
for (const name of ["ink", "moved", ...PIN_MAPS]) {
  mirror.getMap(name).observe((event) => {
    watchers.ink?.(
      event.transaction.local && event.transaction.origin === PLACED
    );
    if (name !== "moved" && event.transaction.local) {
      watchers.marked?.();
    }
    if (name !== "moved" && event.transaction.origin === "kept") {
      restored = true;
    }
  });
}

/** The comments the panel holds that this page draws before the hub brings them, by id, each with the ink handed with it. */
const handedPins = new Map<string, string | null>();

/** `pin`'s parts, and the ink it stands on where that came with it, in the mirror alone, as if the hub had brought them; or, `null`, taken out of it. */
const mirrorPin = (id: string, pin: Pin | null, ink?: InkGroup) => {
  const parts = new Mirror(() => undefined);
  if (pin) {
    writePin(parts, pin);
  }
  const { looks: _looks, ...set } = mapsOf(parts);
  mirror.heard({
    type: "changes",
    generation: mirror.generation,
    origin: "remote",
    seq: Number.POSITIVE_INFINITY,
    set: ink ? { ...set, ink: { [ink.id]: ink } } : set,
    deleted: pin
      ? {}
      : Object.fromEntries(
          PIN_MAPS.map((name) => [
            name,
            [...mirror.getMap(name).keys()].filter(
              (key) => key === id || key.startsWith(`${id}:`)
            ),
          ])
        ),
  });
};
/** Comment `id`, drawn so, taken off the page with the ink that came with it. */
const letGoHanded = (id: string) => {
  const ink = handedPins.get(id);
  if (ink === undefined) {
    return;
  }
  handedPins.delete(id);
  mirrorPin(id, null);
  if (ink !== null) {
    mirror.heard({
      type: "changes",
      generation: mirror.generation,
      origin: "remote",
      seq: Number.POSITIVE_INFINITY,
      set: {},
      deleted: { ink: [ink] },
    });
  }
};
// One deleted before the hub brought it here is only the mirror's to let go of.
mirror.getMap("gone").observe(({ keysChanged }) => {
  for (const id of keysChanged) {
    letGoHanded(id);
  }
});

/** The doc started again as `generation`: the mirror emptied, nothing of the hub's held until it syncs. */
const restart = (generation: number) => {
  mirror.reset(generation);
  handedPins.clear();
  stored = false;
  restored = false;
  synced = false;
  everSynced = false;
  linked({ state: "connecting", error: null });
  syncedOnce = new Promise<void>((resolve) => {
    whenSynced = resolve;
  });
  watchers.state?.(null, true);
  watchers.ink?.(false);
  handed();
};

/**
 * One write of the person's words by the overlay's own tools, as `act`: a
 * sentence when it wasn't kept, as the witness saw the person do no such
 * thing, or the hub would keep none from this page.
 */
const persons = <T>(act: Act, write: () => T): T | string => {
  if (!witness.vouches()) {
    return commentWords.notFromHere;
  }
  return witness.did(act) ? write() : pageWritesWords.unkeyedWords;
};

/** What the worker says. */
const heard = (message: FromWorker) => {
  switch (message.type) {
    case "changes": {
      // Brought by the hub, a comment is the doc's, and no longer the panel's to let go of.
      const { pins: brought = {} } = message.set;
      for (const id of Object.keys(brought)) {
        handedPins.delete(id);
      }
      mirror.heard(message);
      return;
    }
    case "connecting":
      linked({
        state: link.state === "lost" ? "lost" : "connecting",
        error: link.error,
      });
      return;
    case "lost":
      linked({ state: "lost", error: message.error, silent: message.silent });
      return;
    case "synced":
      linked({ state: "synced", error: null });
      if (!synced) {
        synced = true;
        whenSynced();
        watchers.synced?.();
      }
      // Marks the device gave back are on the hub now: their pictures go for the delivery that carries them.
      if (restored) {
        restored = false;
        watchers.marked?.();
      }
      return;
    case "stored":
      stored = true;
      watchers.ink?.(false);
      handed();
      return;
    case "refused":
      // What this page wrote the hub would not keep: the worker starts
      // again from the hub's.
      restart(message.generation);
      watchers.refused?.(message.reason);
      return;
    case "replaced":
      restart(message.generation);
      return;
    case "unsent":
      watchers.unsent?.([
        ...message.drafts,
        ...stillUnsent(
          refusedOf(joined?.id ?? "", mirror),
          readPins(mirror),
          goneOf(mirror)
        ),
      ]);
      return;
    case "unkept":
      // A script of the page's wrote past the overlay: told to the page, and to its agent with the page's other faults.
      console.error(`[cawco] ${message.reason}`);
      faultSaid(message.reason);
      return;
    case "writes":
      writesAsked.get(message.id)?.(message.writes);
      writesAsked.delete(message.id);
      return;
    case "sent":
      sendsAsked.get(message.id)?.(message.outcome);
      sendsAsked.delete(message.id);
      return;
    case "replica":
      for (const replica of replicas) {
        replica(message.generation, message.update);
      }
      return;
    default:
      return;
  }
};

/**
 * The doc's worker, started once the page has a doc to keep (witness.ts
 * starts it, a page served a write key as the overlay loads), and heard
 * from then on. False where the page's policy refuses a worker: the page
 * keeps no doc.
 */
const started = (): boolean => {
  if (running) {
    return true;
  }
  if (!witness.worker()) {
    return false;
  }
  running = true;
  witness.hear(heard);
  const shown = () =>
    tell({ type: "shown", visible: document.visibilityState === "visible" });
  document.addEventListener("visibilitychange", shown);
  shown();
  // A replica that asked before the page had a doc to keep.
  if (replicas.size > 0) {
    tell({ type: "replicate" });
  }
  return true;
};

/**
 * Where the joined doc is kept on the device: its database's name, the
 * device's copies of artifacts no one has opened lately let go (core
 * `tendDeviceDocs`); none where the browser keeps no IndexedDB (a
 * sandboxed frame, storage refused).
 */
const deviceCopy = (id: string): DeviceCopy => {
  try {
    if (!globalThis.indexedDB) {
      return null;
    }
  } catch {
    return null;
  }
  tendDeviceDocs(id);
  return pageDocName(id);
};

/** The mirror filled from the hub's embedded maps, as the worker's doc will hold them once seeded. */
const fill = (maps: string) => {
  let parsed: unknown;
  try {
    parsed = JSON.parse(maps);
  } catch {
    return;
  }
  if (!parsed || typeof parsed !== "object") {
    return;
  }
  mirror.heard({
    type: "changes",
    generation: mirror.generation,
    origin: "seed",
    seq: 0,
    set: parsed as Record<string, Record<string, unknown>>,
    deleted: {},
  });
};

export const artifact = {
  /** Who hears the doc from now on: a page the person only looks at hears less of it than one they comment on. */
  watch: (next: Partial<Watchers>) => {
    watchers = next;
  },

  /**
   * The doc the hub embedded in the page's overlay tag, for `id`: its Yjs
   * update for the worker, and its maps for the mirror, so the page is
   * filled before it paints; and its kind (a page's, unless it says canvas).
   */
  seed: (
    id: string,
    state: string,
    kind: string | undefined,
    maps: string | undefined
  ) => {
    const update = base64ToBytes(state);
    if (!(update && started())) {
      return;
    }
    tell({ type: "seed", update });
    if (maps) {
      fill(maps);
    }
    seeded = id;
    seededKind = kind === "canvas" ? "canvas" : "page";
    handed();
  },

  /**
   * The host's word on which artifact this page is (`cawco:hello`): the doc
   * joins it, once. Null when the host named none or named it wrongly, or
   * the page may keep no doc, and the page runs without state.
   */
  join: (artifactValue: unknown, sync: unknown): ArtifactRef | null => {
    const raw = artifactValue as Partial<ArtifactRef> | null | undefined;
    const path = typeof sync === "string" ? sync.match(SYNC_PATH) : null;
    const kind = MADE_ARTIFACT_KINDS.find((one) => one === raw?.kind);
    if (!(
      raw &&
      typeof raw.id === "string" &&
      typeof raw.name === "string" &&
      kind &&
      path?.[1] === raw.id &&
      started()
    )) {
      if (status === "waiting") {
        status = "none";
      }
      return status === "joined" ? joined : null;
    }
    if (joined?.id === raw.id) {
      return joined;
    }
    if (joined || (seeded && seeded !== raw.id)) {
      const next = mirror.generation + 1;
      tell({ type: "replace", generation: next });
      restart(next);
    }
    joined = { id: raw.id, kind, name: raw.name };
    syncPath = sync as string;
    status = "joined";
    stored = false;
    const at = syncPath.lastIndexOf("/");
    const scheme = location.protocol === "https:" ? "wss" : "ws";
    tell({
      type: "join",
      url: `${scheme}://${location.host}${syncPath.slice(0, at)}`,
      room: syncPath.slice(at + 1),
      // A canvas's page is a screen: it converts the agent's writes. One
      // embedded in a decision page only shows it.
      params: {
        ...(joined.kind === "canvas" && here.tag?.dataset.embed === undefined
          ? { screen: "1" }
          : {}),
        // A main view stands for placing the marks; the hub names one (core `DocMeta.placer`).
        ...(mainView(joined.kind) ? { placer: PLACER } : {}),
      },
      device: deviceCopy(joined.id),
    });
    handed();
    return joined;
  },

  /** The host's Try again (`cawco:reconnect`): the socket closed and opened again now, not at its backoff's next turn. */
  reconnect: () => tell({ type: "reconnect" }),

  /** The kind of artifact this page is, once known. */
  kind: (): ArtifactRef["kind"] | null => joined?.kind ?? seededKind,

  /** The artifact this page is, by id, once known. */
  id: (): string | null => joined?.id ?? seeded,

  /** The doc as it is now, its mirror: the ink (ink.ts) reads and writes its `ink`, `moved` and `pins`. */
  doc: (): MapDoc => mirror,

  /** The person's comment on `target`, sent in the overlay's own tools: its pin, or why it wasn't kept. */
  comment: (target: CommentTarget, text: string): Pin | string =>
    persons({ kind: "comment", text }, () =>
      commentOn(mirror, target, { text })
    ),
  /** The person's words in pin `pin`'s thread, sent in the overlay's own tools; why they weren't kept, or null. */
  reply: (pin: string, text: string): string | null =>
    persons({ kind: "reply", pin, text }, () =>
      replyToPin(mirror, pin, { text })
    ),
  /** The person resolved pin `pin`, or reopened it, in the overlay's own tools; why it wasn't kept, or null. */
  resolve: (pin: string, resolved: boolean): string | null =>
    persons({ kind: "resolve", pin, resolved }, () =>
      resolvePin(mirror, pin, resolved)
    ),
  /** The person deleted pin `pin` in the overlay's own tools; why it wasn't, or null. */
  remove: (pin: string): string | null =>
    persons({ kind: "delete", pin }, () => deletePin(mirror, pin)),

  /** A comment the panel wrote on its own link, or holds unsent, drawn here before the hub brings it, and where that link is down; `ink`, what it stands on where the doc lacks it. */
  hold: (pin: Pin, ink?: InkGroup): void => {
    if (!(mirror.getMap("pins").has(pin.id) || goneOf(mirror).has(pin.id))) {
      const lent = ink && !mirror.getMap("ink").has(ink.id) ? ink : undefined;
      handedPins.set(pin.id, lent?.id ?? null);
      mirrorPin(pin.id, pin, lent);
    }
  },
  /** Whether comment `id` stands here by the panel's hand alone ({@link artifact.hold}). */
  handed: (id: string): boolean => handedPins.has(id),
  /** Comment `id`, held so, not kept after all: taken off the page. */
  letGo: letGoHanded,

  /**
   * Whether this page is the one view that writes where the marks stand
   * (core `DocMeta.placer`): a pin or an ink group found again, one moved
   * aside. Every other view of the artifact only shows them.
   */
  places: (): boolean =>
    joined !== null &&
    mainView(joined.kind) &&
    docMeta(mirror).get("placer") === PLACER,

  /** Whether there is a doc to keep ink in: the host named the artifact, or the hub embedded it. */
  keeps: () => status === "joined" || seeded !== null,

  /** The doc's link to the hub now. */
  link: (): Link => link,

  /** Whether the doc holds the hub's state: embedded, or synced. */
  known: () => synced || seeded !== null,

  /**
   * Whether what the device kept of the doc is merged in, or there is none:
   * a write the page makes of its own accord (placing its pins again) waits
   * for it, so the hub's embedded copy alone never writes over a deletion
   * the device holds.
   */
  stored: () => stored,

  /** Resolves once the doc holds the hub's state; ask only when it {@link artifact.keeps}. */
  whenKnown: (): Promise<void> =>
    synced || seeded !== null ? Promise.resolve() : syncedOnce,

  state: (): State => mirror.getMap("state").toJSON() as State,

  meta: () => {
    const meta = docMeta(mirror);
    return {
      pageHash: meta.get("pageHash") ?? null,
      /** The last piece a decision page shows that moved to another version, and that version (hub artifacts service `versionMoved`); null before. */
      mediaAt: meta.get("mediaAt") ?? null,
      /** A folder preview's files' key (hub artifacts service `folderStamped`); null before. */
      folderKey: meta.get("folderKey") ?? null,
      revision: meta.get("revision") ?? null,
      /** When the session last changed it, a revision or a new ask; null before. */
      revisedAt: meta.get("revisedAt") ?? null,
      /** Its name, as the hub stamps it (artifacts service `stampMeta`); null before. */
      name: meta.get("name") ?? null,
      /** When the person last pressed Send, as the hub stamped it (artifacts service `send`); null before. */
      sentAt: meta.get("sentAt") ?? null,
      /** What that Send waits for on the project, no session having it yet (core held-sends.ts); null once one has. */
      waits: pageWaits({
        revisedAt: meta.get("revisedAt"),
        sentAt: meta.get("sentAt"),
        sentWaited: meta.get("sentWaited"),
        waits: meta.get("waits"),
      }),
      /** What the person calls the session that made it, as the hub names it (server.ts `stampSession`); null before. */
      session: meta.get("session") ?? null,
    };
  },

  /**
   * Writes one change into `state`; a sentence when it breaks the bounds the
   * hub keeps, or when no press of the person's on its control lets it
   * (witness.ts, credit.ts), and nothing is written. The worker asks the
   * same of every write it keeps.
   */
  write: (change: ChoiceChange): string | null => {
    if (status === "none") {
      return NO_ARTIFACT;
    }
    if (status === "shown") {
      return pageWritesWords.onlyShown;
    }
    const state = mirror.getMap<ChoiceEntry>("state");
    const before = state.get(change.choice);
    const entry = changedEntry(before, change, new Date().toISOString());
    const problem = choiceEntryProblem(change.choice, entry);
    if (problem) {
      return problem;
    }
    if (!(
      sameEntry(before, entry) || witness.lets(change.choice, before, entry)
    )) {
      return NOT_PRESSED;
    }
    if (!sameEntry(before, entry)) {
      state.set(change.choice, entry);
    }
    return null;
  },

  /**
   * What the doc holds that the hub isn't known to: the person's picks and
   * marks made here, and those the device's copy gave back, as one base64
   * Yjs update (core `SendBody.writes`), for a Send to carry, the page's
   * own or one its host makes (`cawco:writes`); null when this page joined
   * no doc.
   */
  writes: async (): Promise<string | null> =>
    syncPath ? await unheardWrites() : null,

  /**
   * A Send asked of the worker, which posts it with the page's write key and
   * what the doc holds that the hub isn't known to ({@link artifact.writes}):
   * what became of it (page-hub.ts `sendState`).
   */
  sending: (text: string, control: string | null): Promise<SendOutcome> =>
    new Promise((resolve) => {
      lastAsk += 1;
      sendsAsked.set(lastAsk, resolve);
      tell({ type: "send", id: lastAsk, text, control });
    }),

  /** Where the hub takes what this page asks beside the doc's socket; null where this page joined no doc. */
  hubPath: (): string | null => syncPath,

  /**
   * The doc the hub embedded in the overlay's tag of page `id`, only shown
   * (framed.ts): its maps fill the mirror, and no worker holds it, so it
   * joins nothing and nothing is written to it.
   */
  show: (id: string, maps: string) => {
    fill(maps);
    seeded = id;
    seededKind = "page";
    status = "shown";
    handed();
  },
};
