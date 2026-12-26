/**
 * The few rules a word may call besides its own expression, and `andList` in
 * `@cawco/providers/names`. Each has its Swift twin written by
 * scripts/words-swift.ts (`HELPERS` there), which refuses a word that calls
 * anything else.
 */

/**
 * How many need whom: "1 needs you", and with what they are, "6 tasks
 * need you". Every count of what needs someone says it through this, so
 * its verb agrees once.
 */
export const needs = (n: number, who: string, what = ""): string =>
  `${n}${what === "" ? "" : ` ${what}`} ${n === 1 ? "needs" : "need"} ${who}`;

/** A whole number in two figures: 5 → "05". */
export const pad2 = (n: number): string => String(n).padStart(2, "0");

/** A sentence a person reads, kept to `max` characters and ending in "…" where it was cut. */
export const cutShort = (text: string, max: number): string =>
  text.length > max ? `${text.slice(0, max)}…` : text;

/** The end of a sentence a person reads, kept to `max` characters and opening in "…" where it was cut. */
export const cutShortTail = (text: string, max: number): string =>
  text.length > max ? `…${text.slice(-max)}` : text;

/** The last `count` of `lines` joined by `between`, opening in "…" where earlier lines were left out. */
export const lastLines = (
  lines: readonly string[],
  count: number,
  between: string
): string =>
  `${lines.length > count ? `…${between}` : ""}${lines.slice(-count).join(between)}`;

/** The last `max` characters of what a process wrote, and how many characters came before them. */
export interface Tail {
  cut: number;
  text: string;
}

/** A tail with nothing written yet. */
export const newTail = (): Tail => ({ cut: 0, text: "" });

/** `chunk` written after `tail`, which keeps only its last `max` characters and counts the rest as cut. */
export const writeTail = (tail: Tail, chunk: string, max: number): void => {
  const both = tail.text + chunk;
  if (both.length > max) {
    tail.cut += both.length - max;
    tail.text = both.slice(-max);
  } else {
    tail.text = both;
  }
};

/** A tail as a person reads it: opening in "… (N chars cut)" where the start of it was left out. */
export const saidTail = (tail: Tail): string =>
  tail.cut > 0 ? `… (${tail.cut} chars cut) ${tail.text}` : tail.text;

/** `text` with its first letter a capital, as a sentence starts. */
export const capitalised = (text: string): string =>
  text.charAt(0).toUpperCase() + text.slice(1);

/**
 * Clauses said as sentences, in order: each starts on a capital and they
 * are joined by full stops; an empty one drops out. The last keeps no stop
 * of its own, so the line it stands in ends it as its other lines end.
 */
export const sentences = (
  ...clauses: readonly (string | false | null | undefined)[]
): string =>
  clauses
    .filter((clause): clause is string => Boolean(clause))
    .map(capitalised)
    .join(". ");
