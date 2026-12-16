/**
 * @tailwindcss/typography's own configuration (app.css `@config`): the
 * type and rhythm the house sets its markdown in (`HOUSE`, below), and one
 * change to the plugin's rules for speed.
 *
 * The plugin takes the top margin off whatever follows a rule or a heading
 * with `.prose :where(h2 + *)` and the like: a sibling inside any descendant
 * of the prose root, ending on `*`. Chrome cannot narrow that to the element
 * after the insertion, so every block put into a reply's markdown restyled
 * the whole reply (2,645 elements and 22ms for one paragraph; 9,897 elements
 * and 106ms on a long answer, a frame dropped for every block streamed in).
 * Each size's four `+ *` rules give way to one that names what can follow,
 * with the same declaration: the plugin wraps it in the same
 * `:where(…):not(not-prose)` and writes it after the rules those four beat,
 * so every element ends with the margin it had. Removing the four alone
 * restyled nothing on an insertion (32.8ms to under 0.1ms). The `sm` size,
 * the house's, needs none: its rhythm (`HOUSE`) takes every block's own
 * margins off and sets the gap above each child of the root, a rule whose
 * subject is the root's child, never a sibling run.
 *
 * It names no `div`. A transcript row is a bare div in virtua's list, so a
 * rule whose subject a bare div matches had Chrome restyle every block of
 * every mounted row whenever a row was put in between two (245–261
 * elements). In this markdown a heading or rule is only ever followed by a
 * div that is a table's scroll wrapper (ui/markdown), which takes no top
 * margin here, or the placeholder a fence's snippet stands in (a
 * `display: contents` box around its `.not-prose` well, which the plugin
 * leaves alone) — and it renders no raw HTML, so no
 * `details`, `section` or `aside` ever follows one. A fixture with each of
 * them after h2, h3, h4 and hr kept every top margin, in the transcript and
 * in plain prose.
 */
const FOLLOWS =
  ":is(hr, h2, h3, h4) + :is(p, ul, ol, dl, pre, blockquote, table, figure, img, video, picture, h1, h2, h3, h4, h5, h6, hr)";

/** The plugin's sizes; each carries its own copy of the four rules. */
const SIZES = ["DEFAULT", "sm", "base", "lg", "xl", "2xl"];

/** Margins off, top and foot. */
const FLUSH = { marginTop: "0", marginBottom: "0" };

/**
 * The house's markdown (ui/markdown `PROSE`: an agent's reply, a project's
 * docs, a task's text), set in the plugin's `sm` size, whose rules stand in
 * the utilities layer over anything the kit's layer says of the same
 * element; so its type and rhythm are said here, once.
 * - Type: the body role's size and leading (theme.css `--text-base`), a
 *   table in the small print's; a heading a step at most over the body
 *   (Butterick, the owner's go on the type scale, 2026-12-10): an h1 or h2
 *   a title's size, the rest the body's, all in the medium weight, as
 *   emphasis is (no weight above 500, DESIGN.md); code and keys in the
 *   normal weight, a link in its words'.
 * - Rhythm: each block one gap (`space-3`) under the one before, a heading
 *   after a block a larger one (`space-4`); within a list each item one
 *   step (`space-1`) under the last, a list in an item likewise, and its
 *   paragraphs flush but for one gap between two. Every element's own
 *   margins are off, so these gaps are the only room between blocks. A
 *   setting that spaces its blocks closer says so on its root
 *   (`--prose-gap`, `--prose-heading-gap`: ToolProse, `markdown-plain`),
 *   never with a rule of its own on the blocks' places.
 */
const HOUSE = {
  fontSize: "var(--text-base)",
  lineHeight: "var(--leading-base)",
  p: FLUSH,
  blockquote: FLUSH,
  "h1, h2": {
    ...FLUSH,
    fontSize: "var(--text-lg)",
    lineHeight: "var(--leading-lg)",
    letterSpacing: "var(--tracking-tight)",
    fontWeight: "var(--font-weight-medium)",
  },
  "h3, h4, h5, h6": {
    ...FLUSH,
    fontSize: "var(--text-base)",
    lineHeight: "var(--leading-lg)",
    fontWeight: "var(--font-weight-medium)",
  },
  "strong, b, th, dt, summary": { fontWeight: "var(--font-weight-medium)" },
  "code, kbd": { fontWeight: "var(--font-weight-normal)" },
  a: { fontWeight: "inherit" },
  "img, picture, video, figure, pre, hr, dl": FLUSH,
  table: {
    ...FLUSH,
    fontSize: "var(--text-sm)",
    lineHeight: "var(--leading-sm)",
  },
  "ol, ul": { ...FLUSH, paddingInlineStart: "var(--spacing-space-4)" },
  li: FLUSH,
  "> ul > li p": FLUSH,
  "> ul > li > p:first-child": null,
  "> ul > li > p:last-child": null,
  "> ol > li > p:first-child": null,
  "> ol > li > p:last-child": null,
  "ul ul, ul ol, ol ul, ol ol": {
    marginTop: "var(--spacing-space-1)",
    marginBottom: "0",
  },
  "li + li": { marginTop: "var(--spacing-space-1)" },
  "p + p": { marginTop: "var(--spacing-space-3)" },
  "> :not(:first-child)": {
    marginTop: "var(--prose-gap, var(--spacing-space-3))",
  },
  "> :is(h1, h2, h3, h4, h5, h6):not(:first-child)": {
    marginTop: "var(--prose-heading-gap, var(--spacing-space-4))",
  },
};

/**
 * A key (`kbd`) in every size: a step up off the words, its edge the edge
 * rule's ring and its shadow the surface ladder's lift (tokens.css
 * `--lift-shadow`), in place of the plugin's own keycap, a hard 3px drop
 * (its DEFAULT size, which every size stands on).
 */
const KEY = {
  kbd: { boxShadow: "var(--edge-flat-shadow), var(--lift-shadow)" },
};

export default {
  theme: {
    extend: {
      typography: Object.fromEntries(
        SIZES.map((size) => [
          size,
          {
            css: {
              ...(size === "sm" ? HOUSE : { [FOLLOWS]: { marginTop: "0" } }),
              ...(size === "DEFAULT" ? KEY : {}),
              "hr + *": null,
              "h2 + *": null,
              "h3 + *": null,
              "h4 + *": null,
            },
          },
        ])
      ),
    },
  },
};
