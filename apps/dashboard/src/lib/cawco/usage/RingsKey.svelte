<script lang="ts">
  /**
   * An account's key, a limit each: the 5-hour (the disc) first, then the
   * week (the rim), then opencode's month. Its name, and under it which day a
   * week is on; at the end what is left of it, and under that when it is full
   * again. That second line stands where it says nothing too, so the limits of
   * tiles side by side stand on the same lines. A glyph is centred
   * under its account's dot, so every word stands under the account's name.
   */
  import { usageStripWords } from "@cawco/core/words/usage-strip";
  import { usage } from "./forecast.svelte";
  import LimitTimes from "./LimitTimes.svelte";
  import type { ShownNotice } from "./offers";
  import { keyRows, type RingAccount } from "./rings";

  let {
    notices,
    ring,
  }: {
    /** What the provider says of these limits. */
    notices: ShownNotice[];
    ring: RingAccount;
  } = $props();

  const rows = $derived(keyRows(ring, usage.now));
</script>

<div
  class="flex flex-col gap-items"
  data-slot="rings-key"
  style:--c={ring.color}
>
  {#each rows as row (row.group)}
    <div
      class="num grid grid-cols-(--key-cols) items-center gap-x-items gap-y-0 type-meta"
      data-key-row={row.group}
      style:--key-cols={"calc(var(--spacing) * 2) minmax(0, 1fr) auto"}
    >
      {#if row.glyph}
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
          {#if row.glyph === "disc"}
            <circle
              class="fill-(--c) group-data-limit/glyph:fill-ui-2"
              cx="5"
              cy="5"
              r="4.5"
            />
          {:else}
            <circle
              class="fill-none arc-week group-data-limit/glyph:stroke-ui-2"
              cx="5"
              cy="5"
              r="3.75"
              stroke-width="2.5"
            />
          {/if}
        </svg>
      {:else}
        <span data-box></span>
      {/if}
      <span
        data-slot="rings-key-label"
        class="flex min-w-0 items-center gap-inside font-medium text-tx"
        >{row.label} <LimitTimes group={row.group} {notices} /></span
      >
      <span data-key-value class="text-end font-medium text-tx"
        >{usageStripWords.left(row.left)}</span
      >
      <span class="col-start-2 min-h-lh text-tx-2">{row.day ?? ""}</span>
      <span class="text-end text-tx-2">{row.again ?? ""}</span>
    </div>
  {/each}
</div>
