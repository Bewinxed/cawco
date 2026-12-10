<script lang="ts" module>
  import { seedParts } from "./fleet";

  seedParts();
</script>

<script lang="ts">
  /**
   * The app's sidebar on the parts page, as the real Shell stands it
   * (sidebar-live.svelte) at the frame's width: the desk's rail, or on a
   * phone the sheet pressed open from the bar's toggle; `away`, the Shell
   * with the rail put away behind its toggle. The Shell is one to a page
   * (its hang layer, its bar's tab columns and the workspace it lays out are
   * the page's), so each story draws one, in the scheme the graph sets.
   */
  import SidebarLive from "#lib/cawco/sidebar-live.svelte";

  let {
    away = false,
  }: {
    /** The sidebar put away behind its toggle. */
    away?: boolean;
  } = $props();
</script>

<SidebarLive {away} />
