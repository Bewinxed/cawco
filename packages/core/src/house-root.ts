/**
 * The house's own root in a page whose document isn't the house's: the
 * element in a shadow root that stands where the dashboard's document root
 * stands. A decision page draws its cards in one, beside the project's
 * components its options show, and an HTML decision page its dials (the
 * kit's `{{DIALS}}`). The decision host's `cards.css` (hub page-css.ts
 * `shadowSheet`) writes every rule of the house's on `:root` on it, its
 * tokens, its scheme and its `dark` and `light` variants, so what stands in
 * it draws on the house's sheet while the page's own root takes none of it.
 */
export const HOUSE_ROOT = "data-cawco-house-root";

/**
 * The length one `rem` stands for under a {@link HOUSE_ROOT} (cards.css
 * writes each `<n>rem` as `calc(<n> * var(--cawco-house-rem))`): the
 * browser's own font size, read off the shadow root's host (`all:
 * initial`), so the page's `html { font-size }` sizes none of its type or
 * spacing, while the person's own font size still does.
 */
export const HOUSE_REM = "--cawco-house-rem";

/**
 * What the overlay writes on the page's own root for the cards to read
 * (preview overlay/page.ts `takeInset`, `takeHeadRoom`, `takeFootRoom`): what
 * the host's chrome takes of the page's top and foot, px, and what floats
 * over its scroller's foot. Each reaches the cards by
 * inheritance alone, so their sheet declares none of them on its own root
 * (hub page-css.ts `shadowSheet`): one it declared there would stand for
 * whatever the host said.
 */
export const PAGE_INSETS = {
  top: "--page-inset-top",
  bottom: "--page-inset-bottom",
  foot: "--page-inset-foot",
} as const;

/** The id of the element whose shadow root holds a decision page's cards (hub decision-program.ts `programHost`). Its children in the page's own document are the options' components, each slotted into its card. */
export const CARDS_HOST = "decision-root";

/** The tag of the box that holds the overlay's layers in a page's document (preview overlay/top-layer.ts). */
export const OVERLAY_TOP = "cawco-top";

/** The attribute of the element a page's document draws one of its options in, in its card's slot. */
export const PAGE_OPTION = "data-cawco-option";

/** What a page's document keeps its body's value of custom property `--<name>` by, for its options ({@link pageSheet}). */
const KEPT = "--cawco-page";
/** A custom property a minified sheet writes or reads. */
const PROPERTY = /(?<=var\(|[{;])--[a-zA-Z][\w-]*/gu;
/** Tailwind's own, which every element that uses one sets or registers for itself. */
const TAILWIND = "--tw-";

/**
 * What a decision page's own document carries of the house's: for each
 * custom property its cards write or read (named in `cards`, their compiled
 * sheet), the value the page's body has given back to each option. An
 * option's element inherits from the card its slot stands in, so without
 * it a project's own `--spacing` or `--color-text` would read as the
 * house's. Written as CSS alone, so a scheme or a theme that turns on the
 * page reaches every option; one the project never sets reads as unset. And
 * the document follows the reader's scheme until the overlay names the
 * host's (`data-theme`), its root keeping no gutter for a scrollbar: the
 * page never scrolls, the cards' own scroller does.
 */
export function pageSheet(cards: string): string {
  const names = [...new Set(cards.match(PROPERTY))]
    .filter((name) => !name.startsWith(TAILWIND))
    .toSorted();
  const kept = names.map((name) => `${KEPT}${name.slice(1)}:var(${name})`);
  const given = names.map((name) => `${name}:var(${KEPT}${name.slice(1)})`);
  return `:root{scrollbar-gutter:auto}:root:not([data-theme]){color-scheme:light dark}
body{${kept.join(";")}}
[${PAGE_OPTION}]{${given.join(";")}}
`;
}
