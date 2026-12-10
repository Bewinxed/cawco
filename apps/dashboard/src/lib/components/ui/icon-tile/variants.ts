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
 * - `size`: the lead column's 24px (`md`), the size every tile beside a
 *   line of words takes (a row's, a notice's, a dialog's header's, a card's
 *   head), or 36px (`lg`, a card that adds the thing: decides/AddCard).
 *
 * It is a mark on the lead grid's axis (design.css `lead-mark`): its glyph
 * centred in it, and a baseline at its centre, so beside words that share
 * a baseline it stands centred on their first line.
 */
export const iconTileVariants = tv({
  base: "lead-mark flex-none rounded-sm transition-[background-color,color] duration-(--duration-slow) ease-out data-ink:bg-tx data-ink:text-ground-here data-ink:shadow-none [&_svg]:flex-none",
  variants: {
    elevation: { lift: "", recess: "" },
    empty: {
      true: "border border-dashed border-tx-2 bg-transparent shadow-none",
      false: "",
    },
    size: {
      /* Its glyph is the kit's 16px icon, whose ink (3/4 of its box) runs
         from cap top to baseline beside a title, the owner's rule of
         2026-11-30; beside smaller words it keeps that size, so the tile
         never holds a speck. */
      md: "size-lead [&_svg:not([class*='size-'])]:size-icon-16",
      lg: "size-9 [&_svg:not([class*='size-'])]:size-icon-20",
    },
  },
  compoundVariants: [
    { empty: false, elevation: "lift", class: "lift" },
    { empty: false, elevation: "recess", class: "recess" },
  ],
  defaultVariants: { elevation: "lift", empty: false, size: "md" },
});
