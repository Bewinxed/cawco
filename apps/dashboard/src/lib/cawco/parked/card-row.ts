/**
 * The row a parked decision card's options stand in, by what they show
 * (core parked.ts `ParkedCard.shows`), read as its page reads it
 * (decisions/host Decision.svelte): by the widest live or drawn piece at its
 * real size, or by the pictures where an option shows nothing else. What
 * the composer grows to hold (transcript/grown-ask `rowDrawnOf`) and the
 * card lays its options out by, so both stand at one width from the first
 * paint.
 */
import { leavesOf, type OptionPiece } from "@cawco/core/option-pieces";
import type { ParkedCard } from "@cawco/core/parked";
import type { HeardWidths } from "../decisions/host/page.svelte";
import type { RowDrawn } from "../decisions/host/row-drawn";

/** What `item`'s options show here: none of an enlarged one, which its page draws. */
export const cardShows = (item: ParkedCard): Record<string, OptionPiece[]> =>
  item.pick === "enlarged" ? {} : item.shows;

/** Every piece `item`'s options show here, those in a Row or a Column among them. */
const cardLeaves = (item: ParkedCard) =>
  Object.values(cardShows(item)).flatMap(leavesOf);

/** An option of `item` shows more than words here. */
export const cardDraws = (item: ParkedCard): boolean =>
  cardLeaves(item).some((one) => one.piece !== "Text" && one.piece !== "Badge");

/** The row, by the sizes the hub knows and, once every drawing's well has said its own (`heard`), by those; null where the options show words, or nobody knows a size yet. */
export const cardRow = (
  item: ParkedCard,
  heard?: HeardWidths
): RowDrawn | null => {
  const count = item.card.options.length;
  let drawings = 0;
  let known = 0;
  let pictures = 0;
  for (const one of cardLeaves(item)) {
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
