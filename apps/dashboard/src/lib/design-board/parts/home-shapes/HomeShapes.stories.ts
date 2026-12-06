/**
 * Home's three shapes (tsk-652), in the app's shell over the parts page's
 * fleet (home-shape-live.svelte). One live story; each shape is a direction
 * of its graph, the value it sets on `shape`: `queue` (Queue first), `deck`
 * (One at a time), `roster` (By machine). Each stop of the Waiting dial is
 * drawn for the shaper's reading in HomeShapesStates.stories.ts.
 */
import HomeShapeLive from "./home-shape-live.svelte";

export default {
  title: "Home shapes",
  component: HomeShapeLive,
  args: { shape: "queue", waiting: "all", again: 0 },
};

/** Six things wait on me at the top of Home, and I decide each one where it stands. */
export const Home = {};
