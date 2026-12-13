<script lang="ts" module>
  import type { ArtifactKind } from "@cawco/core/artifact-kinds";
  import type { Component } from "svelte";
  import {
    IconArtifactCanvas,
    IconArtifactPage,
    IconArtifactSheet,
    IconGlobe,
    IconWindow,
  } from "#lib/icons.js";

  // ArtifactMenu's GLYPHS.
  export const GLYPHS: Record<ArtifactKind, Component> = {
    page: IconArtifactPage,
    canvas: IconArtifactCanvas,
    preview: IconWindow,
    component: IconArtifactSheet,
    browser: IconGlobe,
  };
</script>

<script lang="ts">
  /**
   * An artifact as Files' list shows it (ArtifactCards, `list`): its kind's
   * glyph in the lead column with the needs-you dot off its corner, its
   * name over what waits on the person and its promoted commit, its age at
   * the trailing edge; under the name the words a search matched.
   */
  import { reasonShort } from "@cawco/core/artifact-needs";
  import { shortSha } from "@cawco/core/short-id";
  import { reasonLine } from "@cawco/core/words/artifact-needs";
  import { artifactWords } from "@cawco/core/words/artifacts";
  import { formatAgeShort } from "#lib/utils/time.js";
  import type { ArtifactCard } from "./files.svelte";

  let { card }: { card: ArtifactCard } = $props();

  const artifact = $derived(card.artifact);
  const Glyph = $derived(GLYPHS[artifact.kind]);
  const age = $derived(formatAgeShort(Date.parse(artifact.createdAt)));
  const said = $derived(!!artifact.pending?.pending[0] || !!artifact.promoted);
</script>

<!-- Its kind's glyph in the lead column, the dot just off the glyph's
     top-right corner, clear of its ink, and its echo over it. -->
<span
  class="relative grid size-row-compact flex-none place-items-center text-tx-2"
  data-box
>
  <Glyph aria-hidden="true" class="size-icon-16" />
  {#if artifact.pending}
    <span
      data-slot="needs-dot"
      aria-hidden="true"
      class="pointer-events-none absolute z-5 -top-0.75 -end-0.75 size-1.5 rounded-pill bg-needs"
    ></span>
    <span
      data-ping
      data-echo
      data-slot="needs-dot"
      aria-hidden="true"
      class="pointer-events-none absolute z-5 -top-0.75 -end-0.75 size-1.5 rounded-pill bg-needs opacity-0"
    ></span>
  {/if}
</span>
<span class="flex min-w-0 flex-auto flex-col">
  <span data-slot="name" class="type-label min-w-0 truncate"
    >{artifact.title}</span
  >
  {#if said}
    {@const waiting = artifact.pending}
    <!-- Its words apart by the gap, never by spaces a flex row would drop. -->
    <span class="type-meta flex min-w-0 gap-space-3 whitespace-nowrap text-tx-2"
      >{#if waiting?.pending[0]}<span
          class="min-w-0 truncate"
          aria-hidden="true"
          data-slot="needs-reason">{reasonShort(waiting.pending[0])}</span
        ><span class="sr-only"
          >{artifactWords.waitingOnYou}: {reasonLine(waiting.pending)}</span
        >{/if}{#if artifact.promoted}<span
          class="min-w-0 truncate"
          title={artifactWords.promotedTitle}
          >{artifactWords.promoted(shortSha(artifact.promoted.commit))}</span
        >{/if}</span
    >
  {/if}
  {#if card.within}
    <span class="type-meta truncate text-tx-2" data-files-within
      >“{#each card.within as part, j (j)}{#if part.matched}<mark
            class="bg-transparent font-medium text-tx">{part.text}</mark
          >{:else}{part.text}{/if}{/each}”</span
    >
  {/if}
</span>
<span class="num type-meta flex-none whitespace-nowrap text-tx-2">{age}</span>
