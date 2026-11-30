/**
 * Option tiles that show their answer with the words first: the name and
 * its badge in the top row, the note under it, the picture in a well at
 * the foot, as Apple's settings cards stand (the owner's pin on the glass
 * tile: "title/description above and recommended top right as a top
 * chrome"); the others are picture-tiles-{well,bare,bleed,glass}.stories.ts.
 * Component Story Format 3, live components.
 */
import PictureTilesFrame from "./picture-tiles-frame.svelte";

export default {
  title: "Kit/Picture tiles/Words on top",
  component: PictureTilesFrame,
  args: { picture: "head", padding: 8, lineGap: 4, pictureGap: 12 },
};

/** The name and its badge on top, the note under it, the picture at the foot. */
export const WordsOnTop = {};
