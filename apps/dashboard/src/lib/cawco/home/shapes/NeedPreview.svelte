<script lang="ts">
  import type { ParkedDirection, ParkedPick } from "@cawco/core/parked";
  /**
   * A design's directions to pick between, on Home, what the pick asks the
   * card's headline: every direction drawn side by side, each its live
   * drawing in its well (the graph's stage page, DirectionStage, in the
   * product) over its name and the agent's line on it (OptionWords), as the
   * composer's parked pick shows them (OptionShown, the kit's option that
   * shows its answer). A press, Space or the arrows pick one, and the pick
   * is the graph's own (`picked`). The open act on any drawing's corner
   * (OptionShown `open`) opens the whole set large together in a dialog
   * over Home (the same picker at full tiles, side by side as its room allows, each at the
   * reading width of a picture), picked there the same way (the owner's
   * pin 3 on Home: "why do i have to expand each one individually instead
   * of expanding the view that shows me the 3 decisions?"; his pin 16: "so
   * a full row just for an expand button?"); the design's graph keeps its
   * full size in the panel.
   */
  import type { Snippet } from "svelte";
  import * as Dialog from "#lib/components/ui/dialog/index.js";
  import {
    OptionGroup,
    OptionShown,
    OptionWords,
    tileTracks,
  } from "#lib/components/ui/option-group/index.js";
  import { IconEye } from "#lib/icons.js";
  import type { ShapeNeed, ShapeVerdict } from "./home-shape";

  let {
    need,
    headline,
    drawing: draw,
    onsettled,
  }: {
    need: Extract<ShapeNeed, { kind: "preview" }>;
    /** The card's headline, what the pick asks, naming its directions. */
    headline: string;
    drawing: Snippet<[ParkedPick, ParkedDirection]>;
    onsettled: (verdict: ShapeVerdict) => void;
  } = $props();

  const uid = $props.id();
  const pick = $derived(need.pick);
  /** The direction picked here, by its key. */
  let picked = $state<string | null>(null);
  /** Every direction opened large. */
  let opened = $state(false);

  /** As many across as there are, each at least a thumbnail beside its neighbours (tiles.ts). */
  const tracks = $derived(
    tileTracks(
      Math.max(pick.directions.length, 1),
      "var(--spacing-tile-picture-compact)"
    )
  );

  /** Opened large, the directions side by side at a full tile each. */
  const wideTracks = $derived(
    tileTracks(
      Math.max(pick.directions.length, 1),
      "var(--spacing-tile-picture)"
    )
  );

  function choose(key: string | undefined): void {
    if (!key || key === picked) {
      return;
    }
    picked = key;
    opened = false;
    onsettled("pick");
  }
</script>

{#snippet picker(large: boolean)}
  <OptionGroup
    aria-labelledby={headline}
    class="w-full"
    layout="tiles"
    rows="shown"
    style="--tiles-cols: {large
      ? wideTracks
      : tracks}; --tiles-cols-phone: {tracks}"
    bind:value={() => (picked ? [picked] : []), (next) => choose(next[0])}
  >
    {#each pick.directions as direction, at (direction.key)}
      <OptionShown
        id="{uid}-{large ? 'large' : 'card'}-{at}"
        open={large
          ? undefined
          : {
              label: `Open all ${pick.directions.length} large`,
              open: () => {
                opened = true;
              },
            }}
        value={direction.key}
      >
        {#snippet picture()}{@render draw(pick, direction)}{/snippet}
        <OptionWords
          id="{uid}-{large ? 'large' : 'card'}-{at}-words"
          label={direction.name}
          line={direction.line}
          recommended={direction.recommended}
        />
      </OptionShown>
    {/each}
  </OptionGroup>
{/snippet}

{@render picker(false)}

<!-- The set opened large: the dialog's title is the one question, and the
     directions stand on the dialog's own surface as the card's picker does,
     no card drawn inside it (his pin 19 on Home). -->
<Dialog.Root bind:open={opened}>
  <Dialog.Content width="document">
    <div class="flex min-w-0 flex-col gap-groups">
      <Dialog.Header icon={IconEye}>
        <Dialog.Title>{need.want}</Dialog.Title>
      </Dialog.Header>
      {@render picker(true)}
    </div>
  </Dialog.Content>
</Dialog.Root>
