/**
 * A row's state as a badge holding its glyph and word, every badge of the
 * list one width (the owner's ask: "where the badges widths we try to make
 * them align"), its glyph on the badge's start edge so every glyph of the
 * list stands in one column, its word centred in the rest (his pin: "the
 * empty space in the badges is too large in some badges"). The other way he
 * picks between is row-state-badge.stories.ts. Component Story Format 3,
 * live components.
 */
import RowStateFrame from "./row-state-frame.svelte";

export default {
  title: "Kit/Row state/One width, glyph on the edge",
  component: RowStateFrame,
  args: { stateLook: "split" },
};

/** Every badge one width, its glyph on the start edge, its word centred in the rest. */
export const GlyphOnEdge = {};
