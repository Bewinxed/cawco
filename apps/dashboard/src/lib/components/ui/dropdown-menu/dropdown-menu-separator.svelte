<script lang="ts">
  import { DropdownMenu as DropdownMenuPrimitive } from "bits-ui";
  import { cn } from "#lib/utils.js";

  let {
    ref = $bindable(null),
    class: className,
    ...restProps
  }: DropdownMenuPrimitive.SeparatorProps = $props();
</script>

<!-- One that parts nothing (first, last, or after another) is not drawn (menu-item/ends.ts). -->
<DropdownMenuPrimitive.Separator
  class={cn("my-inside h-px bg-ui data-menu-stray:hidden", className)}
  data-slot="dropdown-menu-separator"
  bind:ref
  {...restProps}
/>
