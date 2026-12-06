/**
 * Home's three shapes (tsk-652), in the app's shell over the parts page's
 * fleet (home-shape-live.svelte). One live story; each shape is a direction
 * of its graph, the value it sets on `shape`: `tiers` (Now, moving, came
 * back) and `since` (Now, then since you looked). Each stop of the Waiting dial is
 * drawn for the shaper's reading in HomeShapesStates.stories.ts.
 */
import HomeShapeLive from "./home-shape-live.svelte";

export default {
  title: "Home shapes",
  component: HomeShapeLive,
  args: { shape: "tiers", waiting: "all", again: 0 },
};

/** Six things wait on me, each decided in its own cell, over what is moving and what came back. */
export const Home = {};
