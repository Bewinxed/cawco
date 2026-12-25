/**
 * How wide the row of a design's directions is drawn: the widest of their
 * drawings, from the first paint. The hub says each one's size as it lists
 * the pick (core parked.ts `ParkedDirection.size`), so the card and the
 * composer under it open at the width they end at; once every drawing's
 * well has said its own width, that is what stands.
 */

import type { ParkedDirection } from "@cawco/core/parked";
import type { HeardWidths } from "../decisions/host/page.svelte.js";

/** What of `directions` a pick draws: each of them; the first alone where they are the answers of one live story, which is drawn once. */
export const directionsDrawn = (
  directions: readonly ParkedDirection[]
): readonly ParkedDirection[] => {
  const [first] = directions;
  return first?.answer === undefined ? directions : [first];
};

/** The widest of `directions` as the hub knows them, px; 0 where it knows none. */
export const widestKnown = (directions: readonly ParkedDirection[]): number =>
  Math.max(0, ...directions.map((one) => one.size?.w ?? 0));

/** The widest of `directions`, px: as their wells said it (`heard`) once each has, else no less than the hub knows; 0 where neither says one. */
export const widestDrawn = (
  directions: readonly ParkedDirection[],
  heard: Pick<HeardWidths, "count" | "widest">
): number =>
  heard.count() >= directionsDrawn(directions).length
    ? heard.widest()
    : Math.max(heard.widest(), widestKnown(directions));
