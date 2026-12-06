/**
 * Home, shaped as "One at a time" (tsk-652), in the app's shell over the parts
 * page's fleet (home-shape-live.svelte).
 */
import HomeShapeLive from "./home-shape-live.svelte";

export default {
  title: "Home shapes/One at a time",
  component: HomeShapeLive,
  args: { shape: "deck", waiting: "all", again: 0 },
};

/** The longest-waiting thing stands at my thumb, and I page through the rest. */
export const Deck = {};
