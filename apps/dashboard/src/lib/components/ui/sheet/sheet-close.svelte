<script lang="ts">
  /**
   * A sheet's Close drawn in a row of the content's own, on a sheet whose
   * content names it from that first row (Sheet Content `titleHidden`): the
   * kit's one layer Close (ui/layer-close), as every sheet, drawer and
   * dialog draws it.
   */
  import { Dialog as SheetPrimitive } from "bits-ui";
  import { LayerClose } from "#lib/components/ui/layer-close/index.js";

  let {
    ref = $bindable(null),
    ...restProps
  }: Omit<SheetPrimitive.CloseProps, "children" | "child"> = $props();
</script>

<SheetPrimitive.Close bind:ref {...restProps}>
  {#snippet child({ props })}
    <LayerClose {props} />
  {/snippet}
</SheetPrimitive.Close>
