/**
 * Home with the design card's directions opened large together
 * (home-expanded-live.svelte): the builder's reading, never the person's
 * graph.
 */
import HomeExpandedLive from "./home-expanded-live.svelte";

export default {
  title: "Home/Directions opened",
  parameters: { viewport: 1440 },
  component: HomeExpandedLive,
};

/** The design card's three directions opened large together, from its one Expand. */
export const PreviewExpanded = {
  async beforeEach() {
    const { homeScenario } = await import("./home-scenario.svelte");
    homeScenario.waiting = "all";
  },
};
