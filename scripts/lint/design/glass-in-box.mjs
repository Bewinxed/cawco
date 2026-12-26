// house/glass-in-box: a bar's glass (BarGlass, an element marked
// `data-glass`) stands in an element that keeps its box, never directly in
// one drawn `display: contents`.
//
// A glass's items take their corners, size and washes through a style query
// on it (`glass-item:`, `@container style(--in-glass: yes)`). Safari 26.0 to
// 26.6 answer a style query only where the queried element's parent has a
// style, and read that style off the parent's renderer, which a `contents`
// element has none of (Style::Update::elementStyle, then
// StyleFeatureSchema::evaluate: no parent style, False;
// https://bugs.webkit.org/show_bug.cgi?id=301871, fixed in Safari 27).
// Drawn whole with its parents the item is right; restyled alone, by a
// press, it lost every `glass-item:` rule for good, and its highlight stood
// square-cornered in the round glass. The surface ladder's queries fail the
// same way (a chip's tile, a code well's ground, once each), and no rule
// holds those: what stands directly in a box is often another file's.
//
// Read in a file's markup, through its blocks, the snippets it renders there
// and a part's `child` snippet, which draws in the part's place. What a part
// of another file draws at its own top is held where that file names it.
import { eachNode } from "./model.mjs";

const BOXLESS = /(?<![\w-])contents(?![\w-])/u;

const attributeOf = (node, name) =>
  node.attributes?.find((a) => a.type === "Attribute" && a.name === name);

/** Whether `node`'s own classes draw it with no box, at some width or state. */
function isBoxless(model, node) {
  const classes = attributeOf(node, "class");
  return (
    classes !== undefined &&
    BOXLESS.test(model.text.slice(classes.start, classes.end))
  );
}

const isElement = (node) =>
  node.type === "RegularElement" || node.type === "SvelteElement";

const isGlass = (node) =>
  (node.type === "Component" && node.name === "BarGlass") ||
  (isElement(node) && attributeOf(node, "data-glass") !== undefined);

/** The markup a node holds: an element's children, a block's branches. */
const heldBy = (node) =>
  [
    "fragment",
    "body",
    "consequent",
    "alternate",
    "fallback",
    "pending",
    "then",
    "catch",
  ].flatMap((key) => (node[key]?.type === "Fragment" ? node[key].nodes : []));

/** The name a `{@render name()}` draws. */
function renderedName({ expression }) {
  const call =
    expression.type === "ChainExpression" ? expression.expression : expression;
  return call.callee?.name;
}

/** The nodes that stand where `node` does, when it draws no box of its own. */
function throughOf(model, node, snippets) {
  if (node.type === "RenderTag") {
    const drawn = snippets.get(renderedName(node));
    return drawn ? heldBy(drawn) : [];
  }
  if (node.type === "SnippetBlock") {
    return [];
  }
  if (isElement(node)) {
    return isBoxless(model, node) ? heldBy(node) : [];
  }
  if (node.type === "Component" && !isBoxless(model, node)) {
    return heldBy(node)
      .filter(
        (one) => one.type === "SnippetBlock" && one.expression.name === "child"
      )
      .flatMap(heldBy);
  }
  return heldBy(node);
}

/** The findings of house/glass-in-box in a file. */
export function glassesInBoxes(model) {
  if (model.kind !== "svelte") {
    return [];
  }
  const boxless = [];
  const snippets = new Map();
  eachNode(model, (node) => {
    if (node.type === "SnippetBlock") {
      snippets.set(node.expression.name, node);
    } else if (
      (isElement(node) || node.type === "Component") &&
      isBoxless(model, node)
    ) {
      boxless.push(node);
    }
  });
  const findings = new Map();
  const seen = new Set();
  const read = (nodes) => {
    for (const node of nodes) {
      if (seen.has(node)) {
        continue;
      }
      seen.add(node);
      if (isGlass(node)) {
        findings.set(node.start, {
          start: node.start,
          end: node.start + 1 + node.name.length,
          message:
            "A bar's glass directly in an element with no box (`contents`): in Safari 26 its items lose the glass's corners at the first press. Take that element away (an attachment or a mark goes on the glass itself), or let it keep its box (scripts/lint/design/glass-in-box.mjs).",
        });
      } else {
        read(throughOf(model, node, snippets));
      }
    }
  };
  for (const node of boxless) {
    read(heldBy(node));
  }
  return [...findings.values()];
}
