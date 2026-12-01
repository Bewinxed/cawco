<script lang="ts">
  import type { Activity } from "@cawco/core/activity";
  import { startsAny } from "@cawco/core/delegate-types";
  import { detach } from "@cawco/core/detach";
  import type { DelegateAskStatus } from "@cawco/core/protocol";
  import { REACH_ASK_TOOL } from "@cawco/core/reach-rights";
  import { delegateReachWords } from "@cawco/core/words/delegates";
  import { Button } from "#lib/components/ui/button/index.js";
  import * as Collapsible from "#lib/components/ui/collapsible/index.js";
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
  import {
    IconChevronRight,
    IconClose,
    IconExternal,
    IconTick,
  } from "#lib/icons.js";
  import { failureWords } from "#lib/platform/hub-read.js";
  import { tickingClock } from "#lib/platform/motion/clock.svelte.js";
  import { dur, easeOut } from "#lib/platform/motion/curves.svelte.js";
  import { reflow } from "#lib/platform/motion/rows.svelte.js";
  import { formatDuration } from "#lib/utils/time.js";

  import ErrorText from "../ErrorText.svelte";
  import { conversationHref } from "../links";
  import MessageBody from "../MessageBody.svelte";
  import { markHue, sessionSprite } from "../mark";
  import { modelLabel } from "../models.svelte";
  import {
    sessionAnswer,
    sessionPlace,
    sessionTitle,
  } from "../session-names.svelte";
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
  import Self from "./Delegate.svelte";
  import { disclosure } from "./disclosure.svelte";
  import InlineTranscript from "./InlineTranscript.svelte";
  import {
    askDetail,
    askDetailOf,
    askShort,
    askShortOf,
    headline,
    matchesSession,
  } from "./present";
  import ReportOutputs from "./ReportOutputs.svelte";
  import { trayCard } from "./tray.svelte";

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
      status: DelegateAskStatus;
      short: string;
      detail: string;
      /** A reach ask's request, which the person answers here as its parent would; null for any other ask. */
      reach: string | null;
    }> => {
      if (!id || elsewhere) {
        return [];
      }
      if (record && record.asks > 0) {
        return record.pending.map((ask) => ({
          key: String(ask.id),
          status: ask.status ?? "pending",
          short: askShortOf(ask.toolName, ask.payload.input ?? {}),
          detail: askDetailOf(ask.toolName, ask.payload.input ?? {}),
          reach: ask.toolName === REACH_ASK_TOOL ? ask.requestId : null,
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
            status,
            short: askShort(ask.content),
            detail: askDetail(ask.content),
            reach: null,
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
  const phaseWord = $derived(phase === "blocked" ? "needs an answer" : phase);
  /** What the pill says before its clock: the phase, and how many reports. */
  const pillWords = $derived(
    elsewhere
      ? `reports to ${ownerName}`
      : [
          phase === "reported" ? "" : phaseWord,
          report?.count
            ? `${report.count} report${report.count === 1 ? "" : "s"}`
            : "",
        ]
          .filter(Boolean)
          .join(" · ")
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
   * A phase change cross-fades the line in one cell over --duration-control, the
   * old one going as the new one comes. A line with nothing after it — the
   * report's headline as the card opens — goes at once, as it always has.
   */
  function lineSwap(_node: Element) {
    return {
      duration: dur("--duration-control"),
      easing: easeOut,
      css: (t: number) => `opacity: ${t}`,
    };
  }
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

  const agentName = $derived(harness || "delegate");
  const seed = $derived(id ?? meta.toolId);
  /** Its mark's hue, seeded where it works as every mark of it is (session-names.svelte.ts). */
  const hueSeed = $derived(id ? sessionPlace(id) : meta.toolId);
  const Sprite = $derived(sessionSprite(seed));
</script>

<!-- The same rail row every branch block sits on (app.css `.rail-row`) — the
     subagent fold's grammar, with a second row for the brief and a register
     for the asks, all at the text column. Its transcript's well
     (InlineTranscript) reaches out past that column by its padding. -->
<div
  data-slot="rail-row"
  data-tx-rail
  class="rail-row"
  style:--well-at="calc(var(--x-hang) - var(--spacing-space-1))"
>
  <Collapsible.Root onOpenChange={onToggle} {open}>
    <!-- The head row: the trigger takes the width, the jump link beside it
         keeps its own mark-sized box so a click on it never toggles. -->
    <div
      data-slot="head"
      class="flex items-center gap-space-1"
      style:--hit-gap-x="var(--spacing-space-1)"
    >
      <Collapsible.Trigger data-bhead class="group/bhead flex-auto" look="head">
        <!-- The mark the delegate tray's chip flies out of, the first time
             this card leaves the view (tray.svelte.ts): the delegate's
             sprite on its hue, filling the glyph cell. -->
        <span
          data-rail-cell
          data-slot="mark"
          aria-hidden="true"
          class="rail-cell rounded-xs bg-mark-overlay bg-(--mark-bg)"
          style:--mark-bg="var(--color-mark-{markHue(hueSeed)})"
          {@attach trayCard(() => (elsewhere ? null : id))}
          ><Sprite class="size-space-3 block text-mark-glyph" /></span
        >
        <span
          class="font-(family-name:--font-mono) text-ink-strong group-hover/bhead:text-brand-ink flex-initial min-w-0 overflow-clip text-ellipsis whitespace-nowrap transition-[color] duration-(--duration-control) ease-out"
          >{label}</span
        >
        <span
          data-slot="chev"
          aria-hidden="true"
          class="size-icon-sm flex-none grid place-items-center text-ink-muted motion-safe:transition-[rotate] motion-safe:duration-(--duration-control) motion-safe:ease-out group-state-open/bhead:rotate-90"
          data-box><IconChevronRight class="size-icon-sm block" /></span
        >
        <!-- Its words on their x-height in the box (.mark-text): the trim's
             room given back as padding, so the box keeps its row-mark line. -->
        {#if started}
          <span
            data-slot="kind"
            class="mark-text flex-none text-size-meta font-normal text-ink-strong border border-border-hairline rounded-xs py-(--kind-py) px-space-2 leading-c-row-mark whitespace-nowrap"
            data-box
            style:--kind-py="calc((1lh - 1ex) / 2)">session</span
          >
        {:else if type}
          <span
            data-slot="kind"
            class="mark-text flex-none text-size-meta font-normal text-ink-strong border border-border-hairline rounded-xs py-(--kind-py) px-space-2 leading-c-row-mark whitespace-nowrap"
            data-box
            style:--kind-py="calc((1lh - 1ex) / 2)">{type}</span
          >
        {/if}
        <!-- Narrow: the model and harness give way before the name does. -->
        {#if harness}
          <span
            data-slot="meta"
            class="text-ink-muted text-size-meta font-normal flex-initial min-w-0 overflow-clip text-ellipsis whitespace-nowrap max-desk:hidden"
            >{harness}</span
          >
        {/if}
        {#if model}
          <span
            data-slot="meta"
            class="text-ink-muted text-size-meta font-normal flex-initial min-w-0 overflow-clip text-ellipsis whitespace-nowrap max-desk:hidden"
            >{modelLabel(model)}</span
          >
        {/if}
        {#if mayDelegate}
          <span
            class="flex-none text-size-meta font-normal text-brand-ink whitespace-nowrap"
            >may delegate</span
          >
        {/if}
        <!-- Its words on their x-height in the box (.mark-text): a row gap
             past the trim's room given back, so the box keeps its height. A phase
             change carries its tone across with its words. -->
        <span
          class="mark-text ms-auto flex-none text-size-meta font-normal num rounded-xs py-(--pill-py) px-space-2 bg-status-idle-bg text-status-idle-ink whitespace-nowrap transition-[background-color,color] duration-(--duration-control) ease-out tone-live:bg-status-live-bg tone-live:text-status-live-ink tone-attn:bg-status-attn-bg tone-attn:text-status-attn-ink tone-done:bg-status-done-bg tone-done:text-status-done-ink tone-fail:bg-status-fail-bg tone-fail:text-status-fail-ink"
          data-tone={tone}
          data-delegate-tone={tone}
          data-box
          style:--pill-py="calc(var(--spacing-space-row) + (1lh - 1ex) / 2)"
        >
          <MorphText text={pillWords} />
          {#if elapsed}
            {pillWords ? " · " : ""}
            <!-- The clock is plain tabular figures: a second ticking over
                 changes digits in place, never the pill's width, and nothing
                 animates on a tick. It is a timer (live off): in the
                 transcript's log the phase words are read when they change,
                 not every second. A clock that ticks holds its width: every
                 reading up to "59m 59s" or "23h 59m" fits seven
                 digit-widths, so the pill, pushed to the end of the head,
                 never steps sideways as the seconds change. -->
            <span
              class="data-ticking:inline-block data-ticking:min-w-c-elapsed-w data-ticking:text-end"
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
        <a
          aria-label="Open {label} in its own view"
          class="touch-hit flex-none size-c-mark grid place-items-center rounded-xs text-ink-muted transition-[color,background] duration-(--duration-control) ease-out hover:text-brand-ink hover:bg-surface-hover"
          href={conversationHref(id, boardStore.instanceIndex)}
          title="Open {label} in its own view"
        >
          <IconExternal class="size-icon-sm block" />
        </a>
      {/if}
    </div>

    <!-- The brief: the first line of what it was asked, at the text column.
         headline() is the whole first line; the wrap is the layout's. -->
    {#if brief}
      <p
        class="rail-hang mt-space-1 mb-0 type-body text-ink-muted max-w-c-measure wrap-anywhere"
      >
        {headline(brief)}
      </p>
    {/if}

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
            class="rail-line col-start-1 row-start-1 mt-space-1 mb-0 items-box-start text-size-meta font-normal text-ink-strong data-err:text-status-fail-ink leading-body max-w-c-measure"
            data-err={status.err || undefined}
            in:lineSwap
            out:lineSwap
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
            <span>{status.text}</span>
          </p>
        {/key}
      </div>
    {/if}

    <!-- Closed, a report's outputs stand under its headline: each file its
         finish copied into the project's folder, drawn as what it is
         (ReportOutputs). -->
    {#if report && report.outputs.length > 0 && projectId && !open}
      <div class="rail-hang max-w-c-measure">
        <ReportOutputs files={report.outputs} {projectId} />
      </div>
    {/if}

    <!-- The asks register: each ask still waiting on an answer, on its own
         line with its state in words — the dot is the second cue, and the
         card's only warm colour. The register is always there for an ask to
         land in; it takes room only with one in it. -->
    <ul
      class="list-none m-0 p-0 flex flex-col gap-space-row max-w-c-measure"
      {@attach reflow()}
    >
      {#each waiting as ask (ask.key)}
        <li
          data-slot="ask"
          class="rail-line items-baseline type-body text-ink-strong min-w-0 first:mt-space-1"
          data-flip
          title={ask.detail}
        >
          <span data-slot="rail-cell" aria-hidden="true" class="rail-cell h-lh"
            ><span
              data-slot="dot"
              class="size-(--status-dot-size) rounded-pill bg-status-attn-ink"
            ></span></span
          >
          <span
            class="flex-none text-size-meta font-normal text-status-attn-ink uppercase tracking-caps"
            >{ask.status}</span
          >
          <span class="min-w-0 wrap-anywhere">{ask.short}</span>
          {#if ask.reach}
            {@const request = ask.reach}
            {@const busy = answering?.key === ask.key}
            <span
              data-slot="peers"
              class="ms-auto flex flex-none items-center gap-space-2 coarse:gap-space-4"
            >
              {#if refusals[ask.key]}
                <ErrorText
                  message={refusals[ask.key] ?? ""}
                  title={delegateReachWords.refused}
                />
              {/if}
              <Button
                data-deny
                aria-label={delegateReachWords.denyAsk(ask.short)}
                answer="deny"
                hit="always"
                disabled={busy && answering?.allow === true}
                icon={IconClose}
                label={delegateReachWords.deny}
                onclick={() => answerReach(ask.key, request, false)}
                pending={busy && answering?.allow === false}
                pendingLabel={delegateReachWords.denying}
                size="sm"
                variant="secondary"
              />
              <Button
                data-approve
                aria-label={delegateReachWords.allowAsk(ask.short)}
                answer="approve"
                hit="always"
                disabled={busy && answering?.allow === false}
                icon={IconTick}
                label={delegateReachWords.allow}
                onclick={() => answerReach(ask.key, request, true)}
                pending={busy && answering?.allow === true}
                pendingLabel={delegateReachWords.allowing}
                size="sm"
                variant="secondary"
              />
            </span>
          {/if}
        </li>
      {/each}
    </ul>

    <Collapsible.Content reveal>
      <InlineTranscript afterCount={report ? 1 : 0} {agentName} {id} {open}>
        {#snippet delegate(child: Message)}
          <Self message={child} />
        {/snippet}
        <!-- The report closes the card: drawn after the last of its rows. -->
        {#snippet after()}
          {#if report}
            <section
              data-delegate-failed={report.failed || undefined}
              class="group/report mt-space-4 p-space-3 rounded-xs bg-surface-raised shadow-tile"
              data-failed={report.failed || undefined}
            >
              <h4
                class="text-size-label font-medium tracking-caps uppercase text-ink-muted group-data-failed/report:text-status-fail-ink mb-space-2"
              >
                {report.failed ? "Report — failed" : "Report"}
                {#if report.count > 1}
                  · latest of {report.count}
                {/if}
              </h4>
              <MessageBody source={report.body} />
            </section>
          {/if}
        {/snippet}
      </InlineTranscript>
    </Collapsible.Content>
  </Collapsible.Root>
</div>
