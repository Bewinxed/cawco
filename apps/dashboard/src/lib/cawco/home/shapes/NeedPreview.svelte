<script lang="ts">
  import type { ParkedDirection, ParkedPick } from "@cawco/core/parked";
  /**
   * A design's directions to pick between, on Home: what the pick asks,
   * then every direction drawn side by side, each its live drawing in its
   * well (the graph's stage page, DirectionStage, in the product) over its
   * bare name, as the composer's parked pick shows them (OptionShown, the
   * kit's option that shows its answer). A press, Space or the arrows pick
   * one, and the pick is the graph's own (`picked`). The glass Open over
   * each drawing opens every direction large in a dialog over Home
   * (DirectionPick, at the reading width of a picture), picked there the
   * same way; the design's graph keeps its full size in the panel.
   */
  import { commonWords } from "@cawco/core/words/common";
  import type { Snippet } from "svelte";
  import * as Dialog from "#lib/components/ui/dialog/index.js";
  import {
    OptionGroup,
    OptionShown,
    tileTracks,
  } from "#lib/components/ui/option-group/index.js";
  import { IconEye } from "#lib/icons.js";
  import DirectionPick from "../../graph/DirectionPick.svelte";
  import type { ShapeNeed, ShapeVerdict } from "./home-shape";

  let {
    need,
    drawing: draw,
    onsettled,
  }: {
    need: Extract<ShapeNeed, { kind: "preview" }>;
    drawing: Snippet<[ParkedPick, ParkedDirection]>;
    onsettled: (verdict: ShapeVerdict) => void;
  } = $props();

  const uid = $props.id();
  const pick = $derived(need.pick);
  /** The direction picked here, by its key. */
  let picked = $state<string | null>(null);
  /** Every direction opened large. */
  let large = $state(false);

  /** As many across as there are, each at least a thumbnail beside its neighbours (tiles.ts). */
  const tracks = $derived(
    tileTracks(
      Math.max(pick.directions.length, 1),
      "var(--spacing-tile-picture-compact)"
    )
  );

  function choose(key: string | undefined): void {
    if (!key || key === picked) {
      return;
    }
    picked = key;
    large = false;
    onsettled("pick");
  }
</script>

<p class="m-0 type-body text-tx text-pretty" id="{uid}-ask">{pick.ask}</p>
<OptionGroup
  aria-labelledby="{uid}-ask"
  class="w-full"
  layout="tiles"
  rows="shown"
  style="--tiles-cols: {tracks}; --tiles-cols-phone: {tracks}"
  bind:value={() => (picked ? [picked] : []), (next) => choose(next[0])}
>
  {#each pick.directions as direction, at (direction.key)}
    <OptionShown
      id="{uid}-{at}"
      open={{
        label: commonWords.openNamed(direction.name),
        open: () => {
          large = true;
        },
      }}
      value={direction.key}
    >
      {#snippet picture()}{@render draw(pick, direction)}{/snippet}
      <span class="min-w-0 text-pretty wrap-anywhere type-label"
        >{direction.name}</span
      >
    </OptionShown>
  {/each}
</OptionGroup>

<Dialog.Root bind:open={large}>
  <Dialog.Content width="document">
    <div class="flex min-w-0 flex-col gap-space-4">
      <Dialog.Header icon={IconEye}>
        <Dialog.Title>{need.title}</Dialog.Title>
      </Dialog.Header>
      <DirectionPick
        artifact={pick.artifact}
        directions={pick.directions}
        onpick={choose}
        {picked}
        question={pick.ask}
      >
        {#snippet drawing(direction)}{@render draw(pick, direction)}{/snippet}
      </DirectionPick>
    </div>
  </Dialog.Content>
</Dialog.Root>
