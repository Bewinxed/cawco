<script lang="ts">
  /**
   * An empty state's picture drawn flat: its bitmap on a lifted tile, as an
   * agent mark stands on its own (ui/agent-mark: `lift`), in a row mark's
   * squares doubled (3px on 4px, here 6px on 8px, every square on whole
   * pixels), lit in the muted ink and coral, the rest unlit at the
   * ink's `--dot-off`; what it is given (`beside`) stands at the tile's foot
   * on its right, in an 88px box.
   * The 192 × 128 box is EmptyState's `art`.
   */
  import type { Snippet } from "svelte";
  import { dotsOf } from "../dots";

  let {
    rows,
    beside,
  }: {
    /** Its picture, one string a row (dots.ts). */
    rows: readonly string[];
    /** What stands at its foot (on a CawCo screen, Caw's still), given its box's side in px. */
    beside?: Snippet<[number]>;
  } = $props();

  const PITCH = 8;
  const DOT = 6;

  const dots = $derived(dotsOf(rows));
</script>

<div class="relative size-full">
  <span
    class="absolute top-1 left-0 grid size-30 place-items-center rounded-lg text-tx-2 lift"
  >
    <svg
      aria-hidden="true"
      class="size-23.5"
      shape-rendering="crispEdges"
      viewBox="0 0 94 94"
    >
      {#each dots as dot (`${dot.col}-${dot.row}`)}
        <rect
          class={[
            dot.coral ? "fill-accent" : "fill-current",
            dot.level === 0 && "[fill-opacity:var(--dot-off)]",
          ]}
          fill-opacity={dot.level === 0 ? undefined : dot.level}
          height={DOT}
          width={DOT}
          x={dot.col * PITCH}
          y={dot.row * PITCH}
        />
      {/each}
    </svg>
  </span>
  {#if beside}
    <span class="absolute right-0 bottom-0 size-22">{@render beside(88)}</span>
  {/if}
</div>
