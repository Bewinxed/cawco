<!--
  Under a card settled for the person (core decides.ts):
  "Decided by Advisor · Claude Code · Opus 5.5 · why · 2 sources", then each
  source: a web link as a link, a repository path as its words. The card's
  own pick carries it (core choices.ts `settled`); his own pick drops it.
-->
<script lang="ts">
  import type { SettledBy } from "@cawco/core/choices";
  import { decidedByLine } from "@cawco/core/words/decides-lines";
  import { sourceShown } from "./decided-by.js";

  let { settled }: { settled: SettledBy } = $props();
</script>

<div class="flex min-w-0 flex-col gap-inside" data-slot="decided-by">
  <p class="max-w-measure text-pretty text-tx-2 type-meta">
    {decidedByLine(settled)}
  </p>
  {#if settled.sources.length > 0}
    <!-- biome-ignore-start lint/a11y/noRedundantRoles : WebKit drops list semantics when list styles are removed; an explicit role="list" keeps them -->
    <ul
      aria-label="Sources"
      class="m-0 flex list-none flex-wrap gap-x-items gap-y-inside p-0"
      role="list"
    >
      <!-- biome-ignore-end lint/a11y/noRedundantRoles: the list above -->
      {#each settled.sources as source (source)}
        {const shown = $derived(sourceShown(source))}
        <li class="min-w-0">
          {#if shown.href}
            <a
              class="wrap-anywhere text-accent type-meta"
              href={shown.href}
              rel="noreferrer"
              target="_blank">{shown.label}</a
            >
          {:else}
            <span class="wrap-anywhere text-tx-2 type-meta">{shown.label}</span>
          {/if}
        </li>
      {/each}
    </ul>
  {/if}
</div>
