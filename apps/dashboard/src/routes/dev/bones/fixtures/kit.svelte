<script lang="ts">
  /** The kit's own pieces, which its design board and /dev/skeleton show. */
  import SkeletonPieces from "#lib/components/ui/skeleton/fixtures/skeleton-pieces.svelte";
  import Piece from "../Piece.svelte";
</script>

<Piece name="kit-rows"><SkeletonPieces piece="rows" /></Piece>
<Piece name="kit-rows.empty"
  ><SkeletonPieces machines={[]} piece="rows" /></Piece
>
<Piece name="kit-card"><SkeletonPieces piece="card" /></Piece>
<Piece name="kit-picture"><SkeletonPieces piece="picture" /></Piece>
<!-- A framed page: its well (`data-bones-stretch`) takes the height its
     place gives it. -->
<Piece name="kit-frame"><SkeletonPieces piece="frame" /></Piece>
