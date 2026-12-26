import type { AwayNote } from "@cawco/core/away-note";
import { SvelteSet } from "svelte/reactivity";
import { z } from "zod";
import { PREF_VALUE_LIMIT } from "#lib/platform/prefs.js";
import { readJson, writeJson } from "#lib/platform/storage.js";
import { drawnFrom } from "./kept.svelte";

/**
 * The cards the reader has minimized on this browser, a parked question's
 * and the away note's alike: each folded to its one-line bar on the
 * composer so the transcript can be read behind it. Minimizing settles
 * nothing; an ask stays parked on the hub exactly as it was and a note
 * stands, and the bar brings the card back.
 *
 * Kept in localStorage by the card's id (an ask's own, a note's
 * {@link noteCardId}), with the server's copy (prefs.ts `KEPT`), so it
 * survives a reload and the server draws the bar and the tray row it stands
 * on from the first paint, as the page will (kept.svelte.ts `drawnFrom`);
 * never told to another device, whose reader has not put the card down.
 */
const KEY = "cawco-folded-asks";
const SHAPE = z.array(z.string());

/** Oldest folded first. */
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

/** What is folded, as this render draws it. */
const drawn = (): ReadonlySet<string> =>
  drawnFrom<ReadonlySet<string>>(KEY, minimized, served);

/**
 * The oldest folds go once the server's copy could hold no more: past its
 * size it is dropped whole (prefs.ts `asPref`), and the first paint stood up
 * every card the reader had put down. What they were folded for is long
 * answered.
 */
function fit(): void {
  for (const oldest of minimized) {
    if (
      encodeURIComponent(JSON.stringify([...minimized])).length <=
      PREF_VALUE_LIMIT
    ) {
      return;
    }
    minimized.delete(oldest);
  }
}

/** The id a note is folded under: its session's and when it was written, so a newer one comes up whole. */
export const noteCardId = ({ at, instanceId }: AwayNote): string =>
  `note:${instanceId}:${at}`;

export const minimizedCards = {
  has: (id: string): boolean => drawn().has(id),
  /** Of `ids`, the one folded last; none with none folded. */
  lastOf: (ids: readonly string[]): string | undefined =>
    [...drawn()].findLast((id) => ids.includes(id)),
  /** Folds cards `ids` to their bar, the last of them the one it is drawn for. */
  fold(...ids: readonly string[]): void {
    for (const id of ids) {
      minimized.delete(id);
      minimized.add(id);
    }
    fit();
    writeJson(KEY, [...minimized]);
  },
  /** Brings cards `ids` back up. */
  raise(...ids: readonly string[]): void {
    const stood = minimized.size;
    for (const id of ids) {
      minimized.delete(id);
    }
    if (minimized.size < stood) {
      writeJson(KEY, [...minimized]);
    }
  },
};
