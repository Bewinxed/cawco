<script lang="ts" module>
  /** A stretch of the lane, as shares of its length, 0 to 1. */
  export interface LaneRun {
    /** Its ink; none, its squares are unlit. */
    color: string | null;
    /** It stands at the language's dim level. */
    dim?: boolean;
    from: number;
    to: number;
  }

  /** What `edge` adds before it rounds down, in px: a share a hair under a column's start is that column's. */
  const SLACK = 0.5;
</script>

<script lang="ts">
  /**
   * One lane in the kit's dot-matrix language (tokens/dot-matrix.css
   * `dm-lane`), `rows` squares tall, each stretch of it lit in its own ink.
   * It is one painted element under one mask, whatever it shows and however
   * wide it stands: a gradient whose ink changes only in the gaps between
   * columns, on whole device pixels at any ratio.
   */
  import { keepDevicePixel } from "#lib/platform/device-ratio.svelte.js";

  let {
    runs,
    rows = 4,
  }: {
    /** Its stretches in order, none over another. */
    runs: LaneRun[];
    /** Its height, in squares. */
    rows?: number;
  } = $props();

  keepDevicePixel();

  /** The gap's end a share's column starts at, as the lane's width has it. */
  const edge = (share: number) =>
    `calc(round(down, var(--dm-across) * ${share} + ${SLACK}px, var(--dm-pitch)) - var(--dm-gap))`;
  /** Its stretches as hard stops, each `of` its own; past the last, `rest`: a gradient's last stop would run on to its end. */
  const stops = (of: (run: LaneRun) => string, rest: string) =>
    `linear-gradient(to right, ${[
      ...runs.map((run) => `${of(run)} ${edge(run.from)} ${edge(run.to)}`),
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
</script>

<span
  aria-hidden="true"
  class="dm-lane w-full"
  data-slot="dot-lane"
  style:--dm-rows={rows}
>
  <span class="dm-lane-ink" style:--dm-ink={ink} style:--dm-levels={levels}
  ></span>
</span>
