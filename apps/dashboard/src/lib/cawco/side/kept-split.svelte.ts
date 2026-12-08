/**
 * Each split's kept width beside its page and whether it stands expanded
 * (Split `keep`): one localStorage document, its source, of every split's
 * entry, the most recently moved last and as many as fit a cookie, whose
 * every write sends its copy to the server (prefs.ts `KEPT`). While the first
 * paint holds, a split reads the server's copy (kept.svelte.ts `drawnFrom`),
 * so the server draws it at its kept width and the hydrated page keeps it
 * there: read from localStorage alone, the server drew every split at its
 * default and the page moved to the kept width once it ran.
 */
import { z } from "zod";
import { keepPrefs, newestThatFit } from "#lib/platform/prefs.js";
import { parseJson, store, stored } from "#lib/platform/storage.js";
import { drawnFrom } from "../kept.svelte";

const SPLIT_WIDTHS_KEY = "cawco-split-widths";

/** A split's kept state: the surface's share of the width, in percent, and whether it has the whole split. */
const KeptSplitShape = z.object({
  share: z.number().positive().max(100),
  expanded: z.literal(true).optional(),
});
export type KeptSplit = z.output<typeof KeptSplitShape>;

const KeptSplitsShape = z.record(z.string(), KeptSplitShape);

const keptOf = (raw: string | null): Record<string, KeptSplit> =>
  parseJson(raw, KeptSplitsShape, {});

/** Split `key`'s kept state, as the first paint draws it while it holds, then as this browser keeps it; null for none. */
export function keptSplit(key: string): KeptSplit | null {
  const own = keptOf(stored("local", SPLIT_WIDTHS_KEY));
  return drawnFrom(SPLIT_WIDTHS_KEY, own, keptOf)[key] ?? null;
}

/** Keeps split `key`'s state, as its newest entry, for this browser and the server's next render. */
export function keepSplit(key: string, kept: KeptSplit): void {
  const all = new Map(
    Object.entries(keptOf(stored("local", SPLIT_WIDTHS_KEY)))
  );
  all.delete(key);
  all.set(key, kept);
  const fit = newestThatFit([...all]);
  store("local", SPLIT_WIDTHS_KEY, fit);
  keepPrefs({ "cawco-split-widths": fit });
}
