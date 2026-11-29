<script lang="ts">
  /**
   * A project file opened as what it is (core file-kinds.ts), in the page
   * (The Open Page Rule): the floating card beside the view on a desk
   * (SideSurface, Expand and Close in its head), its own page with Back
   * under 900px (PageSurface). Every kind opens here, drawn by its own
   * view (FileBody): Word, Excel and PowerPoint files, PDFs, pictures,
   * video and sound, markdown, code, and a calm card with the reason and a
   * Download for anything that cannot be drawn.
   *
   * The head floats as glass over the card (DESIGN.md, The Title Bars
   * Follow Liquid Glass Rule): the file's name its title, then History
   * (its count the file's copies) and Download in the trailing glass, by
   * the head's priority rule (head.ts), Close in a glass of its own. Facts
   * about the file are content, never a second line in the bar: under the
   * head's room stand its path, who saved it and when (the newest copy),
   * the copies themselves while History is open (FileHistory), and, where
   * two copies of it were kept, the banner that offers which goes on
   * (FileClash).
   *
   * It reads nothing itself: its parent reads the store the file is in (a
   * project folder's, FolderFile) and hands it the file's bytes (`source`),
   * its words (`readText`), its copies and the restore, and, where the
   * store can edit it (`onEdit`), its Office edits: a workbook's cells, a
   * document's changes and comments, a deck's lines. Without one the file
   * only reads. After an edit or a restore (`version`) the file is read
   * again in place, where the person stood in it.
   */
  import type { FileKind } from "@cawco/core/file-kinds";
  import { fileKind } from "@cawco/core/file-kinds";
  import { fileCardWords } from "@cawco/core/words/file-viewer";
  import { fileName } from "#lib/components/features/diff-language.js";
  import { BarGlass, BarItem } from "#lib/components/ui/bar-glass/index.js";
  import * as DropdownMenu from "#lib/components/ui/dropdown-menu/index.js";
  import { IconDownload, IconHistory } from "#lib/icons.js";
  import type { HubFile } from "#lib/platform/hub-file.js";
  import { reveal, revealOut } from "#lib/platform/motion/curves.svelte.js";
  import { formatDistanceToNow } from "#lib/utils/time.js";
  import { HEAD_PRIORITY, type HeadItem } from "../../side/head";
  import PageSurface from "../../side/PageSurface.svelte";
  import SideSurface from "../../side/SideSurface.svelte";
  import FileBody from "./FileBody.svelte";
  import FileClashBanner from "./FileClash.svelte";
  import FileHistory from "./FileHistory.svelte";
  import type {
    FileClash,
    FileCopies,
    FilePlace,
    OnOfficeEdit,
    ReadSlideText,
    ReadText,
  } from "./file-viewer";

  let {
    path,
    source,
    readText,
    projectId,
    copies,
    onrestore,
    onEdit,
    readSlideText,
    clash,
    onclose,
    page,
    version = 0,
    historyOpen = $bindable(false),
  }: {
    /** Its path in its store. */
    path: string;
    /** Where its bytes are served. */
    source: HubFile;
    /** Its words, for a file read as text. */
    readText: ReadText;
    /** The project it is in, for the media player's reads. */
    projectId: string;
    copies: FileCopies;
    /** Brings copy `sha` back as the file's newest. */
    onrestore: (sha: string) => Promise<void>;
    /** Edits a Word, Excel or PowerPoint file through its store; none, and it only reads. */
    onEdit?: OnOfficeEdit;
    /** A deck's editable lines, as its store reads them, for Edit text. */
    readSlideText?: ReadSlideText;
    /** Two copies of it kept side by side. */
    clash?: FileClash;
    /** Close on a desk; Back on a phone. */
    onclose: () => void;
    /** Under 900px: its own page, with Back to `backTo` (the view's name). */
    page?: { backTo: string };
    /** Changes when the file was written again (an edit saved, a copy restored): it is read again. */
    version?: number;
    /** History stands open. */
    historyOpen?: boolean;
  } = $props();

  const name = $derived(fileName(path));
  /** Where the person stands in the file, kept while it is read again. */
  let place = $state<FilePlace>({});
  const kind: FileKind = $derived(fileKind(path));
  const latest = $derived(
    copies.state === "read" ? copies.copies[0] : undefined
  );
  const count = $derived(copies.state === "read" ? copies.copies.length : 0);

  const items = $derived<HeadItem[]>([
    {
      key: "history",
      priority: HEAD_PRIORITY.history,
      bar: historyBar,
      menu: historyMenu,
    },
    {
      key: "download",
      priority: HEAD_PRIORITY.download,
      bar: downloadBar,
      menu: downloadMenu,
    },
  ]);

  const toggleHistory = () => {
    historyOpen = !historyOpen;
  };
</script>

{#snippet historyBar()}
  <BarItem
    {count}
    data-slot="history"
    expanded={historyOpen}
    icon={IconHistory}
    label={fileCardWords.history}
    onclick={toggleHistory}
    open={historyOpen}
  />
{/snippet}

{#snippet historyMenu()}
  <DropdownMenu.Item onSelect={toggleHistory}>
    <IconHistory /><span>{fileCardWords.history}</span>
  </DropdownMenu.Item>
{/snippet}

{#snippet downloadBar()}
  <BarItem
    data-slot="download"
    href={source.href}
    icon={IconDownload}
    label={fileCardWords.download}
    props={{ download: name }}
  />
{/snippet}

{#snippet downloadMenu()}
  <DropdownMenu.Item>
    {#snippet child({ props })}
      <a
        {...props}
        class={[props.class, "mark-line"]}
        download={name}
        href={source.href}
        ><IconDownload /><span>{fileCardWords.download}</span></a
      >
    {/snippet}
  </DropdownMenu.Item>
{/snippet}

<!-- The file stands under the head's room (`--side-room`, the card's or
     the page's): its facts first, then what it is, drawn by its own view,
     which scrolls itself. -->
{#snippet body()}
  <div
    class="flex min-h-0 flex-1 flex-col pt-(--side-room)"
    data-file-viewer={kind}
    data-folder-file={path}
  >
    <div
      class="flex flex-none flex-col gap-space-3 px-space-5 pt-space-1 pb-space-3"
      data-slot="file-facts"
    >
      <div class="flex min-w-0 flex-col gap-space-1">
        <!-- Its path, which the bar names by the file alone: words to read
             and copy, wrapping where it runs long. -->
        <bdi
          class="type-meta font-mono liga-none wrap-anywhere text-ink-subtle"
          data-slot="page-path">{path}</bdi
        >
        {#if latest}
          <p
            class="m-0 type-meta num text-ink-muted"
            data-slot="provenance"
            title={new Date(latest.at).toLocaleString()}
          >
            {fileCardWords.saved(
              formatDistanceToNow(new Date(latest.at)),
              latest.by
            )}
          </p>
        {/if}
      </div>
      {#if historyOpen}
        <div in:reveal out:revealOut>
          <FileHistory {copies} {onrestore} />
        </div>
      {/if}
      {#if clash}
        <FileClashBanner {clash} />
      {/if}
    </div>
    <FileBody
      bind:place
      {kind}
      {onEdit}
      {path}
      {projectId}
      {readSlideText}
      {readText}
      {source}
      {version}
    />
  </div>
{/snippet}

{#if page}
  <PageSurface
    backTo={page.backTo}
    data-file-page
    label={fileCardWords.label}
    {onclose}
    title={name}
  >
    {#snippet actions()}
      <BarGlass form="group">
        {@render historyBar()}
        {@render downloadBar()}
      </BarGlass>
    {/snippet}
    {@render body()}
  </PageSurface>
{:else}
  <SideSurface
    {items}
    label={fileCardWords.label}
    of="file"
    {onclose}
    title={name}
  >
    {@render body()}
  </SideSurface>
{/if}
