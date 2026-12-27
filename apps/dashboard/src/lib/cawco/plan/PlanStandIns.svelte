<script lang="ts">
  /**
   * The names of the tasks scrolled away, held under the card's title by the
   * browser alone. Safari scrolls the list ahead of the page's script, which
   * pins them there (PlanPins): until it has heard the scroll, a name whose
   * row had gone under the head stood nowhere. Each stands all along where it
   * will be pinned, and a window that scrolls with the list shows it, from its
   * title's end down to the last of its rows, or of what waits on it: the
   * title uncovers it as it goes, and what comes after covers it. With the
   * script on time it lies under the pinned ones, or outside its window, so it
   * is never seen at rest.
   */
  import { unbroken } from "@cawco/core/words/unbroken";
  import type { StandIn } from "./plan-pins.svelte";

  let {
    nameOf,
    places,
    standIns,
  }: {
    nameOf: (id: string) => string;
    /** How far under the card's top each stands, px, by its task. */
    places: ReadonlyMap<string, number>;
    standIns: readonly StandIn[];
  } = $props();
</script>

<div
  aria-hidden="true"
  class="pointer-events-none absolute inset-0 z-1 select-none"
  data-behind
  data-slot="plan-stand-ins"
>
  {#each standIns as { from, id, long }, n (id)}
    <!-- The one before goes over the next. -->
    <div
      class="plan-stand-in-room z-(--over) row-lines"
      style:--from="{from}px"
      style:--long="{long}px"
      style:--over={standIns.length - n}
    >
      <span
        class="plan-stand-in row-inset flex items-center ground-here type-meta text-tx"
        style:--place="{places.get(id) ?? 0}px"
      >
        <span
          class="min-w-0 overflow-clip font-medium text-ellipsis whitespace-nowrap"
          >{unbroken(nameOf(id))}</span
        >
      </span>
    </div>
  {/each}
</div>
