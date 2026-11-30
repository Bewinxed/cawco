/**
 * The kit's IconTile (Component Story Format 3, live components) in a frame
 * of its own (icon-tile-frame): each tile on the page and in a panel, raised
 * one step above each or sunk one step below, in a status's ink with the
 * kit's glyph for it (status.ts), empty and chosen. The meta's args are every story's; a story's own args are what it
 * changes.
 */
import { IconFolder, IconPlus, IconServer } from "#lib/icons.js";
import IconTileFrame from "./icon-tile-frame.svelte";

export default {
  title: "Kit/Icon tile",
  component: IconTileFrame,
  args: { icon: IconServer },
};

/** Raised one step above the page, and above a panel. */
export const Lifted = {};

/** Sunk one step below the page, and below a panel. */
export const Recessed = { args: { elevation: "recess", icon: IconFolder } };

/** Something working now: the info glyph, in the live ink. */
export const Live = { args: { tone: "live", icon: undefined } };

/** A notice's tile: the warning glyph, in the caution ink. */
export const Caution = { args: { tone: "caution", icon: undefined } };

/** A failure's tile: the danger glyph. */
export const Danger = { args: { tone: "danger", icon: undefined } };

/** A success's tile, sunk. */
export const SuccessRecessed = {
  args: { tone: "success", elevation: "recess", icon: undefined },
};

/** A row that adds the thing: dashed, no fill. */
export const Empty = { args: { empty: true, icon: IconPlus } };

/** The chosen one of a set: inverted. */
export const Chosen = { args: { chosen: true } };

/** Large, as a card that adds the thing holds it. */
export const Large = { args: { size: "lg", icon: IconFolder } };
