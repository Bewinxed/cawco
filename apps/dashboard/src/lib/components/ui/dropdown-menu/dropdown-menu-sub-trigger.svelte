<script lang="ts">
  import { DropdownMenu as DropdownMenuPrimitive } from "bits-ui";
  import { menuItemVariants } from "#lib/components/ui/menu-item/index.js";
  import { triggerAnchor } from "#lib/components/ui/trigger-anchor.js";
  import { IconChevronRight } from "#lib/icons.js";
  import { cn } from "#lib/utils.js";

  let {
    ref = $bindable(null),
    class: className,
    inset,
    style,
    children,
    ...restProps
  }: DropdownMenuPrimitive.SubTriggerProps & {
    inset?: boolean;
  } = $props();

  const uid = $props.id();
</script>

<DropdownMenuPrimitive.SubTrigger
  class={cn(
    menuItemVariants(),
    "cursor-default select-none type-label outline-hidden shows-layer:bg-ui [&_svg:not([class*='size-'])]:size-icon-16 [&_svg]:pointer-events-none [&_svg]:shrink-0",
    className
  )}
  data-inset={inset}
  data-menu-item
  data-row-lit={false}
  data-slot="dropdown-menu-sub-trigger"
  {...triggerAnchor(uid, style)}
  bind:ref
  {...restProps}
>
  {@render children?.()}
  <IconChevronRight class="ms-auto" />
</DropdownMenuPrimitive.SubTrigger>
