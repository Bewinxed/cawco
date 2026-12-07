<script lang="ts">
  import type { Snippet } from "svelte";
  /**
   * The head of one of Home's categories: its name and how much is in it,
   * one run of words, so the count stands on the name's baseline, and
   * what stands at its end (Show more) on the list's trailing edge. Each
   * head starts on the edge of what it heads: what needs him, the loud
   * one, the title's size led by the needs mark, on the cards' edge; the
   * others, quiet labels, on their rows' leading edge, where each row's
   * mark starts (the owner's pin 6 on Home: the head stood between the
   * rows' marks and their titles, on neither).
   */
  import { Link } from "#lib/components/ui/link/index.js";
  import { LiveDot } from "#lib/components/ui/live-dot/index.js";

  let {
    id,
    label,
    count,
    loud = false,
    href,
    mark,
    end,
  }: {
    /** The heading's id, for its section's name. */
    id: string;
    label: string;
    count: number;
    /** What needs him: the loud head, led by the needs mark; else a quiet label. */
    loud?: boolean;
    /** Where its name opens (a project's page), when it names a place. */
    href?: string;
    /** What leads its name: the place's own mark (a project's folder in its hue). */
    mark?: Snippet;
    /** What stands at the head's end, on its line (the category's "Show more"). */
    end?: Snippet;
  } = $props();
</script>

{#snippet words()}
  {label}{#if count > 0}&ensp;<span class="num">{count}</span>{/if}
{/snippet}

<div class="grid min-w-0 grid-cols-fluid-auto lead-axis gap-x-space-2">
  <h2
    class={[
      "m-0 flex min-w-0 lead-axis gap-space-2",
      loud ? "type-title text-tx" : "type-label text-tx-2",
    ]}
    {id}
  >
    {#if mark}
      <span class="lead-mark">{@render mark()}</span>
    {/if}
    {#if loud && count > 0}
      <span class="lead-mark"><LiveDot size="md" status="needs" /></span>
    {/if}
    {#if href}
      <Link class="min-w-0" {href}>{@render words()}</Link>
    {:else}
      <span class="min-w-0">{@render words()}</span>
    {/if}
  </h2>
  {#if end}
    <div class="lead-mark">{@render end()}</div>
  {/if}
</div>
