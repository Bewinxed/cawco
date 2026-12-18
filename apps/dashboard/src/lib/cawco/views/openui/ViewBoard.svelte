<script lang="ts">
  /** A board: its StageColumns side by side, as the project's board lays them. */
  import type { OpenUIRenderProps } from "./OpenUiRenderer.svelte";

  let {
    props,
    renderNode,
  }: OpenUIRenderProps<{ children: unknown[]; title?: string }> = $props();
</script>

<!-- The row of columns scrolls inside its own step of room, so a column's
     edge draws inside its clip; the title stands on the columns' edge. -->
<div class="flex min-w-0 flex-col gap-items">
  {#if props.title}
    <h3 data-slot="title" class="px-inside type-title text-tx">
      {String(props.title)}
    </h3>
  {/if}
  <div
    class="grid auto-cols-(--board-cols) grid-flow-col gap-items overflow-x-auto overscroll-x-contain px-inside pt-inside fold-room-items max-phone:auto-cols-(--board-cols-narrow) max-phone:snap-x max-phone:snap-mandatory"
    style:--board-cols={"minmax(var(--spacing-board-column), var(--spacing-board-column-max))"}
    style:--board-cols-narrow="var(--board-column-phone)"
  >
    {@render renderNode(props.children)}
  </div>
</div>
