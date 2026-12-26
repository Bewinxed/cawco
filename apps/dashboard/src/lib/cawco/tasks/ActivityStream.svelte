<script lang="ts" module>
  import type { CommentAttachment } from "@cawco/core/comments/attachment";
  import type { ExternalComment } from "@cawco/core/external-items";
  import type { HeldSends } from "@cawco/core/held-sends";

  /**
   * One line of a task's activity: a comment, or a change its file's
   * history holds. A change keys by its commit's sha: commit times are
   * whole seconds, so two people making the same change in one second (you
   * and a tracker's sync) share a time and words, never a key. A comment
   * has no id of its own (task-file.ts): it keys by its time, to the
   * millisecond, and its author.
   */
  export type ActivityLine =
    | {
        kind: "comment";
        key: string;
        at: number;
        who: string;
        text: string;
        /** What it carries (core words-with-files.ts). */
        attachments: CommentAttachment[];
        /** The person's own words: what they name is its chip. */
        yours: boolean;
        via: ExternalComment | null;
        /** What it waits for, no session having it yet (core held-sends.ts); null once one has. */
        waits: HeldSends | null;
      }
    | { kind: "change"; key: string; at: number; who: string; text: string };
  /** A line standing alone, or a run of changes folded under one row. */
  export type ActivityPiece =
    | { kind: "one"; line: ActivityLine }
    | { kind: "fold"; key: string; lines: ActivityLine[] };
</script>

<script lang="ts">
  /**
   * A task's activity as TaskActivity has put it in order: each comment and
   * change, a long run of changes folded (`pieces`), or `empty` where there
   * is none. Each top-level row is one of the list's rows its skeleton
   * repeats (`data-bones-row`). A comment no session has yet says so and
   * why under its words, as a page's does (NotSent); while they wait on Caw
   * his one switch stands under the last of them.
   */
  import { externalItemWords } from "@cawco/core/words/external-items";
  import { goesOnce } from "@cawco/core/words/held-sends";
  import MessageBody from "#lib/cawco/MessageBody.svelte";
  import NotSent from "#lib/cawco/NotSent.svelte";
  import CawWake from "#lib/cawco/project/CawWake.svelte";
  import AttachedGallery from "#lib/cawco/transcript/AttachedGallery.svelte";
  import ProviderLogo from "#lib/components/features/ProviderLogo.svelte";
  import * as Collapsible from "#lib/components/ui/collapsible/index.js";
  import { wellVariants } from "#lib/components/ui/well/index.js";
  import { IconChevronRight, IconHistory } from "#lib/icons.js";
  import { formatDistanceToNow } from "#lib/utils/time.js";

  let {
    pieces,
    empty,
    projectId,
  }: { pieces: ActivityPiece[]; empty: string; projectId: string } = $props();

  /** The last comment that waits on Caw. */
  const lastAsleep = $derived(
    pieces.findLast(
      (piece) =>
        piece.kind === "one" &&
        piece.line.kind === "comment" &&
        piece.line.waits?.cause === "asleep"
    )
  );

  const ago = (at: number) => formatDistanceToNow(new Date(at));
</script>

{#snippet asker(name: string)}
  <span data-slot="who" class="type-label text-size-inherit text-tx"
    >{name}</span
  >
{/snippet}

{#snippet when(at: number)}
  <time
    class="type-meta whitespace-nowrap text-tx-2"
    datetime={new Date(at).toISOString()}
    title={new Date(at).toLocaleString()}>{ago(at)}</time
  >
{/snippet}

{#snippet wake()}
  <CawWake {projectId} />
{/snippet}

{#snippet line(each: ActivityLine, row: boolean, wakes = false)}
  {#if each.kind === "comment"}
    <li
      data-bones-row={row || undefined}
      data-slot="comment"
      class={wellVariants({
        class: "flex flex-col gap-inside px-inset py-items",
      })}
    >
      <span
        class="mark-line flex flex-wrap items-baseline gap-x-items type-meta"
        >{@render asker(each.who)}
        {#if each.via}
          {const source = $derived(externalItemWords.source[each.via.source])}
          <a
            data-box
            data-slot="via"
            class="mark-line inline-flex items-center mark-inside self-center text-tx-2 no-underline hover:text-tx focus-inset"
            href={each.via.url}
            rel="noreferrer"
            target="_blank"
            title={externalItemWords.openOn(source)}
            ><ProviderLogo provider={each.via.source} size="meta" /><span
              >{source}</span
            ></a
          >
        {/if}
        {@render when(each.at)}
        {#if each.via?.editedAt}
          <span data-slot="edited" class="text-tx-2"
            >{externalItemWords.edited}</span
          >
        {/if}</span
      >
      <div
        data-slot="comment-text"
        class="min-w-0 type-body wrap-anywhere text-tx"
      >
        {#if each.text}
          <MessageBody said={each.yours} source={each.text} />
        {/if}
        <AttachedGallery
          attachments={each.attachments}
          of={`${each.who === "You" ? "your" : `${each.who}'s`} comment`}
        />
      </div>
      {#if each.waits}
        <NotSent
          held={each.waits}
          wake={wakes ? wake : undefined}
          why={goesOnce(each.waits)}
        />
      {/if}
    </li>
  {:else}
    <!-- mark-line: the glyph heads words that may wrap: it stands in a mark cell, one line tall, on the first line -->
    <li
      data-bones-row={row || undefined}
      data-slot="change"
      class="grid grid-cols-(--cols) items-box-start gap-items type-meta text-tx-2"
      style:--cols="var(--spacing-icon-16) minmax(0, 1fr) auto"
    >
      <span class="mark-cell"
        ><IconHistory aria-hidden="true" class="size-icon-16 text-tx-2" /></span
      >
      <span data-slot="what" class="min-w-0 wrap-anywhere"
        >{@render asker(each.who)}
        {each.text}</span
      >
      {@render when(each.at)}
    </li>
  {/if}
{/snippet}

{#if pieces.length === 0}
  <p class="type-meta text-tx-2">{empty}</p>
{:else}
  <ol class="m-0 flex list-none flex-col gap-items p-0">
    <!-- Comments are append-only: the hub puts back one taken out of the file by hand (tasks.ts strayComments). -->
    {#each pieces as piece (piece.kind === "one" ? piece.line.key : piece.key)}
      {#if piece.kind === "one"}
        {@render line(piece.line, true, piece === lastAsleep)}
      {:else}
        <li data-bones-row data-slot="fold">
          <Collapsible.Root>
            <Collapsible.Trigger class="group w-full" look="fold">
              <IconChevronRight
                data-chev
                aria-hidden="true"
                class="size-icon-16 flex-none motion-safe:transition-[transform] motion-safe:duration-(--duration-fast) motion-safe:ease-out group-state-open:transform-(--chev-turn)"
                style="--chev-turn: rotate(90deg)"
              />
              <span>{piece.lines.length} changes</span>
              <span class="ms-auto type-meta whitespace-nowrap text-tx-2"
                >{ago(piece.lines[0].at)} to {ago(
                  piece.lines.at(-1)?.at ?? piece.lines[0].at
                )}</span
              >
            </Collapsible.Trigger>
            <Collapsible.Content>
              <ol
                data-slot="inner"
                class="m-0 flex list-none flex-col gap-items pt-items pr-0 pb-0 pl-inset"
              >
                {#each piece.lines as each (each.key)}
                  {@render line(each, false)}
                {/each}
              </ol>
            </Collapsible.Content>
          </Collapsible.Root>
        </li>
      {/if}
    {/each}
  </ol>
{/if}
