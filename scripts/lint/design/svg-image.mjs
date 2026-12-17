// house/no-svg-image: the product's own drawings are never SVG images (a
// CSS `url()` in a mask or a ground, an `<img>`, a `new Image()`).
//
// WebKit since 325410@main (bugs.webkit.org 329709; in no Safari through the
// 27.4 beta) gives each SVG image it loads a page of its own, and setting
// that page's font families empties the font cache the whole process shares
// (SVGImageInstance::create, SettingsBase::setFontGenericFamilies →
// FontCascadeCache::invalidate). The root's next restyle then finds other
// fonts than it had, so its style counts as changed and every element under
// it is restyled, and any pointer, touch or wheel listener added anywhere
// restyles the root (Document::invalidateEventListenerRegions). The rail's
// card loaded its skeleton's marks so, a row at a time, and each first hover
// froze: 126 ms at the fixture's size, 834 ms at 400 extra rows.
//
// A drawing is an inline `<svg>` in `currentColor` (the house's icons,
// skeleton-of.svelte's marks, accounts/marks.ts), or a PNG where the drawing
// is too dear to draw in place (HarnessLogo's Antigravity mark): neither
// touches that cache.
//
// What the rule reads, in feature code (feature-code.mjs), in strings,
// template literals and markup text:
// - an SVG data URL (`data:image/svg+xml`);
// - a CSS `url()` of an `.svg` file;
// - an `.svg` file imported, or globbed, as its address: without `?raw`,
//   which gives its source;
// - an `.svg` file as an `src`;
// - a `Blob` of an SVG's type, which is made to be an address.
// A stylesheet's and a `<style>`'s `url()` is Biome's to read
// (scripts/lint/no-svg-image.grit).
import { eachNode } from "./model.mjs";

const DATA = /data:image\/svg/iu;
const CSS_URL = /url\(\s*["']?[^"')\s]*\.svgz?\b/iu;
const FILE = /\.svgz?(?:[?#].*)?$/iu;
const RAW = /[?&]raw\b/u;
const TYPE = "image/svg+xml";

const MESSAGE =
  "An SVG image: in WebKit one loaded empties the font cache, and the next listener added restyles the whole page (scripts/lint/design/svg-image.mjs). Draw it as an inline <svg>, or as a PNG where it is too dear to draw in place.";

/** The text a string, a template literal's piece or markup text holds. */
function textOf(node) {
  switch (node.type) {
    case "Literal":
      return typeof node.value === "string" ? node.value : null;
    case "TemplateElement":
      return node.value.cooked ?? node.value.raw;
    case "Text":
      return node.data;
    default:
      return null;
  }
}

/** Whether `call` is `import.meta.glob(…)`. */
const isGlob = (call) =>
  call.callee.type === "MemberExpression" &&
  call.callee.object.type === "MetaProperty" &&
  call.callee.property.name === "glob";

/** The literal strings a glob names, one or a list. */
const globbed = (argument) =>
  (argument?.type === "ArrayExpression" ? argument.elements : [argument])
    .filter((e) => e?.type === "Literal")
    .map((e) => String(e.value));

/** A glob's `query`, as written. */
const queryOf = (options) =>
  String(
    options?.properties?.find((p) => p.key?.name === "query")?.value?.value ??
      ""
  );

/** Whether `node` names an `.svg` file by its address: an import, a glob or an `src`. */
function addresses(node) {
  if (node.type === "ImportDeclaration") {
    const from = node.source.value;
    return node.importKind !== "type" && FILE.test(from) && !RAW.test(from);
  }
  if (node.type === "CallExpression" && isGlob(node)) {
    const [files, options] = node.arguments;
    return (
      globbed(files).some((file) => FILE.test(file)) &&
      !RAW.test(queryOf(options))
    );
  }
  return (
    node.type === "Attribute" &&
    node.name === "src" &&
    Array.isArray(node.value) &&
    FILE.test(textOf(node.value.at(-1)) ?? "")
  );
}

/** Whether `node` makes a `Blob` of an SVG's type. */
const makesBlob = (node) =>
  node.type === "NewExpression" &&
  node.callee.name === "Blob" &&
  node.arguments[1]?.properties?.some(
    (p) => p.key?.name === "type" && p.value?.value === TYPE
  );

export function svgImages(model) {
  const findings = [];
  eachNode(model, (node) => {
    const text = textOf(node);
    const found =
      text === null
        ? addresses(node) || makesBlob(node)
        : DATA.test(text) || CSS_URL.test(text);
    if (found) {
      findings.push({ start: node.start, end: node.end, message: MESSAGE });
    }
  });
  return findings;
}
