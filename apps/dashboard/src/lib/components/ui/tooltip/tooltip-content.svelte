<script lang="ts">
  import { Tooltip as TooltipPrimitive } from "bits-ui";
  import {
    type LayerPlacement,
    layerProps,
  } from "#lib/components/ui/anchored.svelte.js";
  import {
    arrowDepth,
    LayerArrow,
  } from "#lib/components/ui/layer-arrow/index.js";
  import { cn } from "#lib/utils.js";
  import { tipBubbleVariants } from "./bubble.js";
  import { isOpen } from "./tooltip-open";

  let {
    ref = $bindable(null),
    class: className,
    sideOffset = 0,
    side = "top",
    align = "center",
    alignOffset = 0,
    collisionPadding,
    customAnchor,
    interactOutsideBehavior = "defer-otherwise-close",
    escapeKeydownBehavior = "defer-otherwise-close",
    children,
    ...restProps
  }: Omit<TooltipPrimitive.ContentStaticProps, "child" | keyof LayerPlacement> &
    LayerPlacement = $props();

  /** Its root is open: only then is it drawn (tooltip-open.ts). */
  const open = isOpen();

  /** Its layer's box: on its trigger, or the element its site names (anchored.svelte.ts). */
  const layer = layerProps(() => ({
    side,
    align,
    sideOffset: sideOffset + arrowDepth("tip"),
    arrow: true,
    alignOffset,
    collisionPadding,
    customAnchor,
  }));
</script>

<!-- A press outside and Escape go to the layer it stands in
     (`defer-otherwise-close`): bits-ui lets only the top-most layer that
     closes or ignores answer a press outside or Escape (dismissible-layer
     `isResponsibleLayer`, escape-layer `isResponsibleEscapeLayer`), and a
     tooltip open over a popover or menu was that layer, so the popover
     stayed open, its focus trap holding the page (the owner, on the usage
     popover: "clicking outside the usage doesn't dismiss it"). Deferring, it
     closes with the layer it stands in, and on its own when none is open. -->
{#if open()}
  <TooltipPrimitive.ContentStatic
    class={cn(
      /* The page's own scheme, a float two levels above the surface it
         opens in (theme.css `tip`), meta type, 8px radius. A tooltip that waited its delay fades in
         over --duration-base settling `--tip-rise` toward its trigger
         (`--kit-tip-from`, by the side its layer took), one opened while
         another has just been open (bits-ui's `instant-open`), from the
         keyboard or by a tap stands at once, as does every leaving, so moving
         on is never held up. With reduced motion only the first one's fade
         runs. Unseen until its layer is placed (`data-placing`,
         anchored.svelte.ts), as every kit float is, and its fade starts
         there: run from its mount, it showed half faded in beside its
         trigger, then jumped to its place, two frames in Chromium and four
         in WebKit. */
      tipBubbleVariants(),
      "group/tip relative [--kit-tip-from:0_2px] data-[side=bottom]:[--kit-tip-from:0_calc(-1*2px)] data-[side=left]:[--kit-tip-from:2px_0] data-[side=right]:[--kit-tip-from:calc(-1*2px)_0] in-data-placing:opacity-0 not-in-data-placing:data-[state=delayed-open]:animate-fade-in motion-safe:not-in-data-placing:data-[state=delayed-open]:animate-tip-in",
      "inline-flex w-fit max-w-80 origin-(--kit-origin) items-center gap-items px-inset py-items",
      className
    )}
    data-slot="tooltip-content"
    {escapeKeydownBehavior}
    {interactOutsideBehavior}
    bind:ref
    {...restProps}
  >
    {#snippet child({ props })}
      <div {...layer}>
        <div {...props}>
          {@render children?.()}
          <!-- Its arrow, pointing at its trigger (ui/layer-arrow). -->
          <LayerArrow slot="tooltip-arrow" />
        </div>
      </div>
    {/snippet}
  </TooltipPrimitive.ContentStatic>
{/if}
