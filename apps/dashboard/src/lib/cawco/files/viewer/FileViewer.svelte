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
   * The head floats as glass over the card (Liquid Glass): the file's name
   * its title and who saved it and when (the newest copy) its subtitle
   * under it (HIG: `navigationTitle` and `navigationSubtitle`), its path the
   * title's tooltip and description; then, by the head's priority rule
   * (head.ts), Review on a Word document (its count the changes and
   * comments open), History (its count the file's copies) and Download in
   * the trailing glass, Close in a glass of its own. What it holds starts
   * right under the head. Only what was asked for stands between: the
   * copies while History is open, the path at their head (FileHistory),
   * and, where two copies of it were kept, the banner that offers which
   * goes on (FileClash).
   *
   * Review hangs a card from its button down the file card's edge, one
   * shape with the glass (CommentsCard), the document's tracked changes
   * and open comments in it under the kit's segmented tabs (ReviewPane);
   * on its own page under 900px the same pane rises in a sheet.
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
  import * as Drawer from "#lib/components/ui/drawer/index.js";
  import * as DropdownMenu from "#lib/components/ui/dropdown-menu/index.js";
  import {
    IconDownload,
    IconHistory,
    IconPen,
    IconPenLinear,
  } from "#lib/icons.js";
  import type { HubFile } from "#lib/platform/hub-file.js";
  import { reveal, revealOut } from "#lib/platform/motion/curves.svelte.js";
  import { formatDistanceToNow } from "#lib/utils/time.js";
  import CommentsCard from "../../preview/CommentsCard.svelte";
  import { HEAD_PRIORITY, type HeadItem } from "../../side/head";
  import PageSurface from "../../side/PageSurface.svelte";
  import SideSurface from "../../side/SideSurface.svelte";
  import FileBody from "./FileBody.svelte";
  import FileClashBanner from "./FileClash.svelte";
  import FileHistory from "./FileHistory.svelte";
  import type {
    DocReview,
    FileClash,
    FileCopies,
    FilePlace,
    OnOfficeEdit,
    ReadSlideText,
    ReadText,
  } from "./file-viewer";
  import ReviewPane from "./ReviewPane.svelte";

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
    reviewOpen = $bindable(false),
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
    /** A Word document's review pane stands open. */
    reviewOpen?: boolean;
  } = $props();

  const name = $derived(fileName(path));
  /** Where the person stands in the file, kept while it is read again. */
  let place = $state<FilePlace>({});
  const kind: FileKind = $derived(fileKind(path));
  const latest = $derived(
    copies.state === "read" ? copies.copies[0] : undefined
  );
  const count = $derived(copies.state === "read" ? copies.copies.length : 0);
  /** Who saved the copy on show, and when: the title's subtitle. */
  const caption = $derived(
    latest
      ? fileCardWords.saved(formatDistanceToNow(new Date(latest.at)), latest.by)
      : undefined
  );

  /** What a Word document holds to review, as it was last read; null for any other file. */
  let review = $state<DocReview | null>(null);
  const reviewCount = $derived(
    review ? review.changes.length + review.comments.length : 0
  );
  /** The list the review pane shows: Changes, unless there are none and there are comments. */
  let reviewTab = $state("changes");
  $effect(() => {
    if (review && review.changes.length === 0 && review.comments.length > 0) {
      reviewTab = "comments";
    }
  });
  /** The card the review hangs in, to reach its foot. */
  let card = $state<HTMLElement>();

  const items = $derived<HeadItem[]>([
    ...(review
      ? [
          {
            key: "review",
            priority: HEAD_PRIORITY.comments,
            bar: reviewBar,
            menu: reviewMenu,
            count: {
              glyph: IconPen,
              n: reviewOpen ? 0 : reviewCount,
              of: fileCardWords.review,
            },
          },
        ]
      : []),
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

<!-- Review: its count the changes and comments still open, only above 0
     and only while the pane is shut; on a desk the pane hangs from it. -->
{#snippet reviewButton(props: Record<string, unknown>)}
  <BarItem
    count={reviewOpen ? undefined : reviewCount || undefined}
    data-slot="review"
    expanded={reviewOpen}
    icon={IconPenLinear}
    label={fileCardWords.review}
    onclick={page
      ? () => {
          reviewOpen = !reviewOpen;
        }
      : undefined}
    open={reviewOpen}
    {props}
  />
{/snippet}

{#snippet reviewBar()}
  {#if review}
    {@const held = review}
    <CommentsCard
      label={fileCardWords.review}
      onOpenChange={(next) => {
        reviewOpen = next;
      }}
      open={reviewOpen}
      panel={card}
    >
      {#snippet trigger(props)}
        {@render reviewButton(props)}
      {/snippet}
      <ReviewPane {onEdit} review={held} bind:tab={reviewTab} />
    </CommentsCard>
  {/if}
{/snippet}

{#snippet reviewMenu()}
  <DropdownMenu.Item
    onSelect={() => {
      reviewOpen = !reviewOpen;
    }}
  >
    <IconPen /><span>{fileCardWords.review}</span>{#if reviewCount > 0}<span
        class="ms-auto num text-tx-2"
        data-slot="count">{reviewCount}</span
      >{/if}
  </DropdownMenu.Item>
{/snippet}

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
     the page's), drawn by its own view, which scrolls itself; only what was
     asked for (History) or what waits on a pick (two copies kept) stands
     between. -->
{#snippet body()}
  <div
    class="flex min-h-0 flex-1 flex-col pt-(--side-room)"
    data-file-viewer={kind}
    data-folder-file={path}
  >
    {#if historyOpen || clash}
      <div
        class="flex flex-none flex-col gap-space-3 px-space-4 pt-space-1 pb-space-3"
        data-slot="file-asked"
      >
        {#if historyOpen}
          <div in:reveal out:revealOut>
            <FileHistory {copies} {onrestore} {path} />
          </div>
        {/if}
        {#if clash}
          <FileClashBanner {clash} />
        {/if}
      </div>
    {/if}
    <FileBody
      bind:place
      {kind}
      {onEdit}
      onreview={(next) => {
        review = next;
      }}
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
    {caption}
    data-file-page
    label={fileCardWords.label}
    {onclose}
    title={name}
  >
    {#snippet actions()}
      <BarGlass form="group">
        {#if review}
          {@render reviewButton({})}
        {/if}
        {@render historyBar()}
        {@render downloadBar()}
      </BarGlass>
    {/snippet}
    {@render body()}
  </PageSurface>
  {#if review}
    {@const held = review}
    <!-- Under 900px the review rises in the house's sheet. -->
    <Drawer.Root bind:open={reviewOpen} shouldScaleBackground={false}>
      <Drawer.Content
        data-review-sheet
        height="cap"
        title={fileCardWords.review}
      >
        <div class="flex min-h-0 flex-auto flex-col pt-(--sheet-room)">
          <ReviewPane {onEdit} review={held} bind:tab={reviewTab} />
        </div>
      </Drawer.Content>
    </Drawer.Root>
  {/if}
{:else}
  <SideSurface
    bind:section={card}
    {caption}
    {items}
    label={fileCardWords.label}
    of="file"
    {onclose}
    subtitle={path}
    subtitleId="file-path-{projectId}"
    title={name}
  >
    {@render body()}
  </SideSurface>
{/if}
