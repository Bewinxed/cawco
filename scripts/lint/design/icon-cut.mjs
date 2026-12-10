// house/icon-cut: Solar's linear cut is a bar part's items' alone (the
// decisions ledger, I3: "actually duotone looks better when small", the
// owner, 4a24ce82fb, 2026-11-30). Every other place draws the bold duotone,
// and an icon in a bar's item turns linear by itself (packages/icons cut.ts:
// a bar item calls `placeIconCut`, and each two-cut icon reads it), so a
// caller names the product icon and never a cut.
//
// What the rule refuses: a reference to one of Solar's `…Linear` names
// (packages/icons src/index.ts `~icons/solar/*-linear`, or a local glyph of
// the dashboard's icon barrel named `…Linear`) that stands in no bar part.
// A reference stands in a bar part when:
//
// - an element round it in the markup is a bar part: a component the kit's
//   bar (ui/bar-glass) gives, or a component whose own file draws one (a
//   house bar item such as preview/ModeButton); a `glyph={…}` or `icon={…}`
//   handed to one is in it;
// - it is written in a snippet or the script of a file that draws a bar
//   part: such a file hands its snippets and values to its bar (a bar's
//   folded menu, an address bar's glyph, a media bar's buttons).
//
// The one named exception is the filter menu's funnel, `IconFilterLinear`,
// drawn in line beside the sort glyph (the owner's pick, parts-review-calls
// 2026-12-10: "Draw it in line"). A mark of another set (Iconoir's OS marks,
// drawn on Solar Linear's grid) is no Solar cut and is left alone.
import fs from "node:fs";
import path from "node:path";
import { DASHBOARD, eachNode, isFile, parentOf } from "./model.mjs";

const ROOT = path.resolve(DASHBOARD, "../..");
const PACKAGE_ICONS = path.join(ROOT, "packages/icons/src/index.ts");
const BARREL = path.join(DASHBOARD, "src/lib/icons.ts");
const ICON_MODULE = /^(?:#lib\/icons(?:\.js)?|@cawco\/icons)$/u;
const BAR_MODULE = /(?:^|\/)components\/ui\/bar-glass(?:\/|$)/u;
/** The funnel drawn in line (the owner's pick, 2026-12-10). */
const IN_LINE = new Set(["IconFilterLinear"]);

const COMMENTS = /\/\*[\s\S]*?\*\/|\/\/[^\n]*/gu;
const EXPORTS = /export\s*\{([^}]*)\}\s*from\s*"([^"]+)"/gu;
const AS = /\s+as\s+/u;
const SOLAR_LINEAR = /^~icons\/solar\/.+-linear$/u;
const IMPORTS_BAR = /from\s+"[^"]*components\/ui\/bar-glass[^"]*"/u;

/** Each name a module exports, with the module it comes from. */
function exportsOf(file) {
  const out = new Map();
  const text = fs.readFileSync(file, "utf8").replace(COMMENTS, "");
  for (const [, names, from] of text.matchAll(EXPORTS)) {
    for (const part of names.split(",")) {
      const name = part.trim().split(AS).at(-1)?.trim();
      if (name) {
        out.set(name, from);
      }
    }
  }
  return out;
}

let linearNames;
/** The icon names that draw Solar's linear cut, the funnel left out. */
function solarLinear() {
  if (!linearNames) {
    linearNames = new Set();
    for (const file of [PACKAGE_ICONS, BARREL]) {
      for (const [name, from] of exportsOf(file)) {
        const solar =
          SOLAR_LINEAR.test(from) || from.startsWith("#lib/components/icons/");
        if (solar && name.endsWith("Linear") && !IN_LINE.has(name)) {
          linearNames.add(name);
        }
      }
    }
  }
  return linearNames;
}

/** The program nodes of a file's scripts. */
const programsOf = (model) =>
  model.kind === "svelte"
    ? [model.ast.module?.content, model.ast.instance?.content].filter(Boolean)
    : [model.ast];

/** Each import of a file: its local name, the name it imports, its source. */
function importsOf(model) {
  const out = [];
  for (const program of programsOf(model)) {
    for (const statement of program.body ?? []) {
      if (statement.type !== "ImportDeclaration") {
        continue;
      }
      for (const s of statement.specifiers) {
        out.push({
          local: s.local.name,
          imported:
            s.type === "ImportSpecifier"
              ? (s.imported.name ?? s.imported.value)
              : "default",
          source: statement.source.value,
        });
      }
    }
  }
  return out;
}

/** A module's file on disk, from the file that imports it, or null. */
function resolve(from, source) {
  let base = null;
  if (source.startsWith("#lib/")) {
    base = path.join(DASHBOARD, "src/lib", source.slice(5));
  } else if (source.startsWith(".")) {
    base = path.resolve(path.dirname(from), source);
  }
  if (!base) {
    return null;
  }
  return isFile(base) ? base : null;
}

const drawsBarCache = new Map();
/** Whether a component file imports a part of the kit's bar. */
function fileDrawsBar(file) {
  if (!drawsBarCache.has(file)) {
    const text = fs.readFileSync(file, "utf8");
    drawsBarCache.set(file, IMPORTS_BAR.test(text));
  }
  return drawsBarCache.get(file);
}

/** The local names of a file's components that are bar parts. */
function barPartsOf(model, imports) {
  const parts = new Set();
  for (const { local, source } of imports) {
    if (BAR_MODULE.test(source)) {
      parts.add(local);
      continue;
    }
    if (source.endsWith(".svelte")) {
      const file = resolve(model.file, source);
      if (file && fileDrawsBar(file)) {
        parts.add(local);
      }
    }
  }
  return parts;
}

/** The component name a tag's name starts with (`Bar.Item` → `Bar`). */
const head = (name) => name.split(".")[0];

/** Whether an identifier node is a reference to its name (not a key, an import, a member's name). */
function isReference(node, parent) {
  if (!parent) {
    return true;
  }
  switch (parent.type) {
    case "ImportSpecifier":
    case "ImportDefaultSpecifier":
    case "ImportNamespaceSpecifier":
    case "ExportSpecifier":
      return false;
    case "MemberExpression":
      return parent.object === node || parent.computed;
    case "Property":
      return parent.value === node || parent.computed;
    default:
      return true;
  }
}

/** Where a node stands: inside a bar part, a snippet, or the script. */
function placeOf(model, node, bar) {
  let inSnippet = false;
  let inScript = true;
  for (let at = parentOf(model, node); at; at = parentOf(model, at)) {
    if (at.type === "Component" && bar.has(head(at.name))) {
      return "bar";
    }
    if (at.type === "SnippetBlock") {
      inSnippet = true;
    }
    if (at.type === "Fragment" || at.type === "RegularElement") {
      inScript = false;
    }
  }
  if (inSnippet) {
    return "snippet";
  }
  return model.kind === "svelte" && !inScript ? "markup" : "script";
}

const MESSAGE =
  "draws Solar's linear cut outside a bar's items. Only a bar part's items keep the linear cut, and they take it by themselves (placeIconCut); everywhere else an icon draws the bold duotone (the owner, 2026-11-30: \"actually duotone looks better when small\"). Name the product icon (`IconMonitor`, not `IconMonitorLinear`) and let the place pick its cut.";

/**
 * Every reference of a file to one of Solar's `…Linear` names, by the local
 * name it is imported under: its range, the name it imports, and whether
 * it stands in a bar part (`inBar`).
 */
function linearReferences(model) {
  const linear = solarLinear();
  const imports = importsOf(model);
  const named = new Map();
  for (const { local, imported, source } of imports) {
    if (ICON_MODULE.test(source) && linear.has(imported)) {
      named.set(local, imported);
    }
  }
  if (named.size === 0) {
    return [];
  }
  const bar = barPartsOf(model, imports);
  const drawsBar =
    bar.size > 0 ||
    BAR_MODULE.test(path.relative(DASHBOARD, model.file).replaceAll("\\", "/"));
  const references = [];
  eachNode(model, (node, parent) => {
    let local = null;
    let { start, end } = node;
    if (node.type === "Component" && named.has(node.name)) {
      local = node.name;
      start = node.start + 1;
      end = start + node.name.length;
    } else if (
      node.type === "Identifier" &&
      named.has(node.name) &&
      isReference(node, parent)
    ) {
      local = node.name;
    }
    if (!local) {
      return;
    }
    const place = placeOf(model, node, bar);
    references.push({
      start,
      end,
      local,
      imported: named.get(local),
      node,
      inBar: place === "bar" || (drawsBar && place !== "markup"),
    });
  });
  return references;
}

/**
 * house/icon-cut: a Solar `…Linear` icon outside a bar part's items. Each
 * finding also names its local name, the icon it imports, and how many of
 * that name's uses stand in a bar (scripts/codemods/icon-cut.ts reads them).
 */
export const iconCuts = (model) => {
  const references = linearReferences(model);
  return references
    .filter((r) => !r.inBar)
    .map(({ start, end, imported, local }) => ({
      start,
      end,
      local,
      imported,
      inBarUses: references.filter((r) => r.local === local && r.inBar).length,
      message: `\`${imported}\` ${MESSAGE}`,
    }));
};
