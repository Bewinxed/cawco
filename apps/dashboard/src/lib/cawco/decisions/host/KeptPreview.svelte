<!--
  A kept block's Preview (HOST_BLOCK_LIBRARY): what the block showed in its
  reply (views/openui/BlockPreview), drawn by the decision page's own
  Preview from the page's media. The block names its artifact, a caption, a
  size and a `frame`, where a decision page's Preview names stories and a
  width, so what a design draws is read as the reply reads it (core
  block-stills.ts `designDrawings`): the one direction or story `frame`
  names, with the args the direction sets; its directions side by side, a
  record taking no press, as a kept Pick's options are; else its first
  story. It stands in the reply's frame at the reply's size, and in a
  Pick's option alone in the option's well, whose open act opens it.
-->
<script lang="ts">
  import { designDrawings, drawnStory } from "@cawco/core/block-stills";
  import type { ParkedDirection } from "@cawco/core/parked";
  import { transcriptWords } from "@cawco/core/words/transcript";
  import { setContext } from "svelte";
  import DirectionPick from "../../graph/DirectionPick.svelte";
  import BlockPreviewFrame from "../../views/openui/BlockPreviewFrame.svelte";
  import { optionHere, pickHere } from "../../views/openui/block-pick";
  import { blockSize } from "../../views/openui/block-size";
  import type { OpenUIRenderProps } from "../../views/openui/OpenUiRenderer.svelte";
  import Preview from "./Preview.svelte";
  import {
    bridge,
    PIECE_NAME,
    type PieceNames,
    previewSourceHere,
  } from "./page.svelte.js";

  let {
    props,
    renderNode,
  }: OpenUIRenderProps<{
    artifact: unknown;
    caption?: unknown;
    size?: unknown;
    frame?: unknown;
  }> = $props();

  const source = previewSourceHere();
  const option = optionHere();
  const inTile = pickHere() !== undefined;
  const id = $derived(String(props.artifact ?? ""));
  const held = $derived(source.media(id));
  const caption = $derived(props.caption ? String(props.caption) : "");
  setContext<PieceNames>(PIECE_NAME, () => caption);
  /** What it draws of a design; null for a page, and for a design the hub can't show now, which the Preview says in its place. */
  const shown = $derived(
    held?.kind === "component" && held.embed
      ? designDrawings(
          held.embed,
          held.asks ?? "",
          props.frame ? String(props.frame) : null
        )
      : null
  );
  const alone = $derived(shown?.alone ? shown.drawings[0] : undefined);
  const directions = $derived(shown && !shown.alone ? shown.drawings : null);

  /** Why its artifact didn't open; null once it did. */
  let refused = $state<string | null>(null);
  async function open() {
    const why = (await bridge()?.open(id)) ?? null;
    refused = why && transcriptWords.blockOpenFailed(caption || id, why);
  }
  $effect(() => {
    if (inTile && held) {
      return option?.opens(open);
    }
  });
</script>

{#snippet drawing(one: ParkedDirection)}
  <Preview
    props={{
      artifact: id,
      args: one.args,
      stories: [drawnStory(one, held?.build)],
    }}
    {renderNode}
  />
{/snippet}

{#snippet drawn()}
  {#if directions}
    <DirectionPick
      artifact={{ id, name: "", title: "" }}
      {directions}
      {drawing}
      onopen={open}
      picked={null}
      question={held?.asks ?? ""}
    />
  {:else if alone}
    {@render drawing(alone)}
  {:else}
    <!-- Its caption stands beside its Open full size, in the Preview's own foot. -->
    <Preview
      props={{ artifact: id, caption: inTile ? "" : caption }}
      {renderNode}
      screen
    />
  {/if}
{/snippet}

{#if inTile || !held}
  <div class="grid min-w-0 grid-cols-1 gap-inside" data-slot="block-preview">
    {@render drawn()}
    {#if refused}
      <p class="m-0 type-meta text-danger wrap-anywhere" role="alert">
        {refused}
      </p>
    {/if}
  </div>
{:else}
  <BlockPreviewFrame
    caption={shown ? caption : ""}
    carded={directions !== null}
    {refused}
    size={blockSize(props.size) ?? "medium"}
  >
    {@render drawn()}
  </BlockPreviewFrame>
{/if}
