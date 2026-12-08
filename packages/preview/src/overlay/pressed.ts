/**
 * Whether the person pressed something in this page just now: the
 * browser's transient user activation (HTML "user activation",
 * `navigator.userActivation.isActive`), which only a real press, click or
 * key gives a window, never a script, and which lasts a few seconds
 * (Chromium's and Firefox's 5 s), so a note kept once typing pauses or a
 * dial kept once it rests still counts. Every pick, answer, note and Send a
 * page writes asks it (artifact.ts `write`, `send`): what is kept is the
 * person's alone (the owner, 2026-12-08: "Only my presses").
 *
 * Read through the getter as it stood when the overlay loaded, before any
 * script of the page's (core `injectOverlay` puts the overlay first), so a
 * page that replaces `navigator.userActivation` later changes nothing. A
 * browser without it (before Safari 16.4 or Firefox 120) keeps nothing.
 */

const activation = (navigator as Navigator & { userActivation?: object })
  .userActivation;
const isActive =
  activation &&
  Object.getOwnPropertyDescriptor(
    Object.getPrototypeOf(activation) as object,
    "isActive"
  )?.get?.bind(activation);

/** The person pressed, clicked or keyed in this page within the last few seconds. */
export const pressedNow = (): boolean => isActive?.() === true;

/** What a write or a Send no press of the person's made is refused with. */
export const NOT_PRESSED =
  "Only the person's own press, click or key writes a page's answers.";
