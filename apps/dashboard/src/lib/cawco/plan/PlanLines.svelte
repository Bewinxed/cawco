<script lang="ts">
  /**
   * The lines of a graph drawn down a list: what waits on what, one line in
   * one colour for each row that waits (plan-lines.ts says how it runs). One
   * drawing over the whole list, so a line is one stroke from end to end.
   * Where two cross, the outer one passes over and the other opens round it.
   *
   * It stands in a box round the list, over it, and finds each row by its
   * mark's cell (`data-line-at`, the row's id). It draws from where those
   * stand in the frame about to be painted, so while the rows travel
   * (motion/rows) their lines travel with them, on the rows' own clock: a
   * line that comes or goes fades, and one that changes its lane glides.
   *
   * Its own box is a pixel tall and the lines run out of it: a card that
   * folds under its last whole line (transcript/stack-floors.ts `foldOf`)
   * takes a picture as one line, and as tall as the list it would be the
   * whole list.
   */
  import { frameObserver } from "#lib/platform/frame-observer.js";
  import {
    dur,
    easeInOut,
    motionOk,
  } from "#lib/platform/motion/curves.svelte.js";
  import { atTravel } from "#lib/platform/motion/rows.svelte.js";
  import type { WaitLine } from "./plan-graph";
  import {
    between,
    CLEAR,
    type Course,
    crisp,
    inkOf,
    joinOf,
    laneAt,
    type Placed,
    pathOf,
    placed,
    type Stretch,
    stretchesOf,
    weightAt,
  } from "./plan-lines";

  let {
    lines,
    on,
    onplace,
    strands,
  }: {
    lines: WaitLine[];
    /** The row pointed at: the lines' stretches into it and out of it keep their colour, and the rest step back. */
    on: string | null;
    /** Told where the names' edge stands in the window and in this box, whenever that moves: the head draws its part of the lines from there (PlanPins). */
    onplace?: (rail: { left: number; names: number }) => void;
    /** The strand each line wears (plan-lines.ts `strandsOf`). */
    strands: ReadonlyMap<string, number>;
  } = $props();

  interface Drawn {
    /** The whole line, for the clear ground it keeps where it crosses another. */
    d: string;
    /** Starts that come or go, each with how much of it shows. */
    fading: { d: string; key: string; shown: number }[];
    of: string;
    strand: number;
    stretches: Stretch[];
  }

  let svg = $state<SVGSVGElement>();
  let drawn = $state.raw<Drawn[]>([]);
  /** The lanes' room, where lines cross: up to the nearest lane and its own clear ground. */
  let lanesEnd = $state(0);
  /** How far down the list runs. */
  let tall = $state(0);
  /** The lines' weight, on whole device pixels. */
  let weight = $state(weightAt(1));
  const id = $props.id();

  /** The placing the lines leave, the one they go to, and when they set off: null while the rows' batch has not started. */
  let before = new Map<string, Placed>();
  let after = new Map<string, Placed>();
  let since: number | null = null;
  let travels = false;

  /** Where each row's mark stands in the box: kept for a row that has left, so its line fades where it was. */
  const marks = new Map<string, { x: number; y: number }>();

  /** How far the lines are on their way, on the rows' clock. */
  const shareNow = (): number => {
    if (!travels) {
      return 1;
    }
    return since === null
      ? 0
      : easeInOut(
          (Number(document.timeline.currentTime) - since) /
            dur("--duration-slow")
        );
  };

  /** Reads where the marks stand, and whether any moved. */
  function read(box: Element): boolean {
    const origin = box.getBoundingClientRect();
    let moved = false;
    for (const mark of box.querySelectorAll<HTMLElement>("[data-line-at]")) {
      const at = mark.getBoundingClientRect();
      const now = {
        x: at.left - origin.left,
        y: at.top + at.height / 2 - origin.top,
      };
      const was = marks.get(mark.dataset.lineAt ?? "");
      if (!was || Math.abs(was.x - now.x) + Math.abs(was.y - now.y) > 0.01) {
        moved = true;
        marks.set(mark.dataset.lineAt ?? "", now);
      }
    }
    return moved;
  }

  function draw(box: Element, still: boolean): void {
    const origin = box.getBoundingClientRect();
    const ratio = window.devicePixelRatio || 1;
    weight = weightAt(ratio);
    tall = origin.height;
    /** A stroke's middle with its edges on whole device pixels, once it rests. */
    const snap = (n: number, from: number): number =>
      still ? crisp(n, from, ratio) : n;
    const next: Drawn[] = [];
    // The outer lanes last: theirs are the curves that cross the others.
    const all = [...between(before, after, shareNow())].sort(
      (a, b) => a[1].lane - b[1].lane
    );
    for (const [of, line] of all) {
      const end = marks.get(of);
      if (!end) {
        continue;
      }
      const starts = [...line.starts].flatMap(([from, { at, shown }]) => {
        const mark = marks.get(from);
        return mark
          ? [{ key: from, shown, y: snap(mark.y + at, origin.top) }]
          : [];
      });
      starts.sort((a, b) => a.y - b.y);
      const whole = starts.filter((one) => one.shown >= 1);
      const course: Course = {
        end: snap(end.y + line.into, origin.top),
        marks: end.x,
        starts: whole.map((one) => one.y),
        x: snap(end.x - line.lane, origin.left),
      };
      next.push({
        d: whole.length > 0 ? pathOf(course) : "",
        fading: starts
          .filter((one) => one.shown < 1 && one.shown > 0)
          .map((one) => ({
            d: joinOf(
              course,
              one.y,
              course.starts.length > 0 ? Math.min(...course.starts) : null
            ),
            key: one.key,
            shown: one.shown,
          })),
        of,
        strand: line.strand,
        stretches: stretchesOf(course, whole),
      });
      lanesEnd = end.x - laneAt(0) + weight / 2 + CLEAR;
      onplace?.({ left: origin.left, names: end.x });
    }
    drawn = next;
  }

  /** How many frames with nothing moved say the rows have come to rest: past the two their batch holds them for. */
  const AT_REST = 6;
  let follow: (() => void) | null = null;
  $effect(() => {
    const box = svg?.parentElement;
    if (!box) {
      return;
    }
    let quiet = 0;
    let frame = 0;
    const sizes = frameObserver(() => follow?.(), {
      // The lists hold their rows in this same delivery (motion/rows), once
      // every site has read: the marks are read after that, still ahead of
      // the paint. Read with the rest, a line's end stood for one frame
      // where its row was going.
      inside: () => () => {
        queueMicrotask(() => {
          if (!box.isConnected) {
            return;
          }
          quiet = read(box) || shareNow() < 1 ? 0 : quiet + 1;
          if (travels && shareNow() >= 1) {
            travels = false;
          }
          draw(box, quiet > 0);
        });
      },
    });
    const tick = () => {
      frame = 0;
      if (quiet < AT_REST) {
        sizes.readInFrame();
        frame = requestAnimationFrame(tick);
      }
    };
    follow = () => {
      quiet = 0;
      frame ||= requestAnimationFrame(tick);
    };
    sizes.observe(box);
    const list = box.querySelector("ul");
    const stop = list ? sizes.observeChildren(list) : undefined;
    follow();
    return () => {
      stop?.();
      sizes.disconnect();
      cancelAnimationFrame(frame);
      follow = null;
    };
  });

  $effect(() => {
    const next = placed(lines, strands);
    const first = after.size === 0;
    before = between(before, after, shareNow());
    after = next;
    if (first || !motionOk.current) {
      before = next;
      travels = false;
      follow?.();
      return;
    }
    since = null;
    travels = true;
    follow?.();
    return atTravel((at) => {
      since = at;
    });
  });

  /** Whether the row pointed at has a line at all: with none, nothing steps back. */
  const points = $derived(
    lines.some((line) => line.of === on || line.from.includes(on ?? ""))
  );
  /** Whether stretch `one` of `line` is on a way into the row pointed at, or out of it. */
  const lit = (line: Drawn, one: Stretch): boolean => {
    if (!points || line.of === on) {
      return true;
    }
    if (one.part === "out") {
      return one.from === on;
    }
    const order = line.stretches.map((stretch) => stretch.from);
    const start = order.indexOf(on ?? "");
    return start !== -1 && start <= order.indexOf(one.from);
  };
  const ink = (line: Drawn, shown: boolean): string =>
    inkOf(line.strand, points, shown);
  /** A start pointed at, drawn once more over the lane it joins, which has stepped back above it. */
  const joining = (line: Drawn): string | undefined =>
    line.of === on
      ? undefined
      : line.stretches.find((one) => one.part === "out" && one.from === on)?.d;
</script>

<svg
  aria-hidden="true"
  bind:this={svg}
  class="pointer-events-none absolute inset-x-0 top-0 h-px w-full overflow-visible fill-none"
  data-slot="plan-lines"
  stroke-linecap="round"
  stroke-linejoin="round"
  stroke-width={weight}
>
  <clipPath id="{id}-lanes">
    <rect height={tall} width={Math.max(0, lanesEnd)} />
  </clipPath>
  {#each drawn as line (line.of)}
    <g data-line={line.of}>
      <path
        clip-path="url(#{id}-lanes)"
        class="stroke-ground-here"
        d={line.d}
        stroke-width={weight + CLEAR * 2}
      />
      {#each line.fading as one (one.key)}
        <path
          class={ink(line, !points || line.of === on)}
          d={one.d}
          opacity={one.shown}
        />
      {/each}
      {#each line.stretches as one (`${one.part} ${one.from}`)}
        <path
          class={["transition-colors", ink(line, lit(line, one))]}
          d={one.d}
          data-stretch={one.part}
        />
      {/each}
      {#if joining(line)}
        <path class={ink(line, true)} d={joining(line)} />
      {/if}
    </g>
  {/each}
</svg>
