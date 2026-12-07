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
   *
   * The heads stand on the grid's first row, over the columns they head
   * (`head` over the cards' columns, `asideHead` over the aside's), on one
   * baseline, so the first card and the aside's first row start together
   * under them (the owner's pin 1 on Home: "Needs you" stood a row over
   * "Moving" and pushed its column down). The row is laid on the pack's own
   * tracks (fit-cells `--pack-heads`) and the cells are packed under it.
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
    head,
    asideHead,
    aside,
  }: {
    needs: ShapeNeed[];
    /** Every one laid out, past the first screen's room. */
    open: boolean;
    /** How many stand past the room's foot, while it is shut. */
    onpast?: (count: number) => void;
    drawing: Snippet<[ParkedPick, ParkedDirection]>;
    onanswer: (key: string, verdict: ShapeVerdict) => void;
    /** The cards' head, over the cards' columns; none where a control names the category (HomeTabs). */
    head?: Snippet;
    /** The aside's head, over its column, on the cards' head's baseline. */
    asideHead?: Snippet;
    /** The grid's quiet cell, pinned to its last column's top. */
    aside?: Snippet;
  } = $props();
</script>

<div
  class={[
    "relative min-h-0 gap-x-space-3 data-packed:[&>:not([data-head])]:absolute data-packed:[&>:not([data-head])]:start-0 data-packed:[&>:not([data-head])]:top-0 data-packed:[&>:not([data-head])]:w-(--pack-lane) data-packed:[&>[data-room='2']]:w-(--pack-pair)",
    open ? "h-(--pack-height)" : "flex-auto [&>[data-past]]:invisible",
  ]}
  data-slot="bento"
  style:--pack-cell="var(--spacing-board-column)"
  style:--pack-heads="minmax(0, 1fr) var(--pack-cell)"
  {@attach fitCells(
    (count) => onpast?.(count),
    () => open
  )}
>
  {#if head}
    <!-- Until the first pack, the aside's head stands on the least column. -->
    <div
      class="grid grid-cols-(--pack-heads) items-baseline gap-x-space-3 pb-space-3"
      data-head
    >
      <div class="min-w-0">{@render head()}</div>
      {#if asideHead}
        <div class="min-w-0">{@render asideHead()}</div>
      {/if}
    </div>
  {/if}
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
