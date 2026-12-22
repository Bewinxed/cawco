<script lang="ts" module>
  import type { VariantProps } from "tailwind-variants/lite";
  import { tv } from "#lib/utils.js";

  /** Its callers' looks, by role, beside the handle's (`look`): each a
      column of its own that may shrink below its content, moving its share
      (paneforge's `flex-grow`) only as its role says. `split`: a page and
      its side surface, whose share slides while the split opens or closes in
      front of the reader (`data-sliding`, on --duration-slow and --ease-in-out;
      opening, `data-opening`, decelerates on the drawer curve), and which a
      box outside can be as wide as (`--page`, design.css `anchors-page`). `grid`: a
      group in the pane grid, clipped to its box, whose share tweens at the
      control tier to a step the keyboard takes on its divider (a drag
      tracks the pointer 1:1). With reduced motion every share is taken at
      once. */
  const resizablePaneVariants = tv({
    variants: {
      look: {
        split:
          "anchors-page flex min-h-0 min-w-0 motion-safe:data-sliding:data-opening:ease-drawer motion-safe:data-sliding:transition-[flex-grow] motion-safe:data-sliding:duration-(--duration-slow) motion-safe:data-sliding:ease-in-out",
        grid: "shares-room flex min-h-0 min-w-0 overflow-hidden fold-flat motion-safe:pane-keyed:transition-[flex-grow] motion-safe:pane-keyed:duration-(--duration-fast) motion-safe:pane-keyed:ease-out",
      },
      /** Put away on the narrow side of the app's line (`narrow:`): a grid's group the deck does not show while the server's paint stands (PaneGrid `sides`). */
      narrowAway: { true: "narrow:hidden" },
      /**
       * Where its group takes the side surface as the sheet (`side-drawer:`),
       * while the server's paint stands (Split `drawerFirst`): the surface's
       * pane is put away (`away`), and the page's takes the whole split
       * (`whole`) over the share paneforge writes on it.
       */
      drawer: { away: "side-drawer:hidden", whole: "side-drawer:grow!" },
      /**
       * One of two that take turns where their container is too narrow for
       * both (`@beside`, a session's Changes): each then fills the box over
       * the share paneforge writes on it, the one behind (`data-behind`)
       * unseen but laid out, so it keeps its scroll and its size.
       */
      turns: {
        true: "relative flex min-w-0 flex-col @max-beside/changes:absolute @max-beside/changes:inset-0 @max-beside/changes:data-behind:invisible",
      },
      /** Before its split is measured, a side surface's floor as its own width (Split's floor, `min-w-xs`), which `minSize` holds as a share once the width is known. */
      floored: { true: "min-w-xs" },
      /** A box of no layout of its own while the grid stands as the deck (PaneGrid `deck`): its group's card stands on the deck itself, over paneforge's inline flex. */
      deck: { true: "contents!" },
      /**
       * It holds one box that is a layout root of its own (`contain:
       * strict`, as tall as the pane: Split's surface), so a change inside
       * lays out that box alone. A block, not a flex box: Blink takes no
       * flex or grid item for a layout root (Chromium 159, measured: the
       * page was laid out whole for each change inside one).
       */
      rooted: { true: "block" },
    },
  });

  type ResizablePaneLooks = VariantProps<typeof resizablePaneVariants>;
</script>

<script lang="ts">
  import { Pane, type PaneProps } from "paneforge";
  import { cn, type WithoutChild } from "#lib/utils.js";

  let {
    ref = $bindable(null),
    class: className,
    look,
    narrowAway,
    drawer,
    floored,
    turns,
    deck,
    rooted,
    children,
    ...restProps
  }: WithoutChild<PaneProps> & ResizablePaneLooks = $props();

  let pane = $state<ReturnType<typeof Pane>>();

  /* paneforge's own handle on the pane, for a caller's `bind:this`. */
  export const collapse = () => pane?.collapse();
  export const expand = () => pane?.expand();
  export const resize = (size: number) => pane?.resize(size);
  export const getSize = () => pane?.getSize() ?? 0;
  export const isCollapsed = () => pane?.isCollapsed() ?? false;
  export const isExpanded = () => pane?.isExpanded() ?? false;
  export const getId = () => pane?.getId() ?? "";
</script>

<Pane
  class={cn(
    resizablePaneVariants({
      look,
      narrowAway,
      drawer,
      floored,
      turns,
      deck,
      rooted,
    }),
    className
  )}
  data-slot="resizable-pane"
  bind:ref
  bind:this={pane}
  {...restProps}
>
  {#snippet child({ props })}
    <!-- paneforge's element less the two attributes nothing here reads: a
         toast's sheet (svelte-sonner) styles every child of a
         `data-expanded` box, so a pane marked with it restyled all it holds
         each time it collapsed or came back. -->
    <div {...props} data-collapsed={undefined} data-expanded={undefined}>
      {@render children?.()}
    </div>
  {/snippet}
</Pane>
