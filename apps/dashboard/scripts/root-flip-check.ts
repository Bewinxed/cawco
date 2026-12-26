/**
 * Part of `bun run check`: a word the page writes on html, body or the
 * shell (an attribute, a class, a state such as `:hover`) restyles only the
 * boxes it styles. So a rule that styles one of the three under such a word
 * sets no custom property there, one that styles html reads no `var()`, and
 * one that styles a box inside them finds it by more than its `data-slot`.
 *
 * Every element in the document descends from those three. A custom
 * property that inherits, set on one of them under such a word, changes
 * for every element when the word comes or goes: `:root[data-scrim~="open"]`
 * set the screen edges' `--edge-*` on the root (app.css), and opening a
 * sheet or a scrim, closing it and its removal each restyled 3,600 elements
 * at 29 tabs, 355ms a flip in WebKit, 40ms in Firefox. Registered
 * `inherits: false`, WebKit and Firefox restyled the boxes that read them
 * alone (5ms, 4ms), but Chromium still restyled every element under the box
 * whose registered property changed, literal or not, wherever the page has
 * a `::selection` rule (2,004 of a 2,000-row body; outputs'
 * blink-registered-noninherited-subtree-restyle.html, work item 01a3cc2e),
 * and every element in the document whenever html's own style read a
 * `var()` and changed (2,010; a literal background: 4). html's and body's
 * edge colours are literals per state for that (scripts/screen-edges.ts);
 * the registered `--edge-*` stand on the two strips alone.
 *
 * Blink restyles whatever a rule under the word could style, filed by a
 * class or an attribute's name, never its value. `:root[data-kit-sheet]
 * [data-slot="edge-bottom"]` was so every element with a `data-slot`: the
 * mark of each sheet, put on and taken off, restyled 1,202 of a session's
 * 2,879 elements (21ms in Chromium), and 10 (0.7ms) once the strip was found
 * by an attribute of its own (`data-screen-edge`).
 *
 * The colour scheme's own words (`.dark`, `[data-scheme]`) are the one
 * exception: a scheme flip changes every colour token, which every element
 * reads, so it restyles the document by design.
 *
 * A rule is caught when one of its selectors styles html, body or the
 * shell (its last compound is `:root`, `html`, `body` or
 * `[data-slot="shell"]`) and a compound naming one of them carries anything
 * more than the name: `:root[data-x]`, `html.y`, `:root[data-x] body`; or
 * when it styles another element, under such a compound, named by its
 * `data-slot` and nothing else (lib/house-css.ts `named`).
 * At-rules around it (a viewport `@media`) are no word the page writes and
 * are not read. It reads the CSS the build ships (lib/house-css.ts).
 *
 * Prints `file:line: selector --property` per declaration, `file:line:
 * selector` per rule that finds its box by a slot; exits 1 on any.
 */
import selectorParser, { type Selector } from "postcss-selector-parser";
import {
  compoundsOf,
  fullSelector,
  named,
  placedOnce,
  readHouseCss,
  styleRules,
} from "./lib/house-css";

/** The words of the colour scheme, whose flip restyles every element by design. */
const SCHEME_CLASSES = new Set(["dark"]);
const SCHEME_ATTRIBUTES = new Set(["data-scheme"]);
const SHELL = "shell";

type SelectorNode = selectorParser.Node;

/** Whether a compound names html, body or the shell. */
const namesTop = (compound: SelectorNode[]): boolean =>
  compound.some(
    (node) =>
      (node.type === "pseudo" && node.value.toLowerCase() === ":root") ||
      (node.type === "tag" &&
        ["html", "body"].includes(node.value.toLowerCase())) ||
      (node.type === "attribute" &&
        node.attribute === "data-slot" &&
        node.value === SHELL)
  );

/** Whether a node of a top compound is one of the scheme's words, or a `:not()`/`:is()`/`:where()` of only those. */
const isScheme = (node: SelectorNode): boolean => {
  if (node.type === "class") {
    return SCHEME_CLASSES.has(node.value);
  }
  if (node.type === "attribute") {
    return SCHEME_ATTRIBUTES.has(node.attribute);
  }
  return (
    node.type === "pseudo" &&
    [":not", ":is", ":where"].includes(node.value.toLowerCase()) &&
    node.nodes.every((inner) => inner.nodes.every(isScheme))
  );
};

/** Whether a node of a top compound only names it (`:root`, `html`, `body`, the shell's slot). */
const onlyNames = (node: SelectorNode): boolean =>
  node.type === "universal" || namesTop([node]);

/** Whether a compound carries a word written on html, body or the shell. */
const carriesWord = (compound: SelectorNode[]): boolean =>
  namesTop(compound) &&
  compound.some((node) => !(onlyNames(node) || isScheme(node)));

/** Whether one complex selector finds a box by its `data-slot` alone, under a word written on html, body or the shell. */
function findsBySlot(selector: Selector): boolean {
  const compounds = compoundsOf(selector);
  const subject = compounds.at(-1) ?? [];
  return (
    subject.some(
      (node) => node.type === "attribute" && node.attribute === "data-slot"
    ) &&
    !namesTop(subject) &&
    !named(subject, () => false) &&
    compounds.some(carriesWord)
  );
}

/** Whether one complex selector styles html, body or the shell under a word written on one of them. */
function flips(selector: Selector): boolean {
  const compounds = compoundsOf(selector);
  const subject = compounds.at(-1) ?? [];
  // A pseudo-element of html (`:root::view-transition-old(root)`) is a box
  // of its own, not html.
  const pseudoElement = subject.some(
    (node) => node.type === "pseudo" && node.value.startsWith("::")
  );
  if (!namesTop(subject) || pseudoElement) {
    return false;
  }
  return compounds.some(carriesWord);
}

/** The selectors of a list `picks` takes. */
const selectorsThat = (
  picks: (selector: Selector) => boolean,
  list: string
): string[] => {
  const out: string[] = [];
  selectorParser((root) => {
    for (const selector of root.nodes) {
      if (picks(selector)) {
        out.push(selector.toString().trim());
      }
    }
  }).processSync(list);
  return out;
};

const house = await readHouseCss();
const VAR = /\bvar\(/u;

/** Whether a selector's subject is html. */
const stylesHtml = (selector: string): boolean => {
  let html = false;
  selectorParser((root) => {
    const [only] = root.nodes;
    const subject = only ? (compoundsOf(only).at(-1) ?? []) : [];
    html = subject.some(
      (node) =>
        (node.type === "pseudo" && node.value.toLowerCase() === ":root") ||
        (node.type === "tag" && node.value.toLowerCase() === "html")
    );
  }).processSync(selector);
  return html;
};

interface Hit {
  file: string;
  line: number;
  text: string;
}
const hits: Hit[] = [];
for (const sheet of house.sheets) {
  for (const rule of styleRules(sheet.root)) {
    const declarations = rule.nodes.flatMap((node) =>
      node.type === "decl" ? [node] : []
    );
    if (declarations.length === 0) {
      continue;
    }
    const selector = fullSelector(rule);
    for (const text of selectorsThat(findsBySlot, selector)) {
      for (const place of sheet.places(rule, selector)) {
        hits.push({ ...place, text });
      }
    }
    for (const flipped of selectorsThat(flips, selector)) {
      const html = stylesHtml(flipped);
      const wrong = declarations.filter(
        (decl) => decl.prop.startsWith("--") || (html && VAR.test(decl.value))
      );
      for (const place of wrong.length > 0
        ? sheet.places(rule, selector)
        : []) {
        for (const decl of wrong) {
          hits.push({
            ...place,
            text: decl.prop.startsWith("--")
              ? `${flipped} ${decl.prop}`
              : `${flipped} ${decl.prop}: ${decl.value}`,
          });
        }
      }
    }
  }
}

const unique = placedOnce(hits, (h) => h.text);
if (unique.length > 0) {
  console.error(
    `root-flip: ${unique.length} rule(s) under a word written on html, body or the shell set a custom property there, read var() on html, or find a box by its data-slot alone, so in Chromium each flip restyles the page:`
  );
  for (const h of unique) {
    console.error(`  ${h.file}:${h.line}: ${h.text}`);
  }
  console.error(
    "Set the property on the element that reads it, under the same word (app.css's screen edges: `:root[…] [data-screen-edge]`), give html and body literal values per state (scripts/screen-edges.ts), and find a box by a class or an attribute of its own (apps/dashboard/scripts/root-flip-check.ts)."
  );
  process.exit(1);
}
console.log(
  `root-flip: no word written on html, body or the shell sets a custom property there, reads var() on html or finds a box by its data-slot alone (${house.sheets.length} sheets)`
);
