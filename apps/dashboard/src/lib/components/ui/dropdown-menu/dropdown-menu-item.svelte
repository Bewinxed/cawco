<script lang="ts" module>
  import type { VariantProps } from "tailwind-variants/lite";
  import { tv } from "#lib/utils.js";

  /** Its callers' looks: an artifact's row stands on the artifact row's
      measure (Files' surface brief, Files: "rows on the artifact row's
      measure (44px)"). */
  const dropdownMenuItemVariants = tv({
    variants: {
      row: { artifact: "min-h-control-lg mark-h-control-lg" },
    },
  });

  type DropdownMenuItemLooks = VariantProps<typeof dropdownMenuItemVariants>;
</script>

<script lang="ts">
  import { DropdownMenu as DropdownMenuPrimitive } from "bits-ui";
  import { menuItemVariants } from "#lib/components/ui/menu-item/index.js";
  import { cn } from "#lib/utils.js";

  let {
    ref = $bindable(null),
    class: className,
    inset,
    variant = "default",
    row,
    ...restProps
  }: DropdownMenuPrimitive.ItemProps &
    DropdownMenuItemLooks & {
      inset?: boolean;
      variant?: "default" | "destructive";
    } = $props();
</script>

<DropdownMenuPrimitive.Item
  class={cn(
    menuItemVariants(),
    "group/dropdown-menu-item relative flex",
    "cursor-default select-none type-label",
    "outline-hidden data-disabled:pointer-events-none",
    "data-inset:ps-[calc(var(--mark-px)+1cap+var(--mark-gap))]",
    "data-[variant=destructive]:text-danger",
    "data-disabled:opacity-50",
    "data-[variant=destructive]:focus:text-danger",
    "[&_svg:not([class*='size-'])]:size-icon-md",
    "[&_svg]:pointer-events-none [&_svg]:shrink-0",
    "data-[variant=destructive]:[&>svg]:text-danger",
    dropdownMenuItemVariants({ row }),
    className
  )}
  data-inset={inset}
  data-menu-item
  data-slot="dropdown-menu-item"
  data-variant={variant}
  bind:ref
  {...restProps}
/>
