/**
 * The kit's Facts (Component Story Format 3, live components) in a frame of
 * its own (facts-frame): facts beside a name in the rows the product sets
 * them in, at a desk's width and a phone's.
 */
import FactsFrame from "./facts-frame.svelte";

export default {
  title: "Kit/Facts",
  component: FactsFrame,
  args: { line: "wrap", narrow: false },
};

/** Facts under a name, at a desk's width. */
export const BesideAName = {};

/** The same rows narrowed: a fact that does not fit starts the next line. */
export const Wrapped = { args: { narrow: true } };

/** Narrowed on one line: each fact gives way to an ellipsis. */
export const OneLine = { args: { narrow: true, line: "one" } };
