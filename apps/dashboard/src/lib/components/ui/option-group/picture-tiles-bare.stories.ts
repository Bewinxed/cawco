/**
 * Option tiles that show their answer, one of the four ways a tile's
 * picture can stand, put side by side for the owner to pick (his pin on
 * the tile's frame: "don't we have some other designs or variations?"; the
 * others are picture-tiles-{well,bleed,glass}.stories.ts), in a frame of their own
 * (picture-tiles-frame). Component Story Format 3, live components.
 */
import PictureTilesFrame from "./picture-tiles-frame.svelte";

export default {
  title: "Kit/Picture tiles/On the tile",
  component: PictureTilesFrame,
  args: { picture: "bare", padding: 8, lineGap: 4, pictureGap: 12 },
};

/** The picture straight on the tile's ground, on the words' edge. */
export const OnTheTile = {};
