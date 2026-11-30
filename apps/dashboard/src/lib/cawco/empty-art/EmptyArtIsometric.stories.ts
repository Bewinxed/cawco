/**
 * The kit's EmptyState with its picture drawn isometric: a dot-matrix
 * bitmap on a slab standing on a floor of unlit dots, Caw's still beside
 * it (Component Story Format 3, live components), in a frame of its own (EmptyArtFrame): one direction
 * for the owner's pin on the empty state ("a properly designed empty
 * states … with a gemini generated illustration or an isomorphic
 * illustration"), beside the flat one.
 */
import EmptyArtFrame from "./EmptyArtFrame.svelte";

export default {
  title: "Kit/Empty state, isometric pictures",
  component: EmptyArtFrame,
  args: { pictures: "isometric" },
};

/** The three first empties, each filling its panel over an isometric picture, and the strip's line as it is. */
export const Isometric = {};
