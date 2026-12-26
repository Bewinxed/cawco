<script lang="ts">
  /**
   * A project file opened as what it is, in the page (The Open Page Rule):
   * the card beside the view on a desk (SideSurface), its own page with Back
   * under 900px (PageSurface). Every kind opens here, drawn by FileBody.
   *
   * The head floats as glass over the card. The file's name is its title, a
   * menu on a desk that says where the file is and who saved it and when.
   * Then, by the head's priority rule (side/head.ts), Review on a Word
   * document (its count the changes and comments open), History and
   * Download. History hangs the copies from its button (FileHistory);
   * Review the document's tracked changes and open comments (ReviewPane), on
   * a phone in a sheet.
   *
   * An older copy opened from History shows in the file's place, to read and
   * not to edit, under a notice that offers it back; so does the notice that
   * two copies were kept when two people changed the file (FileNotice).
   *
   * It reads nothing itself: its parent reads the store the file is in and
   * hands it the bytes of the copy on show (`source`), its copies and the
   * restore, and, where the store can edit it, its Office edits. After an
   * edit or a restore (`version`) the file is read again in place, where the
   * person stood in it.
   */
  import { type FileKind, fileKind } from "@cawco/core/file-kinds";
  import { fileCardWords } from "@cawco/core/words/file-viewer";
  import { fileName } from "#lib/components/features/diff-language.js";
  import { BarGlass, BarItem } from "#lib/components/ui/bar-glass/index.js";
  import * as Drawer from "#lib/components/ui/drawer/index.js";
  import * as DropdownMenu from "#lib/components/ui/dropdown-menu/index.js";
  import * as Popover from "#lib/components/ui/popover/index.js";
  import { wellVariants } from "#lib/components/ui/well/index.js";
  import {
    IconChevronDown,
    IconDownload,
    IconHistory,
    IconPen,
  } from "#lib/icons.js";
  import { frameSize } from "#lib/platform/frame-observer.js";
  import { formatDistanceToNow } from "#lib/utils/time.js";
  import { HEAD_PRIORITY, type HeadItem } from "../../side/head";
  import PageSurface from "../../side/PageSurface.svelte";
  import SideSurface from "../../side/SideSurface.svelte";
  import FileBody from "./FileBody.svelte";
  import FileHistory from "./FileHistory.svelte";
  import FileNotice from "./FileNotice.svelte";
  import type {
    DocReview,
    FileClash,
    FileCopies,
    FilePlace,
    FileSource,
    OnOfficeEdit,
    ReadOfficeText,
    SendEdit,
  } from "./file-viewer";
  import ReviewPane from "./ReviewPane.svelte";

  let {
    path,
    source,
    copies,
    older = null,
    onolder,
    onrestore,
    onEdit,
    readText,
    clash,
    onclose,
    page,
    version = 0,
    place = $bindable({}),
    historyOpen = $bindable(false),
    reviewOpen = $bindable(false),
  }: {
    /** Its path in its store. */
    path: string;
    /** Where the bytes of the copy on show are. */
    source: FileSource;
    copies: FileCopies;
    /** The older copy on show, by its commit; null: the file as it stands. */
    older?: string | null;
    /** Opens an older copy to read; null, the file as it stands. */
    onolder: (sha: string | null) => void;
    /** Brings copy `sha` back as the file's newest. */
    onrestore: (sha: string) => Promise<void>;
    /** Edits a Word, Excel or PowerPoint file through its store; none, and it only reads. */
    onEdit?: OnOfficeEdit;
    /** The words an edit can change, as its store reads them. */
    readText?: ReadOfficeText;
    /** Two copies of it kept side by side. */
    clash?: FileClash;
    /** Close on a desk; Back on a phone. */
    onclose: () => void;
    /** Under 900px: its own page, with Back to `backTo` (the view's name). */
    page?: { backTo: string };
    /** Changes when the file was written again: it is read again. */
    version?: number;
    /** Where the person stands in the file. */
    place?: FilePlace;
    /** History stands open. */
    historyOpen?: boolean;
    /** A Word document's review stands open. */
    reviewOpen?: boolean;
  } = $props();

  const uid = $props.id();
  const name = $derived(fileName(path));
  const kind: FileKind = $derived(fileKind(path));
  const latest = $derived(
    copies.state === "read" ? copies.copies[0] : undefined
  );
  const olderCopy = $derived(
    older !== null && copies.state === "read"
      ? copies.copies.find((one) => one.sha === older)
      : undefined
  );
  const count = $derived(copies.state === "read" ? copies.copies.length : 0);
  /** Who saved the file as it stands, and when, or that it is in no copy yet: in the title's menu. */
  const saved = $derived.by(() => {
    if (copies.state !== "read") {
      return;
    }
    const { stands } = copies;
    switch (stands.kind) {
      case "unsaved":
        return fileCardWords.changed(formatDistanceToNow(new Date(stands.at)));
      case "saved":
        return (
          latest &&
          fileCardWords.saved(
            formatDistanceToNow(new Date(latest.at)),
            latest.by
          )
        );
      case "gone":
        return;
      default:
        return stands satisfies never;
    }
  });

  /** What a Word document holds to review, as it was last read; null for any other file. */
  let review = $state.raw<DocReview | null>(null);
  /** The edits the review pane sends, made on the document as it was last read. */
  let sends = $state.raw<SendEdit | undefined>();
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
              n: reviewCount,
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
  const pathId = `${uid}-path`;
  /** The file stands a step below the surface, as a page does; a sheet draws its grid on the surface itself. */
  const recessed = $derived(kind !== "sheet");
  /** The notice's height, px, while one stands. */
  let noticed = $state(0);
  const measured = frameSize(
    (node: HTMLElement) => node.offsetHeight,
    (next) => {
      noticed = next;
    }
  );
</script>

<!-- The title: the file's name with its menu chevron; its menu hung from it: where the file is, and who saved it and when. -->
{#snippet fileTitle()}
  <BarGlass form="title">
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
              class="size-icon-16 flex-none text-tx-2"
            />
          </BarItem>
        {/snippet}
      </DropdownMenu.Trigger>
      <DropdownMenu.Content align="start" aria-label={name} width="wide">
        <DropdownMenu.Label data-slot="menu-path" kind="line"
          ><bdi class="type-code">{path}</bdi></DropdownMenu.Label
        >
        {#if saved}
          <DropdownMenu.Label data-slot="menu-saved" kind="line"
            ><span class="num">{saved}</span></DropdownMenu.Label
          >
        {/if}
        <DropdownMenu.Separator />
        {@render historyMenu()}
      </DropdownMenu.Content>
    </DropdownMenu.Root>
  </BarGlass>
{/snippet}

<!-- Review: its count the changes and comments still open. -->
{#snippet reviewButton(props: Record<string, unknown>)}
  <BarItem
    count={reviewCount}
    data-slot="review"
    expanded={reviewOpen}
    icon={IconPen}
    label={fileCardWords.review}
    onclick={page
      ? () => {
          reviewOpen = !reviewOpen;
        }
      : undefined}
    {props}
    tipOff={reviewOpen}
  />
{/snippet}

{#snippet reviewBar()}
  {#if review}
    {const held = $derived(review)}
    <Popover.Root bind:open={reviewOpen}>
      <Popover.Trigger>
        {#snippet child({ props })}
          {@render reviewButton(props)}
        {/snippet}
      </Popover.Trigger>
      <Popover.Content
        align="end"
        aria-label={fileCardWords.review}
        height="available"
        pad="none"
        width="widest"
      >
        <div class="flex max-h-160 min-h-0 flex-col">
          <ReviewPane onEdit={sends} review={held} bind:tab={reviewTab} />
        </div>
      </Popover.Content>
    </Popover.Root>
  {/if}
{/snippet}

{#snippet reviewMenu()}
  <DropdownMenu.Item
    onSelect={() => {
      reviewOpen = true;
    }}
  >
    <IconPen /><span>{fileCardWords.review}</span>{#if reviewCount > 0}<span
        class="ms-auto num text-tx-2"
        data-slot="count">{reviewCount}</span
      >{/if}
  </DropdownMenu.Item>
{/snippet}

<!-- History: the copies in a card hung from its button. -->
{#snippet historyBar()}
  <Popover.Root bind:open={historyOpen}>
    <Popover.Trigger>
      {#snippet child({ props })}
        <BarItem
          count={count > 1 ? count : undefined}
          data-slot="history"
          expanded={historyOpen}
          icon={IconHistory}
          label={fileCardWords.history}
          {props}
          tipOff={historyOpen}
        />
      {/snippet}
    </Popover.Trigger>
    <Popover.Content
      align="end"
      aria-label={fileCardWords.copies}
      height="available"
      overflow="scroll"
      width="widest"
    >
      <div class="max-h-120" data-slot="file-copies">
        <FileHistory
          {copies}
          onopen={(sha) => {
            historyOpen = false;
            onolder(sha);
          }}
          {onrestore}
          {path}
          shown={older}
        />
      </div>
    </Popover.Content>
  </Popover.Root>
{/snippet}

{#snippet historyMenu()}
  <DropdownMenu.Item
    onSelect={() => {
      historyOpen = true;
    }}
  >
    <IconHistory /><span>{fileCardWords.history}</span>
  </DropdownMenu.Item>
{/snippet}

{#snippet downloadBar()}
  <BarItem
    data-slot="download"
    href={source.file.href}
    icon={IconDownload}
    label={fileCardWords.download}
    props={{ download: name }}
  />
{/snippet}

{#snippet downloadMenu()}
  <DropdownMenu.Item>
    {#snippet child({ props })}
      <a {...props} download={name} href={source.file.href}
        ><IconDownload /><span>{fileCardWords.download}</span></a
      >
    {/snippet}
  </DropdownMenu.Item>
{/snippet}

<!-- The file runs to the surface's top under the head, drawn by its own
     view; a notice about the copy on show floats under the head over it, and
     the file's room at its top grows by it, so its first line clears both. -->
{#snippet body()}
  <div
    style:--head-room="var(--side-room)"
    class={[
      // A page has no well of its own (SideSurface `recessed`): the file is one.
      page &&
        recessed &&
        wellVariants({ flush: true, class: "rounded-none shadow-none" }),
      "relative flex min-h-0 flex-1 flex-col",
    ]}
    data-file-viewer={kind}
    data-folder-file={path}
  >
    {#if older !== null}
      <div class="absolute inset-x-items top-side-room z-1" {@attach measured}>
        <FileNotice
          acts={[
            {
              label: fileCardWords.restore,
              run: () => onrestore(older),
            },
            {
              label: fileCardWords.backToCurrent,
              run: () => onolder(null),
            },
          ]}
          kind="older"
          says={olderCopy
            ? fileCardWords.olderSaid(
                formatDistanceToNow(new Date(olderCopy.at)),
                olderCopy.by
              )
            : ""}
          title={fileCardWords.olderTitle}
        />
      </div>
    {:else if clash}
      <div class="absolute inset-x-items top-side-room z-1" {@attach measured}>
        <FileNotice
          acts={[
            { label: fileCardWords.keepBoth, run: clash.onkeep },
            { label: fileCardWords.restoreCopy, run: clash.onrestore },
          ]}
          kind="kept-both"
          path={clash.copy}
          says={fileCardWords.clashBody(clash.by)}
          title={fileCardWords.clashTitle}
        />
      </div>
    {/if}
    <div
      style:--notice-height="{noticed}px"
      class={[
        "flex min-h-0 flex-1 flex-col",
        (older !== null || clash) && "side-room-noticed",
      ]}
    >
      <FileBody
        {kind}
        onEdit={older === null ? onEdit : undefined}
        onedits={(next) => {
          sends = next;
        }}
        onreview={(next) => {
          review = next;
        }}
        {path}
        {readText}
        {source}
        {version}
        bind:place
      />
    </div>
  </div>
{/snippet}

{#if page}
  <PageSurface
    data-glass-coated
    backTo={page.backTo}
    data-file-page
    label={fileCardWords.label}
    {onclose}
    {recessed}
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
    {const held = $derived(review)}
    <!-- Under 900px the review rises in the house's sheet. -->
    <Drawer.Root bind:open={reviewOpen}>
      <Drawer.Content
        data-review-sheet
        height="cap"
        pad="none"
        title={fileCardWords.review}
      >
        <div class="flex min-h-0 flex-1 flex-col pt-sheet-room">
          <ReviewPane onEdit={sends} review={held} bind:tab={reviewTab} />
        </div>
      </Drawer.Content>
    </Drawer.Root>
  {/if}
{:else}
  <SideSurface
    {items}
    label={fileCardWords.label}
    of="file"
    {onclose}
    {recessed}
    subtitle={path}
    subtitleId={pathId}
    title={name}
    titleControl={fileTitle}
  >
    {@render body()}
  </SideSurface>
{/if}
