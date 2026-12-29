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
 * The tests are read as the build of the probe sheet walks the page's rules
 * (tune-cascade.ts), each with the rules that make it: a test is a test
 * wherever it stands in a selector, the subject's compound or an ancestor's,
 * so one that turns says a read of what those rules move is due. A rule that names the
 * class itself (`:has(.x)`, `.x + .y`) or tests a sibling's text is no test
 * here.
 */

/** One test of a class attribute's text: its operator (`*` for `*=`, `` for `=`) and value, folded where it takes the `i` flag, and the rules that make it. */
export interface ClassTest {
  folded: boolean;
  op: "" | "~" | "|" | "^" | "$" | "*";
  /** Each rule's whole selector, with the names it declares. */
  readonly rules: { names: readonly string[]; selector: string }[];
  value: string;
}

/** An attribute selector on `class` with a value: `[class*="p-"]`, `[class~=x i]`. */
const TEST =
  /\[\s*class\s*([~|^$*]?)=\s*(?:"((?:\\.|[^"\\])*)"|'((?:\\.|[^'\\])*)'|([^\s\]]+))\s*([iIsS])?\s*\]/gu;
/** An attribute a selector tests, by its name: `[aria-checked="true"]`, `:has([data-slot=lead])`; never a bracket a class's name escapes (`.\[\&\>svg\]`). */
const TESTED = /(?<!\\)\[\s*(?:[\w*-]*\|)?([\w-]+)/gu;
/** A CSS escape of one character (`\:`), as a selector's value writes it. */
const ESCAPED = /\\(.)/gu;
const SPACE = /\s+/u;

/** Every class test a selector makes, in its order. */
const testsIn = (selector: string): ClassTest[] =>
  selector.includes("class")
    ? [...selector.matchAll(TEST)].map((one) => ({
        rules: [],
        op: (one[1] ?? "") as ClassTest["op"],
        value: (one[2] ?? one[3] ?? one[4] ?? "").replace(ESCAPED, "$1"),
        folded: one[5]?.toLowerCase() === "i",
      }))
    : [];

/** Whether a class attribute of text `text` passes `test`, as the selector reads it. */
function passes(test: ClassTest, text: string): boolean {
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

/** Those of `tests` that pass the class text `before` and not `after`, or the other way. */
export const turnedTests = (
  tests: readonly ClassTest[],
  before: string,
  after: string
): ClassTest[] =>
  tests.filter((test) => passes(test, before) !== passes(test, after));

/** Each attribute a selector tests, as HTML names it. */
export const attributesIn = (selector: string): string[] =>
  selector.includes("[")
    ? [...selector.matchAll(TESTED)].map(([, name = ""]) => name.toLowerCase())
    : [];

/** The class tests the rules of a build make, each once with every rule that makes it. */
export class ClassTests {
  private readonly byText = new Map<string, ClassTest>();

  /** A rule's tests: its whole selector (the ones it nests in as well), and the names it declares. */
  add(selector: string, names: readonly string[]): void {
    for (const test of testsIn(selector)) {
      const key = `${test.op}=${test.value}${test.folded ? " i" : ""}`;
      const had = this.byText.get(key) ?? test;
      this.byText.set(key, had);
      had.rules.push({ names, selector });
    }
  }

  all(): ClassTest[] {
    return [...this.byText.values()];
  }
}
