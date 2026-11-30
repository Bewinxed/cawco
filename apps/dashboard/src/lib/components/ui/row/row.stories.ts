/**
 * The kit's Row and RowList (Component Story Format 3): the lead grid's
 * columns owned by the list (`rows-grid`) and inherited by every row
 * (`row-cells`), each row on its first line's axis.
 */
import RowFrame from "./row-frame.svelte";

export default {
  title: "Kit/Row",
  component: RowFrame,
  args: { withBelow: false },
};

/** A machine's settings, rows of one and two lines, each on its first line. */
export const Aligned = {};

/** The first row with a note under its words. */
export const WithBelow = { args: { withBelow: true } };
