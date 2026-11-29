<script lang="ts">
  /**
   * A file the card cannot draw: a calm block in the card's room, the
   * file's mark, the title saying so, the exact reason (the hub's words, or
   * its view's), and its Download, the one way on.
   */
  import { fileCardWords } from "@cawco/core/words/file-viewer";
  import { fileName } from "#lib/components/features/diff-language.js";
  import { Button } from "#lib/components/ui/button/index.js";
  import EmptyState from "#lib/components/ui/empty/empty-state.svelte";
  import { IconDocument, IconDownload } from "#lib/icons.js";
  import type { HubFile } from "#lib/platform/hub-file.js";
  import { reveal } from "#lib/platform/motion/curves.svelte.js";

  let {
    path,
    source,
    why,
  }: {
    path: string;
    source: HubFile;
    /** What stopped it, in a sentence. */
    why: string;
  } = $props();
</script>

<div
  class="flex min-h-0 flex-1 items-center justify-center overflow-y-auto p-space-6 pt-(--side-room) scroll-timeline-transcript-head"
  data-slot="file-fallback"
  in:reveal
>
  <div class="max-w-120">
    <EmptyState
      centre="block"
      icon={IconDocument}
      line={why}
      title={fileCardWords.cantShow}
    >
      {#snippet action()}
        <Button
          download={fileName(path)}
          href={source.href}
          size="sm"
          variant="outline"
          ><IconDownload aria-hidden="true" />{fileCardWords.download}</Button
        >
      {/snippet}
    </EmptyState>
  </div>
</div>
