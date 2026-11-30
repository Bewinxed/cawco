/**
 * Option tiles that show their answer, one of the four ways a tile's
 * picture can stand, put side by side for the owner to pick (his pin on
 * the tile's frame: "don't we have some other designs or variations?"; the
 * others are picture-tiles-{bare,bleed,glass}.stories.ts), in a frame of their own
 * (picture-tiles-frame). Component Story Format 3, live components.
 */
import PictureTilesFrame from "./picture-tiles-frame.svelte";

export default {
  title: "Kit/Picture tiles/In a well",
  component: PictureTilesFrame,
  args: { picture: "well", padding: 8, lineGap: 4, pictureGap: 8 },
};

/** Today's: the picture in a well of its own, over the words. */
export const InAWell = {};
