<script lang="ts">
  import { detach } from "@cawco/core/detach";
  import { commonWords } from "@cawco/core/words/common";
  import { sessionCardWords as words } from "@cawco/core/words/session-card";
  import { waitWords } from "@cawco/core/words/waits";
  /**
   * A session's card, as the house hover panel (HoverPanel) draws it beside
   * the session's row (SessionHover) or its chip in written words
   * (SessionReference). Its title stands whole, small and muted: which
   * session this is. Its live mark at the card's top corner says the state.
   *
   * Under it, what the session waits on the person for, answered right here
   * (the ask card itself, Prompt; a page's pick opens where it is decided),
   * or why it failed; then the last thing it said, whole, as its
   * conversation draws it, its headings no larger than the question. What it
   * asks, or why it failed, is the one line in the label's weight: it is
   * read first.
   *
   * Several things waiting are gone through one at a time, in the order the
   * conversation's composer takes them, by the control that ends a
   * composer's ask (AskHeadControls), beside the mark. Answered, the next
   * comes up in its place, and the keys stay in the card.
   *
   * `open`, when given, is where the card's "Open session" action goes.
   */
  import { tick, untrack } from "svelte";
  import { AgentMark } from "#lib/components/ui/agent-mark/index.js";
  import { Button, claimPrimary } from "#lib/components/ui/button/index.js";
  import { Facts } from "#lib/components/ui/facts/index.js";
  import sessionCardSaidBones from "#lib/components/ui/skeleton/bones/session-card-said.bones.json";
  import SkeletonOf from "#lib/components/ui/skeleton/skeleton-of.svelte";
  import { track } from "#lib/platform/track.js";
  import { conversationHref } from "./links";
  import MessageBody from "./MessageBody.svelte";
  import PermissionSummary from "./PermissionSummary.svelte";
  import {
    sessionAnswer,
    sessionFacts,
    sessionTitle,
  } from "./session-names.svelte";
  import {
    sessionAgentMark,
    sessionStatus,
    statusWord,
  } from "./session-status";
  import { asksStore } from "./stores/asks.svelte";
  import { boardStore, isFailed } from "./stores/board.svelte";
  import { submitCommand } from "./stores/commands.svelte";
  import { needsStore } from "./stores/needs.svelte";
  import { openAsksStore } from "./stores/open-asks.svelte";
  import { type BlockedRequest, sessionsStore } from "./stores/sessions.svelte";
  import { readTranscript } from "./stores/transcript-reads.svelte";
  import { workItemsStore } from "./stores/work-items.svelte";
  import AskHeadControls from "./transcript/AskHeadControls.svelte";
  import { focusIsLoose } from "./transcript/composer-stack.svelte";
  import Prompt from "./transcript/Prompt.svelte";

  const primary = claimPrimary();

  let { id, open }: { id: string; open?: string } = $props();

  const branch = $derived(sessionsStore.session(id));
  const row = $derived(boardStore.instanceIndex.byId.get(id));
  /** Its harness's live mark, playing its state. */
  const mark = $derived(sessionAgentMark(id));

  /** One thing waiting on the person: a parked ask, or a page's open pick. */
  interface Waiting {
    /** The session that asked. */
    asker: string;
    at: number;
    /** The delegate that asked, by name; null for the session itself. */
    from: string | null;
    id: string;
    /** A page's: what the person does there, and where it opens. */
    page: { ask: string; href: string } | null;
    /** An ask's: it, and the machine its answer goes to. */
    parked: BlockedRequest | null;
  }
  const askerOf = (asker: string): string | null =>
    asker === id ? null : (sessionTitle(asker) ?? null);
  /** Everything waiting in it, its delegates' too: the asks that hold a turn still first, then the picks, each oldest first. */
  const waiting = $derived.by((): Waiting[] => {
    const asks = openAsksStore.of(id).flatMap((one): Waiting[] =>
      one.kind === "request"
        ? [
            {
              asker: one.request.instanceId,
              at: one.request.request.raisedAt ?? 0,
              from: askerOf(one.request.instanceId),
              id: one.id,
              page: null,
              parked: one.request,
            },
          ]
        : []
    );
    // By their pages, as the row's mark and Needs you count them.
    const picks = needsStore.artifactNeedsOpen
      .filter(
        ({ instanceId }) =>
          instanceId === id || asksStore.conversationOf(instanceId) === id
      )
      .map((need): Waiting => ({
        asker: need.instanceId,
        at: need.raisedAt,
        from: askerOf(need.instanceId),
        id: need.artifactId,
        page: need,
        parked: null,
      }));
    const oldest = (one: Waiting, other: Waiting) => one.at - other.at;
    return [...asks.toSorted(oldest), ...picks.toSorted(oldest)];
  });
  /** Where the person stands among them: the one they turned to, and its place, which the next takes once it is answered. */
  let stand = $state.raw({ id: "", place: 0 });
  const place = $derived.by(() => {
    const at = waiting.findIndex((one) => one.id === stand.id);
    return at < 0 ? Math.min(stand.place, waiting.length - 1) : at;
  });
  const ask = $derived(waiting.at(place) ?? null);
  const run = {
    bring: (to: string): boolean => {
      const at = waiting.findIndex((one) => one.id === to);
      if (at >= 0) {
        stand = { id: to, place: at };
      }
      return at >= 0;
    },
    get ids() {
      return waiting.map((one) => one.id);
    },
  };
  /** The one the card came up with; any after it fades up in its place. */
  const first = untrack(() => ask?.id);
  /** Signed in on its card in the session, which is where its button goes. */
  const signsIn = $derived(Boolean(ask?.parked?.request.connectAsk));

  let card = $state<HTMLElement>();
  /** The keys are in the ask, or were as its pressed control went busy, which drops the focus on the page. */
  let answered = false;
  // That ask is over: a question after it takes the keys (Prompt), and
  // after anything else the card itself does.
  $effect(() => {
    track(ask?.id);
    if (!answered) {
      return;
    }
    answered = false;
    detach(
      tick().then(() => {
        if (focusIsLoose(document.activeElement, card)) {
          card?.focus();
        }
      }),
      "the keys stay in the card"
    );
  });

  /** Why it failed: a delegate's work item's reason, else its process's own. */
  const failure = $derived.by(() => {
    if (!(row && isFailed(row))) {
      return null;
    }
    const item = workItemsStore.workItemFor(id);
    const why =
      item?.state === "failed" ? item.firstLines.error : row.lastError;
    return why || words.failedUnsaid;
  });

  /** Whose words stand under what waits: the session that asked, so they say what its question is about. */
  const speaker = $derived(ask?.asker ?? id);
  const speaking = $derived(sessionsStore.session(speaker));
  $effect(() => {
    if (speaker !== id && !speaking?.messages.length) {
      detach(readTranscript(speaker), "readTranscript");
    }
  });
  /** The last thing it said: what it is saying now, else its last words whole. */
  const said = $derived(
    speaking?.streaming ||
      speaking?.messages.findLast(
        (message) =>
          message.type === "assistant" && message.content.trim().length > 0
      )?.content ||
      ""
  );

  /** A session this browser holds neither a row nor words of: what the hub's names say of it. */
  const answer = $derived(
    row || branch?.messages.length ? undefined : sessionAnswer(id)
  );
  const loading = $derived(
    !(answer || said) && (!speaking || speaking.loading || speaking.hydrating)
  );
</script>

<div
  data-nest-host
  data-session-card
  class="flex w-session-card max-w-full flex-col gap-items outline-none"
  tabindex="-1"
  bind:this={card}
>
  <!-- not-prose: opened from a name in a reply, the card stands in the
       reply's prose, whose headings and links are not its title and buttons.
       The words it holds are prose of their own. -->
  <header
    class="not-prose flex min-h-6 min-w-0 items-center justify-between gap-groups"
  >
    <h2
      class="m-0 min-w-0 type-meta text-pretty wrap-anywhere text-tx-2"
      data-slot="title"
      dir="auto"
    >
      {sessionTitle(id) ?? ""}
    </h2>
    <span class="flex h-lh flex-none items-center gap-items type-body" data-box>
      <AskHeadControls id={ask?.id ?? ""} {run} />
      {const state = $derived(statusWord(row, sessionStatus(row)))}
      <span class="flex" data-box title={state}>
        <AgentMark
          agent={mark.agent ?? ""}
          aria-label={state}
          size="dot"
          state={mark.state}
        />
      </span>
    </span>
  </header>

  {#if ask}
    {#key ask.id}
      <div
        class={["min-w-0", ask.id !== first && "animate-fade-in anim-dur-base"]}
        data-slot="ask"
        onfocusin={() => {
          answered = true;
        }}
        onfocusout={(event) => {
          answered = event.relatedTarget === null;
        }}
        role="presentation"
      >
        {#if ask.from}
          <p
            class="m-0 mb-inside type-meta text-pretty wrap-anywhere text-tx-2"
          >
            {words.from(ask.from)}
          </p>
        {/if}
        {#if ask.parked && !signsIn}
          <!-- Taken once, for the ask this block is keyed by: derived, it was
               read again as the card went, the ask gone by then, and threw the
               page away with it. -->
          {const { machineId, request } = ask.parked}
          <Prompt
            asker={ask.from ?? sessionTitle(id) ?? undefined}
            onanswer={(result) =>
              submitCommand(request.instanceId, machineId, {
                kind: "permission.answer",
                intent: { requestId: request.requestId, result },
              })}
            {request}
            seated="card"
            shown
          />
        {:else}
          <!-- Decided on a page of its own, or signed in on its card in the
               session: one way there. -->
          <p class="m-0 mb-items type-label text-pretty wrap-anywhere text-tx">
            {#if ask.page}{ask.page.ask}{:else if ask.parked}<PermissionSummary
                presentation={ask.parked.request.presentation}
              />{/if}
          </p>
          <div class="not-prose flex">
            <Button
              href={ask.page?.href ??
                conversationHref(id, boardStore.instanceIndex)}
              size="sm"
              {primary}
              >{ask.page
                ? commonWords.openToDecide
                : commonWords.openSession}</Button
            >
          </div>
        {/if}
      </div>
    {/key}
  {:else if failure}
    <p
      class="m-0 type-label text-pretty wrap-anywhere text-danger"
      data-slot="failure"
    >
      {failure}
    </p>
  {/if}

  {#if loading || said || answer || !(ask || failure)}
    <div
      class={["min-w-0", (ask || failure) && "border-t border-line pt-items"]}
      data-slot="said"
    >
      <SkeletonOf
        bones={sessionCardSaidBones}
        label={waitWords.transcript}
        {loading}
        place="session-card:said"
        typical={{ lines: [3, 2] }}
      >
        {#if said}
          <div class="min-w-0" style:--text-lg="var(--text-base)">
            <MessageBody
              source={said}
              streaming={Boolean(speaking?.streaming)}
            />
          </div>
        {:else if answer}
          <p class="m-0 type-meta text-tx-2">
            <Facts facts={sessionFacts(answer)} tone="inherit" />
          </p>
        {:else}
          <p class="m-0 type-meta text-tx-2">{words.quiet}</p>
        {/if}
      </SkeletonOf>
    </div>
  {/if}

  {#if open && !signsIn}
    <div data-slot="acts" class="not-prose flex gap-items">
      <!-- What waits holds the card's one primary. -->
      {#if ask}
        <Button href={open} size="sm" variant="neutral"
          >{commonWords.openSession}</Button
        >
      {:else}
        <Button href={open} size="sm" {primary}
          >{commonWords.openSession}</Button
        >
      {/if}
    </div>
  {/if}
</div>
