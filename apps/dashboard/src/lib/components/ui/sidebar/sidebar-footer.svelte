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
     * The height it stands at, a CSS length, reserved while its caller asks:
     * the footer's full height by its own design, so one painted as its HTML
     * streams in stands at it from its first parsed line, its parts filling
     * it top-down, rather than growing up the rail a line at a time.
     */
    reserve?: string | null;
  } = $props();
</script>

<div
  class={cn("flex min-h-(--foot-reserve) flex-col gap-2 p-2", className)}
  data-sidebar="footer"
  data-slot="sidebar-footer"
  bind:this={ref}
  style:--foot-reserve={reserve ?? undefined}
  {...restProps}
>
  {@render children?.()}
</div>
