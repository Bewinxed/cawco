<script lang="ts" module>
  import type { VariantProps } from "tailwind-variants/lite";
  import { tv } from "#lib/utils.js";

  /**
   * The house divider between two panes the person can resize: the `ui`
   * hairline at rest, the one kind of divider the session's pane and the
   * workspace draw (owner, 2026-12-13: "why do we have two kinds of
   * dividers?"). Under the pointer it thickens to a grip's width (its
   * `before`, a band centred on the line, the hover ink) and the line takes
   * the hover ink, so it reads as draggable on approach; held by the
   * keyboard or a pointer it is the muted ink. Its colour eases over
   * --duration-fast, with motion only.
   */
  export const LINE = [
    "bg-ui",
    "before:pointer-events-none before:absolute before:rounded-pill before:top-0 before:bottom-0 before:left-1/2 before:w-1 before:-translate-x-1/2",
    "data-[direction=vertical]:before:top-1/2 data-[direction=vertical]:before:bottom-auto data-[direction=vertical]:before:left-0 data-[direction=vertical]:before:h-1 data-[direction=vertical]:before:w-full data-[direction=vertical]:before:translate-x-0 data-[direction=vertical]:before:-translate-y-1/2",
    "not-active-keyboard:not-active-pointer:hover:bg-ui-2 not-active-keyboard:not-active-pointer:hover:before:bg-ui-2 active-keyboard:bg-tx-2 active-pointer:bg-tx-2",
    "motion-safe:transition-[background-color] motion-safe:duration-(--duration-fast) motion-safe:ease-out motion-safe:before:transition-[background-color] motion-safe:before:duration-(--duration-fast) motion-safe:before:ease-out motion-reduce:transition-off",
  ].join(" ");

  /** Its callers' looks. A pane grid's is the house divider (`LINE`), and
      marks the drag with paneforge's keyboard or pointer state. A split's
      side handle over a card draws no line, the card floating on its own
      edge: its hit area straddles the card's leading edge, the split's inset
      (`groups`, Split) past the pane's. Flush, the pane meeting the page's
      column with no card of its own (Split `flush`), it is the house
      divider, its hit area centred on the line: the one line between page
      and pane. A split's handle is gone while its surface is shut
      (`data-hidden`); while the surface has the whole split
      (`data-expanded`) the handle stands on the page area's edge, under the
      sidebar's grip (a grip's width centred on the rail's edge, Shell), so
      its hit area is the surface's first grip's width instead, from its
      first pixel, and a flush one draws no line there, the sidebar's edge
      being the line: the grip keeps the pixels it covers, and a stroke
      begun a few pixels further in is the page's. */
  const resizableHandleVariants = tv({
    variants: {
      look: {
        split:
          "z-1 bg-transparent after:w-3 after:left-split-grip-at data-hidden:hidden data-expanded:after:left-px data-expanded:after:w-1.5 data-expanded:after:translate-x-0",
        grid: `z-1 ${LINE}`,
      },
      /** A split's handle beside a flush pane (Split `flush`): the house divider. */
      flush: { true: "" },
      /** Put away on the narrow side of the app's line (`narrow:`): a grid's group the deck does not show while the server's paint stands (PaneGrid `sides`). */
      narrowAway: { true: "narrow:hidden" },
      /** Put away where its group takes the side surface as the sheet (`side-drawer:`): a split's handle while the server's paint stands (Split `drawerFirst`). */
      drawerAway: { true: "side-drawer:hidden" },
      /** Put away while the grid stands as the deck, one group at a time (PaneGrid `deck`). */
      deckAway: { true: "hidden" },
    },
    compoundVariants: [
      {
        look: "split",
        flush: true,
        class: `${LINE} after:left-1/2 data-expanded:bg-transparent data-expanded:before:hidden`,
      },
    ],
  });

  type ResizableHandleLooks = VariantProps<typeof resizableHandleVariants>;
</script>

<script lang="ts">
  import { Portal } from "bits-ui";
  import { PaneResizer, type PaneResizerProps } from "paneforge";
  import { cn, type WithoutChildrenOrChild } from "#lib/utils.js";

  let {
    ref = $bindable(null),
    class: className,
    withHandle = false,
    look,
    flush,
    narrowAway,
    drawerAway,
    deckAway,
    onDraggingChange,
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
  /**
   * A pointer drag on the handle (paneforge's): the page under it is
   * covered for the drag's length by one box of its own, which shows the
   * resize cursor wherever the pointer goes and takes every move before a
   * frame (a preview's) or a row's hover can. Written as a page-wide
   * `*{cursor}` rule and `pointer-events: none` on both panes instead
   * (paneforge's own, patched out: patches/paneforge@1.0.2.patch), it
   * restyled every element on the page as the drag started and as it
   * ended (the owner's trace of 2026-12-17: 6,744 elements, 103-116ms
   * each; 25,423-36,010 with a long Changes tab, 290-430ms).
   */
  let dragging = $state(false);
  /** The drag is along a vertical group's height: the cover's cursor is the row resize. */
  let vertical = $state(false);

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
    "after:left-1/2 after:w-1 after:-translate-x-1/2",
    "data-[direction=vertical]:h-px",
    "data-[direction=vertical]:w-full",
    "data-[direction=vertical]:after:left-0",
    "data-[direction=vertical]:after:h-1",
    "data-[direction=vertical]:after:w-full",
    "data-[direction=vertical]:after:translate-x-0",
    "data-[direction=vertical]:after:-translate-y-1/2",
    "[&[data-direction=vertical]>div]:rotate-90",
    resizableHandleVariants({ look, flush, narrowAway, drawerAway, deckAway }),
    className
  )}
  data-slot="resizable-handle"
  bind:ref
  onDraggingChange={(now) => {
    dragging = now;
    vertical = ref?.dataset.direction === "vertical";
    onDraggingChange?.(now);
  }}
  {...restProps}
  {@attach orient}
>
  {#if withHandle}
    <div class="h-6 w-1 rounded-pill bg-ui-2 z-1 flex shrink-0"></div>
  {/if}
</PaneResizer>
{#if dragging}
  <Portal>
    <div
      aria-hidden="true"
      class="fixed inset-0 z-(--layer-top) touch-none select-none cursor-ew-resize data-vertical:cursor-ns-resize"
      data-slot="resizable-cover"
      data-vertical={vertical || undefined}
    ></div>
  </Portal>
{/if}
