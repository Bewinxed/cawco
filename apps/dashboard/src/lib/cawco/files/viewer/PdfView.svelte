<script lang="ts">
  /**
   * A PDF, its pages one under the other at the card's width, running on
   * under the card's head as they scroll, drawn by
   * PDF.js (pdfjs-dist, as published) as each nears the view; every page's
   * box laid out at once from its size, so the scroll is the document's
   * length from the start. PDF.js's worker is this build's own asset; the
   * character maps, standard fonts, image decoders and colour profiles a
   * PDF asks for are the hub's copy at the same version (`/api/pdfjs`).
   */
  import { fileCardWords } from "@cawco/core/words/file-viewer";
  import { hubPath } from "@cawco/hub/client";
  import {
    GlobalWorkerOptions,
    getDocument,
    type PDFDocumentProxy,
    type PDFPageProxy,
    VerbosityLevel,
  } from "pdfjs-dist";
  import workerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
  import { frameSize } from "#lib/platform/frame-observer.js";
  import { hub } from "#lib/platform/hub.js";
  import { failureWords } from "#lib/platform/hub-read.js";

  let {
    bytes,
    onfail,
  }: {
    bytes: ArrayBuffer;
    onfail: (why: string) => void;
  } = $props();

  /** The sharpest a page is drawn, in device pixels per CSS pixel. */
  const DENSITY_MOST = 2;

  /** A folder of PDF.js's data files, as PDF.js wants it: an address it appends a file's name to. */
  const folder = (dir: string) => `${hubPath(hub.api.pdfjs({ dir }))}/`;

  let pdf = $state<PDFDocumentProxy | null>(null);
  let sizes = $state<{ width: number; height: number }[]>([]);
  let width = $state(0);

  $effect(() => {
    GlobalWorkerOptions.workerSrc = workerUrl;
    let live = true;
    const task = getDocument({
      data: new Uint8Array(bytes.slice(0)),
      cMapUrl: folder("cmaps"),
      cMapPacked: true,
      standardFontDataUrl: folder("standard_fonts"),
      wasmUrl: folder("wasm"),
      iccUrl: folder("iccs"),
      verbosity: VerbosityLevel.ERRORS,
    });
    const laidOut = async () => {
      const loaded = await task.promise;
      const pages: { width: number; height: number }[] = [];
      for (let at = 1; at <= loaded.numPages; at += 1) {
        const page = await loaded.getPage(at);
        const { width: w, height: h } = page.getViewport({ scale: 1 });
        pages.push({ width: w, height: h });
      }
      if (live) {
        sizes = pages;
        pdf = loaded;
      }
    };
    laidOut().catch((error: unknown) => {
      if (live) {
        onfail(failureWords(error));
      }
    });
    return () => {
      live = false;
      pdf = null;
      task.destroy().catch(() => undefined);
    };
  });

  /** Page `at` (from 1) drawn into `box` at `width`, once it nears the view. */
  const drawn = (at: number) => (box: HTMLCanvasElement) => {
    const doc = pdf;
    const across = width;
    if (!(doc && across > 0)) {
      return;
    }
    let page: PDFPageProxy | null = null;
    let render: { cancel: () => void } | null = null;
    const paint = async () => {
      const one = await doc.getPage(at);
      page = one;
      const scale = across / one.getViewport({ scale: 1 }).width;
      const viewport = one.getViewport({ scale });
      const density = Math.min(window.devicePixelRatio || 1, DENSITY_MOST);
      box.width = Math.floor(viewport.width * density);
      box.height = Math.floor(viewport.height * density);
      const task = one.render({
        canvas: box,
        viewport,
        ...(density === 1 ? {} : { transform: [density, 0, 0, density, 0, 0] }),
      });
      render = task;
      await task.promise;
    };
    const near = new IntersectionObserver(
      (seen) => {
        if (!seen.some((one) => one.isIntersecting)) {
          return;
        }
        near.disconnect();
        paint().catch(() => undefined);
      },
      { rootMargin: "100% 0px" }
    );
    near.observe(box);
    return () => {
      near.disconnect();
      render?.cancel();
      page?.cleanup();
    };
  };
</script>

<div
  class="min-h-0 flex-1 overflow-y-auto overscroll-contain pt-(--side-room) scroll-timeline-transcript-head"
  data-slot="pdf-view"
>
  <ol
    class="m-0 flex list-none flex-col gap-space-4 p-space-4"
    {@attach frameSize(
      (node: HTMLElement) => node.clientWidth,
      (next) => {
        width = next;
      }
    )}
  >
    {#each sizes as size, at (at)}
      <li>
        <canvas
          aria-label={fileCardWords.pageOf(at + 1, sizes.length)}
          class="block aspect-(--page-ratio) w-full rounded-xs bg-bg ring-1 ring-image-edge"
          data-slot="pdf-page"
          role="img"
          style:--page-ratio={size.width / size.height}
          {@attach drawn(at + 1)}
        ></canvas>
      </li>
    {/each}
  </ol>
</div>
