<script lang="ts" module>
  import type { VariantProps } from "tailwind-variants";
  import { tv } from "#lib/utils.js";

  /**
   * Its callers' looks: `whole`, painted once the page's HTML has brought
   * the footer whole (its last child, the end mark served regions wait
   * for). A footer stands on its rail's foot, so one painted as its HTML
   * streamed in grew up the rail as the rest was parsed: the rail's limits
   * a line at a time, its settings a button at a time, each pushing the
   * ones before it.
   */
  const sidebarFooterVariants = tv({
    variants: { paint: { whole: "not-has-[>[data-served-end]]:invisible" } },
  });

  type SidebarFooterLooks = VariantProps<typeof sidebarFooterVariants>;
</script>

<script lang="ts">
  import type { HTMLAttributes } from "svelte/elements";
  import { cn, type WithElementRef } from "#lib/utils.js";

  let {
    ref = $bindable(null),
    class: className,
    paint,
    children,
    ...restProps
  }: WithElementRef<HTMLAttributes<HTMLElement>> &
    SidebarFooterLooks = $props();
</script>

<div
  class={cn(
    "flex flex-col gap-2 p-2",
    sidebarFooterVariants({ paint }),
    className
  )}
  data-sidebar="footer"
  data-slot="sidebar-footer"
  bind:this={ref}
  {...restProps}
>
  {@render children?.()}
  {#if paint === "whole"}
    <i data-served-end hidden></i>
  {/if}
</div>
