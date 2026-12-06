/**
 * Home, shaped as "By machine" (tsk-652), in the app's shell over the parts
 * page's fleet (home-shape-live.svelte).
 */
import HomeShapeLive from "./home-shape-live.svelte";

export default {
  title: "Home shapes/By machine",
  component: HomeShapeLive,
  args: { shape: "roster", waiting: "all", again: 0 },
};

/** What waits on me leads, then each machine with what it runs, the away one dimmed. */
export const Roster = {};
