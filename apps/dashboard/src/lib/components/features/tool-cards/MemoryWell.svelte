<script lang="ts">
  /** A memory document's text in its recessed well. */
  import ToolProse from "./ToolProse.svelte";

  let { source }: { source: string } = $props();
</script>

<div
  data-slot="well"
  class="max-h-105 overflow-auto p-space-3 rounded-sm recess"
>
  <ToolProse {source} />
</div>
