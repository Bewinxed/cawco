import { tv } from "#lib/utils.js";

/**
 * A pickable card led by an icon tile (the empty fleet's ways to join a
 * machine, a new project's templates); its face is CardFace. A card, so its
 * press tints and moves nothing (DESIGN.md, The Press Rule), and its focus
 * ring is drawn inset on its own border box (The One Ring Rule: anything
 * flush in a grid of its peers). Picked (`aria-checked`, `data-chosen`), it
 * stands on its own raised ground with the coral ring (theme.css
 * `control-pick`).
 * It takes one inset step (`groups`) round its ink on every side, as a
 * lead-grid box does (design.css `lead-grid`): its face's tile tops it, and
 * its meta line is trimmed to its baseline (CardFace).
 */
export const iconCardVariants = tv({
  base: "control relative flex flex-col gap-inside rounded-sm p-inset text-start type-meta text-tx focus-inset steps-in control-pick control-outline",
});

/**
 * The cards' grid: as many columns as hold a card at its floor, sharing the
 * row; a grid narrower than one card holds one, at the grid's width. The
 * content sets the columns, not the viewport (two at a phone's width, one
 * where two would not fit), so no breakpoint stands outside DESIGN.md's.
 */
export const iconCardsVariants = tv({
  base: "relative grid grid-cols-[repeat(auto-fit,minmax(min(100%,calc(var(--spacing)_*_40)),1fr))] gap-items",
});
