/**
 * Option tiles that show their answer (Component Story Format 3, live
 * components), in a frame of their own (picture-tiles-frame): the same two
 * tiles with their picture standing each way it can, put side by side for
 * the owner to pick (his pin on the tile's frame: "don't we have some other
 * designs or variations?").
 */
import PictureTilesFrame from "./picture-tiles-frame.svelte";

export default {
  title: "Kit/Picture tiles",
  component: PictureTilesFrame,
  args: { picture: "well" },
};

/** Today's: the picture in a well of its own, over the words. */
export const InAWell = {};

/** The picture straight on the tile's ground, on the words' edge. */
export const OnTheTile = { args: { picture: "bare" } };

/** The picture across the tile's top, flush with its edges, the words below. */
export const EdgeToEdge = { args: { picture: "bleed" } };

/** The picture filling the tile, the words on glass over its foot. */
export const UnderGlass = { args: { picture: "glass" } };
