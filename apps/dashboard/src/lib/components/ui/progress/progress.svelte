<script lang="ts" module>
  /** The bar's pitch: a 3px square and the 1px between it and the next. */
  const PITCH = 4;
  /** The blank between two segments: one whole column, so a step reads apart from the next. */
  const GAP_COLUMNS = 1;

  interface Segment {
    /** Its start, in px from the bar's start. */
    at: number;
    /** Its width in px: whole columns, the last ending on a square. */
    width: number;
  }

  /**
   * One segment a step across `px`: each as many whole columns as all of
   * them fit with a blank column between each two, all the same width, the
   * px left over shared out between the gaps (a px apart at most) so the
   * last segment ends on the bar's end. Null where the row is too narrow to
   * hold a column a step and a blank between them: the bar lights its share.
   */
  export function segmentsOf(px: number, steps: number): Segment[] | null {
    const columns = Math.floor((px + 1) / PITCH);
    const each = Math.floor((columns + GAP_COLUMNS) / steps) - GAP_COLUMNS;
    if (steps < 1 || each < 1) {
      return null;
    }
    const width = each * PITCH - 1;
    if (steps === 1) {
      return [{ at: 0, width }];
    }
    const spare = Math.floor(px) - steps * width;
    const gap = Math.floor(spare / (steps - 1));
    const wider = spare % (steps - 1);
    let at = 0;
    return Array.from({ length: steps }, (_, i) => {
      const segment = { at, width };
      at += width + gap + (i < wider ? 1 : 0);
      return segment;
    });
  }
</script>

<script lang="ts">
  /**
   * A determinate progress bar in the kit's dot-matrix language
   * (tokens/dot-matrix.css): an LED bar of two rows of 3px squares on a 4px
   * step, 7px tall, as many whole columns as its row's width holds, with no
   * measure. Its fill lights whole columns, as many as the share done
   * covers, and moves a column at a time as the value does. While the work
   * runs (above 0 and under the whole), the column at its leading edge
   * blinks like an idle mark's cursor, a 2s beat in step with every other
   * live mark (motion/in-step), held offscreen (motion/rest.ts) and dark
   * under reduced motion.
   *
   * With `steps` it is as wide as its steps, one column each (a plan's
   * steps in a chip's trail), its width its content's rather than its
   * row's (`dm-bar-steps`, tokens/dot-matrix.css).
   *
   * With `steps` and `segmented` it takes its row's width, split into one
   * segment a step, a blank column between each two (a plan's progress on
   * its head, `segmentsOf`): a step done is a segment lit whole, the step
   * under way blinks its first column, the rest are dark. Where the row
   * can't hold a column a step and a blank between them, it lights its
   * share as the plain bar does.
   */
  import { Progress as ProgressPrimitive } from "bits-ui";
  import { frameSize } from "#lib/platform/frame-observer.js";
  import { inStep } from "#lib/platform/motion/in-step.svelte.js";
  import { cn, type WithoutChildrenOrChild } from "#lib/utils.js";

  let {
    ref = $bindable(null),
    class: className,
    // @limit external: a percentage runs from 0 to 100
    max = 100,
    value,
    steps,
    segmented = false,
    ...restProps
  }: WithoutChildrenOrChild<ProgressPrimitive.RootProps> & {
    /** Its width in whole columns, one per step; none: its row's width. */
    steps?: number;
    /** With `steps`: its row's width, one segment a step, `value` the steps done. */
    segmented?: boolean;
  } = $props();

  const share = $derived(Math.min(1, Math.max(0, (value ?? 0) / (max || 1))));
  const running = $derived(share > 0 && share < 1);
  const step = inStep();
  const across = $derived(segmented && !!steps);
  /** Its row's width as laid out, in px, while it is drawn in segments. */
  let width = $state(0);
  const segments = $derived(across && steps ? segmentsOf(width, steps) : null);
  const done = $derived(Math.round(value ?? 0));
</script>

{#snippet frontier()}
  <span
    class="dm-win dm-bar-edge"
    data-slot="progress-frontier"
    style:--loop-at={step.delay}
  >
    <span class="dm-strip loops" {@attach step.keep}></span>
  </span>
{/snippet}

<ProgressPrimitive.Root
  class={cn(
    "relative block h-1.75 text-accent",
    steps && !across ? "dm-bar-steps" : "w-full",
    className
  )}
  data-slot="progress"
  data-segments={segments ? segments.length : undefined}
  style={steps && !across ? `--dm-steps: ${steps}` : undefined}
  {max}
  {value}
  bind:ref
  {...restProps}
>
  {#if across}
    <!-- Its row's width, read in frames: the segments are laid out in it. -->
    <span
      aria-hidden="true"
      class="absolute inset-0"
      {@attach frameSize(
        (node: HTMLElement) => node.getBoundingClientRect().width,
        (px: number) => {
          width = px;
        }
      )}
    ></span>
  {/if}
  {#if segments}
    {#each segments as segment, i (i)}
      <span
        aria-hidden="true"
        class="dm-bar dm-bar-step"
        data-slot="progress-step"
        data-done={i < done ? "" : undefined}
        style:--dm-at="{segment.at}px"
        style:--dm-w="{segment.width}px"
        style:--dm-share={i < done ? 1 : 0}
      >
        <span class="dm-bar-track"></span>
        <span class="dm-bar-lit" data-slot="progress-indicator"></span>
        {#if running && i === done}
          {@render frontier()}
        {/if}
      </span>
    {/each}
  {:else}
    <span aria-hidden="true" class="dm-bar" style:--dm-share={share}>
      <span class="dm-bar-track"></span>
      <span class="dm-bar-lit" data-slot="progress-indicator"></span>
      {#if running}
        {@render frontier()}
      {/if}
    </span>
  {/if}
</ProgressPrimitive.Root>
