import { tv } from "#lib/utils.js";

/**
 * The composer's shell (the composer's surface brief, Composer: "a 12px pill in the panel
 * material (composer glass) with a 1px control edge and the tile shadow"), its edge the edge rule's one step (theme.css `edge-flow`):
 * what docks at a page's foot stands in it (a session's composer, a decision
 * page's note, the project's views). The composer glass (the panel material
 * at the base blur) so the page shows faintly under it; the opaque raised
 * surface where transparency is reduced (DESIGN.md, Materials). Its inset
 * and its row are its caller's. Its controls are concentric with it
 * (tailwind-super-corners' `sc-concentric-*`): its 12px less their inset.
 * It is a level of its own: its caller sets `data-level` from
 * `above("panel")` on it, so its glass stands one step above what it
 * docks over and its controls one step above the glass (theme.css
 * `glass-ground`).
 */
export const dockShellVariants = tv({
  base: "reduced-transparency:backdrop-filter-none rounded-lg glass-ground edge-flow backdrop-blur-glass backdrop-saturate-160",
});
