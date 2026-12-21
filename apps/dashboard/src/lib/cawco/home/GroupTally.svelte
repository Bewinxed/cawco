<script lang="ts">
  /**
   * What a folded group of Recent keeps out of sight, at its row's end or
   * its heading's (RecentList): the sessions that wait on the person and
   * the ones that failed, each a glyph in its status's ink with its figure,
   * then how many sessions it holds. A group whose own mark wears the
   * status (`marked`) says those to a screen reader alone.
   */
  import { sidebarWords } from "@cawco/core/words/sidebar";
  import { IconNeedsYou, IconWarningTriangle } from "#lib/icons.js";
  import type { Tally } from "./recent.svelte";

  let {
    tally,
    count,
    marked = false,
  }: {
    tally: Tally;
    /** The sessions it holds; none where its name says them. */
    count?: number;
    /** Its mark says the status (TreeMark's dot): no glyphs here. */
    marked?: boolean;
  } = $props();
</script>

{#snippet part(Glyph: typeof IconNeedsYou, ink: string, held: number)}
  <span class={["mark-line inline-flex items-center mark-inside", ink]}>
    <Glyph class="size-icon-16 flex-none" />{held}
  </span>
{/snippet}

<span
  class={[
    "num mark-line flex flex-none items-center gap-items type-meta text-tx-2",
    marked && "ms-inside",
  ]}
  data-box
  data-slot="group-tally"
>
  <span class="sr-only">
    {#if count !== undefined}
      {sidebarWords.holdsSessions(count)}
    {/if}
    {#if tally.needs > 0}
      {sidebarWords.holdsNeeds(tally.needs)}
    {/if}
    {#if tally.failed > 0}
      {sidebarWords.holdsFailed(tally.failed)}
    {/if}
  </span>
  <span aria-hidden="true" class="flex items-center gap-items" data-box>
    {#if !marked && tally.needs > 0}
      {@render part(IconNeedsYou, "text-needs", tally.needs)}
    {/if}
    {#if !marked && tally.failed > 0}
      {@render part(IconWarningTriangle, "text-danger", tally.failed)}
    {/if}
    {#if count !== undefined}
      <span>{count}</span>
    {/if}
  </span>
</span>
