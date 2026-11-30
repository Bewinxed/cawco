/**
 * "No machines have joined yet" with its figure, the rack cabinet, its hub's beacon breathing, its three bays empty (Component Story Format 3, live
 * components): the kit's EmptyState in a pane of its own
 * (EmptyFigureFrame), at the desk's width and a phone's.
 */
import EmptyFigureFrame from "./EmptyFigureFrame.svelte";

export default {
  title: "Kit/Empty state figures/No machines have joined yet",
  component: EmptyFigureFrame,
  args: { scene: "machines", width: "desk" },
};

/** In a pane at the desk's width. */
export const MachinesDesk = {};

/** In a pane at a phone's width. */
export const MachinesPhone = { args: { width: "phone" } };
