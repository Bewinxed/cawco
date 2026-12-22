/**
 * The rows a parked decision card's drawings stand in, by what its options
 * and the card itself show (core parked.ts `ParkedCard`), read as its page
 * reads them (decisions/host Decision.svelte): by the widest live or drawn
 * piece at its real size, or by the pictures where nothing else is shown.
 * What the composer grows to hold (transcript/grown-ask `rowDrawnOf`) and
 * the card lays them out by, so both stand at one width from the first
 * paint.
 */
import { DECISION_WELLS } from "@cawco/core/decisions-library";
import {
  leavesOf,
  type OptionPiece,
  type SharedPiece,
} from "@cawco/core/option-pieces";
import type { ParkedCard } from "@cawco/core/parked";
import type { HeardWidths } from "../decisions/host/page.svelte";
import type { RowDrawn } from "../decisions/host/row-drawn";

/** What `item`'s options show here: none of an enlarged one, which its page draws. */
export const cardShows = (item: ParkedCard): Record<string, OptionPiece[]> =>
  item.pick === "enlarged" ? {} : item.shows;

/** What `item`'s options share here: none of an enlarged one's. */
export const cardShared = (item: ParkedCard): SharedPiece[] =>
  item.pick === "enlarged" ? [] : item.shared;

/** `item` shows more here than its options in words: what it shows takes the card's width. */
export const cardDraws = (item: ParkedCard): boolean =>
  cardShared(item).length > 0 ||
  leavesOf(Object.values(cardShows(item)).flat()).some(
    (one) => one.piece !== "Text" && one.piece !== "Badge"
  );

/** The row `count` of `pieces` stand in, by the sizes the hub knows and, once every drawing's well has said its own (`heard`), by those; null where they are words, or nobody knows a size yet. */
const rowOf = (
  pieces: readonly SharedPiece[],
  count: number,
  heard?: HeardWidths
): RowDrawn | null => {
  let drawings = 0;
  let known = 0;
  let pictures = 0;
  for (const one of leavesOf(pieces)) {
    if (one.piece === "Preview" && one.fills) {
      return { count: 1, of: "card", widest: 0 };
    }
    if (one.piece === "Preview" || one.piece === "Canvas") {
      drawings += 1;
      known = Math.max(known, one.size?.w ?? 0);
    } else if (one.piece === "Diagram") {
      drawings += 1;
    } else if (one.piece === "Image") {
      pictures = Math.max(pictures, one.size?.w ?? 0);
    }
  }
  if (drawings === 0) {
    return pictures > 0 ? { count, of: "pictures", widest: pictures } : null;
  }
  const said = heard?.widest() ?? 0;
  const widest =
    (heard?.count() ?? 0) >= drawings ? said : Math.max(said, known);
  return widest > 0 ? { count, of: "card", widest } : null;
};

/** The row `item`'s options stand in. */
export const cardRow = (
  item: ParkedCard,
  heard?: HeardWidths
): RowDrawn | null =>
  rowOf(Object.values(cardShows(item)).flat(), item.card.options.length, heard);

/** The row what `item`'s options share stands in: two wells side by side where there is room, as its page stands them, anything else one under another. */
export const sharedRow = (
  item: ParkedCard,
  heard?: HeardWidths
): RowDrawn | null => {
  const shared = cardShared(item);
  const pair =
    shared.length === 2 &&
    shared.every((one) => DECISION_WELLS.some((well) => well === one.piece));
  return rowOf(shared, pair ? 2 : 1, heard);
};

/** How much room `row` asks for; a row that takes the whole card asks for the most. */
const roomOf = (row: RowDrawn): number =>
  row.widest === 0 ? Number.POSITIVE_INFINITY : row.count * row.widest;

/** The wider of a card's two rows: what the composer grows to hold. */
export const widerRow = (
  options: RowDrawn | null,
  shared: RowDrawn | null
): RowDrawn | null => {
  if (!(options && shared)) {
    return options ?? shared;
  }
  return roomOf(shared) > roomOf(options) ? shared : options;
};
