<script lang="ts">
  /**
   * A row's state in a frame of its own (its states file's): the machine
   * list or the session card the kit's skeletons stand for
   * (skeleton-pieces), at a list's measure, as the skeleton's own frame
   * stands them (skeleton-of-live), so each row's name and line show
   * beside its state, as the real list shows them.
   */
  import type { ComponentProps } from "svelte";
  import SkeletonPieces from "../skeleton/skeleton-pieces.svelte";

  let props: ComponentProps<typeof SkeletonPieces> = $props();
</script>

<div class="w-sm max-w-full">
  <SkeletonPieces {...props} />
</div>
