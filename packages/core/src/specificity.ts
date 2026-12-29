/**
 * How specific a complex selector is, by the selector parser the house
 * reads selectors with (`postcss-selector-parser`): asked by the page of
 * the rules an element matches, and by the stage host of the ones a class
 * is printed as.
 */

import {
  compare,
  type Specificity,
  selectorSpecificity,
} from "@csstools/selector-specificity";
import parser from "postcss-selector-parser";

export type { Specificity } from "@csstools/selector-specificity";

/** Above 0 where the first is the more specific, under 0 where the second is. */
export const compareSpecificity: (a: Specificity, b: Specificity) => number =
  compare;

const specificities = new Map<string, Specificity | null>();
/** A complex selector's specificity; null where the parser can't read it. */
export function specificityOf(selector: string): Specificity | null {
  let kept = specificities.get(selector);
  if (kept === undefined) {
    try {
      const [complex] = parser().astSync(selector).nodes;
      kept = complex ? selectorSpecificity(complex) : null;
    } catch {
      kept = null;
    }
    specificities.set(selector, kept);
  }
  return kept;
}

/** The specificity a rule has on an element by the complex selectors of its list that match it, the greatest; null for none, or one the parser can't read. */
export function specificityAmong(
  selectors: readonly string[]
): Specificity | null {
  const all = selectors.map(specificityOf);
  const told = all.filter((one) => one !== null);
  return told.length === all.length
    ? (told.toSorted(compare).at(-1) ?? null)
    : null;
}
