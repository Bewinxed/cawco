/**
 * The machines (Component Story Format 3, live components) on each surface
 * that draws them, in the real Shell: with five things wrong across five
 * machines (machine-problems-fixture.ts), and with nothing wrong.
 */
import { standHub } from "#lib/cawco/hub/hub-fixture.js";
import MachinesListLive from "./machines-list-live.svelte";

/** The story's own machines, over the sidebar's fleet. */
const holds = (fleet: "troubledFleet" | "wellFleet") => async () => {
  const fixture = await import("./machine-problems-fixture");
  const board = await import("./stores/board.svelte");
  board.holdMachines(fixture[fleet](Date.now()));
};

export default {
  title: "App/Machines",
  component: MachinesListLive,
  args: { at: "card", details: false },
  parameters: { viewport: 1440 },
  async beforeEach() {
    await standHub({});
  },
};

/** Five things are wrong, and I opened my machines. */
export const Wrong = { beforeEach: holds("troubledFleet") };

/** I asked what went wrong with each. */
export const Details = {
  args: { details: true },
  beforeEach: holds("troubledFleet"),
};

/** Nothing is wrong, and I opened my machines. */
export const Well = { beforeEach: holds("wellFleet") };

/** Five things are wrong, and I'm on Fleet. */
export const FleetWrong = {
  args: { at: "fleet" },
  beforeEach: holds("troubledFleet"),
};

/** Nothing is wrong on Fleet. */
export const FleetWell = {
  args: { at: "fleet" },
  beforeEach: holds("wellFleet"),
};

/** Five things are wrong, and I opened the sidebar on my phone. */
export const PhoneSidebarWrong = {
  args: { at: "sidebar" },
  parameters: { viewport: 390 },
  beforeEach: holds("troubledFleet"),
};
