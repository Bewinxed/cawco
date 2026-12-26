<script lang="ts">
  /**
   * The room a diff takes, before the library that draws it is in: its own
   * lines, unseen, in the face, the columns and the bars the library lays
   * them in (design.css `diff-ruler`), so a long line wraps where the drawn
   * one will and nothing moves as it lands.
   */
  import type { FileDiffMetadata } from "@pierre/diffs";
  import type { DiffStyle } from "./diff-layout.svelte";
  import {
    BAR,
    digitsOf,
    GAP,
    isSplit,
    type RulerCell,
    rulerRows,
  } from "./diff-ruler";

  let {
    diff,
    layout,
    most,
  }: {
    diff: FileDiffMetadata;
    layout: DiffStyle;
    /** How many lines are enough: a box that scrolls needs no more than fill it. */
    most: number;
  } = $props();

  const rows = $derived(rulerRows(diff, layout, most));
</script>

<!-- A split's side with no line keeps its cell, so the row is its own. -->
{#snippet words(cell: RulerCell | null, side?: "after" | "before")}
  <div data-cell={side ?? ""}>
    {#if cell?.cut}{cell.text}<span data-cut
      ></span>{:else if cell}{`${cell.text}\n`}{/if}
  </div>
{/snippet}

{#if rows.length > 0}
  <div
    class="invisible diff-ruler type-code"
    aria-hidden="true"
    data-split={isSplit(diff, layout) || undefined}
    style:--diff-bar={`${BAR}px`}
    style:--diff-digits={digitsOf(diff)}
    style:--diff-gap={`${GAP}px`}
  >
    {#each rows as row, i (i)}
      {#if row.kind === "bar"}
        <div data-bar={row.at}></div>
      {:else if row.kind === "lines"}
        {@render words(row.cell)}
      {:else}
        {@render words(row.before, "before")}
        {@render words(row.after, "after")}
      {/if}
    {/each}
  </div>
{/if}
