/**
 * A row's state as a badge only where it asks something of the person
 * (live, needs you), each at its own width on the list's right edge; a
 * resting state (idle, away) its glyph and word bare and muted on the same
 * edge (the kit's ghost badge), so the column's exceptions stand out as the
 * list is scanned. The other way the owner picks between is
 * row-state-badge.stories.ts. Component Story Format 3, live components.
 */
import RowStateFrame from "./row-state-frame.svelte";

export default {
  title: "Kit/Row state/Badges for what asks",
  component: RowStateFrame,
  args: { stateLook: "quiet" },
};

/** Live and Needs you as badges, Idle and Away bare and muted. */
export const QuietRest = {};
