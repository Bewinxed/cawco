/**
 * A row's state as a badge holding its glyph and word, each badge at its
 * own width, every badge of the list on one start edge (RowList
 * `trailStart`): the glyphs stand in one column and the words start at one
 * x, as a payments table's status column stands (Stripe's), so the column
 * aligns (the owner: "where the badges widths we try to make them align")
 * and no badge holds room it does not fill (his pin: "the empty space in
 * the badges is too large in some badges"). Drawn on the machine list and
 * the session card together, in English and in German, whose words run
 * longest. Component Story Format 3, live components.
 */
import RowStateFrame from "./row-state-frame.svelte";

export default {
  title: "Kit/Row state/Every state a badge",
  component: RowStateFrame,
  args: { stateLook: "badges" },
};

/** Every state a badge at its own width, the badges starting on one edge. */
export const EveryStateBadge = {};

/** The same list in German, where "Needs you" runs to "Braucht dich". */
export const EveryStateBadgeGerman = { args: { lang: "de" } };
