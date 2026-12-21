<script lang="ts" module>
  import type { VariantProps } from "tailwind-variants/lite";
  import { tv } from "#lib/utils.js";

  /** Its callers' looks: the rail's content, its parts set apart by how
      the one above ends (design.css `rail-parts`), its foot fading under the rail's foot
      while more stands below (design.css `scroll-edge-foot`, its run
      written by platform/scroll-foot.ts). */
  const sidebarContentVariants = tv({
    variants: {
      pad: { none: "gap-items", rail: "rail-parts scroll-edge-foot" },
    },
    defaultVariants: { pad: "none" },
  });

  type SidebarContentLooks = VariantProps<typeof sidebarContentVariants>;
</script>

<script lang="ts">
  import type { HTMLAttributes } from "svelte/elements";
  import { scrollFoot } from "#lib/platform/scroll-foot.js";
  import { cn, type WithElementRef } from "#lib/utils.js";

  let {
    ref = $bindable(null),
    class: className,
    pad,
    children,
    ...restProps
  }: WithElementRef<HTMLAttributes<HTMLElement>> &
    SidebarContentLooks = $props();
</script>

<!-- In a sheet that rests or is on its way in (ui/sheet SheetFrame `data-rest`,
     `data-coming-in`) it does not scroll, and keeps where it was scrolled to:
     a box that scrolls is a compositing layer of its own in WebKit, painted
     only where it lay in view at the last commit, and the phone's sidebar
     slid in from off screen with its lower rows blank for its first frames
     (iOS 27.2 Simulator, 2026-12-05). It scrolls once the sheet stands.
     It scrolls up and down only: its inline axis is hidden and never
     overscrolls, so nothing in it, a row a pixel too wide or a label's
     hidden words, gives a finger room to pan it sideways (the phone's
     sheet slid sideways under the owner's thumb, 2026-12-17). -->
<div
  class={cn(
    "no-scrollbar flex min-h-0 flex-1 flex-col overflow-x-hidden overflow-y-auto fold-room-0 overscroll-x-none in-data-coming-in:overflow-hidden in-data-rest:overflow-hidden",
    sidebarContentVariants({ pad }),
    className
  )}
  data-sidebar="content"
  data-slot="sidebar-content"
  bind:this={ref}
  {@attach pad === "rail" && scrollFoot}
  {...restProps}
>
  {@render children?.()}
</div>
