import { tv } from "#lib/utils.js";

/**
 * The icon tile (DESIGN.md, Icon tile: "a raised 26px square at 8px
 * squares with the tile shadow, dashed for empty or inverted for chosen";
 * Identity marks and tiles: "Icon tile: a raised 26px square at 8px radius
 * with the tile shadow, holding a 16px duotone glyph in its section or
 * machine hue. Chosen, it inverts to an `ink-strong` fill with an `on-ink`
 * glyph"). Raised, it stands one step above the surface it is in (theme.css
 * `lift`); recessed, one step below (`recess`). Its glyph's hue is the
 * caller's (`style:color`, left off while chosen), or a status's (IconTile
 * `tone`). Chosen is the element's state, `data-ink`; its fill and ink cross
 * over --duration-slow.
 *
 * - `empty`: a dashed outline with no fill, for a row that adds the thing
 *   ("Connect a machine…", "New project…").
 * - `size`: 24px (`sm`, beside a line of body text: an alert's), 26px
 *   (`md`, a row's), 36px (`lg`, an empty state's).
 */
export const iconTileVariants = tv({
  base: "inline-flex flex-none items-center justify-center rounded-sm transition-[background-color,color] duration-(--duration-slow) ease-out data-ink:bg-tx data-ink:text-bg data-ink:shadow-none [&_svg]:flex-none",
  variants: {
    elevation: { lift: "", recess: "" },
    empty: {
      true: "border border-dashed border-tx-2 bg-transparent shadow-none",
      false: "",
    },
    size: {
      sm: "size-6 [&_svg:not([class*='size-'])]:size-icon-md",
      md: "size-6.5 [&_svg:not([class*='size-'])]:size-icon-md",
      lg: "size-9 [&_svg:not([class*='size-'])]:size-icon-lg",
    },
  },
  compoundVariants: [
    { empty: false, elevation: "lift", class: "lift" },
    { empty: false, elevation: "recess", class: "recess" },
  ],
  defaultVariants: { elevation: "lift", empty: false, size: "md" },
});
