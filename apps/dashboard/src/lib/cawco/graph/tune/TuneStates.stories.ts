/**
 * Tune's states (tsk-618): the tool off, nothing chosen, a value off the
 * house steps, and each value the trace can't write.
 */
import TuneBench from "./TuneBench.svelte";

export default {
  title: "Tune/States",
  component: TuneBench,
  args: { tool: "tune", turned: {}, scopeAt: "one", blocked: "none" },
  parameters: { viewport: 1440 },
};

/** Tune on, nothing clicked yet. */
export const NothingChosen = { args: { chosen: null } };

/** The Tune tool off: the drawing as it always is. */
export const ToolOff = { args: { tool: "interact", chosen: null } };

/** Retry change chosen: its padding across is written px-2, off the house steps. */
export const OffScale = { args: { chosen: "again" } };

/** Every use chosen: the margin, which nothing sets, can only change on this line. */
export const EveryUseMargin = {
  args: { chosen: "tile", scopeAt: "every", turned: { tile: { margin: 2 } } },
};

/** The padding is built in code: the face names the line and offers the agent. */
export const BuiltInCode = {
  args: { chosen: "tile", blocked: "computed", turned: { tile: { padX: 4 } } },
};

/** The corner can't differ on this line: Every use is offered. */
export const KeepsItsCorner = {
  args: {
    chosen: "tile",
    blocked: "unmerged",
    turned: { tile: { radius: 5 } },
  },
};
