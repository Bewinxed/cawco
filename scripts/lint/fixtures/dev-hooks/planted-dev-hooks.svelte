<script lang="ts">
  import ShellScreen from "#lib/cawco/fixtures/shell-screen.svelte";
  // What house/no-dev-hooks must refuse in a component: SvelteKit's `dev`
  // imported and branched on, and a story's frame imported.
  import { browser, dev } from "$app/environment";

  const shown = browser && dev;
</script>

{#if dev}
  <p>{shown}</p>
  <ShellScreen />
{/if}
