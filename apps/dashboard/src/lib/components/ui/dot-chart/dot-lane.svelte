<script lang="ts" module>
  /** A stretch of the lane, as shares of its length, 0 to 1. */
  export interface LaneRun {
    /** Its ink; none, its squares are unlit. */
    color: string | null;
    /** It stands at the language's dim level. */
    dim?: boolean;
    from: number;
    /** It is being spent now: its last column flickers. */
    live?: boolean;
    to: number;
  }

  /** The grid's step and gap, in CSS px before the screen rounds them (tokens/dot-matrix.css `--dm-pitch`, `--dm-gap`). */
  const PITCH = 4;
  const GAP = 1;
  /** What `edge` adds before it rounds down, in px and as a share of a step: a share a hair under a column's start is that column's. */
  const SLACK = 0.5;
  /** How far apart two stretches' flickers start, as a share of its loop (the agent marks' idle phase step). */
  const PHASE_STEP = 0.29;
  /** The column a share of the lane starts at, of `columns`. */
  const columnOf = (share: number, columns: number): number =>
    Math.floor(share * columns + SLACK / PITCH);
</script>

<script lang="ts">
  import { provideGlide } from "#lib/components/ui/tooltip/glide.js";
  import GlideTip from "#lib/components/ui/tooltip/glide-tip.svelte";
  import Tip from "#lib/components/ui/tooltip/tip.svelte";
  /**
   * One lane in the kit's dot-matrix language (tokens/dot-matrix.css
   * `dm-lane`), `rows` squares tall, each stretch of it lit in its own ink.
   * It is one painted element under one mask, whatever it shows and however
   * wide it stands: a gradient whose ink changes only in the gaps between
   * columns.
   *
   * With `say`, it answers a resting pointer along its whole length and
   * over the height of the row it stands in: one hit area reads the column
   * under the pointer, and the kit's gliding tooltip (ui/tooltip glide-tip)
   * stands over that column and says what it holds. It is no stop for the
   * keyboard: the control it stands in opens the same in full.
   */
  import {
    keepDevicePixel,
    wholePixels,
  } from "#lib/platform/device-ratio.svelte.js";
  import { inStep } from "#lib/platform/motion/in-step.svelte.js";

  let {
    runs,
    rows = 4,
    say,
    quiet = false,
  }: {
    /** Its stretches in order, none over another. */
    runs: LaneRun[];
    /** Its height, in squares. */
    rows?: number;
    /** What the column at a share of the lane holds, and the run it is drawn in. */
    say?: (run: LaneRun, at: number) => { label: string; title: string } | null;
    /** Its tip stays shut: what it names stands open. */
    quiet?: boolean;
  } = $props();

  keepDevicePixel();
  const glide = provideGlide();

  /** The gap's end a share's column starts at, as the lane's width has it. */
  const edge = (share: number) =>
    `calc(round(down, var(--dm-across) * ${share} + ${SLACK}px, var(--dm-pitch)) - var(--dm-gap))`;
  /** Where a stretch's ink ends: its last column, where it is spent now, the flicker's (`dm-lane-use`). */
  const inkEnd = (run: LaneRun) =>
    run.live ? `calc(${edge(run.to)} - var(--dm-pitch))` : edge(run.to);
  /** The spent stretches' last columns, each flickering at its own phase. */
  const spent = $derived(
    runs.flatMap((run, i) =>
      run.live && run.color
        ? [{ at: edge(run.to), color: run.color, phase: (i * PHASE_STEP) % 1 }]
        : []
    )
  );
  const step = inStep();

  /** Its stretches as hard stops, each `of` its own; past the last, `rest`: a gradient's last stop would run on to its end. */
  const stops = (of: (run: LaneRun) => string, rest: string) =>
    `linear-gradient(to right, ${[
      ...runs.map((run) => `${of(run)} ${edge(run.from)} ${inkEnd(run)}`),
      `${rest} ${edge(runs.at(-1)?.to ?? 0)} 100%`,
    ].join(", ")})`;
  const ink = $derived(
    stops((run) => run.color ?? "transparent", "transparent")
  );
  const levels = $derived(
    stops(
      (run) => (run.dim ? "var(--dm-dim)" : "var(--dm-full)"),
      "var(--dm-full)"
    )
  );

  /** The column pointed at, and how many there are. */
  let column = $state(0);
  let columns = $state(1);
  /** The run whose stops hold the pointed column, as `edge` rounds them. */
  const pointed = $derived(
    runs.find(
      (one) =>
        columnOf(one.from, columns) <= column &&
        column < columnOf(one.to, columns)
    )
  );
  const words = $derived(
    pointed && say ? say(pointed, column / columns) : null
  );

  let lane = $state<HTMLElement | null>(null);
  const point = (event: PointerEvent) => {
    if (!lane) {
      return;
    }
    const pitch = wholePixels(PITCH);
    const box = lane.getBoundingClientRect();
    columns = Math.max(1, Math.round((box.width + wholePixels(GAP)) / pitch));
    column = Math.min(
      columns - 1,
      Math.max(0, Math.floor((event.clientX - box.left) / pitch))
    );
  };
</script>

<span
  aria-hidden="true"
  class="dm-lane w-full"
  data-slot="dot-lane"
  style:--dm-rows={rows}
>
  <span
    bind:this={lane}
    class="dm-lane-ink"
    style:--dm-ink={ink}
    style:--dm-levels={levels}
  >
    {#each spent as one (one.at)}
      <span
        class="dm-lane-use loops"
        style:--c={one.color}
        style:--dm-end={one.at}
        style:--dm-phase={one.phase}
        style:--loop-at={step.delay}
        {@attach step.keep}
      ></span>
    {/each}
  </span>
  {#if say}
    <Tip
      disabled={quiet}
      {glide}
      label={words?.label ?? ""}
      side="top"
      title={words?.title}
    >
      {#snippet children(props)}
        <!-- The tooltip's anchor is the column; what answers the pointer is
             the whole lane, hung from it. -->
        <span
          {...{ ...props, tabindex: undefined }}
          class="dm-lane-column pointer-events-none"
          style:--dm-column={column}
        >
          <span
            class="dm-lane-reach pointer-events-auto"
            onpointerenter={point}
            onpointermove={point}
          ></span>
        </span>
      {/snippet}
    </Tip>
  {/if}
</span>
{#if say}
  <GlideTip tether={glide} />
{/if}
