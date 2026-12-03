/**
 * Home, shaped as "Queue first" (tsk-652), in the app's shell over the parts
 * page's fleet (home-shape-live.svelte). The live story is the person's;
 * the others are each stop of its Waiting dial, for the shaper's reading.
 */
import HomeShapeLive from "./home-shape-live.svelte";

export default {
  title: "Home shapes/Queue first",
  component: HomeShapeLive,
  args: { shape: "queue", waiting: "four", again: 0 },
};

/** Four things wait on me at the top of Home, and I answer the two asks on their rows. */
export const Queue = {};

/** Only the migration check's ask waits on me. */
export const QueueOneWaiting = { args: { waiting: "one" } };

/** Nothing waits on me: the fleet is just running. */
export const QueueNothingWaiting = { args: { waiting: "none" } };
