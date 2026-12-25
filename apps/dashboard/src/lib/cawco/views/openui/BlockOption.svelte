<!--
  One answer of a block's Pick (BlockPick, tsk-599): the kit's option tile
  (OptionGroup `tiles`), its name with Recommended trailing it on the
  name's line (the brand tint: the agent's pointer at one option), over
  what happens next if it is picked, and that it can't be undone when it
  can't, every tile's words on one text edge. One that shows its answer
  (a design's Preview, a picture, a diagram) stands it in its own well over
  its name and line, which stand bare (OptionShown, the look the owner
  picked for a design's directions, 2026-12-01), the well's open act
  opening what it shows large, as the picture says it opens (`provideOption`:
  a picture or a diagram among the Pick's in the house's viewer, a design
  in the panel). While its question waits on him the tile is
  a press that answers it, its digit picking it; else it is a record of
  the pick, marked when he chose it (the group's `readonly`).
-->
<script lang="ts">
  import { optionLine } from "@cawco/core/ask-card";
  import { commonWords } from "@cawco/core/words/common";
  import {
    OptionGroupItem,
    OptionName,
    OptionShown,
  } from "#lib/components/ui/option-group/index.js";
  import { pickHere, provideOption } from "./block-pick";
  import type { OpenUIRenderProps } from "./OpenUiRenderer.svelte";

  let {
    props,
    renderNode,
  }: OpenUIRenderProps<{
    label?: unknown;
    shows?: unknown;
    next?: unknown;
    recommended?: unknown;
    irreversible?: unknown;
  }> = $props();

  const pick = pickHere();
  const label = $derived(String(props.label ?? ""));
  const recommended = $derived(props.recommended === true);
  const line = $derived(
    optionLine({
      next: props.next ? String(props.next) : undefined,
      irreversible: props.irreversible === true,
    })
  );
  /** Its answer: its label, as the question asks it (core inline-blocks.ts `pickQuestion`). */
  const value = $derived(label.trim());
  const place = $derived(pick?.placeOf(value) ?? -1);
  const digit = $derived(
    pick?.live && place >= 0 && place < 9 ? place + 1 : undefined
  );
  const shown = $derived(props.shows !== undefined && props.shows !== null);

  /** How its picture opens large, as the picture said; null while it says none. */
  let opens = $state<(() => void) | null>(null);
  provideOption({
    get value() {
      return value;
    },
    opens: (open) => {
      opens = open;
      return () => {
        if (opens === open) {
          opens = null;
        }
      };
    },
  });
</script>

{#snippet words()}
  <OptionName name={label} {recommended} />
  <span
    class="text-pretty wrap-anywhere text-tx-2 type-meta empty:hidden"
    data-slot="option-line">{line}</span
  >
{/snippet}

{#if !pick}
  <!-- An Option drawn outside a Pick answers nothing: its name as words. -->
  <p class="m-0 type-body text-pretty wrap-anywhere">{label}</p>
{:else if pick.shows}
  <!-- What the option shows, in its own well, over its bare name and line:
       the option under it is the press that answers. -->
  <OptionShown
    {digit}
    open={opens
      ? { label: commonWords.openNamed(label), open: opens }
      : undefined}
    {value}
  >
    {#snippet picture()}
      <div class="grid min-w-0 grid-cols-1" data-slot="option-picture">
        {#if shown}{@render renderNode(props.shows)}{/if}
      </div>
    {/snippet}
    {@render words()}
  </OptionShown>
{:else}
  <OptionGroupItem {digit} {value}>
    {@render words()}
  </OptionGroupItem>
{/if}
