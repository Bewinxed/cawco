/**
 * The kit's Progress (Component Story Format 3, live components), mounted as
 * itself from just started to nearly done. The meta's args are every
 * story's; a story's own args are what it changes.
 */
import Progress from "./progress.svelte";

export default {
  title: "Kit/Progress",
  component: Progress,
  args: { "aria-label": "Copying the workspace", max: 100, class: "w-64" },
};

/** The copy has just started. */
export const Started = { args: { value: 8 } };

/** Halfway through. */
export const Halfway = { args: { value: 52 } };

/** Nearly done. */
export const NearlyDone = { args: { value: 94 } };

/** Done: every column lit, the leading edge at rest. */
export const Done = { args: { value: 100 } };

/** A plan four steps into seven: a segment a step, the fifth under way. */
export const PlanSteps = {
  args: { max: 7, value: 4, steps: 7, segmented: true },
};

/** A plan of twenty-four steps, nine done: the segments narrow to fit the row. */
export const ManySteps = {
  args: { max: 24, value: 9, steps: 24, segmented: true },
};
