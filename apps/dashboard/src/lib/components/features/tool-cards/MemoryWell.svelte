<script lang="ts">
  import { wellVariants } from "#lib/components/ui/well/index.js";
  /** A memory document's text in its recessed well. */
  import ToolProse from "./ToolProse.svelte";

  let { source }: { source: string } = $props();
</script>

<div
  class={wellVariants({ class: "max-h-105 overflow-auto fold-flat" })}
  data-slot="well"
>
  <ToolProse {source} />
</div>
