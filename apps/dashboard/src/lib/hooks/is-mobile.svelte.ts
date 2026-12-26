import { MediaQuery } from "svelte/reactivity";

/**
 * A finger rather than a cursor.
 *
 * Width does not answer this. An iPad in landscape is 1024–1366 CSS px, the
 * same range as a laptop, and the interactions that differ between them are
 * not about how much room there is — a swipe exists or it does not. So the
 * question asked is the one that is actually meant.
 */
export class IsCoarsePointer extends MediaQuery {
  constructor() {
    super("pointer: coarse");
  }
}

/**
 * Where the rail is a drawer: under 900px wide, the line the Shell's styles
 * hide the rail and show the burger at. Width alone: a tablet held upright
 * at 900px or more is on the narrow line below and still has its rail.
 */
export const DRAWER_QUERY = "(width < 900px)";

/**
 * The phone's line: under 640px wide (DESIGN.md, Breakpoints, `phone:`),
 * where dialogs become bottom sheets and a page lays out for one hand.
 */
export const PHONE_QUERY = "(width < 640px)";

/** A phone in either hold: a finger, and the screen under the phone line on one side or the other (core `FORMS` tablet). */
export const PHONE_HELD_QUERY =
  "(pointer: coarse) and ((width < 640px) or (height < 640px))";

/**
 * Where a form that hangs from its trigger on a desk is a bottom sheet:
 * under the phone line, and on a phone held either way. Turned on its side
 * a phone is no desk, and the sheet stays the sheet, with whatever stands
 * open in it.
 */
export const SHEET_QUERY = `${PHONE_QUERY}, ${PHONE_HELD_QUERY}`;

/**
 * The app's one narrow line: under 900px wide, or a touch device held
 * upright. The Shell, the session deck and `/config` all ask this, and the
 * Shell keeps the answer in the `cawco-narrow` cookie the server reads.
 */
export const NARROW_QUERY = `${DRAWER_QUERY}, ((pointer: coarse) and (orientation: portrait))`;
