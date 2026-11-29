<script lang="ts">
  /**
   * A determinate progress bar in the dot-matrix language of the status
   * glyphs (tokens/dot-matrix.css, the owner's pick on pin 77): two rows of
   * pinpoint dots on a 4px pitch, 8px tall, as wide as its row with no
   * measure. The unlit dots stand under a window of lit dots, and the fill
   * behind that window slides to the share done (`translate`, over
   * --duration-slow on --ease-out). While the work runs (above 0 and under
   * the whole), the two or three columns at its leading edge shimmer, a
   * loop on opacity in step with every other live mark (motion/in-step),
   * held offscreen (motion/rest.ts) and still under reduced motion.
   */
  import { Progress as ProgressPrimitive } from "bits-ui";
  import { inStep } from "#lib/platform/motion/in-step.svelte.js";
  import { cn, type WithoutChildrenOrChild } from "#lib/utils.js";

  let {
    ref = $bindable(null),
    class: className,
    max = 100,
    value,
    ...restProps
  }: WithoutChildrenOrChild<ProgressPrimitive.RootProps> = $props();

  const share = $derived(
    Math.min(100, Math.max(0, (100 * (value ?? 0)) / (max || 1)))
  );
  const running = $derived(share > 0 && share < 100);
  const step = inStep();
</script>

<ProgressPrimitive.Root
  class={cn("relative block h-2 w-full text-accent", className)}
  data-slot="progress"
  {max}
  {value}
  bind:ref
  {...restProps}
>
  <span aria-hidden="true" class="dm-bar-track"></span>
  <span aria-hidden="true" class="dm-bar-lit">
    <span
      class="relative block size-full translate-x-(--progress-off) bg-current transition-[translate] duration-(--duration-slow) ease-out"
      data-slot="progress-indicator"
      style:--progress-off={`${share - 100}%`}
    >
      {#if running}
        <span
          class="loops absolute inset-y-0 end-0 w-3 animate-pulse bg-linear-to-r from-transparent to-bg [animation-delay:var(--loop-at)] motion-reduce:hidden"
          data-slot="progress-frontier"
          style:--loop-at={step.delay}
          {@attach step.keep}
        ></span>
      {/if}
    </span>
  </span>
</ProgressPrimitive.Root>
