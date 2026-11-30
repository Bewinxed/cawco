/**
 * A row's state as a badge holding its glyph and word at its own width,
 * every badge of the list on the row's end edge (the owner's pick on the
 * row state, 2026-11-30: "stick with right aligned"). Drawn on the machine
 * list and the session card together, in English and in German, whose
 * words run longest. Component Story Format 3, live components.
 */
import RowStateFrame from "./row-state-frame.svelte";

export default {
  title: "Kit/Row state",
  component: RowStateFrame,
  args: { stateLook: "badge" },
};

/** Every state a badge at its own width, on the row's end edge. */
export const BadgeWithGlyph = {};

/** The same list in German, where "Needs you" runs to "Braucht dich". */
export const BadgeWithGlyphGerman = { args: { lang: "de" } };
