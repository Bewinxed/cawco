<script lang="ts" module>
  export interface Plot {
    /** "~" where the cost is an estimate at API prices. */
    approx: string;
    peak: number;
    points: { at: number; cost: number }[];
  }
</script>

<script lang="ts">
  import * as Tooltip from "#lib/components/ui/tooltip/index.js";
  import { money } from "../usage";

  /**
   * One harness's bars, a bar a period on a floor, the range's first and
   * last label under them. `live` is the chart as it runs (a tooltip on each
   * bar); a leaving copy draws plain.
   */
  let {
    chart,
    live,
    label,
  }: { chart: Plot; live: boolean; label: (at: number) => string } = $props();
</script>

<div class="flex flex-col gap-space-1">
  <div class="flex h-24 items-end gap-space-1 border-b border-b-ui">
    {#each chart.points as point (point.at)}
      {#if !live}
        <span
          data-slot="slot"
          class="group flex h-full min-w-0 flex-1 items-end"
          ><span
            class="h-(--bar-h) min-h-px w-full rounded-t-xs bg-tx-2 group-hover:bg-tx motion-safe:transition-[block-size] motion-safe:duration-(--duration-base) motion-safe:ease-drawer"
            style:--h={chart.peak > 0 ? point.cost / chart.peak : 0}
            style:--bar-h="calc(var(--h) * 100%)"
          ></span></span
        >
      {:else}
        <Tooltip.Root>
          <Tooltip.Trigger>
            {#snippet child({ props })}
              <span
                data-history-slot
                {...props}
                aria-label="{label(point.at)}: {chart.approx}{money(
                  point.cost
                )}"
                class="group flex h-full min-w-0 flex-1 items-end"
                role="img"
              >
                <span
                  class="h-(--bar-h) min-h-px w-full rounded-t-xs bg-tx-2 group-hover:bg-tx motion-safe:transition-[block-size] motion-safe:duration-(--duration-base) motion-safe:ease-drawer"
                  style:--h={chart.peak > 0 ? point.cost / chart.peak : 0}
                  style:--bar-h="calc(var(--h) * 100%)"
                ></span>
              </span>
            {/snippet}
          </Tooltip.Trigger>
          <Tooltip.Content
            >{label(point.at)}, {chart.approx}{money(
              point.cost
            )}</Tooltip.Content
          >
        </Tooltip.Root>
      {/if}
    {/each}
  </div>
  {#if chart.points.length > 0}
    <div class="type-meta flex justify-between text-tx-2">
      <span>{label(chart.points[0].at)}</span>
      <span>{label(chart.points.at(-1)?.at ?? 0)}</span>
    </div>
  {/if}
</div>
