<script lang="ts">
  /**
   * What the tasks further down wait on, while its own rows are scrolled away:
   * each pinned by name under the card's title, its
   * lines running down from it into the list's own; and last, in the titles'
   * ink, the task the rows under them belong to. It stands over the list,
   * so nothing in it moves as one comes or goes, and a name is never said
   * twice: its row, once back in view, says it. It is a sign, not a way: a
   * screen reader hears what a task waits on in the task's own row.
   */
  import { unbroken } from "@cawco/core/words/unbroken";
  import { devicePixelRatio } from "svelte/reactivity/window";
  import {
    CLEAR,
    crisp,
    GAP,
    inkOf,
    joinOf,
    laneAt,
    weightAt,
  } from "./plan-lines";
  import { PIN_FADE, PIN_ROW, type PlanPinned } from "./plan-pins.svelte";

  let { pinned }: { pinned: PlanPinned } = $props();

  interface Way {
    d: string;
    ink: string;
    key: string;
  }
  const foot = $derived(pinned.pins.length * PIN_ROW);
  const ratio = $derived(devicePixelRatio.current ?? 1);
  const weight = $derived(weightAt(ratio));
  /** Each line's ways from its marks down to the list, the outer lanes last: they cross over the others, as in the list. */
  const drawn = $derived.by(() => {
    const byLine = new Map<string, { lane: number; ways: Way[] }>();
    for (const [n, { lines, task }] of pinned.pins.entries()) {
      for (const { at, lane, lit, of, strand } of lines) {
        const { left, names } = pinned.rail;
        const y = crisp(PIN_ROW * (n + 0.5) + at, 0, ratio);
        const course = {
          end: foot * 2,
          marks: names,
          starts: [y],
          x: crisp(names - laneAt(lane), left, ratio),
        };
        const line = byLine.get(of) ?? { lane, ways: [] };
        line.ways.push({
          d: joinOf(course, y, foot + PIN_FADE),
          ink: inkOf(strand, pinned.points, lit),
          key: task.id,
        });
        byLine.set(of, line);
      }
    }
    return [...byLine.values()].toSorted((a, b) => a.lane - b.lane);
  });
</script>

{#if pinned.pins.length > 0}
  <div
    aria-hidden="true"
    class="absolute inset-x-0 top-14 z-1 flex flex-col row-lines"
    data-slot="plan-pins"
    style:--lines={pinned.gutter}
  >
    <div class="relative flex flex-col">
      {#each pinned.pins as { heads, task } (task.id)}
        <span
          class={[
            "row-inset flex h-5 items-center type-meta transition-opacity starting:opacity-0",
            heads ? "text-tx" : "text-tx-2",
          ]}
          data-heads={heads || undefined}
          data-pin={task.id}
        >
          <span
            class="min-w-0 overflow-clip font-medium text-ellipsis whitespace-nowrap"
            >{unbroken(task.name)}</span
          >
        </span>
      {/each}
    </div>
    <svg
      aria-hidden="true"
      class="pointer-events-none absolute top-0 start-0 h-px w-px overflow-visible fill-none"
      stroke-linecap="round"
      stroke-linejoin="round"
      stroke-width={weight}
    >
      <!-- Under the fade the list's own lines are blurred with its rows: the ground covers them there, and these run over it. -->
      <rect
        class="fill-ground-here"
        height={PIN_FADE}
        width={Math.max(0, pinned.rail.names - GAP)}
        y={foot}
      />
      {#each drawn as line (line.lane)}
        <!-- A line's clear ground first, whole: it parts the others, never the line itself. -->
        {#each line.ways as way (way.key)}
          <path
            class="stroke-ground-here"
            d={way.d}
            stroke-linecap="butt"
            stroke-width={weight + CLEAR * 2}
          />
        {/each}
        {#each line.ways as way (way.key)}
          <path class={way.ink} d={way.d} />
        {/each}
      {/each}
    </svg>
  </div>
{/if}
