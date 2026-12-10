/**
 * The kit's option card (OptionCard): one frame holding the question and
 * its options, each what it shows in its own well over its bare name and
 * line (the owner's pick on the preview pick, 2026-12-01, and his pin 31:
 * "the card should be a connected card, with the title inside, and the
 * options"), in a frame of their own (option-card-frame). Component Story
 * Format 3, live components.
 */
import OptionCardFrame from "./option-card-frame.svelte";

export default {
  title: "Kit/Option card",
  component: OptionCardFrame,
};

/** Two options, each its picture over its name and line, the larger recommended. */
export const TwoPictures = {};

/** The same pick, each picture opening large from the glass over its corner. */
export const OpensLarge = { args: { opens: true } };
