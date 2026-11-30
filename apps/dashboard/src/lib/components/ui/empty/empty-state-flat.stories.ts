/**
 * The kit's EmptyState with a picture drawn front on in flat tones
 * (Component Story Format 3, live components), in a frame of its own
 * (empty-art-frame): one direction for the owner's pin on the empty state
 * ("a properly designed empty states … with a gemini generated
 * illustration or an isomorphic illustration"), beside the isometric one.
 */
import EmptyArtFrame from "./empty-art-frame.svelte";

export default {
  title: "Kit/Empty state, flat pictures",
  component: EmptyArtFrame,
  args: { pictures: "flat" },
};

/** The three first empties, each filling its panel over a flat picture, and the strip's line as it is. */
export const Flat = {};
