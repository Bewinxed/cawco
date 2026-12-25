/**
 * Removing a kind he added, asked in its row in Kinds of choice: what waits
 * under it and where, and the kind its choices go to from now on. Its own
 * section: the question takes the focus as it stands, as it does on the
 * page.
 */
import KindsFixture from "./preview/KindsFixture.svelte";

export default {
  title: "Decision rules/Removing a kind",
  component: KindsFixture,
};

/** Removing Data and migrations with 2 decisions waiting under it: the kinds they can move to. */
export const RemovingWaiting = {
  args: {
    removing: {
      kind: "data-and-migrations",
      count: 2,
      projects: ["Cawco-Dev", "Roost iOS"],
    },
  },
  parameters: { viewport: 1440 },
};

/** Removing Data and migrations, Approach picked for its decisions. */
export const RemovingPicked = {
  args: {
    removing: {
      kind: "data-and-migrations",
      count: 2,
      projects: ["Cawco-Dev", "Roost iOS"],
    },
    moveTo: "approach",
  },
  parameters: { viewport: 1440 },
};

/** Removing a kind with nothing waiting under it. */
export const RemovingNone = {
  args: {
    removing: {
      kind: "accessibility-and-keyboard-behaviour",
      count: 0,
      projects: [],
    },
  },
  parameters: { viewport: 1440 },
};
