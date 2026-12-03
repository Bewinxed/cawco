<script lang="ts" module>
  import { seedParts } from "./fleet";

  seedParts();
</script>

<script lang="ts">
  /**
   * Two directions for the desk's sidebar, side by side for a pick, light
   * beside dark: today's rail, flush to the screen's edge on the page's
   * ground (sidebar-live `desk`), and the same sidebar floating as a card,
   * a panel one step above the page with the kit's large corner, held in
   * from the screen's edges by the bar's inset (`bar-inset`), its toggle
   * in its own corner. Only the frame differs: the sidebar in it is the
   * real one, over the same fleet. The product's sidebar is today's until
   * one is picked.
   */
  import RailToggle from "#lib/cawco/RailToggle.svelte";
  import Sidebar from "#lib/cawco/Sidebar.svelte";
  import SidebarLive from "#lib/cawco/sidebar-live.svelte";
  import { Elevated } from "#lib/components/ui/elevated/index.js";
  import SchemePair from "./SchemePair.svelte";
</script>

<SchemePair>
  {#snippet children()}
    <div class="flex flex-wrap items-start gap-space-4">
      <figure class="flex max-w-full min-w-0 flex-col items-start gap-space-2">
        <SidebarLive at="desk" />
        <figcaption class="text-tx-2 type-meta">Today: on the edge</figcaption>
      </figure>
      <figure class="flex max-w-full min-w-0 flex-col items-start gap-space-2">
        <!-- The shell's corner: the page's ground, the sidebar a card on it. -->
        <div
          class="relative flex h-190 w-(--frame-w) max-w-full overflow-clip bg-bg-2 p-bar-inset"
          data-slot="shell"
          style:--frame-w="calc(var(--spacing-rail) +
          var(--spacing-board-column))"
        >
          <Elevated
            as="aside"
            class="flex w-rail min-w-0 flex-none"
            flush
            look="panel"
          >
            <Sidebar narrow={false} toggleRoom />
            <RailToggle away={false} onclick={() => undefined} />
          </Elevated>
        </div>
        <figcaption class="text-tx-2 type-meta">Floating</figcaption>
      </figure>
    </div>
  {/snippet}
</SchemePair>
