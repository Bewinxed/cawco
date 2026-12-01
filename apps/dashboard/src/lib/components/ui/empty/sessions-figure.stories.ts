/**
 * "No sessions running" with its figure, Caw asleep on his perch beside a
 * terminal whose empty conversation waits on a blinking cursor (Component
 * Story Format 3, live
 * components): the kit's EmptyState in a pane of its own
 * (EmptyFigureFrame), at the desk's width and a phone's.
 */
import EmptyFigureFrame from "./empty-figure-frame.svelte";

export default {
  title: "Kit/Empty state figures/No sessions running",
  component: EmptyFigureFrame,
  args: { scene: "sessions", width: "desk" },
};

/** In a pane at the desk's width. */
export const SessionsDesk = {};

/** In a pane at a phone's width. */
export const SessionsPhone = { args: { width: "phone" } };
