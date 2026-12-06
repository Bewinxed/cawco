import { SvelteSet } from "svelte/reactivity";
import { z } from "zod";
import { readJson, writeJson } from "#lib/platform/storage.js";
import { drawnFrom } from "./kept.svelte";

/**
 * The parked questions the reader has minimized on this browser: the card
 * folded to its one-line bar over the composer so the transcript can be read
 * behind it. Minimizing settles nothing; the ask stays parked on the hub
 * exactly as it was, and the bar brings the card back.
 *
 * Kept in localStorage by request id, with the server's copy (prefs.ts
 * `KEPT`), so it survives a reload and the server draws the bar and the
 * tray row it stands on from the first paint, as the page will (kept.svelte.ts
 * `drawnFrom`); never told to another device, whose reader has not put the
 * question down.
 */
const KEY = "cawco-minimized-asks";
const SHAPE = z.array(z.string());

const minimized = new SvelteSet<string>(readJson(KEY, SHAPE, []));

/** The served copy, read once a render (on the server, once a request). */
const servedOf = new Map<string | null, ReadonlySet<string>>();
function served(raw: string | null): ReadonlySet<string> {
  let held = servedOf.get(raw);
  if (!held) {
    let ids: string[] = [];
    try {
      const read = SHAPE.safeParse(raw === null ? [] : JSON.parse(raw));
      ids = read.success ? read.data : [];
    } catch {
      ids = [];
    }
    held = new Set(ids);
    servedOf.clear();
    servedOf.set(raw, held);
  }
  return held;
}

export const minimizedAsks = {
  has: (requestId: string): boolean =>
    drawnFrom<ReadonlySet<string>>(KEY, minimized, served).has(requestId),
  set(requestId: string, on: boolean): void {
    if (on) {
      minimized.add(requestId);
    } else {
      minimized.delete(requestId);
    }
    writeJson(KEY, [...minimized]);
  },
};
