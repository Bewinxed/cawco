/**
 * A screen that folds what waited on the person to its bar as a
 * conversation arrives: a phone's, a touch screen with no hover under the
 * phone breakpoint (DESIGN.md's 640px), where a question that waited would
 * rise over the conversation the moment it opened (the phone's invariant,
 * SessionPane `foldsOnArrival`). One query for the page, which reads it to
 * fold, and for the CSS the server's page is drawn by (variants.css
 * `folds-arrival`, built from this), which knows no screen.
 */
export const FOLDS_ARRIVAL_QUERY =
  "(pointer: coarse) and (hover: none) and (width < 640px)";
