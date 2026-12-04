<script lang="ts" generics="Value">
  /** One snippet a markdown placeholder takes, drawn by the server for a region the browser never takes (still.ts). */
  import type { Snippet } from "svelte";

  const { snippet, value }: { snippet: Snippet<[Value]>; value: Value } =
    $props();
</script>

{@render snippet(value)}
