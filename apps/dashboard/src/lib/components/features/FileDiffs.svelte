<script lang="ts">
  /**
   * The files a tool call changed (@cawco/core `fileChanges`), each drawn as
   * its diff (DiffView). A call that carries only its patch is parsed by the
   * diff library (diff-library.ts) as its diffs are drawn, so only a drawn
   * diff loads the library.
   */
  import { fileChanges } from "@cawco/core/tool-presentation";
  import DiffView from "./DiffView.svelte";
  import { diffLibrary } from "./diff-library";

  let {
    input,
    toolName,
    patch,
  }: {
    input: Record<string, unknown> | undefined;
    toolName: string | undefined;
    patch?: string;
  } = $props();

  const changes = $derived(fileChanges(input, toolName, patch));
  /** The patch's files, where the call carries the patch alone. */
  const patched = $derived(
    patch !== undefined &&
      changes.length > 0 &&
      changes.every((change) => !(change.oldContent || change.newContent))
      ? (await diffLibrary())
          .parsePatchFiles(patch)
          .flatMap((parsed) => parsed.files)
      : null
  );
</script>

{#if patched}
  {#each patched as fileDiff, i (i)}
    <DiffView {fileDiff} filePath={fileDiff.name} newContent="" oldContent="" />
  {/each}
{:else}
  {#each changes as change, i (i)}
    <DiffView
      filePath={change.path}
      newContent={change.newContent}
      oldContent={change.oldContent}
    />
  {/each}
{/if}
