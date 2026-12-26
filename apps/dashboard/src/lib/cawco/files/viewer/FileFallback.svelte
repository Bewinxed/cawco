<script lang="ts">
  /**
   * A file the viewer cannot draw: the kit's empty block in the viewer's
   * room, saying so, why, and its Download, the one way on; or, where the
   * file itself could not be read (`again`), Try again.
   */
  import { fileCardWords } from "@cawco/core/words/file-viewer";
  import { fileName } from "#lib/components/features/diff-language.js";
  import { Button } from "#lib/components/ui/button/index.js";
  import EmptyState from "#lib/components/ui/empty/empty-state.svelte";
  import { TryAgain } from "#lib/components/ui/try-again/index.js";
  import { IconDownload } from "#lib/icons.js";
  import { reveal } from "#lib/platform/arrives.js";
  import type { ServedFile } from "#lib/platform/hub-file.js";

  let {
    path,
    file,
    why,
    again,
  }: {
    path: string;
    /** Its own bytes. */
    file: ServedFile;
    /** What stopped it, in a sentence. */
    why: string;
    /** Reads the file again, where reading it is what failed. */
    again?: () => void;
  } = $props();
</script>

<div
  class="flex min-h-0 flex-1 flex-col overflow-y-auto fold-room-0 px-inset pt-side-room head-fade-scroller"
  data-slot="file-fallback"
  in:reveal
>
  <EmptyState line={why} scene="files" title={fileCardWords.cantShow}>
    {#snippet more(look)}
      {#if again}
        <TryAgain
          said={why}
          onclick={again}
          primary={look.primary}
          size={look.size}
        />
      {:else}
        <Button
          download={fileName(path)}
          href={file.href}
          icon={IconDownload}
          label={fileCardWords.download}
          primary={look.primary}
          size={look.size}
        />
      {/if}
    {/snippet}
  </EmptyState>
</div>
