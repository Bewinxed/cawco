<script lang="ts">
  /**
   * Lanes of time in the kit's dot-matrix language (tokens/dot-matrix.css
   * `dm-lanes`): one above the next on one grid of whole device pixels, each lit while what it
   * stands for is there, at full ink while it is the one in use and dim
   * while it waits, in its own ink.
   *
   * A lane with a `tip` names itself under a resting pointer, and the lanes
   * are one group: they opt in to the kit's gliding tooltip (ui/tooltip
   * glide-tip), which stays over the chart and takes the next lane's words.
   * A lane answers along its whole length, lit or dark, and with
   * `reach="row"` the first and the last reach to the edges of the 36px row
   * the chart stands in, so no point of it says nothing. No lane is a stop
   * for the keyboard: the control the chart stands in opens the same in
   * full.
   */
  import { provideGlide } from "#lib/components/ui/tooltip/glide.js";
  import GlideTip from "#lib/components/ui/tooltip/glide-tip.svelte";
  import Tip from "#lib/components/ui/tooltip/tip.svelte";
  import { keepDevicePixel } from "#lib/platform/device-ratio.svelte.js";

  let {
    lanes,
    rows = 1,
    reach = "chart",
    quiet = false,
  }: {
    /** Each lane's lit stretches, as shares of the time drawn, 0 to 1. */
    lanes: {
      color: string;
      id: string;
      stretches: { from: number; inUse: boolean; to: number }[];
      tip?: { label: string; title: string };
    }[];
    /** A lane's height, in squares. */
    rows?: 1 | 2;
    /** How far the lanes answer a pointer: the chart's own height, or its row's. */
    reach?: "chart" | "row";
    /** Their tips stay shut: what they name stands open. */
    quiet?: boolean;
  } = $props();

  const glide = provideGlide();
  keepDevicePixel();
  const tipped = $derived(lanes.some((lane) => lane.tip));
</script>

<span
  aria-hidden="true"
  class="relative block w-full"
  data-slot="dot-lanes"
  style:--dm-lanes={lanes.length}
  style:--dm-rows={rows}
>
  <span class="dm-lanes">
    {#each lanes as lane (lane.id)}
      <span class="dm-bar">
        {#each lane.stretches as stretch (stretch.from)}
          <span
            class={[
              "dm-bar-lit dm-bar-stretch text-(--c)",
              !stretch.inUse && "dm-bar-dim",
            ]}
            style:--c={lane.color}
            style:--dm-from={stretch.from}
            style:--dm-to={stretch.to}
          ></span>
        {/each}
      </span>
    {/each}
  </span>
  {#each lanes as lane, i (lane.id)}
    {#if lane.tip}
      <Tip
        disabled={quiet}
        {glide}
        label={lane.tip.label}
        side="top"
        title={lane.tip.title}
      >
        {#snippet children(props)}
          <!-- The tooltip's anchor is the whole chart, so it stands still as
               the pointer goes from lane to lane; the lane alone answers. -->
          <span
            {...{ ...props, tabindex: undefined }}
            class="pointer-events-none absolute inset-0"
            data-lane={lane.id}
          >
            <span
              class="dm-lane-hit pointer-events-auto"
              data-first={(reach === "row" && i === 0) || undefined}
              data-last={(reach === "row" && i === lanes.length - 1) ||
                undefined}
              style:--dm-at={i}
            ></span>
          </span>
        {/snippet}
      </Tip>
    {/if}
  {/each}
</span>
{#if tipped}
  <GlideTip tether={glide} />
{/if}
