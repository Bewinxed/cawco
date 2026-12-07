/**
 * The kit's ActRow (Component Story Format 3, live components) in a frame
 * of its own (act-row-frame): the acts that settle an ask, at an ask
 * card's width.
 */
import ActRowFrame from "./act-row-frame.svelte";

export default {
  title: "Kit/Act row",
  component: ActRowFrame,
};

/** Deny at the start and Approve at the end. */
export const BackAndOn = { args: { acts: "both" } };

/** Send alone, at the end. */
export const OnAlone = { args: { acts: "on" } };
