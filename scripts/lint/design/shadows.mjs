// house/shadow-from-ladder: every shadow the product draws is the surface
// ladder's (the owner's pick, Rebuilt v2, 2026-12-09: Fluid
// Functionalism's drops, one more a level; tokens.css `--lift-shadow`,
// `--float-shadow`, `--float-shadow-arrow`, always a box-shadow). The CSS
// half is Biome's (scripts/lint/shadow-from-ladder.grit, over every
// stylesheet and `<style>`); this is the markup and script half:
//
// - a class whose CSS (Tailwind's, or a utility of the theme's) lays a
//   shadow outside the ladder: `shadow-lg`, `drop-shadow-md`,
//   `[box-shadow:0_4px_8px_…]`;
// - an inline style that does (`style:box-shadow`, `style="box-shadow: …"`,
//   a custom property named for a shadow), and a script's `boxShadow`,
//   `textShadow` or `filter` set to one;
// - an SVG drop written by hand (`feDropShadow`, `feGaussianBlur`): the
//   ladder's drops as a filter are motion/ladder-cast's alone;
// - the retired recipe's names (`--edge-contact`, `--edge-step`,
//   `--edge-tier`, `--edge-flow-shadow`, `--edge-float-shadow`,
//   `--edge-float-drop`), anywhere.
//
// What is no elevation stands, as in the grit rule: a ring or a hairline (no
// blur, an offset of a pixel at most), and the recess's inner shades
// (`--sunk`, `--sunk-top`, `--sunk-even`). A material drawn inside an edge
// is no shadow either: the Tune overlay's glass rim and lens
// (packages/preview tune-marks.ts `--glass-rim`, `--glass-lens`).
//
// house/shadow-in-script-css holds the same set over CSS written as a
// string in packages/preview and packages/agent (a shadow root's sheet, a
// page's style), where no Biome rule reads: each `box-shadow`,
// `text-shadow`, `filter` or shadow-named custom property declared there.
import { sitesOf, unwrap } from "./classes.mjs";
import { eachNode } from "./model.mjs";
import { declarationsOf } from "./tailwind.mjs";

/** The one module that writes the ladder's drops as SVG filter primitives. */
const CAST_AUTHOR = "src/lib/platform/motion/ladder-cast.ts";

/** A custom property named for a shadow: a word of its name. */
const SHADOW_NAME =
  /^--(?:[a-z\d]+-)*(?:shadow|drop|lift|sunk|halo|glow|cast)(?:-[\w-]*)?$/u;
/** A colour in a value: a shadow's layer carries one, a length does not. */
const COLOUR =
  /#[\da-f]{3,8}\b|\b(?:rgba?|hsla?|hwb|oklch|oklab|lab|lch|color|light-dark|color-mix)\(|var\(--(?:color-[\w-]+|(?:[a-z\d]+-)*ink(?:-[\w-]+)?)\)|\bcurrentcolor\b/iu;
/** The properties that lay a shadow. */
const SHADOW_PROPERTIES = new Set([
  "box-shadow",
  "text-shadow",
  "filter",
  "-webkit-filter",
]);
/** The script names of those properties. */
const SCRIPT_PROPERTIES = new Set([
  "boxShadow",
  "textShadow",
  "filter",
  "webkitFilter",
]);

const RETIRED =
  /--edge-(?:contact|step|tier|flow-shadow|float-shadow|float-drop)(?![\w-])/u;
const HAND_DROP = /drop-shadow\(|<fe(?:DropShadow|GaussianBlur)\b/u;

/**
 * A length past a hairline: two pixels or more, any other unit's non-zero,
 * or a length worked out. A variable says nothing of what it holds: its own
 * declaration is judged where it is made.
 */
const BIG =
  /^(?:-?(?:[2-9]|[1-9]\d+)(?:\.\d+)?(?:px)?|-?1\.\d*[1-9]\d*(?:px)?|-?[\d.]*[1-9][\d.]*(?:r?em|ch|ex|lh)|(?:calc|min|max|clamp)\(.*)$/u;
/** A length that is not zero (a blur), or one worked out. */
const NONZERO = /^(?:-?[\d.]*[1-9][\d.]*[a-z%]*|(?:calc|min|max|clamp)\(.*)$/u;
const LAYER_START = /(?:^|[,:])\s*/gu;
/** A function whose arguments are no lengths of a layer: a colour's. */
const COLOUR_FUNCTION = /^(?!(?:calc|min|max|clamp|var)\()[a-z-]+\(/u;
const TOKEN = /^\s*([^\s,]+)/u;
const INSET = /^inset\s+/u;
const SPACE_NEXT = /^\s/u;
/** A style declaration's property and its value, split at its first colon. */
const FIRST_COLON = /:(.*)/su;

/** Whether a CSS value lays a layer that lifts a piece: a blur, or an offset past a pixel. */
function liftsLayer(value) {
  for (const start of value.matchAll(LAYER_START)) {
    let rest = value.slice(start.index + start[0].length);
    const inset = INSET.exec(rest);
    if (inset) {
      rest = rest.slice(inset[0].length);
    }
    const tokens = [];
    for (let i = 0; i < 3; i += 1) {
      const m = TOKEN.exec(rest);
      // Each length is followed by a space, the last by a space, a comma or the end.
      if (!m || (i < 2 && !SPACE_NEXT.test(rest.slice(m[0].length)))) {
        break;
      }
      tokens.push(m[1]);
      rest = rest.slice(m[0].length);
    }
    if (tokens.length < 3) {
      continue;
    }
    const [x, y, blur] = tokens;
    // A layer starts on a length (or on the colour, which comes first or
    // last): a colour function's own channels are no layer.
    if (COLOUR_FUNCTION.test(x)) {
      continue;
    }
    if (BIG.test(x) || BIG.test(y) || NONZERO.test(blur)) {
      return true;
    }
  }
  return false;
}

/** What is off the ladder in a shadow value, said for a finding, or null. */
function offLadder(value) {
  if (RETIRED.test(value)) {
    return "names the retired edge shadows";
  }
  if (value.includes("drop-shadow(")) {
    return "casts a drop-shadow() of its own";
  }
  return liftsLayer(value) ? "lays a shadow of its own" : null;
}

const ADVICE =
  "Every shadow is the surface ladder's, as a box-shadow: a piece a step up takes `edge-flow` or var(--lift-shadow), a float `edge-float` or var(--float-shadow), a shape a box can't follow casts from a box of its own (`lift-layer`; a float's arrow, `layer-arrow`), a recess var(--sunk), var(--sunk-top) or var(--sunk-even). No shadow is a filter. A ring or a hairline (no blur) stands.";

/**
 * Whether a declaration lays a shadow: a shadow's property, or a custom
 * property named for one whose value carries a colour (a length named
 * `--cast-h` or `--snap-drop` is none).
 */
const laysShadow = (property, value = "") =>
  SHADOW_PROPERTIES.has(property) ||
  (SHADOW_NAME.test(property) && COLOUR.test(value));

/** A string value's text, or null. */
function textOf(node) {
  const n = unwrap(node);
  if (n?.type === "Literal" && typeof n.value === "string") {
    return n.value;
  }
  if (n?.type === "TemplateLiteral") {
    return n.quasis.map((q) => q.value.cooked ?? "").join(" ");
  }
  return null;
}

/** A Svelte attribute's or directive's text, where it is written as text or one string. */
function attributeText(value) {
  if (value === true || value === null || value === undefined) {
    return null;
  }
  const parts = Array.isArray(value) ? value : [value];
  return parts
    .map((part) =>
      part.type === "Text" ? part.data : (textOf(part.expression) ?? "")
    )
    .join("");
}

/** Each declaration of a `style` attribute's text. */
const declarations = (style) =>
  style
    .split(";")
    .map((d) => d.split(FIRST_COLON))
    .filter((d) => d.length >= 2)
    .map(([property, value]) => ({
      property: property.trim(),
      value: value.trim(),
    }));

/** A Svelte style directive's or style attribute's shadows off the ladder. */
function styleFindings(node) {
  if (node.type === "StyleDirective") {
    const text = attributeText(node.value);
    const said =
      text !== null && laysShadow(node.name, text) ? offLadder(text) : null;
    return said ? [{ node, said: `style:${node.name} ${said}` }] : [];
  }
  if (node.type !== "Attribute" || node.name !== "style") {
    return [];
  }
  const text = attributeText(node.value);
  return (text === null ? [] : declarations(text)).flatMap((d) => {
    const said = laysShadow(d.property, d.value) ? offLadder(d.value) : null;
    return said ? [{ node, said: `style's ${d.property} ${said}` }] : [];
  });
}

/** The script property a node sets: `{ boxShadow: … }`'s key, `el.style.boxShadow = …`'s name. */
function setKey(node) {
  if (node.type === "Property") {
    return node.key?.name ?? node.key?.value;
  }
  if (
    node.type === "AssignmentExpression" &&
    node.left?.type === "MemberExpression"
  ) {
    return node.left.property?.name ?? node.left.property?.value;
  }
  return null;
}

/** A script's shadow off the ladder: `{ boxShadow: "…" }`, `el.style.boxShadow = "…"`, `style.setProperty("box-shadow", "…")`. */
function scriptFindings(node) {
  const key = setKey(node);
  if (SCRIPT_PROPERTIES.has(key)) {
    const text = textOf(node.type === "Property" ? node.value : node.right);
    const said = text === null ? null : offLadder(text);
    return said ? [{ node, said: `${key} ${said}` }] : [];
  }
  if (
    node.type !== "CallExpression" ||
    node.callee?.type !== "MemberExpression" ||
    node.callee.property?.name !== "setProperty"
  ) {
    return [];
  }
  const property = textOf(node.arguments?.[0]);
  const text = textOf(node.arguments?.[1]);
  const said =
    property !== null && text !== null && laysShadow(property, text)
      ? offLadder(text)
      : null;
  return said ? [{ node, said: `${property} ${said}` }] : [];
}

/** A string's text: a script's literal or template part, or markup's text. */
function stringText(node) {
  if (node.type === "Literal" && typeof node.value === "string") {
    return node.value;
  }
  if (node.type === "Text") {
    return node.data;
  }
  if (node.type === "TemplateElement") {
    return node.value?.cooked ?? "";
  }
  return null;
}

/** Any string naming the retired shadows, or writing an SVG drop outside ladder-cast. */
function stringFindings(node, parent, castAuthor) {
  // A style's own text is judged as its declarations (styleFindings).
  const inStyle =
    parent?.type === "StyleDirective" ||
    (parent?.type === "Attribute" && parent.name === "style");
  const text = inStyle ? null : stringText(node);
  if (text === null) {
    return [];
  }
  if (RETIRED.test(text)) {
    return [{ node, said: "names the retired edge shadows" }];
  }
  return !castAuthor && HAND_DROP.test(text)
    ? [{ node, said: "writes a drop by hand" }]
    : [];
}

/** Each class whose CSS lays a shadow off the ladder. */
function classFindings(model) {
  const findings = [];
  for (const site of sitesOf(model, { follow: false })) {
    for (const entry of site.entries) {
      const off = declarationsOf(entry.name)
        .map((d) => {
          const value = String(d.value ?? "");
          const said = laysShadow(d.property, value) ? offLadder(value) : null;
          return said ? `${said} (${d.property})` : null;
        })
        .find(Boolean);
      if (off) {
        findings.push({
          start: entry.start,
          end: entry.end,
          message: `"${entry.name}" ${off}. ${ADVICE}`,
        });
      }
    }
  }
  return findings;
}

/** A CSS declaration written in a string: its property and its value, up to the next `;`, `{` or `}`. */
const CSS_DECLARATION =
  /(?:^|[\s;{])((?:-webkit-)?(?:box-shadow|text-shadow|filter)|--[\w-]+)\s*:\s*([^;{}]+)/gu;

/** A string's text as the source writes it, and where it starts: a template's raw part, or a literal past its quote. */
function sourceText(model, node) {
  if (node.type === "TemplateElement") {
    return { raw: node.value?.raw ?? "", from: node.start };
  }
  if (node.type === "Literal" && typeof node.value === "string") {
    return {
      raw: model.text.slice(node.start + 1, node.end - 1),
      from: node.start + 1,
    };
  }
  return null;
}

/**
 * Each shadow off the ladder in CSS a script writes as a string (a shadow
 * root's sheet, a page's style built in TS): house/shadow-in-script-css,
 * over packages/preview and packages/agent, where no Biome rule reads it.
 */
export function shadowsInScriptCss(model) {
  const findings = [];
  eachNode(model, (node) => {
    // The source's own text, so a finding stands on its declaration.
    const source = sourceText(model, node);
    if (source === null) {
      return;
    }
    const { raw, from } = source;
    for (const m of raw.matchAll(CSS_DECLARATION)) {
      const [whole, property, value] = m;
      const said = laysShadow(property, value) ? offLadder(value) : null;
      if (said) {
        const at = from + m.index + whole.indexOf(property);
        findings.push({
          start: at,
          end: at + property.length,
          message: `This sheet's ${property} ${said}. ${ADVICE}`,
        });
      }
    }
  });
  return findings;
}

/** Each place the file lays a shadow off the ladder. */
export function shadowsFromLadder(model) {
  const findings = classFindings(model);
  const castAuthor = model.file.endsWith(CAST_AUTHOR);
  eachNode(model, (node, parent) => {
    for (const { node: at, said } of [
      ...styleFindings(node),
      ...scriptFindings(node),
      ...stringFindings(node, parent, castAuthor),
    ]) {
      findings.push({
        start: at.start,
        end: at.end,
        message: `This ${said}. ${ADVICE}`,
      });
    }
  });
  return findings;
}
