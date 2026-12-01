/**
 * "No tasks in review" with its figure, the review desk with nothing on its
 * light table, its chute's flag settling down and Caw beside the glass
 * (Component Story Format 3, live
 * components): the kit's EmptyState in a pane of its own
 * (EmptyFigureFrame), at the desk's width and a phone's.
 */
import EmptyFigureFrame from "./empty-figure-frame.svelte";

export default {
  title: "Kit/Empty state figures/No tasks in review",
  component: EmptyFigureFrame,
  args: { scene: "review", width: "desk" },
};

/** In a pane at the desk's width. */
export const ReviewDesk = {};

/** In a pane at a phone's width. */
export const ReviewPhone = { args: { width: "phone" } };
