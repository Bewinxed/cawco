<!-- Planted deferred loads (house/no-deferred-load), in script and markup. -->
<script lang="ts">
  const later = import("./planted-icon-size.svelte");
</script>

{#await later then { default: Part }}
  <Part />
{/await}
{#await import("./planted-render-dom.svelte") then { default: Other }}
  <Other />
{/await}
