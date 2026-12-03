/**
 * Home, shaped as "One at a time" (tsk-652), in the app's shell over the parts
 * page's fleet (home-shape-live.svelte). The live story is the person's;
 * the others are each stop of its Waiting dial, for the shaper's reading.
 */
import HomeShapeLive from "./home-shape-live.svelte";

export default {
  title: "Home shapes/One at a time",
  component: HomeShapeLive,
  args: { shape: "deck", waiting: "four", again: 0 },
};

/** The longest-waiting thing stands at my thumb, and I page through the rest. */
export const Deck = {};

/** Only the migration check's ask waits on me. */
export const DeckOneWaiting = { args: { waiting: "one" } };

/** Nothing waits on me: the fleet is just running. */
export const DeckNothingWaiting = { args: { waiting: "none" } };
