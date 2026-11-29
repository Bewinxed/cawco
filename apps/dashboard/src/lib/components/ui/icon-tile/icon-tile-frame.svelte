<script lang="ts">
  /**
   * The kit's IconTile in a frame of its own (its states file's): the tile
   * on the page beside the same tile in a panel, so its step above (lift)
   * or below (recess) each ground reads against it.
   */
  import type { Component } from "svelte";
  import type { SVGAttributes } from "svelte/elements";
  import { Elevated } from "#lib/components/ui/elevated/index.js";
  import IconTile, { type IconTileTone } from "./icon-tile.svelte";

  let {
    icon,
    elevation = "lift",
    tone = "default",
    size = "md",
    empty = false,
    chosen = false,
  }: {
    chosen?: boolean;
    elevation?: "lift" | "recess";
    empty?: boolean;
    icon?: Component<SVGAttributes<SVGSVGElement>>;
    size?: "sm" | "md" | "lg";
    tone?: IconTileTone;
  } = $props();
</script>

{#snippet tile()}
  <IconTile {chosen} {elevation} {empty} {icon} {size} {tone} />
{/snippet}

<div class="flex flex-wrap items-center gap-space-4">
  {@render tile()}
  <Elevated look="panel">
    {@render tile()}
  </Elevated>
</div>
