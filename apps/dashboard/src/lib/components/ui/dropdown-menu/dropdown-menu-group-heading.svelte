<script lang="ts">
  import { DropdownMenu as DropdownMenuPrimitive } from "bits-ui";
  import type { ComponentProps } from "svelte";
  import { menuHeadingVariants } from "#lib/components/ui/menu-item/index.js";
  import { cn } from "#lib/utils.js";

  let {
    ref = $bindable(null),
    class: className,
    ...restProps
  }: ComponentProps<typeof DropdownMenuPrimitive.GroupHeading> = $props();
</script>

<!-- A group's heading: the floating surfaces' one section heading
     (menu-item `menuHeadingVariants`). -->
<DropdownMenuPrimitive.GroupHeading
  class={cn(menuHeadingVariants(), className)}
  data-slot="dropdown-menu-group-heading"
  bind:ref
  {...restProps}
/>
