/**
 * Home's queue at each stop of its Waiting dial (home-shape-live.svelte):
 * the shaper's reading, never the person's graph, which holds only
 * HomeShapes.stories.ts's one story.
 */
import HomeShapeLive from "./home-shape-live.svelte";

export default {
  title: "Home shapes/By what waits",
  component: HomeShapeLive,
  args: { shape: "tiers", waiting: "all", again: 0 },
};

/** Only the sessions' asks wait on me: two permissions, a question with one answer and one with several. */
export const OnlyAsks = { args: { waiting: "asks" } };

/** Only the migration check's ask waits on me. */
export const OneWaiting = { args: { waiting: "one" } };

/** Nothing waits on me: the fleet is just running. */
export const NothingWaiting = { args: { waiting: "none" } };

/** The "since you looked" shape, every thing waiting on me. */
export const SinceYouLooked = { args: { shape: "since" } };
