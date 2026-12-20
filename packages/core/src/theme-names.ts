/**
 * The names a token sheet declares: each custom property a line of it
 * declares (`--radius-xs: 4px;` → `radius-xs`) and each `@utility` it writes
 * (`@utility type-label {` → `type-label`), each once, in the order the sheet
 * first gives it. What the dashboard's class merging needs of theme.css
 * (lib/utils.ts): a token's name, never its value.
 *
 * A page gets these instead of the sheet's text (`theme.css?names`: the
 * dashboard's `vite/theme-names.ts`, the decision host's `queryImports`), so
 * an edit to a token's value is a stylesheet update alone in `vite dev`, and
 * the page's script carries no copy of the sheet.
 */
export interface ThemeNames {
  readonly utilities: readonly string[];
  readonly variables: readonly string[];
}

const VARIABLE = /^\s*--([a-z0-9-]+):/gmu;
const UTILITY = /^@utility ([a-z0-9-]+) \{/gmu;

const namesOf = (css: string, pattern: RegExp): string[] => [
  ...new Set(Array.from(css.matchAll(pattern), ([, name]) => name ?? "")),
];

export const themeNames = (css: string): ThemeNames => ({
  variables: namesOf(css, VARIABLE),
  utilities: namesOf(css, UTILITY),
});

/** The module a `?names` import gives: its names, as its default export. */
export const themeNamesModule = (css: string): string =>
  `export default ${JSON.stringify(themeNames(css))};\n`;
