<script lang="ts">
  /**
   * What the file card holds, by the file's kind (core file-kinds.ts), each
   * view filling the card to its top under the floating head and scrolling
   * itself: its scroller pads its top by the head's room (`--side-room`)
   * and names the timeline the head's scroll edge effect plays on
   * (`scroll-timeline-transcript-head`, SideSurface), so at rest the file
   * clears the head and scrolled it runs on under it:
   * - Word, Excel and PowerPoint files: drawn from their bytes by
   *   @silurus/ooxml (DocumentView, SheetView, DeckView); a workbook is
   *   served calculated (hub office-copy.ts), and says so when it could
   *   not be;
   * - a PDF: its pages by PDF.js (PdfView);
   * - a picture, a video or a sound: the platform's own (TaskOutput);
   * - markdown: its words drawn (Markdown);
   * - code, and any other file that is text: its lines (CodeView);
   * - anything that cannot be drawn: a calm card saying why, with its
   *   Download (FileFallback).
   * Until the bytes or words arrive it stands a skeleton; a read refused,
   * or a file its view could not draw, is the card with the reason.
   *
   * Handed `onEdit`, a workbook's cells, a document's changes and comments
   * and a deck's lines are edited where they stand, each through the
   * store. When the file is written again (`version`: an edit saved, a copy
   * restored) it is read again while the view on show stays drawn, and the
   * new one opens where the person stood (`place`).
   */
  import {
    drawnFromBytes,
    type FileKind,
    WORKBOOK_VALUES_HEADER,
  } from "@cawco/core/file-kinds";
  import { fileCardWords } from "@cawco/core/words/file-viewer";
  import { waitWords } from "@cawco/core/words/waits";
  import { untrack } from "svelte";
  import Markdown from "#lib/cawco/Markdown.svelte";
  import frameBones from "#lib/components/ui/skeleton/bones/kit-frame.bones.json";
  import markdownBones from "#lib/components/ui/skeleton/bones/projects-folder-file-markdown.bones.json";
  import textBones from "#lib/components/ui/skeleton/bones/projects-folder-file-text.bones.json";
  import SkeletonOf from "#lib/components/ui/skeleton/skeleton-of.svelte";
  import type { HubFile } from "#lib/platform/hub-file.js";
  import { failureWords, hubFileRead } from "#lib/platform/hub-read.js";
  import { reveal } from "#lib/platform/motion/curves.svelte.js";
  import TaskOutput from "../../tasks/TaskOutput.svelte";
  import CodeView from "./CodeView.svelte";
  import DeckView from "./DeckView.svelte";
  import DocumentView from "./DocumentView.svelte";
  import FileFallback from "./FileFallback.svelte";
  import type {
    DocReview,
    FilePlace,
    OnOfficeEdit,
    ReadSlideText,
    ReadText,
  } from "./file-viewer";
  import PdfView from "./PdfView.svelte";
  import SheetView from "./SheetView.svelte";

  let {
    kind,
    path,
    source,
    readText,
    projectId,
    onEdit,
    readSlideText,
    version = 0,
    place = $bindable({}),
    onreview,
  }: {
    kind: FileKind;
    path: string;
    source: HubFile;
    readText: ReadText;
    projectId: string;
    /** Edits the file through its store; none, and the file only reads. */
    onEdit?: OnOfficeEdit;
    /** A deck's editable lines, for its Edit text band. */
    readSlideText?: ReadSlideText;
    /** Changes when the file was written again: it is read again. */
    version?: number;
    /** Where the person stands in it, kept across a read again. */
    place?: FilePlace;
    /** A Word document's changes and open comments, each time it is read. */
    onreview?: (review: DocReview) => void;
  } = $props();

  const media = $derived(
    kind === "image" || kind === "video" || kind === "audio"
  );

  type Read =
    | { state: "reading" }
    | { state: "bytes"; bytes: ArrayBuffer; stored: boolean }
    | { state: "text"; text: string }
    | { state: "failed"; why: string };

  let read = $state<Read>({ state: "reading" });
  /** The file the last read was of, and its version: a read again of a new version keeps it on show. */
  let readOf: { from: HubFile; version: number } | undefined;

  $effect(() => {
    const from = source;
    const reading = kind;
    const round = version;
    // A newer version of the same file keeps it on show until its bytes are in.
    const again =
      readOf?.from === from &&
      readOf.version !== round &&
      untrack(() => read.state) !== "failed";
    readOf = { from, version: round };
    if (!again) {
      read = { state: "reading" };
    }
    if (media) {
      return;
    }
    let live = true;
    const settle = (next: Read) => {
      if (live) {
        read = next;
      }
    };
    if (drawnFromBytes(reading)) {
      hubFileRead(from.ask())
        .then(async ({ blob, header }) =>
          settle({
            state: "bytes",
            bytes: await blob.arrayBuffer(),
            stored: header(WORKBOOK_VALUES_HEADER) === "stored",
          })
        )
        .catch((error: unknown) =>
          settle({ state: "failed", why: failureWords(error) })
        );
    } else {
      readText()
        .then((text) =>
          settle(
            text === null
              ? { state: "failed", why: fileCardWords.noViewer }
              : { state: "text", text }
          )
        )
        .catch((error: unknown) =>
          settle({ state: "failed", why: failureWords(error) })
        );
    }
    return () => {
      live = false;
    };
  });

  /** The bones the file stands as while it is read. */
  const readingBones = $derived.by(() => {
    if (drawnFromBytes(kind)) {
      return frameBones;
    }
    return kind === "markdown" ? markdownBones : textBones;
  });

  /** A view could not draw what it was handed: the card says why. */
  const failed = (why: string) => {
    read = { state: "failed", why };
  };
</script>

<div
  class={[
    "relative flex min-h-0 flex-1 flex-col",
    kind === "sheet" ? "bg-bg" : "bg-bg-2",
  ]}
  data-slot="file-body"
>
  {#if media}
    <div
      class="min-h-0 flex-1 overflow-y-auto overscroll-contain pt-(--side-room) scroll-timeline-transcript-head"
    >
      <div class="p-space-4">
        <TaskOutput bare {path} {projectId} {source} />
      </div>
    </div>
  {:else if read.state === "reading"}
    <!-- Until its bytes or words arrive, the file stands as its bones under
         the head: a page's frame for a file drawn from its bytes, its
         words' lines for one read as text. -->
    <SkeletonOf
      bones={readingBones}
      class="flex-1"
      column
      fill
      inset="var(--side-room) 0 0"
      label={waitWords.file}
      loading
      place="files:file-body:{kind}"
    />
  {:else if read.state === "failed"}
    <FileFallback {path} {source} why={read.why} />
  {:else if read.state === "bytes"}
    {#key read.bytes}
      {#if kind === "document"}
        <DocumentView bytes={read.bytes} onfail={failed} {onreview} />
      {:else if kind === "sheet"}
        <SheetView
          bytes={read.bytes}
          {onEdit}
          onfail={failed}
          bind:place
          stored={read.stored}
        />
      {:else if kind === "deck"}
        <DeckView
          bytes={read.bytes}
          {onEdit}
          onfail={failed}
          bind:place
          {readSlideText}
        />
      {:else if kind === "pdf"}
        <PdfView bytes={read.bytes} onfail={failed} />
      {/if}
    {/key}
  {:else if kind === "markdown"}
    <div
      class="min-h-0 flex-1 overflow-y-auto overscroll-contain pt-(--side-room) scroll-timeline-transcript-head"
      in:reveal
    >
      <div class="max-w-measure p-space-4">
        <Markdown source={read.text} />
      </div>
    </div>
  {:else}
    <CodeView {path} text={read.text} />
  {/if}
</div>
