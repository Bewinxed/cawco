/**
 * A row's state on one start edge (RowList `trailStart`), each at its own
 * width, a filled badge only for what asks something of the person (live,
 * needs you): idle and away stand in the same place as the same glyph and
 * word with no fill, in the muted ink, so the column still aligns glyph
 * under glyph and word under word (the owner: "where the badges widths we
 * try to make them align") and the eye lands on what is going on, as a
 * deployments list's status column (Vercel's) or a machines list's
 * (Tailscale's) shows a dot and a word. Drawn on the machine list and the
 * session card together, in English and in German, whose words run
 * longest. Component Story Format 3, live components.
 */
import RowStateFrame from "./row-state-frame.svelte";

export default {
  title: "Kit/Row state/Filled only for what asks",
  component: RowStateFrame,
  args: { stateLook: "asks" },
};

/** Live and needs you filled, idle and away bare, all starting on one edge. */
export const FilledForWhatAsks = {};

/** The same list in German, where "Needs you" runs to "Braucht dich". */
export const FilledForWhatAsksGerman = { args: { lang: "de" } };
