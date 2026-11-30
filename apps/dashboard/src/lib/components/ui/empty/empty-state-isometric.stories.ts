/**
 * The kit's EmptyState with an isometric picture (Component Story Format 3,
 * live components), in a frame of its own (empty-art-frame): one direction
 * for the owner's pin on the empty state ("a properly designed empty
 * states … with a gemini generated illustration or an isomorphic
 * illustration"), beside the flat one.
 */
import EmptyArtFrame from "./empty-art-frame.svelte";

export default {
  title: "Kit/Empty state, isometric pictures",
  component: EmptyArtFrame,
  args: { pictures: "isometric" },
};

/** The three first empties, each filling its panel over an isometric picture, and the strip's line as it is. */
export const Isometric = {};
