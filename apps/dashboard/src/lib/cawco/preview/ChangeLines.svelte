<script lang="ts" module>
  /** One line of what an update changed: what it is, its words before and now, a move, its revision, how often. */
  export interface ChangeLine {
    after: string;
    /** Where pressing the line goes on the page, for a line that steps there (the rail's unasked row). */
    anchor?: string;
    before?: string;
    /** Lines before this one that were let go. */
    earlier?: number;
    element: string;
    moved?: { after: string; before: string };
    revision?: number;
    times?: number;
  }
</script>

<script lang="ts">
  /**
   * What changed for one comment (the owner's pick, B: change lines in each
   * thread), as an activity log says it: one line per element,
   * `↻ <element> <before> → <after>` with its revision, under the agent's
   * reply in the thread (its card, the phone's foot sheet) and under the
   * comment's row in the rail's To check. A thing put in has no before; a
   * move says what it came after, then and now. A comment whose element
   * changed with no answer says so first and offers Ask again, which
   * delivers the comment to the session again. A line that `step`s is a
   * press that brings its spot out on the page.
   *
   * A line's words (its before and after, whole as the hub keeps them) stand
   * in three lines at most; one whose words run past them says so with More
   * at its foot, which opens the line in place to every word, and Less
   * folds it again. Nothing it says is out of reach.
   */
  import { commentWords } from "@cawco/core/words/comments";
  import { previewWords } from "@cawco/core/words/preview";
  import type { Attachment } from "svelte/attachments";
  import { SvelteSet } from "svelte/reactivity";
  import { Button } from "#lib/components/ui/button/index.js";
  import { highlight } from "#lib/components/ui/highlight/highlight.svelte.js";
  import { IconRefresh } from "#lib/icons.js";
  import { frameObserver } from "#lib/platform/frame-observer.js";

  let {
    lines,
    unanswered = false,
    asking = false,
    onask,
    step,
    inset = "card",
  }: {
    /** One per element and revision, oldest first. */
    lines: ChangeLine[];
    /** Its element changed and the agent never answered it. */
    unanswered?: boolean;
    /** Ask again is on its way. */
    asking?: boolean;
    /** Ask again pressed; none, no Ask again. */
    onask?: () => void;
    /** Each line a press that brings its spot out. */
    step?: (anchor: string) => void;
    /** In a pin's card, or under a rail row, on its words' column. */
    inset?: "card" | "rail";
  } = $props();

  /** The lines opened to every word, by place. */
  const opened = new SvelteSet<number>();
  /** The lines whose words run past their three lines, by place. */
  const clipped = new SvelteSet<number>();
  /** Line `at`'s words: whether they run past the lines they stand in, read as they lay out and in the next frame after any change. */
  const measured =
    (at: number): Attachment<HTMLElement> =>
    (node) => {
      const read = () => {
        if (node.scrollHeight > node.clientHeight + 1) {
          clipped.add(at);
        } else if (!opened.has(at)) {
          clipped.delete(at);
        }
      };
      read();
      const watch = frameObserver(read);
      watch.observe(node);
      return () => watch.disconnect();
    };
</script>

{#snippet said(line: ChangeLine, at: number)}
  <span
    class="min-w-0 flex-1 text-pretty wrap-anywhere not-data-open:line-clamp-3"
    data-box
    data-open={opened.has(at) || undefined}
    data-slot="change-words"
    {@attach measured(at)}
  >
    <span class="font-medium text-tx">{line.element}</span>
    {#if line.moved}
      <span class="text-tx-2"
        >{commentWords.moved(line.moved.before, line.moved.after)}.</span
      >
    {/if}
    {#if line.before === undefined}
      <span class="text-tx-2">{commentWords.added}</span>
    {:else if line.before !== line.after}
      <span class="sr-only">{previewWords.changedFrom}</span>
      <span
        class="text-tx-2 line-through decoration-tx-2"
        data-slot="change-before">{line.before}</span
      >
      <span aria-hidden="true" class="text-tx-2">→</span>
      <span class="sr-only">{previewWords.changedTo}</span>
    {/if}
    <span class="text-tx" data-slot="change-after">{line.after}</span>
  </span>
  {#if line.revision !== undefined}
    <span class="flex-none text-tx-2 num" data-slot="change-revision"
      >{commentWords.revision(
        line.revision
      )}{#if line.times && line.times > 1}<span class="ms-space-3"
          >{commentWords.times(line.times)}</span
        >{/if}</span
    >
  {/if}
{/snippet}

<!-- Under a rail row its lines stand on the row's words column: past the pill's cell and its gap. -->
<div
  class="flex min-w-0 gap-space-3 data-[inset=rail]:px-space-2 data-[inset=rail]:pb-space-2"
  data-inset={inset}
  data-slot="change-lines"
>
  {#if inset === "rail"}
    <span aria-hidden="true" class="w-row-compact flex-none"></span>
  {/if}
  <div
    class="flex min-w-0 flex-1 flex-col gap-space-1"
    {@attach highlight({ rows: "li > button" })}
  >
    {#if unanswered}
      <p class="m-0 text-caution type-meta" data-slot="no-answer">
        {commentWords.changedNoAnswer}
      </p>
    {/if}
    {#if lines[0]?.earlier}
      <p class="m-0 text-tx-2 type-meta" data-slot="earlier-lines">
        {commentWords.earlierLines(lines[0].earlier)}
      </p>
    {/if}
    <ul class="m-0 flex list-none flex-col gap-space-1 p-0">
      {#each lines as line, at (`${line.element}-${line.revision}-${at}`)}
        <li class="min-w-0" data-slot="change-line">
          {#if step && line.anchor}
            {@const anchor = line.anchor}
            <button
              class="press-tint flex w-full min-w-0 items-start gap-space-1 rounded-xs border-none bg-transparent p-0 text-start type-meta mark-line"
              onclick={() => step(anchor)}
              type="button"
            >
              <span aria-hidden="true" class="mark-cell text-success"
                ><IconRefresh class="size-icon-16" /></span
              >
              {@render said(line, at)}
            </button>
          {:else}
            <span
              class="flex min-w-0 items-start gap-space-1 type-meta mark-line"
            >
              <span aria-hidden="true" class="mark-cell text-success"
                ><IconRefresh class="size-icon-16" /></span
              >
              {@render said(line, at)}
            </span>
          {/if}
          {#if clipped.has(at) || opened.has(at)}
            <!-- The line's words past its three lines, opened in place. -->
            <div class="flex justify-end">
              <Button
                aria-expanded={opened.has(at)}
                data-slot="change-more"
                onclick={() => {
                  if (opened.has(at)) {
                    opened.delete(at);
                  } else {
                    opened.add(at);
                  }
                }}
                ring="inset"
                size="xs"
                variant="link"
              >
                {opened.has(at) ? commentWords.less : commentWords.more}
              </Button>
            </div>
          {/if}
        </li>
      {/each}
    </ul>
    {#if unanswered && onask}
      <div class="flex justify-end">
        <Button
          data-slot="ask-again"
          icon={IconRefresh}
          label={commentWords.askAgain}
          onclick={onask}
          pending={asking}
          pendingLabel={commentWords.askingAgain}
          size="sm"
          variant="neutral"
        />
      </div>
    {/if}
  </div>
</div>
