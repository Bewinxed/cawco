<script lang="ts">
  /**
   * The desk's work layout as the app draws it (side-pane-live: the real
   * Shell over the parts' fleet, a conversation in front with three more as
   * tabs, its own pane open beside it on Library), counted from the
   * conversation: the sidebar and the other tabs a step below it, the tab
   * bar a step below those, the open tab its own ground, the side pane a
   * step above. A dial a surface (the sidebar, the tab bar, the open tab,
   * the other tabs, the conversation's pane and the side pane) sets it among
   * the settings the app already has (elevations.ts), each at today's to
   * begin with.
   */
  import SidePaneLive from "../parts/side-pane-shapes/side-pane-live.svelte";
  import { elevate, type OptionOf, TODAY } from "./elevations";

  let {
    sidebarStep = TODAY.sidebar,
    tabBarStep = TODAY.tabBar,
    openTabFill = TODAY.tab,
    otherTabsFill = TODAY.otherTabs,
    conversationStep = TODAY.conversation,
    sidePaneStep = TODAY.sidePane,
    seam = "ui",
  }: {
    sidebarStep?: OptionOf<"sidebar">;
    tabBarStep?: OptionOf<"tabBar">;
    openTabFill?: OptionOf<"tab">;
    otherTabsFill?: OptionOf<"otherTabs">;
    conversationStep?: OptionOf<"conversation">;
    sidePaneStep?: OptionOf<"sidePane">;
    /** The seam's ink, among the page's greys (theme.css `--color-seam`). */
    seam?: "ui" | "ui-2" | "ui-3" | "line" | "nest";
  } = $props();

  // Each turn of a dial puts the settings on their surfaces again.
  function elevated(node: HTMLElement) {
    return elevate(node, {
      sidebar: sidebarStep,
      tabBar: tabBarStep,
      tab: openTabFill,
      otherTabs: otherTabsFill,
      conversation: conversationStep,
      sidePane: sidePaneStep,
    });
  }
</script>

<div
  class="contents"
  style:--color-seam={`var(--color-${seam})`}
  {@attach elevated}
>
  <SidePaneLive />
</div>
