<script lang="ts">
  import type { Activity } from "@cawco/core/activity";
  import { startsAny } from "@cawco/core/delegate-types";
  import { detach } from "@cawco/core/detach";
  import type { DelegateAskStatus } from "@cawco/core/protocol";
  import { REACH_ASK_TOOL } from "@cawco/core/reach-rights";
  import { delegateReachWords } from "@cawco/core/words/delegates";
  import ToolProse from "#lib/components/features/tool-cards/ToolProse.svelte";
  import { ActRow } from "#lib/components/ui/act-row/index.js";
  import {
    AgentMark,
    hasAgentMark,
  } from "#lib/components/ui/agent-mark/index.js";
  import { Badge } from "#lib/components/ui/badge/index.js";
  import { Button, claimPrimary } from "#lib/components/ui/button/index.js";
  import * as Collapsible from "#lib/components/ui/collapsible/index.js";
  import { Elevated } from "#lib/components/ui/elevated/index.js";
  /**
   * A fleet delegate — a session this one spawned with `delegate` or
   * `start_session` — folded onto the parent's spine the way a subagent branch
   * is, so the operator can follow a fan-out without leaving the orchestrator.
   * The delegate is a full instance with its own row and transcript; this card
   * only composes what the store holds: the hub's record of its asks and
   * reports (read as the card comes on screen), the daemon's pulse, and,
   * once opened, its live transcript.
   */
  import { LiveDot } from "#lib/components/ui/live-dot/index.js";
  import MorphText from "#lib/components/ui/morph-text/morph-text.svelte";
  import Tip from "#lib/components/ui/tooltip/tip.svelte";
  import {
    IconChevronRight,
    IconClose,
    IconExternal,
    IconTick,
  } from "#lib/icons.js";
  import { fades } from "#lib/platform/arrives.js";
  import { failureWords } from "#lib/platform/hub-read.js";
  import { tickingClock } from "#lib/platform/motion/clock.svelte.js";
  import { reflow } from "#lib/platform/motion/rows.svelte.js";
  import { formatDistanceToNow, formatDuration } from "#lib/utils/time.js";
  import { stopLabel } from "../activity";
  import ErrorText from "../ErrorText.svelte";
  import { conversationHref } from "../links";
  import MessageBody from "../MessageBody.svelte";
  import { modelLabel } from "../models.svelte";
  import NamedThing from "../NamedThing.svelte";
  import { referenceFace } from "../references";
  import { agentState } from "../session-mark";
  import { sessionAnswer, sessionTitle } from "../session-names.svelte";
  import { asksStore } from "../stores/asks.svelte";
  import { boardStore } from "../stores/board.svelte";
  import {
    answerReachAsk,
    delegatesStore,
    readDelegate,
  } from "../stores/delegates.svelte";
  import { sessionsStore } from "../stores/sessions.svelte";
  import {
    unwatchDelegate,
    watchDelegate,
  } from "../stores/subscriptions.svelte";
  import { readTranscript } from "../stores/transcript-reads.svelte";
  import type { Message } from "../types";
  import ChangedCall from "./ChangedCall.svelte";
  import Self from "./Delegate.svelte";
  import { disclosure, disclosureAt } from "./disclosure.svelte";
  import FoldedWords from "./FoldedWords.svelte";
  import InlineTranscript from "./InlineTranscript.svelte";
  import LineWords from "./LineWords.svelte";
  import {
    askDetail,
    askDetailOf,
    askShort,
    askShortOf,
    headline,
    matchesSession,
    type ReachAsked,
    reachAsked,
    reachAskedIn,
  } from "./present";
  import ReportOutputs from "./ReportOutputs.svelte";
  import { speakerAgent, speakerName } from "./speaker";

  /** The first waiting ask's act: each ask carries one, and the first is the card's. */
  const claim = claimPrimary();

  let { message }: { message: Message } = $props();

  const meta = $derived(message.metadata ?? {});
  /** Set by `applyToolResult` once the spawn returned; absent while it is in flight. */
  const id = $derived(meta.delegateInstanceId ?? null);
  const started = $derived(meta.handoffKind === "start");

  const row = $derived(id ? boardStore.instanceIndex.byId.get(id) : undefined);
  const branch = $derived(id ? sessionsStore.session(id) : null);
  /**
   * The delegate as the hub's names have it, when the board no longer holds
   * its row (it moved more than a day ago): its harness, its state at rest
   * and the session it reports to (session-names.svelte.ts).
   */
  const hubAnswer = $derived.by(() => {
    const named = id && !row ? sessionAnswer(id) : undefined;
    return named?.kind === "conversation" ? named : undefined;
  });
  /** Its status as its row has it, or at rest as the hub's answer says. */
  const rowStatus = $derived.by(() => {
    if (row) {
      return row.status;
    }
    if (hubAnswer?.state === "ended") {
      return "stopped";
    }
    return hubAnswer?.state === "sleeping" ? "sleeping" : undefined;
  });

  /**
   * The session the delegate reports to, when that is not the one whose
   * transcript draws this card: a fork's copied history, or a session whose
   * continuation took its delegates on. Its asks, reports and live state are
   * that session's, so the card draws the call as it was made and says
   * where the delegate answers now.
   */
  const parentId = $derived(row?.parentInstanceId ?? hubAnswer?.parent?.id);
  const elsewhere = $derived(
    parentId && parentId !== message.instanceId ? parentId : null
  );
  const ownerName = $derived(
    elsewhere ? (sessionTitle(elsewhere) ?? hubAnswer?.parent?.title ?? "") : ""
  );

  /** The card on screen is what reads its delegate's record off the hub. */
  $effect(() => {
    if (id && !elsewhere) {
      readDelegate(message.instanceId, id);
    }
  });
  const record = $derived(
    id && !elsewhere ? delegatesStore.delegateOf(id) : null
  );
  const parent = $derived(sessionsStore.session(message.instanceId));

  const toolInput = $derived.by((): Record<string, unknown> => {
    const raw = meta.toolInput;
    return raw && !Array.isArray(raw) ? raw : {};
  });

  /**
   * The delegate's title: the spawn result's once it returned, the title the
   * call gave it while it is in flight. Never its id.
   */
  const label = $derived(
    meta.delegateTitle ??
      (typeof toolInput.title === "string" ? toolInput.title : "")
  );
  const type = $derived(
    typeof toolInput.type === "string" ? toolInput.type : ""
  );
  const harness = $derived(
    row?.harness ??
      hubAnswer?.harness ??
      branch?.harness ??
      String(toolInput.harness ?? "")
  );
  const model = $derived(
    branch?.model ?? row?.model ?? String(toolInput.model ?? "")
  );
  /** It orchestrates: it may start any type (core `MayStart`), as its row or its call says. */
  const mayDelegate = $derived(
    startsAny(row?.mayStart ?? []) ||
      (Array.isArray(toolInput.may_start) &&
        startsAny(toolInput.may_start.map(String)))
  );
  const brief = $derived(meta.handoffBrief ?? "");
  /** Whose folder its outputs are in: its own project's. */
  const projectId = $derived(row?.projectId ?? undefined);

  /**
   * The newest turn it reported and how many there were — off the hub's rows,
   * or off the parent transcript's own `[Report from delegate …]` peer lines
   * for a delegate that ran before the hub kept them.
   */
  const report = $derived.by(
    (): {
      body: string;
      /** The delegate's own short outcome, when it finished with finish_item. */
      headline: string | undefined;
      /** The folder paths its finish copied its outputs to. */
      outputs: string[];
      failed: boolean;
      count: number;
      at: number | undefined;
    } | null => {
      const last = record?.report;
      if (record && last) {
        return {
          body: last.payload.body,
          headline: last.payload.headline,
          outputs: last.payload.outputs ?? [],
          failed: last.payload.failed,
          count: record.reports,
          at: new Date(last.createdAt).getTime(),
        };
      }
      if (!id || elsewhere) {
        return null;
      }
      const peers = (parent?.messages ?? []).filter(
        (m) =>
          m.type === "user.peer" &&
          m.metadata?.reportKind !== undefined &&
          matchesSession(m.metadata?.peerSession, id)
      );
      const latest = peers.at(-1);
      if (!latest) {
        return null;
      }
      return {
        body: latest.content,
        headline: latest.metadata?.reportHeadline,
        outputs: [],
        failed: latest.metadata?.reportKind === "failed",
        count: peers.length,
        at: latest.timestamp ? Date.parse(latest.timestamp) : undefined,
      };
    }
  );

  /**
   * Its permission asks routed to this parent, oldest first: the hub's record
   * holds the ones still waiting. A delegate the hub kept no asks for has
   * them read back out of the parent transcript, answered where the
   * parent's `answer_delegate` call names their requestId.
   */
  const asks = $derived.by(
    (): Array<{
      key: string;
      /** When it was asked, ms epoch; undefined when its transcript line keeps no time. */
      at: number | undefined;
      status: DelegateAskStatus;
      short: string;
      detail: string;
      /** What a reach ask asks; null for any other ask. */
      reach: ReachAsked | null;
      /** A reach ask's request, which the person answers here as its parent would; null for any other ask, and for one read off the transcript. */
      request: string | null;
    }> => {
      if (!id || elsewhere) {
        return [];
      }
      if (record && record.asks > 0) {
        return record.pending.map((ask) => ({
          key: String(ask.id),
          at: Date.parse(ask.createdAt),
          status: ask.status ?? "pending",
          short: askShortOf(ask.toolName, ask.payload.input ?? {}),
          detail: askDetailOf(ask.toolName, ask.payload.input ?? {}),
          reach: reachAsked(ask.toolName, ask.payload.input ?? {}),
          request: ask.toolName === REACH_ASK_TOOL ? ask.requestId : null,
        }));
      }
      const parentMessages = parent?.messages ?? [];
      return parentMessages
        .filter(
          (m) =>
            m.type === "user.delegate_ask" &&
            matchesSession(m.metadata?.peerSession, id)
        )
        .map((ask, index) => {
          const requestId = ask.metadata?.askRequestId;
          let status: DelegateAskStatus = "pending";
          if (requestId) {
            const answer = parentMessages.find(
              (m) =>
                m.type === "tool.use" &&
                (m.metadata?.toolName ?? "").includes("answer_delegate") &&
                JSON.stringify(m.metadata?.toolInput ?? null).includes(
                  requestId
                )
            );
            if (answer) {
              const input = answer.metadata?.toolInput;
              const denied =
                typeof input === "object" &&
                input !== null &&
                !Array.isArray(input) &&
                input.deny === true;
              status = denied ? "denied" : "answered";
            }
          }
          return {
            key: ask.id ?? `ask-${index}`,
            at: ask.timestamp ? Date.parse(ask.timestamp) : undefined,
            status,
            short: askShort(ask.content),
            detail: askDetail(ask.content),
            reach: reachAskedIn(ask.content),
            request: null,
          };
        });
    }
  );
  /** The reach ask the person is answering now, and how; and the hub's refusal of an answer, by its ask. */
  let answering = $state<{ key: string; allow: boolean } | null>(null);
  let refusals = $state<Record<string, string>>({});

  /**
   * The person's answer to reach ask `request` (its register entry `key`):
   * they stand above every session, so it grants or refuses as its parent's
   * answer would; its settling takes the entry out of the register.
   */
  async function answerReach(key: string, request: string, allow: boolean) {
    answering = { key, allow };
    const { [key]: _was, ...others } = refusals;
    refusals = others;
    try {
      await answerReachAsk(request, allow);
    } catch (error) {
      refusals = { ...refusals, [key]: failureWords(error) };
    } finally {
      answering = null;
    }
  }

  /**
   * The asks still waiting on an answer. One lands in the register as it is
   * asked and leaves it once answered or refused, both through `reflow`.
   */
  const waiting = $derived(asks.filter((ask) => ask.status === "pending"));
  const pendingAsks = $derived(waiting.length);

  const live = $derived(
    row?.status === "running" || row?.status === "starting"
  );
  const activity = $derived(id ? asksStore.activityOf(id) : "idle");
  const currentTool = $derived(id ? asksStore.currentToolOf(id) : null);

  /** A delegate card's phase: what its session is doing, or where it is in its life. */
  type Phase =
    | Activity
    | "spawning"
    | "reported"
    | "sleeping"
    | "stopping"
    | "stopped"
    | "failed"
    | "elsewhere";
  const phase = $derived.by((): Phase => {
    if (elsewhere) {
      return "elsewhere";
    }
    if (rowStatus === "error") {
      return "failed";
    }
    if (!id) {
      return "spawning";
    }
    if (pendingAsks > 0 || activity === "blocked") {
      return "blocked";
    }
    if (live && activity === "working") {
      return "working";
    }
    // Asked to end, its machine yet to confirm the process gone.
    if (rowStatus === "stopping") {
      return "stopping";
    }
    if (rowStatus === "stopped") {
      return "stopped";
    }
    // At rest, what it reported is what the card says, whether or not its
    // processes are still held: a finished delegate is put to sleep at once.
    if (report) {
      return "reported";
    }
    return rowStatus === "sleeping" ? "sleeping" : "idle";
  });
  const inFlight = $derived(phase === "spawning" || phase === "working");
  const tone = $derived.by(() => {
    if (phase === "failed") {
      return "fail";
    }
    if (phase === "blocked") {
      return "attn";
    }
    if (inFlight) {
      return "live";
    }
    return phase === "reported" ? "done" : "idle";
  });
  const phaseWord = $derived.by(() => {
    if (phase === "blocked") {
      return "needs an answer";
    }
    return phase === "stopping" ? stopLabel(row)?.toLowerCase() : phase;
  });
  /** The facts after its mark, before its clock: whom it reports to, or how many reports. */
  const reportsWords = $derived(
    report?.count
      ? `${report.count} report${report.count === 1 ? "" : "s"}`
      : ""
  );
  const pillWords = $derived(
    elsewhere ? `reports to ${ownerName}` : reportsWords
  );

  // Elapsed is a clock: while it runs the card re-reads it on its own, and once
  // it has settled the last report is the end of the run. A clock nobody can
  // see does not tick (motion/clock).
  const clock = tickingClock(() => inFlight);
  const startedAt = $derived(
    message.timestamp ? Date.parse(message.timestamp) : undefined
  );
  const endedAt = $derived(inFlight ? clock.now : report?.at);
  const elapsed = $derived(
    startedAt && endedAt && endedAt > startedAt
      ? formatDuration(endedAt - startedAt)
      : ""
  );

  const failure = $derived(
    row?.lastError ??
      (report?.failed ? (report.headline ?? headline(report.body)) : "")
  );

  /** Kept by the call that started it, so a card the reader opened stays open. */
  const disclosed = $derived(disclosure(message));
  const open = $derived(disclosed.get());

  /**
   * The line under the head: what it is doing, that it failed, or — closed —
   * the headline of its last report. `kind` is what a phase change swaps.
   */
  const status = $derived.by(
    (): { kind: string; text: string; err: boolean; beat: boolean } | null => {
      if (phase === "working") {
        return {
          kind: "working",
          text: currentTool
            ? `${currentTool.name} ${currentTool.glance}`.trim()
            : "working",
          err: false,
          beat: true,
        };
      }
      if (phase === "spawning") {
        return { kind: "spawning", text: "starting", err: false, beat: true };
      }
      if (phase === "failed" && failure) {
        return { kind: "failed", text: failure, err: true, beat: false };
      }
      if (report && !open) {
        return {
          kind: "report",
          text: report.headline ?? headline(report.body),
          err: report.failed,
          beat: false,
        };
      }
      return null;
    }
  );
  /**
   * Opening the card is the only sign this transcript is wanted: watching
   * subscribes its frames, the backfill reads what was stored before this tab.
   */
  const onToggle = (next: boolean) => {
    disclosed.set(next);
    if (!id) {
      return;
    }
    if (next) {
      watchDelegate(id);
      detach(readTranscript(id), "readTranscript");
    } else {
      unwatchDelegate(id);
    }
  };

  /** Its harness by name: who speaks in its transcript, and what its mark's tooltip says. */
  const agentName = $derived(speakerName(harness));
  const agent = $derived(speakerAgent(agentName));
</script>

<!-- The same rail row every branch block sits on (app.css `.rail-row`) — the
     subagent fold's grammar, with a second row for the brief and a register
     for the asks, all at the text column. Its transcript's well
     (InlineTranscript) reaches out past that column by its padding. -->
<div data-slot="rail-row" data-tx-rail class="rail-row delegate-well-at">
  <Collapsible.Root onOpenChange={onToggle} {open}>
    <!-- The head row: the trigger takes the width, the jump link beside it
         keeps its own mark-sized box so a click on it never toggles. -->
    <div
      data-slot="head"
      class="flex items-center gap-inside"
      style:--hit-gap-x="var(--spacing-inside)"
    >
      <Collapsible.Trigger data-bhead class="group/bhead flex-auto" look="head">
        <!-- The delegate's harness's live mark, playing its tone, its name
             the mark's tooltip. No tab stop of its own: it stands in the
             head's button. -->
        <Tip disabled={!harness} label={agentName} lazy>
          {#snippet children(tip)}
            <span
              {...{ ...tip, tabindex: undefined }}
              data-rail-cell
              data-slot="mark"
              aria-hidden="true"
              class="rail-cell"
              ><AgentMark
                {agent}
                size="dot"
                state={elsewhere ? "away" : agentState(tone)}
              /></span
            >
          {/snippet}
        </Tip>
        <span
          class="type-label text-tx group-hover/bhead:text-accent flex-initial min-w-0 overflow-clip text-ellipsis whitespace-nowrap transition-[color] duration-(--duration-fast) ease-out"
          >{label}</span
        >
        <span
          data-slot="chev"
          aria-hidden="true"
          class="size-icon-16 flex-none grid place-items-center text-tx-2 motion-safe:transition-[rotate] motion-safe:duration-(--duration-fast) motion-safe:ease-out group-state-open/bhead:rotate-90"
          data-box><IconChevronRight class="size-icon-16 block" /></span
        >
        <!-- Its words on their x-height in the box (.mark-text): the trim's
             room given back as padding, so the box keeps its row-mark line. -->
        {#if started}
          <Badge data-box data-slot="kind" variant="outline">session</Badge>
        {:else if type}
          <Badge data-box data-slot="kind" variant="outline">{type}</Badge>
        {/if}
        <!-- The mark says who it is; an agent with no mark is named here. -->
        {#if harness}
          <span
            data-slot="agent"
            class={hasAgentMark(agent)
              ? "sr-only"
              : "text-tx-2 type-meta flex-none whitespace-nowrap"}
            >{agentName}</span
          >
        {/if}
        <!-- Narrow: the model gives way before the title does. -->
        {#if model}
          <span
            data-slot="meta"
            class="text-tx-2 type-meta flex-initial min-w-0 overflow-clip text-ellipsis whitespace-nowrap max-desk:hidden"
            >{modelLabel(model)}</span
          >
        {/if}
        {#if mayDelegate}
          <span class="flex-none type-meta text-accent whitespace-nowrap"
            >may delegate</span
          >
        {/if}
        <!-- Its state is the mark's (the AgentMark playing its tone), its
             word said to a screen reader alone; what follows it on screen
             are facts: whom it reports to, how many reports, and its clock. -->
        <span
          class="ms-auto flex-none type-meta text-tx-2 tabular-nums whitespace-nowrap"
          data-box
          data-tone={tone}
        >
          {#if phaseWord && !elsewhere && phase !== "reported"}<span
              class="sr-only">{phaseWord}</span
            >{/if}
          <MorphText text={pillWords} />
          {#if elapsed}
            <!-- The clock is plain tabular figures: a second ticking over
                 changes digits in place, never the pill's width, and nothing
                 animates on a tick. It is a timer (live off): in the
                 transcript's log the phase words are read when they change,
                 not every second. A clock that ticks holds its width: every
                 reading up to "59m 59s" or "23h 59m" fits seven
                 digit-widths, so the pill, pushed to the end of the head,
                 never steps sideways as the seconds change. -->
            <span
              class={[
                "data-ticking:inline-block data-ticking:min-w-ch-7 data-ticking:text-end",
                pillWords && "ms-items",
              ]}
              data-ticking={inFlight || undefined}
              role="timer"
              {@attach clock.watch}>{elapsed}</span
            >
          {/if}
        </span>
      </Collapsible.Trigger>
      <!-- The way out to the delegate's own view — a glyph beside the head,
           in the muted ink until pointed at, so the head stays a disclosure
           and this stays a link. -->
      {#if id}
        <Button
          aria-label="Open {label} in its own view"
          href={conversationHref(id, boardStore.instanceIndex)}
          icon={IconExternal}
          size="icon-xs"
          title="Open {label} in its own view"
          tone="muted"
          variant="ghost"
        />
      {/if}
    </div>

    <!-- The brief: what it was asked, folded to its first lines at the text
         column. -->
    {#if brief}
      <div class="mt-inside max-w-measure">
        <div class="rail-hang">
          <FoldedWords
            disclosed={disclosureAt(message.instanceId, `${message.id}:brief`)}
            lines={3}
            source={brief}
          />
        </div>
      </div>
    {/if}

    <ChangedCall {message} />

    <!-- The lines under the head: their words at the text column, a live
         beat or an ask's dot in the glyph column under the mark. One cell: a
         phase's line and the next one's cross-fade in place. A line's glyph
         cell is one line tall, so its mark sits on the first line of a line
         that wraps. -->
    {#if status}
      <div class="grid">
        {#key status.kind}
          <p
            data-slot="now"
            class="rail-line col-start-1 row-start-1 mt-inside mb-0 items-box-start type-meta text-tx data-err:text-danger max-w-measure"
            data-err={status.err || undefined}
            in:fades
            out:fades
          >
            <!-- It breathes, as live work does (DESIGN.md, Live work breathes);
                 under reduced motion the live hue says it, nothing loops. -->
            <span
              data-slot="rail-cell"
              aria-hidden="true"
              class="rail-cell h-lh"
              >{#if status.beat}
                <LiveDot />
              {/if}</span
            >
            <span
              >{#if status.kind === "report"}<LineWords
                  source={status.text}
                />{:else}{status.text}{/if}</span
            >
          </p>
        {/key}
      </div>
    {/if}

    <!-- Closed, a report's outputs stand under its headline: each file its
         finish copied into the project's folder, drawn as what it is
         (ReportOutputs). -->
    {#if report && report.outputs.length > 0 && projectId && !open}
      <div class="rail-hang max-w-measure">
        <ReportOutputs files={report.outputs} {projectId} />
      </div>
    {/if}

    <!-- The asks register: each ask still waiting on an answer, on its own
         line, its state the needs glyph with its word for a screen reader,
         the card's only warm colour. The register is always there for an ask to
         land in; it takes room only with one in it. -->
    <ul
      class="list-none m-0 p-0 flex flex-col gap-inside max-w-measure"
      {...reflow()}
    >
      {#each waiting as ask, index (ask.key)}
        <li
          data-slot="ask"
          class="rail-line items-start type-body text-tx min-w-0 first:mt-items"
          data-flip
          title={ask.reach ? undefined : ask.detail}
        >
          <span data-slot="rail-cell" aria-hidden="true" class="rail-cell h-lh"
            ><LiveDot status="needs" /></span
          >
          <span class="sr-only">{ask.status}</span>
          {#if ask.reach}
            {const reach = $derived(ask.reach)}
            {const busy = $derived(answering?.key === ask.key)}
            {const said = $derived(
              delegateReachWords.asks(
                label,
                reach.right,
                referenceFace(reach.thing.href)?.words ?? reach.thing.label
              )
            )}
            <!-- Who asks, what approving lets it do and to what, then why in
                 its own words, and whose answer it waits on. -->
            <div class="flex min-w-0 flex-1 flex-col gap-inside" data-box>
              <p class="m-0 wrap-anywhere">
                <span class="font-medium">{label}</span>
                {delegateReachWords.asksTo[reach.right]}
                <NamedThing href={reach.thing.href} label={reach.thing.label} />
              </p>
              {#if reach.reason}
                <div class="wrap-anywhere">
                  <ToolProse quiet source={reach.reason} />
                </div>
              {/if}
              {#if ask.request}
                {const request = $derived(ask.request)}
                {#if reach.onlyPerson !== null}
                  <p class="m-0 type-meta text-tx-2">
                    {reach.onlyPerson
                      ? delegateReachWords.onlyYou
                      : delegateReachWords.youOrSession}
                  </p>
                {/if}
                {#if refusals[ask.key]}
                  <ErrorText
                    message={refusals[ask.key] ?? ""}
                    title={delegateReachWords.refused}
                  />
                {/if}
                <div data-slot="peers" class="mt-inside">
                  <ActRow>
                    {#snippet back()}
                      <Button
                        data-deny
                        aria-label={delegateReachWords.denyAsk(said)}
                        hit="always"
                        disabled={busy && answering?.allow === true}
                        icon={IconClose}
                        label={delegateReachWords.deny}
                        onclick={() => answerReach(ask.key, request, false)}
                        pending={busy && answering?.allow === false}
                        pendingLabel={delegateReachWords.denying}
                        size="sm"
                        variant="neutral"
                      />
                    {/snippet}
                    {#snippet on()}
                      <Button
                        data-approve
                        aria-label={delegateReachWords.allowAsk(said)}
                        hit="always"
                        disabled={busy && answering?.allow === false}
                        icon={IconTick}
                        label={delegateReachWords.allow}
                        onclick={() => answerReach(ask.key, request, true)}
                        pending={busy && answering?.allow === true}
                        pendingLabel={delegateReachWords.allowing}
                        size="sm"
                        primary={index === 0 ? claim : undefined}
                      />
                    {/snippet}
                  </ActRow>
                </div>
              {/if}
            </div>
          {:else}
            <span class="min-w-0 wrap-anywhere">{ask.short}</span>
          {/if}
          {#if ask.at !== undefined}
            <!-- How long it has waited: the state of the work behind it. -->
            <span class="ms-auto flex h-lh shrink-0 items-center">
              <time
                data-slot="when"
                class="type-meta whitespace-nowrap text-tx-2"
                datetime={new Date(ask.at).toISOString()}
                title={new Date(ask.at).toLocaleString()}
                >{formatDistanceToNow(new Date(ask.at))}</time
              >
            </span>
          {/if}
        </li>
      {/each}
    </ul>

    <Collapsible.Content>
      <InlineTranscript afterCount={report ? 1 : 0} {agentName} {id} {open}>
        {#snippet delegate(child: Message)}
          <Self message={child} />
        {/snippet}
        <!-- The report closes the card: drawn after the last of its rows. -->
        {#snippet after()}
          {#if report}
            <Elevated
              as="section"
              look="inset"
              class="group/report mt-groups"
              data-delegate-failed={report.failed || undefined}
              data-failed={report.failed || undefined}
            >
              <h4
                class="type-label tracking-caps uppercase text-tx-2 group-data-failed/report:text-danger mb-items"
              >
                {report.failed ? "Report, failed" : "Report"}
                {#if report.count > 1}
                  <span class="ms-items">latest of {report.count}</span>
                {/if}
              </h4>
              <MessageBody source={report.body} />
            </Elevated>
          {/if}
        {/snippet}
      </InlineTranscript>
    </Collapsible.Content>
  </Collapsible.Root>
</div>
