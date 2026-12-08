<script lang="ts">
  import { commonWords } from "@cawco/core/words/common";
  import {
    AgentMark,
    type AgentMarkState,
  } from "#lib/components/ui/agent-mark/index.js";
  /**
   * A session's card, as the house hover panel (HoverPanel) draws it: its
   * harness's mark playing its state (said in words to a screen reader), its
   * title, then what its row cannot show: its live tail and
   * the question it is waiting on or why it failed. The rail's session
   * card (SessionHover) and a session's chip in written words
   * (SessionReference) both draw this. `open`, when given, is where the
   * card's "Open session" action goes.
   */
  import { Button } from "#lib/components/ui/button/index.js";
  import { Spinner } from "#lib/components/ui/spinner/index.js";
  import { STOPPING_LABEL } from "./activity";
  import { reviewCalls } from "./review-calls.svelte";
  import { cawState } from "./session-mark";
  import {
    type NamedSession,
    sessionAnswer,
    sessionHarness,
    sessionTitle,
  } from "./session-names.svelte";
  import { cawOf } from "./session-status";
  import { asksStore } from "./stores/asks.svelte";
  import { boardStore, isFailed, isStale } from "./stores/board.svelte";
  import { sessionsStore } from "./stores/sessions.svelte";
  import { workItemsStore } from "./stores/work-items.svelte";
  import DelegateTail, {
    type TailNote,
  } from "./transcript/DelegateTail.svelte";
  import {
    askDetailOf,
    askOptionsOf,
    askQuestionsOf,
  } from "./transcript/present";

  let { id, open }: { id: string; open?: string } = $props();

  /** A session the hub's names answered for, in its state on the card's scale. */
  const NAMED_TONE: Record<NamedSession["state"], Tone> = {
    working: "live",
    "needs-you": "needs",
    idle: "idle",
    sleeping: "idle",
    unknown: "away",
    ended: "done",
  };

  type Tone =
    "live" | "needs" | "stopping" | "done" | "failed" | "idle" | "away";
  const toneOf = (of: string): Tone => {
    const row = boardStore.instanceIndex.byId.get(of);
    if (row && isFailed(row)) {
      return "failed";
    }
    // Its machine is not reporting: what it last said is not current.
    if (row && isStale(row)) {
      return "away";
    }
    // Asked to end, its machine yet to confirm the process gone.
    if (row?.status === "stopping") {
      return "stopping";
    }
    if (
      (sessionsStore.session(of)?.pending ?? []).some((each) => !each.routedTo)
    ) {
      return "needs";
    }
    if (asksStore.activityOf(of) === "working") {
      return "live";
    }
    return row?.status === "stopped" ? "done" : "idle";
  };
  const WORD: Record<Tone, string> = {
    live: "Working",
    needs: commonWords.needsYou,
    stopping: STOPPING_LABEL,
    done: "Finished",
    failed: "Failed",
    idle: "Idle",
    away: "Unreachable",
  };
  /** What its harness's mark plays for each tone. */
  const MARK_STATE: Record<Tone, AgentMarkState> = {
    live: "working",
    needs: "needs",
    stopping: "idle",
    done: "done",
    failed: "failed",
    idle: "idle",
    away: "away",
  };

  /** The ask it waits on, if any. */
  const askingOf = (of: string) =>
    (sessionsStore.session(of)?.pending ?? []).find((each) => !each.routedTo);

  /** The row the tail ends on: the question waiting, or the failure. */
  const noteOf = (of: string, shownTone: Tone): TailNote | null => {
    if (shownTone === "needs") {
      const asking = askingOf(of);
      if (asking) {
        const question = askQuestionsOf(asking.input);
        // A tool ask's command is its row's, marked there instead of
        // repeated (the open needs-note call).
        if (question === null && reviewCalls.needsNote === "mark-row") {
          return null;
        }
        const text = question ?? askDetailOf(asking.toolName, asking.input);
        return { key: `ask:${text}`, kind: "ask", text };
      }
    }
    if (shownTone === "failed") {
      // A delegate whose work item failed fails for the item's reason; its
      // session's own error is only the process's.
      const item = workItemsStore.workItemFor(of);
      const why =
        item?.state === "failed"
          ? item.firstLines.error
          : boardStore.instanceIndex.byId.get(of)?.lastError;
      return {
        key: "fail",
        kind: "fail",
        text: why || "It failed without saying why.",
      };
    }
    return null;
  };

  const row = $derived(boardStore.instanceIndex.byId.get(id));
  /** The hub's answer, for a session this browser holds no row of (session-names.svelte.ts). */
  const answer = $derived(row ? undefined : sessionAnswer(id));
  const tone = $derived(answer ? NAMED_TONE[answer.state] : toneOf(id));
  /** The ask it waits on, while the card shows it waiting. */
  const asking = $derived(tone === "needs" ? askingOf(id) : undefined);
  /** A tool ask's command, its row marked in the tail (the open needs-note call). */
  const waitsOn = $derived(
    asking &&
      reviewCalls.needsNote === "mark-row" &&
      askQuestionsOf(asking.input) === null
      ? askDetailOf(asking.toolName, asking.input)
      : undefined
  );
  /** A question's options, each on a line under it (the open ask-options call). */
  const optionLines = $derived(
    asking && reviewCalls.askOptions === "lines"
      ? askOptionsOf(asking.input)
      : []
  );
  /** A project's conversation's mark is Caw (session-status.ts `cawOf`). */
  const caw = $derived(cawOf(id));
</script>

<div data-nest-host>
  <div
    data-slot="head"
    data-session-hover-head
    class="mark-line mb-space-2 flex min-w-60 items-center gap-space-2"
  >
    <!-- Its harness's mark plays its state, and says it in words. -->
    <AgentMark
      agent={caw ? "caw" : (sessionHarness(id) ?? "")}
      aria-label={WORD[tone]}
      data-session-hover-tone={tone}
      size="dot"
      state={caw ? cawState(caw) : MARK_STATE[tone]}
    />
    <span
      data-slot="title"
      class="min-w-0 flex-auto overflow-clip text-ellipsis whitespace-nowrap type-label text-tx"
      >{sessionTitle(id) ?? ""}</span
    >
    {#if tone === "stopping"}
      <!-- Asked to end: the mark rests, and the spinner says it is on its way. -->
      <span
        class="grid size-icon-16 flex-none place-items-center text-tx-2"
        data-box><Spinner aria-hidden="true" role="presentation" /></span
      >
    {/if}
  </div>
  <DelegateTail instanceId={id} note={noteOf(id, tone)} waits={waitsOn} />
  {#if optionLines.length > 0}
    <!-- The question's options, one to a line under it (the open
         ask-options call). -->
    <ul
      data-slot="ask-options"
      class="m-0 flex list-none flex-col p-0 type-meta text-needs"
    >
      {#each optionLines as option (option)}
        <li class="mark-line flex h-6 items-center">{option}</li>
      {/each}
    </ul>
  {/if}
  {#if open}
    <div data-slot="acts" class="mt-space-3 flex gap-space-2">
      <Button href={open} size="sm" variant="primary"
        >{commonWords.openSession}</Button
      >
    </div>
  {/if}
</div>
