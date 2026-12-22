<script lang="ts">
  /**
   * The kit's Unfold in a frame of its own (its states file's): a line that
   * comes and goes in a column with a gap, under the control that asks for
   * it, what stands after it moving with it.
   */
  import { Button } from "#lib/components/ui/button/index.js";
  import Unfold from "./unfold.svelte";

  let {
    said,
    after,
    open = false,
  }: {
    /** The line that comes and goes. */
    said: string;
    /** What stands after it. */
    after: string;
    /** The line stands as the frame mounts. */
    open?: boolean;
  } = $props();

  // Its story's own until pressed (house/follows-props).
  let shown = $derived(open);
</script>

<div class="flex w-sm max-w-full flex-col items-start gap-items">
  <Button
    aria-expanded={shown}
    label={shown ? "Hide details" : "Show details"}
    onclick={() => {
      shown = !shown;
    }}
    size="sm"
  />
  {#if shown}
    <Unfold><p class="m-0 type-label text-pretty">{said}</p></Unfold>
  {/if}
  <p class="m-0 type-meta text-tx-2">{after}</p>
</div>
