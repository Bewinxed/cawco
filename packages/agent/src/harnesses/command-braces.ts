/** A word's braces taken apart, as bash does before anything else in it: `r{m,}` is `rm r`, `{1..3}` is `1 2 3`. */
import { MOST_STEPS, MOST_WAYS, NUMBER, TooMuch } from "./command-words";

/** How many braces one word may open. */
// @limit measured: the end of each is looked for to the word's end, and 200 in a word of 60 KB take 0.4 s
const MOST_BRACES = 200;

/** What a word is read in: an escape, a quote or a `$` with its brackets whole, else one sign. */
const SIGNS =
  /\\[\s\S]|'[^']*'|"(?:\\[\s\S]|[^"\\])*"|\$\{(?:[^{}]|\{[^{}]*\})*\}|\$\((?:[^()]|\([^()]*\))*\)|[\s\S]/gu;
const RANGE = /^(-?\d+|[A-Za-z])\.\.(-?\d+|[A-Za-z])(?:\.\.-?\d+)?$/u;

/** What a range (`1..3`, `a..e`) counts through; none for one too long to be a command's name. */
const rangeOf = (inside: string): readonly string[] | undefined => {
  const [, first, last] = RANGE.exec(inside) ?? [];
  if (first === undefined || last === undefined) {
    return;
  }
  const numbers = NUMBER.test(first) && NUMBER.test(last);
  if (!numbers && (NUMBER.test(first) || NUMBER.test(last))) {
    return;
  }
  const at = (end: string) => (numbers ? Number(end) : end.charCodeAt(0));
  const [from, to] = [at(first), at(last)];
  const step = from <= to ? 1 : -1;
  const count = Math.min(Math.abs(to - from) + 1, MOST_WAYS);
  return Array.from({ length: count }, (_, index) => {
    const value = from + index * step;
    return numbers ? String(value) : String.fromCharCode(value);
  });
};

/** The parts of the brace opened at `at`, and where it closes; none where it doesn't. */
const braceAt = (
  signs: readonly string[],
  at: number
): { end: number; parts: readonly string[] } | undefined => {
  const parts = [""];
  let depth = 0;
  for (let end = at + 1; end < signs.length; end += 1) {
    const sign = signs[end] ?? "";
    if (sign === "}" && depth === 0) {
      return { end, parts };
    }
    if (sign === "," && depth === 0) {
      parts.push("");
      continue;
    }
    depth += Number(sign === "{") - Number(sign === "}");
    parts[parts.length - 1] += sign;
  }
};

/** Each word `text` writes. */
export const braced = (text: string): readonly string[] => {
  const signs: readonly string[] = text.match(SIGNS) ?? [];
  if (signs.filter((sign) => sign === "{").length > MOST_BRACES) {
    throw new TooMuch();
  }
  for (let at = signs.indexOf("{"); at >= 0; at = signs.indexOf("{", at + 1)) {
    const brace = braceAt(signs, at);
    const [only = "", ...more] = brace?.parts ?? [];
    const inside =
      more.length > 0 ? brace?.parts.flatMap(braced) : rangeOf(only);
    if (!(brace && inside)) {
      continue;
    }
    const before = signs.slice(0, at).join("");
    const after = braced(signs.slice(brace.end + 1).join(""));
    if (after.length * inside.length > MOST_STEPS) {
      throw new TooMuch();
    }
    return after.flatMap((end) => inside.map((one) => `${before}${one}${end}`));
  }
  return [text];
};
