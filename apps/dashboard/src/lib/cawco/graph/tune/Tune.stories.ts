/**
 * Tune (tsk-618) on the design graph whole: the Tune tool on beside
 * Interact, Comment and Draw, the option tile Separate branch chosen, glass
 * grips on its padding and corner, and the Controls face beside the drawing
 * with This line or Every use at its head, its fields, and one Keep for
 * every change waiting. Its corner already moved a step from sm to md.
 */
import TuneBench from "./TuneBench.svelte";

export default {
  title: "Tune",
  component: TuneBench,
  args: {
    tool: "tune",
    chosen: "tile",
    turned: { tile: { radius: 5 } },
    scopeAt: "one",
    blocked: "none",
    grip: null,
  },
  parameters: { viewport: 1440 },
};

/** The option tile chosen with Tune, its corner moved from sm to md. */
export const Tune = {};

/** A grip under the pointer: the padding across's capsule widened, edged in the selection's ink. */
export const GripHovered = { args: { grip: { grip: "across", as: "hover" } } };

/** Mid-drag: the padding across held, its step floating by the hand. */
export const GripHeld = {
  args: {
    turned: { tile: { radius: 5, padX: 4 } },
    grip: { grip: "across", as: "held" },
  },
};
