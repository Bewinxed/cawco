<script lang="ts">
  /**
   * One row of the session's pane, on the kit's row columns (ui/row: the
   * list's `--row-cols`, its lead, words and trail, `rows-grid`), so every
   * kind's rows share their rails: its mark in the lead column, its words
   * from the text keyline, its figures ending on the list's edge. Each row
   * lays the list's columns out itself, inside its own side room, so the
   * fill under the pointer reaches past its words by that room and the
   * columns stay the list's. A row that opens something is the row itself
   * pressed (the control surface's quiet look); one that opens nothing is
   * the same row, still.
   */
  import type { Snippet } from "svelte";

  let {
    lead,
    trail,
    children,
    onclick,
    label,
  }: {
    lead?: Snippet;
    trail?: Snippet;
    children: Snippet;
    /** What a press opens; none, a still row. */
    onclick?: () => void;
    /** Its name read out, where its words alone don't say what it opens. */
    label?: string;
  } = $props();
</script>

{#snippet cells()}
  {#if lead}
    <span class="col-start-1 lead-mark text-tx-2">{@render lead()}</span>
  {/if}
  <span class="col-start-2 lead-words min-w-0">{@render children()}</span>
  {#if trail}
    <span class="col-start-3 lead-mark justify-self-end">
      <span class="flex items-baseline gap-space-2">{@render trail()}</span>
    </span>
  {/if}
{/snippet}

<li class="col-span-full flex">
  {#if onclick}
    <button
      aria-label={label}
      class="rows-grid lead-axis min-h-row w-full gap-x-space-3 gap-y-space-1 rounded-sm px-space-2 lead-room-row text-start control control-quiet focus-inset"
      data-slot="side-row"
      {onclick}
      type="button"
    >
      {@render cells()}
    </button>
  {:else}
    <!-- The pressed row's box less its press: a control's edge takes room
         (theme.css `control`, its 1px `--border-w`), so a still row keeps a
         clear one, its words on the same keyline. -->
    <div
      class="rows-grid lead-axis min-h-row w-full gap-x-space-3 gap-y-space-1 border border-transparent px-space-2 lead-room-row"
      data-slot="side-row"
    >
      {@render cells()}
    </div>
  {/if}
</li>
