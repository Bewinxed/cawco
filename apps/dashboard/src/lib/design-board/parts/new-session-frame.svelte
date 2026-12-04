<script lang="ts">
  /**
   * One scheme's frame for the New Session dialog: the real popover
   * (NewSessionPopover) held open from a stand-in for the sidebar's start
   * button, its layer kept in the frame (bits-ui `BitsConfig`
   * `defaultPortalTo`) so it draws in the frame's scheme.
   */
  import { BitsConfig } from "bits-ui";
  import NewSessionPopover from "#lib/cawco/spawn/NewSessionPopover.svelte";

  let layer = $state<HTMLElement | null>(null);
  let anchor = $state<HTMLElement | null>(null);
</script>

<div
  class="relative h-190 w-(--frame-w) max-w-full overflow-clip bg-bg-2 p-space-4"
  data-slot="shell"
  style:--frame-w="calc(var(--spacing-rail) + var(--spacing-board-column))"
>
  <div
    aria-hidden="true"
    class="size-control-md"
    data-start-session
    bind:this={anchor}
  ></div>
  <div bind:this={layer}></div>
  {#if layer && anchor}
    <BitsConfig defaultPortalTo={layer}>
      <NewSessionPopover {anchor} onclose={() => undefined} open />
    </BitsConfig>
  {/if}
</div>
