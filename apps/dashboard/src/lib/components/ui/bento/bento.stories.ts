/**
 * The kit's Bento (Component Story Format 3, live components) in a frame of
 * its own (bento-frame): cards of mixed heights in lanes, in their order.
 */
import BentoFrame from "./bento-frame.svelte";

export default {
  title: "Kit/Bento",
  component: BentoFrame,
};

/** Short and long cards, and one showing two pictures side by side across two lanes. */
export const MixedHeights = { args: { wide: true } };

/** Every card a lane wide. */
export const OneLaneEach = { args: { wide: false } };
