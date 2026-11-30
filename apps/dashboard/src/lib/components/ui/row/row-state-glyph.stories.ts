/**
 * A row's state, one of the two ways the owner picks between (his thought
 * on the live state: "a badge with the live indicator inside it… where the
 * badges widths we try to make them align"; the other is row-state-badge.stories.ts): today's live glyph alone, its word kept for a screen reader.
 * Drawn on the machine list and the session card together, as the kit's
 * skeletons stand for them (skeleton-pieces), at a list's measure
 * (RowStateFrame). Component Story Format 3, live components.
 */
import RowStateFrame from "./row-state-frame.svelte";

export default {
  title: "Kit/Row state/Glyph alone",
  component: RowStateFrame,
  args: { stateLook: "glyph" },
};

/** Today's: each state as its live glyph alone, its word kept for a screen reader. */
export const GlyphAlone = {};
