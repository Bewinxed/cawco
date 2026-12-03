<script lang="ts">
  /**
   * A file the card cannot draw: the kit's empty block in the card's room
   * (its HIG form, at the room's top-start), the title saying so, the exact
   * reason (the hub's words, or its view's), and its Download, the one way
   * on.
   */
  import { fileCardWords } from "@cawco/core/words/file-viewer";
  import { fileName } from "#lib/components/features/diff-language.js";
  import { Button } from "#lib/components/ui/button/index.js";
  import EmptyState from "#lib/components/ui/empty/empty-state.svelte";
  import { IconDownload } from "#lib/icons.js";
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
  class="flex min-h-0 flex-1 flex-col overflow-y-auto px-space-6 pt-(--side-room) scroll-timeline-transcript-head"
  data-slot="file-fallback"
  in:reveal
>
  <EmptyState line={why} scene="files" title={fileCardWords.cantShow}>
    {#snippet more(look)}
      <Button
        download={fileName(path)}
        href={source.href}
        icon={IconDownload}
        label={fileCardWords.download}
        size={look.size}
        variant={look.variant}
      />
    {/snippet}
  </EmptyState>
</div>
