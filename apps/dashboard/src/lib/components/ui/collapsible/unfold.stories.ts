/**
 * The kit's Unfold (Component Story Format 3, live components) in a frame
 * of its own (unfold-frame): what an `{#if}` puts in a column and takes
 * away, gone and there, and folding between the two as its control is
 * pressed. The meta's args are every story's; a story's own args are what
 * it changes.
 */
import UnfoldFrame from "./unfold-frame.svelte";

export default {
  title: "Kit/Unfold",
  component: UnfoldFrame,
  args: {
    said: "The machine refused the write: its disk is full. Free some room on it, then try again.",
    after: "Last saved 4 minutes ago",
  },
};

/** Gone: the column keeps no gap for it. */
export const Gone = {};

/** There as its parent mounts: it stands, and nothing moves. */
export const There = { args: { open: true } };
