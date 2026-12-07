<script lang="ts">
  /**
   * One thing waiting on him, as a cell of Home's grid (tsk-652): the kit's
   * ask card (AskCard), saying what the agent wants straight up, with no
   * word for its kind and no mark for its asker (the owner, 2026-12-07: "the
   * agent should just put what it wants straight up"; of the asker's mark,
   * "doesn't it say needs you above anyways?"). Its headline opens the
   * conversation it was asked in, its project stands under it as the
   * project's reference chip, opening the project, and its context is the
   * agent's words: what is going on, why it asks now, and what it went
   * ahead with where its work did not stop (tsk-676). The work's own name
   * is left to the conversation the headline opens. Under them, the thing
   * itself, the card's largest part, decided right there, its kind told by
   * what it shows and its acts:
   * - a permission: its command whole in the code well, Deny and Approve
   *   (NeedPermission);
   * - a question: its options with why each is there and what it leads
   *   to, or each as its picture where it asks about a look
   *   (NeedQuestion);
   * - a design's directions drawn side by side, opened together large
   *   from any of them (NeedPreview);
   * - a decision: its options in words (NeedDecision);
   * - a review: its change as a diff, Send back and Approve (NeedReview).
   * Work that failed is no card: its project's Caw handles it, and only a
   * question Caw puts to him reaches him, as a question (PRD, Needs you).
   */
  import type { ParkedDirection, ParkedPick } from "@cawco/core/parked";
  import type { Snippet } from "svelte";
  import { AskCard } from "#lib/components/ui/ask-card/index.js";
  import { openProjectPress } from "../../project-press";
  import ReferenceFace from "../../ReferenceFace.svelte";
  import {
    hrefOf,
    projectHref,
    roomOf,
    type ShapeNeed,
    type ShapeVerdict,
  } from "./home-shape";
  import NeedDecision from "./NeedDecision.svelte";
  import NeedPermission from "./NeedPermission.svelte";
  import NeedPreview from "./NeedPreview.svelte";
  import NeedQuestion from "./NeedQuestion.svelte";
  import NeedReview from "./NeedReview.svelte";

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

  /** The agent's sentences, in the order he reads them. */
  const context = $derived(
    [need.context, need.reason, need.meanwhile].filter(Boolean).join(" ")
  );
</script>

{#snippet place()}
  <ReferenceFace
    as="a"
    data-slot="project"
    href={projectHref(need.project)}
    onclick={(event: MouseEvent) =>
      openProjectPress(event, need.project.id, false)}
    title={need.project.name}
    words={need.project.name}
  />
{/snippet}

<!-- The grid places the cell (fit-cells); the card inside it is the kit's,
     its foot pad the room to the cell under it. -->
<div
  class="min-w-0 pb-space-3"
  data-held={need.stale || undefined}
  data-kind={need.kind}
  data-room={roomOf(need)}
>
  <AskCard
    age={need.wait}
    {context}
    headline={need.want}
    held={need.stale}
    href={hrefOf(need)}
    {place}
  >
    {#snippet children(headline)}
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
    {/snippet}
  </AskCard>
</div>
