/**
 * The kit's OptionWords (Component Story Format 3, live components) in a
 * frame of its own (option-words-frame): an option's name, Recommended,
 * line, cost and builds, in option rows and under pictures.
 */
import OptionWordsFrame from "./option-words-frame.svelte";

export default {
  title: "Kit/Option words",
  component: OptionWordsFrame,
};

/** One pick among rows, each saying why it is there, what it costs and what it leads to. */
export const InRows = { args: { layout: "list" } };

/** Several picks among the same rows. */
export const SeveralInRows = { args: { layout: "list", multiple: true } };

/** Under pictures, each answer shown. */
export const UnderPictures = { args: { layout: "tiles" } };
