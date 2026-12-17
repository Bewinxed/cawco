<script lang="ts">
  /**
   * A design's directions side by side outside its graph, each with the
   * graph's own pick: where the composer parks the pick
   * (transcript/ParkedPrompt.svelte) and where a reply's block shows the
   * design (views/openui/BlockPreview.svelte, tsk-599), as the kit's
   * option card (OptionCard): its question heading the card, each direction
   * its live drawing (`drawing`, from the design's build through the
   * Preview, DirectionDrawing, in the product) over its bare name and the agent's line
   * on where it shows. As many across as hold the narrowest drawing worth
   * comparing, one under another below (tiles.ts).
   *
   * A press, Space or the digit picks, handing the direction's key to
   * `onpick`, which writes the graph's `picked` as the graph head's Pick
   * does; `picked` marks the one picked wherever it was. The open act over
   * each drawing (OptionShown `open`) hands the direction to `onopen`,
   * which opens its design in the panel. Drawn compact where the room is
   * narrow, a pick still asked opens the same way from Open to decide: the
   * design's graph holds every direction with its own Pick. `still`: a
   * replaced block's, its tiles a record at rest, unmarked, taking no
   * press; with no `onpick`, a record of the pick as it stands.
   *
   * `enlarged` (the artifact's `pick`, core `ARTIFACT_PICKS`): directions
   * that are whole screens, layouts or flows, which no tile reads. The
   * card draws none of them: its question, each direction's name over its
   * line, and Open to decide (`ondecide`), which opens the design's graph
   * at full size, where he picks.
   *
   * `acts={false}`: its host keeps Open to decide in a foot of its own (the
   * composer's parked pick, whose answers stay in view as it scrolls).
   */
  import type { ParkedArtifact, ParkedDirection } from "@cawco/core/parked";
  import { commonWords } from "@cawco/core/words/common";
  import type { Snippet } from "svelte";
  import { Button, claimPrimary } from "#lib/components/ui/button/index.js";
  import {
    OptionCard,
    OptionGroupItem,
    OptionShown,
    tileTracks,
  } from "#lib/components/ui/option-group/index.js";

  const primary = claimPrimary();

  let {
    artifact,
    directions,
    picked,
    still = false,
    question,
    drawing,
    foot,
    onpick,
    onopen,
    enlarged = false,
    acts = true,
    ondecide,
  }: {
    artifact: ParkedArtifact;
    directions: ParkedDirection[];
    /** The direction picked, by its key; null while none is. */
    picked: string | null;
    /** A replaced block's: the tiles a record at rest, unmarked, taking no press. */
    still?: boolean;
    /** What the pick asks, heading its card. */
    question: string;
    /** One direction, drawn: live where it is answered, a still where it is not. */
    drawing: Snippet<[ParkedDirection]>;
    /** What stands under the directions inside the card: why a pick wasn't kept. */
    foot?: Snippet;
    /** A direction picked, by its key. */
    onpick?: (key: string) => void;
    /** A direction's drawing opened large: its design in the panel, on that direction; none where it opens nowhere. */
    onopen?: (direction: ParkedDirection) => void;
    /** Whole screens, named and not drawn: the pick is made on the graph, opened by `ondecide`. */
    enlarged?: boolean;
    /** Open to decide stands in this card; false where its host draws it. */
    acts?: boolean;
    /** The pick opened at full size, where it is decided: an enlarged card's one act. */
    ondecide?: () => void;
  } = $props();

  const uid = $props.id();
  const id = $derived(`${uid}-${artifact.id}`);
  /** As many across as there are, each at least the narrowest drawing worth comparing (tiles.ts), or a compact one's where the card's room holds no two of those (OptionCard). */
  const across = $derived(Math.max(directions.length, 1));
  const tracks = $derived(tileTracks(across, "var(--spacing-tile-picture)"));
  const compact = $derived(
    tileTracks(across, "var(--spacing-tile-picture-compact)")
  );
  const first = $derived(directions[0]);
</script>

{#if enlarged}
  <OptionCard
    data-slot="direction-pick"
    foot={decideFoot}
    {question}
    readonly
    tracks={tileTracks(1, "var(--spacing-tile-picture)")}
    value={picked ? [picked] : []}
  >
    {#each directions as direction (direction.key)}
      <OptionGroupItem tile="words" value={direction.key}>
        <span class="min-w-0 text-pretty wrap-anywhere type-label"
          >{direction.name}</span
        >
        <span
          class="text-pretty wrap-anywhere text-tx-2 type-meta empty:hidden"
          data-slot="option-line">{direction.line}</span
        >
      </OptionGroupItem>
    {/each}
  </OptionCard>
{:else}
  <OptionCard
    {compact}
    data-slot="direction-pick"
    {foot}
    ondecide={acts && onopen && onpick && !still && first
      ? () => onopen(first)
      : undefined}
    {question}
    readonly={still || !onpick}
    {tracks}
    bind:value={
      () => (picked && !still ? [picked] : []),
      (next) => {
        const [key] = next;
        if (key && key !== picked) {
          onpick?.(key);
        }
      }
    }
  >
    {#each directions as direction, at (direction.key)}
      <OptionShown
        digit={at < 9 && !still && onpick ? at + 1 : undefined}
        id="{id}-{at}"
        open={onopen
          ? {
              label: commonWords.openNamed(direction.name),
              open: () => onopen(direction),
            }
          : undefined}
        value={direction.key}
      >
        {#snippet picture()}{@render drawing(direction)}{/snippet}
        <span class="min-w-0 text-pretty wrap-anywhere type-label"
          >{direction.name}</span
        >
        <span
          class="text-pretty wrap-anywhere text-tx-2 type-meta empty:hidden"
          data-slot="option-line">{direction.line}</span
        >
      </OptionShown>
    {/each}
  </OptionCard>
{/if}

<!-- An enlarged card's foot: Open to decide, then what its own foot says. -->
{#snippet decideFoot()}
  <div class="flex min-w-0 flex-col items-start gap-space-2">
    {#if acts && ondecide && !still}
      <Button
        label={commonWords.openToDecide}
        onclick={ondecide}
        size="sm"
        {primary}
      />
    {/if}
    {@render foot?.()}
  </div>
{/snippet}
