/**
 * Where a panel's empty places its figure against its words, while the
 * three directions are on the design graph for the owner's pick
 * (cawco/empty-placement). Each is one rule the kit holds for every room;
 * the pick becomes the kit's one path and this switch goes.
 *
 * - `edge`: the figure, the title, the why and the ways on one start edge,
 *   the block at its room's top-start.
 * - `beside`: the figure leads and the words stand beside it, as a
 *   section's glyph leads its words; under it in a narrow room.
 * - `measure`: the block one reading measure wide at its room's top-start,
 *   the figure centred over that measure, the words on its start edge.
 * - `today`: as it ships, its surface placing it.
 */
import { getContext, setContext } from "svelte";

export type EmptyPlacement = "today" | "edge" | "beside" | "measure";

const KEY = Symbol("empty-placement");

/** A fixture's direction for every empty under it. */
export function setEmptyPlacement(read: () => EmptyPlacement) {
  setContext(KEY, read);
}

/** The direction an empty stands under: as it ships where none is set. */
export function emptyPlacement(): () => EmptyPlacement {
  return getContext<(() => EmptyPlacement) | undefined>(KEY) ?? (() => "today");
}
