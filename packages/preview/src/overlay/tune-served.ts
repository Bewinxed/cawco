/**
 * Which classes the page's sheets style an element by. Tailwind gives a
 * class a rule once its scan reads it, so one an element carries with no
 * rule is a class it has never read, and has its style only from the write
 * that makes it read.
 */

import { isA } from "@cawco/core/realm";
import { pageSheets, type Root } from "./tune-cascade";
import type { Steps } from "./tune-slices";

/** What a class's name goes on with: `.px-1` is no part of `.px-1\.5`. */
const GOES_ON = /^[\w\-\\\u0080-\u{10ffff}]/u;

/** Whether `selector` names a class as `written` (`.` and its name, escaped as a selector writes it). */
const names = (selector: string, written: string): boolean =>
  selector
    .split(written)
    .slice(1)
    .some((after) => !GOES_ON.test(after));

/** Takes out of `left` each class a rule of `list` names, those in its group rules and nested ones too. */
function* namedIn(list: CSSRuleList, left: Map<string, string>): Steps<void> {
  for (let index = 0; index < list.length && left.size > 0; index += 1) {
    yield;
    const rule = list.item(index);
    if (isA(rule, "CSSStyleRule")) {
      for (const [name, written] of left) {
        if (names(rule.selectorText, written)) {
          left.delete(name);
        }
      }
    }
    const inner = isA(rule, "CSSImportRule")
      ? rule.styleSheet && rulesOf(rule.styleSheet)
      : (rule as Partial<CSSGroupingRule> | null)?.cssRules;
    if (inner) {
      yield* namedIn(inner, left);
    }
  }
}

/** A sheet's rules; null for another origin's, which can't be read. */
const rulesOf = (sheet: CSSStyleSheet): CSSRuleList | null => {
  try {
    return sheet.cssRules;
  } catch {
    return null;
  }
};

/** Those of the classes `asked` no rule of `root`'s sheets names. */
export function* unservedSteps(
  root: Root,
  asked: Iterable<string>
): Steps<ReadonlySet<string>> {
  const left = new Map(
    [...asked].map((name) => [name, `.${CSS.escape(name)}`] as const)
  );
  for (const sheet of pageSheets(root)) {
    const rules = rulesOf(sheet);
    if (rules) {
      yield* namedIn(rules, left);
    }
  }
  return new Set(left.keys());
}
