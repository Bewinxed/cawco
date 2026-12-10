<script lang="ts">
  /**
   * The parts page's frame for one part: the page's ground and the room
   * round the part, drawn once, in the scheme the graph's scheme selector
   * sets, at the width its width selector sets. On a phone the part takes
   * the screen's whole width, as the app gives it.
   */
  import type { Snippet } from "svelte";
  import { provideSeat } from "#lib/components/ui/button/index.js";

  let { children }: { children: Snippet } = $props();
  /** A part is a surface of its own: it holds one primary (ui/button primary-seat). */
  provideSeat();
</script>

<div
  class="flex w-full min-w-0 flex-col gap-space-3 ground-here py-space-4 text-tx ps-space-4 pe-space-4 max-phone:ps-0 max-phone:pe-0"
>
  {@render children()}
</div>
