/**
 * The app's tab strips' own tuning of the kit's folder tabs
 * (fluid-tabs `TabsStrip`), each a host's classes for the root, the track
 * and the track when it scrolls.
 *
 * The track, in each: a step taller than the default in a bar with room,
 * the strip's own pad, its fills, and the status rim's stroke (one unit
 * under more contrast or less transparency). Under a finger a tab is the
 * kit's coarse control's height (`control-lg`, the touch area's own), so
 * every touch area in it, its close button's among them, stands inside its
 * tab and none reaches past the track's clip. On a phone's own bar the
 * tabs stand on the bar's floor, the ends fading over a short run so a tab
 * slides under the toggle and Caw.
 *
 * The fills, three steps down from the pane (`level-pane`): the chosen tab
 * is the pane it opens onto (`--sheet`, the pane's `--ground`), so it reads
 * joined to it; an unchosen tab, behind it, a step below (`--tab-fill`,
 * `--ground-down`), its name in the muted ink; the strip behind them all a
 * step lower again (`--pane-floor`, the host's shelf too). Under the pointer an unchosen tab goes halfway toward the
 * chosen one (`--tab-hover`, the sheet's own mix at half its pick).
 */
import type { TabsStrip } from "#lib/components/ui/fluid-tabs/index.js";

const TAB_FILLS =
  "[--sheet:var(--ground)] [--tab-fill:var(--ground-down)] [--tab-hover:color-mix(in_oklab,var(--sheet)_50%,var(--tab-fill))]";

/**
 * A pane's session tabs (PaneTabs) on their own shelf; only its own shelf
 * is the phone's bar. The root: a row standing its tabs on its floor, on
 * the strip's pane ground (above), with the size ladder its track and the
 * "+" after it share: a tab's height, its inner pad and its flared foot's
 * room. The track runs from the pane's edge, padded in to the transcript's
 * start edge (`--strip-ps`), so a tab scrolled past fades at the pane's
 * edge, and a chosen tab is brought clear of that padding and the fade. In
 * a narrow leaf it pads in less; on a phone it is the app's only bar: the
 * bar's height, its two ends left to the sidebar toggle and Caw's glass,
 * its end clear of a landscape notch (`--safe-right`: its host marks it
 * `data-safe-sides`).
 */
export const SESSION_STRIP: TabsStrip = {
  root: "flex min-w-0 flex-none items-end level-pane bg-(--pane-floor) pe-space-4 pb-0 [--strip-fade:calc(var(--spacing)_*_4)] [--strip-flare:var(--radius-sm)] [--strip-item-rest:var(--spacing-space-8)] [--strip-item:var(--strip-item-rest)] coarse:[--strip-item:var(--spacing-control-lg)] [--strip-px:var(--spacing-space-3)] [--strip-ps:var(--spacing-space-6)] desk:@max-phone/leaf:[--strip-ps:var(--spacing-space-4)] [--strip-uncapped:100vw] max-desk:min-h-control-lg max-desk:[--strip-ps:calc(var(--spacing-space-3)_+_calc(var(--spacing)_*_4.5))] max-desk:pe-[calc(calc(var(--spacing)_*_2)_+_var(--spacing-control-sm)_+_var(--spacing-space-3)_+_var(--safe-right))] max-desk:[--strip-flare:var(--radius-lg)] max-desk:fine:[--strip-item:var(--spacing-control-md)]",
  list: `[--item:var(--strip-item)] [--px:var(--strip-px)] tab-rim-w ${TAB_FILLS} coarse:[--item:var(--strip-item)]`,
  scrolled:
    "ps-[calc(var(--strip-ps)_+_var(--flare)_+_var(--overlap))] pt-[calc(var(--pad)_+_var(--spacing-space-1))] scroll-ps-[calc(var(--strip-ps)_+_var(--fade-len))] max-desk:strip-edge-mask max-desk:pt-[calc(var(--spacing-control-lg)_-_var(--strip-item))] max-desk:scroll-ps-[calc(var(--strip-ps)_+_var(--fade-len)_*_1.5)] max-desk:[--fade-len:var(--strip-fade)] max-desk:[--overlap:var(--radius-sm)] max-desk:not-glass-item:[--pad:0px] max-desk:[--radius:var(--radius-lg)]",
};

/**
 * The same tabs in a host's row (PaneTabs, hosted): the same ladder and
 * fills at the same level, filling the host's row and drawing no ground of
 * its own (the host's shelf is the strip's ground, Shell `shelf-hairline`).
 */
export const HOSTED_STRIP: TabsStrip = {
  root: "flex min-w-0 flex-[1_1_0] items-end self-stretch level-pane bg-transparent p-0 [--strip-fade:calc(var(--spacing)_*_4)] [--strip-flare:var(--radius-sm)] [--strip-item-rest:var(--spacing-space-8)] [--strip-item:var(--strip-item-rest)] coarse:[--strip-item:var(--spacing-control-lg)] [--strip-px:var(--spacing-space-3)] [--strip-uncapped:100vw]",
  list: `[--item:var(--strip-item)] [--px:var(--strip-px)] tab-rim-w ${TAB_FILLS} coarse:[--item:var(--strip-item)]`,
};
