<script lang="ts">
  /**
   * A design's directions side by side outside its graph, each with the
   * graph's own pick: where the composer parks the pick
   * (transcript/ParkedPrompt.svelte) and where a reply's block shows the
   * design (views/openui/BlockPreview.svelte, tsk-599). Each direction is a
   * column: its live drawing on top (`drawing`, the graph's own stage page,
   * DirectionStage, in the product), then its tile, the kit's option tile
   * (OptionGroup `tiles`), its name over the agent's line on where it
   * shows, each on the row every column shares (a subgrid), so the
   * drawings, the names and the lines each start on one line whatever
   * their words. As many across as hold the narrowest drawing worth
   * comparing, one under another below (tiles.ts).
   *
   * A press, Space or the digit picks, handing the direction's file to
   * `onpick`, which writes the graph's `picked` as the graph head's Pick
   * does; `picked` marks the one picked wherever it was. `inTile`: each
   * direction drawn inside its tile, over its name and line, as a Pick's
   * option that shows something (views/openui/BlockOption.svelte), the
   * drawing taking no press of its own. `still`: a
   * replaced block's, its tiles a record at rest, unmarked, taking no
   * press; with no `onpick`, a record of the pick as it stands.
   */
  import type { ParkedArtifact, ParkedDirection } from "@cawco/core/parked";
  import type { Snippet } from "svelte";
  import {
    OptionGroup,
    OptionGroupItem,
    tileTracks,
  } from "#lib/components/ui/option-group/index.js";

  let {
    artifact,
    directions,
    picked,
    still = false,
    inTile = false,
    labelledby,
    drawing,
    onpick,
  }: {
    artifact: ParkedArtifact;
    directions: ParkedDirection[];
    /** The direction picked, by its file; null while none is. */
    picked: string | null;
    /** A replaced block's: the tiles a record at rest, unmarked, taking no press. */
    still?: boolean;
    /** Each drawing inside its tile, as a Pick's option shows one. */
    inTile?: boolean;
    /** The id of what the pick asks, which names the group. */
    labelledby?: string;
    /** One direction, drawn: live where it is answered, a still where it is not. */
    drawing: Snippet<[ParkedDirection]>;
    /** A direction picked, by its file. */
    onpick?: (file: string) => void;
  } = $props();

  const uid = $props.id();
  const id = $derived(`${uid}-${artifact.id}`);
  /** As many across as there are, each at least the narrowest drawing worth comparing (tiles.ts). */
  const tracks = $derived(
    tileTracks(Math.max(directions.length, 1), "calc(var(--spacing) * 64)")
  );
</script>

<OptionGroup
  aria-labelledby={labelledby}
  class="w-full"
  rows="own"
  data-slot="direction-pick"
  layout="tiles"
  readonly={still || !onpick}
  style="--tiles-cols: {tracks}; --tiles-cols-phone: {tracks}"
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
    {#snippet words()}
      <span class="min-w-0 text-pretty wrap-anywhere type-label"
        >{direction.name}</span
      >
      <span class="text-pretty wrap-anywhere text-tx-2 type-meta empty:hidden"
        >{direction.line}</span
      >
    {/snippet}
    {#if inTile}
      <OptionGroupItem
        digit={at < 9 && !still && onpick ? at + 1 : undefined}
        id="{id}-{at}"
        tile="shown"
        value={direction.file}
      >
        <span class="pointer-events-none grid min-w-0" data-slot="tile-picture">
          <!-- One box round the drawing, whose margin is the tile's drawing
               to name room (--spacing-tile-picture-gap): the bare well's own
               give-back margins stand inside it. -->
          <span class="grid min-w-0">{@render drawing(direction)}</span>
        </span>
        {@render words()}
      </OptionGroupItem>
    {:else}
      <div
        class="row-span-3 grid min-w-0 grid-rows-subgrid gap-y-tile-picture-gap"
        data-slot="direction"
      >
        {@render drawing(direction)}
        <!-- Its name and line stand bare under its drawing, no card of
             their own (the owner on the preview pick, 2026-12-01: "try
             removing this wrapper"): the pick's pill still marks the
             picked one, and the pointer's ring the one under it. -->
        <OptionGroupItem
          digit={at < 9 && !still && onpick ? at + 1 : undefined}
          id="{id}-{at}"
          tile="bare"
          value={direction.file}
        >
          {@render words()}
        </OptionGroupItem>
      </div>
    {/if}
  {/each}
</OptionGroup>
