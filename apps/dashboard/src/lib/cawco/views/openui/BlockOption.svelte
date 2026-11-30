<!--
  One answer of a block's Pick (BlockPick, tsk-599): the kit's option tile
  (OptionGroup `tiles`), its name with Recommended trailing it on the
  name's line (the brand tint: the agent's pointer at one option), over
  its line, every tile's words on one text edge; inside it, over its name,
  what shows it (a design's Preview, a picture, a diagram), every tile's
  at one height (`tile="shown"`). While its question waits on him the tile is
  a press that answers it, its digit picking it; else it is a record of
  the pick, marked when he chose it (the group's `readonly`).
-->
<script lang="ts">
  import { pickAskLabel } from "@cawco/core/inline-blocks";
  import { decisionsWords } from "@cawco/core/words/decisions";
  import { Badge } from "#lib/components/ui/badge/index.js";
  import { OptionGroupItem } from "#lib/components/ui/option-group/index.js";
  import { pickHere } from "./block-pick";
  import type { OpenUIRenderProps } from "./OpenUiRenderer.svelte";

  let {
    props,
    renderNode,
  }: OpenUIRenderProps<{
    label?: unknown;
    shows?: unknown;
    line?: unknown;
    recommended?: unknown;
  }> = $props();

  const pick = pickHere();
  const label = $derived(String(props.label ?? ""));
  const recommended = $derived(props.recommended === true);
  const line = $derived(props.line ? String(props.line) : "");
  const value = $derived(pickAskLabel({ label, recommended }));
  const place = $derived(pick?.placeOf(value) ?? -1);
  const digit = $derived(
    pick?.live && place >= 0 && place < 9 ? place + 1 : undefined
  );
  const shown = $derived(props.shows !== undefined && props.shows !== null);
</script>

{#snippet words()}
  <span
    class="flex w-full min-w-0 items-baseline justify-between gap-space-2 justify-self-stretch"
  >
    <span class="min-w-0 text-pretty wrap-anywhere type-label">{label}</span>
    {#if recommended}
      <Badge class="-my-px" variant="brand"
        ><span>{decisionsWords.recommended}</span></Badge
      >
    {/if}
  </span>
  <span class="text-pretty wrap-anywhere text-tx-2 type-meta empty:hidden"
    >{line}</span
  >
{/snippet}

{#if !pick}
  <!-- An Option drawn outside a Pick answers nothing: its name as words. -->
  <p class="m-0 type-body text-pretty wrap-anywhere">{label}</p>
{:else if pick.shows}
  <!-- The option drawn inside its tile, over its name and line: the
       picture takes no press of its own, so a press anywhere on the tile
       is the answer. -->
  <OptionGroupItem {digit} tile="shown" {value}>
    <span class="pointer-events-none grid min-w-0" data-slot="tile-picture">
      {#if shown}{@render renderNode(props.shows)}{/if}
    </span>
    {@render words()}
  </OptionGroupItem>
{:else}
  <OptionGroupItem {digit} {value}>
    {@render words()}
  </OptionGroupItem>
{/if}
