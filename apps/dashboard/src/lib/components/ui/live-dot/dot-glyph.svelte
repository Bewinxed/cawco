<script lang="ts">
  /**
   * One dot-matrix status glyph in the kit's dot-matrix language
   * (tokens/dot-matrix.css), on the agent marks' own 5×5 grid: square
   * LEDs on whole pixels, lit and unlit the same size, told apart by ink.
   * Its box is its caller's class; it draws the grid at a status dot's size
   * (2px squares on a 3px step, 14px, standing a pixel past a 12px box) and
   * at a row's (3px on 4px, 19px, a row's agent mark) from 19px, centred on
   * a whole pixel. Each grid is a window on a strip of its
   * frames, stepped by transform in the element's own ink. A loop stands
   * where the wall clock does in it (motion/in-step), carries `loops` and
   * marks itself out of view (motion/rest.ts `restOffscreen`) so a glyph
   * nobody sees runs no loop, and holds its rest
   * frame under reduced motion unless it keeps turning; a done or failed
   * mark is drawn in once from its start, then breathes its lit squares on a
   * long beat (dot-matrix.css `dm-settled`), still under reduced motion
   * and paused out of view as every loop is.
   */
  import type { HTMLAttributes } from "svelte/elements";
  import { keepDevicePixel } from "#lib/platform/device-ratio.svelte.js";
  import { inStep } from "#lib/platform/motion/in-step.svelte.js";
  import { restOffscreen } from "#lib/platform/motion/rest.js";
  import { cn } from "#lib/utils.js";
  import { type GlyphStatus, KEEPS, ONCE } from "./glyph.js";

  let {
    status,
    class: className,
    ...rest
  }: HTMLAttributes<HTMLSpanElement> & { status: GlyphStatus } = $props();

  /** The grids a box can draw, smallest first (dot-matrix.ts GLYPH_GRIDS). */
  const GRIDS = ["5d", "5"] as const;

  const step = inStep();
  keepDevicePixel();
  const once = $derived(ONCE.has(status));
</script>

<span
  class={cn("dm", className)}
  data-box
  data-status={status}
  {...rest}
  style:--loop-at={once ? undefined : step.delay}
  {@attach restOffscreen}
>
  {#each GRIDS as grid (grid)}
    <span class="dm-win dm-at-{grid} dm-{grid}-{status}">
      <span
        class={cn(
          "dm-strip",
          "loops",
          once && "dm-once",
          KEEPS.has(status) && "dm-keep"
        )}
        {@attach step.keep}
      ></span>
    </span>
  {/each}
</span>
