<script lang="ts">
  /**
   * A PDF, its pages one under the other as a reader shows them, running on
   * under the viewer's floating head: each at the viewer's width and never
   * past its printed size, drawn by PDF.js (pdfjs-dist, as published) as it
   * nears the view, its words selectable over it, and let go again once it
   * is far from it, so a PDF of any length holds a few pages' pictures. Each
   * page's box stands from its size, the first pages' at once and the rest
   * as they are read. Two fingers zoom it (file-zoom.svelte.ts): its pages'
   * pictures stretch under them and are drawn again, sharp, as they lift.
   *
   * PDF.js reads the file in its own worker and runs nothing in it: no
   * script, form or link of the file's is drawn or followed. The character
   * maps, standard fonts, image decoders and colour profiles a PDF asks for
   * are the hub's copy at the same version (`/api/pdfjs`). Its legacy build,
   * since the modern one calls what an iPhone on iOS 18 has not
   * (`Map.prototype.getOrInsertComputed`) and draws every page blank there.
   */
  import { fileCardWords } from "@cawco/core/words/file-viewer";
  import { hubPath } from "@cawco/hub/client";
  import {
    GlobalWorkerOptions,
    getDocument,
    type PDFDocumentProxy,
    TextLayer,
    VerbosityLevel,
  } from "pdfjs-dist/legacy/build/pdf.mjs";
  import workerUrl from "pdfjs-dist/legacy/build/pdf.worker.min.mjs?url";
  import type { Attachment } from "svelte/attachments";
  import { BarGlass } from "#lib/components/ui/bar-glass/index.js";
  import { frameSize } from "#lib/platform/frame-observer.js";
  import { hub } from "#lib/platform/hub.js";
  import { FileZoom } from "./file-zoom.svelte";

  let {
    bytes,
    onfail,
    ondrawn,
  }: {
    bytes: ArrayBuffer;
    /** It could not be drawn: why. */
    onfail: (error: unknown) => void;
    /** It is drawn: the skeleton it stands behind goes. */
    ondrawn: () => void;
  } = $props();

  /** The sharpest a page is drawn, in device pixels per CSS pixel. */
  const DENSITY_MOST = 2;
  // @limit external: the most pixels iOS's WebKit draws in one canvas (4096 by 4096); past it the canvas stays blank
  const CANVAS_MOST = 16_777_216;
  /** A PDF's unit, the point, in CSS px: a page stands at most its printed size. */
  const PX_PER_POINT = 96 / 72;
  /** How many pages' sizes are read before their boxes stand: the first screenful and more, then as many again. */
  const PAGES_AT_ONCE = 50;

  /** A folder of PDF.js's data files, as PDF.js wants it: an address it appends a file's name to. */
  const folder = (dir: string) => `${hubPath(hub.api.pdfjs({ dir }))}/`;

  let pdf = $state.raw<PDFDocumentProxy | null>(null);
  let sizes = $state.raw<{ width: number; height: number }[]>([]);
  let total = $state(0);
  const zoom = new FileZoom();
  /** The list's width as it was last laid out, and the one its pages are drawn for: fingers still zooming it keep that. */
  let laid = $state(0);
  let width = $state(0);
  $effect(() => {
    if (!zoom.held) {
      width = laid;
    }
  });
  /** Whether any page's picture was drawn: a PDF of which none could be is said as not drawn, never shown as blank pages. */
  let pictured = false;
  /** The page the view's middle stands in, from 1. */
  let page = $state(1);

  $effect(() => {
    GlobalWorkerOptions.workerSrc = workerUrl;
    let live = true;
    const task = getDocument({
      data: new Uint8Array(bytes.slice(0)),
      cMapUrl: folder("cmaps"),
      cMapPacked: true,
      enableXfa: false,
      standardFontDataUrl: folder("standard_fonts"),
      wasmUrl: folder("wasm"),
      iccUrl: folder("iccs"),
      verbosity: VerbosityLevel.ERRORS,
    });
    const laidOut = async () => {
      const loaded = await task.promise;
      if (!live) {
        return;
      }
      pdf = loaded;
      total = loaded.numPages;
      const read: { width: number; height: number }[] = [];
      for (let at = 1; at <= loaded.numPages && live; at += 1) {
        const one = await loaded.getPage(at);
        const { width: w, height: h } = one.getViewport({ scale: 1 });
        read.push({ width: w, height: h });
        if (at % PAGES_AT_ONCE === 0 || at === loaded.numPages) {
          sizes = [...read];
          ondrawn();
        }
      }
    };
    laidOut().catch((error: unknown) => {
      if (live) {
        onfail(error);
      }
    });
    return () => {
      live = false;
      pdf = null;
      task.destroy().catch(() => undefined);
    };
  });

  /** Page `at` (from 1) of `doc` drawn into `box` at its width now, in place of what it held: its picture, then its words over it. Answers what stops it. */
  const draw = (doc: PDFDocumentProxy, at: number, box: HTMLElement) => {
    let stop: (() => void) | undefined;
    let gone = false;
    const paint = async () => {
      const one = await doc.getPage(at);
      if (gone) {
        return;
      }
      const scale = box.clientWidth / one.getViewport({ scale: 1 }).width;
      const viewport = one.getViewport({ scale });
      const density = Math.min(
        window.devicePixelRatio || 1,
        DENSITY_MOST,
        Math.sqrt(CANVAS_MOST / (viewport.width * viewport.height))
      );
      const canvas = document.createElement("canvas");
      canvas.width = Math.floor(viewport.width * density);
      canvas.height = Math.floor(viewport.height * density);
      canvas.className = "block size-full rounded-inherit";
      const painting = one.render({
        canvas,
        viewport,
        ...(density === 1 ? {} : { transform: [density, 0, 0, density, 0, 0] }),
      });
      stop = () => painting.cancel();
      await painting.promise;
      pictured = true;
      if (gone) {
        return;
      }
      const words = document.createElement("div");
      words.className = "pdf-text";
      box.style.setProperty("--total-scale-factor", String(scale));
      box.replaceChildren(canvas, words);
      const layer = new TextLayer({
        container: words,
        textContentSource: one.streamTextContent(),
        viewport,
      });
      stop = () => layer.cancel();
      await layer.render();
    };
    paint().catch((error: unknown) => {
      if (gone) {
        return;
      }
      if (pictured) {
        console.warn("A PDF page was not drawn:", error);
      } else {
        onfail(error);
      }
    });
    return () => {
      gone = true;
      stop?.();
    };
  };

  /** Page `at`, drawn while it is within a screen of the view, again at each new width. */
  const near =
    (at: number): Attachment<HTMLElement> =>
    (box) => {
      const doc = pdf;
      if (!doc) {
        return;
      }
      let shown = $state(false);
      $effect(() => {
        if (!shown) {
          box.replaceChildren();
        } else if (width > 0) {
          return draw(doc, at, box);
        }
      });
      const seen = new IntersectionObserver(
        ([one]) => {
          shown = one?.isIntersecting ?? false;
        },
        { root: box.closest("[data-slot=pdf-view]"), rootMargin: "100% 0px" }
      );
      seen.observe(box);
      const middle = new IntersectionObserver(
        ([one]) => {
          if (one?.isIntersecting) {
            page = at;
          }
        },
        {
          root: box.closest("[data-slot=pdf-view]"),
          rootMargin: "-50% 0px -50% 0px",
        }
      );
      middle.observe(box);
      return () => {
        seen.disconnect();
        middle.disconnect();
        box.replaceChildren();
      };
    };
</script>

<div class="relative flex min-h-0 flex-1 flex-col">
  <div
    class="min-h-0 flex-1 overflow-auto fold-room-bar-band pt-side-room head-fade-scroller"
    data-slot="pdf-view"
    {@attach zoom.fingers}
  >
    <ol
      class="m-0 flex w-file-zoomed list-none flex-col items-center gap-groups p-inset"
      style:--file-zoomed="{zoom.by * 100}%"
      {@attach frameSize(
        (node: HTMLElement) => node.clientWidth,
        (next) => {
          laid = next;
        }
      )}
    >
      {#each sizes as size, at (at)}
        <li
          aria-label={fileCardWords.pageOf(at + 1, total)}
          class="relative aspect-(--page-ratio) w-full max-w-file-page rounded-xs ring-1 ring-image-edge"
          data-slot="pdf-page"
          data-zoom-part
          style:--page-ratio={size.width / size.height}
          style:--file-page-width="{Math.round(
            size.width * PX_PER_POINT * zoom.by
          )}px"
          {@attach near(at + 1)}
        ></li>
      {/each}
    </ol>
  </div>
  {#if total > 0}
    <!-- The page's place, glass over the view's leading foot, as a
         document's (DocumentView). -->
    <div class="absolute start-items bottom-items z-2 flex">
      <BarGlass form="group">
        <span
          class="self-center px-items type-meta num whitespace-nowrap text-tx"
          data-slot="page-count">{fileCardWords.pageOf(page, total)}</span
        >
      </BarGlass>
    </div>
  {/if}
</div>
