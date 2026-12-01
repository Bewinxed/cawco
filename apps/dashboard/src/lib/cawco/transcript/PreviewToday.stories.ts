/**
 * A design's two directions in a reply as a Preview draws them today, each
 * a card inside the Preview's frame: InlineBlock.stories.ts's own story,
 * in a states file of its own so a design graph can hold it as one
 * direction (the owner's pick between this and PreviewAsPick).
 */
import meta, { DesignDirectionsPicked } from "./InlineBlock.stories";

export default { ...meta, title: "Transcript/Preview of directions, today" };

/** Each design a card inside the preview's frame. */
export const Today = DesignDirectionsPicked;
