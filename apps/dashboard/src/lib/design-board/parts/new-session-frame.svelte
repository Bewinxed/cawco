<script lang="ts">
  /**
   * One scheme's frame for the New Session dialog: the real popover
   * (NewSessionPopover) held open from a stand-in for the sidebar's start
   * button, its layer kept in the frame (bits-ui `BitsConfig`
   * `defaultPortalTo`) so it draws in the frame's scheme. The frame is the
   * room its fixed layer stands in (`contain: layout`, as the kit's popover
   * frame), its pane's width and tall enough for the whole dialog under its
   * trigger, so the layer takes its side by the frame's room and draws
   * inside it.
   */
  import { BitsConfig } from "bits-ui";
  import NewSessionPopover from "#lib/cawco/spawn/NewSessionPopover.svelte";

  let layer = $state<HTMLElement | null>(null);
  let anchor = $state<HTMLElement | null>(null);
</script>

<div
  class="relative h-220 w-full bg-bg-2 p-space-4 contain-layout"
  data-slot="shell"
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
