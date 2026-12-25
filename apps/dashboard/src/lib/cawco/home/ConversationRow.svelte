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
  import { reasonShort, reasonWords } from "@cawco/core/artifact-needs";
  import { questionsOf } from "@cawco/core/question";
  import { plainReferences } from "@cawco/core/reference-faces";
  import { needsRowWords } from "@cawco/core/words/needs-rows";
  import { Button } from "#lib/components/ui/button/index.js";
  import Tip from "#lib/components/ui/tooltip/tip.svelte";
  import { IconMaximize } from "#lib/icons.js";
  import { dueText } from "#lib/platform/due-text.svelte.js";
  import { rowHref } from "../links";
  import CawWake from "../project/CawWake.svelte";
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

  /** Its newest ask, in the words it is asked: a question's question, a permission's summary, a page's ask, or, once he answered it, that no session has his answers yet and what they wait for. */
  const want = $derived.by(() => {
    const [newest] = item.items;
    if (!newest) {
      return "";
    }
    if (newest.kind === "artifact") {
      const [reason] = newest.pending;
      return reason?.waits ? reasonWords(reason) : newest.title;
    }
    return newest.isQuestion
      ? plainReferences(
          questionsOf(newest.request.toolName, newest.request.input)?.[0]
            ?.question ?? newest.ask
        )
      : newest.ask;
  });

  /** The page of it whose answers are held on its project (core held-sends.ts) and go by themselves, newest or not, and what they wait for. */
  const held = $derived(
    item.items
      .flatMap((one) =>
        one.kind === "artifact"
          ? one.pending.flatMap((reason) =>
              reason.waits ? [{ page: one, reason }] : []
            )
          : []
      )
      .at(0)
  );
  /** A page's answers no session has: its newest's as its reason is said; held ones' in full, or, the newest being theirs ({@link want} says so), which page's. */
  const notSent = $derived.by(() => {
    const [newest] = item.items;
    if (held) {
      return held.page === newest
        ? held.page.artifactTitle
        : reasonWords(held.reason);
    }
    const reason = newest?.kind === "artifact" ? newest.pending[0] : undefined;
    return reason?.notSent === undefined ? null : reasonShort(reason);
  });
  /** The project whose Caw, asleep, held answers wait on: his switch stands under the row. */
  const wakes = $derived(
    held?.reason.waits === "asleep" ? held.page.projectId : null
  );

  /** That answers in it weren't sent; how many wait, when more than one does; its project when the lane spans several; its machine when offline. */
  const meta = $derived(
    [
      notSent,
      item.waiting > 1 ? needsRowWords.waiting(item.waiting) : null,
      answers?.manyProjects && item.project ? item.project.name : null,
      item.stale ? "machine offline" : null,
    ].filter((fact) => fact !== null)
  );

  const href = $derived(rowHref(item.instanceId));

  /** Peek leaves the panel as choosing the row does: shut. */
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
    {#if wakes}
      <!-- A control over the row's cover, on a line of its own. -->
      <div
        class="relative col-start-2 col-end-4 row-4 mt-inside justify-self-start"
      >
        <CawWake projectId={wakes} />
      </div>
    {/if}
  {/snippet}
</NeedsRow>
