/**
 * A design's two directions in a reply as a Preview draws them today, each
 * in its well inside the Preview's frame, its name bare under it: one
 * direction of the owner's pick between this and PreviewAsPick, with an
 * option tile's room on the pick page's dials.
 */
import PreviewTuneFrame from "./PreviewTuneFrame.svelte";

export default {
  title: "Transcript/Preview of directions, today",
  component: PreviewTuneFrame,
};

/** Each design a card inside the preview's frame. */
export const Today = {
  args: {
    look: "framed",
    tilePy: 8,
    tilePx: 8,
    tileGap: 4,
    tilePictureGap: 12,
    framePad: 4,
  },
};
