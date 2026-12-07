<script lang="ts">
  /**
   * One thing waiting on him, as a cell of Home's grid (tsk-652): a raised
   * panel (Elevated) that says what the agent wants of him straight up (the
   * owner's ask of 2026-12-07: "the agent should just put what it wants
   * straight up"), with no word for its kind. Top to bottom:
   * - its head: the asking session's own mark (AgentMark, opening its
   *   conversation), what it wants in its own words, and how long it has
   *   waited, on the headline's first line;
   * - its context: the work it belongs to (its name, opening the
   *   conversation) in its project (opening the project), and why it asks;
   * - the thing itself, decided right there, its kind told by what it shows
   *   and its acts:
   *   - a permission: its command in the code well, Deny and Approve
   *     (NeedPermission);
   *   - a question: its options on equal columns (NeedQuestion);
   *   - a design's directions drawn side by side, opened together large
   *     (NeedPreview);
   *   - a decision: its options in words (NeedDecision);
   *   - a review: its change as a diff, Send back and Approve (NeedReview).
   * Work that failed is no card: its project's Caw takes the report and
   * handles it, the work showing as moving, and only a question Caw puts
   * to him reaches him, as a question (PRD, Needs you: "Something reaches
   * the person only when it holds a question for him").
   *
   * It stands on the kit's lead grid: the mark in the lead column, centred
   * on the headline's first line, and every line under the head on the
   * headline's keyline (the owner's pin 10 on Home: the mark stood beside
   * the headline on no shared line). A card that shows a picture takes two of the grid's columns
   * (`roomOf`).
   */
  import type { ParkedDirection, ParkedPick } from "@cawco/core/parked";
  import type { Snippet } from "svelte";
  import { AgentMark } from "#lib/components/ui/agent-mark/index.js";
  import { Elevated } from "#lib/components/ui/elevated/index.js";
  import {
    hrefOf,
    roomOf,
    type ShapeNeed,
    type ShapeVerdict,
  } from "./home-shape";
  import NeedDecision from "./NeedDecision.svelte";
  import NeedPermission from "./NeedPermission.svelte";
  import NeedPreview from "./NeedPreview.svelte";
  import NeedQuestion from "./NeedQuestion.svelte";
  import NeedReview from "./NeedReview.svelte";
  import ProjectLink from "./ProjectLink.svelte";

  let {
    need,
    drawing,
    onsettled,
  }: {
    need: ShapeNeed;
    /** A preview's direction, drawn live (the graph's stage page, DirectionStage). */
    drawing: Snippet<[ParkedPick, ParkedDirection]>;
    /** It was decided here: how. */
    onsettled: (verdict: ShapeVerdict) => void;
  } = $props();

  const uid = $props.id();
  const headline = $derived(`${uid}-want`);
</script>

<!-- The grid places the cell (fit-cells); the panel inside it is the kit's,
     its foot pad the room to the cell under it. -->
<div
  class="min-w-0 pb-space-3"
  data-held={need.stale || undefined}
  data-kind={need.kind}
  data-room={roomOf(need)}
>
  <Elevated aria-labelledby={headline} as="article" look="panel">
    <!-- The card is a lead grid (design.css `lead-grid`): the asker's mark
         in the lead column, centred on the headline's first line (its
         `lead-mark` on the grid's first-baseline axis), the headline on the
         text keyline, the age trailing on the same axis; everything under
         the head stands on the headline's keyline, as a dialog under its
         tiled header does. -->
    <div class="lead-grid gap-y-space-2 in-data-held:opacity-55">
      <a
        aria-label="Open {need.title}"
        class="lead-mark rounded-sm focus-inset"
        href={hrefOf(need)}
      >
        <AgentMark agent={need.agent} size="dot" state="needs" />
      </a>
      <h3 class="m-0 lead-words type-label text-tx text-pretty" id={headline}>
        {need.want}
      </h3>
      <span class="type-meta num text-tx-2" data-slot="age">{need.wait}</span>
      <div class="col-span-2 col-start-2 flex min-w-0 flex-col gap-space-3">
        <div class="flex min-w-0 flex-col gap-space-1" data-slot="context">
          <p class="m-0 line-clip type-meta text-tx-2">
            <a
              class="rounded-xs text-tx focus-inset hover:underline"
              href={hrefOf(need)}>{need.title}</a
            >
            in
            <ProjectLink project={need.project} />
          </p>
          <p class="m-0 line-clamp-2 type-body text-tx-2 text-pretty">
            {need.why}
          </p>
        </div>
        <div class="flex min-w-0 flex-col gap-space-2" data-slot="body">
          {#if need.kind === "permission"}
            <NeedPermission {need} {onsettled} />
          {:else if need.kind === "question"}
            <NeedQuestion {headline} {need} {onsettled} />
          {:else if need.kind === "preview"}
            <NeedPreview {drawing} {headline} {need} {onsettled} />
          {:else if need.kind === "decision"}
            <NeedDecision {headline} {need} {onsettled} />
          {:else}
            <NeedReview {need} {onsettled} />
          {/if}
        </div>
      </div>
    </div>
  </Elevated>
</div>
