<script lang="ts" module>
  import type { VariantProps } from "tailwind-variants/lite";
  import { tv } from "#lib/utils.js";

  /** Its callers' looks, each as they drew it: the line in the hairline
      ink, the control's under the pointer and the muted ink while it is
      dragged, its colour easing over --duration-fast. A pane grid's is the
      house hairline at rest, the one kind of divider its views stand
      between, and thickens under the pointer to its grip's width (its
      `after`, the hit area, filled in the hover ink), so it reads as
      draggable on approach; it marks the drag with paneforge's keyboard or
      pointer state, and eases only with motion. A split's
      side handle draws no line, its surface floating on its own edge: its
      hit area straddles the card's leading edge, the split's inset
      (space-4, Split) past the pane's. A split's
      handle is gone while its surface is shut (`data-hidden`); while the
      surface has the whole split (`data-expanded`) the handle stands on the
      page area's edge, under the sidebar's grip (a grip's width centred on
      the rail's edge, Shell), so its hit area is the surface's first grip's
      width instead, from its first pixel: the grip keeps the pixels it
      covers, and a stroke begun a few pixels further in is the page's. */
  const resizableHandleVariants = tv({
    variants: {
      look: {
        split:
          "z-1 bg-transparent after:w-space-3 after:left-split-grip-at data-hidden:hidden data-expanded:after:left-px data-expanded:after:w-1.5 data-expanded:after:translate-x-0",
        grid: "z-1 bg-ui after:rounded-pill not-active-keyboard:not-active-pointer:hover:bg-ui-2 not-active-keyboard:not-active-pointer:hover:after:bg-ui-2 active-keyboard:bg-tx-2 active-pointer:bg-tx-2 motion-safe:transition-[background-color] motion-safe:duration-(--duration-fast) motion-safe:ease-out motion-safe:after:transition-[background-color] motion-safe:after:duration-(--duration-fast) motion-safe:after:ease-out motion-reduce:transition-off",
      },
      /** Put away on the narrow side of the app's line (`narrow:`): a grid's group the deck does not show while the server's paint stands (PaneGrid `sides`). */
      narrowAway: { true: "narrow:hidden" },
      /** Put away where its group takes the side surface as the sheet (`side-drawer:`): a split's handle while the server's paint stands (Split `drawerFirst`). */
      drawerAway: { true: "side-drawer:hidden" },
      /** Put away while the grid stands as the deck, one group at a time (PaneGrid `deck`). */
      deckAway: { true: "hidden" },
    },
  });

  type ResizableHandleLooks = VariantProps<typeof resizableHandleVariants>;
</script>

<script lang="ts">
  import { PaneResizer, type PaneResizerProps } from "paneforge";
  import { cn, type WithoutChildrenOrChild } from "#lib/utils.js";

  let {
    ref = $bindable(null),
    class: className,
    withHandle = false,
    look,
    narrowAway,
    drawerAway,
    deckAway,
    ...restProps
  }: WithoutChildrenOrChild<PaneResizerProps> &
    ResizableHandleLooks & {
      withHandle?: boolean;
    } = $props();

  /**
   * The separator's orientation for a reader (WAI-ARIA, separator): the
   * edge between side-by-side panes (a horizontal group) is a vertical line,
   * and the one between stacked panes a horizontal one. paneforge sets none,
   * and a separator's default is horizontal, so a reader heard the split
   * between two columns as a horizontal line.
   */
  const orient = (node: HTMLElement) => {
    node.setAttribute(
      "aria-orientation",
      node.dataset.direction === "vertical" ? "horizontal" : "vertical"
    );
  };
</script>

<PaneResizer
  class={cn(
    "relative flex w-px select-none items-center",
    "justify-center bg-ui-2 after:absolute after:inset-y-0",
    "after:left-1/2 after:w-space-1 after:-translate-x-1/2",
    "data-[direction=vertical]:h-px",
    "data-[direction=vertical]:w-full",
    "data-[direction=vertical]:after:left-0",
    "data-[direction=vertical]:after:h-space-1",
    "data-[direction=vertical]:after:w-full",
    "data-[direction=vertical]:after:translate-x-0",
    "data-[direction=vertical]:after:-translate-y-1/2",
    "[&[data-direction=vertical]>div]:rotate-90",
    resizableHandleVariants({ look, narrowAway, drawerAway, deckAway }),
    className
  )}
  data-slot="resizable-handle"
  bind:ref
  {...restProps}
  {@attach orient}
>
  {#if withHandle}
    <div class="h-6 w-space-1 rounded-pill bg-ui-2 z-1 flex shrink-0"></div>
  {/if}
</PaneResizer>
