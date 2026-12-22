<script lang="ts">
  /**
   * The desk's work layout as the app draws it (side-pane-live: the real
   * Shell over the parts' fleet, a conversation in front with three more as
   * tabs, its own pane open beside it on Library), its surfaces' elevations
   * set by dials among the settings the app already has (elevations.ts):
   * a set for the whole screen, then one dial a surface (the sidebar, the
   * tab bar, the open tab, the other tabs, the conversation's pane and the
   * side pane) that takes the set's setting until it names its own. Today's
   * set draws today's screen.
   */
  import SidePaneLive from "../parts/side-pane-shapes/side-pane-live.svelte";
  import {
    elevate,
    FROM_SET,
    SETS,
    type Elevations,
    type OptionOf,
    type SetName,
    type Setting,
  } from "./elevations";

  /** A surface's dial: one of its settings, or the set's. */
  type Stop<N extends keyof Elevations> = OptionOf<N> | typeof FROM_SET;

  let {
    set = "Today",
    sidebarLevel = FROM_SET,
    tabBarLevel = FROM_SET,
    openTabLevel = FROM_SET,
    otherTabsLevel = FROM_SET,
    conversationLevel = FROM_SET,
    sidePaneLevel = FROM_SET,
    seam = "ui-3",
  }: {
    set?: SetName;
    sidebarLevel?: Stop<"sidebar">;
    tabBarLevel?: Stop<"tabBar">;
    openTabLevel?: Stop<"tab">;
    otherTabsLevel?: Stop<"otherTabs">;
    conversationLevel?: Stop<"conversation">;
    sidePaneLevel?: Stop<"sidePane">;
    /** The seam's ink, among the page's greys (theme.css `--color-seam`). */
    seam?: "ui" | "ui-2" | "ui-3" | "line" | "nest";
  } = $props();

  /** A surface's dial, or the set's setting while it stands at "From the set". */
  const pick = (stop: Setting | typeof FROM_SET, fromSet: Setting): Setting =>
    stop === FROM_SET ? fromSet : stop;

  // Each turn of a dial puts the settings on their surfaces again.
  function elevated(node: HTMLElement) {
    const from = SETS[set] ?? SETS.Today;
    return elevate(node, {
      sidebar: pick(sidebarLevel, from.sidebar),
      tabBar: pick(tabBarLevel, from.tabBar),
      tab: pick(openTabLevel, from.tab),
      otherTabs: pick(otherTabsLevel, from.otherTabs),
      conversation: pick(conversationLevel, from.conversation),
      sidePane: pick(sidePaneLevel, from.sidePane),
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
