/**
 * What every diff and every file of code is drawn with, in one place, so no FileDiff falls back to
 * a library default: the house code theme, tokenized by Highlights (core code-theme.ts) in place of the
 * library's own palette, the app's scheme in place of the OS's, and long
 * lines wrapped in place of scrolled (diffs.com: "Long line handling:
 * 'scroll' (default) or 'wrap'") — a diff stands in a column and never
 * scrolls sideways.
 */

import { CODE_THEME, codeTheme } from "@cawco/core/code-theme";
import {
  File,
  FileDiff,
  type FileDiffOptions,
  type FileOptions,
  registerCustomTheme,
  VirtualizedFile,
  type Virtualizer,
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
 * --font-mono, --text-code, --leading-code), in the library's own variables
 * (dist/style.js reads --diffs-font-family, --diffs-font-size and
 * --diffs-line-height off the host). Custom properties inherit into the
 * shadow root, so the host rule carries them; the library's own sheet leaves
 * them unset.
 */
const CODE_FACE = `:host {
  --diffs-font-family: var(--font-mono);
  --diffs-font-size: var(--text-code);
  --diffs-line-height: var(--leading-code);
}`;

/**
 * A FileDiff on the house theme. The library's shadow root says
 * `color-scheme: light dark`, which follows the OS; the app's scheme is the
 * theme class (app.css), so the diff is told it, and told again on every
 * switch. Call it inside an effect (an attachment): the switch is followed for
 * as long as that effect lives.
 */
export function houseDiff(layout: DiffLayout): FileDiff<undefined, undefined> {
  const diff = new FileDiff<undefined, undefined>({
    ...layout,
    overflow: "wrap",
    preferredHighlighter: "highlights",
    unsafeCSS: CODE_FACE,
    theme: THEMES,
    themeType: untrack(() => theme.resolved),
  });
  $effect(() => {
    diff.setThemeType(theme.resolved);
  });
  return diff;
}

type FileLayout = Omit<
  FileOptions<undefined, undefined>,
  "overflow" | "theme" | "themeType"
>;

/** {@link houseDiff}'s options for one file of code: the same theme, face and wrapping. */
const fileOptions = (
  layout: FileLayout
): FileOptions<undefined, undefined> => ({
  ...layout,
  overflow: "wrap",
  preferredHighlighter: "highlights",
  unsafeCSS: CODE_FACE,
  theme: THEMES,
  themeType: untrack(() => theme.resolved),
});

/**
 * A file of code on the house theme (the one file view's code,
 * files/viewer/CodeFile.svelte), every line drawn, or with `virtualizer` the
 * lines in view and near it: told the app's scheme as {@link houseDiff} is.
 * Call it inside an effect.
 */
export function houseFile(
  layout: FileLayout,
  virtualizer?: Virtualizer
): File<undefined, undefined> {
  const file = virtualizer
    ? new VirtualizedFile<undefined, undefined>(
        fileOptions(layout),
        virtualizer
      )
    : new File<undefined, undefined>(fileOptions(layout));
  $effect(() => {
    file.setThemeType(theme.resolved);
  });
  return file;
}
