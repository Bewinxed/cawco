<script lang="ts" module>
  import { seedParts } from "./fleet";

  seedParts();
</script>

<script lang="ts">
  /**
   * The desk's sidebar flat, beside today's for a pick, light beside dark:
   * the real sidebar (sidebar-live `desk`) over the same fleet, drawn with
   * its flat direction (Sidebar `flat`): Recent's days as small labels and
   * its projects as quiet headings, the sessions one indent under them with
   * no nesting lines, sections parted by room alone, and the limits a line
   * per account. Today's sidebar is unchanged until one is picked.
   */
  import SidebarLive from "#lib/cawco/sidebar-live.svelte";
  import SchemePair from "./SchemePair.svelte";
</script>

<SchemePair>
  {#snippet children()}
    <div class="flex flex-wrap items-start gap-space-4">
      <figure class="flex max-w-full min-w-0 flex-col items-start gap-space-2">
        <SidebarLive at="desk" />
        <figcaption class="text-tx-2 type-meta">Today</figcaption>
      </figure>
      <figure class="flex max-w-full min-w-0 flex-col items-start gap-space-2">
        <SidebarLive at="desk" flat />
        <figcaption class="text-tx-2 type-meta">Flat</figcaption>
      </figure>
    </div>
  {/snippet}
</SchemePair>
