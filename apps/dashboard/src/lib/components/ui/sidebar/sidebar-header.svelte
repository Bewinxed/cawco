<script lang="ts">
  /**
   * The phone's sidebar head: its brand row, an item's room above and
   * below it. It draws nothing, so the room is its margin.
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
  class={cn("my-items flex flex-col gap-items", className)}
  data-sidebar="header"
  data-slot="sidebar-header"
  bind:this={ref}
  {...restProps}
>
  {@render children?.()}
</div>
