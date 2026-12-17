/**
 * The app's tab strips: the kit's flat tabs (`TabsStrip`, `flat`) tuned
 * for each host, its classes for the root, the track and
 * the track when it scrolls.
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
 * The tabs are words on the strip's own ground: an unchosen tab's name in
 * the muted ink, the chosen one's in the strong ink on the soft grey pill,
 * a resting pointer's tab lit in place, nothing gliding but the chosen
 * pill, and the tabs standing edge to edge (fluid-tabs `flat`).
 * The tabs stand edge to edge as one strip on the bar's floor, square, and
 * the pill, the hover and the focus ring on a tab are square as it is (the
 * owner's pin 35, 2026-12-17: "remove all roundness from tabs here,
 * including highlights"), a short divider between neighbours growing to the
 * strip's height while a pointer is on it (PaneTabs `divider`).
 *
 * Its steps are the ladder's, in the owner's tab order: the chosen tab at
 * the pane's own ground (the strip stands at the pane's level, ladder-root `PANE_LEVEL`, so `--ground`),
 * every other tab a step below it (`--ground-down`, the shell's ground),
 * and the bar they stand on a step below those (Shell, the bar a step
 * under the page while it hosts them, `shelf-hairline`).
 */
import { PANE_LEVEL } from "#lib/components/ui/ladder-root/pane-level.js";
import type { TabsStrip } from "./context.svelte";

/** Both strips' track: the size ladder, and the steps' fills. */
const FLAT_LIST =
  "group/strip peer/strip [--item:var(--strip-item)] [--px:var(--strip-px)] coarse:[--item:var(--strip-item)] gap-0 [&>[data-slot=segment]]:ground-here [&_[data-slot=ff-tab]]:before:ground-below";

/**
 * A pane's session tabs (PaneTabs) on their own shelf; only its own shelf
 * is the phone's bar. The root: a row standing its tabs on its floor, on
 * the strip's pane ground (above), with the size ladder its track and the
 * "+" after it share: a tab's height and its inner pad. The track runs from the pane's edge, padded in to the transcript's
 * start edge (`--strip-ps`), so a tab scrolled past fades at the pane's
 * edge, and a chosen tab is brought clear of that padding and the fade. In
 * a narrow leaf it pads in less; on a phone it is the app's only bar: the
 * bar's height, its two ends left to the sidebar toggle and Caw.
 * There the track itself starts past the toggle (its margin, not its
 * padding), so a tab scrolled past fades out at the toggle's edge and is
 * never drawn under it: padded, the track ran under the toggle, and a tab
 * scrolled there stood whole behind it, past the fade's short run.
 */
export const SESSION_STRIP: TabsStrip = {
  root: `flex min-w-0 flex-none items-end ${PANE_LEVEL} bg-transparent pe-space-4 pb-0 [--strip-fade:var(--spacing-strips-strip-fade)] [--strip-item-rest:var(--spacing-top-bar-item)] [--strip-item:var(--strip-item-rest)] coarse:[--strip-item:var(--spacing-control-lg)] [--strip-px:var(--spacing-space-3)] [--strip-ps:var(--spacing-space-6)] desk:@max-phone/leaf:[--strip-ps:var(--spacing-space-4)] [--strip-uncapped:100vw] max-desk:min-h-control-lg max-desk:[--strip-ps:var(--spacing-strip-ps-bar)] max-desk:pe-strip-pe-bar max-desk:@phone/leaf:pe-strip-pe-bar-split max-desk:fine:[--strip-item:var(--spacing-control-md)]`,
  list: FLAT_LIST,
  scrolled:
    "ps-strip-ps pt-space-1 scroll-ps-strip-scroll-ps max-desk:ms-strip-ps max-desk:ps-0 max-desk:strip-edge-mask max-desk:pt-strip-pt-bar max-desk:scroll-ps-strip-scroll-ps-bar max-desk:[--fade-len:var(--strip-fade)]",
};

/**
 * The same tabs in a host's row (PaneTabs, hosted): filling the host's
 * row, standing on its floor at the top bar's one item height, and drawing no ground of their own (the bar's is
 * theirs, Shell `shelf-hairline`).
 */
export const HOSTED_STRIP: TabsStrip = {
  root: `flex min-w-0 flex-[1_1_0] items-end self-stretch ${PANE_LEVEL} bg-transparent p-0 [--strip-fade:var(--spacing-strips-strip-fade)] [--strip-item-rest:var(--spacing-top-bar-item)] [--strip-item:var(--strip-item-rest)] coarse:[--strip-item:var(--spacing-control-lg)] [--strip-px:var(--spacing-space-3)] [--strip-uncapped:100vw]`,
  list: FLAT_LIST,
};
