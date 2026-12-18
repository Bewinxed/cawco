<script lang="ts">
  import { ContextMenu as ContextMenuPrimitive } from "bits-ui";
  import type { LayerPlacement } from "#lib/components/ui/anchored.svelte.js";
  import FloatingBody from "#lib/components/ui/floating-body.svelte";
  import { menuSurface } from "#lib/components/ui/menu-surface.svelte.js";
  import { floatingSurface } from "#lib/components/ui/popover/popover-content.svelte";
  import { cn } from "#lib/utils.js";

  let {
    ref = $bindable(null),
    side = "right",
    sideOffset = 2,
    align = "start",
    alignOffset = 0,
    collisionPadding,
    customAnchor,
    fixedSide = false,
    class: className,
    forceMount = false,
    preventScroll = false,
    onInteractOutside,
    onCloseAutoFocus,
    children,
    /* Off: see popover-content.svelte. */
    preventOverflowTextSelection = false,
    ...restProps
  }: Omit<
    ContextMenuPrimitive.ContentStaticProps,
    "child" | keyof LayerPlacement
  > &
    LayerPlacement = $props();

  /** Its layer's box: at the pointer's point, or on the element its site names (anchored.svelte.ts). */
  const surface = menuSurface(
    {
      content: () => ref,
      onInteractOutside: () => onInteractOutside,
      onCloseAutoFocus: () => onCloseAutoFocus,
    },
    () => ({
      side,
      align,
      sideOffset,
      alignOffset,
      collisionPadding,
      customAnchor,
      fixedSide,
      atPointer: customAnchor === undefined,
    })
  );
</script>

<!-- Mounted by bits-ui's forceMount and drawn while its presence says so:
     the page has its pointer back at the dismissal (floating-presence). -->
<ContextMenuPrimitive.ContentStatic
  {preventOverflowTextSelection}
  class={cn(
    floatingSurface({ inset: "rows" }),
    "relative isolate min-w-48 origin-(--kit-origin) overflow-y-auto fold-flat overflow-x-hidden outline-none",
    className
  )}
  data-slot="context-menu-content"
  forceMount
  onCloseAutoFocus={surface.onCloseAutoFocus}
  onInteractOutside={surface.onInteractOutside}
  {preventScroll}
  bind:ref
  {...restProps}
>
  {#snippet child(snippet)}
    <!-- Closing, it takes neither a press nor the focus: what an item
           opened (a row's title field) keeps the focus it was given, where
           the menu leaving would pull it back into itself. -->
    <FloatingBody
      {children}
      {forceMount}
      inertClosed
      {snippet}
      wrapper={surface.layer}
    />
  {/snippet}
</ContextMenuPrimitive.ContentStatic>
