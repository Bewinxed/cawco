<script lang="ts">
  import { fileViewerWords as words } from "@cawco/core/words/file-viewer";
  /**
   * A PowerPoint deck as its slides, one under another, drawn by Silurus's
   * scroll viewer (`PptxScrollViewer` over a `PptxPresentation`,
   * @silurus/ooxml as published, libraries.ts): every slide in view, a
   * slide the deck hides when presented dimmed in place (tsk-587 story
   * 13), fitted to its room's width up to its printed size (office.ts
   * `fitUpToPrinted`), its first slides drawn at once.
   *
   * CawCo draws the speaker notes Silurus leaves to its host
   * (`getNotes`): the notes of the slide at the top of the view, in a band
   * under the slides, named by that slide, and whether the slide is hidden.
   */
  import type * as Pptx from "@silurus/ooxml/pptx";
  import { loadSilurus } from "./libraries";
  import { failureOf, fitUpToPrinted, OFFICE_PAGES } from "./office";

  let {
    bytes,
    onread,
  }: {
    bytes: ArrayBuffer;
    onread: (read: { slides: number } | { why: string }) => void;
  } = $props();

  /** The slide at the top of the view: its number from 1, its notes, whether it is hidden. */
  let top = $state<{ hidden: boolean; notes: string; slide: number } | null>(
    null
  );

  const show = (box: HTMLElement) => {
    let deck: Pptx.PptxPresentation | undefined;
    let viewer: Omit<Pptx.PptxScrollViewer, "load"> | undefined;
    let unfit: (() => void) | undefined;
    let gone = false;
    const read = (index: number) => {
      if (!deck) {
        return;
      }
      top = {
        slide: index + 1,
        hidden: deck.isHidden(index),
        notes: deck.getNotes(index)?.trim() ?? "",
      };
    };
    loadSilurus<typeof Pptx>("pptx")
      .then(async ({ PptxPresentation, PptxScrollViewer }) => {
        // Silurus keeps the buffer it is handed: it gets its own copy.
        const loaded = await PptxPresentation.load(bytes.slice(0), {
          mode: "worker",
          progressiveLayout: true,
        });
        if (gone) {
          loaded.destroy();
          return;
        }
        deck = loaded;
        viewer = PptxScrollViewer.fromPresentation(box, loaded, {
          ...OFFICE_PAGES,
          hiddenSlideMode: "dim",
          comments: true,
          enableTextSelection: true,
          onVisibleSlideChange: (index) => read(index),
        });
        unfit = fitUpToPrinted(viewer, box);
        read(0);
        onread({ slides: loaded.slideCount });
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
      deck?.destroy();
    };
  };
</script>

<div class="flex size-full min-h-0 flex-col" data-office="deck">
  <div class="min-h-0 flex-1" {@attach show}></div>
  {#if top}
    <!-- The notes of the slide at the top of the view: a band the slides
         scroll above, at most a third of the room, scrolling within. -->
    <section
      aria-label={words.notesOf(top.slide)}
      class="flex max-h-1/3 flex-none flex-col gap-space-1 overflow-y-auto overscroll-contain border-t border-border-hairline bg-surface-page px-space-4 py-space-3"
      data-deck-notes
    >
      <h2 class="m-0 flex items-baseline gap-space-2 type-label text-ink-muted">
        {words.notesOf(top.slide)}
        {#if top.hidden}
          <span class="type-meta text-ink-subtle">{words.hiddenSlide}</span>
        {/if}
      </h2>
      {#if top.notes}
        <p
          class="m-0 max-w-c-measure type-body whitespace-pre-line text-ink-strong"
        >
          {top.notes}
        </p>
      {:else}
        <p class="m-0 type-meta text-ink-subtle">{words.noNotes}</p>
      {/if}
    </section>
  {/if}
</div>
