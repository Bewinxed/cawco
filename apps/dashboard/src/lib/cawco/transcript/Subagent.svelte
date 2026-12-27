<script lang="ts">
  import { AgentMark } from "#lib/components/ui/agent-mark/index.js";
  import { Badge } from "#lib/components/ui/badge/index.js";
  import CollapsibleLazy from "#lib/components/ui/collapsible/collapsible-lazy.svelte";
  import * as Collapsible from "#lib/components/ui/collapsible/index.js";
  import { Elevated } from "#lib/components/ui/elevated/index.js";
  import { LiveDot } from "#lib/components/ui/live-dot/index.js";
  import { wellVariants } from "#lib/components/ui/well/index.js";
  import { IconChevronRight } from "#lib/icons.js";
  import { tickingClock } from "#lib/platform/motion/clock.svelte.js";
  import type { SubagentState } from "#lib/utils/flow-types.js";
  import { formatDuration } from "#lib/utils/time.js";
  import MessageBody from "../MessageBody.svelte";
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
  import ChangedCall from "./ChangedCall.svelte";
  import CompactionDivider from "./CompactionDivider.svelte";
  import ConnectRow from "./ConnectRow.svelte";
  import { disclosure } from "./disclosure.svelte";
  import LineWords from "./LineWords.svelte";
  import MessageRow from "./MessageRow.svelte";
  import { headline, subagentView } from "./present";
  import Refusal from "./Refusal.svelte";
  import { branchRows, wellRuns } from "./rows";
  import Thinking from "./Thinking.svelte";
  import ToolGroup from "./ToolGroup.svelte";

  let {
    branch,
    spawn,
    agent,
  }: {
    branch: SubagentState;
    spawn: Message;
    /** The harness its session runs on, which runs it in-process: its mark is that harness's. */
    agent: string;
  } = $props();

  const view = $derived(subagentView(branch));
  /** Kept by the call that spawned it, so a branch the reader opened stays open. */
  const open = $derived(disclosure(spawn));
  const rows = $derived(branchRows(branch));
  const runs = $derived(wellRuns(rows));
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

  /** Each phase as the kit's row-state badge says it: its glyph and its look. A failed one is its word: its parent has read why. */
  const PHASE_GLYPH = {
    running: "working",
    done: "done",
    failed: "failed",
  } as const;
  const PHASE_BADGE = {
    running: "live",
    done: "done",
    failed: "secondary",
  } as const;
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
      <!-- Its harness's live mark, playing what the branch is doing. -->
      <span data-rail-cell data-slot="mark" aria-hidden="true" class="rail-cell"
        ><AgentMark {agent} size="dot" state={PHASE_GLYPH[phase]} /></span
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
        class="rail-line h-lh flex-1 flex-wrap content-start overflow-clip fold-flat"
        data-box
      >
        <span
          data-slot="name"
          class="flex-none type-code text-tx whitespace-nowrap"
          >{branch.subagentType}</span
        >
        <!-- The disclosure affordance: one glyph in currentColor, rotated by
             its own state rather than swapped for a second asset. -->
        <span
          data-slot="chev"
          aria-hidden="true"
          class="size-icon-16 flex-none grid place-items-center text-tx-2 motion-safe:transition-[rotate] motion-safe:duration-(--duration-fast) motion-safe:ease-out group-state-open/bhead:rotate-90"
          data-box><IconChevronRight class="size-icon-16 block" /></span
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
        <span>{phase}</span>
        {#if view.steps}
          <span class="ms-items"
            >{view.steps} step{view.steps === 1 ? "" : "s"}</span
          >
        {/if}
        <span class="ms-items" role="timer">{elapsed}</span>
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
        class="rail-line items-start mt-inside mb-0 type-meta text-tx max-w-measure"
      >
        <span data-slot="rail-cell" aria-hidden="true" class="rail-cell h-lh"
          ><LiveDot /></span
        ><span>{view.currentStep}</span>
      </p>
    {:else if failed && branch.error}
      <p
        data-slot="now"
        class="rail-hang mt-inside mb-0 items-box-start type-meta text-tx max-w-measure"
      >
        <LineWords source={headline(branch.error)} />
      </p>
    {:else if view.report}
      <p
        data-slot="now"
        class="rail-hang mt-inside mb-0 items-box-start type-meta text-tx max-w-measure"
      >
        <LineWords source={headline(view.report)} />
      </p>
    {/if}

    <ChangedCall message={spawn} />

    <Collapsible.Content>
      <!-- The branch's transcript exists only while it is open (and folding
           shut): bits-ui keeps a closed Content's children mounted. The
           subagent's own transcript, in a well of its own. Concentric: the
           well's radius is the --radius-xs (5px) its rows carry plus its
           --spacing-inside (4px) padding, 9px, so its rows' corners follow its own. The transcript's own x=0 is the text column; the
           well reaches out past it by its padding. -->
      <CollapsibleLazy count={1} open={open.get()}>
        <div
          data-slot="inner"
          class={wellVariants({
            class: "mt-items mb-0 ms-subagent-inner-start me-0 p-inside",
          })}
          style:--rail-head="initial"
          style:--rail-gap="var(--spacing-groups)"
        >
          {#each rows as row (row.key)}
            {#if row.kind === "tools"}
              <ToolGroup messages={row.messages} />
            {:else if row.kind === "question" || row.kind === "parked"}
              <ToolGroup messages={[row.message]} />
            {:else if row.kind === "connect" && row.answer}
              <ConnectRow answer={row.answer} />
            {:else if row.kind === "connect" && row.message}
              <ToolGroup messages={[row.message]} />
            {:else if row.kind === "compaction"}
              <CompactionDivider {row} />
            {:else if row.kind === "thinking"}
              <Thinking live={row.live} text={row.text} />
            {:else if row.kind === "stream"}
              <div class="mt-groups">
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
            <Elevated look="inset" class="mt-groups">
              <Refusal prose={false} words={branch.error} />
            </Elevated>
          {:else if view.report}
            <Elevated as="section" look="inset" class="mt-groups">
              <h4 class="type-label tracking-caps uppercase text-tx-2 mb-items">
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
