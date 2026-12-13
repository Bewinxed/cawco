<script lang="ts">
  /**
   * One dot-matrix status glyph in the kit's dot-matrix language
   * (tokens/dot-matrix.css), on the agent marks' own 5×5 grid: square
   * LEDs on whole pixels, lit and unlit the same size, told apart by ink.
   * Its box is its caller's class; it draws the grid at a status dot's size
   * (2px squares on a 3px step, 14px, standing a pixel past a 12px box) and
   * at a row's (3px on 4px, 19px, a row's agent mark) from 19px, centred on
   * a whole pixel. Each grid is a window on a strip of its frames in the
   * element's own ink, stepped by the one dot clock (motion/dot-clock.ts)
   * from its frame table (dot-matrix-frames.ts): a loop stands where the
   * wall clock does in it, nothing is written for a glyph nobody sees, and
   * it holds its rest frame under reduced motion unless it keeps turning;
   * a done or failed mark waves in once from its start, then breathes its
   * lit squares on a long beat (`SETTLED`), still under reduced motion.
   */
  import type { HTMLAttributes } from "svelte/elements";
  import { dotMark } from "#lib/platform/motion/dot-clock.js";
  import { SETTLED, STRIPS } from "#lib/tokens/dot-matrix-frames.js";
  import { cn } from "#lib/utils.js";
  import { type GlyphStatus, KEEPS, ONCE } from "./glyph.js";

  let {
    status,
    class: className,
    ...rest
  }: HTMLAttributes<HTMLSpanElement> & { status: GlyphStatus } = $props();

  /** The grids a box can draw, smallest first (dot-matrix.ts GLYPH_GRIDS). */
  const GRIDS = ["5d", "5"] as const;

  const once = $derived(ONCE.has(status));
  const keep = $derived(KEEPS.has(status));
</script>

<span
  class={cn("dm", className)}
  data-box
  data-status={status}
  {...rest}
  {@attach dotMark(
    GRIDS.map((grid) => STRIPS[`dm-${grid}-${status}`]),
    { keep, settled: SETTLED }
  )}
>
  {#each GRIDS as grid (grid)}
    <span class="dm-win dm-at-{grid} dm-{grid}-{status}">
      <span class={cn("dm-strip", once && "dm-once", keep && "dm-keep")}></span>
    </span>
  {/each}
</span>
