<script lang="ts">
  /**
   * A reply whose Preview holds a design's two directions, in one of the
   * two looks the owner is picking between, with an option tile's room set
   * by the pick page's dials (`--spacing-tile-*`, theme.css; the owner:
   * "can u add dials for the different paddings so i can tune"). Its args
   * are the dials' own, so the design graph reads and turns them.
   */
  import { DIRECTIONS_ARGS } from "./InlineBlock.stories";
  import InlineBlockReply from "./InlineBlockReply.svelte";

  let {
    look,
    tilePy,
    tilePx,
    tileGap,
    tilePictureGap,
    framePad,
  }: {
    /** How the Preview draws the directions: today's frame, or the Pick's tiles. */
    look: "framed" | "pick";
    /** A tile's padding above and below its words, px. */
    tilePy: number;
    /** A tile's padding at its sides, px. */
    tilePx: number;
    /** The room between a tile's name and its line, px. */
    tileGap: number;
    /** The room between a shown tile's drawing and its name, px. */
    tilePictureGap: number;
    /** The Preview frame's padding round what it holds, px. */
    framePad: number;
  } = $props();
</script>

<div
  style:--spacing-tile-py="{tilePy}px"
  style:--spacing-tile-px="{tilePx}px"
  style:--spacing-tile-gap="{tileGap}px"
  style:--spacing-tile-picture-gap="{tilePictureGap}px"
  style:--spacing-preview-frame="{framePad}px"
>
  <InlineBlockReply {...DIRECTIONS_ARGS} {look} />
</div>
