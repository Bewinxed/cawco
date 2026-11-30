<script lang="ts">
  /**
   * Two option tiles that each show their answer (OptionGroup `tiles`,
   * OptionGroupItem `tile="shown"`, the picture under glass), in a frame of
   * their own (their states file's): the status marks in Sessions' rows at
   * 12px and at 24px, the larger one recommended.
   */
  import { decisionsWords } from "@cawco/core/words/decisions";
  import { Badge } from "#lib/components/ui/badge/index.js";
  import LiveDotFrame from "#lib/components/ui/live-dot/live-dot-frame.svelte";
  import { OptionGroup, OptionGroupItem, tileTracks } from "./index.js";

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
      name: "24px",
      size: "lg",
      line: "The row mark's grid: reads at a glance in a dense list",
      recommended: true,
    },
  ] as const;
  const tracks = tileTracks(2, "calc(var(--spacing) * 64)");
</script>

<div class="w-phone max-w-full">
  <OptionGroup
    aria-label="Which size for the status marks in Sessions' rows?"
    layout="tiles"
    rows="own"
    style="--tiles-cols: {tracks}; --tiles-cols-phone: {tracks}"
  >
    {#each OPTIONS as option (option.name)}
      <OptionGroupItem tile="shown" value={option.name}>
        <span class="pointer-events-none grid min-w-0" data-slot="tile-picture">
          <LiveDotFrame rows={[...ROWS]} sizes={[option.size]} view="rows" />
        </span>
        <span
          class="flex w-full min-w-0 items-baseline justify-between gap-space-2 justify-self-stretch"
        >
          <span class="min-w-0 text-pretty wrap-anywhere type-label"
            >{option.name}</span
          >
          {#if option.recommended}
            <Badge class="-my-px" variant="brand"
              ><span>{decisionsWords.recommended}</span></Badge
            >
          {/if}
        </span>
        <span class="text-pretty wrap-anywhere text-tx-2 type-meta"
          >{option.line}</span
        >
      </OptionGroupItem>
    {/each}
  </OptionGroup>
</div>
