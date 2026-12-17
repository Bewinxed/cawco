/**
 * What every states file's story stands in, as every surface of the app
 * stands in Overlays (src/lib/cawco/Overlays.svelte): the one tooltip
 * provider, which each kit tooltip reads (`Tooltip.Provider`; without it a
 * story threw as it mounted, ImageDefault's Saved: "Context
 * \"Tooltip.Provider\" not found"). The component canvas's stage reads this
 * file as Storybook reads its preview file (stage-host host.ts
 * `previewFile`): its decorators wrap every story, outside its own and its
 * meta's.
 *
 * Overlays' other part, the lightbox, stays out: it is the page's one
 * (lightbox-state.svelte.ts), and a copy round each story would open one
 * lightbox per drawing.
 *
 * The page's one watch over the house edge fades (motion/fade-runs
 * `watchEdgeFades`), as the app's root layout starts it: without it no
 * scroller in a story wears its fade, edge-fade.css drawing none on one it
 * isn't told runs past its box.
 *
 * The font set's sheet, as app.html links it from the server's pick: the
 * stage's page is app.html with no server to fill its link in, so the set in
 * use (the house set, or the page's own pick) is linked here, and every
 * story draws in its faces (`linkFaceSheet`).
 *
 * The page's own answers, as the Shell lets go of the server's first paint
 * once it mounts (Shell.svelte `firstRender.release()`): a story has no
 * server paint and no Shell, so held, every store that draws through
 * kept.svelte.ts `drawnFrom` (the sidebar's grouping and folds, pins,
 * unfolded trees) drew the server's copy, which a story has none of, and
 * took no write: Recent's day headers never folded. What a story keeps
 * stays in its own page for the same reason: no server draws it next
 * (`noServerRender`).
 */
import { TooltipProvider } from "#lib/components/ui/tooltip/index.js";
import { firstRender } from "#lib/platform/first-render.svelte.js";
import { linkFaceSheet } from "#lib/platform/font-set.svelte.js";
import { watchEdgeFades } from "#lib/platform/motion/fade-runs.svelte.js";
import { noServerRender } from "#lib/platform/prefs.js";

watchEdgeFades();
linkFaceSheet();
firstRender.release();
noServerRender();

export default {
  decorators: [() => ({ Component: TooltipProvider, props: {} })],
};
