/**
 * Tune's Controls face (tsk-631), as it stands beside the drawing: the
 * option tile "Separate branch" chosen with its corner moved from sm to md,
 * and each state a click or a keep leaves it in.
 */
import TuneFaceBench from "./TuneFaceBench.svelte";

export default {
  title: "Tune",
  component: TuneFaceBench,
  args: { chosen: "tile", moved: { "radius:all": "--radius-lg" } },
  parameters: { viewport: 1440 },
};

/** The option tile chosen on This line, its corner moved from sm to md: the undo glyph beside it, one change in the foot. */
export const Tuned = {};

/** The same on a phone: the face in the drawer, the padding fields stacked. */
export const TunedPhone = { parameters: { viewport: 390 } };

/** Tune on, nothing clicked yet. */
export const NothingChosen = { args: { chosen: null, moved: {} } };

/** A click chose Retry change, which the page reads: its name beside the spinner, its fields' places held once the wait outlasts its grace; the tile's change still counts in the foot. */
export const Reading = {
  args: { chosen: "tile", reading: "Button “Retry change”" },
};

/** A click on an element with no source line: the page's reason. */
export const NoSourceLine = {
  args: {
    chosen: null,
    moved: {},
    refusal:
      "Elements have no source lines. Add the stamp plugin to this app's dev config.",
  },
};

/** Every use: the chip recipe's corner, which reaches files beyond the drawing; the margin, set only by the page's reset, sunk with its reason. */
export const EveryUse = { args: { scope: "every" } };

/** Retry change chosen: its padding across is written px-2, off the house steps, and the tile's change still counts in the foot. */
export const OffSteps = {
  args: {
    chosen: "retry",
    moved: {},
    movedBefore: { "radius:all": "--radius-lg" },
  },
};

/** The padding across is built in code: sunk with the line, and Ask the agent. */
export const BuiltInCode = { args: { blocked: "computed", moved: {} } };

/** Every use writes a band of the tile's rule from 640 px up; the tile's own desk corner class wins over it from 900 px, said under the widths in the foot. */
export const WiderClassWins = { args: { blocked: "beaten", scope: "every" } };

/** Two places hold the tile's corner class: Set in picks which one a change writes. */
export const TwoSources = { args: { blocked: "twice" } };

/** Changes on both elements, three writable: Keep 3. */
export const ThreeWaiting = {
  args: {
    moved: { "radius:all": "--radius-lg", "padding:x": "--spacing-space-4" },
    movedBefore: { "padding:x": "--spacing-space-3" },
  },
};

/** After a keep: what was written, and that the agent was told. */
export const Kept = {
  args: {
    moved: {},
    status: {
      kind: "kept",
      words: "Kept in option-tiles.svelte. Agent notified.",
    },
  },
};

/** The page's check after a keep found the change missing on two tiles. */
export const KeptMissed = {
  args: {
    moved: {},
    status: {
      kind: "missed",
      words:
        "radius rounded-sm → max-phone:rounded-lg didn't show on 2 elements. Agent notified.",
    },
  },
};
