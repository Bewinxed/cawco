<script lang="ts">
  // What house/no-dev-hooks must refuse in a component: SvelteKit's `dev`
  // imported and branched on.
  import { browser, dev } from "$app/environment";

  const shown = browser && dev;
</script>

{#if dev}
  <p>{shown}</p>
{/if}
