<script lang="ts">
  /**
   * Words or code, zoomed by two fingers (file-zoom.svelte.ts `zoomsText`)
   * without a line breaking anew: the scroller it holds, one `flex-1` box
   * marked `head-fade-scroller`, is drawn scaled, so much shorter that it
   * still fills the view, and this frame scrolls it sideways. Unzoomed it is
   * the view's plain column.
   */
  import type { Snippet } from "svelte";
  import { FileZoom, zoomsText } from "./file-zoom.svelte";

  let { children }: { children: Snippet } = $props();

  const zoom = new FileZoom();
  const zoomed = $derived(zoom.by > 1);
</script>

<div
  class="flex min-h-0 flex-1 flex-col overflow-x-auto overflow-y-hidden fold-flat"
  data-slot="zoomed-text"
  {@attach zoomsText(zoom)}
>
  <!-- As wide as the lines are drawn: a scale lays nothing out. -->
  <div
    class={["flex min-h-0 flex-1 flex-col", zoomed && "w-file-zoomed"]}
    style:--file-zoomed="{zoom.by * 100}%"
  >
    <div
      class={["flex min-h-0 flex-col", zoomed ? "zoomed-lines" : "flex-1"]}
      style:--file-zoom={zoom.by}
    >
      {@render children()}
    </div>
  </div>
</div>
