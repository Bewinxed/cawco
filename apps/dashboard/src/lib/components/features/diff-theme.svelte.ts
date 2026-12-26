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
  CodeView,
  type CodeViewOptions,
  type CodeViewRenderedItem,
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

/** Each line in the direction of its own first letter, from its own side (`start` follows it), as `dir="auto"` has a paragraph. */
const OWN_DIRECTION = `[data-line] {
  unicode-bidi: plaintext;
  text-align: start;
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

/** What every diff is drawn with, whichever of the library's parts draws it, on the box `host`. */
const houseLook = (host: Element) => ({
  overflow: "wrap" as const,
  preferredHighlighter: "highlights" as const,
  unsafeCSS: CODE_FACE,
  theme: THEMES,
  themeType: untrack(() => schemeOf(host, theme.resolved)),
});

/**
 * A wrapped diff has no sideways scroller, so no room for one's track is
 * taken off its foot (the library measures the browser's): it is as deep as
 * its head everywhere, which its room is kept by (DiffRuler).
 */
const NO_TRACK = `:host {
  --diffs-scrollbar-gutter-override: 0px;
}`;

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
    ...houseLook(host),
    unsafeCSS: `${CODE_FACE}\n${NO_TRACK}`,
  });
  $effect(() => {
    diff.setThemeType(schemeOf(host, theme.resolved));
  });
  return diff;
}

/** Gives `view` its options again each time `options` says something else, for as long as the calling effect lives. */
function followOptions(
  view: CodeView<undefined, undefined>,
  options: () => CodeViewOptions<undefined, undefined>
): void {
  let first = true;
  $effect(() => {
    const next = options();
    if (first) {
      first = false;
      return;
    }
    untrack(() => {
      view.setOptions(next);
      view.render();
    });
  });
}

/**
 * One file's lines, numbered, in a scroll of their own (the library's
 * CodeView, which draws the lines near the view alone, so a file of any
 * length opens at once), on the house theme, in the scheme of the box that
 * scrolls them (`host`), told again on every switch of the app's theme. Call
 * it inside an effect (an attachment). `padding`: the room over its first
 * line and under its last, px. `words`: it holds plain words, each line in
 * its own direction, where code runs left to right whatever it says.
 */
export function houseFile(
  host: HTMLElement,
  padding: { bottom: number; top: number },
  words: boolean
): CodeView<undefined, undefined> {
  const dressed = (): CodeViewOptions<undefined, undefined> => ({
    ...houseLook(host),
    ...(words ? { unsafeCSS: `${CODE_FACE}\n${OWN_DIRECTION}` } : {}),
    disableFileHeader: true,
    layout: { gap: 0, paddingBottom: padding.bottom, paddingTop: padding.top },
    themeType: schemeOf(host, theme.resolved),
  });
  const view = new CodeView<undefined, undefined>(
    untrack(dressed),
    undefined,
    true
  );
  followOptions(view, dressed);
  return view;
}

/** What a caller says of a {@link houseReview}: all but the house's look and its heads. */
export type ReviewOptions = Omit<
  CodeViewOptions<undefined, undefined>,
  | "overflow"
  | "preferredHighlighter"
  | "renderCustomHeader"
  | "theme"
  | "themeType"
>;

/** A file the list has drawn now, whose head its caller puts in `element`. */
export type DrawnFile = CodeViewRenderedItem<undefined, undefined>;

/**
 * A change's files in one scroll (the library's CodeView), on the house
 * theme, in the scheme of the box that scrolls them (`host`), told again on
 * every switch of the app's theme and whenever `options` says something
 * else. Call it inside an effect (an attachment): both are followed for as
 * long as that effect lives. `options`' own CSS goes after the house's.
 *
 * Each file's head is the caller's: `heads` is told the files drawn, each
 * time they change, and puts a head in each one's element (slot
 * `CUSTOM_HEADER_SLOT_ID`), the way the library's own React part does (its
 * slot coordinator). Handed a head through `renderCustomHeader` instead,
 * the list takes it out and puts it back on every frame of a scroll, and
 * the head is styled, laid out and painted again each time (a fifth of a
 * frame's work, measured 2026-12-18).
 */
export function houseReview(
  host: HTMLElement,
  options: () => ReviewOptions,
  heads: (drawn: readonly DrawnFile[]) => void
): CodeView<undefined, undefined> {
  const dressed = (): CodeViewOptions<undefined, undefined> => {
    const own = options();
    return {
      ...own,
      ...houseLook(host),
      // Says that the heads are the caller's; what it answers is not drawn.
      renderCustomHeader: () => null,
      themeType: schemeOf(host, theme.resolved),
      unsafeCSS: `${CODE_FACE}\n${own.unsafeCSS ?? ""}`,
    };
  };
  const view = new CodeView<undefined, undefined>(
    untrack(dressed),
    undefined,
    true
  );
  view.setSlotCoordinator({
    hasAnnotationRenderer: false,
    hasGutterRenderer: false,
    hasHeaderRenderers: true,
    onSnapshotChange: (snapshot) => heads(snapshot?.items ?? []),
  });
  followOptions(view, dressed);
  return view;
}
