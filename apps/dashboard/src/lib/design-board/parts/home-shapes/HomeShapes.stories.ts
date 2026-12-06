/**
 * Home's three shapes (tsk-652), in the app's shell over the parts page's
 * fleet (home-shape-live.svelte). One live story; each shape is a direction
 * of its graph, the value it sets on `shape`: `board` (every category
 * side by side on a desk, stacked on a phone) and `tabs` (the categories
 * as one segmented control, each opening in place). Each stop of the Waiting dial is
 * drawn for the shaper's reading in HomeShapesStates.stories.ts.
 */
import HomeShapeLive from "./home-shape-live.svelte";

export default {
  title: "Home shapes",
  component: HomeShapeLive,
  args: { shape: "board", waiting: "all", again: 0 },
};

/** Seven things wait on me, two are moving and two came back, and I see every kind at once. */
export const Home = {};
