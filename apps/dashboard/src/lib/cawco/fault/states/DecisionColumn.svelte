<script lang="ts">
  /**
   * A decision page's column for the failure states' frames (FailedParts):
   * its cards on the page's recessed ground at the page's inset, without the
   * page's own head, foot and bridge (decisions/host/Decisions).
   */
  import type { OpenUIRenderProps } from "../../views/openui/OpenUiRenderer.svelte";

  let { props, renderNode }: OpenUIRenderProps = $props();
</script>

<div
  class="mx-auto flex w-full max-w-136 min-w-0 flex-col gap-groups p-inset"
  style:--card-in="var(--inset)"
>
  {@render renderNode(props.children)}
</div>
