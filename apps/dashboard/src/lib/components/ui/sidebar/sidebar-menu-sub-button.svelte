<script lang="ts" module>
  import type { VariantProps } from "tailwind-variants/lite";
  import { tv } from "#lib/utils.js";

  /** Its callers' looks, each as they drew it. */
  const sidebarMenuSubButtonVariants = tv({
    variants: {
      /** A row of the rail's trees on a compact session row's axes and
          height (SessionRow, `session-row-row`): its words on the rail's
          inset (`row-inset`), its mark as square as its line; tall
          (`data-tall`), among the home's two-line rows, at their height. */
      row: {
        "compact-tall":
          "row-inset h-control-sm gap-inside data-tall:h-12 [&>.tree-mark]:mark-room",
      },
      tone: { muted: "text-tx-2" },
    },
  });

  type SidebarMenuSubButtonLooks = VariantProps<
    typeof sidebarMenuSubButtonVariants
  >;
</script>

<script lang="ts">
  import type { Snippet } from "svelte";
  import type { HTMLAnchorAttributes } from "svelte/elements";
  import { cn, type WithElementRef } from "#lib/utils.js";

  let {
    ref = $bindable(null),
    children,
    child,
    class: className,
    size = "md",
    isActive = false,
    row,
    tone,
    ...restProps
  }: WithElementRef<HTMLAnchorAttributes> &
    SidebarMenuSubButtonLooks & {
      child?: Snippet<[{ props: Record<string, unknown> }]>;
      size?: "sm" | "md";
      isActive?: boolean;
    } = $props();

  const mergedProps = $derived({
    class: cn(
      "mark-line focus-fill flex min-w-0 items-center overflow-hidden rounded-sm text-tx hover:text-tx active:text-tx disabled:pointer-events-none disabled:opacity-50 aria-disabled:pointer-events-none aria-disabled:opacity-50 data-[size=md]:type-label data-[size=sm]:type-meta data-active:text-accent [&>span:last-child]:min-w-0 [&>span:last-child]:overflow-clip [&>span:last-child]:text-ellipsis [&>span:last-child]:whitespace-nowrap [&>svg]:size-icon-16 [&>svg]:shrink-0 [&>svg]:text-tx",
      sidebarMenuSubButtonVariants({ row, tone }),
      className
    ),
    "data-slot": "sidebar-menu-sub-button",
    "data-sidebar": "menu-sub-button",
    /* One selector for every row the rail's hover ghost lands on. */
    "data-rail-row": "",
    "data-size": size,
    "data-active": isActive,
    ...restProps,
  });
</script>

{#if child}
  {@render child({ props: mergedProps })}
{:else}
  <!-- biome-ignore lint/a11y/useValidAnchor: href comes from restProps, supplied by the consumer of this generic wrapper -->
  <a bind:this={ref} {...mergedProps}> {@render children?.()} </a>
{/if}
