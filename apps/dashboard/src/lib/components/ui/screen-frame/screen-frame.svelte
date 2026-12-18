<script lang="ts" module>
  import type { VariantProps } from "tailwind-variants/lite";
  import { tv } from "#lib/utils.js";

  /**
   * A screen drawn at its own size on a page: a phone in a bench, a page
   * shown at a phone's form in the preview, a page framed under its
   * address. It fills the box that gives it the device's size, holds the
   * ground where it stands (`ground-here`) and clips what it shows to its corner, its
   * edge the edge rule's ring.
   *
   * - `phone`: a phone's glass, the xl corner.
   * - `framed`: a page in a frame of the app's (the preview's address at
   *   its foot), the small corner.
   *
   * `float`: it stands over the page round it (the preview's phone), with
   * the float's edge and tiers (theme.css `edge-float`).
   *
   * Written on an element the caller must keep as its own (an `iframe`),
   * the recipe is `screenFrameVariants`.
   */
  export const screenFrameVariants = tv({
    base: "relative size-full overflow-clip fold-flat ground-here",
    variants: {
      look: { phone: "rounded-xl", framed: "rounded-sm" },
      float: { true: "edge-float", false: "edge-flat" },
    },
    defaultVariants: { look: "phone", float: false },
  });

  export type ScreenFrameLooks = VariantProps<typeof screenFrameVariants>;
</script>

<script lang="ts">
  /** A screen drawn at its own size on a page (screenFrameVariants). */
  import type { Snippet } from "svelte";
  import type { HTMLAttributes } from "svelte/elements";
  import { cn, type WithElementRef } from "#lib/utils.js";

  let {
    ref = $bindable(null),
    look = "phone",
    float = false,
    class: className,
    children,
    ...rest
  }: WithElementRef<HTMLAttributes<HTMLDivElement>, HTMLDivElement> &
    ScreenFrameLooks & { children: Snippet } = $props();
</script>

<div
  bind:this={ref}
  data-slot="screen-frame"
  class={cn(screenFrameVariants({ look, float }), className)}
  {...rest}
>
  {@render children()}
</div>
