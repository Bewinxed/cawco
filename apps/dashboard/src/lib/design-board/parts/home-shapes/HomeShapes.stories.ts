/**
 * Home (tsk-652), in the app's shell over the parts page's fleet
 * (home-shape-live.svelte): the Board on a desk, the Tabs on a phone, one
 * screen that picks by the app's narrow line. One live story, every kind
 * of thing waiting at once; the other situations are drawn for the
 * builder's reading in HomeShapesStates.stories.ts.
 */
import HomeShapeLive from "./home-shape-live.svelte";

export default {
  title: "Home",
  // A desk window wide, as the shell lays the screen out (Shell.stories.ts).
  parameters: { viewport: 1440 },
  component: HomeShapeLive,
};

/** Seven things wait on me, the stopped ones first; three are moving, one held, and two came back. */
export const Home = {
  async beforeEach() {
    const { homeScenario } = await import("./home-scenario.svelte");
    homeScenario.waiting = "all";
  },
};
