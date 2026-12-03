<script lang="ts" module>
  import { seedParts } from "./fleet";

  seedParts();
</script>

<script lang="ts">
  /**
   * The app's sidebar on the parts page: the sidebar's own states file's
   * fixture (sidebar-live.svelte), which mounts the real sidebar in the
   * shell's corner over the product-shaped fleet, in each place it stands:
   * the desk's rail, put away behind its toggle, and the phone's sheet,
   * light beside dark.
   */
  import SidebarLive from "#lib/cawco/sidebar-live.svelte";
  import SchemePair from "./SchemePair.svelte";

  const PLACES = [
    { at: "desk", label: "On a desk" },
    { at: "away", label: "Put away" },
    { at: "sheet", label: "The phone's sheet" },
  ] as const;
</script>

<SchemePair>
  {#snippet children()}
    <div class="flex flex-wrap items-start gap-space-4">
      {#each PLACES as place (place.at)}
        <figure
          class="flex max-w-full min-w-0 flex-col items-start gap-space-2"
        >
          <SidebarLive at={place.at} />
          <figcaption class="text-tx-2 type-meta max-phone:ps-space-4">
            {place.label}
          </figcaption>
        </figure>
      {/each}
    </div>
  {/snippet}
</SchemePair>
