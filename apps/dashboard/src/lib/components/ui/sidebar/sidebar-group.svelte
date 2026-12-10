<script lang="ts" module>
  import type { VariantProps } from "tailwind-variants/lite";
  import { tv } from "#lib/utils.js";

  /** Its callers' looks: the rail's sections, whose own label separates
      them, pad a step on each side and a hairline above and below. */
  const sidebarGroupVariants = tv({
    variants: {
      pad: {
        rail: "px-space-2 py-space-1",
        /* A sidebar part's (SidebarPart): the rail's room, its tokens, once
           between the rail's edge and its rows and once between one part
           and the next (above each part, and under the last). */
        part: "gap-space-1 px-rail-pad-x pt-rail-pad-y pb-0 last:pb-rail-pad-y",
      },
    },
  });

  type SidebarGroupLooks = VariantProps<typeof sidebarGroupVariants>;
</script>

<script lang="ts">
  import type { HTMLAttributes } from "svelte/elements";
  import { cn, type WithElementRef } from "#lib/utils.js";

  let {
    ref = $bindable(null),
    class: className,
    pad,
    children,
    ...restProps
  }: WithElementRef<HTMLAttributes<HTMLElement>> & SidebarGroupLooks = $props();
</script>

<div
  class={cn(
    "relative flex w-full min-w-0 flex-col p-space-2",
    sidebarGroupVariants({ pad }),
    className
  )}
  data-sidebar="group"
  data-slot="sidebar-group"
  bind:this={ref}
  {...restProps}
>
  {@render children?.()}
</div>
