/**
 * The canvas's own Yjs doc: a replica of the artifact's doc, which the
 * overlay keeps in its worker and never brings into the page's realm
 * (preview overlay/artifact.ts). This page's bundle carries its one copy of
 * Yjs; the doc's whole state and every change come from the overlay as
 * updates (`window.cawcoArtifact.replicate`), and each change Excalidraw's
 * binding makes here goes back the same way (`send`), so the doc it binds
 * is the doc the overlay syncs with the hub.
 *
 * The page the hub serves carries the doc in the overlay's tag
 * (`data-state`), so the replica opens on it before the first look
 * (host.tsx `firstLook`), as the overlay's own doc did; the overlay's
 * whole state, merged in after, adds what came since.
 */

import {
  carryOver,
  clearOfRetired,
  heldDoc,
  readRetired,
  retire,
  type Taken,
} from "@cawco/core/doc-swap";
import type {
  ArtifactGlobal,
  ArtifactHold,
} from "@cawco/preview/overlay/artifact";
import { applyUpdate, type Doc } from "yjs";

/** The doc as the canvas binds it: the overlay's hold, with this page's replica of the doc. */
export interface CanvasHold extends ArtifactHold {
  doc: Doc;
}

/** The origin of what the overlay hands the replica: never sent back. */
const OVERLAY = Symbol("overlay");
/** The origin of what this page wrote on a replaced doc, written onto the next. */
const CARRIED = Symbol("carried");

declare global {
  interface Window {
    /** The overlay's link to the artifact's doc, put on the page before this module runs (preview overlay/artifact.ts). */
    readonly cawcoArtifact: ArtifactGlobal;
  }
}

const shared = window.cawcoArtifact;

let doc = heldDoc();
let generation = 0;
let last: ArtifactHold | null = null;
const holders = new Set<(hold: CanvasHold) => void>();

/** Each change made here to doc `at`, to the overlay. */
const sendOf = (at: number) => (update: Uint8Array, origin: unknown) => {
  if (origin !== OVERLAY) {
    shared.send(at, update);
  }
};
doc.on("update", sendOf(generation));

// The hub's copy embedded in the overlay's tag: the replica opens on it.
const embedded = document.querySelector<HTMLScriptElement>(
  "script[data-artifact][data-state]"
)?.dataset.state;
if (embedded) {
  try {
    applyUpdate(
      doc,
      Uint8Array.from(atob(embedded), (char) => char.charCodeAt(0)),
      OVERLAY
    );
  } catch {
    // Not a Yjs update: the overlay's whole state brings the doc instead.
  }
}

const hand = () => {
  if (!last) {
    return;
  }
  const now: CanvasHold = { ...last, generation, doc };
  for (const holder of holders) {
    holder(now);
  }
};

/** The replica for doc `at`: a fresh one once the overlay's doc is replaced. */
const docFor = (at: number): boolean => {
  if (at <= generation) {
    return false;
  }
  doc.destroy();
  doc = heldDoc();
  generation = at;
  doc.on("update", sendOf(at));
  return true;
};

/**
 * What this page wrote on the replaced doc `stale` past `taken`, all the
 * overlay had of it, written onto the one that took its place: before
 * anything binds that one, so it is written once, and again for what the
 * binding still on `stale` writes until it is made anew (scene.ts).
 */
const carryFrom = (stale: Doc, taken: Taken) => {
  let record = readRetired(taken.record);
  clearOfRetired(doc, record);
  // What the overlay and this page carried is the person's own to erase.
  const carriers = [taken.by, doc.clientID];
  const carry = () => {
    carryOver(stale, doc, { ...record, carriers }, CARRIED);
    record = readRetired(retire(stale, record.founder, null));
  };
  carry();
  stale.on("update", carry);
};

shared.replicate((at, update, taken) => {
  if (at < generation) {
    return;
  }
  const stale = doc;
  const fresh = docFor(at);
  applyUpdate(doc, update, OVERLAY);
  if (!fresh) {
    return;
  }
  if (taken) {
    carryFrom(stale, taken);
  }
  hand();
});
shared.subscribe((hold) => {
  last = hold;
  docFor(hold.generation);
  hand();
});

// What a probe reads the canvas's doc from: this page's replica now.
Object.defineProperty(window, "cawcoCanvasDoc", { get: () => doc });

/** Calls back with the canvas's hold now and on every change of it: the overlay's link, or a new replica. */
export function subscribeHold(holder: (hold: CanvasHold) => void): void {
  holders.add(holder);
  hand();
}
