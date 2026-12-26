/**
 * Part of `bun run check`: a rule that picks an element by the sibling before
 * it (`+`, `~`) names one of the two by something of its own: a class, an id,
 * or an attribute other than `data-slot`, which nearly every element carries.
 *
 * When a child is put in or taken out, Blink restyles whatever any sibling
 * rule could style under the children beside it. It files the rule by the
 * left side's class, id or attribute name, never the attribute's value, and
 * under every element where the left side has none; and it reaches every
 * element that carries the right side's name, in the whole subtree of the
 * sibling, whatever else the selector asks. So `.file-meta span + span` and
 * `[data-slot="command-group"] + [data-slot="command-group"]`, of a file's
 * page and the composer's `/` menu, had each dialog, sheet and scrim restyle
 * the page beside it: 2,315 of a session's 2,879 elements as one was put in
 * and again as it was taken out, 31 ms each in Chromium, against 1 element
 * and under 0.1 ms with both named. WebKit restyles nothing for either.
 *
 * A rule is caught when neither side names its element: the left compound no
 * class, id or attribute but `data-slot`; the styled one none either, and no
 * tag but the two that say nothing (`div`, `span`). `li + li` stands: it
 * reaches the page's list items alone. A `:has()` asks of others, and is not
 * read. It reads the CSS the build ships (lib/house-css.ts).
 *
 * Prints `file:line: selector` per rule; exits 1 on any.
 */
import selectorParser, { type Selector } from "postcss-selector-parser";
import {
  alternatives,
  compoundsOf,
  fullSelector,
  named,
  type Place,
  placedOnce,
  readHouseCss,
  styleRules,
} from "./lib/house-css";

// Read at run time beyond its imports (lib/house-css.ts); check.ts keys the
// check on them.
export const checkReads = ["apps/dashboard/", "node_modules/", "packages/"];

/** The two tags that say nothing of what they hold. */
const PLAIN_TAGS = new Set(["div", "span"]);

/** Whether a selector steps to a sibling from one that names nothing. */
function stepsFromCommon(selector: Selector): boolean {
  const compounds = compoundsOf(selector);
  const steps = selector.nodes.filter((node) => node.type === "combinator");
  return (
    steps.some(
      (step, at) =>
        ["+", "~"].includes(step.value.trim()) &&
        !named(compounds[at] ?? [], () => false)
    ) ||
    compounds.flat().some((node) => alternatives(node).some(stepsFromCommon))
  );
}

/** The selectors of a list that reach common elements from common siblings. */
const reaching = (list: string): string[] => {
  const out: string[] = [];
  selectorParser((root) => {
    for (const selector of root.nodes) {
      const styled = compoundsOf(selector).at(-1) ?? [];
      if (
        stepsFromCommon(selector) &&
        !named(styled, (tag) => !PLAIN_TAGS.has(tag))
      ) {
        out.push(selector.toString().trim());
      }
    }
  }).processSync(list);
  return out;
};

const house = await readHouseCss();
const hits: (Place & { text: string })[] = [];
for (const sheet of house.sheets) {
  for (const rule of styleRules(sheet.root)) {
    if (!/[+~]/u.test(rule.selector)) {
      continue;
    }
    const selector = fullSelector(rule);
    for (const text of reaching(selector)) {
      for (const place of sheet.places(rule, selector)) {
        hits.push({ ...place, text });
      }
    }
  }
}

const unique = placedOnce(hits, (hit) => hit.text);
if (unique.length > 0) {
  console.error(
    `common-sibling: ${unique.length} rule(s) pick an element by the sibling before it and name neither, so in Chromium a child put in anywhere restyles the page beside it:`
  );
  for (const hit of unique) {
    console.error(`  ${hit.file}:${hit.line}: ${hit.text}`);
  }
  console.error(
    "Name the elements by a class or an attribute of their own (`.file-fact + .file-fact`, `[data-command-group] + [data-command-group]`) (apps/dashboard/scripts/common-sibling-check.ts)."
  );
  process.exit(1);
}
console.log(
  `common-sibling: every rule that steps to a sibling names it or the one before (${house.sheets.length} sheets)`
);
