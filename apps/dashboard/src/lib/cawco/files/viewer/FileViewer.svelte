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
   * The head floats as glass over the card (Liquid Glass; DESIGN.md, The
   * Title Bars Follow Liquid Glass Rule): one row, no bar behind it. The
   * file's name is its title, a menu on a desk (a document window's title
   * menu) that says where the file is and who saved it and when, with
   * History under them; its path is the title's tooltip and description.
   * Then, by the head's priority rule (head.ts), Review on a Word document
   * (its count the changes and comments open), History (its count the
   * file's copies) and Download in the trailing glass, Close in a glass of
   * its own. History hangs the copies from its glass, the path and the
   * newest save at their head (FileHistory). What the file holds runs to
   * the card's top under the head, its scroller clearing the head's room;
   * where two copies of it were kept, the notice that offers which goes on
   * floats under the head over it (FileClash).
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
  import {
    BarCard,
    BarGlass,
    BarItem,
    BarMenu,
  } from "#lib/components/ui/bar-glass/index.js";
  import * as Drawer from "#lib/components/ui/drawer/index.js";
  import * as DropdownMenu from "#lib/components/ui/dropdown-menu/index.js";
  import * as Popover from "#lib/components/ui/popover/index.js";
  import {
    IconChevronDown,
    IconDownload,
    IconHistory,
    IconPen,
    IconPenLinear,
  } from "#lib/icons.js";
  import type { HubFile } from "#lib/platform/hub-file.js";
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
  /** Who saved the copy on show, and when: in the title's menu. */
  const saved = $derived(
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
  const pathId = $derived(`file-path-${projectId}`);
</script>

<!-- The title: the file's name with its menu chevron, plain text at rest
     (BarGlass `form="title"`), its menu hung from it: where the file is
     and who saved it and when, then History. -->
{#snippet fileTitle()}
  <BarGlass flare="end" form="title">
    <DropdownMenu.Root>
      <DropdownMenu.Trigger>
        {#snippet child({ props })}
          <BarItem
            aria-describedby={pathId}
            data-slot="file-title"
            form="title"
            label={name}
            {props}
            tip={path}
          >
            <span
              class="min-w-0 overflow-clip text-ellipsis whitespace-nowrap text-tx type-title"
              data-slot="name-lead">{name}</span
            >
            <IconChevronDown
              aria-hidden="true"
              class="size-icon-sm flex-none text-tx-2"
            />
          </BarItem>
        {/snippet}
      </DropdownMenu.Trigger>
      <BarMenu label={name} width="titles">
        <DropdownMenu.Label data-slot="menu-path" kind="line"
          ><bdi class="font-mono liga-none">{path}</bdi></DropdownMenu.Label
        >
        {#if saved}
          <DropdownMenu.Label data-slot="menu-saved" kind="line"
            ><span class="num">{saved}</span></DropdownMenu.Label
          >
        {/if}
        <DropdownMenu.Separator />
        {@render historyMenu()}
      </BarMenu>
    </DropdownMenu.Root>
  </BarGlass>
{/snippet}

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

<!-- History: the copies in a card hung from its glass, one shape with it
     (BarCard), the path and the newest save at their head. -->
{#snippet historyBar()}
  <Popover.Root bind:open={historyOpen}>
    <Popover.Trigger>
      {#snippet child({ props })}
        <BarItem
          {count}
          data-slot="history"
          icon={IconHistory}
          label={fileCardWords.history}
          open={historyOpen}
          {props}
          tipOff={historyOpen}
        />
      {/snippet}
    </Popover.Trigger>
    <BarCard bare label={fileCardWords.copies}>
      <div
        class="flex max-h-120 w-sm max-w-full min-h-0 flex-col overflow-y-auto overscroll-contain p-space-3"
        data-slot="file-asked"
      >
        <FileHistory {copies} {onrestore} {path} />
      </div>
    </BarCard>
  </Popover.Root>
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

<!-- The file runs to the card's top under the head, drawn by its own view,
     whose scroller clears the head's room (`--side-room`, the card's or the
     page's); two copies kept wait on a pick in a notice floating under the
     head over it. -->
{#snippet body()}
  <div
    class="relative flex min-h-0 flex-1 flex-col"
    data-file-viewer={kind}
    data-folder-file={path}
  >
    {#if clash}
      <div class="absolute inset-x-space-3 top-(--side-room) z-1">
        <FileClashBanner {clash} />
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
    {items}
    label={fileCardWords.label}
    of="file"
    {onclose}
    recessed={kind !== "sheet"}
    subtitle={path}
    subtitleId={pathId}
    title={name}
    titleControl={fileTitle}
  >
    {@render body()}
  </SideSurface>
{/if}
