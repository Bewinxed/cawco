/**
 * Option tiles that show their answer, one of the four ways a tile's
 * picture can stand, put side by side for the owner to pick (his pin on
 * the tile's frame: "don't we have some other designs or variations?"; the
 * others are picture-tiles-{well,bare,glass}.stories.ts), in a frame of their own
 * (picture-tiles-frame). Component Story Format 3, live components.
 */
import PictureTilesFrame from "./picture-tiles-frame.svelte";

export default {
  title: "Kit/Picture tiles/Edge to edge",
  component: PictureTilesFrame,
  args: { picture: "bleed", padding: 8, lineGap: 4, pictureGap: 8 },
};

/** The picture across the tile's top, flush with its edges, the words below. */
export const EdgeToEdge = {};
