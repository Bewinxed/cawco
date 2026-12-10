// The design system's class and style rules @shadcn/lint 0.2.3 held for the
// dashboard under ESLint, moved to Golar with the options they ran with
// (its ESLint config at the move). Biome holds no-raw-colors
// for classes (biome.jsonc); these are the ones Biome's rules cannot hold:
//
// - no-raw-svg-colors: no-raw-colors' other half, a colour written into an
//   element's `fill`, `stroke`, `color`, `stop-color`, `flood-color` or
//   `lighting-color`.
// - no-unknown-classes: a class Tailwind writes no CSS for, and the project's
//   own CSS declares no selector for ("Classes Tailwind cannot generate",
//   shadcn-ui/lint docs/rules/no-unknown-classes.md). A colour token the
//   theme does not declare (`bg-highlight`) is one of them: shadcn left it
//   to no-raw-colors, whose Biome rule does not check it.
// - no-arbitrary-values: a value in brackets (`p-[13px]`) or an arbitrary
//   property (`[color:red]`), but the allowed patterns.
// - no-restyle: on a design-system component, a class that changes how it
//   looks; only where it stands is the caller's (the allow list).
// - require-static-classes: on a design-system component, a class value the
//   rules cannot read (a call, a `let`, an import, a glued `bg-${x}`).
// - no-inline-styles: a `style` attribute or `style:` directive setting a
//   property, but the allowed properties; a custom property or an allowed
//   property passes unless it carries a colour or a length literal
//   (raw-values.mjs).
//
// Where shadcn named a class group (`m`, `basis`, `w`, …), the allow list
// here names the CSS properties that group writes, and a class is judged by
// what Tailwind compiles it to (tailwind.mjs): every property it sets must
// be one of them.
import { calleeName, keyOf, sitesOf, unwrap } from "./classes.mjs";
import { bindingAt, eachNode, parentOf } from "./model.mjs";
import { hasRawColor, rawLiteral } from "./raw-values.mjs";
import {
  classSelectors,
  declarationsOf,
  isArbitraryValue,
  isMarkerClass,
  knows,
  normalizeClass,
  parses,
  splitVariants,
  themeClasses,
} from "./tailwind.mjs";

/** Exact names or `*` patterns, matched against a class without its variants. */
function patterns(entries) {
  const compiled = entries.map(
    (entry) =>
      new RegExp(
        `^${entry.replace(/[.+?^${}()|[\]\\]/gu, "\\$&").replace(/\*/gu, ".*")}$`,
        "u"
      )
  );
  return (token) => {
    const { base } = splitVariants(token);
    return compiled.some((p) => p.test(base) || p.test(normalizeClass(token)));
  };
}

/* ------------------------------------------------------ no-unknown-classes */

/** The classes a component's own `<style>` declares. */
const styleClasses = (model) =>
  model.kind === "svelte" && model.ast.css
    ? classSelectors(model.text.slice(model.ast.css.start, model.ast.css.end))
    : new Set();

const MODIFIER = /\/[\w.%]+$/u;

/** Each class no CSS is written for. */
export function unknownClasses(model, { allow = [] } = {}) {
  const allowed = patterns(allow);
  const own = styleClasses(model);
  const findings = [];
  /** Where a class site's entries stand: a string they come from is judged there. */
  const judged = [];
  const local = (token) =>
    isMarkerClass(token) ||
    allowed(token) ||
    themeClasses.has(normalizeClass(token).replace(MODIFIER, "")) ||
    own.has(normalizeClass(token).replace(MODIFIER, ""));
  for (const site of sitesOf(model, { follow: false })) {
    for (const entry of site.entries) {
      judged.push(entry.start);
      const token = entry.name;
      const base = normalizeClass(token);
      const bare = base.replace(MODIFIER, "");
      if (
        !base ||
        base.startsWith("[") ||
        isMarkerClass(token) ||
        themeClasses.has(bare) ||
        own.has(bare) ||
        allowed(token) ||
        knows(token)
      ) {
        continue;
      }
      const variantOnly =
        token.includes(":") && knows(splitVariants(token).base);
      findings.push({
        start: entry.start,
        end: entry.end,
        message: variantOnly
          ? `"${token}" uses a variant this project's Tailwind does not know, so no CSS is generated for it. Use an existing variant, or declare it with @custom-variant in src/app.css.`
          : `"${token}" is not a class this project's Tailwind knows, so no CSS is generated for it. Fix the spelling, use a class whose token exists in src/lib/tokens/theme.css (or add the token there first), or declare it with @utility in src/app.css.`,
      });
    }
  }
  findings.push(...classListStrings(model, judged, local));
  return findings;
}

const SPACE = /\s+/u;

/** A string's text when it is a plain string or a template with no values. */
function plainString(node) {
  if (node.type === "Literal" && typeof node.value === "string") {
    return node.value;
  }
  if (node.type === "TemplateLiteral" && node.expressions.length === 0) {
    return node.quasis[0]?.value.cooked ?? null;
  }
  return null;
}

/**
 * Each class no CSS is written for in a string no class site reads (a
 * constant a module exports, a map of class lists): a string is a class list
 * when it holds two words or more, every one a class Tailwind parses or the
 * project's CSS declares, and Tailwind draws at least one. Prose fails the
 * first ("the blur radius"), a lone word (an event name, a key) the second.
 */
function classListStrings(model, judged, local) {
  const findings = [];
  eachNode(model, (node) => {
    const text = plainString(node);
    const parent = parentOf(model, node);
    if (
      text === null ||
      (parent?.type === "Property" && parent.key === node) ||
      parent?.type === "TemplateLiteral" ||
      judged.some((at) => at >= node.start && at < node.end)
    ) {
      return;
    }
    const words = text.split(SPACE).filter(Boolean);
    if (
      words.length < 2 ||
      !words.every((w) => parses(w) || local(w)) ||
      !words.some((w) => knows(w))
    ) {
      return;
    }
    const source = model.text.slice(node.start, node.end);
    let from = 0;
    for (const word of words) {
      const at = source.indexOf(word, from);
      from = at + word.length;
      if (knows(word) || local(word)) {
        continue;
      }
      findings.push({
        start: node.start + at,
        end: node.start + at + word.length,
        message: `"${word}" is not a class this project's Tailwind knows, so no CSS is generated for it. Use a class whose token exists in src/lib/tokens/theme.css, or add the token there first.`,
      });
    }
  });
  return findings;
}

/* ----------------------------------------------------- no-arbitrary-values */

/** Each class with a value in brackets. */
export function arbitraryValues(model, { allow = [] } = {}) {
  const allowed = patterns(allow);
  const findings = [];
  for (const site of sitesOf(model, { follow: false })) {
    for (const entry of site.entries) {
      if (isArbitraryValue(entry.name) && !allowed(entry.name)) {
        findings.push({
          start: entry.start,
          end: entry.end,
          message: `"${entry.name}" hardcodes an off-token value. Use a theme token or scale value instead.`,
        });
      }
    }
  }
  return findings;
}

/* -------------------------------------------------------------- no-restyle */

/**
 * The properties a placement class may set, by the shadcn class groups the
 * dashboard's allow list named: margins, a flex or grid item's share and
 * place, position and inset, stacking, and width constraints.
 */
const PLACEMENT_PROPERTIES = new Set([
  // m, mx, my, ms, me, mbs, mbe, mt, mr, mb, ml
  "margin",
  "margin-inline",
  "margin-block",
  "margin-inline-start",
  "margin-inline-end",
  "margin-block-start",
  "margin-block-end",
  "margin-top",
  "margin-right",
  "margin-bottom",
  "margin-left",
  // basis, grow, shrink, order
  "flex-basis",
  "flex-grow",
  "flex-shrink",
  "order",
  // align-self, justify-self, place-self
  "align-self",
  "justify-self",
  "place-self",
  // col-start-end, col-start, col-end, row-start-end, row-start, row-end
  "grid-column",
  "grid-column-start",
  "grid-column-end",
  "grid-row",
  "grid-row-start",
  "grid-row-end",
  // position, inset, inset-x, inset-y, start, end, inset-bs, inset-be,
  // top, right, bottom, left, z
  "position",
  "inset",
  "inset-inline",
  "inset-block",
  "inset-inline-start",
  "inset-inline-end",
  "inset-block-start",
  "inset-block-end",
  "top",
  "right",
  "bottom",
  "left",
  "z-index",
  // w, min-w, max-w, inline-size, min-inline-size, max-inline-size
  "width",
  "min-width",
  "max-width",
  "inline-size",
  "min-inline-size",
  "max-inline-size",
]);

/** Whether a class only places its element (what PLACEMENT allows). */
function placesOnly(token, allowedClass) {
  if (isMarkerClass(token) || allowedClass(token)) {
    return true;
  }
  const base = normalizeClass(token);
  const declarations = declarationsOf(base);
  const own = declarations.filter((d) => !d.property.startsWith("--tw-"));
  if (
    own.length === 0 ||
    !own.every((d) => PLACEMENT_PROPERTIES.has(d.property))
  ) {
    return false;
  }
  // A margin is rhythm, on the theme's own steps (DESIGN.md: "rhythm
  // `p/m/gap/space` stays on `space-*`"); a margin on Tailwind's numeric
  // scale (`mt-2`), written as a multiple of `--spacing`, is none of them.
  // A size or a place a caller gives a part (`w-24`, `basis-56`) is the
  // number scale's, as DESIGN.md has a size only one component needs.
  return !(
    own.some((d) => d.property.startsWith("margin")) && NUMERIC_CLASS.test(base)
  );
}

/** A class on Tailwind's numeric scale: its value a bare number (`mt-2`, `-ms-1.5`). */
const NUMERIC_CLASS = /^m(?:[xytrblse]|s|e|bs|be)?-\d+(?:\.\d+)?$/u;

/** Each class on a design-system component that changes how it looks. */
export function restyle(model, { allowClasses = [] } = {}) {
  const allowedClass = patterns(allowClasses);
  const findings = [];
  for (const site of sitesOf(model, { follow: false })) {
    if (!site.component) {
      continue;
    }
    const { name } = site.component;
    for (const entry of site.entries) {
      if (entry.directive || placesOnly(entry.name, allowedClass)) {
        continue;
      }
      findings.push({
        start: entry.start,
        end: entry.end,
        message: site.component.wrapper
          ? `"${entry.name}" is not allowed on <${name}>: it hands its class to a design-system component, which owns its look. Use a variant; a caller places a part, never restyles it.`
          : `"${entry.name}" is not allowed on <${name}>: <${name}> owns its look. Use one of its variants, or add one where it is defined; a caller places a part, never restyles it.`,
      });
    }
  }
  return findings;
}

/* -------------------------------------------------- require-static-classes */

/** Each class value on a design-system component the rules cannot read. */
export function staticClasses(model) {
  const findings = [];
  for (const site of sitesOf(model, { follow: false })) {
    if (!site.component) {
      continue;
    }
    for (const node of site.unresolved) {
      findings.push({
        start: node.start,
        end: node.end,
        message: `Dynamically built ${site.attribute} on <${site.component.name}> cannot be checked. Use static class strings.`,
      });
    }
  }
  return findings;
}

/* -------------------------------------------------------- no-inline-styles */

/** `backgroundColor` as `background-color`; a custom property as it is. */
const cssName = (name) =>
  name.startsWith("--")
    ? name
    : name.replace(/[A-Z]/gu, (c) => `-${c.toLowerCase()}`).toLowerCase();

/** The declarations of a style text, split at top-level semicolons. */
function declarationsIn(css) {
  const out = [];
  let start = 0;
  let depth = 0;
  let quote = "";
  for (let i = 0; i < css.length; i += 1) {
    const char = css[i];
    if (quote) {
      if (char === "\\") {
        i += 1;
      } else if (char === quote) {
        quote = "";
      }
    } else if (char === '"' || char === "'") {
      quote = char;
    } else if (char === "(") {
      depth += 1;
    } else if (char === ")") {
      depth = Math.max(0, depth - 1);
    } else if (char === ";" && depth === 0) {
      out.push(css.slice(start, i));
      start = i + 1;
    }
  }
  out.push(css.slice(start));
  return out.flatMap((declaration) => {
    const colon = declaration.indexOf(":");
    const property = colon === -1 ? "" : declaration.slice(0, colon).trim();
    return property ? [{ property, value: declaration.slice(colon + 1) }] : [];
  });
}

/** The SVG and HTML attributes that paint a colour (shadcn's no-raw-colors). */
const COLOR_ATTRIBUTES = new Set([
  "fill",
  "stroke",
  "color",
  "stop-color",
  "flood-color",
  "lighting-color",
  "stopColor",
  "floodColor",
  "lightingColor",
]);

/**
 * Each colour attribute on an element that names a colour outright: the
 * half of @shadcn/lint's no-raw-colors Biome's noTailwindRawColors does not
 * hold ("The rule checks literal strings in `fill`, `stroke`, `color`,
 * `stopColor`, `floodColor`, and `lightingColor` on intrinsic elements",
 * shadcn-ui/lint docs/rules/no-raw-colors.md). `currentColor` and a theme
 * variable pass.
 */
/** A colour attribute's text, when it is written out (text, or a string in braces). */
function writtenColor(attribute) {
  const parts = attribute.value === true ? [] : [attribute.value].flat();
  if (parts.length > 0 && parts.every((part) => part.type === "Text")) {
    return parts.map((part) => part.raw).join("");
  }
  const literal =
    parts.length === 1 && parts[0].type === "ExpressionTag"
      ? unwrap(parts[0].expression)
      : null;
  return literal?.type === "Literal" && typeof literal.value === "string"
    ? literal.value
    : null;
}

export function rawSvgColors(model) {
  if (model.kind !== "svelte") {
    return [];
  }
  const findings = [];
  eachNode(model, (node) => {
    if (node.type !== "RegularElement" && node.type !== "SvelteElement") {
      return;
    }
    for (const attribute of node.attributes ?? []) {
      const text =
        attribute.type === "Attribute" && COLOR_ATTRIBUTES.has(attribute.name)
          ? writtenColor(attribute)
          : null;
      if (text !== null && hasRawColor(text)) {
        findings.push({
          start: attribute.start,
          end: attribute.end,
          message: `"${attribute.name}" paints the raw colour "${text}". Use currentColor with a text colour class, or a theme variable (var(--…)).`,
        });
      }
    }
  });
  return findings;
}

/** Each inline style that sets a property, or a custom property to a raw colour. */
/**
 * A math function in a style's value: a length or a colour worked out in
 * the component (`calc(var(--spacing) * 90)`, `clamp(…)`, `color-mix(…)`)
 * where the theme should name it (house/no-style-sums).
 */
const STYLE_MATH = /\b(?:calc|min|max|clamp|color-mix)\(/iu;
/** What makes a sum a design value: a variable other than a layer's, or a unit. */
const LENGTH_SIGNAL =
  /var\(--(?!layer-)[\w-]+|\d(?:px|rem|em|%|vw|vh|dvh|svh|lvh|cqi|cqb|cqw|cqh|lh|ch|ex|cap|ms|s)\b/u;
/** A value's item that is a math function. */
const MATH_ITEM = /^(?:calc|min|max|clamp|color-mix)\(/iu;
/** Where a value read through script is one of two branches (`a ? x : y`). */
const BRANCH = "\u0001";

/**
 * Whether a style's value works a design value out at its top level: one of
 * its items, split at spaces and commas outside parentheses, a math function
 * (`calc(…)`, `clamp(…)`) or a colour mix. A gradient, a clip, a shape, a
 * grid's tracks or a transform that holds a sum inside is no design value
 * (the owner's call, 2026-12-10: the rules narrow to lengths and colours).
 */
function worksOutAtTop(text) {
  return text.split(BRANCH).some((branch) => {
    const items = [];
    let depth = 0;
    let current = "";
    for (const char of branch) {
      if (char === "(") {
        depth += 1;
      } else if (char === ")") {
        depth -= 1;
      }
      if (depth === 0 && (char === " " || char === "," || char === "\n")) {
        items.push(current);
        current = "";
      } else {
        current += char;
      }
    }
    items.push(current);
    // One length worked out: a value of one item, that item a math function.
    // Two or more (a grid's tracks, a shorthand, a pair of places), a
    // gradient, a clip or a shape holding a sum inside: no design value.
    const kept = items.map((item) => item.trim()).filter(Boolean);
    // A stacking order (`calc(var(--layer-top) + 10)`) is a layer's, no
    // length (house/z-layer holds those).
    return (
      kept.length === 1 &&
      MATH_ITEM.test(kept[0]) &&
      LENGTH_SIGNAL.test(kept[0])
    );
  });
}

/** What a const's string, or a template's static text, says, as far as it can be read. */
function carriedText(model, node, seen = new Set()) {
  const n = unwrap(node);
  if (!n) {
    return null;
  }
  switch (n.type) {
    case "Literal":
      return typeof n.value === "string" ? n.value : null;
    case "TemplateLiteral":
      return n.quasis.map((q) => q.value.cooked ?? "").join(" ");
    case "ConditionalExpression":
      return [n.consequent, n.alternate]
        .map((one) => carriedText(model, one, seen) ?? "")
        .join(BRANCH);
    case "LogicalExpression":
      return [n.left, n.right]
        .map((one) => carriedText(model, one, seen) ?? "")
        .join(BRANCH);
    case "Identifier": {
      const b = bindingAt(model, n.name, n.start);
      if (!b || seen.has(b) || b.kind !== "const" || !b.init) {
        return null;
      }
      return carriedText(model, b.init, new Set([...seen, b]));
    }
    default:
      return null;
  }
}

/**
 * house/no-style-sums: each `style` value (attribute, `style:` directive or
 * a spread's `style`) that works a length or a colour out where it is
 * written: a math function in its own text, or in the const or template it
 * reads. A value bound from script state, interpolated into the text
 * (`--x: {place.x}px`) or given as an expression the rule cannot read as
 * text (a measured box, a prop), is a fact of the layout and stands; a bare
 * `var(--token)` names the theme and stands.
 */
export function styleSums(model, { measured = [] } = {}) {
  return inlineStyles(model, { sums: true, measured });
}

export function inlineStyles(
  model,
  { allow = [], sums = false, measured = [] } = {}
) {
  if (model.kind !== "svelte") {
    return [];
  }
  const allowed = allow.map(
    (entry) => new RegExp(`^${cssName(entry).replace(/\*/gu, ".*")}$`, "u")
  );
  const exempt = (property) => allowed.some((p) => p.test(cssName(property)));
  const findings = [];
  const report = (node, message) =>
    findings.push({ start: node.start, end: node.end, message });

  /** A value's text when it is one, or null. */
  const textOf = (node) => {
    const n = unwrap(node);
    if (n?.type === "Literal" && typeof n.value === "string") {
      return n.value;
    }
    if (n?.type === "TemplateLiteral") {
      return n.quasis.map((q) => q.value.cooked ?? "").join("\u{fffc}");
    }
    return null;
  };

  /**
   * The colour or length literal a value carries (rawLiteral's words), as
   * far as it can be read, or null.
   */
  const carriedLiteral = (node, seen = new Set()) => {
    const n = unwrap(node);
    if (!n) {
      return null;
    }
    switch (n.type) {
      case "Literal":
        return typeof n.value === "string" ? rawLiteral(n.value) : null;
      case "TemplateLiteral":
        return rawLiteral(n.quasis.map((q) => q.value.cooked ?? "").join(" "));
      case "ConditionalExpression":
        return (
          carriedLiteral(n.consequent, seen) ??
          carriedLiteral(n.alternate, seen)
        );
      case "LogicalExpression":
        return carriedLiteral(n.left, seen) ?? carriedLiteral(n.right, seen);
      case "Identifier": {
        const b = bindingAt(model, n.name, n.start);
        if (!b || seen.has(b) || b.kind !== "const" || !b.init) {
          return null;
        }
        return carriedLiteral(b.init, new Set([...seen, b]));
      }
      default:
        return null;
    }
  };

  const judge = (property, at, value, text) => {
    if (sums) {
      // A length the file measures at run time (measured.mjs), summed with
      // tokens where it is set.
      if (measured.includes(property)) {
        return;
      }
      const said = text === undefined ? carriedText(model, value) : text;
      if (said && worksOutAtTop(said)) {
        report(
          at,
          `${property} works a value out in the component (${STYLE_MATH.exec(said.replaceAll(BRANCH, " "))?.[0]}…). Name it: a token in apps/dashboard/src/lib/tokens/theme.css, or a utility named for what it is, and use that.`
        );
      }
      return;
    }
    if (!(exempt(property) || property.startsWith("--"))) {
      report(
        at,
        `Inline style sets ${property}. Style through classes; use CSS custom properties for dynamic values.`
      );
      return;
    }
    const said = text === undefined ? carriedLiteral(value) : rawLiteral(text);
    if (said) {
      report(
        at,
        `${property} writes ${said}. A colour or a size is a theme token: write var(--…), and add the token to apps/dashboard/src/lib/tokens/theme.css first.`
      );
    }
  };

  const dynamic = (at) =>
    sums ||
    report(
      at,
      "Dynamic style object cannot be checked. Build it from CSS custom properties only."
    );

  /** Whether a name is a `style` prop the component received (forwarded). */
  const forwardedStyle = (identifier) => {
    const d = bindingAt(model, identifier.name, identifier.start)?.declarator;
    return Boolean(
      d &&
      d.id.type === "ObjectPattern" &&
      calleeName(unwrap(d.init) ?? {}) === "$props" &&
      d.id.properties.some(
        (p) =>
          p.type !== "RestElement" &&
          keyOf(p) === "style" &&
          (p.value?.type === "AssignmentPattern" ? p.value.left : p.value)
            ?.name === identifier.name
      )
    );
  };

  /** A value with nothing to read in it: `undefined`, `null`. */
  const nothing = (expr) =>
    (expr.type === "Identifier" && expr.name === "undefined") ||
    (expr.type === "Literal" && expr.value === null);

  const checkObject = (expr) => {
    for (const property of expr.properties) {
      const key = property.type === "Property" ? keyOf(property) : null;
      if (key === null || property.computed) {
        dynamic(property);
      } else {
        judge(key, property.value, property.value);
      }
    }
  };

  const checkName = (expr, at, seen) => {
    if (forwardedStyle(expr)) {
      return;
    }
    const b = bindingAt(model, expr.name, expr.start);
    if (b?.kind === "const" && b.init && !seen.has(b)) {
      check(b.init, at, new Set([...seen, b]));
    } else {
      dynamic(at);
    }
  };

  const BRANCHES = {
    ConditionalExpression(expr, _at, seen) {
      check(expr.consequent, expr.consequent, seen);
      check(expr.alternate, expr.alternate, seen);
    },
    LogicalExpression(expr, _at, seen) {
      if (expr.operator !== "&&") {
        check(expr.left, expr.left, seen);
      }
      check(expr.right, expr.right, seen);
    },
    Identifier: checkName,
    ObjectExpression: checkObject,
  };

  function check(raw, at, seen = new Set()) {
    const expr = unwrap(raw);
    if (!expr || nothing(expr)) {
      return;
    }
    if (expr.type === "CallExpression" && calleeName(expr) === "$derived") {
      check(expr.arguments[0], at, seen);
      return;
    }
    const css = textOf(expr);
    if (css !== null) {
      for (const { property, value } of declarationsIn(css)) {
        judge(property, at, null, value);
      }
      return;
    }
    const branch = BRANCHES[expr.type];
    if (branch) {
      branch(expr, at, seen);
    } else {
      dynamic(at);
    }
  }

  const partsOf = (value) => {
    if (value === true) {
      return [];
    }
    return Array.isArray(value) ? value : [value];
  };

  const styleAttribute = (attribute) => {
    const parts = partsOf(attribute.value);
    if (parts.length === 1 && parts[0].type === "ExpressionTag") {
      check(parts[0].expression, parts[0].expression);
      return;
    }
    // Text with values written into it: each declaration's property is
    // read; a value from an expression is no colour it can see.
    const css = parts
      .map((p) => (p.type === "Text" ? p.raw : "\u{fffc}"))
      .join("");
    for (const { property, value } of declarationsIn(css)) {
      judge(property, attribute, null, value);
    }
  };

  const styleDirective = (attribute) => {
    const parts = partsOf(attribute.value);
    const text =
      attribute.value !== true && parts.every((p) => p.type === "Text")
        ? parts.map((p) => p.raw).join("")
        : undefined;
    const expression =
      parts.length === 1 && parts[0].type === "ExpressionTag"
        ? parts[0].expression
        : null;
    judge(attribute.name, attribute, expression, text);
  };

  const spread = (attribute) => {
    const arg = unwrap(attribute.expression);
    const style =
      arg?.type === "ObjectExpression"
        ? arg.properties.find(
            (p) => p.type === "Property" && keyOf(p) === "style"
          )
        : null;
    if (style) {
      check(style.value, style.value);
    }
  };

  eachNode(model, (node) => {
    for (const attribute of node.attributes ?? []) {
      if (attribute.type === "Attribute" && attribute.name === "style") {
        styleAttribute(attribute);
      } else if (attribute.type === "StyleDirective") {
        styleDirective(attribute);
      } else if (attribute.type === "SpreadAttribute") {
        spread(attribute);
      }
    }
  });
  return findings;
}
