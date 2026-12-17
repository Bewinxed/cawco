<script lang="ts">
  /**
   * One part of the rail (its places, Recent, Projects, Machines). It draws
   * nothing, so it pads nothing: its rows carry the rail's inset
   * (`row-inset`), and the rail's content parts one section from the next
   * (`gap-sections`, SidebarContent).
   */
  import type { HTMLAttributes } from "svelte/elements";
  import { cn, type WithElementRef } from "#lib/utils.js";

  let {
    ref = $bindable(null),
    class: className,
    children,
    ...restProps
  }: WithElementRef<HTMLAttributes<HTMLElement>> = $props();
</script>

<div
  class={cn("relative flex w-full min-w-0 flex-col", className)}
  data-sidebar="group"
  data-slot="sidebar-group"
  bind:this={ref}
  {...restProps}
>
  {@render children?.()}
</div>
