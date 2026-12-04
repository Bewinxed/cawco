<script lang="ts" module>
  import { seedParts } from "./fleet";

  // The parts' fleet, once a page (fleet.ts).
  seedParts();
</script>

<script lang="ts">
  /**
   * The New Session dialog on a desk, light beside dark: the real popover
   * over the parts' fleet, its machines, projects and harnesses.
   */
  import NewSessionFrame from "./new-session-frame.svelte";
  import SchemePair from "./SchemePair.svelte";
</script>

<SchemePair>
  {#snippet children()}
    <NewSessionFrame />
  {/snippet}
</SchemePair>
