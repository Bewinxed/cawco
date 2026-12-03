<script lang="ts">
  /**
   * A design's directions side by side outside its graph, each with the
   * graph's own pick: where the composer parks the pick
   * (transcript/ParkedPrompt.svelte) and where a reply's block shows the
   * design (views/openui/BlockPreview.svelte, tsk-599), as the kit's
   * option card (OptionCard): its question heading the card, each direction
   * its live drawing in its well (`drawing`, the graph's own stage page,
   * DirectionStage, in the product) over its bare name and the agent's line
   * on where it shows. As many across as hold the narrowest drawing worth
   * comparing, one under another below (tiles.ts).
   *
   * A press, Space or the digit picks, handing the direction's file to
   * `onpick`, which writes the graph's `picked` as the graph head's Pick
   * does; `picked` marks the one picked wherever it was. The open act over
   * each drawing (OptionShown `open`) hands the direction to `onopen`,
   * which opens its design in the panel. Drawn compact where the room is
   * narrow, a pick still asked opens the same way from Open to decide: the
   * design's graph holds every direction with its own Pick. `still`: a
   * replaced block's, its tiles a record at rest, unmarked, taking no
   * press; with no `onpick`, a record of the pick as it stands.
   */
  import type { ParkedArtifact, ParkedDirection } from "@cawco/core/parked";
  import { commonWords } from "@cawco/core/words/common";
  import type { Snippet } from "svelte";
  import {
    OptionCard,
    OptionShown,
    tileTracks,
  } from "#lib/components/ui/option-group/index.js";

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
  }: {
    artifact: ParkedArtifact;
    directions: ParkedDirection[];
    /** The direction picked, by its file; null while none is. */
    picked: string | null;
    /** A replaced block's: the tiles a record at rest, unmarked, taking no press. */
    still?: boolean;
    /** What the pick asks, heading its card. */
    question: string;
    /** One direction, drawn: live where it is answered, a still where it is not. */
    drawing: Snippet<[ParkedDirection]>;
    /** What stands under the directions inside the card: why a pick wasn't kept. */
    foot?: Snippet;
    /** A direction picked, by its file. */
    onpick?: (file: string) => void;
    /** A direction's drawing opened large: its design in the panel; none where it opens nowhere. */
    onopen?: (direction: ParkedDirection) => void;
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

<OptionCard
  {compact}
  data-slot="direction-pick"
  {foot}
  ondecide={onopen && onpick && !still && first
    ? () => onopen(first)
    : undefined}
  {question}
  readonly={still || !onpick}
  {tracks}
  bind:value={
    () => (picked && !still ? [picked] : []),
    (next) => {
      const [file] = next;
      if (file && file !== picked) {
        onpick?.(file);
      }
    }
  }
>
  {#each directions as direction, at (direction.file)}
    <OptionShown
      digit={at < 9 && !still && onpick ? at + 1 : undefined}
      id="{id}-{at}"
      open={onopen
        ? {
            label: commonWords.openNamed(direction.name),
            open: () => onopen(direction),
          }
        : undefined}
      value={direction.file}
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
