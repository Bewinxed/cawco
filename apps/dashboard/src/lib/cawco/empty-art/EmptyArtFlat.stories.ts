/**
 * The kit's EmptyState with its picture drawn flat: a dot-matrix bitmap
 * on a lifted tile, Caw's still at its foot (Component Story Format 3,
 * live components), in a frame of its own
 * (EmptyArtFrame): one direction for the owner's pin on the empty state
 * ("a properly designed empty states … with a gemini generated
 * illustration or an isomorphic illustration"), beside the isometric one.
 */
import EmptyArtFrame from "./EmptyArtFrame.svelte";

export default {
  title: "Kit/Empty state, flat pictures",
  component: EmptyArtFrame,
  args: { pictures: "flat" },
};

/** The three first empties, each filling its panel over its flat picture, and the strip's line as it is. */
export const Flat = {};
