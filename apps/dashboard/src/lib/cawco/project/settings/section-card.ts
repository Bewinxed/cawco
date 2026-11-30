/**
 * How the settings' sections stand (Gemini Neon's critique, the owner's
 * pick of 2026-11-22): each section's heading and settings on one white
 * card with a crisp edge on the page's ground, sized to what it holds, its
 * groups apart by spacing alone, with no rule under any heading.
 */

/**
 * A section's card: raised a step in the page's flow (theme.css
 * `edge-flow`), its heading and groups a space-4 apart, its content a
 * space-4 in from its edge.
 */
export const SECTION_CARD =
  "flex min-w-0 flex-col gap-space-4 rounded-lg bg-bg p-space-4 edge-flow";

/** One group in a card: its label over its controls. */
export const CARD_GROUP = "flex min-w-0 flex-col gap-space-2";

/** A group's label: the row and option label's step, in strong ink (the four-step scale's second). */
export const GROUP_LABEL = "m-0 type-label font-medium text-tx";
