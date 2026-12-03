/**
 * Home, shaped as "By machine" (tsk-652), in the app's shell over the parts
 * page's fleet (home-shape-live.svelte). The live story is the person's;
 * the others are each stop of its Waiting dial, for the shaper's reading.
 */
import HomeShapeLive from "./home-shape-live.svelte";

export default {
  title: "Home shapes/By machine",
  component: HomeShapeLive,
  args: { shape: "roster", waiting: "four", again: 0 },
};

/** What waits on me leads, then each machine with what it runs, the away one dimmed. */
export const Roster = {};

/** Only the migration check's ask waits on me. */
export const RosterOneWaiting = { args: { waiting: "one" } };

/** Nothing waits on me: the fleet is just running. */
export const RosterNothingWaiting = { args: { waiting: "none" } };
