<script lang="ts">
  /**
   * A list of the rail's rows. Rows with no edge of their own touch: each
   * row's height parts it from the next (theme.css, Space by relationship).
   */
  import type { HTMLAttributes } from "svelte/elements";
  import { cn, type WithElementRef } from "#lib/utils.js";

  let {
    ref = $bindable(null),
    class: className,
    children,
    ...restProps
  }: WithElementRef<
    HTMLAttributes<HTMLUListElement>,
    HTMLUListElement
  > = $props();
</script>

<ul
  class={cn("flex w-full min-w-0 flex-col gap-0", className)}
  data-sidebar="menu"
  data-slot="sidebar-menu"
  bind:this={ref}
  {...restProps}
>
  {@render children?.()}
</ul>
