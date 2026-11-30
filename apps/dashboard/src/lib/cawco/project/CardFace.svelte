<script lang="ts">
  /**
   * An icon card's face (ui/icon-card): its head, the icon tile (the
   * duotone glyph on the lead column's raised tile, in its section hue) with
   * whatever stands beside it centred on the tile's axis; its art, where it
   * has one, centred between the head and the name; then its name and its
   * meta line, on the card's content edge with the tile, the meta trimmed to
   * its last baseline so the card's inset is the room under it.
   */
  import type { Component, Snippet } from "svelte";
  import { IconTile } from "#lib/components/ui/icon-tile/index.js";

  let {
    icon: Icon,
    hue,
    name,
    meta,
    aside,
    art,
  }: {
    /** Its glyph on the tile (Solar duotone). */
    icon: Component;
    /** The tile glyph's section hue. */
    hue: string;
    name: string;
    /** One sentence-case line under the name. */
    meta: string;
    /** What stands in the head beside the tile. */
    aside?: Snippet;
    /** The card's picture, between the head and the name. */
    art?: Snippet;
  } = $props();
</script>

<span
  data-slot="head"
  class="relative z-2 mb-space-2 flex items-center gap-space-2"
>
  <IconTile data-slot="tile" icon={Icon} style="color: {hue}" />
  {@render aside?.()}
</span>
{#if art}
  <span class="relative z-2 mb-space-2 self-center">{@render art()}</span>
{/if}
<span data-slot="name" class="type-label relative z-2 font-medium text-tx"
  >{name}</span
>
<span data-slot="meta" class="relative z-2 text-tx-2 lead-last">{meta}</span>
