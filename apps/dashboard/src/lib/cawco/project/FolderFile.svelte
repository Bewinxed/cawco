<script lang="ts">
  /**
   * A file of the project's folder on the hub, at its address on the
   * project page (`?file=<path>`, folderFileHref), drawn in the one file
   * view (files/viewer/FileView.svelte) from the folder's bytes
   * (folderRawFile): a Word, Excel or PowerPoint file, a PDF, code,
   * markdown, a picture, a clip, anything. A Caw reply's chips, a report's
   * file chips, Configure's project delegate types and a task's attached
   * files link to it. It opens in the page (The Open Page Rule): the card
   * beside the view on a desk (SideSurface, in the page's Split), its own
   * page with Back under 900px (PageSurface). Either bar names it by the
   * file's name, its path the body's first line (DESIGN.md, The Title Bars
   * Follow Liquid Glass Rule: "a path is never printed in a bar"; "Back and
   * Close are symbols, named by where they go").
   * A path the hub refuses (not in the folder, outside it) says so in the
   * hub's words, in the view; only the hub reads the folder.
   */
  import { fileName } from "#lib/components/features/diff-language.js";
  import FileView from "../files/viewer/FileView.svelte";
  import { folderRawFile } from "../project-tasks";
  import PageSurface from "../side/PageSurface.svelte";
  import SideSurface from "../side/SideSurface.svelte";

  let {
    projectId,
    path,
    onclose,
    page,
  }: {
    projectId: string;
    path: string;
    /** Close on a desk; Back on a phone. */
    onclose: () => void;
    /** Under 900px: the file is its own page, with Back to `backTo` (the view's name, Back's tooltip and accessible name), not a card beside the view. */
    page?: { backTo: string };
  } = $props();

  const file = $derived({
    name: fileName(path),
    source: folderRawFile(projectId, path),
  });
</script>

<!-- The file runs to its surface's top beneath the head floating over it:
     the body pads its top by the head's room (`--side-room`, the side
     card's or the page's); the view below the path fills the rest and
     scrolls within. -->
{#snippet body()}
  <div
    class="flex min-h-0 flex-1 flex-col pt-(--side-room)"
    data-folder-file={path}
  >
    <!-- Its path, which the bar names by the file alone: words to read
         and copy, wrapping where it runs long. -->
    <bdi
      data-slot="page-path"
      class="flex-none px-space-5 pb-space-2 type-meta font-mono liga-none wrap-anywhere text-ink-subtle"
      >{path}</bdi
    >
    <div class="flex min-h-0 flex-1 flex-col">
      {#key file.source.href}
        <FileView {file} />
      {/key}
    </div>
  </div>
{/snippet}

{#if page}
  <!-- Its own page under 900px: Back to the view, the file's name its
       title, its path the body's first line. -->
  <PageSurface
    backTo={page.backTo}
    data-file-page
    label={path}
    {onclose}
    title={fileName(path)}
  >
    {@render body()}
  </PageSurface>
{:else}
  <SideSurface
    of="file"
    label="A file of the project's folder"
    {onclose}
    title={fileName(path)}
  >
    {@render body()}
  </SideSurface>
{/if}
