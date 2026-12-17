// house/spread-keeps-class: an element that draws a component's part keeps
// the class and the style the component was given.
//
// A kit part hands what it was given to its `child` snippet
// (`{#snippet child({ props })}`), and the element in the snippet spreads
// it. Svelte takes an element's attributes in order, so a `class` or a
// `style` written after the spread replaces the one the spread carried:
// `class="isolate"` after `{...own(props)}` took the whole surface off every
// popover of New Session, which opened unpainted and a chip wide (125a63408d,
// 2026-12-17).
//
// What the rule reads: an element's `class` or `style` written after a spread
// of the snippet's own `props`, where the component round the snippet is
// given that attribute and the element's own does not read it back
// (`props.class`, `own(props).class`). A class on a part that was given none
// replaces nothing, and a `style:` or `class:` directive adds to the spread's.
import { eachNode, parentOf, walk } from "./model.mjs";

const CARRIED = ["class", "style"];

const attributeOf = (tag, name) =>
  tag.attributes?.find((one) => one.type === "Attribute" && one.name === name);

/** Whether `node` names the variable `name`. */
function names(node, name) {
  let found = false;
  walk(node, (one) => {
    if (one.type === "Identifier" && one.name === name) {
      found = true;
    }
  });
  return found;
}

/** Whether `attribute` reads `.<its name>` off anything. */
function readsBack(attribute) {
  let found = false;
  walk(attribute, (one) => {
    if (
      one.type === "MemberExpression" &&
      one.property.type === "Identifier" &&
      one.property.name === attribute.name
    ) {
      found = true;
    }
  });
  return found;
}

/** What a snippet calls the `props` it is handed, and the component round it. */
function handed(model, snippet) {
  const [pattern] = snippet.parameters;
  const held =
    pattern?.type === "ObjectPattern"
      ? pattern.properties.find((one) => one.key?.name === "props")?.value
      : null;
  let up = parentOf(model, snippet);
  if (up?.type === "Fragment") {
    up = parentOf(model, up);
  }
  return held?.type === "Identifier" && up?.type === "Component"
    ? { props: held.name, component: up }
    : null;
}

export function spreadKeepsClass(model) {
  if (model.kind !== "svelte") {
    return [];
  }
  const findings = [];
  eachNode(model, (snippet) => {
    if (snippet.type !== "SnippetBlock") {
      return;
    }
    const from = handed(model, snippet);
    const given = from
      ? CARRIED.filter((name) => attributeOf(from.component, name))
      : [];
    if (given.length === 0) {
      return;
    }
    walk(snippet.body, (tag) => {
      const spread =
        tag.attributes?.findIndex(
          (one) =>
            one.type === "SpreadAttribute" && names(one.expression, from.props)
        ) ?? -1;
      if (spread < 0) {
        return;
      }
      for (const name of given) {
        const own = attributeOf(tag, name);
        if (own && tag.attributes.indexOf(own) > spread && !readsBack(own)) {
          findings.push({
            start: own.start,
            end: own.end,
            message: `This \`${name}\` replaces the one ${from.component.name} was given, which the spread before it carries. Keep both: ${name === "class" ? `\`class={["…", ${from.props}.class]}\`` : `a \`style:\` directive for each property, which adds to the spread's`} (scripts/lint/design/spread-keeps-class.mjs).`,
          });
        }
      }
    });
  });
  return findings;
}
