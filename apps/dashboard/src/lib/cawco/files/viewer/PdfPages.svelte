<script lang="ts">
  /**
   * A PDF's pages, drawn by PDF.js (libraries.ts, the published files at
   * their version): every page stands as a box of its size at once, each
   * the spot for the marks on that page (core file-spot.ts: `#page-3`), and
   * is drawn, its canvas and its text layer (its words selectable), as it
   * nears the view. A page drawn at one width is drawn again when its width
   * changes. `onread` hears the page count once every box stands, or the
   * reason it could not be read.
   */
  import { SPOT_ATTR, SPOT_PAGE_ATTR } from "@cawco/core/file-spot-marks";
  import { fileViewerWords as words } from "@cawco/core/words/file-viewer";
  import type * as PdfJs from "pdfjs-dist";
  import { frameObserver } from "#lib/platform/frame-observer.js";
  import { loadPdfJs, pdfjsFiles, readerUrl } from "./libraries";

  let {
    src,
    onread,
  }: {
    /** The PDF's address. */
    src: string;
    /** Every page's box stands (`pages`), or the PDF could not be read (`why`). */
    onread: (read: { pages: number } | { why: string }) => void;
  } = $props();

  /** A PDF's unit, the point, in CSS px: a page stands at most its printed size. */
  const CSS_PX_PER_POINT = 96 / 72;
  /** How far past the view a page is drawn before it scrolls in. Our call: about a screen. */
  const NEAR = "100% 0px";
  /** PDF.js's text layer's scale, read off its page (web/pdf_viewer.css's own rule for a page). */
  const TOTAL_SCALE = "calc(var(--scale-factor, 1) * var(--user-unit))";
  /** The most device pixels per CSS px a page's canvas takes: past 2 its memory grows and no eye sees it. Our call. */
  const DENSITY_MOST = 2;

  interface Page {
    height: number;
    proxy: PdfJs.PDFPageProxy;
    width: number;
  }

  let pages = $state<Page[]>([]);

  /** PDF.js's own sheet, its text layer's rules among them, once per document. */
  async function pdfSheet(): Promise<void> {
    const href = await readerUrl("pdfjs", "web/pdf_viewer.css");
    if (document.querySelector(`link[href="${CSS.escape(href)}"]`)) {
      return;
    }
    const sheet = document.createElement("link");
    sheet.rel = "stylesheet";
    sheet.href = href;
    document.head.prepend(sheet);
  }

  $effect(() => {
    const at = src;
    let gone = false;
    let task: PdfJs.PDFDocumentLoadingTask | undefined;
    pages = [];
    (async () => {
      const [pdfjs, files] = await Promise.all([
        loadPdfJs(),
        pdfjsFiles(),
        pdfSheet(),
      ]);
      task = pdfjs.getDocument({
        url: at,
        cMapPacked: true,
        ...files,
        verbosity: pdfjs.VerbosityLevel.ERRORS,
      });
      const pdf = await task.promise;
      const read: Page[] = [];
      for (let n = 1; n <= pdf.numPages; n += 1) {
        const proxy = await pdf.getPage(n);
        const { width, height } = proxy.getViewport({ scale: 1 });
        read.push({ proxy, width, height });
      }
      if (!gone) {
        pages = read;
        onread({ pages: read.length });
      }
      return pdfjs;
    })()
      .then((pdfjs) => {
        textLayer = pdfjs.TextLayer;
      })
      .catch((error: unknown) => {
        if (!gone) {
          onread({
            why: error instanceof Error ? error.message : String(error),
          });
        }
      });
    return () => {
      gone = true;
      task?.destroy().catch(() => undefined);
    };
  });

  let textLayer = $state<typeof PdfJs.TextLayer | undefined>();

  /** Page `page` drawn into `box` at its width now: its canvas, then its text layer over it. */
  async function draw(page: Page, box: HTMLElement): Promise<void> {
    const width = box.clientWidth;
    const scale = width / page.width;
    const viewport = page.proxy.getViewport({ scale });
    const density = Math.min(window.devicePixelRatio || 1, DENSITY_MOST);
    const canvas = document.createElement("canvas");
    canvas.width = Math.floor(viewport.width * density);
    canvas.height = Math.floor(viewport.height * density);
    canvas.className = "block size-full";
    await page.proxy.render({
      canvas,
      viewport,
      ...(density === 1 ? {} : { transform: [density, 0, 0, density, 0, 0] }),
    }).promise;
    const text = document.createElement("div");
    text.className = "textLayer";
    box.style.setProperty("--scale-factor", String(scale));
    box.replaceChildren(canvas, text);
    if (textLayer) {
      await new textLayer({
        textContentSource: page.proxy.streamTextContent(),
        container: text,
        viewport,
      }).render();
    }
  }

  /**
   * The page drawn as it nears the view, and again once its width changed:
   * one drawing at a time, an ask while one runs drawn after it at the
   * width then.
   */
  const drawn = (page: Page) => (box: HTMLElement) => {
    let at = 0;
    let running = Promise.resolve();
    /** One drawing at its width now; a failed one is drawn again at its next ask. */
    const once = async (): Promise<void> => {
      const width = box.clientWidth;
      if (width === 0 || width === at) {
        return;
      }
      at = width;
      try {
        await draw(page, box);
      } catch (error) {
        at = 0;
        console.warn("A PDF page wasn't drawn:", error);
      }
    };
    const ask = () => {
      running = running.then(once);
    };
    let near = false;
    const seen = new IntersectionObserver(
      ([one]) => {
        near = one?.isIntersecting ?? false;
        if (near) {
          ask();
        }
      },
      { rootMargin: NEAR }
    );
    // Its width read in the next frame (frameObserver), never inside the
    // delivery: a new width draws it again once it is near.
    const sized = frameObserver(() => {
      if (near) {
        ask();
      }
    });
    seen.observe(box);
    sized.observe(box);
    return () => {
      seen.disconnect();
      sized.disconnect();
    };
  };
</script>

<!-- PDF.js's text layer reads its scale off its page (web/pdf_viewer.css):
     each page carries the variables it reads. -->
<div class="flex flex-col items-center gap-space-4" data-pdf-pages>
  {#each pages as page, i (i)}
    <section
      id="page-{i + 1}"
      aria-label={words.pageLabel(i + 1, pages.length)}
      class="relative aspect-(--page-ratio) w-full max-w-(--page-printed) overflow-clip bg-surface-raised shadow-raised"
      style:--page-ratio={`${page.width} / ${page.height}`}
      style:--page-printed={`${Math.round(page.width * CSS_PX_PER_POINT)}px`}
      style:--user-unit="1"
      style:--total-scale-factor={TOTAL_SCALE}
      style:--scale-round-x="1px"
      style:--scale-round-y="1px"
      {...{ [SPOT_ATTR]: "pdf", [SPOT_PAGE_ATTR]: String(i + 1) }}
      {@attach drawn(page)}
    ></section>
  {/each}
</div>
