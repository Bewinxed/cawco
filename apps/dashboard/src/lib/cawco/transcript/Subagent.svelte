<script lang="ts">
  import { Badge } from "#lib/components/ui/badge/index.js";
  import CollapsibleLazy from "#lib/components/ui/collapsible/collapsible-lazy.svelte";
  import * as Collapsible from "#lib/components/ui/collapsible/index.js";
  import {
    above,
    Elevated,
    elevatedVariants,
  } from "#lib/components/ui/elevated/index.js";
  import { LiveDot } from "#lib/components/ui/live-dot/index.js";
  import { wellVariants } from "#lib/components/ui/well/index.js";
  import { IconChevronRight } from "#lib/icons.js";
  import { tickingClock } from "#lib/platform/motion/clock.svelte.js";
  import type { SubagentState } from "#lib/utils/flow-types.js";
  import { formatDuration } from "#lib/utils/time.js";
  import MessageBody from "../MessageBody.svelte";
  import { markColour, markHue, sessionSprite } from "../mark";
  import { modelLabel } from "../models.svelte";
  /**
   * A harness subagent — the run a Task call spawned in-process, folded onto
   * the parent's spine as a branch you can watch rather than a paragraph you
   * read. A fleet delegate is a session of its own and has its own card. The head is its
   * identity and a status pill; the live line says what it is doing at this
   * instant; the fold opens its own transcript, rendered through the same row
   * grammar as the main one (`branchRows`).
   */
  import type { Message } from "../types";
  import CompactionDivider from "./CompactionDivider.svelte";
  import { disclosure } from "./disclosure.svelte";
  import MessageRow from "./MessageRow.svelte";
  import { headline, subagentView } from "./present";
  import { branchRows, wellRuns } from "./rows";
  import Thinking from "./Thinking.svelte";
  import ToolGroup from "./ToolGroup.svelte";

  let { branch, spawn }: { branch: SubagentState; spawn: Message } = $props();

  const view = $derived(subagentView(branch));
  /** Kept by the call that spawned it, so a branch the reader opened stays open. */
  const open = $derived(disclosure(spawn));
  const rows = $derived(branchRows(branch));
  const runs = $derived(wellRuns(rows));
  const seed = $derived(branch.toolUseId || branch.subagentType);
  const Sprite = $derived(sessionSprite(seed));
  const title = $derived(
    branch.description ||
      spawn.metadata?.subagentDescription ||
      branch.subagentType
  );
  const model = $derived(branch.model ?? spawn.metadata?.subagentModel);
  const failed = $derived(branch.status === "error");
  const phase = $derived.by(() => {
    if (failed) {
      return "failed";
    }
    return view.running ? "running" : "done";
  });

  // Elapsed is a clock, not a frame: a running branch has to re-read it on its
  // own, or the pill freezes at whatever second its last message arrived — and
  // only while the card is on show, or a page nobody is looking at spends a
  // second a row re-writing text (motion/clock).
  const clock = tickingClock(() => view.running);
  const elapsed = $derived(
    formatDuration(
      (branch.completedAt ? Date.parse(branch.completedAt) : clock.now) -
        Date.parse(branch.startedAt)
    )
  );

  /** Each phase as the kit's row-state badge says it: its glyph and its look. */
  const PHASE_GLYPH = {
    running: "working",
    done: "done",
    failed: "failed",
  } as const;
  const PHASE_BADGE = {
    running: "live",
    done: "done",
    failed: "fail",
  } as const;

  /** Its step on the surface ladder (ui/elevated). */
  const panelLevel = above("panel");
</script>

<!-- The spine is the rail row every rail block uses (app.css `rail-row`). -->
<div data-slot="rail-row" data-tx-rail class="rail-row">
  <Collapsible.Root bind:open={open.get, open.set}>
    <!-- A disclosure header is as wide as its card, so it does not scale on
         press (that read as the whole card shrinking); it takes .press-tint.
         On a touch screen it is the card's only control, so a real target. -->
    <Collapsible.Trigger
      data-bhead
      class="group/bhead w-full flex-auto"
      look="head"
    >
      <!-- The per-session identity sprite, on its --mark-N hue square,
           filling the glyph cell. -->
      <span
        data-rail-cell
        data-slot="mark"
        aria-hidden="true"
        class="rail-cell rounded-xs bg-mark-overlay bg-(--mark-bg)"
        style:--mark-bg={markColour(markHue(seed))}
        ><Sprite class="size-icon-sm block text-bg" /></span
      >
      <!-- A narrow head (DESIGN.md, The Truncate Inside Rule: the name
           stands, the rest gives way): the name stays whole; the model stands
           whole or drops, first; then the task gives way to a word's start
           and its ellipsis (`c-give-way-min`) and past that drops. One row
           one line tall, its overflow clipped: the task stands on it while
           that much of it fits (its basis) and grows to its whole width as
           room allows, the model while all of it fits; one that does not
           fit wraps onto the line below, which is not drawn.
           The status pill stays whole. -->
      <span
        data-slot="names"
        class="rail-line h-lh flex-1 flex-wrap content-start overflow-clip"
        data-box
      >
        <span
          data-slot="name"
          class="flex-none font-(family-name:--font-mono) text-tx whitespace-nowrap"
          >{branch.subagentType}</span
        >
        <!-- The disclosure affordance: one glyph in currentColor, rotated by
             its own state rather than swapped for a second asset. -->
        <span
          data-slot="chev"
          aria-hidden="true"
          class="size-icon-sm flex-none grid place-items-center text-tx-2 motion-safe:transition-[rotate] motion-safe:duration-(--duration-fast) motion-safe:ease-out group-state-open/bhead:rotate-90"
          data-box><IconChevronRight class="size-icon-sm block" /></span
        >
        {#if title !== branch.subagentType}
          <span
            data-slot="task"
            class="min-w-0 max-w-max grow basis-ch-6 overflow-clip text-ellipsis whitespace-nowrap text-tx-2 type-meta"
            >{title}</span
          >
        {/if}
        {#if model}
          <span
            data-slot="model"
            class="flex-none whitespace-nowrap text-tx-2 type-meta"
            >{modelLabel(model)}</span
          >
        {/if}
      </span>
      <!-- The clock is a timer (live off): in the transcript's log the phase
           and its steps are read when they change, not every second. Its
           words on their x-height in the box (.mark-text): 2px past the
           trim's room given back, so the box keeps its height. -->
      <Badge
        class="ms-auto"
        data-box
        figures="tabular"
        data-status={phase}
        data-subagent-phase={phase}
        status={PHASE_GLYPH[phase]}
        variant={PHASE_BADGE[phase]}
        {@attach clock.watch}
      >
        {phase}
        {#if view.steps}
          · {view.steps} step{view.steps === 1 ? "" : "s"}
        {/if}
        <span role="timer">· {elapsed}</span>
      </Badge>
    </Collapsible.Trigger>

    <!-- Always visible: the observability at a glance, no expand needed. -->
    <!-- The live line: its words at the text column, the beat in the glyph
         column under the mark. -->
    <!-- Its glyph cell is one line tall, so the beat sits on the first line
         of a line that wraps. The beat is the second cue, never the only
         one: the pill already says "running" in words beside it. Still:
         running is said by its hue and the pill, not a loop. -->
    {#if view.running}
      <p
        class="rail-line items-start mt-space-1 mb-0 type-meta text-tx leading-base max-w-measure"
      >
        <span data-slot="rail-cell" aria-hidden="true" class="rail-cell h-lh"
          ><LiveDot /></span
        ><span>{view.currentStep}</span>
      </p>
    {:else if failed && branch.error}
      <p
        data-slot="now"
        class="rail-hang mt-space-1 mb-0 items-box-start type-meta text-red leading-base max-w-measure"
      >
        {headline(branch.error)}
      </p>
    {:else if view.report}
      <p
        data-slot="now"
        class="rail-hang mt-space-1 mb-0 items-box-start type-meta text-tx leading-base max-w-measure"
      >
        {headline(view.report)}
      </p>
    {/if}

    <Collapsible.Content>
      <!-- The branch's transcript exists only while it is open (and folding
           shut): bits-ui keeps a closed Content's children mounted. The
           subagent's own transcript, in a well of its own. Concentric: the
           well's radius is the --radius-xs (5px) its rows carry plus its
           --spacing-space-1 (4px) padding, 9px, so its rows' corners follow its own. The transcript's own x=0 is the text column; the
           well reaches out past it by its padding. -->
      <CollapsibleLazy count={1} open={open.get()}>
        <div
          data-slot="inner"
          class={wellVariants({
            class: "mt-space-2 mb-0 ms-(--inner-start) me-0 p-space-1",
          })}
          style:--inner-start="calc(var(--x-hang) - var(--spacing-space-1))"
          style:--rail-head="var(--rail)"
          style:--rail-gap="var(--spacing-space-4)"
        >
          {#each rows as row (row.key)}
            {#if row.kind === "tools"}
              <ToolGroup messages={row.messages} />
            {:else if row.kind === "question" || row.kind === "parked"}
              <ToolGroup messages={[row.message]} />
            {:else if row.kind === "compaction"}
              <CompactionDivider {row} />
            {:else if row.kind === "thinking"}
              <Thinking live={row.live} text={row.text} />
            {:else if row.kind === "stream"}
              <div class="mt-space-4">
                <MessageBody source={row.text} streaming />
              </div>
            {:else if row.kind === "single"}
              <MessageRow
                agentName={branch.subagentType}
                grouped={row.grouped}
                message={row.message}
                runsOn={runs.has(row.key)}
              />
            {/if}
          {/each}

          {#if failed && branch.error}
            <p
              data-level={panelLevel}
              class={elevatedVariants({
                look: "inset",
                class: "mt-space-4 type-body text-red whitespace-pre-wrap",
              })}
            >
              {branch.error}
            </p>
          {:else if view.report}
            <Elevated as="section" look="inset" class="mt-space-4">
              <h4
                class="type-label tracking-caps uppercase text-tx-2 mb-space-2"
              >
                Report
              </h4>
              <MessageBody source={view.report} />
            </Elevated>
          {/if}
        </div>
      </CollapsibleLazy>
    </Collapsible.Content>
  </Collapsible.Root>
</div>
