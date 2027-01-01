<script lang="ts" module>
  /** Which session the board is peeking, and where a dive would land. */
  export interface PeekTarget {
    /** Where Open goes. */
    href: string;
    /** What the board row the peek came from calls it. */
    title: string;
    /** The instance the peek is watching. */
    viewId: string;
  }
</script>

<script lang="ts">
  import { codedSpoken } from "@cawco/core/coded";
  import { detach } from "@cawco/core/detach";
  import { machineLabel } from "@cawco/core/machine-names";
  import { nameWords } from "@cawco/core/name-words";
  import { planProgress } from "@cawco/core/plan";
  import { startedInOf } from "@cawco/core/protocol";
  import { questionsOf } from "@cawco/core/question";
  import { mcpParts } from "@cawco/core/tool-presentation";
  import { getToolGlance } from "@cawco/core/transcript-rules";
  import { askWords } from "@cawco/core/words/asks";
  import { damagedWords } from "@cawco/core/words/damaged";
  import { peekWords } from "@cawco/core/words/peek";
  import { planWords } from "@cawco/core/words/plan";
  /**
   * The middle step of the board's loop: glance at the fleet, peek at one
   * session, dive into it. A peek answers "what is this one actually doing"
   * without leaving the board, so it shows the tail of the conversation rather
   * than the conversation — the last handful of turns, rendered flat, with the
   * live text still arriving. Anything that needs reading properly is a dive.
   *
   * It reads the same session state the route does and reads its history the
   * same way, so peeking a session and then opening it costs one transcript
   * read between them, not two.
   */
  import { untrack } from "svelte";
  import { ActRow } from "#lib/components/ui/act-row/index.js";
  import { BarGlass, BarItem } from "#lib/components/ui/bar-glass/index.js";
  import { Button, claimPrimary } from "#lib/components/ui/button/index.js";
  import * as ContextMenu from "#lib/components/ui/context-menu/index.js";
  import { LiveDot } from "#lib/components/ui/live-dot/index.js";
  import { wellVariants } from "#lib/components/ui/well/index.js";
  import { followTail } from "#lib/hooks/follow-tail.js";
  import {
    IconClose,
    IconExternal,
    IconFolder,
    IconFork,
    IconMaximize,
    IconStop,
    IconTick,
  } from "#lib/icons.js";
  import { smoothText } from "#lib/utils/smooth-text.svelte.js";
  import { goto } from "$app/navigation";
  import {
    ACTIVITY_LABEL,
    SLEEPING_LABEL,
    STOPPED_LABEL,
    stopLabel,
    UNKNOWN_HINT,
    UNKNOWN_LABEL,
  } from "./activity";
  import ContextMeter from "./ContextMeter.svelte";
  import { folderPrefs } from "./folder-prefs.svelte";
  import { answeredOr } from "./hub/control";
  import { conversationHref } from "./links";
  import OsMark from "./OsMark.svelte";
  import PermissionSummary from "./PermissionSummary.svelte";
  import { plainMarkdown, plainStreaming } from "./plain-markdown";
  import PlanGlance from "./plan/PlanGlance.svelte";
  import { PlanRead } from "./plan/plan-read.svelte";
  import RowFault from "./RowFault.svelte";
  import { refusals } from "./refusals.svelte";
  import SessionMark from "./SessionMark.svelte";
  import { sessionAct, stopOnRow } from "./session-acts.svelte";
  import { sessionHarness, sessionTitle } from "./session-names.svelte";
  import { cawOf, sessionStatus } from "./session-status";
  import { startFork } from "./spawn/new-session.svelte";
  import {
    asksStore,
    type PermissionAnswer,
    permissionAnswer,
  } from "./stores/asks.svelte";
  import {
    boardStore,
    isFailed,
    isResumable,
    isStale,
  } from "./stores/board.svelte";
  import { takeOverBrowser } from "./stores/browsers.svelte";
  import { answerFor, submitCommand } from "./stores/commands.svelte";
  import { openAsksStore } from "./stores/open-asks.svelte";
  import { plansStore } from "./stores/plans.svelte";
  import { refreshContext, showContext } from "./stores/session-detail.svelte";
  import {
    type PendingPermission,
    sessionsStore,
  } from "./stores/sessions.svelte";
  import { openSession, setPeeked } from "./stores/subscriptions.svelte";
  import { readTranscript } from "./stores/transcript-reads.svelte";
  import MessageRow from "./transcript/MessageRow.svelte";
  import { pressesAsDrawn } from "./transcript/stray-tap";
  import type { Message } from "./types";
  import { waitingAsk } from "./waiting/rows";
  import { SessionQuestions } from "./waiting/session-waiting.svelte";

  /** The first parked request's press: each request carries the same act, and the first is the pane's. */
  const claim = claimPrimary();

  interface Props {
    /** Puts the peek away; the board keeps its place. */
    onclose: () => void;
    target: PeekTarget;
  }

  let { target, onclose }: Props = $props();

  // A peek is a live view, so it subscribes for frames exactly like an open tab
  // and unsubscribes the moment it is put away. Untracked: `setPeeked` reads the
  // peeked id it writes, and tracking that read re-ran this effect on its own
  // write, subscribing and unsubscribing until Svelte gave up.
  $effect(() => {
    const id = target.viewId;
    untrack(() => setPeeked(id));
    return () => untrack(() => setPeeked(null));
  });

  // Opening writes to the store, so it stays in an effect and the reads below
  // stay derived — the route's bargain, for the same reason: the fields this
  // writes are ones the store reads back, and tracking them would loop. A live
  // session the board never opened has already said everything it has said,
  // and frames only carry what comes next, so its history is read back once.
  $effect(() => {
    const id = target.viewId;
    untrack(() => {
      openSession(id);
      const held = sessionsStore.session(id);
      if (!(held?.initialized && held.messages.length > 0)) {
        detach(readTranscript(id), "readTranscript");
      }
    });
  });

  const session = $derived(sessionsStore.session(target.viewId) ?? null);
  const row = $derived(
    boardStore.instanceIndex.byId.get(target.viewId) ?? null
  );

  const failed = $derived(row ? isFailed(row) : false);
  const sleeping = $derived(row ? isResumable(row) : false);
  /** The hub can't reach this row's machine — distinct from idle and asleep. */
  const stale = $derived(row ? isStale(row) : false);
  const running = $derived(
    row?.status === "running" || row?.status === "starting"
  );
  const activity = $derived(asksStore.activityOf(target.viewId));
  /** What was asked of it and is on its way, or did not go (session-acts). */
  const act = $derived(row ? sessionAct(row.id) : undefined);
  /** The state word's status ink: failed in crimson, needs you in spark's. */
  const stateTone = $derived.by(() => {
    if (failed) {
      return "fail";
    }
    return activity === "blocked" ? "attn" : undefined;
  });
  const stateLabel = $derived.by(() => {
    if (act?.pending) {
      return act.pending;
    }
    if (failed) {
      return "Failed";
    }
    const stop = stopLabel(row);
    if (stop) {
      return stop;
    }
    if (row?.status === "stopped") {
      return STOPPED_LABEL;
    }
    if (sleeping) {
      return SLEEPING_LABEL;
    }
    if (stale) {
      return UNKNOWN_LABEL;
    }
    return ACTIVITY_LABEL[activity];
  });
  const tool = $derived(asksStore.currentToolOf(target.viewId));
  /**
   * A tool by the name the transcript gives it (@cawco/core `describeTool`'s
   * `tool-name` rule: an MCP tool's own name past its server, in words), not
   * its identifier: "Ask user question", never "AskUserQuestion".
   */
  const toolWord = (name: string): string =>
    nameWords(mcpParts(name)?.tool ?? name);

  const machine = $derived.by(() => {
    const machineId = session?.machineId || row?.machineId || "";
    return (
      boardStore.machines.find((entry) => entry.machineId === machineId) ?? null
    );
  });

  const host = $derived(
    machine
      ? machineLabel(machine.hostname)
      : session?.machineId || row?.machineId || ""
  );

  const cwd = $derived(session?.cwd || row?.cwd || "");

  /** The harness that owns the conversation a fork branches from. */
  const forkHarness = $derived(row?.harness ?? session?.harness ?? null);
  /** The SDK session a fork branches from, once its harness is known. */
  const forkable = $derived(
    forkHarness ? (session?.sessionId ?? row?.sessionId ?? null) : null
  );

  async function fork() {
    if (!(forkable && machine && forkHarness)) {
      return;
    }
    // The item stays "Forking…" until the hub has made the fork, then the
    // page leaves for it; a refusal stays in the item, in the hub's words,
    // and so does no answer, in the machine's.
    const forked = await startFork({
      machineId: machine.machineId,
      cwd: (row && startedInOf(row)) || cwd,
      sessionId: forkable,
      harness: forkHarness,
    });
    // No mode to run in: the New Session form took it.
    if (!forked) {
      return;
    }
    const instanceId = answeredOr(
      machine.machineId,
      forked,
      "whether the fork started is not known"
    );
    await goto(conversationHref(instanceId, boardStore.instanceIndex));
  }

  /**
   * What the hub holds parked for this session, whatever its row says: the
   * hub settles the asks of a process that died (`permission_settled`), and
   * one whose agent is restarting is still waiting on its answer.
   */
  const parked = $derived<PendingPermission[]>(session?.pending ?? []);

  // Only a live session has a window to report on, and only one that has been
  // asked has a number; asking once per peek is what makes the meter say
  // something rather than sit at a dash.
  $effect(() => {
    const id = target.viewId;
    const machineId = session?.machineId;
    if (!(machineId && running)) {
      return;
    }
    untrack(() => detach(refreshContext(id, machineId), "refreshContext"));
  });
  // The meter draws the peeked session's reading while it runs: its turns'
  // ends read it again only while one does (stores/session-detail.svelte.ts `showContext`).
  $effect(() => {
    const id = target.viewId;
    if (running) {
      return showContext(id);
    }
  });

  // The hub's plan, live: a peeked session is streamed (`setPeeked`), and the
  // hub sends its streamers the plan whole on subscribe, then its deltas.
  const plan = $derived(plansStore.planOf(target.viewId));
  const progress = $derived(plan ? planProgress(plan) : null);
  const asked = new SessionQuestions({
    asks: () =>
      openAsksStore.of(target.viewId).flatMap((one) => {
        if (one.kind !== "request") {
          return [];
        }
        const { instanceId: id, request } = one.request;
        const title = sessionTitle(id) ?? "";
        return waitingAsk(request, id === target.viewId ? null : { id, title });
      }),
    instanceId: () => target.viewId,
    onScreen: () => !!plan,
  });
  /** Its tasks as the plan's card has them, each as it stands. */
  const planRead = new PlanRead({
    instanceId: () => target.viewId,
    shown: () => true,
    waiting: () => asked.rows,
  });

  /** The messages a peek draws: its newest, enough to see what it is up to, since a conversation runs to thousands and opening it reads them all. */
  const TAIL = 10;

  /** What a tail says. The rest is chrome the transcript renders and this does not. */
  const SPOKEN = new Set<Message["type"]>([
    "user",
    "user.peer",
    "assistant",
    "tool.use",
    "tool.handoff",
    "result.error",
  ]);

  const tail = $derived(
    (session?.messages ?? [])
      .filter(
        (message) =>
          SPOKEN.has(message.type) && message.content.trim().length > 0
      )
      .slice(-TAIL)
  );

  const stream = smoothText(() => session?.streaming ?? "");
  /** The paced stream, flat, held to its last whole word. */
  const streamed = $derived(plainStreaming(stream.text));

  const glanceOf = (message: Message): string =>
    getToolGlance(message.metadata?.toolInput);

  function answer(request: PendingPermission, kind: PermissionAnswer): void {
    if (!session) {
      return;
    }
    // The press is the answer: the request leaves at once, and is back with
    // the hub's refusal under its buttons if the hub refuses it
    // (asks.svelte.ts `answerAsk`).
    submitCommand(session.instanceId, session.machineId, {
      kind: "permission.answer",
      intent: {
        requestId: request.requestId,
        result: permissionAnswer(request, kind),
      },
    });
  }

  /**
   * The answer that is not Deny: a browser ask is taken over (the hub
   * refuses an Approve on one), anything else approved. A refused take-over
   * reads in the hub's words under the ask's own buttons, with Try again,
   * never a toast (DESIGN.md, The Work Outlives Its Surface Rule).
   */
  const takeKey = (requestId: string) => `take:${requestId}`;
  /** Why the hub refused the answer last sent to `requestId` from here, or a take-over of it; null for neither. */
  const refusalOf = (requestId: string): string | null => {
    const sent = answerFor(requestId);
    if (sent?.stage === "failed") {
      return sent.reason
        ? `${askWords.cantSendAnswer} ${sent.reason}`
        : askWords.cantSendAnswer;
    }
    return refusals.reason(takeKey(requestId));
  };
  async function accept(request: PendingPermission): Promise<void> {
    if (!request.browserAsk) {
      answer(request, "allow");
      return;
    }
    refusals.delete(takeKey(request.requestId));
    const refused = await takeOverBrowser(
      request.requestId,
      request.browserAsk
    );
    if (refused) {
      refusals.set(takeKey(request.requestId), { reason: refused });
    }
  }
</script>

<div
  data-slot="peek"
  class="flex min-h-0 flex-1 flex-col overflow-hidden fold-flat"
>
  <ContextMenu.Root>
    <ContextMenu.Trigger>
      <!-- One row (the peek's surface brief; The Title Bars Follow Liquid Glass
           Rule): the session's title by its project's folder in the
           project's hue, then its machine's OS mark, the machine named in
           its tooltip; no path. At the trailing edge Open, the maximize
           symbol in its glass group, which dives, and Close in one of its
           own. -->
      <header
        data-slot="bar"
        class="flex h-control-lg items-center gap-items ps-inset pe-items"
      >
        <h2
          class="mark-line m-0 flex min-w-0 flex-1 items-center gap-items type-body font-medium"
        >
          <!-- The directory's hue, the same one its row wears: the peek
               belongs to a project. -->
          {#if cwd}
            <IconFolder
              class="identity-ink size-icon-16 shrink-0"
              style="--identity-h: {folderPrefs.hue(cwd)}"
            />
          {/if}
          <span class="min-w-0 overflow-clip text-ellipsis whitespace-nowrap"
            >{target.title}</span
          >
          {#if machine}
            <span
              data-box
              class="inline-flex flex-none text-tx-2"
              aria-label={host}
              role="img"
              title={host}><OsMark class="size-icon-16" os={machine.os} /></span
            >
          {/if}
        </h2>
        <BarGlass form="group">
          <BarItem
            href={target.href}
            icon={IconMaximize}
            label={peekWords.open}
          />
        </BarGlass>
        <BarGlass form="group">
          <BarItem icon={IconClose} label={peekWords.close} onclick={onclose} />
        </BarGlass>
      </header>
    </ContextMenu.Trigger>

    <ContextMenu.Content>
      <ContextMenu.Item onSelect={() => goto(target.href)}>
        <IconExternal />
        <span>{peekWords.open}</span>
      </ContextMenu.Item>
      <ContextMenu.PendingItem
        disabled={!(forkable && machine)}
        icon={IconFork}
        label="Fork"
        pendingLabel="Forking…"
        run={fork}
      />
      {#if running && row}
        <ContextMenu.Item onSelect={() => stopOnRow(row.id)}>
          <IconStop />
          <span>{activity === "working" ? "Stop mid-turn" : "Stop"}</span>
        </ContextMenu.Item>
      {/if}
      <ContextMenu.Separator />
      <ContextMenu.Item onSelect={onclose}>
        <IconClose />
        <span>{peekWords.close}</span>
      </ContextMenu.Item>
    </ContextMenu.Content>
  </ContextMenu.Root>

  <div
    class="mark-line flex items-center gap-items px-inset pb-items type-meta"
  >
    <SessionMark
      agent={sessionHarness(target.viewId)}
      caw={cawOf(target.viewId)}
      status={sessionStatus(row)}
    />
    <!-- The state word in its own status ink: failed in crimson, needs you
         in spark's (DESIGN.md, Tertiary: status). -->
    <span
      class="shrink-0 text-tx-2 tone-fail:font-medium tone-fail:text-danger tone-attn:font-medium tone-attn:text-needs"
      data-tone={stateTone}>{stateLabel}</span
    >
    {#if activity === "working" && tool}
      <span
        class="mark-line flex min-w-0 items-center gap-items text-tx-2"
        data-box
      >
        <span class="shrink-0">{toolWord(tool.name)}</span>
        <code
          class="min-w-0 overflow-clip text-ellipsis whitespace-nowrap type-code"
          >{tool.glance}</code
        >
      </span>
    {/if}
    {#if running}
      <span class="ml-auto flex shrink-0 items-center gap-inside" data-box>
        <ContextMeter
          compaction={session?.lastCompaction ?? null}
          onrefresh={() => {
            if (session) {
              detach(
                refreshContext(session.instanceId, session.machineId),
                "refreshContext"
              );
            }
          }}
          status={session?.sdkStatus ?? null}
          usage={session?.context ?? null}
        />
      </span>
    {/if}
  </div>
  <!-- A stop asked from here that did not go, said where it was asked. -->
  <RowFault
    again={act?.fault?.again}
    againLabel={act?.fault?.againLabel}
    room="px-inset pb-items"
    reason={act?.fault?.reason}
  />

  <!-- What the session is parked on comes before what it was saying: the
       tail scrolls, and this must not be somewhere in it. -->
  {#each parked as request, index (request.requestId)}
    {const question = $derived(
      Boolean(questionsOf(request.toolName, request.input))
    )}
    {const summary = $derived(
      question ? "asked a question" : request.presentation.summary
    )}
    <!-- The summary as a screen reader says it: over a command, the code it
         names without the backticks PermissionSummary sets it by. -->
    {const spoken = $derived(
      request.presentation.command ? codedSpoken(summary) : summary
    )}
    <!-- Where it stands in the list, said anew as one above it goes (stray-tap.ts). -->
    {const pressedAs = $derived(`${request.requestId}:${index}`)}
    <!-- The house alert (DESIGN.md, Alert: "a compact tinted row, never a
         slab"), in the needs-you pair, inset on the peek's own margins. A
         press on it counts where the finger went down on it where it
         stands: one answered above it moves it up. -->
    <div
      class={wellVariants({
        class:
          "mx-inset mb-items flex flex-col gap-items rounded-sm px-inset py-items text-needs",
      })}
      {@attach pressesAsDrawn(pressedAs)}
    >
      <p class="type-body">
        {#if question}{summary}{:else}<PermissionSummary
            presentation={request.presentation}
          />{/if}
      </p>
      {#if !question && request.presentation.command}
        <!-- What runs, under why, in the kit's code well: Approve here is
             made on the command. -->
        <code
          data-slot="block"
          class={wellVariants({
            look: "code",
            pad: "line",
            class: "block truncate whitespace-pre text-tx-2",
          })}>{request.presentation.command.trim().split("\n")[0]}</code
        >
      {/if}
      {#if question || request.connectAsk}
        <!-- A question wants a real choice, which is made on its own card
             in the session — never guessed at from out here; a connect ask
             is answered by signing in, on its card there. -->
        <div class="flex items-center justify-end">
          <Button
            href={target.href}
            size="sm"
            primary={index === 0 ? claim : undefined}>Answer</Button
          >
        </div>
      {:else}
        <ActRow
          likely={{
            "aria-label": `${
              request.browserAsk ? askWords.takeOver : "Approve"
            } ${spoken}`,
            "data-approve": true,
            icon: IconTick,
            label: request.browserAsk ? askWords.takeOver : "Approve",
            onclick: () => accept(request),
          }}
          other={{
            "aria-label": `Deny ${spoken}`,
            "data-deny": true,
            icon: IconClose,
            label: "Deny",
            onclick: () => answer(request, "deny"),
          }}
          tone={request.presentation.destructive ? "plain" : "prominent"}
        />
        <!-- A refused answer or take-over, under the buttons that asked:
             its words name the way on, the buttons just above. -->
        <RowFault
          data-take-refusal={request.requestId}
          reason={refusalOf(request.requestId)}
        />
      {/if}
    </div>
  {/each}

  {#if failed}
    <!-- The failure as the house alert, in the failed pair. -->
    <p
      class={wellVariants({
        class:
          "mx-inset mb-items rounded-sm px-inset py-items type-body text-danger",
      })}
    >
      {row?.lastError || "Failed without saying why."}
    </p>
  {:else if row?.damaged}
    <!-- A damaged record that does not stop the session (its wake-ups), or
         one whose process still runs: said where its failure would be. -->
    <p
      class={wellVariants({
        class:
          "mx-inset mb-items rounded-sm px-inset py-items type-body text-danger",
      })}
    >
      {damagedWords(row.damaged)}
    </p>
  {:else if stale}
    <p class="border-t border-line px-inset py-items type-meta text-tx-2">
      {UNKNOWN_HINT}
    </p>
  {/if}

  <!-- What it set out to do, before what it last said about doing it.
       Capped, because a peek is a glance — a forty-step plan scrolls inside
       its own section rather than pushing the tail off. -->
  {#if progress && progress.total > 0}
    <div class="flex flex-col border-t border-line pb-items">
      <p class="px-inset pt-items pb-inside type-label">
        {planWords.plan}<span class="ms-items text-tx-2"
          >{progress.done} of {progress.total}</span
        >
      </p>
      <div
        data-slot="peek-plan"
        class="max-h-48 overflow-y-auto fold-room-0 px-inset"
      >
        <PlanGlance tasks={planRead.tasks} />
      </div>
    </div>
  {/if}

  <!-- The tail grows by whole turns and by streamed characters, and follows
       either: what a peek is for is the last thing said. Each session
       peeked opens at its own end. Its rows keep their height
       (`[&>*]:shrink-0`): a clamped paragraph hides its overflow, so a flex
       column longer than the tail shrank it below its lines, cutting them
       and drawing the next row over them. -->
  {#key target.viewId}
    <div
      class="flex min-h-0 flex-1 flex-col gap-items overflow-y-auto border-t border-line px-inset pt-items fold-room-items [&>*]:shrink-0"
      {@attach followTail()}
    >
      {#if session?.loading && tail.length === 0}
        <p class="mark-line flex items-center mark-inside type-meta">
          <LiveDot /><span>Reading…</span>
        </p>
      {:else if session?.readFault && tail.length === 0}
        <!-- A read that failed is not a session with nothing to say. -->
        <p class="type-meta text-danger">
          Couldn't read this session: {session.readFault.message}
        </p>
      {:else if tail.length === 0 && !session?.streaming}
        <p class="type-meta">Nothing said yet.</p>
      {:else}
        {#each tail as message, index (message.id ?? index)}
          {#if message.type === "tool.use" || message.type === "tool.handoff"}
            <p class="flex items-baseline gap-items type-meta text-tx-2">
              <span class="shrink-0"
                >{toolWord(message.metadata?.toolName ?? message.content)}</span
              >
              {#if glanceOf(message)}
                <code class="truncate type-code">{glanceOf(message)}</code>
              {/if}
            </p>
          {:else if message.type === "user"}
            <MessageRow agentName="Agent" {message} />
          {:else if message.type === "user.peer"}
            <!-- The one voice worth tinting: what the session was asked. -->
            <p
              class="line-clamp-4 rounded-lg bg-highlight px-inset py-items type-body wrap-break-word whitespace-pre-wrap"
              dir="auto"
            >
              {message.content}
            </p>
          {:else if message.type === "result.error"}
            <!-- A failed turn's last words are the agent's too: flat. -->
            <p class="line-clamp-3 type-body wrap-break-word text-danger">
              {plainMarkdown(message.content)}
            </p>
          {:else}
            <!-- The agent's words read flat: its markdown, without the syntax. -->
            <p
              class="line-clamp-6 type-body wrap-break-word whitespace-pre-wrap"
              dir="auto"
            >
              {plainMarkdown(message.content)}
            </p>
          {/if}
        {/each}
        {#if session?.streaming}
          <p class="type-body wrap-break-word whitespace-pre-wrap" dir="auto">
            {streamed}
            <span
              class="inline-block h-icon-16 w-1 rounded-xs bg-accent align-text-bottom"
            ></span>
          </p>
        {/if}
      {/if}
    </div>
  {/key}
</div>
