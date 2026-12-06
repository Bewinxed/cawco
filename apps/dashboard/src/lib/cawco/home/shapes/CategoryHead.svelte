<script lang="ts">
  /**
   * The head of one of Home's categories: its name and how much is in it.
   * What needs him is the loud one, its head the title's size with the
   * needs mark; the others are quiet labels, so the eye lands on what waits
   * on him first.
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
    /** What needs him: the loud head. */
    loud?: boolean;
    /** What stands at the head's end, on its line (the category's "Show more"). */
    end?: Snippet;
  } = $props();
</script>

<div class="flex min-w-0 items-center gap-space-2">
  <h2
    class={[
      "mark-line m-0 flex min-w-0 items-center gap-space-2",
      loud ? "type-title text-tx" : "type-label text-tx-2",
    ]}
    {id}
  >
    {#if loud && count > 0}
      <LiveDot size="md" status="needs" />
    {/if}
    <span>{label}</span>
    {#if count > 0}
      <span class={["num", loud ? "text-tx" : "text-tx-2"]}>{count}</span>
    {/if}
  </h2>
  {#if end}
    <div class="ms-auto flex flex-none">{@render end()}</div>
  {/if}
</div>
