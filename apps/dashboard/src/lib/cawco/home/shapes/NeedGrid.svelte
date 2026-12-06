<script lang="ts">
  /**
   * Home's grid of what needs him, on a desk and on a phone alike: every
   * thing waiting as its card (NeedCard), packed into the room its screen
   * has, longest-waiting first, each the columns its content needs
   * (fit-cells); what stands past the room's foot waits unseen until he
   * opens the category (`open`), when the grid takes the height its
   * columns need. Nothing clips it: a card past the room waits unseen
   * inside it (fit-cells), so a card on its edge keeps its ring. What
   * stands beside the cards on a desk (`aside`: what is moving and what
   * came back) is a cell of the same grid, pinned to its last column's
   * top, so the cards take the room under it rather than a column standing
   * half empty beside them.
   */
  import type { ParkedDirection, ParkedPick } from "@cawco/core/parked";
  import type { Snippet } from "svelte";
  import { fitCells } from "./fit-cells";
  import type { ShapeNeed, ShapeVerdict } from "./home-shape";
  import NeedCard from "./NeedCard.svelte";

  let {
    needs,
    open,
    onpast,
    drawing,
    onanswer,
    aside,
  }: {
    needs: ShapeNeed[];
    /** Every one laid out, past the first screen's room. */
    open: boolean;
    /** How many stand past the room's foot, while it is shut. */
    onpast?: (count: number) => void;
    drawing: Snippet<[ParkedPick, ParkedDirection]>;
    onanswer: (key: string, verdict: ShapeVerdict) => void;
    /** The grid's quiet cell, pinned to its last column's top. */
    aside?: Snippet;
  } = $props();
</script>

<div
  class={[
    "relative min-h-0 gap-x-space-3 data-packed:[&>*]:absolute data-packed:[&>*]:start-0 data-packed:[&>*]:top-0 data-packed:[&>*]:w-(--pack-lane) data-packed:[&>[data-room='2']]:w-(--pack-pair)",
    open ? "h-(--pack-height)" : "flex-auto [&>[data-past]]:invisible",
  ]}
  data-slot="bento"
  style:--pack-cell="var(--spacing-board-column)"
  {@attach fitCells(
    (count) => onpast?.(count),
    () => open
  )}
>
  {#if aside}
    <div class="min-w-0 pb-space-3" data-pin data-room="1">
      {@render aside()}
    </div>
  {/if}
  {#each needs as need (need.key)}
    <NeedCard
      {drawing}
      {need}
      onsettled={(verdict) => onanswer(need.key, verdict)}
    />
  {/each}
</div>
