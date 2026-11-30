<script lang="ts">
  /**
   * A folder file's words as FolderFile shows them once read: markdown
   * drawn, anything else as its text. FolderFile reads them from the hub
   * and stands this in its captured skeleton (SkeletonOf) while they are
   * read; /dev/bones draws it with mock words.
   */
  import Markdown from "#lib/cawco/Markdown.svelte";

  let {
    content,
    markdown,
  }: {
    content: string;
    /** The file is markdown: drawn, not printed. */
    markdown: boolean;
  } = $props();
</script>

{#if markdown}
  <Markdown source={content} />
{:else}
  <pre
    data-slot="text"
    class="m-0 font-mono text-sm wrap-anywhere whitespace-pre-wrap text-tx">{content}</pre>
{/if}
