<script lang="ts">
  /**
   * Shared words that name code (a slug, a path, `${VAR}`): core marks each
   * such run with backticks, and it is set in the code face here, as the
   * app's `coded` sets it. The words around it keep the type they stand in,
   * and a backtick with no other to close it is one of them. A path in
   * either breaks after its slashes (PathWords).
   */
  import { codedRuns } from "@cawco/core/coded";
  import PathWords from "./PathWords.svelte";

  let { text }: { text: string } = $props();

  const runs = $derived(codedRuns(text));
</script>

{#each runs as run, at (at)}{#if run.code}<code class="type-code"
      ><PathWords text={run.words} /></code
    >{:else}<PathWords text={run.words} />{/if}{/each}
