<script lang="ts">
  /**
   * The desk's work layout as the app draws it (side-pane-live: the real
   * Shell over the parts' fleet, a conversation in front with three more as
   * tabs, its own pane open beside it on Library), each surface's elevation
   * set by a dial among the settings the app already has (elevations.ts):
   * the sidebar, the tab bar, the open tab, the other tabs, the
   * conversation's pane and the side pane. Every dial at its default draws
   * today's screen.
   */
  import SidePaneLive from "../parts/side-pane-shapes/side-pane-live.svelte";
  import { elevate, type Setting, SURFACES } from "./elevations";

  let {
    sidebar = SURFACES.sidebar.today,
    tabBar = SURFACES.tabBar.today,
    tab = SURFACES.tab.today,
    otherTabs = SURFACES.otherTabs.today,
    conversation = SURFACES.conversation.today,
    sidePane = SURFACES.sidePane.today,
  }: {
    sidebar?: Setting;
    tabBar?: Setting;
    tab?: Setting;
    otherTabs?: Setting;
    conversation?: Setting;
    sidePane?: Setting;
  } = $props();

  // Each turn of a dial puts its setting on its surface again.
  function elevated(node: HTMLElement) {
    return elevate(node, {
      sidebar,
      tabBar,
      tab,
      otherTabs,
      conversation,
      sidePane,
    });
  }
</script>

<div class="contents" {@attach elevated}>
  <SidePaneLive />
</div>
