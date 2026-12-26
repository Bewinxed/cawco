<!--
  The frame a block's Preview stands in, in a reply (BlockPreview) and once
  the block is kept as a page (decisions/host/KeptPreview): a panel one
  step above what holds it (`surface-flow`), as wide as the size its agent
  gave it (block-size.ts), holding the drawing in its well, inset one step
  so the well's corner nests in the panel's, with the caption under it on
  the well's text inset. A design's directions (`carded`) stand in the kit's
  option card (DirectionPick), which is their frame: only the size and the
  caption are this one's.
-->
<script lang="ts">
  import type { DiagramSize } from "@cawco/core/views-library";
  import type { Snippet } from "svelte";
  import type { HTMLAttributes } from "svelte/elements";
  import { elevatedVariants } from "#lib/components/ui/elevated/index.js";
  import { cn } from "#lib/utils.js";
  import { BLOCK_ROOM } from "./block-size";

  let {
    caption = "",
    carded = false,
    size,
    children,
    act,
    refused = null,
    ...rest
  }: Omit<HTMLAttributes<HTMLElement>, "children" | "class"> & {
    caption?: string;
    /** Its drawing is an option card, a frame of its own. */
    carded?: boolean;
    size: DiagramSize;
    children: Snippet;
    /** What floats over the drawing: the act that opens it. */
    act?: Snippet;
    /** Why that act didn't open it, in words; null while it did. */
    refused?: string | null;
  } = $props();
</script>

{#if carded}
  <div
    {...rest}
    class={["relative flex min-w-0 flex-col gap-inside", BLOCK_ROOM[size]]}
    data-slot="block-preview"
  >
    {@render children()}
    {#if caption}
      <p class="m-0 ps-inset type-meta text-pretty text-tx-2 wrap-anywhere">
        {caption}
      </p>
    {/if}
    {@render act?.()}
    {#if refused}
      <p class="m-0 ps-inset type-meta text-danger wrap-anywhere" role="alert">
        {refused}
      </p>
    {/if}
  </div>
{:else}
  <!-- mark-line: the drawing stands over its caption, in a column -->
  <!-- `data-bleeds`: on a phone a drawing wider than the frame's inside reaches the frame's edges as far as it does (Well.svelte), as a decision page's reaches the screen's: a phone's reply keeps its acts' room beside the block (the owner's pick, 2026-12-04: "Beside the block") and a drawing keeps its real size, so the frame's padding is what gives way. -->
  <figure
    {...rest}
    class={elevatedVariants({
      look: "preview",
      class: cn(
        "m-0 flex max-w-full min-w-0 flex-col gap-inside preview-bleed-room [&>[data-slot=direction-well]]:grow",
        BLOCK_ROOM[size]
      ),
    })}
    data-bleeds=""
    data-slot="block-preview"
  >
    {@render children()}
    {#if caption}
      <figcaption class="min-w-0 type-meta text-pretty text-tx-2 wrap-anywhere">
        {caption}
      </figcaption>
    {/if}
    {@render act?.()}
    {#if refused}
      <p class="m-0 type-meta text-danger wrap-anywhere" role="alert">
        {refused}
      </p>
    {/if}
  </figure>
{/if}
