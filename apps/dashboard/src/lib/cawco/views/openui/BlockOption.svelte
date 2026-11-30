<!--
  One answer of a block's Pick (BlockPick, tsk-599): what shows it on top
  (a design's Preview, a picture, a diagram), then its option chip with
  Recommended beside it, then its line. While its question waits on him
  the chip is a press that answers it, its digit on it; else the chip is a
  record of the pick, marked when he chose it.
-->
<script lang="ts">
  import { pickAskLabel } from "@cawco/core/inline-blocks";
  import { decisionsWords } from "@cawco/core/words/decisions";
  import { Badge } from "#lib/components/ui/badge/index.js";
  import { chipVariants } from "#lib/components/ui/chip/index.js";
  import { Kbd } from "#lib/components/ui/kbd/index.js";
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

  const uid = $props.id();
  const pick = pickHere();
  const label = $derived(String(props.label ?? ""));
  const recommended = $derived(props.recommended === true);
  const line = $derived(props.line ? String(props.line) : "");
  const value = $derived(pickAskLabel({ label, recommended }));
  const place = $derived(pick?.placeOf(value) ?? -1);
  const digit = $derived(place >= 0 && place < 9 ? place + 1 : undefined);
  const shown = $derived(props.shows !== undefined && props.shows !== null);
</script>

<div
  class="row-span-(--span) grid min-w-0 grid-rows-subgrid gap-y-space-2"
  data-slot="pick-option"
  style:--span={pick?.shows ? 3 : 2}
>
  {#if pick?.shows}
    <div class="flex min-w-0 flex-col" data-slot="option-shows">
      {#if shown}{@render renderNode(props.shows)}{/if}
    </div>
  {/if}
  <div class="flex min-w-0 flex-wrap content-start items-center gap-space-2">
    {#if pick?.live}
      <OptionGroupItem
        aria-describedby={line ? `${uid}-line` : undefined}
        {digit}
        {value}
      >
        {#if digit}<Kbd
            aria-hidden="true"
            data-box
            look="keycap"
            reach="keyboard">{digit}</Kbd
          >{/if}<span class="min-w-0 text-pretty wrap-anywhere">{label}</span>
      </OptionGroupItem>
    {:else}
      <span
        class={chipVariants()}
        data-chosen={pick?.chosen(value) || undefined}
        data-slot="option-record"
        ><span class="min-w-0 text-pretty wrap-anywhere">{label}</span></span
      >
    {/if}
    {#if recommended}
      <Badge><span>{decisionsWords.recommended}</span></Badge>
    {/if}
  </div>
  <p
    class="m-0 min-w-0 max-w-c-measure type-meta text-pretty text-ink-muted wrap-anywhere"
    id="{uid}-line"
  >
    {line}
  </p>
</div>
