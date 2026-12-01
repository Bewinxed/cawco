/**
 * The same reply's Preview in one look with the Pick, each design under
 * glass in the Pick's tile with no outer frame: InlineBlock.stories.ts's
 * own story, in a states file of its own so a design graph can hold it as
 * one direction (the owner's pick between this and PreviewToday).
 */
import meta, { DesignDirectionsAsPick } from "./InlineBlock.stories";

export default {
  ...meta,
  title: "Transcript/Preview of directions, as a Pick",
};

/** Each design under glass in the Pick's tile, no outer frame. */
export const AsPick = DesignDirectionsAsPick;
