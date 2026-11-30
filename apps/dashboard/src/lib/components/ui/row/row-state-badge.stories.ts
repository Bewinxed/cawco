/**
 * A row's state as a badge holding its glyph and word, every badge of the
 * list one width (the owner's ask: "where the badges widths we try to make
 * them align"), the glyph and word centred in it, so a short word's spare
 * room stands evenly either side (his pin: "the empty space in the badges is
 * too large in some badges"). The other way he picks between is
 * row-state-split.stories.ts. Drawn on the machine list and the session
 * card together (skeleton-pieces), at a list's measure (RowStateFrame).
 * Component Story Format 3, live components.
 */
import RowStateFrame from "./row-state-frame.svelte";

export default {
  title: "Kit/Row state/One width, centred",
  component: RowStateFrame,
  args: { stateLook: "centred" },
};

/** Every badge one width, its glyph and word centred in it. */
export const BadgeWithGlyph = {};
