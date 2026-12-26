/**
 * The transcript's foot, which the composer stands over: what the server and
 * the page draw it at (Transcript.svelte).
 */

/**
 * The foot's height (the markup's `foot`): the clearance its pane names
 * (`--composer-clearance`), the one length its foot fade runs (FootFade),
 * so the last row ends where the fade begins. A tab's composer floats over
 * the transcript and the clearance is its standing box; docked, the
 * composer has its own place and the clearance is a thin edge. With no
 * pane naming one, the fixed reserve.
 */
export const FOOT_ROOM =
  "var(--composer-clearance, calc(var(--spacing-sections) * 3))";
