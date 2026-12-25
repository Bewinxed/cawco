/**
 * The kit's Link (Component Story Format 3, live components) in a frame of
 * its own (link-frame): words that open a place, underlined only as the
 * pointer rests on them or focus reaches them.
 */
import LinkFrame from "./link-frame.svelte";

export default {
  title: "Kit/Link",
  component: LinkFrame,
};

/** A card's headline, opening its conversation. */
export const InAHeadline = { args: { role: "headline" } };

/** A link written into a question, which reads as one at rest. */
export const Written = { args: { role: "question" } };

/** A link in a line of body text. */
export const InBody = { args: { role: "body" } };
