<script lang="ts">
  import { Dialog as SheetPrimitive } from "bits-ui";
  import { scrimVariants } from "#lib/components/ui/dialog/dialog-overlay.svelte";
  import Scrim from "#lib/components/ui/dialog/scrim.svelte";
  import { cn, type WithoutChildrenOrChild } from "#lib/utils.js";

  let {
    ref = $bindable(null),
    class: className,
    keep = false,
    rest = false,
    ...restProps
  }: WithoutChildrenOrChild<SheetPrimitive.OverlayProps> & {
    /** Kept between opens with its sheet (sheet-content `keep`). */
    keep?: boolean;
    /** Kept, shut and its exit played: at rest with its sheet (Scrim `rest`). */
    rest?: boolean;
  } = $props();
</script>

<!-- A scrim fading out lets presses through to the page (floating-presence);
     open or closing, it is said on the root for the screen's edges (page-marks). -->
<SheetPrimitive.Overlay
  class={cn(scrimVariants(), "fixed inset-0 z-(--layer-float)", className)}
  data-slot="sheet-overlay"
  forceMount={keep}
  bind:ref
  {...restProps}
>
  {#snippet child({ props, open })}
    <Scrim {open} {props} {rest} />
  {/snippet}
</SheetPrimitive.Overlay>
