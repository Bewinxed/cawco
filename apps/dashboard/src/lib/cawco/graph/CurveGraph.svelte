<script lang="ts">
  import { graphWords as words } from "@cawco/core/words/graph";
  /**
   * A curve drawn to be bent (his pick on animation-face-questions: the
   * Curve chip lets him draw his own, as Jitter's easing popover does):
   * progress up
   * against time across, the line from the start to the end, and its two
   * control points, each dragged with the pointer or moved with the arrow
   * keys (0.05, Shift 0.01). Letting go hands the four numbers back.
   */
  import { elevatedVariants } from "#lib/components/ui/elevated/index.js";
  import { wellVariants } from "#lib/components/ui/well/index.js";
  import { centreOf, scrub } from "#lib/platform/motion/scrub.js";

  let {
    at = [0, 0, 1, 1],
    onbend,
    easing = null,
  }: {
    /** The curve's four numbers: x1, y1, x2, y2. */
    at?: number[];
    /** Its points bent: absent, the curve is drawn read only. */
    onbend?: (at: number[]) => void;
    /** A `linear(…)` easing (a spring's) drawn read only, its points evenly apart, in the bezier's place. */
    easing?: string | null;
  } = $props();
  const FIGURES = /-?\d*\.?\d+/gu;
  /** A `linear(…)` easing's points, evenly apart across the box. */
  const linearPath = $derived.by(() => {
    const said = easing?.trim() ?? "";
    if (!said.startsWith("linear(")) {
      return null;
    }
    const values = (said.slice("linear(".length, -1).match(FIGURES) ?? []).map(
      Number
    );
    return values.length < 2
      ? null
      : values
          .map(
            (p, i) =>
              `${i === 0 ? "M" : "L"}${(W * i) / (values.length - 1)} ${yOf(p)}`
          )
          .join(" ");
  });

  const W = 160;
  const H = 90;
  /** Progress from a little under 0 to a little over 1, so an overshoot stands inside the box (a spring's past it is drawn past the box's edge). */
  const LOW = -0.25;
  // @limit measured: the top of what the graph draws (yOf maps HIGH to its top edge), so a dragged point stays on the graph
  const HIGH = 1.25;
  const yOf = (p: number) => (H * (HIGH - p)) / (HIGH - LOW);
  /** The numbers while a point is held; the curve's own at rest. Raw, so `held.for` stays the array it was handed and `held.for === at` holds. */
  let held = $state.raw<{ for: number[]; at: number[] } | null>(null);
  /** The curve as he left it stands until the numbers come back changed. */
  const shown = $derived(held && held.for === at ? held.at : at);
  const [x1 = 0, y1 = 0, x2 = 1, y2 = 1] = $derived(shown);
  let box = $state<HTMLElement>();
  const STEP = 0.05;
  const FINE = 0.01;

  const place = (point: 0 | 1, x: number, y: number) => {
    const next = [...shown];
    next[point * 2] = Math.min(1, Math.max(0, Math.round(x * 100) / 100));
    next[point * 2 + 1] = Math.min(
      HIGH,
      Math.max(LOW, Math.round(y * 100) / 100)
    );
    return next;
  };
  /** Control point `point` dragged: it keeps its distance from the hand, and a drag cancelled leaves the curve as it was. */
  const bend = (point: 0 | 1) =>
    scrub({
      take: (_, handle) => {
        if (!box) {
          return null;
        }
        const graph = box;
        const was = held;
        let bent: number[] | null = null;
        return {
          from: centreOf(handle),
          move: ({ x, y }) => {
            const r = graph.getBoundingClientRect();
            bent = place(
              point,
              (x - r.left) / r.width,
              HIGH - ((y - r.top) / r.height) * (HIGH - LOW)
            );
            held = { for: at, at: bent };
          },
          lift: () => {
            if (bent) {
              onbend?.(bent);
            }
          },
          cancel: () => {
            held = was;
          },
        };
      },
    });
  const key = (point: 0 | 1) => (event: KeyboardEvent) => {
    const by = event.shiftKey ? FINE : STEP;
    const move = {
      ArrowRight: [by, 0],
      ArrowLeft: [-by, 0],
      ArrowUp: [0, by],
      ArrowDown: [0, -by],
    }[event.key];
    if (move) {
      event.preventDefault();
      const [dx = 0, dy = 0] = move;
      const next = place(
        point,
        (shown[point * 2] ?? 0) + dx,
        (shown[point * 2 + 1] ?? 0) + dy
      );
      held = { for: at, at: next };
      onbend?.(next);
    }
  };
  const points = $derived([
    { x: x1, y: y1 },
    { x: x2, y: y2 },
  ]);
</script>

<div bind:this={box} class="relative aspect-16/9 w-full" role="presentation">
  <svg
    aria-hidden="true"
    class={wellVariants({
      flush: true,
      class: "size-full overflow-visible text-tx",
    })}
    data-slot="curve-graph"
    fill="none"
    preserveAspectRatio="none"
    viewBox="0 0 {W} {H}"
  >
    <path
      class="stroke-ui-2"
      d="M0 {yOf(0)} H{W} M0 {yOf(1)} H{W}"
      stroke-dasharray="2 3"
      vector-effect="non-scaling-stroke"
    />
    {#if linearPath}
      <path
        d={linearPath}
        stroke="currentColor"
        stroke-linecap="round"
        stroke-width="1.5"
        vector-effect="non-scaling-stroke"
      />
    {:else}
      <path
        class="stroke-tx-2"
        d="M0 {yOf(0)} L{W * x1} {yOf(y1)} M{W} {yOf(1)} L{W * x2} {yOf(y2)}"
        vector-effect="non-scaling-stroke"
      />
      <path
        d="M0 {yOf(0)} C{W * x1} {yOf(y1)} {W * x2} {yOf(y2)} {W} {yOf(1)}"
        stroke="currentColor"
        stroke-linecap="round"
        stroke-width="1.5"
        vector-effect="non-scaling-stroke"
      />
    {/if}
  </svg>
  {#each onbend && !linearPath ? points : [] as point, index (index)}
    {const which = $derived(index === 0 ? 0 : 1)}
    <span
      {@attach bend(which)}
      aria-label={words.curvePoint(index + 1)}
      aria-valuetext="{point.x.toFixed(2)}, {point.y.toFixed(2)}"
      class={elevatedVariants({
        look: "panel",
        class:
          "hitbox pointer-fine:hitbox:pointer-area pointer-coarse:hitbox:touch-area absolute start-(--x) top-(--y) size-3 -translate-x-1/2 -translate-y-1/2 cursor-grab rounded-pill edge-ink-tx-2 rtl:translate-x-1/2 p-0",
      })}
      onkeydown={key(which)}
      role="slider"
      aria-valuenow={point.x}
      style:--x="{point.x * 100}%"
      style:--y="{(yOf(point.y) / H) * 100}%"
      tabindex="0"
    ></span>
  {/each}
</div>
