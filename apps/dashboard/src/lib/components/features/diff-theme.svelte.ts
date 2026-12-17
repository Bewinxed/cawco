/**
 * What every diff is drawn with, in one place, so no FileDiff falls back to
 * a library default: the house code theme, tokenized by Highlights (core code-theme.ts) in place of the
 * library's own palette, the scheme of the box it stands in in place of the OS's, and long
 * lines wrapped in place of scrolled (diffs.com: "Long line handling:
 * 'scroll' (default) or 'wrap'") — a diff stands in a column and never
 * scrolls sideways.
 */

import { CODE_THEME, codeTheme } from "@cawco/core/code-theme";
import {
  FileDiff,
  type FileDiffOptions,
  registerCustomTheme,
} from "@pierre/diffs";
import { untrack } from "svelte";
import { theme } from "#lib/theme.svelte.js";

registerCustomTheme(CODE_THEME, () => Promise.resolve(codeTheme), "zed");

type DiffLayout = Omit<
  FileDiffOptions<undefined, undefined>,
  "overflow" | "theme" | "themeType"
>;

/**
 * The house theme on both sides. Named alone, a theme brings its own scheme
 * (the theme's `appearance` is one scheme) and the library ignores
 * `themeType`; as a pair, `themeType` picks the scheme, and the one theme's
 * variables resolve through light-dark() in it.
 */
const THEMES = { light: CODE_THEME, dark: CODE_THEME };

/**
 * The face, size and line height of the product's code wells (`type-code`:
 * --font-mono, --text-sm, --leading-code), in the library's own variables
 * (dist/style.js reads --diffs-font-family, --diffs-font-size and
 * --diffs-line-height off the host). Custom properties inherit into the
 * shadow root, so the host rule carries them; the library's own sheet leaves
 * them unset. A wrapped line breaks at its spaces and, where one token is
 * longer than the column (a URL, a hash), anywhere in it (`overflow-wrap:
 * anywhere`, in place of the library's deprecated `word-break:
 * break-word`); its rows hang in the code column, beside the gutter. A
 * wrapped diff never runs wider than its column, so its code clips where
 * the library keeps a sideways scroller (`overflow-x: scroll`), whose empty
 * track a classic scrollbar drew under the last line.
 */
const CODE_FACE = `:host {
  --diffs-font-family: var(--font-mono);
  --diffs-font-size: var(--text-sm);
  --diffs-line-height: var(--leading-code);
}
[data-overflow=wrap] [data-line] {
  word-break: normal;
  overflow-wrap: anywhere;
}
[data-overflow=wrap] [data-code] {
  overflow-x: clip;
}`;

/**
 * The scheme a box stands in: the nearest `data-scheme` round it (a pane
 * drawn dark inside a light page says dark, the kit's `dark` variant's own
 * rule, tokens/variants.css), else the app's. The library's shadow root
 * says `color-scheme: light dark`, which follows the OS, so the diff is
 * told the scheme of the box it is drawn in rather than inheriting it. Read
 * from the attribute, never the computed style: a diff drawn while others
 * are written into the page would force a style pass each (the owner's
 * pin 30, 2026-12-13: 48 forced passes on one tab switch).
 */
function schemeOf(host: Element, app: "light" | "dark"): "light" | "dark" {
  const said = host.closest("[data-scheme]")?.getAttribute("data-scheme");
  return said === "dark" || said === "light" ? said : app;
}

/**
 * A FileDiff on the house theme, in the scheme of the box it is drawn in
 * (`host`), told again on every switch of the app's theme. Call it inside an
 * effect (an attachment): the switch is followed for as long as that effect
 * lives.
 */
export function houseDiff(
  host: Element,
  layout: DiffLayout
): FileDiff<undefined, undefined> {
  const diff = new FileDiff<undefined, undefined>({
    ...layout,
    overflow: "wrap",
    preferredHighlighter: "highlights",
    unsafeCSS: CODE_FACE,
    theme: THEMES,
    themeType: untrack(() => schemeOf(host, theme.resolved)),
  });
  $effect(() => {
    diff.setThemeType(schemeOf(host, theme.resolved));
  });
  return diff;
}
