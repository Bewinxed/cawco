<script lang="ts">
  /**
   * A Word document, its pages one under the other as a reader shows them
   * (@silurus/ooxml's DocxScrollViewer, Rust parsed to WebAssembly, drawn on
   * canvas): its tracked changes marked in their authors' colours with
   * change bars in the margin, its comments as cards beside the text they
   * are on, its words selectable. Pages are drawn as they near the view.
   * The pages stand on the card's well with a hairline edge, fitted to the
   * card's width but never past their own size, so the words keep the size
   * they were written at on a wide card; the page under the view's top is
   * counted at the foot.
   */
  import { fileCardWords } from "@cawco/core/words/file-viewer";
  import { DocxScrollViewer } from "@silurus/ooxml/docx";
  import { frameObserver } from "#lib/platform/frame-observer.js";
  import { failureWords } from "#lib/platform/hub-read.js";

  let {
    bytes,
    onfail,
  }: {
    bytes: ArrayBuffer;
    /** It could not be drawn: why. */
    onfail: (why: string) => void;
  } = $props();

  let page = $state(0);
  let pages = $state(0);

  const mount = (host: HTMLElement) => {
    const viewer = new DocxScrollViewer(host, {
      showTrackedChanges: true,
      comments: { cards: true, markers: true },
      enableTextSelection: true,
      background: "transparent",
      pageShadow: "0 0 0 1px var(--color-border-hairline)",
      gap: 16,
      paddingTop: 16,
      refitOnResize: false,
      onVisiblePageChange: (top, total) => {
        page = top + 1;
        pages = total;
      },
      onError: (error) => onfail(failureWords(error)),
    });
    /** The pages fitted to the card's width, at most their own size. */
    const fit = () => {
      viewer.fitWidth();
      if (viewer.getScale() > 1) {
        viewer.setScale(1);
      }
    };
    let loaded = false;
    const sized = frameObserver(() => {
      if (loaded) {
        fit();
      }
    });
    viewer.load(bytes.slice(0)).then(
      () => {
        loaded = true;
        fit();
        sized.observe(host);
        pages = viewer.pageCount;
        page = Math.min(Math.max(page, 1), pages);
      },
      (error: unknown) => onfail(failureWords(error))
    );
    return () => {
      sized.disconnect();
      viewer.destroy();
    };
  };
</script>

<div class="flex min-h-0 flex-1 flex-col" data-slot="document-view">
  <div class="ooxml-house relative min-h-0 flex-1" {@attach mount}></div>
  {#if pages > 0}
    <p
      class="m-0 flex-none border-t border-border-hairline px-space-5 py-space-2 type-meta num text-ink-muted"
      data-slot="page-count"
    >
      {fileCardWords.pageOf(page, pages)}
    </p>
  {/if}
</div>
