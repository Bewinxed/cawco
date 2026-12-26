<script lang="ts">
  import { usage } from "./forecast.svelte";
  /**
   * An account's key: one line per window, the 5-hour (the disc) first,
   * then the week (the rim), then opencode's month: glyph | label | value |
   * reset. A glyph is centred under its account's dot, so the label stands
   * under the account's name and the value under the tile's figure. The
   * label and value columns are fixed, so values line up down a
   * tile and across the tiles in a row; their figures are in the code
   * role, the mono at the line's 13, at the column's weight.
   */
  import { type KeyRow, keyRows, type Part, type RingAccount } from "./rings";
  import WeekMark from "./WeekMark.svelte";

  let { ring }: { ring: RingAccount } = $props();

  const rows: KeyRow[] = $derived(keyRows(ring, usage.now));
</script>

{#snippet said(parts: Part[], medium = false)}
  {#each parts as part, i (i)}
    {#if typeof part === "string"}
      {part}
    {:else if "figure" in part}
      <span class={["type-code num leading-none", medium && "font-medium"]}
        >{part.figure}</span
      >
    {/if}
  {/each}
{/snippet}

<div
  class="mark-line type-meta num grid grid-cols-(--key-cols) items-center gap-x-items gap-y-inside"
  style:--c={ring.color}
  style:--key-cols={"calc(var(--spacing) * 2) calc(var(--spacing) * 12) calc(var(--spacing) * 18) minmax(0, 1fr)"}
>
  {#each rows as row (row.id)}
    {#if row.glyph === "rim"}
      <!-- The week's own mark: the rim in small, filled to what is left. -->
      <WeekMark {ring} />
    {:else if row.glyph}
      <svg
        data-slot="glyph"
        aria-hidden="true"
        class="group/glyph block justify-self-center data-stale:opacity-40"
        height="10"
        viewBox="0 0 10 10"
        width="10"
        data-limit={row.limit || undefined}
        data-stale={ring.state === "stale" || undefined}
      >
        <circle
          class="fill-(--c) group-data-limit/glyph:fill-ui-2"
          cx="5"
          cy="5"
          r={row.glyph === "disc" ? 4.5 : 4.25}
        />
      </svg>
    {:else}
      <span data-box></span>
    {/if}
    <span data-slot="rings-key-label" class="font-medium text-tx"
      >{row.label}</span
    >
    <span
      data-slot="value"
      class="mark-text font-medium whitespace-nowrap text-tx"
      data-key-value>{@render said(row.value, true)}</span
    >
    <span class="mark-text min-w-0 justify-self-box-end text-end text-tx-2"
      >{@render said(row.reset)}</span
    >
  {/each}
</div>
