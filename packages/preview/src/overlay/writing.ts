/**
 * Whether the person is writing on this page: a text field of it, or the
 * host's composer over a card of it, holds their caret, and they opened it,
 * or typed in it, a moment ago. The hub holds
 * back the Send a page makes by itself once its last question is answered
 * for as long as they are (hub artifacts service `sendAnswered`), so a note
 * begun after the pick is finished before the page goes. One opened and left
 * alone holds it {@link STILL_MS}.
 */
/** How long a field may stand open with nothing typed in it and still count, ms: long enough to stop and think. Our call. */
const STILL_MS = 20_000;

const TEXT =
  "textarea,input:not([type]),input[type=text],input[type=search],input[type=email],input[type=url],input[type=tel],input[type=number],[contenteditable]:not([contenteditable=false])";

/** Who hears that the person began to write, or stopped (page.ts). */
let heard: (writing: boolean) => void = () => undefined;
let still: ReturnType<typeof setTimeout> | undefined;
let writing = false;
const say = (now: boolean) => {
  clearTimeout(still);
  if (now) {
    still = setTimeout(() => say(false), STILL_MS);
  }
  if (now !== writing) {
    writing = now;
    heard(now);
  }
};
const inText = (event: Event): boolean => {
  const [at] = event.composedPath();
  return event.isTrusted && at instanceof Element && at.matches(TEXT);
};
const begun = (event: Event) => {
  if (inText(event)) {
    say(true);
  }
};
const left = (event: Event) => {
  if (inText(event)) {
    say(false);
  }
};

/** `listener` hears it from now on. */
export const onWriting = (listener: (writing: boolean) => void): void => {
  heard = listener;
};

/** They write in the host's composer over a card of this page (card-writing.ts), or have done: heard as a field of the page's own is. */
export const writesOver = (now: boolean): void => say(now);

/**
 * Hears the fields in `root` from now on: the page's window, and the root a
 * decision page's cards are drawn in, which lets no word out of a focus that
 * moves within it.
 */
export const watchWriting = (root: Window | ShadowRoot): void => {
  root.addEventListener("focusin", begun, true);
  root.addEventListener("input", begun, true);
  root.addEventListener("focusout", left, true);
};
