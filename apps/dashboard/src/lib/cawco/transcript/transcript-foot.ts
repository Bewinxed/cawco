/**
 * The transcript's foot, which the composer stands over: what the first
 * paint draws it at before the page is drawn (first-measure.ts) and what the
 * transcript draws it at (Transcript.svelte), in one place. No runes and no
 * imports: the first paint's script is built from this file.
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

/** The first screen's foot under its rows (`--foot-height`): the foot, and the room past it for what rises past the composer (`room`, px). */
export const firstFootHeight = (room: number): string =>
  `calc(${FOOT_ROOM} + ${room}px)`;
