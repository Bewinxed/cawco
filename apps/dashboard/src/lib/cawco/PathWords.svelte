<script lang="ts">
  /**
   * Words that may hold a path or an address: each breaks after its slashes
   * and dots (addressRuns), a file's name whole on its line where it fits.
   * A run wider than the line breaks by the box's own `wrap-anywhere`.
   */
  import { addressRuns } from "./address-runs";

  let { text }: { text: string } = $props();
  const runs = $derived(
    text
      .split(/(?<=\s)/u)
      .flatMap((word) => (word.includes("/") ? addressRuns(word) : [word]))
  );
</script>

{#each runs as run, at (at)}{#if at > 0}<wbr />{/if}{run}{/each}
