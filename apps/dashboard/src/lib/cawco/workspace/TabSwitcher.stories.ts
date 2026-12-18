/**
 * The phone's tab switcher (tsk-731, the owner's pick of three shapes:
 * Drop): hold a tab and slide, and the strip's open tabs hang from it as
 * one list, grouped by project, the newest first in each. Live in the real
 * Shell, twelve tabs open across four projects and none, out of the
 * fleet's twenty-five sessions (fixtures/tab-switcher-live.svelte).
 */
import TabSwitcherLive from "./fixtures/tab-switcher-live.svelte";

export default {
  title: "Phone tab switcher",
  component: TabSwitcherLive,
  args: { armMs: 400, restMs: 300, menuMove: "items", again: 0 },
  parameters: { viewport: 390 },
};

/** Hold a tab: rest for its menu, or slide down the open tabs and let go on one. */
export const Drop = {};
