/**
 * The kit's Tooltip (Component Story Format 3, live components) in a frame
 * of its own (tooltip-frame): open over the control it names, with the keys
 * that do the same and without. The meta's args are every story's; a
 * story's own args are what it changes.
 */
import TooltipFrame from "./tooltip-frame.svelte";

export default {
  title: "Kit/Tooltip",
  component: TooltipFrame,
  args: { label: "New session", keys: "⇧⌘N", room: 48 },
};

/** Naming a control, with its keys. */
export const WithKeys = {};

/** A longer name, no keys. */
export const Words = {
  args: { label: "Move this session to another machine", keys: undefined },
};

/** Opened under its trigger, its arrow pointing up. */
export const Below = { args: { side: "bottom" } };

/** Opened to its trigger's left, its arrow pointing right. */
export const ToTheLeft = { args: { side: "left" } };

/** Opened to its trigger's right, its arrow pointing left. */
export const ToTheRight = { args: { side: "right" } };

/** Aligned to its trigger's start: its arrow slid off its centre, onto the trigger's. */
export const OffCentre = {
  args: {
    label: "Move this session to another machine",
    keys: undefined,
    align: "start",
  },
};
