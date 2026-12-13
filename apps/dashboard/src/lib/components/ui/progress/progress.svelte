<script lang="ts">
  /**
   * A determinate progress bar in the kit's dot-matrix language
   * (tokens/dot-matrix.css): an LED bar of two rows of 3px squares on a 4px
   * step, 7px tall, as many whole columns as its row's width holds, with no
   * measure. Its fill lights whole columns, as many as the share done
   * covers, and moves a column at a time as the value does. While the work
   * runs (above 0 and under the whole), the column at its leading edge
   * blinks like an idle mark's cursor, a 2s beat in step with every other
   * live mark on the one dot clock (motion/dot-clock.ts), still while
   * nobody sees it and dark under reduced motion.
   *
   * With `steps` it is as wide as its steps, one column each (a plan's
   * steps in a chip's trail), its width its content's rather than its
   * row's (`dm-bar-steps`, tokens/dot-matrix.css).
   */
  import { Progress as ProgressPrimitive } from "bits-ui";
  import { dotMark } from "#lib/platform/motion/dot-clock.js";
  import { STRIPS } from "#lib/tokens/dot-matrix-frames.js";
  import { cn, type WithoutChildrenOrChild } from "#lib/utils.js";

  let {
    ref = $bindable(null),
    class: className,
    // @limit external: a percentage runs from 0 to 100
    max = 100,
    value,
    steps,
    ...restProps
  }: WithoutChildrenOrChild<ProgressPrimitive.RootProps> & {
    /** Its width in whole columns, one per step; none: its row's width. */
    steps?: number;
  } = $props();

  const share = $derived(Math.min(1, Math.max(0, (value ?? 0) / (max || 1))));
  const running = $derived(share > 0 && share < 1);
</script>

<ProgressPrimitive.Root
  class={cn(
    "relative block h-1.75 text-accent",
    steps ? "dm-bar-steps" : "w-full",
    className
  )}
  data-slot="progress"
  style={steps ? `--dm-steps: ${steps}` : undefined}
  {max}
  {value}
  bind:ref
  {...restProps}
>
  <span aria-hidden="true" class="dm-bar" style:--dm-share={share}>
    <span class="dm-bar-track"></span>
    <span class="dm-bar-lit" data-slot="progress-indicator"></span>
    {#if running}
      <span
        class="dm-win dm-bar-edge"
        data-slot="progress-frontier"
        {@attach dotMark([STRIPS["dm-bar-edge"]])}
      >
        <span class="dm-strip"></span>
      </span>
    {/if}
  </span>
</ProgressPrimitive.Root>
