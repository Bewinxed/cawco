<script lang="ts">
  /**
   * What the tasks in view wait on, while its own rows are scrolled away:
   * each pinned by name under the card's title, its mark on the rail and its
   * lines running down from it into the list's own; and last, in the titles'
   * ink, the task the rows under them belong to. It stands over the list,
   * so nothing in it moves as one comes or goes, and a name is never said
   * twice: its row, once back in view, says it. It is a sign, not a way: a
   * screen reader hears what a task waits on in the task's own row.
   */
  import { unbroken } from "@cawco/core/words/unbroken";
  import PlanTaskMark from "./PlanTaskMark.svelte";
  import { CLEAR, joinOf, laneAt, STRANDS, WEIGHT } from "./plan-lines";
  import { PIN_FADE, PIN_ROW, type PlanPinned } from "./plan-pins.svelte";

  let { pinned }: { pinned: PlanPinned } = $props();

  interface Way {
    d: string;
    ink: string;
    key: string;
  }
  const foot = $derived(pinned.pins.length * PIN_ROW);
  /** Each line's ways from its marks down to the list, the outer lanes last: they cross over the others, as in the list. */
  const drawn = $derived.by(() => {
    const byLine = new Map<string, { lane: number; ways: Way[] }>();
    for (const [n, { lines, task }] of pinned.pins.entries()) {
      for (const { at, lane, lit, of, strand } of lines) {
        const y = PIN_ROW * (n + 0.5) + at;
        const course = {
          end: foot * 2,
          marks: 0,
          starts: [y],
          x: -laneAt(lane),
        };
        const line = byLine.get(of) ?? { lane, ways: [] };
        line.ways.push({
          d: joinOf(course, y, foot + PIN_FADE),
          ink: lit ? STRANDS[strand] : "stroke-nest",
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
    class="absolute inset-x-0 top-8 z-1 flex flex-col row-lines"
    data-slot="plan-pins"
    style:--lines={pinned.gutter}
  >
    <div class="row-inset row-under relative flex flex-col ps-0">
      <!-- The first starts beside Close, and ends before it. -->
      {#each pinned.pins as { heads, task } (task.id)}
        <span
          class={[
            "relative flex h-5 items-center px-items type-meta transition-opacity first:pe-control-lg starting:opacity-0",
            heads ? "text-tx" : "text-tx-2",
          ]}
          data-heads={heads || undefined}
          data-pin={task.id}
        >
          <span class="absolute inset-y-0 -start-4 flex items-center type-body">
            <PlanTaskMark pinned {task} />
          </span>
          <span
            class="min-w-0 overflow-clip font-medium text-ellipsis whitespace-nowrap"
            >{unbroken(task.name)}</span
          >
        </span>
      {/each}
      <svg
        aria-hidden="true"
        class="pointer-events-none absolute top-0 -start-4 h-px w-px overflow-visible fill-none"
        stroke-linecap="round"
        stroke-linejoin="round"
        stroke-width={WEIGHT}
      >
        {#each drawn as line (line.lane)}
          <!-- A line's clear ground first, whole: it parts the others, never the line itself. -->
          {#each line.ways as way (way.key)}
            <path
              class="stroke-ground-here"
              d={way.d}
              stroke-linecap="butt"
              stroke-width={WEIGHT + CLEAR * 2}
            />
          {/each}
          {#each line.ways as way (way.key)}
            <path class={way.ink} d={way.d} />
          {/each}
        {/each}
      </svg>
    </div>
  </div>
{/if}
