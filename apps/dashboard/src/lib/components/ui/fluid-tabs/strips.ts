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
 * the muted ink, the chosen one's in the strong ink on the pane's
 * ground, a resting pointer's tab lit in place, and the tabs standing edge to edge
 * (fluid-tabs `flat`).
 * The tabs stand edge to edge as one strip on the bar's floor, square, and
 * the chosen fill, the hover and the focus ring on a tab are square as it is (the
 * owner's pin 35, 2026-12-17: "remove all roundness from tabs here,
 * including highlights"), a short divider between neighbours growing to the
 * strip's height while a pointer is on it (PaneTabs `divider`).
 *
 * Its steps are the ladder's, counted from the conversation (the owner's
 * pin on Home's elevations, 2026-12-23: "current tab and conversation same
 * color, inactive tabs 1 level down, and the tab bar behind them is 1 level
 * below"): the chosen tab on the pane's ground, every other tab a step
 * below it. In the pane (the phone's bar) that is the pane's own
 * `--ground-down`; on the shell's bar the strip stands at the pane's frame
 * (Shell, ladder-root `PANE_FRAME_LEVEL`), a step below the pane, the
 * unchosen tabs on its ground and the bar's own a step below them
 * (`shelf-ground`), and the chosen tab, the one part of a pane drawn
 * outside its box, at the pane's level (`chosen`, ladder-root
 * `PANE_LEVEL`), its line round it (Shell `shelf-line`, `tab-line`).
 */
import { PANE_LEVEL } from "#lib/components/ui/ladder-root/pane-level.js";
import type { TabsStrip } from "./context.svelte";

/**
 * Both strips' track: the size ladder, and the steps' fills. A finger's
 * sideways drag on it is its scroll; an up or down one is the bar's own (a
 * tab's pull, the tab switcher's hold and slide, PaneTabs), on its room
 * between and after the tabs as on a tab.
 */
const FLAT_LIST =
  "touch-pan-x group/strip peer/strip [--item:var(--strip-item)] [--px:var(--strip-px)] coarse:[--item:var(--strip-item)] gap-0 [&_[data-slot=ff-tab][data-tab-item-selected]]:before:ground-here";

/**
 * A pane's session tabs (PaneTabs) on their own shelf; only its own shelf
 * is the phone's bar. The root: a row standing its tabs on its floor, in
 * the pane (PaneLeaf's root) and on its ground, with the size ladder its track and the
 * "+" after it share: a tab's height and its inner pad. The track runs from the pane's edge, padded in to the transcript's
 * start edge (`--strip-ps`), so a tab scrolled past fades at the pane's
 * edge, and a chosen tab is brought clear of that padding and the fade. On
 * a phone it is the app's only bar: the
 * bar's height, its end left to Caw and, wider than a phone, its start to
 * the sidebar toggle (a phone's floats under the strip, RailFloat).
 * There the track itself starts past the toggle (its margin, not its
 * padding), so a tab scrolled past fades out at the toggle's edge and is
 * never drawn under it: padded, the track ran under the toggle, and a tab
 * scrolled there stood whole behind it, past the fade's short run. The
 * track fills what the two ends leave it, so a tab's cap (half the track,
 * PaneTabs) is half the strip: as wide as its tabs, it cut a conversation
 * open alone to half its own name.
 */
export const SESSION_STRIP: TabsStrip = {
  root: "flex min-w-0 flex-none items-end bg-transparent pe-inset pb-0 [--strip-fade:var(--spacing-strips-strip-fade)] [--strip-item-rest:var(--spacing-top-bar-item)] [--strip-item:var(--strip-item-rest)] coarse:[--strip-item:var(--spacing-control-lg)] steps-in [--strip-px:var(--inset)] [--strip-ps:var(--spacing-groups)] [--strip-uncapped:100vw] max-desk:min-h-control-lg max-desk:[--strip-ps:var(--spacing-strip-ps-bar)] max-desk:@phone/leaf:[--strip-ps:var(--spacing-strip-ps-bar-split)] max-desk:pe-strip-pe-bar max-desk:@phone/leaf:pe-strip-pe-bar-split max-desk:fine:[--strip-item:var(--spacing-control-md)]",
  list: `${FLAT_LIST} [&_[data-slot=ff-tab]]:before:ground-below`,
  scrolled:
    "ps-strip-ps pt-inside scroll-ps-strip-scroll-ps max-desk:grow max-desk:ms-strip-ps max-desk:ps-0 max-desk:strip-edge-mask max-desk:pt-strip-pt-bar max-desk:scroll-ps-strip-scroll-ps-bar max-desk:[--fade-len:var(--strip-fade)]",
};

/**
 * The same tabs in a host's row (PaneTabs, hosted): filling the host's
 * row, standing on its floor at the top bar's one item height, at the bar's
 * level, the pane's frame: the unchosen tabs on the frame's ground, a step
 * above the bar's own, and the chosen tab at the pane's (`chosen`).
 */
export const HOSTED_STRIP: TabsStrip = {
  root: "flex min-w-0 flex-[1_1_0] items-end self-stretch bg-transparent p-0 [--strip-fade:var(--spacing-strips-strip-fade)] [--strip-item-rest:var(--spacing-top-bar-item)] [--strip-item:var(--strip-item-rest)] coarse:[--strip-item:var(--spacing-control-lg)] steps-in [--strip-px:var(--inset)] [--strip-uncapped:100vw]",
  list: `${FLAT_LIST} [&_[data-slot=ff-tab]]:before:ground-here tab-line`,
  chosen: PANE_LEVEL,
};
