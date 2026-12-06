<script lang="ts" module>
  import { seedParts } from "./fleet";

  seedParts();
</script>

<script lang="ts">
  /**
   * The app's sidebar on the parts page, as the real shell stands it
   * (sidebar-live.svelte): the desk's rail in the Shell itself, and the
   * phone's sheet; or, `away`, the Shell with the rail put away behind its
   * toggle. The Shell is one to a page (its hang layer, its bar's tab
   * columns and the workspace it lays out are the page's), so each story
   * draws one, in the scheme the graph's View sets.
   */
  import SidebarLive from "#lib/cawco/sidebar-live.svelte";

  let {
    away = false,
  }: {
    /** The rail put away behind its toggle. */
    away?: boolean;
  } = $props();
</script>

<div class="flex flex-wrap items-start gap-space-4">
  {#if away}
    <SidebarLive at="away" />
  {:else}
    <SidebarLive at="desk" />
    <SidebarLive at="sheet" />
  {/if}
</div>
