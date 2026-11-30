/**
 * A row's state as a badge holding its glyph and word, each badge at its
 * own width on the list's right edge (the owner liked the badges; the empty
 * room a one-width column left in the short ones read wrong, his pin on the
 * row state pick). The other way he picks between is
 * row-state-quiet.stories.ts. Drawn on the machine list and the session card
 * together, as the kit's skeletons stand for them (skeleton-pieces), at a
 * list's measure (RowStateFrame). Component Story Format 3, live components.
 */
import RowStateFrame from "./row-state-frame.svelte";

export default {
  title: "Kit/Row state/Badges at their own width",
  component: RowStateFrame,
  args: { stateLook: "badge" },
};

/** Every state a badge at its own width, the badges on one right edge. */
export const BadgeWithGlyph = {};
