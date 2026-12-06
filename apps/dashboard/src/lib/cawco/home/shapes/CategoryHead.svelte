<script lang="ts">
  /**
   * The head of one of Home's categories: its name and how much is in it,
   * one run of words, so the count stands on the name's baseline. What
   * needs him is the loud one, the title's size led by the needs mark on
   * the cards' edge under it; the others are quiet labels on their rows'
   * columns (`rows`: the kit's row grid, ui/row's RowList tracks), the
   * name on the rows' text edge and what stands at its end (Show more) in
   * their trailing column.
   */
  import type { Snippet } from "svelte";
  import { LiveDot } from "#lib/components/ui/live-dot/index.js";

  let {
    id,
    label,
    count,
    loud = false,
    end,
  }: {
    /** The heading's id, for its section's name. */
    id: string;
    label: string;
    count: number;
    /** What needs him: the loud head, on the cards' edge; else a quiet one on its rows' columns. */
    loud?: boolean;
    /** What stands at the head's end, on its line (the category's "Show more"). */
    end?: Snippet;
  } = $props();
</script>

{#snippet words()}
  {label}{#if count > 0}&ensp;<span class="num">{count}</span>{/if}
{/snippet}

{#if loud}
  <div class="flex min-w-0 lead-axis gap-space-2">
    <h2 class="m-0 flex min-w-0 lead-axis gap-space-2 type-title text-tx" {id}>
      {#if count > 0}
        <span class="lead-mark"><LiveDot size="md" status="needs" /></span>
      {/if}
      <span class="min-w-0">{@render words()}</span>
    </h2>
    {#if end}
      <div class="ms-auto flex flex-none lead-mark">{@render end()}</div>
    {/if}
  </div>
{:else}
  <div
    class="rows-grid lead-axis gap-x-space-3"
    style:--row-cols="var(--spacing-lead) minmax(0, 1fr) auto"
  >
    <h2 class="col-start-2 m-0 min-w-0 type-label text-tx-2" {id}>
      {@render words()}
    </h2>
    {#if end}
      <div class="col-start-3 flex lead-mark">{@render end()}</div>
    {/if}
  </div>
{/if}
