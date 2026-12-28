<script lang="ts">
  /**
   * Shared words that name code (a slug, a path, `${VAR}`): core marks each
   * such run with backticks, and it is set in the code face here, as the
   * app's `coded` sets it. The words around it keep the type they stand in,
   * and a backtick with no other to close it is one of them.
   */
  import { codedRuns } from "@cawco/core/coded";

  let { text }: { text: string } = $props();

  const runs = $derived(codedRuns(text));
</script>

{#each runs as run, at (at)}{#if run.code}<code class="type-code"
      >{run.words}</code
    >{:else}{run.words}{/if}{/each}
