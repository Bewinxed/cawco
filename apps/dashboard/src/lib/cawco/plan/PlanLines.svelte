<script lang="ts">
  import type { WaitLine } from "./plan-graph";
  /**
   * One row's share of the graph's lines (plan-lines.ts `sharesOf`): the
   * lanes that pass it, and where a line leaves its mark or ends in it. It
   * stands in the row, so the lines move with the rows they join, on the
   * rows' own clock, in every browser and however busy the page is: drawn as
   * one picture over the list, they were read and drawn anew each frame, and
   * trailed the rows in Safari, which moves those off the main thread.
   *
   * Where two cross, the outer one passes over and the other opens round it.
   * A row that gives up room leaves a gap to the next one until that has
   * slid up to it: its lanes reach over it meanwhile (design.css
   * `plan-lanes`, `--spill`).
   */
  import {
    CLEAR,
    clearAt,
    crisp,
    endAt,
    inkOf,
    joinAt,
    type LineShare,
    laneAt,
    onWay,
    portsOf,
    REACH,
    weightAt,
  } from "./plan-lines";

  let {
    edge,
    lines,
    on,
    ratio,
    row,
    rows,
    shares,
    strands,
  }: {
    /** Where the names' edge stands in the window, px: a lane's stroke has its edges on whole device pixels. */
    edge: number;
    lines: readonly WaitLine[];
    /** The row pointed at: the lines' stretches into it and out of it keep their colour, and the rest step back. */
    on: string | null;
    /** Device pixels to a CSS one. */
    ratio: number;
    row: string;
    /** Every row, in the order they stand. */
    rows: readonly string[];
    shares: readonly LineShare[];
    /** The strand each line wears (plan-lines.ts `strandsOf`). */
    strands: ReadonlyMap<string, number>;
  } = $props();

  const weight = $derived(weightAt(ratio));
  const ports = $derived(portsOf(lines));
  const byId = $derived(new Map(lines.map((line) => [line.of, line])));
  /** Whether the row pointed at has a line at all: with none, nothing steps back. */
  const points = $derived(
    lines.some((line) => line.of === on || line.from.includes(on ?? ""))
  );
  const ink = (of: string, way: string): string => {
    const line = byId.get(of);
    return inkOf(
      strands.get(of) ?? 0,
      points,
      !!line && onWay(line, rows, way, on)
    );
  };
  const drawn = $derived(
    shares.map(({ above, below, joins, lane, of }) => {
      const x = crisp(-laneAt(lane), edge, ratio);
      const at = crisp(
        (joins ? ports.get(of)?.out.get(row) : ports.get(of)?.into) ?? 0,
        0,
        ratio
      );
      const join = joins ? joinAt(x, at) : null;
      return {
        clear: joins || below === null ? clearAt(x, lane, at) : null,
        end: above !== null && below === null ? endAt(x, at) : null,
        join: join?.d,
        /** The lane in from above, and on below: from where the curve meets it, where it starts here. */
        in: above === null ? null : ink(of, above),
        on: below === null ? null : ink(of, below),
        of,
        /** The way out of this row alone. */
        self: inkOf(strands.get(of) ?? 0, points, of === on || row === on),
        /** Where the lane is on this start's way: over that it is still on the last one's. */
        from: join?.y ?? 0,
        x,
      };
    })
  );
</script>

{#if drawn.length > 0}
  <span
    aria-hidden="true"
    class="plan-lanes pointer-events-none absolute inset-0 type-label"
    data-behind
    data-lines
    style:--reach="{REACH}px"
  >
    <svg
      aria-hidden="true"
      class="plan-lanes-over absolute w-px overflow-visible fill-none"
      stroke-width={weight}
    >
      {#each drawn as line (line.of)}
        {#if line.in}
          <line
            class={["transition-colors", line.in]}
            x1={line.x}
            x2={line.x}
            y2="100%"
          />
        {/if}
      {/each}
    </svg>
    <svg
      aria-hidden="true"
      class="plan-lanes-from absolute w-px overflow-visible fill-none"
      stroke-width={weight}
    >
      {#each drawn as line (line.of)}
        {#if line.on}
          <line
            class={["transition-colors", line.on]}
            x1={line.x}
            x2={line.x}
            y1={line.from}
            y2="100%"
          />
        {/if}
        {#if line.in && line.join}
          <line
            class={["transition-colors", line.in]}
            x1={line.x}
            x2={line.x}
            y1="0"
            y2={line.from}
          />
        {/if}
        {#if line.clear}
          <path
            class="stroke-ground-here"
            d={line.clear}
            stroke-width={weight + CLEAR * 2}
          />
        {/if}
        {#if line.end && line.in}
          <path
            class={["transition-colors", line.in]}
            d={line.end}
            stroke-linecap="round"
            stroke-linejoin="round"
          />
        {/if}
        {#if line.join}
          <path
            class={["transition-colors", line.self]}
            d={line.join}
            stroke-linecap="round"
            stroke-linejoin="round"
          />
        {/if}
      {/each}
    </svg>
  </span>
{/if}
