<script lang="ts" module>
  import type { VariantProps } from "tailwind-variants/lite";
  import { tv } from "#lib/utils.js";

  const sidebarMenuButtonVariants = tv({
    base: "peer/menu-button group/menu-button mark-line focus-fill press-tint flex select-none items-center overflow-hidden rounded-sm py-space-2 text-left type-body transition-[width,height,padding,color,background-color] duration-(--duration-base) ease-out hover:text-tx active:text-tx disabled:pointer-events-none disabled:opacity-50 aria-disabled:pointer-events-none aria-disabled:opacity-50 data-active:text-tx shows-layer:hover:text-tx [&>span:last-child:not([data-box])]:min-w-0 [&>span:last-child:not([data-box])]:overflow-clip [&>span:last-child:not([data-box])]:text-ellipsis [&>span:last-child:not([data-box])]:whitespace-nowrap [&>svg]:size-icon-16 [&>svg]:shrink-0 [&>svg]:text-tx-2",
    variants: {
      variant: {
        default: "hover:text-tx",
        outline: "ground-here edge-flat hover:text-tx",
      },
      size: {
        default: "h-row type-body",
        sm: "h-space-8 type-meta",
        lg: "h-14 px-space-3 type-label",
      },
      /** The rail's own rows: a destination in the nav band (body type, the
          nav row's height, 44px under a finger), a project in the list (a
          row of the rail's trees, on a compact session row's axes and
          height, `--row-compact-*`, so its name stands on the column a
          project's group in Recent and every session under either stand
          on; the touch floor tall under a finger), and the avatar: a 30px square that pads nothing, its touch
          area reaching 44px past its box (The 44 Touch Rule). */
      row: {
        nav: "row-inset min-h-control-sm gap-inside type-body coarse:min-h-control-lg [&>:is(svg,img)]:mark-room",
        list: "row-inset h-control-sm gap-inside py-0 coarse:h-control-lg [&>:is(svg,img,.tree-mark)]:mark-room",
        avatar:
          "hitbox pointer-coarse:hitbox:touch-area size-control-sm justify-center overflow-visible p-0",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  });

  type SidebarMenuButtonVariant = VariantProps<
    typeof sidebarMenuButtonVariants
  >["variant"];
  type SidebarMenuButtonSize = VariantProps<
    typeof sidebarMenuButtonVariants
  >["size"];
  type SidebarMenuButtonRow = VariantProps<
    typeof sidebarMenuButtonVariants
  >["row"];
</script>

<script lang="ts">
  import type { Snippet } from "svelte";
  import type { HTMLAttributes } from "svelte/elements";
  import { cn, type WithElementRef } from "#lib/utils.js";

  let {
    ref = $bindable(null),
    class: className,
    children,
    child,
    variant = "default",
    size = "default",
    row,
    isActive = false,
    ...restProps
  }: WithElementRef<HTMLAttributes<HTMLButtonElement>, HTMLButtonElement> & {
    isActive?: boolean;
    variant?: SidebarMenuButtonVariant;
    size?: SidebarMenuButtonSize;
    row?: SidebarMenuButtonRow;
    child?: Snippet<[{ props: Record<string, unknown> }]>;
  } = $props();

  const buttonProps = $derived({
    class: cn(sidebarMenuButtonVariants({ variant, size, row }), className),
    "data-slot": "sidebar-menu-button",
    "data-sidebar": "menu-button",
    /* One selector for every row the rail's hover ghost lands on. */
    "data-rail-row": "",
    "data-size": size,
    "data-active": isActive,
    ...restProps,
  });
</script>

{#if child}
  {@render child({ props: buttonProps })}
{:else}
  <button type="button" bind:this={ref} {...buttonProps}>
    {@render children?.()}
  </button>
{/if}
