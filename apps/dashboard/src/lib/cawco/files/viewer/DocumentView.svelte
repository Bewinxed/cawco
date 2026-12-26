<script lang="ts">
  /**
   * A Word document, its pages one under the other as a reader shows them
   * (@silurus/ooxml's DocxScrollViewer over a DocxDocument): its tracked
   * changes marked in their authors' colours with change bars in the
   * margin, its commented words tinted and marked, its words selectable.
   * Read, laid out and drawn in a worker of its own, the first pages as soon
   * as they stand, so a long document never holds the page. Its pages run on
   * under the viewer's floating head (`--side-room`), fitted to the width but
   * never past their own size, so words keep the size they were written at.
   * Two fingers zoom them from there (file-zoom.svelte.ts).
   *
   * The page under the view's top is counted in a capsule of glass over the
   * view's leading foot, as a deck's controls float (DeckView). Handed
   * `onEdit`, Edit text beside it opens a card with that page's paragraphs,
   * each a field that saves its words (TextLineField); a page scrolled to
   * brings its own.
   *
   * What the document holds to review (its tracked changes and its open
   * comments) goes up to the viewer (`onreview`), whose review pane lists
   * each in the house's look (ReviewPane): the library's own comment cards
   * are never drawn.
   */
  import {
    OFFICE_REVISION_TYPES,
    type OfficeParagraph,
    type OfficeRevisionType,
  } from "@cawco/core/office-edit";
  import { isOneOf } from "@cawco/core/one-of";
  import { fileCardWords } from "@cawco/core/words/file-viewer";
  import {
    DocxDocument,
    DocxScrollViewer,
    type DocxTextRunInfo,
    type HyperlinkTarget,
  } from "@silurus/ooxml/docx";
  import { untrack } from "svelte";
  import { on } from "svelte/events";
  import { BarGlass, BarItem } from "#lib/components/ui/bar-glass/index.js";
  import { EmptyState } from "#lib/components/ui/empty/index.js";
  import { Spinner } from "#lib/components/ui/spinner/index.js";
  import { IconPen } from "#lib/icons.js";
  import { frameSize } from "#lib/platform/frame-observer.js";
  import { failureWords } from "#lib/platform/hub-read.js";
  import type {
    DocChange,
    DocNote,
    DocReview,
    FilePlace,
    ReadOfficeText,
    SendEdit,
  } from "./file-viewer";
  import { zoomsViewer } from "./file-zoom.svelte";
  import { openLink } from "./open-link";
  import RisingCard from "./RisingCard.svelte";
  import TextLineField from "./TextLineField.svelte";

  let {
    bytes,
    onfail,
    ondrawn,
    onreview,
    onEdit,
    readText,
    place = $bindable({}),
  }: {
    bytes: ArrayBuffer;
    /** It could not be drawn: why. */
    onfail: (error: unknown) => void;
    /** It is drawn: the skeleton it stands behind goes. */
    ondrawn: () => void;
    /** What it holds to review, each time the document is read. */
    onreview?: (review: DocReview) => void;
    /** Saves a paragraph's words; none, and the document only reads. */
    onEdit?: SendEdit;
    /** The document's paragraphs an edit can change. */
    readText?: ReadOfficeText;
    /** The page it opens on, and its card, kept as the person moves. */
    place?: FilePlace;
  } = $props();

  /** The viewer's room round a page and between two, px: the house's `groups`. */
  const ROOM_PX = 16;

  /** Where the person stood when the document was last drawn: it opens there. */
  const start = untrack(() => ({
    page: place.page ?? 0,
    rising: place.rising,
    zoom: place.zoom ?? 1,
  }));
  const editor = $derived(onEdit && readText ? onEdit : null);

  let doc = $state.raw<DocxDocument | null>(null);
  /** Boxes as tall as the head's room and the foot glass's, read for the viewer's padding, which it takes in px. */
  let headRoom = $state<HTMLElement>();
  let footRoom = $state<HTMLElement>();
  let page = $state(0);
  let pages = $state(0);
  /** Every page is laid out: the count is the document's, not the pages so far. */
  let counted = $state(false);
  let editing = $state(
    untrack(() => Boolean(editor) && start.rising === "text")
  );

  $effect(() => {
    let live = true;
    let loaded: DocxDocument | null = null;
    DocxDocument.load(bytes.slice(0), {
      mode: "worker",
      onLayoutComplete: (error) => {
        if (live && error) {
          onfail(error);
        }
      },
      progressiveLayout: true,
      // The markup view: insertions and deletions drawn, each in its
      // author's colour, with the change bars in the margin.
      showTrackedChanges: true,
    })
      .then((opened) => {
        if (live) {
          loaded = opened;
          doc = opened;
          ondrawn();
        } else {
          opened.destroy();
        }
      })
      .catch((error: unknown) => {
        if (live) {
          onfail(error);
        }
      });
    return () => {
      live = false;
      doc = null;
      loaded?.destroy();
    };
  });

  /** The tracked changes the hub accepts and rejects. */
  const isEditable = (kind: string): kind is OfficeRevisionType =>
    isOneOf(OFFICE_REVISION_TYPES, kind);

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

  // The viewer hears what the document holds each time it is read: an edit's
  // read again keeps the last until the new one is in, so the pane stays.
  $effect(() => {
    const opened = doc;
    if (opened) {
      untrack(() =>
        onreview?.({ changes: changesOf(opened), comments: notesOf(opened) })
      );
    }
  });

  $effect(() => {
    place.page = page;
    place.rising = editing ? "text" : null;
  });

  const mount = (opened: DocxDocument) => (host: HTMLElement) => {
    const follow = (target: HyperlinkTarget) => {
      if (target.kind === "external") {
        openLink(target.url);
        return;
      }
      const at = opened.getBookmarkPage(target.ref);
      if (at !== undefined) {
        viewer.scrollToPage(at);
      }
    };
    /** The scale {@link fit} stood the pages at. */
    let fitted = 1;
    const viewer = DocxScrollViewer.fromDocument(host, opened, {
      background: "transparent",
      comments: { cards: false, markers: true },
      enableTextSelection: true,
      gap: ROOM_PX,
      onError: onfail,
      onHyperlinkClick: follow,
      onScaleChange: (scale) => {
        place.zoom = scale / fitted;
      },
      onVisiblePageChange: (top, total, complete) => {
        page = top;
        pages = total;
        counted = complete;
      },
      pageShadow: "0 0 0 1px var(--color-ui)",
      paddingBottom: untrack(() => footRoom?.offsetHeight ?? 0) + ROOM_PX,
      paddingTop: untrack(() => headRoom?.offsetHeight ?? 0) + ROOM_PX,
      refitOnResize: false,
    });
    // The viewer's own scroller (its wrapper's first box) is the one the
    // head's edge effect follows.
    host
      .querySelector(":scope > div > div")
      ?.classList.add("head-fade-scroller");
    /** The pages fitted to the viewer's width, at most their own size. */
    const fit = () => {
      viewer.fitWidth();
      if (viewer.getScale() > 1) {
        viewer.setScale(1);
      }
      fitted = viewer.getScale();
      place.zoom = 1;
    };
    untrack(() => {
      fit();
      if (start.zoom > 1) {
        viewer.setScale(fitted * start.zoom);
      }
      pages = viewer.pageCount;
      counted = viewer.layoutComplete;
      page = Math.min(start.page, Math.max(pages - 1, 0));
      if (page > 0) {
        viewer.scrollToPage(page);
      }
    });
    const sized = frameSize(
      (node: HTMLElement) => node.clientWidth,
      () => fit()
    )(host);
    const zoomed = zoomsViewer({
      least: () => fitted,
      // The page's box: over its canvas stand the words' own, to select.
      part: ":has(> canvas)",
      scale: () => viewer.getScale(),
    })(host);
    return () => {
      zoomed?.();
      sized?.();
      viewer.destroy();
    };
  };

  /* ------------------------------------------------- the words an edit changes */

  let paragraphs = $state.raw<OfficeParagraph[] | null>(null);
  let unread = $state<string | null>(null);
  $effect(() => {
    if (!(editing && readText) || untrack(() => paragraphs || unread)) {
      return;
    }
    let live = true;
    readText()
      .then((read) => {
        if (live && read.kind === "document") {
          ({ paragraphs } = read);
        }
      })
      .catch((error: unknown) => {
        if (live) {
          unread = failureWords(error);
        }
      });
    return () => {
      live = false;
    };
  });

  /** The parts of the file each of the library's stories is kept in. */
  const PARTS: Record<string, RegExp> = {
    body: /word\/document[^/]*\.xml$/u,
    endnote: /word\/endnotes\.xml$/u,
    footer: /word\/footer[^/]*\.xml$/u,
    footnote: /word\/footnotes\.xml$/u,
    header: /word\/header[^/]*\.xml$/u,
  };

  /** Each paragraph drawn on a page, in its order: its story, its path and its words. */
  const drawnOf = (runs: DocxTextRunInfo[]) => {
    const drawn = new Map<
      string,
      { path: string; story: string; words: string }
    >();
    for (const { source, text } of runs) {
      if (source) {
        const path = source.path.join();
        const key = `${source.story}/${source.storyInstance}/${path}`;
        const before = drawn.get(key)?.words ?? "";
        drawn.set(key, { path, story: source.story, words: before + text });
      }
    }
    return [...drawn.values()];
  };

  /** The paragraphs on the page under the view's top, as an edit names them; null while they are read. */
  let shown = $state.raw<OfficeParagraph[] | null>(null);
  $effect(() => {
    const opened = doc;
    const all = paragraphs;
    const at = page;
    if (!(editing && opened && all)) {
      return;
    }
    let live = true;
    opened
      .collectPageRuns(at)
      .then((runs) => {
        if (!live) {
          return;
        }
        const found = new Set<OfficeParagraph>();
        for (const { path, story, words } of drawnOf(runs)) {
          // The body's paragraphs share their paths with the file; a header
          // or a note is the one of its kind that says the same.
          const one = all.find(
            (each) =>
              PARTS[story]?.test(each.story) &&
              (story === "body"
                ? each.path.join() === path
                : each.text.trim() === words.trim())
          );
          if (one) {
            found.add(one);
          }
        }
        shown = [...found];
      })
      .catch((error: unknown) => {
        if (live) {
          onfail(error);
        }
      });
    return () => {
      live = false;
    };
  });
</script>

<div
  class="ooxml-house relative flex min-h-0 flex-1 flex-col"
  data-slot="document-view"
  {@attach (node) =>
    on(node, "keydown", (event) => {
      if (event.key === "Escape" && editing && !event.defaultPrevented) {
        event.preventDefault();
        event.stopPropagation();
        editing = false;
      }
    })}
>
  <div
    aria-hidden="true"
    class="pointer-events-none invisible absolute inset-x-0 top-0 h-side-room"
    bind:this={headRoom}
  ></div>
  <div
    aria-hidden="true"
    class="pointer-events-none invisible absolute inset-x-0 bottom-0 h-bar-band"
    bind:this={footRoom}
  ></div>
  {#if doc}
    <div class="absolute inset-0" {@attach mount(doc)}></div>
  {/if}
  {#if editing && editor}
    {const send = $derived(editor)}
    <RisingCard id="document-rising" label={fileCardWords.pageText}>
      {#if unread}
        <p class="m-0 type-meta text-danger" role="alert">{unread}</p>
      {:else if !shown}
        <p class="m-0 flex items-center gap-items type-meta text-tx-2">
          <Spinner aria-hidden="true" />{fileCardWords.readingText}
        </p>
      {:else if shown.length === 0}
        <EmptyState icon={IconPen} inline title={fileCardWords.noPageText} />
      {:else}
        <ul class="m-0 flex list-none flex-col gap-items p-0">
          {#each shown as one (`${one.story}:${one.path}:${one.text}`)}
            <li>
              <TextLineField
                edit={(next) => ({
                  kind: "docx-text",
                  story: one.story,
                  path: one.path,
                  was: one.text,
                  text: next,
                })}
                label={fileCardWords.pageText}
                onEdit={send}
                ontyping={(by) => {
                  place.typing = (place.typing ?? 0) + by;
                }}
                text={one.text}
              />
            </li>
          {/each}
        </ul>
      {/if}
    </RisingCard>
  {/if}
  {#if pages > 0}
    <!-- The page's place and what can be done on it, glass over the view's
         leading foot. -->
    <div
      class="absolute start-items bottom-items z-2 flex items-center gap-items"
      data-slot="document-tools"
    >
      <BarGlass form="group">
        <span
          aria-busy={!counted || undefined}
          class="self-center px-items type-meta num whitespace-nowrap text-tx"
          data-slot="page-count">{fileCardWords.pageOf(page + 1, pages)}</span
        >
      </BarGlass>
      {#if editor}
        <BarGlass form="group">
          <BarItem
            aria-controls={editing ? "document-rising" : undefined}
            data-slot="edit-text"
            icon={IconPen}
            label={fileCardWords.editText}
            onclick={() => {
              editing = !editing;
            }}
            pressed={editing}
          />
        </BarGlass>
      {/if}
    </div>
  {/if}
</div>
