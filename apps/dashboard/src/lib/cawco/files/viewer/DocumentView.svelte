<script lang="ts">
  /**
   * A Word document, its pages one under the other as a reader shows them
   * (@silurus/ooxml's DocxScrollViewer over a DocxDocument, Rust parsed to
   * WebAssembly, drawn on canvas): its tracked changes marked in their
   * authors' colours with change bars in the margin, its commented words
   * tinted and marked, its words selectable. Pages are drawn as they near
   * the view, running on under the card's floating head as they scroll:
   * the viewer's scroller pads its top by the head's room and names the
   * timeline the head's scroll edge effect plays on (SideSurface). The
   * pages stand on the card's well with a hairline edge,
   * fitted to the card's width but never past their own size, so the words
   * keep the size they were written at on a wide card. The page under the
   * view's top is counted in a capsule of glass floating over the view's
   * leading foot, as a deck's controls float (DeckView), never a bar across
   * it; the scroller pads its foot by the same room as its top, so the last
   * page scrolls clear of the glass.
   *
   * The library's comment cards are never drawn: they stand outside the
   * fitted page in the library's own look. What the document holds to
   * review (its tracked changes and its open comments) goes up to the card
   * (`onreview`), whose review pane lists each in the house's look, with
   * Accept, Reject and Resolve where the card can edit (FileViewer,
   * ReviewPane).
   */
  import type { OfficeRevisionType } from "@cawco/core/file-viewer";
  import { fileCardWords } from "@cawco/core/words/file-viewer";
  import { DocxDocument, DocxScrollViewer } from "@silurus/ooxml/docx";
  import { untrack } from "svelte";
  import { BarGlass } from "#lib/components/ui/bar-glass/index.js";
  import { frameSize } from "#lib/platform/frame-observer.js";
  import { failureWords } from "#lib/platform/hub-read.js";
  import type { DocChange, DocNote, DocReview } from "./file-viewer";

  let {
    bytes,
    onfail,
    onreview,
  }: {
    bytes: ArrayBuffer;
    /** It could not be drawn: why. */
    onfail: (why: string) => void;
    /** What it holds to review, each time the document is read. */
    onreview?: (review: DocReview) => void;
  } = $props();

  /** The viewer's room either side of a page (its `gap`, which its side padding takes by default). */
  const SIDE_PX = 16;

  let doc = $state<DocxDocument | null>(null);
  /** A box the head's room tall (`--side-room`), read for the viewer's top and foot padding, which it takes in px. */
  let sideRoom = $state<HTMLElement>();
  let page = $state(0);
  let pages = $state(0);

  $effect(() => {
    let live = true;
    let loaded: DocxDocument | null = null;
    const open = async () => {
      const opened = await DocxDocument.load(bytes.slice(0));
      // The markup view: insertions and deletions drawn, each in its
      // author's colour, with the change bars in the margin.
      await opened.setLayoutView({ showTrackedChanges: true });
      return opened;
    };
    open().then(
      (opened) => {
        if (live) {
          loaded = opened;
          doc = opened;
        } else {
          opened.destroy();
        }
      },
      (error: unknown) => {
        if (live) {
          onfail(failureWords(error));
        }
      }
    );
    return () => {
      live = false;
      doc = null;
      loaded?.destroy();
    };
  });

  /** The tracked changes the hub accepts and rejects (core `OFFICE_REVISION_TYPES`). */
  const EDITABLE: readonly string[] = [
    "insertion",
    "deletion",
    "moveFrom",
    "moveTo",
  ] satisfies OfficeRevisionType[];
  const isEditable = (kind: string): kind is OfficeRevisionType =>
    EDITABLE.includes(kind);

  /**
   * Its tracked changes that can be accepted or rejected, each named as the
   * hub finds it: its type, author and words, and which it is among the
   * changes alike in all three, in document order.
   */
  const changesOf = (opened: DocxDocument): DocChange[] => {
    const all = opened.revisions;
    const alike = (one: (typeof all)[number]) =>
      `${one.kind}\u0000${one.author ?? ""}\u0000${one.text}`;
    const counts = new Map<string, number>();
    for (const one of all) {
      counts.set(alike(one), (counts.get(alike(one)) ?? 0) + 1);
    }
    const seen = new Map<string, number>();
    return all.flatMap((one, at) => {
      const { kind } = one;
      if (!(isEditable(kind) && one.text)) {
        return [];
      }
      const key = alike(one);
      const nth = (seen.get(key) ?? 0) + 1;
      seen.set(key, nth);
      return [
        {
          key: one.id ?? String(at),
          kind,
          author: one.author ?? null,
          date: one.date ?? null,
          text: one.text,
          nth,
          of: counts.get(key) ?? nth,
        },
      ];
    });
  };

  /** Its comments still open, oldest first; a reply after what it answers. */
  const notesOf = (opened: DocxDocument): DocNote[] =>
    opened.comments
      .filter((one) => !one.resolved)
      .map((one) => ({
        id: one.id,
        author: one.author ?? null,
        date: one.date ?? null,
        parentId: one.parentId ?? null,
        text: one.text,
      }));

  // The card hears what the document holds each time it is read: an edit's
  // read again keeps the last until the new one is in, so the pane stays.
  $effect(() => {
    const opened = doc;
    if (opened) {
      untrack(() =>
        onreview?.({ changes: changesOf(opened), comments: notesOf(opened) })
      );
    }
  });

  const mount = (opened: DocxDocument) => (host: HTMLElement) => {
    const viewer = DocxScrollViewer.fromDocument(host, opened, {
      comments: { cards: false, markers: true },
      enableTextSelection: true,
      background: "transparent",
      pageShadow: "0 0 0 1px var(--color-ui)",
      gap: SIDE_PX,
      paddingTop: untrack(() => sideRoom?.offsetHeight ?? 0) + SIDE_PX,
      paddingBottom: untrack(() => sideRoom?.offsetHeight ?? 0) + SIDE_PX,
      refitOnResize: false,
      onVisiblePageChange: (top, total) => {
        page = top + 1;
        pages = total;
      },
      onError: (error) => onfail(failureWords(error)),
    });
    // The viewer's own scroller (its wrapper's first box) is the one the
    // head's edge effect follows.
    host
      .querySelector(":scope > div > div")
      ?.classList.add("scroll-timeline-transcript-head");
    /** The pages fitted to the card's width, at most their own size. */
    const fit = () => {
      viewer.fitWidth();
      if (viewer.getScale() > 1) {
        viewer.setScale(1);
      }
    };
    untrack(() => {
      fit();
      pages = viewer.pageCount;
      page = Math.min(Math.max(page, 1), pages);
    });
    const sized = frameSize(
      (node: HTMLElement) => node.clientWidth,
      () => fit()
    )(host);
    return () => {
      sized?.();
      viewer.destroy();
    };
  };
</script>

<div class="flex min-h-0 flex-1 flex-col" data-slot="document-view">
  <div class="ooxml-house relative min-h-0 flex-1">
    <div
      aria-hidden="true"
      class="pointer-events-none invisible absolute inset-x-0 top-0 h-(--side-room)"
      bind:this={sideRoom}
    ></div>
    {#if doc}
      <div class="absolute inset-0" {@attach mount(doc)}></div>
    {/if}
    {#if pages > 0}
      <!-- The page's place, glass over the view's leading foot (DeckView's
           `deck-tools`: the same inset, the same capsule). -->
      <div class="absolute start-space-2 bottom-space-2 z-2 flex">
        <BarGlass flare="end" form="group">
          <span
            class="flex-none px-space-1 type-meta num whitespace-nowrap text-tx"
            data-slot="page-count">{fileCardWords.pageOf(page, pages)}</span
          >
        </BarGlass>
      </div>
    {/if}
  </div>
</div>
