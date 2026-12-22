<script lang="ts">
  /**
   * A conversation with things waiting on you in it, as a row of Caw's
   * panel (home `ConversationItem`): its session's mark, its name and how
   * long its newest ask has waited, that ask in the words it is asked, that
   * its answers weren't sent when no session took them, and, when more than
   * one waits, how many. A press opens the conversation with
   * that ask up on its composer, which holds every ask and pick of the
   * conversation and its delegates (home/chat-asks); with no answers
   * provided (a bench), it opens the conversation. In the wide layout its
   * title line ends in Peek: the conversation's tail, read before answering.
   *
   * The project is named only when the lane spans several, the machine
   * only when every ask in it waits on one offline, dimmed as a stale row is.
   */
  import { notSentOf, reasonShort } from "@cawco/core/artifact-needs";
  import { questionsOf } from "@cawco/core/question";
  import { needsRowWords } from "@cawco/core/words/needs-rows";
  import { Button } from "#lib/components/ui/button/index.js";
  import Tip from "#lib/components/ui/tooltip/tip.svelte";
  import { IconMaximize } from "#lib/icons.js";
  import { dueText } from "#lib/platform/due-text.svelte.js";
  import { rowHref } from "../links";
  import SessionMark from "../SessionMark.svelte";
  import { sessionMarkOf } from "../session-status";
  import { waitSpan } from "../span";
  import type { ConversationItem } from "./home-state.svelte";
  import NeedsMeta from "./NeedsMeta.svelte";
  import NeedsRow from "./NeedsRow.svelte";
  import { answersHere } from "./needs-answer.svelte";
  import { openPeek, peekable, peekTipOff } from "./peek.svelte";

  let {
    item,
    stale,
    onchoose,
  }: {
    item: ConversationItem;
    /** The hub is not live: the row stands dimmed. */
    stale: boolean;
    /** The row was chosen: it opens, and the panel closes. */
    onchoose: () => void;
  } = $props();

  const answersOf = answersHere();
  const answers = $derived(answersOf());

  /** Its newest ask, in the words it is asked: a question's question, a permission's summary, a page's ask. */
  const want = $derived.by(() => {
    const [newest] = item.items;
    if (!newest) {
      return "";
    }
    if (newest.kind === "artifact") {
      return newest.title;
    }
    return newest.isQuestion
      ? (questionsOf(newest.request.toolName, newest.request.input)?.[0]
          ?.question ?? newest.ask)
      : newest.ask;
  });

  /** Its newest ask is a page whose answers no session took: said as its reason is. */
  const notSent = $derived.by(() => {
    const [newest] = item.items;
    const reason =
      newest?.kind === "artifact" && notSentOf(newest.pending) !== null
        ? newest.pending[0]
        : undefined;
    return reason ? reasonShort(reason) : null;
  });

  /** That its newest wasn't sent; how many wait, when more than one does; its project when the lane spans several; its machine when offline. */
  const meta = $derived(
    [
      notSent,
      item.waiting > 1 ? needsRowWords.waiting(item.waiting) : null,
      answers?.manyProjects && item.project ? item.project.name : null,
      item.stale ? "machine offline" : null,
    ].filter((fact) => fact !== null)
  );

  const href = $derived(rowHref(item.instanceId));

  /** Peek leaves the panel as choosing the row does: shut where it is a card, standing where it is the column. */
  function peekHere(): void {
    onchoose();
    openPeek({ viewId: item.instanceId, href, title: item.title });
  }
</script>

<NeedsRow
  held={stale || item.stale}
  href={answers ? undefined : href}
  kind="conversation"
  {onchoose}
  onpress={answers ? () => answers.press(item) : undefined}
  peek={peekable()}
  share="pane:{item.instanceId}"
  title={item.title}
  {want}
  wait={dueText(item.raisedAt, waitSpan)}
>
  {#snippet lead()}
    <SessionMark {...sessionMarkOf(item.instanceId)} />
  {/snippet}
  {#snippet end()}
    {#if peekable()}
      <!-- The first line's trailing cell, always shown, as a notice's ✕
           stands in the same panel (NoticeRow). -->
      <span data-slot="end" class="absolute end-inside top-items flex">
        <Tip disabled={peekTipOff()} label="Peek">
          {#snippet children(tip)}
            <Button
              data-needs-peek
              {...tip}
              aria-label="Peek {item.title}"
              layout="desk"
              onclick={peekHere}
              ring="inset"
              size="icon-xs"
              tone="quiet"
              variant="ghost"
            >
              <IconMaximize
                aria-hidden="true"
                class="size-icon-16 coarse:size-icon-20"
              />
            </Button>
          {/snippet}
        </Tip>
      </span>
    {/if}
  {/snippet}
  {#snippet below()}
    {#if meta.length > 0}
      <NeedsMeta facts={meta} />
    {/if}
  {/snippet}
</NeedsRow>
