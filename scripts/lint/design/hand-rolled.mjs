// The hand-rolled value rules: what a component works out for itself where
// the theme names it (the owner, 2026-12-09: "you're still handrolling
// tokens, unacceptable"; "we literally had just tokens that know whether
// it's above or below something"). Each holds the kit (src/lib/components/ui)
// and the dashboard's components (src/lib/cawco).
//
// - house/no-arbitrary-length: a class whose value is written in it, not
//   named: an arbitrary value or property (`p-[13px]`, `w-[calc(…)]`,
//   `[--x:…]`) in the kit, where design/no-arbitrary-values is off; and,
//   in the kit and the components alike, a length utility that reads a
//   variable (`w-(--pop-w)`, `mx-(--x)`), where the theme's own utility
//   names the length (`w-tile-picture`, `ps-icon-text`).
// - house/no-color-share: a colour at a share the component picks, by an
//   opacity modifier (`bg-accent/20`, `text-tx/50`): a colour laid at a
//   share is a role of its own (DESIGN.md, System: `highlight`, `veil`, a
//   label's `-tint`). It holds every dashboard file but the token sheets,
//   and holds none from before it (scripts/codemods/shares-to-roles.ts).
//   A `color-mix()` written in a component's strings (a style, a gradient
//   handed to a part, a colour worked out in script) is the same share by
//   hand, and is refused too (scripts/codemods/mixes-to-roles.ts); a
//   stylesheet's is no-raw-css-values.grit's.
// - house/no-level-by-hand: a ladder level named by number or decided in
//   script (a `data-level` attribute, the JavaScript level helpers the
//   ladder had and no longer has, imported or called: `rise()`, `above()`,
//   `standOnPane()`, `kitSurfaceLevel()`, `surfaceLevel()`, `liftHere()`,
//   `glideLevel()`; a `level-<n>` class), in the kit and the components
//   alike, where a relative step says it: `lift` a step up off what holds
//   it, `recess` a step down, `surface` two (a float), `--ground-up` and
//   `--ground-down` the grounds either side, each read from where the piece
//   stands (tokens.css, the ladder's style query). A level is CSS alone
//   (the owner, 2026-12-09: "we do not need js for this!"); the pane's root
//   says its own (`level-pane`), in the kit's LadderRoot alone.
import { calleeName, sitesOf } from "./classes.mjs";
import { eachNode } from "./model.mjs";
import { hasRawColor, rawLengths } from "./raw-values.mjs";
import {
  declarationsOf,
  isArbitraryValue,
  splitVariants,
} from "./tailwind.mjs";

/** A utility that sets a length, reading a variable for it: `w-(--x)`, `-mt-(--x)`; a translate is a transform, no design value. */
const LENGTH_FROM_VARIABLE =
  /^-?(?:w|h|size|min-w|max-w|min-h|max-h|inline|block|min-inline|max-inline|min-block|max-block|p[xytrblse]?|ps|pe|pbs|pbe|m[xytrblse]?|ms|me|mbs|mbe|gap(?:-[xy])?|space-[xy]|inset(?:-[xy])?|inset-bs|inset-be|top|right|bottom|left|start|end|basis|indent|scroll-[mp][xytrblse]?|rounded(?:-[a-z]+)?|leading|outline-offset|underline-offset)-\(--[\w-]+(?:,.*)?\)$/u;

/**
 * The properties whose value is a design value: a length (a size, a room, a
 * place, a radius, a line), a colour, or a motion's time and curve. A grid's
 * areas and tracks, a clip path, a transform or a translate, a keyword (a
 * forced-colours system colour among them) are no design value,
 * and an arbitrary value of them stands (the owner's call, 2026-12-10: the
 * rule narrows to lengths and colours; durations, easings and radii come
 * from tokens). A shadow is the ladder's (theme.css, the edge rule).
 */
const DESIGN_PROPERTY =
  /^(?:(?:min-|max-)?(?:width|height|inline-size|block-size)|padding(?:-[a-z-]+)?|margin(?:-[a-z-]+)?|(?:row-|column-)?gap|inset(?:-[a-z-]+)?|top|right|bottom|left|(?:border-(?:[a-z]+-)*)?radius|border-(?:[a-z]+-)*width|outline-(?:width|offset)|text-underline-offset|font-size|line-height|letter-spacing|text-indent|flex-basis|scroll-(?:margin|padding)(?:-[a-z-]+)?|contain-intrinsic-(?:[a-z-]+)|--tw-space-[xy]|color|background-color|(?:border|outline|text-decoration|caret|accent)(?:-[a-z]+)*-color|fill|stroke|--tw-ring-color|transition-(?:duration|delay|timing-function)|animation-(?:duration|delay|timing-function)|--tw-(?:duration|ease))$/u;
/** A value that names one thing: a variable (with its fallback), a keyword, a share of the box or the screen, a number. */
const NAMES_ONE =
  /^(?:var\(--[\w-]+(?:,[^()]*(?:\([^()]*\)[^()]*)*)?\)|auto|none|inherit|initial|unset|revert|currentcolor|transparent|canvas|canvastext|linktext|visitedtext|activetext|buttonface|buttontext|buttonborder|field|fieldtext|highlight|highlighttext|selecteditem|selecteditemtext|mark|marktext|graytext|accentcolor|accentcolortext|fit-content|max-content|min-content|-?(?:\d+\.?\d*|\.\d+)(?:%|vw|vh|vi|vb|dvh|dvw|svh|svw|lvh|lvw|cqi|cqb|cqw|cqh|fr)?|0[a-z]*)$/iu;
/** The variable a length utility reads: `w-(--x)`. */
const VARIABLE_READ = /\((--[\w-]+)(?:,.*)?\)$/u;
/** A math function: the value worked out where it stands. */
const WORKS_OUT = /\b(?:calc|min|max|clamp)\(|--spacing\(/iu;

/** Whether a value names a token, a keyword or a share alone, item by item. */
const namesOne = (value) =>
  splitTopLevel(value).every((part) => NAMES_ONE.test(part.trim()));

/** A value's items at its top level: `a, b` is two, `f(a, b)` one. */
function splitTopLevel(value) {
  const parts = [];
  let depth = 0;
  let current = "";
  for (const char of value) {
    if (char === "(") {
      depth += 1;
    } else if (char === ")") {
      depth -= 1;
    }
    if (char === "," && depth === 0) {
      parts.push(current);
      current = "";
    } else {
      current += char;
    }
  }
  parts.push(current);
  return parts;
}

/**
 * Whether an arbitrary value writes a design value where it stands: a
 * length, a colour or a motion value worked out or written out, set on its
 * property or on a custom property a part reads. A custom property set to
 * one variable passes a token on, and stands.
 */
function writesDesignValue(token) {
  return declarationsOf(token).some(({ property, value }) => {
    const text = String(value ?? "");
    if (property.startsWith("--") && !property.startsWith("--tw-")) {
      // One length or colour worked out or written out; a pair of places
      // (a translate's) or a list is no design value.
      const items = splitTopLevel(text.replaceAll(" ", ","))
        .map((item) => item.trim())
        .filter(Boolean);
      return (
        items.length === 1 &&
        (WORKS_OUT.test(text) ||
          rawLengths(text).length > 0 ||
          hasRawColor(text))
      );
    }
    return DESIGN_PROPERTY.test(property) && !namesOne(text);
  });
}

/** Each class in the file's class lists that writes a length or a colour where it stands. */
export function arbitraryLengths(model, { kit = false, measured = [] } = {}) {
  const findings = [];
  for (const site of sitesOf(model, { follow: false })) {
    for (const entry of site.entries) {
      const { base } = splitVariants(entry.name);
      const written =
        kit && isArbitraryValue(entry.name) && writesDesignValue(entry.name);
      // A length the file measures at run time (measured.mjs) has no token.
      const read = VARIABLE_READ.exec(base)?.[1];
      if (!written && read && measured.includes(read)) {
        continue;
      }
      if (written || LENGTH_FROM_VARIABLE.test(base)) {
        findings.push({
          start: entry.start,
          end: entry.end,
          message: written
            ? `"${entry.name}" writes its value where it stands. Use a theme token's utility, or name it: a token in apps/dashboard/src/lib/tokens/theme.css or a utility named for what it is.`
            : `"${entry.name}" reads a length from a variable. Use the theme token's own utility (\`w-tile-picture\`, \`ps-icon-text\`), or a utility named for what it is.`,
        });
      }
    }
  }
  return findings;
}

/** What Tailwind writes a colour at a share as. */
const COLOR_MIX = /color-mix\(/u;

const STRINGS = new Set(["Literal", "TemplateElement", "Text"]);
const MIX = /color-mix\(/gu;
const MIX_MESSAGE =
  "`color-mix()` lays a colour at a share by hand. A colour at a share is a role of its own, declared in the token sheets (theme.css: `highlight`, `veil`, a label's `-tint`; tokens.css: `--glass`, `--ground-clear`): read it with `var(--…)`, or add it there.";

/** Each colour class at a share the component picks (`bg-accent/20`), and each `color-mix()` its strings write. */
export function colorShares(model) {
  const findings = [];
  eachNode(model, (node) => {
    if (STRINGS.has(node.type) && typeof node.start === "number") {
      const raw = model.text.slice(node.start, node.end);
      for (const m of raw.matchAll(MIX)) {
        const start = node.start + m.index;
        findings.push({
          start,
          end: start + m[0].length,
          message: MIX_MESSAGE,
        });
      }
    }
  });
  for (const site of sitesOf(model, { follow: false })) {
    for (const entry of site.entries) {
      const { base } = splitVariants(entry.name);
      if (!base.includes("/")) {
        continue;
      }
      const mixed = declarationsOf(entry.name).some((d) =>
        COLOR_MIX.test(String(d.value ?? ""))
      );
      if (mixed) {
        findings.push({
          start: entry.start,
          end: entry.end,
          message: `"${entry.name}" lays a colour at a share the component picks. A colour at a share is a role of its own (theme.css: \`highlight\`, \`veil\`, a label's \`-tint\`): use one, or add it there.`,
        });
      }
    }
  }
  return findings;
}

/** A ladder rung named as a class: `level-2`, `level--1`, `level-pane`, `level-pane+1`. */
const LEVEL_CLASS = /^level-(?:-?\d+|pane(?:\+\d+)?)$/u;
/** The JavaScript level helpers the ladder had (ui/elevated `surface-level`, ui/glide-popover), deleted: a level is CSS alone. */
const RAISERS = new Set([
  "rise",
  "above",
  "standOnPane",
  "kitSurfaceLevel",
  "surfaceLevel",
  "liftHere",
  "glideLevel",
]);
/** Where they were exported from. */
const RAISER_MODULE =
  /(?:^|\/)(?:elevated(?:\/index(?:\.js)?)?|surface-level(?:\.svelte)?(?:\.js|\.ts)?|glide-popover(?:\/index(?:\.js)?)?)$/u;
const LEVEL_MESSAGE =
  "names a ladder level by hand. A level is CSS alone: step from where it stands instead, by its recipe: `lift` a step up off what holds it, `recess` a step down, `surface` two (a float, rendered where it opens: ui/top-layer), `--ground-up` and `--ground-down` the grounds either side (tokens.css reads each from the level it stands in).";

/** Whether an attribute's value is written in script (`data-level={…}`, or text with a `{…}` in it). */
const fromScript = (attribute) =>
  attribute.value !== true &&
  (Array.isArray(attribute.value) ? attribute.value : [attribute.value]).some(
    (part) => part?.type === "ExpressionTag"
  );

/** A `data-level` attribute on a node, written or bound from script. */
function levelAttributes(node) {
  return (node.attributes ?? [])
    .filter(
      (attribute) =>
        attribute.type === "Attribute" && attribute.name === "data-level"
    )
    .map((attribute) => ({
      start: attribute.start,
      end: attribute.end,
      message: fromScript(attribute)
        ? `\`data-level\` bound from script decides a level in JavaScript; it ${LEVEL_MESSAGE}`
        : `\`data-level\` ${LEVEL_MESSAGE}`,
    }));
}

/** Each deleted level helper an import names. */
function helperImports(node) {
  if (
    node.type !== "ImportDeclaration" ||
    !RAISER_MODULE.test(String(node.source?.value ?? ""))
  ) {
    return [];
  }
  return (node.specifiers ?? []).flatMap((specifier) => {
    const name = specifier.imported?.name ?? specifier.imported?.value;
    return RAISERS.has(name)
      ? [
          {
            start: specifier.start,
            end: specifier.end,
            message: `\`${name}\` is a deleted JavaScript level helper: it ${LEVEL_MESSAGE}`,
          },
        ]
      : [];
  });
}

/** Each place the file names a ladder level by hand or decides one in script; the pane's root (ui/ladder-root, `paneRoot`) says its own. */
export function levelsByHand(model, { paneRoot = false } = {}) {
  const findings = [];
  eachNode(model, (node) => {
    findings.push(...levelAttributes(node), ...helperImports(node));
    if (node.type === "CallExpression" && RAISERS.has(calleeName(node))) {
      findings.push({
        start: node.start,
        end: node.end,
        message: `\`${calleeName(node)}()\` ${LEVEL_MESSAGE}`,
      });
    }
  });
  for (const site of sitesOf(model, { follow: false })) {
    for (const entry of site.entries) {
      const { base } = splitVariants(entry.name);
      if (LEVEL_CLASS.test(base) && !(paneRoot && base === "level-pane")) {
        findings.push({
          start: entry.start,
          end: entry.end,
          message: `"${entry.name}" ${LEVEL_MESSAGE}`,
        });
      }
    }
  }
  return findings;
}
