<script lang="ts">
  import { Tooltip as TooltipPrimitive } from "bits-ui";
  import type { ComponentProps } from "svelte";
  import {
    type LayerPlacement,
    layerProps,
  } from "#lib/components/ui/anchored.svelte.js";
  import { rise } from "#lib/components/ui/elevated/index.js";
  import type { WithoutChildrenOrChild } from "#lib/utils.js";
  import { cn } from "#lib/utils.js";
  import { tipBubbleVariants } from "./bubble.js";
  import { isOpen } from "./tooltip-open";
  import TooltipPortal from "./tooltip-portal.svelte";

  let {
    ref = $bindable(null),
    class: className,
    sideOffset = 0,
    side = "top",
    align = "center",
    alignOffset = 0,
    collisionPadding = 0,
    customAnchor,
    interactOutsideBehavior = "defer-otherwise-close",
    escapeKeydownBehavior = "defer-otherwise-close",
    children,
    portalProps,
    ...restProps
  }: Omit<TooltipPrimitive.ContentStaticProps, "child" | keyof LayerPlacement> &
    LayerPlacement & {
      portalProps?: WithoutChildrenOrChild<
        ComponentProps<typeof TooltipPortal>
      >;
    } = $props();
  /** One level above the surface it opens in (theme.css `tip`). */
  const surfaceLevel = rise("panel");

  /** Its root is open: only then is its portal in the body (tooltip-open.ts). */
  const open = isOpen();

  const uid = $props.id();

  /** How far its arrow stands out of its side, which it stands off its anchor by too. */
  const ARROW = 6;

  /** Its layer's box: on its trigger, or the element its site names (anchored.svelte.ts). */
  const layer = layerProps(() => ({
    side,
    align,
    sideOffset: sideOffset + ARROW,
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
  <TooltipPortal {...portalProps}>
    <TooltipPrimitive.ContentStatic
      class={cn(
        /* The page's own scheme one level above the surface it opens in
         (theme.css `tip`), meta type, 8px radius. A tooltip that waited its delay fades in
         over --duration-base settling `--tip-rise` toward its trigger
         (`--kit-tip-from`, by the side its layer took), one opened while
         another has just been open (bits-ui's `instant-open`), from the
         keyboard or by a tap stands at once, as does every leaving, so moving
         on is never held up. With reduced motion only the first one's fade
         runs. */
        tipBubbleVariants(),
        "group/tip relative [--kit-tip-from:0_2px] data-[side=bottom]:[--kit-tip-from:0_calc(-1*2px)] data-[side=left]:[--kit-tip-from:2px_0] data-[side=right]:[--kit-tip-from:calc(-1*2px)_0] data-[state=delayed-open]:animate-fade-in motion-safe:data-[state=delayed-open]:animate-tip-in",
        "inline-flex w-fit max-w-80 origin-(--kit-origin) items-center gap-1.5 px-2.5 py-1.5",
        className
      )}
      data-slot="tooltip-content"
      data-level={surfaceLevel}
      {escapeKeydownBehavior}
      {interactOutsideBehavior}
      bind:ref
      {...restProps}
    >
      {#snippet child({ props })}
        <div {...layer}>
          <div {...props}>
            {@render children?.()}
            <!-- Its arrow (theme.css `tip-arrow`): the bubble's ground and,
                 on its two outer edges only, the bubble's ring, its base a
                 pixel over the bubble's edge, so bubble and arrow are one
                 shape with one edge and, from `tip`'s filter, one shadow
                 (Floating UI's FloatingArrow). -->
            <svg
              aria-hidden="true"
              class="tip-arrow"
              data-slot="tooltip-arrow"
              height="8"
              viewBox="0 0 12 8"
              width="12"
            >
              <clipPath id="{uid}-cut">
                <rect data-cut height="8" width="16" x="-2" y="2" />
              </clipPath>
              <path d="M0 0H12L6 7Z" />
              <path clip-path="url(#{uid}-cut)" d="M0 0L6 7L12 0" data-edge />
            </svg>
          </div>
        </div>
      {/snippet}
    </TooltipPrimitive.ContentStatic>
  </TooltipPortal>
{/if}
