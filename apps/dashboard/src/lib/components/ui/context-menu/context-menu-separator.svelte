<script lang="ts">
  import { ContextMenu as ContextMenuPrimitive } from "bits-ui";
  import { cn } from "#lib/utils.js";

  let {
    ref = $bindable(null),
    class: className,
    ...restProps
  }: ContextMenuPrimitive.SeparatorProps = $props();
</script>

<!-- One that parts nothing (first, last, or after another) is not drawn (menu-item/ends.ts). -->
<ContextMenuPrimitive.Separator
  class={cn("my-inside h-px bg-ui data-menu-stray:hidden", className)}
  data-slot="context-menu-separator"
  bind:ref
  {...restProps}
/>
