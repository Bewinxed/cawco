<script lang="ts">
  /**
   * A Word document as its pages, drawn by Silurus's scroll viewer
   * (`DocxScrollViewer`, @silurus/ooxml as published, libraries.ts): its
   * tracked changes shown in their authors' colours and its comment
   * threads in the margin (tsk-587 story 14), its words selectable, its
   * first pages drawn at once and the rest laid out behind them (progressive
   * layout, off the main thread), fitted to its room's width up to its
   * printed size (office.ts `fitUpToPrinted`). `onread` hears its page count, or why Silurus refused it.
   */
  import type * as Docx from "@silurus/ooxml/docx";
  import { loadSilurus } from "./libraries";
  import { failureOf, fitUpToPrinted, OFFICE_PAGES } from "./office";

  let {
    bytes,
    onread,
  }: {
    bytes: ArrayBuffer;
    onread: (read: { pages: number } | { why: string }) => void;
  } = $props();

  const show = (box: HTMLElement) => {
    let viewer: Docx.DocxScrollViewer | undefined;
    let unfit: (() => void) | undefined;
    let gone = false;
    loadSilurus<typeof Docx>("docx")
      .then(async ({ DocxScrollViewer }) => {
        if (gone) {
          return;
        }
        viewer = new DocxScrollViewer(box, {
          ...OFFICE_PAGES,
          showTrackedChanges: true,
          comments: true,
          progressiveLayout: true,
          mode: "worker",
          enableTextSelection: true,
          onVisiblePageChange: (_top, total, complete) => {
            if (complete) {
              onread({ pages: total });
            }
          },
        });
        // Silurus keeps the buffer it is handed: it gets its own copy.
        await viewer.load(bytes.slice(0));
        unfit = fitUpToPrinted(viewer, box);
        await viewer.waitUntilLayoutComplete();
        if (!gone) {
          onread({ pages: viewer.pageCount });
        }
      })
      .catch((error: unknown) => {
        if (!gone) {
          onread({ why: failureOf(error) });
        }
      });
    return () => {
      gone = true;
      unfit?.();
      viewer?.destroy();
    };
  };
</script>

<div class="size-full min-h-0" data-office="document" {@attach show}></div>
