<script lang="ts">
  /**
   * A canvas or a live preview that an option of a parked decision card
   * shows, drawn in the composer by the decision page's own Canvas and
   * Preview (decisions/host), from what the hub says of it now
   * (card-media.ts), with the page's wait, down state and fault in its
   * place (graph/FollowedDrawing), the option still pickable.
   */
  import type { CanvasPiece, PreviewPiece } from "@cawco/core/option-pieces";
  import Canvas from "../decisions/host/Canvas.svelte";
  import Preview from "../decisions/host/Preview.svelte";
  import { pieceName, type ToldShape } from "../decisions/host/page.svelte";
  import FollowedDrawing from "../graph/FollowedDrawing.svelte";
  import type { PieceDrawn } from "./card-media";

  let {
    piece,
    follow,
    tell,
  }: {
    piece: CanvasPiece | PreviewPiece;
    /** Follows what it shows; returns its stop. */
    follow: (heard: (drawn: PieceDrawn) => void) => () => void;
    /** The shape its frame said at rest, kept for the next view of it. */
    tell: (told: ToldShape) => void;
  } = $props();

  const named = pieceName(
    () => piece.caption,
    piece.piece === "Canvas" ? "canvas" : "preview"
  );
</script>

{#snippet nothing(_value: unknown)}{/snippet}

<FollowedDrawing
  artifact={piece.artifact}
  fills={piece.piece === "Preview" && piece.fills}
  {follow}
  name={named()}
  size={piece.size}
  {tell}
>
  {#snippet children()}
    {#if piece.piece === "Canvas"}
      <Canvas props={piece} renderNode={nothing} />
    {:else}
      <Preview props={piece} renderNode={nothing} />
    {/if}
  {/snippet}
</FollowedDrawing>
