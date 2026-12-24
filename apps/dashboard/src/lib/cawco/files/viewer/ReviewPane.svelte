<script lang="ts">
  /**
   * What a Word document holds to review (DocumentView `onreview`): in a
   * card hung from the head's Review on a desk, in a sheet on a phone
   * (FileViewer). The kit's segmented tabs switch between Changes and Comments, each counted. A change is
   * its author, what it did and when, then its words, struck through where
   * they were taken out; a comment is its author and when, then its words,
   * a reply set in under what it answers. Handed `onEdit`, each change
   * carries Reject and Accept and each thread Resolve (ReviewAction), and
   * the document comes back drawn again; without it the pane only reads.
   */
  import { fileCardWords as words } from "@cawco/core/words/file-viewer";
  import { EmptyState } from "#lib/components/ui/empty/index.js";
  import * as Tabs from "#lib/components/ui/tabs/index.js";
  import { IconChat, IconPen } from "#lib/icons.js";
  import { formatTimestamp } from "#lib/utils/time.js";
  import type { DocChange, DocReview, SendEdit } from "./file-viewer";
  import ReviewAction from "./ReviewAction.svelte";

  let {
    review,
    onEdit,
    tab = $bindable("changes"),
  }: {
    review: DocReview;
    /** Accepts or rejects a change, resolves a comment; none, and it only reads. */
    onEdit?: SendEdit;
    /** The list on show. */
    tab?: string;
  } = $props();

  const uid = $props.id();

  /** A change as the hub names it, for the edit that accepts or rejects it. */
  const revisionOf = (change: DocChange) => ({
    type: change.kind,
    ...(change.author ? { author: change.author } : {}),
    text: change.text,
    nth: change.nth,
    of: change.of,
  });

  const struck = (change: DocChange) =>
    change.kind === "deletion" || change.kind === "moveFrom";
</script>

<!-- Who and when on one line: the author in the label role, the rest in
     meta, kept apart by room alone; the time at the line's end. -->
{#snippet byline(
  author: string | null,
  what: string | null,
  date: string | null
)}
  <div class="flex min-w-0 items-baseline gap-items">
    <span class="min-w-0 truncate type-label text-tx"
      >{author ?? words.someone}</span
    >
    {#if what}
      <span class="flex-none type-meta text-tx-2">{what}</span>
    {/if}
    {#if date}
      <time class="ms-auto flex-none type-meta num text-tx-2" datetime={date}
        >{formatTimestamp(new Date(date))}</time
      >
    {/if}
  </div>
{/snippet}

<div class="flex min-h-0 flex-1 flex-col" data-slot="review-pane">
  <div class="flex-none px-inset pt-inset pb-items">
    <Tabs.Root bind:value={tab}>
      <Tabs.List aria-label={words.review} fill>
        <Tabs.Trigger id="{uid}-changes" value="changes">
          <span>{words.changes}</span>
          {#if review.changes.length > 0}
            <span class="num text-tx-2">{review.changes.length}</span>
          {/if}
        </Tabs.Trigger>
        <Tabs.Trigger id="{uid}-comments" value="comments">
          <span>{words.comments}</span>
          {#if review.comments.length > 0}
            <span class="num text-tx-2">{review.comments.length}</span>
          {/if}
        </Tabs.Trigger>
      </Tabs.List>
    </Tabs.Root>
  </div>
  <div
    aria-labelledby="{uid}-{tab}"
    class="flex min-h-0 flex-1 flex-col overflow-y-auto fold-room-0"
    role="tabpanel"
  >
    {#if tab === "changes" && review.changes.length === 0}
      <div class="px-inset py-items">
        <EmptyState icon={IconPen} inline title={words.noChanges} />
      </div>
    {:else if tab === "changes"}
      <ol class="m-0 flex list-none flex-col p-0">
        {#each review.changes as change (change.key)}
          <li
            class="flex flex-col gap-items border-t border-ui px-inset py-items"
            data-change={change.key}
          >
            <div
              class="flex min-w-0 flex-col gap-inside"
              id="{uid}-change-{change.key}"
            >
              {@render byline(
                change.author,
                words.changeKind(change.kind),
                change.date
              )}
              <p
                class={[
                  "m-0 type-body whitespace-pre-wrap wrap-anywhere",
                  struck(change) ? "text-tx-2 line-through" : "text-tx",
                ]}
              >
                {change.text}
              </p>
            </div>
            {#if onEdit}
              <ReviewAction
                actions={[
                  {
                    label: words.reject,
                    edit: {
                      kind: "docx-revision",
                      action: "reject",
                      revision: revisionOf(change),
                    },
                  },
                  {
                    label: words.accept,
                    edit: {
                      kind: "docx-revision",
                      action: "accept",
                      revision: revisionOf(change),
                    },
                  },
                ]}
                describedby="{uid}-change-{change.key}"
                {onEdit}
              />
            {/if}
          </li>
        {/each}
      </ol>
    {:else if review.comments.length === 0}
      <div class="px-inset py-items">
        <EmptyState icon={IconChat} inline title={words.noComments} />
      </div>
    {:else}
      <ol class="m-0 flex list-none flex-col p-0">
        {#each review.comments as comment (comment.id)}
          <li
            class={[
              "flex flex-col gap-items border-t border-ui px-inset py-items",
              comment.parentId && "ps-sections",
            ]}
            data-comment={comment.id}
          >
            <div
              class="flex min-w-0 flex-col gap-inside"
              id="{uid}-comment-{comment.id}"
            >
              {@render byline(comment.author, null, comment.date)}
              <p
                class="m-0 type-body whitespace-pre-wrap wrap-anywhere text-tx"
              >
                {comment.text}
              </p>
            </div>
            {#if onEdit && !comment.parentId}
              <ReviewAction
                actions={[
                  {
                    label: words.resolve,
                    edit: {
                      kind: "docx-comment",
                      action: "resolve",
                      comment: comment.id,
                    },
                  },
                ]}
                describedby="{uid}-comment-{comment.id}"
                {onEdit}
              />
            {/if}
          </li>
        {/each}
      </ol>
    {/if}
  </div>
</div>
