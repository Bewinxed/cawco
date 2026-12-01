/**
 * "No machines have joined yet" with its figure, the machines a person
 * joins (a tower, a server unit, a half-closed laptop, a mini desktop),
 * every light dark but the laptop's sleep light, breathing (Component Story
 * Format 3, live components): the kit's EmptyState in a pane of its own
 * (EmptyFigureFrame), at the desk's width and a phone's.
 */
import EmptyFigureFrame from "./empty-figure-frame.svelte";

export default {
  title: "Kit/Empty state figures/No machines have joined yet",
  component: EmptyFigureFrame,
  args: { scene: "machines", width: "desk" },
};

/** In a pane at the desk's width. */
export const MachinesDesk = {};

/** In a pane at a phone's width. */
export const MachinesPhone = { args: { width: "phone" } };
