/**
 * The sidebar as each option of the Machines decisions draws it (Component
 * Story Format 3, live components): the real sidebar at its own width over
 * five machines with five things wrong between them
 * (machine-problems-fixture.ts), or none.
 */
import { standHub } from "#lib/cawco/hub/hub-fixture.js";
import MachineOptionsLive from "./machine-options-live.svelte";

/** The story's own machines, limits and folds. */
const holds =
  (fleet: "troubledFleet" | "wellFleet", folded: string[] = []) =>
  async () => {
    const fixture = await import("./machine-problems-fixture");
    const board = await import("./stores/board.svelte");
    const { standFleet } = await import("./usage/runway-fleet");
    standFleet("plenty", {
      accounts: await import("./stores/accounts.svelte"),
      board,
      forecast: await import("./usage/forecast.svelte"),
      limits: await import("./stores/usage.svelte"),
    });
    board.holdMachines(fixture[fleet](Date.now()));
    const { grouping } = await import("./home/grouping.svelte");
    for (const path of ["section:projects", "section:machines", "day:older"]) {
      const folds = path === "day:older" || folded.includes(path);
      if (grouping.folded(path) !== folds) {
        grouping.toggle(path);
      }
    }
  };

const FOLDED = ["section:projects", "section:machines"];

export default {
  title: "App/Machines in the sidebar",
  component: MachineOptionsLive,
  args: { arrow: "hover", folded: false, opened: false, problems: "foot" },
  parameters: { viewport: 1440 },
  async beforeEach() {
    await standHub({});
  },
};

/** Five things are wrong, and one line at the foot says so. */
export const Foot = { beforeEach: holds("troubledFleet") };

/** Nothing is wrong, so there is no line. */
export const FootWell = { beforeEach: holds("wellFleet") };

/** I pressed the line. */
export const FootOpened = {
  args: { opened: true },
  beforeEach: holds("troubledFleet"),
};

/** Five things are wrong, on my phone. */
export const FootPhone = {
  parameters: { viewport: 390 },
  beforeEach: holds("troubledFleet"),
};

/** Five things are wrong, and the Machines heading counts them. */
export const Heading = {
  args: { problems: "heading" },
  beforeEach: holds("troubledFleet"),
};

/** Nothing is wrong, and the heading counts who is online. */
export const HeadingWell = {
  args: { problems: "heading" },
  beforeEach: holds("wellFleet"),
};

/** Every folded section keeps its arrow. */
export const ArrowAlways = {
  args: { arrow: "folded", folded: true, problems: null },
  beforeEach: holds("wellFleet", FOLDED),
};

/** A folded section's arrow shows only under the pointer. */
export const ArrowOnHover = {
  args: { folded: true, problems: null },
  beforeEach: holds("wellFleet", FOLDED),
};
