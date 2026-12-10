/**
 * Home with a press made (home-expanded-live.svelte): the builder's
 * reading, never the person's graph.
 */
import HomeExpandedLive from "./home-expanded-live.svelte";

export default {
  title: "Home/Opened",
  parameters: { viewport: 1440 },
  component: HomeExpandedLive,
};

/** The design card's three directions opened large together, from a drawing's open act. */
export const PreviewExpanded = {
  args: { press: "directions" },
  async beforeEach() {
    const { homeScenario } = await import("./home-scenario.svelte");
    homeScenario.waiting = "all";
  },
};

/** Every thing that needs me laid out, past the first screen. */
export const NeedsOpened = {
  args: { press: "needs" },
  async beforeEach() {
    const { homeScenario } = await import("./home-scenario.svelte");
    homeScenario.waiting = "all";
  },
};
