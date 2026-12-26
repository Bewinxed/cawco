/**
 * Which way words run, by their first letter, as `dir="auto"` reads an
 * element's: for what the browser can't read itself, a table by its cells
 * (ui/markdown) or a field by its words outside backticks (MentionField).
 */

/** The first letter is one of a script written right to left (Unicode's bidi classes R and AL). */
const RIGHT_TO_LEFT =
  /^\P{L}*[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFF\u{10800}-\u{10FFF}\u{1E800}-\u{1EFFF}]/u;
const LETTER = /\p{L}/u;

/** `words`' direction; null where they hold no letter to say one. */
export const directionOf = (words: string): "ltr" | "rtl" | null => {
  if (RIGHT_TO_LEFT.test(words)) {
    return "rtl";
  }
  return LETTER.test(words) ? "ltr" : null;
};
