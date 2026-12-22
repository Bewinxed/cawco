<script lang="ts" module>
  import type { VariantProps } from "tailwind-variants/lite";
  import { tv } from "#lib/utils.js";

  /** Its callers' looks: its glyph and words a menu item's gap apart,
      which every menu item now has as a mark box; `item` adds nothing and
      goes with the app pass that drops it from its callers. */
  const contextMenuSubTriggerVariants = tv({
    variants: { gap: { item: "" } },
  });

  type ContextMenuSubTriggerLooks = VariantProps<
    typeof contextMenuSubTriggerVariants
  >;
</script>

<script lang="ts">
  import { ContextMenu as ContextMenuPrimitive } from "bits-ui";
  import { menuItemVariants } from "#lib/components/ui/menu-item/index.js";
  import { triggerAnchor } from "#lib/components/ui/trigger-anchor.js";
  import { IconChevronRight } from "#lib/icons.js";
  import { cn, type WithoutChild } from "#lib/utils.js";

  let {
    ref = $bindable(null),
    class: className,
    inset,
    gap,
    style,
    children,
    ...restProps
  }: WithoutChild<ContextMenuPrimitive.SubTriggerProps> &
    ContextMenuSubTriggerLooks & {
      inset?: boolean;
    } = $props();

  const uid = $props.id();
</script>

<ContextMenuPrimitive.SubTrigger
  class={cn(
    menuItemVariants(),
    "cursor-default select-none type-label outline-hidden shows-layer:bg-ui [&_svg:not([class*='size-'])]:size-icon-16 [&_svg]:pointer-events-none [&_svg]:shrink-0",
    contextMenuSubTriggerVariants({ gap }),
    className
  )}
  data-inset={inset}
  data-menu-item
  data-row-lit={false}
  data-slot="context-menu-sub-trigger"
  {...triggerAnchor(uid, style)}
  bind:ref
  {...restProps}
>
  {@render children?.()}
  <IconChevronRight class="ms-auto" />
</ContextMenuPrimitive.SubTrigger>
