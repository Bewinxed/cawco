<script lang="ts">
  import { highlight } from "#lib/components/ui/highlight/highlight.svelte.js";

  let { lit = true }: { lit?: boolean } = $props();
  let ref = $state<HTMLElement | null>(null);
  let lone = $state<HTMLElement | null>(null);
  $effect(() => (ref ? highlight({ rows: "li" })(ref) : undefined));
  $effect(() => (lone ? highlight({ rows: "li" })(lone) : undefined));
</script>

<!-- Planted: lists highlight lights with no isolation of their own; then
     what house/highlight-isolates lets stand. -->
<div class="flex flex-col" {@attach highlight({ rows: "li" })}>
  <ul><li>one</li></ul>
</div>
<div {@attach lit ? highlight({ rows: "li" }) : undefined}>
  <ul><li>two</li></ul>
</div>

<div class="isolate flex flex-col" {@attach highlight({ rows: "li" })}>
  <ul><li>three</li></ul>
</div>
<div
  class={["flex", lit && "isolate"]}
  {@attach lit ? highlight({ rows: "li" }) : undefined}
>
  <ul><li>four</li></ul>
</div>
<div bind:this={lone}>
  <ul><li>five</li></ul>
</div>
<div class="isolate" bind:this={ref}>
  <ul><li>six</li></ul>
</div>
