<script lang="ts" module>
  import { seedParts } from "./fleet";

  seedParts();
</script>

<script lang="ts">
  /**
   * The desk's sidebar floating as a card, light beside dark: the real
   * sidebar, a panel one step above the page with the kit's large corner,
   * held in from the screen's edges by the bar's inset (`bar-inset`), its
   * toggle in its own corner.
   */
  import RailToggle from "#lib/cawco/RailToggle.svelte";
  import Sidebar from "#lib/cawco/Sidebar.svelte";
  import { Elevated } from "#lib/components/ui/elevated/index.js";
  import SchemePair from "./SchemePair.svelte";
</script>

<SchemePair>
  {#snippet children()}
    <!-- The shell's corner: the page's ground, the sidebar a card on it. -->
    <div
      class="relative flex h-190 w-(--frame-w) max-w-full overflow-clip bg-bg-2 p-bar-inset"
      data-slot="shell"
      style:--frame-w={"calc(var(--spacing-rail) + var(--spacing-board-column))"}
    >
      <div class="flex w-rail min-w-0 flex-none">
        <Elevated as="aside" class="min-w-0 flex-1" flush look="panel">
          <Sidebar narrow={false} toggleRoom />
          <RailToggle away={false} onclick={() => undefined} />
        </Elevated>
      </div>
    </div>
  {/snippet}
</SchemePair>
