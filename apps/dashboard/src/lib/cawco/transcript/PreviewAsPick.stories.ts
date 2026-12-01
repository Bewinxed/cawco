/**
 * A design's two directions in a reply drawn as the Pick's own tiles, each
 * design under glass, no outer frame: one direction of the owner's pick
 * between this and PreviewToday, with an option tile's room on the pick
 * page's dials.
 */
import PreviewTuneFrame from "./PreviewTuneFrame.svelte";

export default {
  title: "Transcript/Preview of directions, as a Pick",
  component: PreviewTuneFrame,
};

/** Each design under glass in the Pick's tile, no outer frame. */
export const AsPick = {
  args: {
    look: "pick",
    tilePy: 8,
    tilePx: 8,
    tileGap: 4,
    tilePictureGap: 12,
    framePad: 4,
  },
};
