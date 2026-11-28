<script lang="ts">
  /**
   * THE ONE FILE VIEW (tsk-587 R1): any file, wherever it opens (a project's
   * folder, FolderFile; a conversation's attachments, the Lightbox; a task's
   * results, TaskOutput; a preview's frame, where core file-viewer.ts serves
   * it alone through file.ts), drawn as what it is (core file-kinds.ts):
   *
   * - Word, Excel, PowerPoint: Silurus (OfficeDocument, OfficeSheet with
   *   CawCo's formula bar over a workbook's calculated copy, OfficeDeck with
   *   its speaker notes); a file Silurus refuses is its download card with
   *   the reason;
   * - a PDF: PDF.js (PdfPages);
   * - code and plain text: @pierre/diffs in the house's code colours
   *   (CodeFile);
   * - markdown: the app's markdown, its source one press away;
   * - a picture, a clip, a sound: itself, the clip and the sound in CawCo's
   *   one player (MediaPlayer);
   * - anything else: its download card.
   *
   * Its head says what the file is (its kind, size and pages, sheets,
   * slides or lines), and holds Open in new tab and Download (story 20);
   * `named` puts the file's name first, where no bar above names it. The
   * view fills the room its surface gives it and scrolls within; each
   * reader fits its pages to that room's width, on a desk and a phone.
   */
  import { humanSize } from "@cawco/core/attachments";
  import { fileKindWord, fileTypeOf } from "@cawco/core/file-kinds";
  import { SPOT_ATTR } from "@cawco/core/file-spot-marks";
  import { fileViewerWords as words } from "@cawco/core/words/file-viewer";
  import Markdown from "#lib/cawco/Markdown.svelte";
  import { Button } from "#lib/components/ui/button/index.js";
  import {
    TabItem,
    Tabs,
    TabsList,
  } from "#lib/components/ui/fluid-tabs/index.js";
  import { Skeleton } from "#lib/components/ui/skeleton/index.js";
  import { IconArrowUpRight, IconDownload } from "#lib/icons.js";
  import { reveal, revealOut } from "#lib/platform/motion/curves.svelte.js";
  import { track } from "#lib/platform/track.js";
  import MediaPlayer from "../../tasks/MediaPlayer.svelte";
  import CodeFile from "./CodeFile.svelte";
  import DownloadCard from "./DownloadCard.svelte";
  import OfficeDeck from "./OfficeDeck.svelte";
  import OfficeDocument from "./OfficeDocument.svelte";
  import OfficeSheet from "./OfficeSheet.svelte";
  import PdfPages from "./PdfPages.svelte";
  import {
    bytesOf,
    calculatedBytesOf,
    textOf,
    type ViewedFile,
  } from "./viewed-file";

  let {
    file,
    named = false,
    onready,
  }: {
    file: ViewedFile;
    /** The head names the file: nothing above the view does. */
    named?: boolean;
    /** Every spot a mark can stand on stands (a PDF's pages laid out), or the file could not be read. */
    onready?: () => void;
  } = $props();

  const type = $derived(fileTypeOf(file.name, file.type));
  const kind = $derived(type.kind);
  const href = $derived(file.source.href);
  const size = $derived(file.size ?? null);

  /** What the file's reader said of it once read: its count ("12 pages"), or why it refused it. */
  let read = $state<{ count: string } | { why: string } | null>(null);
  /** A markdown file shows its source. */
  let source = $state(false);

  $effect(() => {
    // A new file is read fresh.
    track(href);
    read = null;
    source = false;
  });

  /** The reader said its count, or why it refused the file. */
  function heard(said: { count: string } | { why: string }): void {
    read = said;
    onready?.();
  }

  /** The bytes an Office reader draws, read once per file: a workbook's calculated copy, a document's or a deck's own. */
  function officeBytes(): ReturnType<typeof calculatedBytesOf> | null {
    if (kind === "sheet") {
      return calculatedBytesOf(file);
    }
    if (kind === "document" || kind === "deck") {
      return bytesOf(file).then((bytes) => ({
        bytes,
        uncalculated: new Set<string>(),
      }));
    }
    return null;
  }
  const office = $derived(officeBytes());
  /** The words code and markdown draw, read once per file. */
  const text = $derived(
    kind === "code" || kind === "markdown" ? textOf(file) : null
  );

  $effect(() => {
    // Code says its lines once its words are read; its lines, and a
    // markdown file's words, are then the spots a mark stands on.
    const reading = text;
    if (!reading) {
      return;
    }
    let gone = false;
    reading.then(
      (read_) => {
        if (gone) {
          return;
        }
        if (kind === "code") {
          read = { count: words.lines(read_.text.split("\n").length) };
        }
        onready?.();
      },
      () => {
        if (!gone) {
          onready?.();
        }
      }
    );
    return () => {
      gone = true;
    };
  });

  $effect(() => {
    // An Office file whose bytes never came has no spot but the page.
    let gone = false;
    office?.catch(() => {
      if (!gone) {
        onready?.();
      }
    });
    return () => {
      gone = true;
    };
  });

  /** What the head says of the file: its kind, its size, its count once read. */
  const facts = $derived(
    [
      fileKindWord(file.name, file.type),
      size === null ? null : humanSize(size),
      read && "count" in read ? read.count : null,
    ].filter((fact): fact is string => fact !== null)
  );

  /** Whether the view itself scrolls: a reader that owns its scrolling (Silurus's) fills it instead. */
  const scrolls = $derived(
    !(kind === "document" || kind === "sheet" || kind === "deck") ||
      (read !== null && "why" in read)
  );

  $effect(() => {
    // A file with nothing to lay out has every spot it will have at once.
    if (
      kind === "image" ||
      kind === "video" ||
      kind === "audio" ||
      kind === "other"
    ) {
      onready?.();
    }
  });
</script>

<section
  class="flex size-full min-h-0 flex-col bg-surface-recess"
  data-file-view={kind}
>
  <header
    class="flex min-h-c-btn-h-sm flex-none flex-wrap items-center gap-x-space-3 gap-y-space-1 border-b border-border-hairline bg-surface-page px-space-3 py-space-1"
    data-file-head
  >
    {#if named}
      <h1 class="m-0 min-w-0 type-row wrap-anywhere text-ink-strong">
        {file.name}
      </h1>
    {/if}
    <p
      class="m-0 flex min-w-0 flex-wrap gap-x-space-2 type-meta text-ink-muted tabular-nums"
    >
      {#each facts as fact (fact)}
        <span>{fact}</span>
      {/each}
    </p>
    <div class="ms-auto flex flex-none items-center gap-space-1">
      {#if kind === "markdown"}
        <Tabs
          onValueChange={(next) => {
            source = next === "source";
          }}
          size="compact"
          value={source ? "source" : "formatted"}
        >
          <TabsList aria-label={file.name}>
            <TabItem label={words.formatted} value="formatted" />
            <TabItem label={words.source} value="source" />
          </TabsList>
        </Tabs>
      {/if}
      <Button
        aria-label={words.openInTab}
        {href}
        rel="noopener"
        size="icon-sm"
        target="_blank"
        title={words.openInTab}
        variant="ghost"
      >
        <IconArrowUpRight />
      </Button>
      <Button download={file.name} {href} size="sm" variant="ghost">
        <IconDownload data-icon="inline-start" />
        {words.download}
      </Button>
    </div>
  </header>

  <div
    class="relative min-h-0 flex-1 data-scrolls:overflow-y-auto data-scrolls:overscroll-contain"
    data-file-scroll
    data-scrolls={scrolls || undefined}
  >
    {#if read && "why" in read}
      <DownloadCard
        {href}
        kind={type.word}
        name={file.name}
        {size}
        why={read.why}
      />
    {:else if office}
      {#await office}
        {@render opening()}
      {:then { bytes, uncalculated }}
        {#key bytes}
          {#if kind === "document"}
            <OfficeDocument
              {bytes}
              onread={(said) =>
                heard(
                  "why" in said
                    ? { why: words.unread(said.why) }
                    : { count: words.pages(said.pages) }
                )}
            />
          {:else if kind === "sheet"}
            <OfficeSheet
              {bytes}
              onread={(said) =>
                heard(
                  "why" in said
                    ? { why: words.unread(said.why) }
                    : { count: words.sheets(said.sheets) }
                )}
              {uncalculated}
            />
          {:else}
            <OfficeDeck
              {bytes}
              onread={(said) =>
                heard(
                  "why" in said
                    ? { why: words.unread(said.why) }
                    : { count: words.slides(said.slides) }
                )}
            />
          {/if}
        {/key}
      {:catch failed}
        {@render problem(failed)}
      {/await}
    {:else if text}
      {#await text}
        {@render opening()}
      {:then { text: words_, cut }}
        <div class="flex flex-col gap-space-3 p-space-4" in:reveal>
          {#if kind === "markdown" && !source}
            <div class="mx-auto w-full max-w-c-measure">
              <Markdown source={words_} />
            </div>
          {:else}
            <CodeFile language={type.language} name={file.name} text={words_} />
          {/if}
          {#if cut}
            <p class="m-0 text-center type-meta text-ink-muted">
              {words.textCut(words_.split("\n").length)}
            </p>
          {/if}
        </div>
      {:catch failed}
        {@render problem(failed)}
      {/await}
    {:else if kind === "pdf"}
      <div class="p-space-4">
        <PdfPages
          onread={(said) =>
            heard(
              "why" in said
                ? { why: words.unread(said.why) }
                : { count: words.pages(said.pages) }
            )}
          src={href}
        />
      </div>
    {:else if kind === "image"}
      <div class="grid min-h-full place-items-center p-space-4">
        <img
          id="cawco-image"
          alt={file.name}
          class="block h-auto max-w-full shadow-raised"
          src={href}
          {...{ [SPOT_ATTR]: "image" }}
        />
      </div>
    {:else if kind === "video" || kind === "audio"}
      <div class="grid min-h-full place-items-center p-space-4">
        <div class="w-full max-w-c-measure" {...{ [SPOT_ATTR]: "file" }}>
          <MediaPlayer {kind} name={file.name} source={file.source} />
        </div>
      </div>
    {:else}
      <DownloadCard
        {href}
        kind={type.word}
        name={file.name}
        {size}
        why={words.noViewer(type.word)}
      />
    {/if}
  </div>
</section>

{#snippet opening()}
  <div
    aria-label={words.reading}
    class="flex flex-col gap-space-2 p-space-5"
    role="status"
    out:revealOut
  >
    <Skeleton class="w-2/3" line="body" />
    <Skeleton class="w-1/2" line="body" />
  </div>
{/snippet}

{#snippet problem(failed: unknown)}
  <p class="m-0 p-space-5 type-meta text-status-fail-ink" role="alert">
    {failed instanceof Error ? failed.message : String(failed)}
  </p>
{/snippet}
