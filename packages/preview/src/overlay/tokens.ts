/**
 * The house tokens for the overlay's shadow root, read when the overlay is
 * bundled (a Bun macro: `import … with { type: "macro" }`): the generated
 * tokens every page we serve shares (`themeVariablesCss`), its
 * comments and spacing stripped, written on `:host` where the file writes
 * `:root`, and each `rem` the overlay's own (top-layer.ts `OWN_REM`), not
 * the page's root's. Every previewed page carries the overlay, so it
 * carries the tokens at a third of the file's size.
 */
import { themeVariablesCss } from "@cawco/core/theme-css";
import { OWN_REM } from "./own-rem";

const COMMENTS = /\/\*[\s\S]*?\*\//gu;
const SPACES = /\s+/gu;
/** Spacing a stylesheet does not need: round braces, semicolons and commas. A colon can be a descendant combinator's, so it keeps its. */
const AROUND = /\s*([{};,])\s*/gu;
const ROOT = /:root/gu;
/** The dark scheme's own values (a number no `light-dark()` carries: the breath's floor): on the host while the host's theme is dark (page.ts `takeTheme`). */
const ROOT_DARK = /:root\.dark/gu;
/** A length of the page's root. */
const REM = /(?<![\w.-])(\d*\.?\d+)rem\b/gu;

export function hostTokens(): string {
  return themeVariablesCss()
    .replace(COMMENTS, "")
    .replace(SPACES, " ")
    .replace(AROUND, "$1")
    .replace(ROOT_DARK, ":host(.dark)")
    .replace(ROOT, ":host")
    .replace(REM, `calc(var(${OWN_REM})*$1)`)
    .trim();
}
