<script lang="ts">
  /**
   * What the file card holds under its facts, by the file's kind (core
   * file-kinds.ts), each view filling the card's rest and scrolling itself:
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
   */
  import {
    drawnFromBytes,
    type FileKind,
    WORKBOOK_VALUES_HEADER,
  } from "@cawco/core/file-kinds";
  import { fileCardWords } from "@cawco/core/words/file-viewer";
  import Markdown from "#lib/cawco/Markdown.svelte";
  import { Skeleton } from "#lib/components/ui/skeleton/index.js";
  import type { HubFile } from "#lib/platform/hub-file.js";
  import { failureWords, hubFileRead } from "#lib/platform/hub-read.js";
  import { reveal, revealOut } from "#lib/platform/motion/curves.svelte.js";
  import TaskOutput from "../../tasks/TaskOutput.svelte";
  import CodeView from "./CodeView.svelte";
  import DeckView from "./DeckView.svelte";
  import DocumentView from "./DocumentView.svelte";
  import FileFallback from "./FileFallback.svelte";
  import type { ReadText } from "./file-viewer";
  import PdfView from "./PdfView.svelte";
  import SheetView from "./SheetView.svelte";

  let {
    kind,
    path,
    source,
    readText,
    projectId,
  }: {
    kind: FileKind;
    path: string;
    source: HubFile;
    readText: ReadText;
    projectId: string;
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

  $effect(() => {
    const from = source;
    const reading = kind;
    read = { state: "reading" };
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

  /** A view could not draw what it was handed: the card says why. */
  const failed = (why: string) => {
    read = { state: "failed", why };
  };
</script>

<div
  class="relative flex min-h-0 flex-1 flex-col border-t border-border-hairline bg-surface-well"
  data-slot="file-body"
>
  {#if media}
    <div class="min-h-0 flex-1 overflow-y-auto p-space-5">
      <TaskOutput bare {path} {projectId} {source} />
    </div>
  {:else if read.state === "reading"}
    <div class="flex flex-col gap-space-2 p-space-5" out:revealOut>
      <Skeleton class="w-2/3" line="body" />
      <Skeleton class="w-1/2" line="body" />
    </div>
  {:else if read.state === "failed"}
    <FileFallback {path} {source} why={read.why} />
  {:else if read.state === "bytes"}
    {#key read.bytes}
      {#if kind === "document"}
        <DocumentView bytes={read.bytes} onfail={failed} />
      {:else if kind === "sheet"}
        <SheetView bytes={read.bytes} onfail={failed} stored={read.stored} />
      {:else if kind === "deck"}
        <DeckView bytes={read.bytes} onfail={failed} />
      {:else if kind === "pdf"}
        <PdfView bytes={read.bytes} onfail={failed} />
      {/if}
    {/key}
  {:else if kind === "markdown"}
    <div class="min-h-0 flex-1 overflow-y-auto p-space-5" in:reveal>
      <div class="max-w-measure">
        <Markdown source={read.text} />
      </div>
    </div>
  {:else}
    <CodeView {path} text={read.text} />
  {/if}
</div>
