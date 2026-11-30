<script lang="ts">
  /**
   * A design's directions side by side outside its graph, each with the
   * graph's own pick: where the composer parks the pick
   * (transcript/ParkedPrompt.svelte) and where a reply's block shows the
   * design (views/openui/BlockPreview.svelte, tsk-599). Each direction is a
   * column: its live drawing on top (`drawing`, the graph's own stage page,
   * DirectionStage, in the product), so the drawings start on one line
   * whatever their words, then its name's option chip with its digit, then
   * the agent's line on where it shows, each on the row every column shares
   * (a subgrid). Side by side once each column holds the narrowest drawing
   * worth comparing, one under another below (its own container).
   *
   * A press, Space or the digit picks, handing the direction's file to
   * `onpick`, which writes the graph's `picked` as the graph head's Pick
   * does; `picked` marks the one picked wherever it was. `still`: a
   * replaced block's, its chips at rest, unmarked and taking no press.
   */
  import type { ParkedArtifact, ParkedDirection } from "@cawco/core/parked";
  import type { Snippet } from "svelte";
  import { Kbd } from "#lib/components/ui/kbd/index.js";
  import {
    OptionGroup,
    OptionGroupItem,
  } from "#lib/components/ui/option-group/index.js";

  let {
    artifact,
    directions,
    picked,
    still = false,
    labelledby,
    drawing,
    onpick,
  }: {
    artifact: ParkedArtifact;
    directions: ParkedDirection[];
    /** The direction picked, by its file; null while none is. */
    picked: string | null;
    /** A replaced block's: the chips at rest, unmarked, taking no press. */
    still?: boolean;
    /** The id of what the pick asks, which names the group. */
    labelledby?: string;
    /** One direction, drawn: live where it is answered, a still where it is not. */
    drawing: Snippet<[ParkedDirection]>;
    /** A direction picked, by its file. */
    onpick?: (file: string) => void;
  } = $props();

  const uid = $props.id();
  const id = $derived(`${uid}-${artifact.id}`);
</script>

<div class="@container/directions w-full min-w-0" data-slot="direction-pick">
  <OptionGroup
    aria-labelledby={labelledby}
    class="w-full"
    disabled={still || !onpick}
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
    <div
      class="grid w-full min-w-0 grid-cols-1 gap-x-space-3 gap-y-space-5 @min-[34rem]/directions:grid-cols-(--directions) @min-[34rem]/directions:gap-y-space-2"
      data-slot="directions"
      style:--directions="repeat({directions.length}, minmax(0, 1fr))"
    >
      {#each directions as direction, at (direction.file)}
        <div
          class="row-span-3 grid min-w-0 grid-rows-subgrid gap-y-space-2"
          data-slot="direction"
        >
          {@render drawing(direction)}
          <div class="flex min-w-0 flex-wrap items-center gap-space-2">
            <OptionGroupItem
              aria-describedby="{id}-{at}-line"
              digit={at < 9 && !still ? at + 1 : undefined}
              id="{id}-{at}"
              value={direction.file}
            >
              {#if at < 9 && !still}<Kbd
                  aria-hidden="true"
                  data-box
                  look="keycap"
                  reach="keyboard">{at + 1}</Kbd
                >{/if}<span class="min-w-0 text-pretty wrap-anywhere"
                >{direction.name}</span
              >
            </OptionGroupItem>
          </div>
          <label
            class="min-w-0 max-w-c-measure type-meta text-pretty text-ink-muted wrap-anywhere"
            for="{id}-{at}"
            id="{id}-{at}-line">{direction.line}</label
          >
        </div>
      {/each}
    </div>
  </OptionGroup>
</div>
