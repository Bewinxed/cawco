<script lang="ts">
  import type { HTMLAttributes } from "svelte/elements";
  import { cn, type WithElementRef } from "#lib/utils.js";

  let {
    ref = $bindable(null),
    class: className,
    reserve = null,
    children,
    ...restProps
  }: WithElementRef<HTMLAttributes<HTMLElement>> & {
    /**
     * The height it stands at, in px, reserved while its caller asks: the
     * footer as last measured, so one painted as its HTML streams in stands
     * at its full height from its first parsed line, its parts filling it
     * top-down, rather than growing up the rail a line at a time.
     */
    reserve?: number | null;
  } = $props();
</script>

<div
  class={cn("flex min-h-(--foot-reserve) flex-col gap-2 p-2", className)}
  data-sidebar="footer"
  data-slot="sidebar-footer"
  bind:this={ref}
  style:--foot-reserve={reserve ? `${reserve}px` : undefined}
  {...restProps}
>
  {@render children?.()}
</div>
