<script lang="ts">
  /**
   * The kit's option card (OptionCard): its question over two options that
   * each show their answer (OptionShown, the picture in its well over the
   * bare name), in a frame of their own (their states file's): the status
   * marks in Sessions' rows at 12px and at 19px, the larger one recommended;
   * with `opens`, each picture's open act over its corner.
   */
  import { commonWords } from "@cawco/core/words/common";
  import { decisionsWords } from "@cawco/core/words/decisions";
  import { Badge } from "#lib/components/ui/badge/index.js";
  import LiveDotFrame from "#lib/components/ui/live-dot/live-dot-frame.svelte";
  import { OptionCard, OptionShown, tileTracks } from "./index.js";

  const ROWS = [
    { status: "working", words: "Release notes on build-box" },
    { status: "needs", words: "Pairing a phone on studio-mac" },
    { status: "done", words: "Nightly checks on cloud-runner" },
    { status: "failed", words: "Migrations on build-box" },
  ] as const;
  const OPTIONS = [
    {
      name: "12px",
      size: "dot",
      line: "As today: the mark stands as tall as the row's capitals",
      recommended: false,
    },
    {
      name: "19px",
      size: "lg",
      line: "The row mark's grid: reads at a glance in a dense list",
      recommended: true,
    },
  ] as const;
  let {
    opens = false,
  }: {
    /** Each option's picture opens large, from its open act. */
    opens?: boolean;
  } = $props();

  const tracks = tileTracks(2, "var(--spacing-tile-picture)");
  const compact = tileTracks(2, "var(--spacing-tile-picture-compact)");
</script>

<div class="w-phone max-w-full">
  <OptionCard
    {compact}
    question="Which size for the status marks in Sessions' rows?"
    {tracks}
  >
    {#each OPTIONS as option (option.name)}
      <OptionShown
        open={opens
          ? { label: commonWords.openNamed(option.name), open: () => undefined }
          : undefined}
        value={option.name}
      >
        {#snippet picture()}
          <div class="grid min-w-0 rounded-sm recess p-space-3">
            <LiveDotFrame rows={[...ROWS]} sizes={[option.size]} view="rows" />
          </div>
        {/snippet}
        <span
          class="flex w-full min-w-0 flex-wrap items-baseline justify-between gap-x-space-2 gap-y-tile-gap justify-self-stretch"
        >
          <span class="min-w-0 text-pretty wrap-anywhere type-label"
            >{option.name}</span
          >
          {#if option.recommended}
            <Badge variant="brand"
              ><span>{decisionsWords.recommended}</span></Badge
            >
          {/if}
        </span>
        <span
          class="text-pretty wrap-anywhere text-tx-2 type-meta"
          data-slot="option-line">{option.line}</span
        >
      </OptionShown>
    {/each}
  </OptionCard>
</div>
