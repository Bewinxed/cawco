/**
 * Rules that test an element's class attribute as text (`[class*="p-"]`,
 * `[class^="icon-"]`), as tailwind-super-corners' base rules do: a write
 * that adds a class to an element, or takes one off, can make such a rule
 * match or stop matching it by the class's name alone, whatever the class's
 * own declarations say. Drawing those declarations inline doesn't show that,
 * so where a write's class text turns a test on an element Tune reads what
 * the element and what it holds compute with the class there
 * (tune.ts `classTextOn`).
 *
 * The tests are read off the page's own sheets (a document's or a shadow
 * root's, never Tune's adopted ones), once per build of its probe sheet: a
 * test is a test wherever it stands in a selector, the subject's compound or
 * an ancestor's, so one that turns says a read is due. A rule that names the
 * class itself (`:has(.x)`, `.x + .y`) or tests a sibling's text is no test
 * here.
 */

/** One test of a class attribute's text: its operator (`*` for `*=`, `` for `=`) and value, folded where it takes the `i` flag. */
export interface ClassTest {
  folded: boolean;
  op: "" | "~" | "|" | "^" | "$" | "*";
  value: string;
}

/** An attribute selector on `class` with a value: `[class*="p-"]`, `[class~=x i]`. */
const TEST =
  /\[\s*class\s*([~|^$*]?)=\s*(?:"((?:\\.|[^"\\])*)"|'((?:\\.|[^'\\])*)'|([^\s\]]+))\s*([iIsS])?\s*\]/gu;
/** A CSS escape of one character (`\:`), as a selector's value writes it. */
const ESCAPED = /\\(.)/gu;
const SPACE = /\s+/u;

/** Every class test a selector makes, in its order. */
export const testsIn = (selector: string): ClassTest[] =>
  selector.includes("class")
    ? [...selector.matchAll(TEST)].map((one) => ({
        op: (one[1] ?? "") as ClassTest["op"],
        value: (one[2] ?? one[3] ?? one[4] ?? "").replace(ESCAPED, "$1"),
        folded: one[5]?.toLowerCase() === "i",
      }))
    : [];

/** Whether a class attribute of text `text` passes `test`, as the selector reads it. */
export function passes(test: ClassTest, text: string): boolean {
  const said = test.folded ? text.toLowerCase() : text;
  const value = test.folded ? test.value.toLowerCase() : test.value;
  switch (test.op) {
    case "":
      return said === value;
    case "~":
      return value !== "" && said.split(SPACE).includes(value);
    case "|":
      return said === value || said.startsWith(`${value}-`);
    case "^":
      return value !== "" && said.startsWith(value);
    case "$":
      return value !== "" && said.endsWith(value);
    case "*":
      return value !== "" && said.includes(value);
  }
}

/** Whether one of `tests` passes the class text `before` and not `after`, or the other way. */
export const turnsAny = (
  tests: readonly ClassTest[],
  before: string,
  after: string
): boolean =>
  tests.some((test) => passes(test, before) !== passes(test, after));

/** The tests of every style rule in `rules`, its nested and grouped rules and its imports' too, into `out`, each once. */
function testsOfRules(rules: CSSRuleList, out: Map<string, ClassTest>): void {
  for (const rule of rules) {
    if ("selectorText" in rule && typeof rule.selectorText === "string") {
      for (const test of testsIn(rule.selectorText)) {
        out.set(`${test.op}=${test.value}${test.folded ? " i" : ""}`, test);
      }
    }
    if ("styleSheet" in rule && rule.styleSheet) {
      testsOfSheet(rule.styleSheet as CSSStyleSheet, out);
    }
    if ("cssRules" in rule && rule.cssRules) {
      testsOfRules(rule.cssRules as CSSRuleList, out);
    }
  }
}

/** A sheet's tests ({@link testsOfRules}); none of one whose rules another origin keeps. */
function testsOfSheet(sheet: CSSStyleSheet, out: Map<string, ClassTest>): void {
  let rules: CSSRuleList;
  try {
    rules = sheet.cssRules;
  } catch {
    return;
  }
  testsOfRules(rules, out);
}

/** The class tests of every rule `root`'s own sheets hold, read once per `version` (a build of its probe sheet: the sheets as they stand). */
const read = new WeakMap<object, ClassTest[]>();
export function classTests(
  root: Document | ShadowRoot,
  version: object
): ClassTest[] {
  const had = read.get(version);
  if (had) {
    return had;
  }
  const out = new Map<string, ClassTest>();
  for (const sheet of root.styleSheets) {
    testsOfSheet(sheet, out);
  }
  const tests = [...out.values()];
  read.set(version, tests);
  return tests;
}
