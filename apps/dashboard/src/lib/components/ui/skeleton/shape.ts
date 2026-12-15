/**
 * A skeleton's shape and the layer its box last fitted.
 *
 * The shape is the typical one its screen passes in (SkeletonOf `typical`),
 * as captured at build time: nothing of a last visit stands in for it (owner's
 * pick, design-system page d646f8d3), so the server's HTML is the same for
 * every browser and needs nothing from it.
 *
 * The layer each place's box last fitted is kept in this browser alone
 * (localStorage): its capture set and its first captured width (`set:from`,
 * SkeletonOf `keyOf`). A piece is captured at every width where its layout
 * changes, and the sheet shows the one that fits; drawn whole, the
 * transcript's turns were 42 layers in each of a grid's copies. The server
 * draws every layer, its sheet's container queries showing the one that
 * fits; a skeleton mounted once the page has hydrated builds one layer and
 * no sheet: the one its place fitted last here, else the one its piece
 * fitted last anywhere on this page (a place keyed per item, the next
 * session's), which its box's first measure corrects before its frame
 * paints.
 */

import { store, stored } from "#lib/platform/storage.js";

export type { SkeletonShape } from "./bones/draw.js";

/** A place key: letters, digits and `: . / _ -`. */
export const PLACE_KEY = /^[\w:./-]+$/u;

/** Where this browser keeps the layers its skeletons last fitted. */
const LAYERS_KEY = "cawco-skeleton-fits";

/** The most places whose layer is kept, the oldest given up first. */
// @limit measured: the app draws 74 SkeletonOf places (grep of `<SkeletonOf`, 2026-12-05), some keyed per item; 120 keeps every fixed one with room for those
const LAYERS_KEPT = 120;

const LAYER_KEY = /^\d+:\d+$/u;

const layerEntriesOf = (raw: string | null | undefined): [string, string][] => {
  if (!raw) {
    return [];
  }
  try {
    const parsed: unknown = JSON.parse(raw);
    return parsed && typeof parsed === "object"
      ? Object.entries(parsed).filter(
          (entry): entry is [string, string] =>
            PLACE_KEY.test(entry[0]) &&
            typeof entry[1] === "string" &&
            LAYER_KEY.test(entry[1])
        )
      : [];
  } catch {
    return [];
  }
};

/** The layers kept in this browser, read once as the module loads (client only). */
const fittedHere = new Map<string, string>(
  typeof document === "undefined"
    ? []
    : layerEntriesOf(stored("local", LAYERS_KEY))
);

/** The layer each piece last fitted on this page, by its name (client only). */
const fittedPiece = new Map<string, string>();

/** The layer this place last fitted in this browser, else its piece on this page (client only). */
export const fittedLayer = (place: string, piece: string): string | undefined =>
  fittedHere.get(place) ?? fittedPiece.get(piece);

/** Keeps the layer the place's box fits now, the newest last, for this browser's next mount, and its piece's for the next place's. */
export function rememberSkeletonLayer(
  place: string,
  piece: string,
  layer: string
): void {
  fittedPiece.set(piece, layer);
  if (fittedHere.get(place) === layer) {
    return;
  }
  fittedHere.delete(place);
  fittedHere.set(place, layer);
  const kept = [...fittedHere].slice(-LAYERS_KEPT);
  store("local", LAYERS_KEY, JSON.stringify(Object.fromEntries(kept)));
}
