<script lang="ts">
  /**
   * The kit's Button on the page beside the same buttons in a panel (its
   * states file's), so its step above each ground reads against it: a
   * lifted control stands one level above whatever surface it is in.
   */
  import { Elevated } from "#lib/components/ui/elevated/index.js";
  import Button from "./button.svelte";
  import { claimPrimary } from "./primary-seat.svelte.js";
  import PrimarySurface from "./primary-surface.svelte";

  const primary = claimPrimary();
</script>

{#snippet pair()}
  <div class="flex items-center gap-space-2">
    <Button label="Open in a new tab" variant="neutral" />
    <Button seat={primary} label="Start a session" />
  </div>
{/snippet}

<div class="flex flex-wrap items-center gap-space-4">
  <!-- The page and the panel, each a surface holding its own primary. -->
  <PrimarySurface>{@render pair()}</PrimarySurface>
  <Elevated look="panel">
    <PrimarySurface>{@render pair()}</PrimarySurface>
  </Elevated>
</div>
