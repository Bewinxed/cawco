/**
 * The kit's segment switch (Component Story Format 3, live components) in
 * a frame of its own (segment-switch-frame): two answers that a press
 * anywhere flips, and three that a press on one picks.
 */
import SegmentSwitchFrame from "./segment-switch-frame.svelte";

export default {
  title: "Kit/Segment switch",
  component: SegmentSwitchFrame,
  args: { setting: "lifetime", picked: "persistent" },
};

/** Lifetime, Persistent picked: a press anywhere takes Ephemeral. */
export const Lifetime = {};

/** Lifetime, Ephemeral picked. */
export const Ephemeral = { args: { picked: "ephemeral" } };

/** Memory, with it. */
export const Memory = { args: { setting: "memory", picked: "memory" } };

/** Memory, none: a clean start. */
export const Clean = { args: { setting: "memory", picked: "clean" } };

/** Three answers: a press on one picks it. */
export const ThreeAnswers = { args: { setting: "theme", picked: "dark" } };
