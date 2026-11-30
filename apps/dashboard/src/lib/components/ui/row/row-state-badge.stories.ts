/**
 * A row's state, one of the two ways the owner picks between (his thought
 * on the live state: "a badge with the live indicator inside it… where the
 * badges widths we try to make them align"; the other is row-state-glyph.stories.ts): a badge holding the glyph and its word, every badge of a list one width (RowList `evenTrail`).
 * Drawn on the machine list and the session card together, as the kit's
 * skeletons stand for them (skeleton-pieces), at a list's measure
 * (RowStateFrame). Component Story Format 3, live components.
 */
import RowStateFrame from "./row-state-frame.svelte";

export default {
  title: "Kit/Row state/Badge with the glyph",
  component: RowStateFrame,
  args: { stateLook: "badge" },
};

/** Each state as a badge holding its glyph and word, every badge of the list one width. */
export const BadgeWithGlyph = {};
