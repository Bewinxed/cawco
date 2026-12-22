/**
 * How wide the row of a design's directions is drawn: the widest of their
 * drawings, from the first paint. The hub says each one's size as it lists
 * the pick (core parked.ts `ParkedDirection.size`), so the card and the
 * composer under it open at the width they end at; once every drawing's
 * well has said its own width, that is what stands.
 */

import type { ParkedDirection } from "@cawco/core/parked";
import type { HeardWidths } from "../decisions/host/page.svelte.js";

/** A row of drawings to pick between: how many, and the widest's own width, px. */
export interface RowDrawn {
  count: number;
  widest: number;
}

/** The widest of `directions` as the hub knows them, px; 0 where it knows none. */
export const widestKnown = (directions: readonly ParkedDirection[]): number =>
  Math.max(0, ...directions.map((one) => one.size?.w ?? 0));

/** The widest of `directions`, px: as their wells said it (`heard`) once each has, else no less than the hub knows; 0 where neither says one. */
export const widestDrawn = (
  directions: readonly ParkedDirection[],
  heard: Pick<HeardWidths, "count" | "widest">
): number =>
  heard.count() >= directions.length
    ? heard.widest()
    : Math.max(heard.widest(), widestKnown(directions));
