/**
 * The dashboard's theme (apps/dashboard/src/lib/tokens/theme.css), with the
 * component-local paints of libraries.css and design.css, as the token
 * evaluator reads it (packages/design-tokens/src/design-css.ts): the
 * `@theme static` block's and `:root`'s variables, and the dark scheme's own
 * (`[data-scheme="dark"]`) where a value differs. A colour is then read under
 * `base` (the light scheme) or `dark`, which also takes `light-dark()`'s
 * second value. The checks that judge the theme's colours read it here
 * (token-contrast-check.ts, flexoki-dark-check.ts).
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import postcss from "postcss";
import {
  CssEvaluator,
  type CssToken,
} from "../../packages/design-tokens/src/design-css";

/**
 * @public Read at run time beyond its imports; no module imports it:
 * scripts/check.ts reads it off the syntax (lib/check-inputs.ts) and keys
 * each check that imports this module on it.
 */
export const checkReads = [
  "apps/dashboard/src/lib/tokens/theme.css",
  "apps/dashboard/src/lib/tokens/libraries.css",
  "apps/dashboard/src/design.css",
];

export const THEME_PATH = "apps/dashboard/src/lib/tokens/theme.css";

/** The sheets that declare the theme's paints, later ones over earlier. */
const SHEETS = checkReads;

/** A value with each `var(--x)` written `{x}`, as the evaluator reads a reference. */
const refs = (value: string) => value.replace(/var\(--([\w-]+)\)/gu, "{$1}");

/** An evaluator over a theme's text: the dashboard's own sheets when none is given. */
export const themeEvaluator = (
  text: string = SHEETS.map((sheet) =>
    readFileSync(join(import.meta.dir, "../..", sheet), "utf8")
  ).join("\n")
): CssEvaluator => {
  const light = new Map<string, string>();
  const dark = new Map<string, string>();
  postcss.parse(text).walkDecls((decl) => {
    const rule = decl.parent;
    if (!decl.prop.startsWith("--")) {
      return;
    }
    if (
      (rule?.type === "atrule" &&
        rule.name === "theme" &&
        rule.params === "static") ||
      (rule?.type === "rule" && rule.selectors.includes(":root"))
    ) {
      light.set(decl.prop.slice(2), refs(decl.value));
    } else if (
      rule?.type === "rule" &&
      rule.selectors.includes('[data-scheme="dark"]')
    ) {
      dark.set(decl.prop.slice(2), refs(decl.value));
    }
  });
  /** A token path (`color.surface-page`) as the theme names it: its last segment, under `--color-` or as it stands. */
  const lookup = (path: string): CssToken | undefined => {
    const leaf = path.split(".").at(-1) ?? path;
    for (const name of [`color-${leaf}`, leaf]) {
      const css = light.get(name);
      if (css !== undefined) {
        const variant = dark.get(name);
        return {
          css,
          name,
          variants: variant === undefined ? {} : { dark: variant },
        };
      }
    }
    return undefined;
  };
  return new CssEvaluator(lookup, new Set(["dark"]));
};
