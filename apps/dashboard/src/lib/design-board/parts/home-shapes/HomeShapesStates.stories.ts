/**
 * Home with fewer things waiting (home-shape-live.svelte): the builder's
 * reading, never the person's graph, which holds only
 * HomeShapes.stories.ts's one story. Each story imports the scenario in
 * its own `beforeEach`, so the stage evaluates it in modules of its own.
 */
import { standHub } from "#lib/cawco/hub/hub-fixture.js";
import { partsHub } from "#lib/design-board/parts/fleet.js";
import HomeShapeLive from "./home-shape-live.svelte";

export default {
  title: "Home/By what waits",
  parameters: { viewport: 1440 },
  component: HomeShapeLive,
  // The parts' hub (fleet.ts): each read a part makes answered, every other read in flight.
  async beforeEach() {
    await standHub(partsHub);
  },
};

/** Only the sessions' asks wait on me: two permissions, a question with one answer and one with several. */
export const OnlyAsks = {
  async beforeEach() {
    const { homeScenario } = await import("./home-scenario.svelte");
    homeScenario.waiting = "asks";
  },
};

/** Only work that went ahead waits on me: a design's three directions, and a question of several answers. */
export const OnlyWentAhead = {
  async beforeEach() {
    const { homeScenario } = await import("./home-scenario.svelte");
    homeScenario.waiting = "ahead";
  },
};

/** Only the migration check's ask waits on me. */
export const OneWaiting = {
  async beforeEach() {
    const { homeScenario } = await import("./home-scenario.svelte");
    homeScenario.waiting = "one";
  },
};

/** Nothing waits on me: the fleet is just running. */
export const NothingWaiting = {
  async beforeEach() {
    const { homeScenario } = await import("./home-scenario.svelte");
    homeScenario.waiting = "none";
  },
};
