<script lang="ts" module>
  import type { VariantProps } from "tailwind-variants/lite";
  import { tv } from "#lib/utils.js";

  /** Its callers' looks. `row` (the default): the row's own ink, the
      selected ink while its row is chosen. `live`: a live count in the live
      pair, which turns to the attention pair while something is blocked
      (`data-blocked`); its ink is its own, whatever the row's state. Its
      colours move between the pairs as Badge's do (`transition-control`). */
  const sidebarMenuBadgeVariants = tv({
    variants: {
      tone: {
        row: "text-tx peer-data-active/menu-button:text-accent",
        live: "bg-bg-2 text-live data-blocked:bg-bg-2 data-blocked:text-caution",
      },
    },
    defaultVariants: { tone: "row" },
  });

  type SidebarMenuBadgeLooks = VariantProps<typeof sidebarMenuBadgeVariants>;
</script>

<script lang="ts">
  import type { HTMLAttributes } from "svelte/elements";
  import { cn, type WithElementRef } from "#lib/utils.js";

  let {
    ref = $bindable(null),
    class: className,
    tone,
    children,
    ...restProps
  }: WithElementRef<HTMLAttributes<HTMLElement>> &
    SidebarMenuBadgeLooks = $props();
</script>

<!-- Centred on its row whatever the row's height (a nav row is 40px, 44px
     under a finger): its item is the row, so the badge stands between the
     item's top and bottom edges with the free height split above and below. -->
<div
  data-num
  class={cn(
    "pointer-events-none absolute inset-y-0 end-space-1 my-auto flex h-icon-lg min-w-icon-lg",
    "select-none items-center justify-center",
    "rounded-xs px-space-1",
    "num type-meta transition-control",
    sidebarMenuBadgeVariants({ tone }),
    className
  )}
  data-sidebar="menu-badge"
  data-slot="sidebar-menu-badge"
  bind:this={ref}
  {...restProps}
>
  {@render children?.()}
</div>
