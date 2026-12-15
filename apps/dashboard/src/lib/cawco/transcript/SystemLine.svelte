<script lang="ts">
  import type { ArtifactKind } from "@cawco/core/artifact-kinds";
  import {
    ARTIFACT_RESPONSES,
    ITEM_CONCLUDED,
    MOVED_HERE,
    RETURN_RECAP,
  } from "@cawco/core/harness";
  import { returnRecapWords } from "@cawco/core/words/return-recap";
  import { transcriptWords } from "@cawco/core/words/transcript";
  import type { Component } from "svelte";
  import { showArtifact } from "#lib/cawco/artifact-api.js";
  import { wakeFromRecap } from "#lib/cawco/return-recap-api.js";
  import { revealPreview } from "#lib/cawco/stores/previews.svelte.js";
  import { sessionsState } from "#lib/cawco/stores/sessions.svelte.js";
  import { Button } from "#lib/components/ui/button/index.js";
  import * as Collapsible from "#lib/components/ui/collapsible/index.js";
  import { wellVariants } from "#lib/components/ui/well/index.js";
  import {
    IconArtifactCanvas,
    IconArtifactPage,
    IconArtifactSheet,
    IconChevronRight,
    IconError,
    IconGlobe,
    IconInfo,
    IconStop,
    IconSuccess,
    IconTerminal,
    IconWindow,
  } from "#lib/icons.js";
  import MessageBody from "../MessageBody.svelte";
  import { CAW_EVENT } from "../turn/voice";
  /**
   * The transcript's non-turn lines: a command's output in a recessed well, a
   * system note folded on the rail, and a failure or refusal as a named card
   * with its handoff. Everything the transcript carries that is neither a turn
   * nor a tool call lands here.
   */
  import type { Message } from "../types";
  import type { HarnessNote } from "./rows";

  let {
    message,
    /**
     * A parsed harness notification, rendered instead of a message. Same rail,
     * same fold — but its body is a subagent's markdown report, so it opens
     * through MessageBody rather than a `pre`.
     */
    harness,
    disclosed,
  }: {
    message?: Message;
    harness?: HarnessNote;
    /** Whether the reader has this line open, kept per session by its row. */
    disclosed: { get: () => boolean; set: (open: boolean) => void };
  } = $props();

  const type = $derived(message?.type);
  const isOutput = $derived(type === "ui.command_output");
  const isFail = $derived(
    type === "ui.error" ||
      type === "ui.session_error" ||
      type === "result.error"
  );
  /** The operator's own stop, acknowledged — never a failure card. */
  const isInterrupted = $derived(type === "ui.interrupted");
  const title = $derived(
    message?.metadata?.errorTitle ?? message?.metadata?.noteTitle ?? "Note"
  );
  /** A failure card's heading is never the meaningless "Note". */
  const failTitle = $derived(
    message?.metadata?.errorTitle ?? transcriptWords.turnFailed
  );
  /**
   * What the folded line SAYS. A note that carries a real title (a failed
   * hook, a local command's name) shows that title — its content is the
   * payload, which is exactly what must never be flattened into the trigger
   * line. Only a note with no title at all falls back to its content.
   */
  const named = $derived(
    !!(message?.metadata?.noteTitle || message?.metadata?.errorTitle)
  );
  const foldTitle = $derived(named ? title : message?.content || title);
  /**
   * What opens under it. A command echo keeps its mono well; a titled note's
   * content (a hook's output, the reminder text) reads as prose through
   * MessageBody. A note whose content IS its shown line has nothing to open.
   */
  const foldCommand = $derived(message?.metadata?.command);
  const foldBody = $derived(
    !foldCommand &&
      named &&
      message?.content &&
      message.content.trim() !== foldTitle
      ? message.content
      : undefined
  );

  const open = $derived(disclosed.get());

  /**
   * Something that woke a project's Caw (a routine, an attempt landing, a
   * task waiting on you): its line is code, so it stands in the dashed box,
   * and when it happened is said in the reader's own time.
   */
  const wokeCaw = $derived(message?.metadata?.noteKind === CAW_EVENT);
  /**
   * The line a session moved to its machine opens on (core `MOVED_HERE`):
   * what moved, with the done glyph, and what stayed under it, open. It is
   * where the project came from, kept in history, so nothing is folded. And
   * the line a session the hub started ends on (core `ITEM_CONCLUDED`):
   * what it concluded, with the same glyph.
   */
  const moved = $derived(
    message?.metadata?.subtype === MOVED_HERE ||
      message?.metadata?.subtype === ITEM_CONCLUDED
  );
  /**
   * One of CawCo's artifact notices to the session (core `ARTIFACT_NOTICES`,
   * drawn as `ARTIFACT_RESPONSES`): one quiet line, its lead ("Comments on")
   * and the artifact's title, which opens it, and whether the agent has read
   * it yet. The sentence the agent reads is never drawn.
   */
  const responses = $derived(
    message?.metadata?.subtype === ARTIFACT_RESPONSES &&
      message.metadata.artifactId
      ? {
          id: message.metadata.artifactId,
          title: message.metadata.artifactTitle ?? "",
          kind: message.metadata.artifactKind ?? "page",
          lead: message.metadata.artifactLead ?? "",
        }
      : null
  );
  const RESPONSE_GLYPHS: Record<ArtifactKind, Component<{ class?: string }>> = {
    page: IconArtifactPage,
    canvas: IconArtifactCanvas,
    preview: IconWindow,
    component: IconArtifactSheet,
    browser: IconGlobe,
  };
  const ResponseGlyph = $derived(RESPONSE_GLYPHS[responses?.kind ?? "page"]);
  const responsesState = $derived.by(() => {
    if (message?.state === "failed") {
      return "not sent";
    }
    return message?.state === "pending" ? "waiting for the agent" : "read";
  });
  let opening = $state(false);
  let openFailed = $state<string | null>(null);
  /** Brings the artifact to the front of the session's panel, as its tool row's card does. */
  async function openResponses() {
    if (!(message && responses) || opening) {
      return;
    }
    opening = true;
    openFailed = null;
    try {
      await showArtifact(message.instanceId, responses.id);
      revealPreview(message.instanceId);
    } catch (error) {
      openFailed = error instanceof Error ? error.message : String(error);
    } finally {
      opening = false;
    }
  }
  /**
   * The return's recap line (core `RETURN_RECAP`) offers one button: the
   * session is sent one turn, the person's act, to tell them what it held
   * for them while they were away (hub return-recap.ts `wake`). It stands
   * until pressed, pending from the press while the turn it sent runs (its
   * send unread, then its session's turn under way with no send after it),
   * and is gone after.
   */
  const recapLine = $derived(
    message?.metadata?.subtype === RETURN_RECAP
      ? message.metadata.recapLine
      : undefined
  );
  const recapWoke = $derived(message?.metadata?.recapWoke);
  const wakeRunning = $derived.by(() => {
    if (!(message && recapWoke)) {
      return false;
    }
    const blocks = sessionsState.sessions[message.instanceId]?.blocks ?? [];
    const at = blocks.findIndex((block) => block.id === recapWoke);
    const sent = blocks[at];
    if (!sent) {
      return false;
    }
    // A send drawn after it started any turn under way now.
    const later = blocks
      .slice(at + 1)
      .some((block) => block.state !== undefined);
    return (
      sent.state === "pending" ||
      (sessionsState.sessions[message.instanceId]?.busy === true && !later)
    );
  });
  let waking = $state(false);
  let wakeFailed = $state<string | null>(null);
  async function wake() {
    if (!(message && recapLine) || waking) {
      return;
    }
    waking = true;
    wakeFailed = null;
    try {
      await wakeFromRecap(message.instanceId, recapLine);
    } catch (error) {
      wakeFailed = error instanceof Error ? error.message : String(error);
    } finally {
      waking = false;
    }
  }
  const eventAt = $derived(
    wokeCaw && message?.timestamp ? new Date(message.timestamp) : null
  );
  const eventClock = $derived(
    eventAt
      ? eventAt.toLocaleTimeString(undefined, {
          hour: "2-digit",
          minute: "2-digit",
          hour12: false,
        })
      : ""
  );
</script>

<!-- A note's mark and its words, at the rail's glyph cell and text column. -->
{#snippet noteHead(title: string)}
  <span data-slot="rail-cell" class="rail-cell"
    ><IconInfo class="size-icon-16" /></span
  >
  <span data-slot="ftitle" class="min-w-0 overflow-clip text-ellipsis"
    >{title}</span
  >
{/snippet}

<!-- A harness note's line: its summary and how it went, the one word on
     the line that is allowed to carry colour. -->
{#snippet harnessHead(note: HarnessNote)}
  {@render noteHead(note.title)}
  {#if note.status}
    <span
      data-slot="hstatus"
      class="flex-none text-tx-2 data-bad:text-danger"
      data-bad={note.status === "failed" || undefined}>{note.status}</span
    >
  {/if}
{/snippet}

<!-- A folded note's line: its title and, when it says, the time it happened. -->
{#snippet foldHead()}
  {@render noteHead(foldTitle)}
  {#if eventAt}
    <time
      data-slot="num"
      data-eat
      class="flex-none ms-space-2 font-normal text-tx-2 num"
      datetime={eventAt.toISOString()}>{eventClock}</time
    >
  {/if}
{/snippet}

<!-- The recap's button, hung at the text column under its line, and why a
     press did not go under it. -->
{#snippet recapWake()}
  {#if recapLine && (!recapWoke || wakeRunning)}
    <div data-slot="recap-wake" class="mt-space-2 rail-hang">
      <Button
        label={returnRecapWords.wake}
        onclick={wake}
        pending={waking || wakeRunning}
        pendingGlyph="sending"
        size="xs"
      />
    </div>
  {/if}
  {#if wakeFailed}
    <p
      data-slot="reason"
      class="mt-space-1 mb-0 type-meta text-danger rail-hang"
    >
      {wakeFailed}
    </p>
  {/if}
{/snippet}

<!-- The disclosure chevron after a note's words. -->
{#snippet chevron()}
  <span
    data-open={open || undefined}
    class="inline-flex flex-none data-open:rotate-90 motion-safe:transition-[rotate] motion-safe:duration-(--duration-fast) motion-safe:ease-out"
    data-box><IconChevronRight class="size-icon-16" /></span
  >
{/snippet}

<!-- Every line here is a rail row (app.css `rail-row`): its mark in the
     glyph cell, its words at the text column, a disclosure chevron after the
     words, and whatever opens under it hung at the text column. -->
{#if harness}
  <!-- Harness plumbing, folded onto the rail: the summary and how it went on
       one quiet line, the report itself behind it. -->
  <div data-tx-rail data-slot="note" class="type-label text-tx-2 rail-row">
    {#if harness.body}
      <Collapsible.Root bind:open={disclosed.get, disclosed.set}>
        <!-- The harness fold: a notification the operator never wrote, on
             the same rail as every other note: the summary, how it went,
             and the report one click behind them. -->
        <Collapsible.Trigger class="max-w-full" look="note">
          {@render harnessHead(harness)}
          {@render chevron()}
        </Collapsible.Trigger>
        <Collapsible.Content>
          <!-- The report hangs at the text column under the line that opens
               it, and keeps MessageBody's own 74ch measure. -->
          <div class="mt-space-3 rail-hang">
            <MessageBody source={harness.body} />
          </div>
        </Collapsible.Content>
      </Collapsible.Root>
    {:else}
      <!-- Nothing to open, so nothing that looks openable: a chevron over an
           empty body is the dead disclosure the tool rows already refuse. -->
      <span class="inline-flex max-w-full type-label text-tx-2 rail-line">
        {@render harnessHead(harness)}
      </span>
    {/if}
  </div>
{:else if type === "system.task"}
  <!-- A plain task's completion: the verb AND the task it reports. A bare
       "task done" with no reference to which task is a line that says nothing.
       The verb holds body ink; only failure carries colour. WHICH task, in
       the same muted register as every note: ellipsized, never wrapped. -->
  <div data-tx-rail data-slot="note" class="type-label text-tx-2 rail-row">
    <span class="inline-flex max-w-full type-label text-tx-2 rail-line">
      <span data-slot="rail-cell" class="rail-cell"
        ><IconInfo class="size-icon-16" /></span
      >
      <span
        class="flex-none text-tx data-bad:text-danger"
        data-bad={message?.content === "task failed" || undefined}
        >{message?.content}</span
      >
      {#if message?.metadata?.result}
        <span
          class="min-w-0 overflow-clip text-ellipsis whitespace-nowrap text-tx-2"
          >{message.metadata.result}</span
        >
      {/if}
    </span>
  </div>
{:else if isOutput}
  <!-- A command's output: the command it answers on the line, the output in
       its recessed well under it: its text at the text column, the well
       reaching out past it by its own padding. -->
  <div data-tx-rail data-slot="note" class="type-label text-tx-2 rail-row">
    <span class="inline-flex max-w-full type-label text-tx-2 rail-line">
      <span data-slot="rail-cell" class="rail-cell"
        ><IconTerminal class="size-icon-16" /></span
      >
      <span data-slot="ftitle" class="min-w-0 overflow-clip text-ellipsis"
        >{foldCommand ?? "Output"}</span
      >
    </span>
    <pre
      class={wellVariants({
        look: "code",
        class:
          "mt-space-2 ms-system-line-well-x overflow-x-auto whitespace-pre-wrap",
      })}
      data-slot="well">{message?.content}</pre>
  </div>
{:else if isInterrupted}
  <!-- One quiet word for a deliberate act. The colour budget is for things
       that happened TO the operator, not things they did. -->
  <div data-tx-rail data-slot="note" class="type-label text-tx-2 rail-row">
    <span class="inline-flex max-w-full type-label text-tx-2 rail-line">
      <span data-slot="rail-cell" class="rail-cell"
        ><IconStop class="size-icon-16" /></span
      >
      <span data-slot="ftitle" class="min-w-0 overflow-clip text-ellipsis"
        >Interrupted</span
      >
    </span>
  </div>
{:else if responses}
  <!-- An artifact's responses: the line names it, and the name is the way to
       it — Peer's sender link, as a button, since it opens the panel rather
       than going anywhere. The state word follows it. Waiting for the agent:
       MessageRow's queued presence, as Peer has it. -->
  <div
    data-tx-rail
    data-slot="note"
    class="type-label text-tx-2 data-waiting:opacity-70 rail-row"
    data-artifact-responses={responses.id}
    data-waiting={message?.state === "pending" || undefined}
  >
    <span
      class="inline-flex max-w-full type-label text-tx-2 gap-space-2 items-baseline rail-line"
    >
      <span data-slot="rail-cell" class="rail-cell"
        ><ResponseGlyph class="size-icon-16" /></span
      >
      <!-- Clipped along the line only, so the name's reach above and
           below it (`hitbox`) is never cut. -->
      <span data-slot="ftitle" class="min-w-0 overflow-x-clip text-ellipsis"
        >{responses.lead}
        <button
          aria-busy={opening}
          data-slot="aname"
          class="select-none hitbox pointer-fine:hitbox:pointer-area pointer-coarse:hitbox:touch-area py-0 px-0 text-tx underline decoration-line underline-offset-2 focus-halo focus-visible:rounded-xs hover:text-accent can-hover:motion-safe:transition-[color] can-hover:motion-safe:duration-(--duration-fast) can-hover:motion-safe:ease-out"
          onclick={openResponses}
          title="Open {responses.title}"
          type="button"
        >
          {responses.title}
        </button></span
      >
      <span
        data-slot="hstatus"
        class="flex-none text-tx-2 font-normal data-bad:text-danger"
        data-bad={message?.state === "failed" || undefined}
        >{responsesState}</span
      >
    </span>
    {#if message?.state === "failed" && message.metadata?.sendFailed}
      <p
        data-slot="reason"
        class="mt-space-1 mb-0 type-meta text-danger rail-hang"
      >
        {message.metadata.sendFailed}
      </p>
    {:else if openFailed}
      <p
        data-slot="reason"
        class="mt-space-1 mb-0 type-meta text-danger rail-hang"
      >
        {openFailed}
      </p>
    {/if}
  </div>
{:else if moved}
  <!-- Where the project came from: the done glyph in its status ink, what
       moved on the line, and what stayed under it in the meta voice. -->
  <div
    data-tx-rail
    data-slot="note"
    data-moved
    class="type-label text-tx-2 rail-row"
  >
    <span class="inline-flex max-w-full type-label text-tx-2 rail-line">
      <span data-slot="rail-cell" class="text-success rail-cell"
        ><IconSuccess class="size-icon-16" /></span
      >
      <span
        data-slot="ftitle"
        class="min-w-0 overflow-visible text-ellipsis whitespace-normal wrap-anywhere"
        >{title}</span
      >
    </span>
    {#if message?.content}
      <p class="mt-space-1 mb-0 type-meta text-tx-2 rail-hang">
        {message.content}
      </p>
    {/if}
  </div>
{:else if isFail}
  <!-- A failure takes the rail like every other line, the rail in its own
       ink: what failed on the line, said by its glyph and its title in the
       danger ink, and why under it. -->
  <div data-tx-rail data-slot="note" class="type-label text-tx rail-row">
    <span class="inline-flex max-w-full type-label text-danger rail-line">
      <span data-slot="rail-cell" class="rail-cell"
        ><IconError class="size-icon-16" /></span
      >
      <span data-slot="ftitle" class="min-w-0 overflow-clip text-ellipsis"
        >{failTitle}</span
      >
    </span>
    <p class="mt-space-1 mb-0 type-body whitespace-pre-wrap rail-hang">
      {message?.content}
    </p>
  </div>
{:else if foldCommand || foldBody}
  <div data-tx-rail data-slot="note" class="type-label text-tx-2 rail-row">
    <Collapsible.Root bind:open={disclosed.get, disclosed.set}>
      <Collapsible.Trigger look="note">
        {@render foldHead()}
        {@render chevron()}
      </Collapsible.Trigger>
      <Collapsible.Content>
        {#if foldCommand}
          <pre
            class={wellVariants({
              look: "code",
              class:
                "mt-space-2 ms-system-line-well-x overflow-x-auto whitespace-pre-wrap",
            })}
            data-slot="well">{foldCommand}</pre>
        {:else if foldBody}
          <div class="mt-space-3 rail-hang">
            <MessageBody source={foldBody} />
          </div>
        {/if}
      </Collapsible.Content>
    </Collapsible.Root>
    {@render recapWake()}
  </div>
{:else}
  <!-- Nothing to open, so nothing that looks openable — the same dead-disclosure
       refusal the harness line and the tool rows already make. -->
  <div data-tx-rail data-slot="note" class="type-label text-tx-2 rail-row">
    <span class="inline-flex max-w-full rail-line">
      {@render foldHead()}
    </span>
    {@render recapWake()}
  </div>
{/if}
