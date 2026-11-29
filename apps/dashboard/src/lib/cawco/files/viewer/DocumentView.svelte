<script lang="ts">
  /**
   * A Word document, its pages one under the other as a reader shows them
   * (@silurus/ooxml's DocxScrollViewer over a DocxDocument, Rust parsed to
   * WebAssembly, drawn on canvas): its tracked changes marked in their
   * authors' colours with change bars in the margin, its commented words
   * tinted, its words selectable. Pages are drawn as they near the view.
   * The pages stand on the card's well with a hairline edge, fitted to the
   * card's width but never past their own size, so the words keep the size
   * they were written at on a wide card; the page under the view's top is
   * counted at the foot.
   *
   * Its comments stand where they read whole: as cards in the margin beside
   * the text they are on where the card holds the page at its own size and
   * the margin beside it; on a narrower card, as a list folded under the
   * pages (the library's margin stands outside the fitted page, and there
   * its cards ran past the card's edge at a fraction of their size).
   *
   * Handed `onEdit`, the foot lists the document's tracked changes too,
   * each with Accept and Reject, and each open comment thread carries
   * Resolve; the comments list stands on a wide card as well, beside the
   * margin's cards, since those draw no buttons. Each is one edit made on
   * the hub by Paper's packages; the document comes back drawn again.
   */
  import type { OfficeRevisionType } from "@cawco/core/file-viewer";
  import { fileCardWords } from "@cawco/core/words/file-viewer";
  import {
    type DocComment,
    type DocRevision,
    DocxDocument,
    DocxScrollViewer,
  } from "@silurus/ooxml/docx";
  import { untrack } from "svelte";
  import * as Collapsible from "#lib/components/ui/collapsible/index.js";
  import { IconChevronRight } from "#lib/icons.js";
  import { frameSize } from "#lib/platform/frame-observer.js";
  import { failureWords } from "#lib/platform/hub-read.js";
  import { formatTimestamp } from "#lib/utils/time.js";
  import type { OnOfficeEdit } from "./file-viewer";
  import ReviewAction from "./ReviewAction.svelte";

  let {
    bytes,
    onfail,
    onEdit,
  }: {
    bytes: ArrayBuffer;
    /** It could not be drawn: why. */
    onfail: (why: string) => void;
    /** Accepts or rejects a change, resolves a comment; none, and it only reads. */
    onEdit?: OnOfficeEdit;
  } = $props();

  /** CSS pixels per point. */
  const PX_PER_PT = 96 / 72;
  // @limit measured: the viewer's comment margin, 122.76px wide 5.26px past a page drawn at 0.438 (the parent's browser check at 390, 2026-11-29): 280px and 12px at the page's own size
  const MARGIN_PX = 292;
  /** The viewer's room either side of a page (its `gap`, which its side padding takes by default). */
  const SIDE_PX = 16;

  let doc = $state<DocxDocument | null>(null);
  let room = $state(0);
  let page = $state(0);
  let pages = $state(0);
  let commentsOpen = $state(false);
  let changesOpen = $state(false);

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

  /** Its comments still open, oldest first; a reply after what it answers. */
  const comments = $derived<readonly DocComment[]>(
    doc ? doc.comments.filter((one) => !one.resolved) : []
  );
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
  const changes = $derived.by(() => {
    const all: readonly DocRevision[] = doc ? doc.revisions : [];
    const alike = (one: DocRevision) =>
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
          author: one.author,
          date: one.date,
          text: one.text,
          nth,
          of: counts.get(key) ?? nth,
        },
      ];
    });
  });

  /** The widest page at its own size. */
  const pageWidth = $derived(
    doc && doc.pageCount > 0 ? doc.pageSize(0).widthPt * PX_PER_PT : 0
  );
  /** The card holds the page at its own size and the comments' margin beside it. */
  const inMargin = $derived(
    comments.length > 0 && room >= pageWidth + MARGIN_PX + 2 * SIDE_PX
  );

  const mount =
    (opened: DocxDocument, margin: boolean) => (host: HTMLElement) => {
      const viewer = DocxScrollViewer.fromDocument(host, opened, {
        comments: { cards: margin, markers: true },
        enableTextSelection: true,
        background: "transparent",
        pageShadow: "0 0 0 1px var(--color-border-hairline)",
        gap: SIDE_PX,
        paddingTop: SIDE_PX,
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
        if (margin || viewer.getScale() > 1) {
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
  <div
    class="ooxml-house relative min-h-0 flex-1"
    {@attach frameSize(
      (node: HTMLElement) => node.clientWidth,
      (next) => {
        room = next;
      }
    )}
  >
    {#if doc && room > 0}
      {#key inMargin}
        <div class="absolute inset-0" {@attach mount(doc, inMargin)}></div>
      {/key}
    {/if}
  </div>
  {#if onEdit && changes.length > 0}
    <Collapsible.Root bind:open={changesOpen}>
      <div
        class="flex-none border-t border-border-hairline bg-surface-raised px-space-3 py-space-1"
        data-slot="changes"
      >
        <Collapsible.Trigger class="group w-full" look="fold">
          <IconChevronRight
            aria-hidden="true"
            class="size-icon-sm flex-none transition-[transform] duration-(--duration-control) ease-out group-state-open:transform-(--chev-turn)"
            style="--chev-turn: rotate(90deg)"
          />
          <span>{fileCardWords.changes}</span>
          <span class="num text-ink-muted">{changes.length}</span>
        </Collapsible.Trigger>
        <Collapsible.Content fade reveal>
          <ol
            class="m-0 flex max-h-60 list-none flex-col gap-space-3 overflow-y-auto px-space-2 pt-space-1 pb-space-3"
          >
            {#each changes as change (change.key)}
              <li class="flex items-start gap-space-3" data-change={change.key}>
                <div
                  class="flex min-w-0 flex-1 flex-col gap-space-row"
                  id="doc-change-{change.key}"
                >
                  <span class="type-meta num text-ink-muted">
                    <span class="type-label text-ink-strong"
                      >{change.author ?? fileCardWords.someone}</span
                    >
                    {fileCardWords.changeKind(change.kind)}
                    {#if change.date}
                      · {formatTimestamp(new Date(change.date))}
                    {/if}
                  </span>
                  <p
                    class={[
                      "m-0 max-w-measure type-body whitespace-pre-wrap wrap-anywhere",
                      change.kind === "deletion" || change.kind === "moveFrom"
                        ? "text-ink-muted line-through"
                        : "text-ink-strong",
                    ]}
                  >
                    {change.text}
                  </p>
                </div>
                <ReviewAction
                  actions={[
                    {
                      label: fileCardWords.reject,
                      edit: {
                        kind: "docx-revision",
                        action: "reject",
                        revision: {
                          type: change.kind,
                          ...(change.author ? { author: change.author } : {}),
                          text: change.text,
                          nth: change.nth,
                          of: change.of,
                        },
                      },
                    },
                    {
                      label: fileCardWords.accept,
                      edit: {
                        kind: "docx-revision",
                        action: "accept",
                        revision: {
                          type: change.kind,
                          ...(change.author ? { author: change.author } : {}),
                          text: change.text,
                          nth: change.nth,
                          of: change.of,
                        },
                      },
                    },
                  ]}
                  describedby="doc-change-{change.key}"
                  {onEdit}
                />
              </li>
            {/each}
          </ol>
        </Collapsible.Content>
      </div>
    </Collapsible.Root>
  {/if}
  {#if comments.length > 0 && (onEdit || !inMargin)}
    <Collapsible.Root bind:open={commentsOpen}>
      <div
        class="flex-none border-t border-border-hairline bg-surface-raised px-space-3 py-space-1"
        data-slot="comments"
      >
        <Collapsible.Trigger class="group w-full" look="fold">
          <IconChevronRight
            aria-hidden="true"
            class="size-icon-sm flex-none transition-[transform] duration-(--duration-control) ease-out group-state-open:transform-(--chev-turn)"
            style="--chev-turn: rotate(90deg)"
          />
          <span>{fileCardWords.comments}</span>
          <span class="num text-ink-muted">{comments.length}</span>
        </Collapsible.Trigger>
        <Collapsible.Content fade reveal>
          <ol
            class="m-0 flex max-h-60 max-w-measure list-none flex-col gap-space-3 overflow-y-auto px-space-2 pt-space-1 pb-space-3"
          >
            {#each comments as comment (comment.id)}
              <li
                class={[
                  "flex items-start gap-space-3",
                  comment.parentId && "ps-space-4",
                ]}
                data-comment={comment.id}
              >
                <div
                  class="flex min-w-0 flex-1 flex-col gap-space-row"
                  id="doc-comment-{comment.id}"
                >
                  <span class="type-meta num text-ink-muted">
                    <span class="type-label text-ink-strong"
                      >{comment.author ?? fileCardWords.someone}</span
                    >
                    {#if comment.date}
                      {formatTimestamp(new Date(comment.date))}
                    {/if}
                  </span>
                  <p
                    class="m-0 max-w-measure type-body whitespace-pre-wrap text-ink-strong"
                  >
                    {comment.text}
                  </p>
                </div>
                {#if onEdit && !comment.parentId}
                  <ReviewAction
                    actions={[
                      {
                        label: fileCardWords.resolve,
                        edit: {
                          kind: "docx-comment",
                          action: "resolve",
                          comment: comment.id,
                        },
                      },
                    ]}
                    describedby="doc-comment-{comment.id}"
                    {onEdit}
                  />
                {/if}
              </li>
            {/each}
          </ol>
        </Collapsible.Content>
      </div>
    </Collapsible.Root>
  {/if}
  {#if pages > 0}
    <p
      class="m-0 flex-none border-t border-border-hairline px-space-5 py-space-2 type-meta num text-ink-muted"
      data-slot="page-count"
    >
      {fileCardWords.pageOf(page, pages)}
    </p>
  {/if}
</div>
