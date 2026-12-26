<script lang="ts">
  import { noticeWords } from "@cawco/core/words/notices";
  /**
   * CawCo's notices to the agent (core `CAWCO_NOTICE`: a leak, a carry-on,
   * a wake, a restart), drawn as CawCo's and never as the person's message:
   * a hairline across the column in the account line's place, with one line
   * set in its middle, the note glyph and what happened in plain words
   * (core words/notices.ts, written where the notice was made). A run of
   * them with no turn between is one row (rows.ts `noticeRunAt`): the
   * newest says what happened last, and "2 more" counts the rest.
   *
   * The line is a button. Open, the text the agent read hangs under it at
   * the text column, as a compaction's brief does; a run lists every notice
   * in order, each by its line with its text under it. What the reader
   * opened is kept per session by the row (`disclosureAt`), so a row the
   * list builds again comes back open. A notice the session has not read
   * yet stands at the queued presence, as a waiting send does; the person's
   * answer that waits for its session's machine names it, with the way to
   * change it, and one that ended unsent says why.
   */
  import { transcriptWords } from "@cawco/core/words/transcript";
  import { Button } from "#lib/components/ui/button/index.js";
  import { Unfold } from "#lib/components/ui/collapsible/index.js";
  import { IconChevronRight as IconChevron, IconInfo } from "#lib/icons.js";
  import MessageBody from "../MessageBody.svelte";
  import { removeSend } from "../stores/commands.svelte";
  import { commandRecord } from "../stores/ledger.svelte";
  import { disclosureAt } from "./disclosure.svelte";
  import type { Row } from "./rows";
  import { queuedUntilBack } from "./waiting-send.svelte";

  let { row }: { row: Extract<Row, { kind: "notices" }> } = $props();

  const newest = $derived(row.messages.at(-1));
  const line = $derived(newest?.metadata?.noteTitle ?? noticeWords.fallback);
  const more = $derived(row.messages.length - 1);
  const waiting = $derived(newest?.state === "pending");
  /** What an answer of the person's waits for while its session's machine is away. */
  const until = $derived(queuedUntilBack(newest));
  /** Why it ended unsent. */
  const unsent = $derived(
    newest?.state === "failed" ? newest.metadata?.sendFailed : undefined
  );
  /** The take-back on its way, by its command: the question stands over the composer again once it lands (hub asks.ts `takenBack`). */
  let takingId = $state<string | null>(null);
  const taking = $derived(takingId ? commandRecord(takingId) : null);
  function takeBack(): void {
    if (newest) {
      takingId = removeSend(newest);
    }
  }
  const disclosed = $derived(
    disclosureAt(row.messages[0]?.instanceId ?? "", row.key)
  );
  const open = $derived(disclosed.get());

  /**
   * The reader opened it: the transcript lets go of the tail, so the row
   * they pressed holds its place and what folds under it opens downward
   * (Transcript's `onrevealstart`), as a compaction's brief does.
   */
  function opening(event: Event): void {
    event.currentTarget?.dispatchEvent(
      new CustomEvent("revealstart", { bubbles: true })
    );
  }
</script>

<div
  data-messages={row.messages.map((one) => one.id).join(" ")}
  data-notice-run={row.messages.length}
  data-open={open || undefined}
  data-waiting={waiting || undefined}
  class="group/notice mt-items mb-inside data-waiting:opacity-70"
>
  <button
    aria-expanded={open}
    class="select-none flex items-center gap-items w-full min-h-control-sm p-0 rounded-xs type-meta text-tx-2 focus-inset hitbox pointer-coarse:hitbox:touch-area"
    onclick={() => disclosed.set(!open)}
    type="button"
  >
    <span class="h-px flex-1 min-w-0 bg-ui-2"></span>
    <span
      class="inline-flex items-center gap-items min-w-0 whitespace-nowrap mark-line"
      ><span data-slot="mark" class="inline-flex items-center" data-box
        ><IconInfo aria-hidden="true" class="flex-none size-icon-16" /></span
      >
      <span data-slot="words" class="min-w-0 overflow-clip text-ellipsis num"
        >{line}</span
      >
      {#if more > 0}
        <span data-slot="more" class="ms-inside flex-none text-tx-2 num"
          >{noticeWords.more(more)}</span
        >
      {/if}
      <span data-slot="chev" class="inline-flex flex-none" data-box
        ><IconChevron
          aria-hidden="true"
          class="size-icon-16 group-data-open/notice:rotate-90 motion-safe:transition-[rotate] motion-safe:duration-(--duration-base) motion-safe:ease-in-out"
        /></span
      ></span
    >
    <span class="h-px flex-1 min-w-0 bg-ui-2"></span>
  </button>
  {#if until}
    <!-- Under its line, where a phone's width leaves the answer its own. -->
    <div
      data-slot="until"
      class="flex flex-wrap items-center justify-center gap-x-items type-meta text-tx-2"
    >
      <span>{until}</span>
      {#if newest?.metadata?.sendKept}
        <Button
          data-slot="action"
          label={transcriptWords.changeAnswer}
          onclick={takeBack}
          pending={!!taking && taking.stage !== "failed"}
          pendingLabel="Taking it back…"
          size="xs"
          variant="ghost"
        />
      {/if}
    </div>
  {/if}
  {#if unsent || taking?.stage === "failed"}
    <p
      data-slot="reason"
      class="m-0 text-center text-pretty type-meta text-danger"
      role="status"
    >
      {unsent
        ? `${transcriptWords.answerNotSent} ${unsent}`
        : (taking?.reason ?? "")}
    </p>
  {/if}
  {#if open}
    <!-- What the agent read, at the text column where a brief opens: one
         notice's text, or every notice of the run in order, each by its
         line with its text under it. -->
    <Unfold onintrostart={opening}
      ><div
        data-slot="transcript-brief"
        class="ms-x-text pt-inside"
        data-state="open"
      >
        <p data-slot="sent" class="mb-inside type-meta text-tx-2">
          {noticeWords.sent}
        </p>
        {#if row.messages.length === 1}
          <div data-slot="notice-text" class="min-w-0 wrap-anywhere">
            <MessageBody source={newest?.content ?? ""} />
          </div>
        {:else}
          <ol data-slot="notice-list" class="grid gap-items">
            {#each row.messages as one (one.id)}
              <li data-slot="notice" class="min-w-0">
                <span
                  data-slot="words"
                  class="block type-meta text-tx-2 wrap-anywhere text-pretty num"
                  >{one.metadata?.noteTitle ?? noticeWords.fallback}</span
                >
                <div data-slot="notice-text" class="min-w-0 wrap-anywhere">
                  <MessageBody source={one.content} />
                </div>
              </li>
            {/each}
          </ol>
        {/if}
      </div></Unfold
    >
  {/if}
</div>
