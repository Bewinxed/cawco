<script lang="ts">
  /**
   * The parts page's frame for one part: the page's ground and the room
   * round the part, drawn once, in the scheme the graph's scheme selector
   * sets, at the width its width selector sets. On a phone the part takes
   * the screen's whole width, as the app gives it.
   */
  import type { Snippet } from "svelte";

  let { children }: { children: Snippet } = $props();
</script>

<div
  class="flex w-full min-w-0 flex-col gap-items ground-here py-inset text-tx px-inset max-phone:ps-0 max-phone:pe-0"
>
  {@render children()}
</div>
