// house/icon-size: every icon draws at a step of the icon scale, 16, 20 or
// 24px (theme.css `--spacing-icon-16`, `-20`, `-24`; the owner, 2026-12-07:
// every icon on a 16 / 20 / 24 scale, and the build refuses any other size).
//
// What the rule reads as an icon's size:
//
// - a `size-*`, `w-*` or `h-*` class on an icon component: one the house's
//   icon modules give (`#lib/icons.js`, `@cawco/icons`, `~icons/…`), or one
//   named as an icon (`IconFolder`, `ChevronIcon`, `Icon`, `row.icon`,
//   `mark.glyph`);
// - the same class aimed at an svg from its box (`[&>svg]:size-*`,
//   `[&_svg]:size-*`);
// - a kit part's glyph size: a `mark-size-*` class, or `--mark-size` or
//   `--btn-icon` set in an arbitrary property (`[--mark-size:…]`).
//
// Each takes a step (`size-icon-16`, `mark-size-icon-20`,
// `var(--spacing-icon-24)`), the box it fills (`size-full`), or the size a
// kit part or a type role hands down (`size-mark-size`, `size-btn-icon`,
// `size-type-icon`: the theme's slots for `--mark-size`, `--btn-icon` and
// `--type-icon`), which are steps themselves. An icon given no size draws at
// its words' step (design.css `data-house-icon`), so leaving it unsized is
// always on the scale.
import { sitesOf } from "./classes.mjs";
import { splitVariants } from "./tailwind.mjs";

const STEP = "icon-(?:16|20|24)";
/** A value an icon's own size may take. */
const ICON_VALUE = new RegExp(
  `^(?:${STEP}|full|btn-icon|mark-size|type-icon|\\((?:--btn-icon|--mark-size|--type-icon)\\))$`,
  "u"
);
/** A value a glyph size property may take. */
const PROPERTY_VALUE = new RegExp(
  `^var\\((?:--spacing-${STEP}|--mark-size|--type-icon)\\)$`,
  "u"
);
const SIZING = /^(?:size|w|h)-(.+)$/u;
const MARK_SIZE = /^mark-size-(.+)$/u;
const GLYPH_PROPERTY = /^\[--(?:mark-size|btn-icon):(.+)\]$/u;
const ICON_MODULE =
  /^(?:#lib\/icons(?:\.js)?|@cawco\/icons(?:\/.*)?|~icons\/.*)$/u;
const ICON_NAME = /^Icon(?:[A-Z]\w*)?$|Icon$|\.(?:icon|glyph)$/u;

const MESSAGE =
  "is off the icon scale. Draw the icon at a step: `size-icon-16` in dense rows, lists, chips and beside text, `size-icon-20` in a glyph-only control, a bar or beside a title, `size-icon-24` for a large mark; or give it no size, and its words' step (`--type-icon`) or its kit part's `--mark-size` draws it.";

/** The names the file imports from the house's icon modules. */
export function iconImports(model) {
  const names = new Set();
  const programs =
    model.kind === "svelte"
      ? [model.ast.module?.content, model.ast.instance?.content]
      : [model.ast];
  for (const program of programs) {
    for (const statement of program?.body ?? []) {
      if (
        statement.type === "ImportDeclaration" &&
        ICON_MODULE.test(statement.source.value)
      ) {
        for (const specifier of statement.specifiers) {
          names.add(specifier.local.name);
        }
      }
    }
  }
  return names;
}

/** Whether a tag is an icon component: imported from the house's icon modules, or named as one. */
export const isIcon = (tag, imported) =>
  tag?.type === "Component" &&
  (imported.has(tag.name) || ICON_NAME.test(tag.name));

/** What is wrong with one class on a site, or null. */
function offScale(name, onIcon) {
  const { variants, base: raw } = splitVariants(name);
  const base = raw.replace(/^!|!$/gu, "");
  const sizing = SIZING.exec(base);
  if (sizing && (onIcon || variants.some((v) => v.includes("svg")))) {
    return ICON_VALUE.test(sizing[1]) ? null : `"${name}"`;
  }
  const mark = MARK_SIZE.exec(base);
  if (mark) {
    return new RegExp(`^${STEP}$`, "u").test(mark[1]) ? null : `"${name}"`;
  }
  const property = GLYPH_PROPERTY.exec(base);
  if (property) {
    return PROPERTY_VALUE.test(property[1]) ? null : `"${name}"`;
  }
  return null;
}

export function iconSizes(model) {
  const imported = iconImports(model);
  const findings = [];
  for (const site of sitesOf(model, { follow: false })) {
    const onIcon = isIcon(site.tag, imported);
    for (const entry of site.entries ?? []) {
      const what = offScale(entry.name, onIcon);
      if (what) {
        findings.push({
          start: entry.start,
          end: entry.end,
          message: `${what} ${MESSAGE}`,
        });
      }
    }
  }
  return findings;
}
