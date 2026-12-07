<script lang="ts" module>
  import { seedParts } from "./fleet";

  seedParts();
</script>

<script lang="ts">
  /**
   * The app's sidebar on the parts page, as the real shell stands it
   * (sidebar-live.svelte), one place to a story: the desk's rail in the
   * Shell itself, the phone's sheet, or the Shell with the rail put away
   * behind its toggle. The Shell is one to a page (its hang layer, its
   * bar's tab columns and the workspace it lays out are the page's), so
   * each story draws one, in the scheme the graph's View sets.
   */
  import SidebarLive from "#lib/cawco/sidebar-live.svelte";

  let {
    at = "desk",
  }: {
    /** Where the sidebar stands: the desk's rail, the phone's sheet, or put away behind its toggle. */
    at?: "desk" | "sheet" | "away";
  } = $props();
</script>

<SidebarLive {at} />
