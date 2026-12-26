<script lang="ts">
  /**
   * What a file holds, drawn by its kind (core file-kinds.ts), filling its
   * surface to the top under whatever head floats over it: each view scrolls
   * itself, clears the head's room (`--side-room`) and marks the scroller the
   * head's edge effect follows.
   * - Word, Excel and PowerPoint files from their bytes (DocumentView,
   *   SheetView, DeckView), a workbook as the hub calculated it, or saying
   *   that its values are as last saved;
   * - a PDF its pages (PdfView); a picture, a video or a sound the
   *   platform's own (MediaView);
   * - markdown its words drawn (Markdown); code, and any other file that is
   *   text, its lines (CodeView);
   * - anything that cannot be drawn: why, with its Download (FileFallback).
   * Two fingers zoom any of them in its room (file-zoom.svelte.ts).
   * Each view and the library it draws with load with the first file of
   * their kind.
   *
   * Handed `onEdit`, an Office file is edited where it stands, each edit
   * made on the very bytes on show. When the file is written again
   * (`version`) it is read again while the view on show stays drawn, and the
   * new one opens where the person stood (`place`).
   */
  import {
    drawnFromBytes,
    FILE_READ_HEADER,
    type FileKind,
    WORKBOOK_VALUES_HEADER,
  } from "@cawco/core/file-kinds";
  import { readsAsText, TEXT_MOST, wordsOf } from "@cawco/core/file-text";
  import { fileCardWords } from "@cawco/core/words/file-viewer";
  import { waitWords } from "@cawco/core/words/waits";
  import { untrack } from "svelte";
  import { fileName } from "#lib/components/features/diff-language.js";
  import frameBones from "#lib/components/ui/skeleton/bones/kit-frame.bones.json";
  import markdownBones from "#lib/components/ui/skeleton/bones/projects-folder-file-markdown.bones.json";
  import textBones from "#lib/components/ui/skeleton/bones/projects-folder-file-text.bones.json";
  import SkeletonOf from "#lib/components/ui/skeleton/skeleton-of.svelte";
  import { reveal } from "#lib/platform/arrives.js";
  import { failureWords, hubFileRead } from "#lib/platform/hub-read.js";
  import { track } from "#lib/platform/track.js";
  import { drawFailure } from "./draw-failure";
  import FileFallback from "./FileFallback.svelte";
  import type {
    DocReview,
    FilePlace,
    FileSource,
    OnOfficeEdit,
    ReadOfficeText,
    SendEdit,
  } from "./file-viewer";
  import MediaView from "./MediaView.svelte";
  import ZoomedText from "./ZoomedText.svelte";

  let {
    kind,
    path,
    source,
    onEdit,
    readText,
    version = 0,
    place = $bindable({}),
    onreview,
    onedits,
  }: {
    kind: FileKind;
    path: string;
    source: FileSource;
    /** Edits the file through its store; none, and the file only reads. */
    onEdit?: OnOfficeEdit;
    /** The words an edit can change, for Edit text. */
    readText?: ReadOfficeText;
    /** Changes when the file was written again: it is read again. */
    version?: number;
    /** Where the person stands in it, kept across a read again. */
    place?: FilePlace;
    /** A Word document's changes and open comments, each time it is read. */
    onreview?: (review: DocReview) => void;
    /** Sends an edit of the file as it is on show, for what stands outside it (the review pane); none while it only reads. */
    onedits?: (send: SendEdit | undefined) => void;
  } = $props();

  const media = $derived(
    kind === "image" || kind === "video" || kind === "audio" ? kind : null
  );

  /** Each kind's view, loaded with the first file of it. */
  const VIEWS = {
    document: () => import("./DocumentView.svelte"),
    sheet: () => import("./SheetView.svelte"),
    deck: () => import("./DeckView.svelte"),
    pdf: () => import("./PdfView.svelte"),
    code: () => import("./CodeView.svelte"),
    markdown: () => import("#lib/cawco/Markdown.svelte"),
  };
  type Drawn = {
    [K in keyof typeof VIEWS]: {
      kind: K;
      View: Awaited<ReturnType<(typeof VIEWS)[K]>>["default"];
    };
  }[keyof typeof VIEWS];

  /** A file as it was read: its bytes or its words, and the view they are drawn in. */
  type Read =
    | { state: "reading" }
    | {
        state: "read";
        bytes: ArrayBuffer;
        /** The file holds more than `text`. */
        cut: boolean;
        drawn: Drawn;
        /** The file's own bytes, by their hash: what an edit is made on. */
        sha: string;
        /** A workbook with the results it was saved with. */
        stored: boolean;
        text: string;
      }
    | {
        state: "failed";
        /** The file itself could not be read: reading it again may do. */
        unread?: boolean;
        why: string;
      };

  let read = $state.raw<Read>({ state: "reading" });
  /** How many times a file that could not be read was asked for again. */
  let tries = $state(0);
  /** The file the last read was of, and its version: a read again of a new version keeps it on show. */
  let readOf: { href: string; version: number } | undefined;

  /** The view `of` is drawn in. */
  const viewOf = async (of: Drawn["kind"]): Promise<Drawn> => {
    switch (of) {
      case "document":
        return { kind: of, View: (await VIEWS[of]()).default };
      case "sheet":
        return { kind: of, View: (await VIEWS[of]()).default };
      case "deck":
        return { kind: of, View: (await VIEWS[of]()).default };
      case "pdf":
        return { kind: of, View: (await VIEWS[of]()).default };
      case "code":
        return { kind: of, View: (await VIEWS[of]()).default };
      case "markdown":
        return { kind: of, View: (await VIEWS[of]()).default };
      default:
        return of satisfies never;
    }
  };

  /** `from`'s file, read as `as` and ready to draw. */
  const readFile = async (from: FileSource, as: FileKind): Promise<Read> => {
    const { blob, header } = await hubFileRead(from.view.ask());
    const whole = {
      state: "read" as const,
      sha: header(FILE_READ_HEADER) ?? "",
      stored: header(WORKBOOK_VALUES_HEADER) === "stored",
    };
    if (drawnFromBytes(as)) {
      const [bytes, drawn] = await Promise.all([
        blob.arrayBuffer(),
        viewOf(as as "document" | "sheet" | "deck" | "pdf"),
      ]);
      return { ...whole, bytes, cut: false, drawn, text: "" };
    }
    const cut = blob.size > TEXT_MOST;
    const bytes = await (cut ? blob.slice(0, TEXT_MOST) : blob).arrayBuffer();
    const words = new Uint8Array(bytes);
    if (!readsAsText(words)) {
      return { state: "failed", why: fileCardWords.noViewer };
    }
    return {
      ...whole,
      bytes,
      cut,
      drawn: await viewOf(as === "markdown" && !cut ? "markdown" : "code"),
      text: wordsOf(words, cut),
    };
  };

  $effect(() => {
    const { href } = source.view;
    const as = kind;
    const round = version;
    track(tries);
    // A newer version of the same file keeps it on show until its own is in.
    const again =
      readOf?.href === href &&
      readOf.version !== round &&
      untrack(() => read.state) === "read";
    readOf = { href, version: round };
    if (!again) {
      read = { state: "reading" };
      drawnOnce = false;
    }
    if (untrack(() => media)) {
      return;
    }
    let live = true;
    readFile(
      untrack(() => source),
      as
    )
      .then((next) => {
        if (live) {
          read = next;
        }
      })
      .catch((error: unknown) => {
        if (live) {
          read = { state: "failed", unread: true, why: failureWords(error) };
        }
      });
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

  /** Its view has drawn it, at least once. */
  let drawnOnce = $state(false);
  const shown = () => {
    drawnOnce = true;
  };
  const waiting = $derived(
    !media &&
      (read.state === "reading" ||
        (read.state === "read" && drawnFromBytes(kind) && !drawnOnce))
  );

  /** A view could not draw what it was handed: the file says why. */
  const failed = (error: unknown) => {
    read = { state: "failed", why: drawFailure(error, kind) };
  };
  /** The edit of the file on show, made on the bytes it was read as. */
  const edits = $derived.by((): SendEdit | undefined => {
    const send = onEdit;
    if (!(send && read.state === "read" && read.sha)) {
      return;
    }
    const { sha } = read;
    return (edit) => send(edit, sha);
  });
  $effect(() => {
    onedits?.(edits);
  });
</script>

<div
  class={[
    "relative flex min-h-0 flex-1 flex-col",
    kind === "sheet" ? "ground-here" : "ground-below",
  ]}
  data-slot="file-body"
>
  {#if read.state === "failed"}
    <FileFallback
      again={read.unread
        ? () => {
            tries += 1;
          }
        : undefined}
      file={source.file}
      {path}
      why={read.why}
    />
  {:else if media}
    <MediaView
      file={source.file}
      kind={media}
      name={fileName(path)}
      onfail={(why, unread) => {
        read = { state: "failed", unread, why };
      }}
    />
  {:else if read.state === "read"}
    {#key read.bytes}
      {#if read.drawn.kind === "document"}
        <read.drawn.View
          bytes={read.bytes}
          onEdit={edits}
          ondrawn={shown}
          onfail={failed}
          {onreview}
          {readText}
          bind:place
        />
      {:else if read.drawn.kind === "sheet"}
        <read.drawn.View
          bytes={read.bytes}
          onEdit={edits}
          ondrawn={shown}
          onfail={failed}
          stored={read.stored}
          bind:place
        />
      {:else if read.drawn.kind === "deck"}
        <read.drawn.View
          bytes={read.bytes}
          onEdit={edits}
          ondrawn={shown}
          onfail={failed}
          {readText}
          bind:place
        />
      {:else if read.drawn.kind === "pdf"}
        <read.drawn.View bytes={read.bytes} ondrawn={shown} onfail={failed} />
      {:else if read.drawn.kind === "markdown"}
        <ZoomedText>
          <div
            class="min-h-0 flex-1 overflow-y-auto fold-room-0 pt-side-room head-fade-scroller"
            in:reveal
          >
            <div class="max-w-measure p-inset">
              <read.drawn.View source={read.text} />
            </div>
          </div>
        </ZoomedText>
      {:else}
        <read.drawn.View cut={read.cut} {path} text={read.text} />
      {/if}
    {/key}
  {/if}
  {#if waiting}
    <!-- Until it is read and its view has drawn it, the file stands as its
         bones under the head: a page's frame for a file drawn from its
         bytes, its words' lines for one read as text. -->
    <div class="absolute inset-0 flex flex-col" out:reveal>
      <SkeletonOf
        bones={readingBones}
        class="flex-1"
        column
        fill
        inset="var(--side-room, 0px) 0 0"
        label={waitWords.file}
        loading
        place="files:file-body:{kind}"
      />
    </div>
  {/if}
</div>
