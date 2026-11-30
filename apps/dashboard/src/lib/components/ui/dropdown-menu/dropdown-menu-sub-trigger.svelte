<script lang="ts">
  import { DropdownMenu as DropdownMenuPrimitive } from "bits-ui";
  import { menuItemVariants } from "#lib/components/ui/menu-item/index.js";
  import { IconChevronRight } from "#lib/icons.js";
  import { cn } from "#lib/utils.js";

  let {
    ref = $bindable(null),
    class: className,
    inset,
    children,
    ...restProps
  }: DropdownMenuPrimitive.SubTriggerProps & {
    inset?: boolean;
  } = $props();
</script>

<DropdownMenuPrimitive.SubTrigger
  class={cn(
    menuItemVariants(),
    "cursor-default select-none type-label outline-hidden shows-layer:bg-ui data-inset:ps-[calc(var(--mark-px)+1cap+var(--mark-gap))] [&_svg:not([class*='size-'])]:size-icon-md [&_svg]:pointer-events-none [&_svg]:shrink-0",
    className
  )}
  data-inset={inset}
  data-menu-item
  data-slot="dropdown-menu-sub-trigger"
  bind:ref
  {...restProps}
>
  {@render children?.()}
  <IconChevronRight class="ml-auto" />
</DropdownMenuPrimitive.SubTrigger>
