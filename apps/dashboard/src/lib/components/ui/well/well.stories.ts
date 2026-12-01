/**
 * The kit's wells (Well) in a frame of their own (well-frame): every well,
 * code well, lane and bar a feature cuts, on the page and in a card.
 * Component Story Format 3, live components.
 */
import WellFrame from "./well-frame.svelte";

export default {
  title: "Kit/Well",
  component: WellFrame,
};

/** What it holds, a step in from its edge: a fault's facts. */
export const Holding = { args: { look: "well" } };

/** One line and the act at its end: a command and its Copy. */
export const Line = { args: { look: "line" } };

/** A command's output in the house code theme. */
export const Code = { args: { look: "code" } };

/** A column of cards on a board. */
export const Lane = { args: { look: "lane" } };

/** A strip of facts along a board's head. */
export const Bar = { args: { look: "bar" } };

/** A picture's ground, clipped to its corner. */
export const Picture = { args: { look: "picture" } };

/** A run of parts read as one well: the reader's turns. */
export const Run = { args: { look: "run" } };
