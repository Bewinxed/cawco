<script lang="ts">
  /**
   * Shared words that name code (a slug, a path, `${VAR}`): core marks each
   * such run with backticks, and it is set in the code face here, as the
   * app's `coded` sets it. The words around it keep the type they stand in,
   * and a backtick with no other to close it is one of them.
   */
  let { text }: { text: string } = $props();

  const runs = $derived(
    text.split("`").map((words, at, { length }) => {
      const opened = at % 2 === 1;
      const code = opened && at < length - 1;
      return { code, words: opened && !code ? `\`${words}` : words };
    })
  );
</script>

{#each runs as run, at (at)}{#if run.code}<code class="type-code"
      >{run.words}</code
    >{:else}{run.words}{/if}{/each}
