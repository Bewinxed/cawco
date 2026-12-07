<script lang="ts">
  /**
   * One thing waiting on him, as a cell of Home's grid (tsk-652): a raised
   * panel (Elevated) that says what the agent wants of him straight up, with
   * no word for its kind and no mark for its asker (the owner, 2026-12-07:
   * "the agent should just put what it wants straight up"; and of the
   * asker's mark, "doesn't it say needs you above anyways?"). Its parts run
   * from what his decision needs most to least, every one on the card's own
   * edge at its full width (his pin 14 on Home: a mark's column pushed the
   * whole card aside):
   * - its head: what it wants, in its own words, the card's headline,
   *   opening the conversation it asks from; how long it has waited at the
   *   line's end; under it, its project as the project's reference chip,
   *   opening the project (his pin 15: a line of words that were secretly
   *   two links read as neither);
   * - its context: what is going on and why it asks now, in the agent's
   *   words, and what it went ahead with where it did not stop (tsk-676);
   * - the thing itself, the card's largest part, decided right there, its
   *   kind told by what it shows and its acts:
   *   - a permission: its command whole in the code well, Deny and Approve
   *     (NeedPermission);
   *   - a question: its options with why each is there and what it leads
   *     to, or each as its picture where it asks about a look
   *     (NeedQuestion);
   *   - a design's directions drawn side by side, opened together large
   *     from any of them (NeedPreview);
   *   - a decision: its options in words (NeedDecision);
   *   - a review: its change as a diff, Send back and Approve (NeedReview).
   * Work that failed is no card: its project's Caw handles it, and only a
   * question Caw puts to him reaches him, as a question (PRD, Needs you).
   */
  import type { ParkedDirection, ParkedPick } from "@cawco/core/parked";
  import type { Snippet } from "svelte";
  import { Elevated } from "#lib/components/ui/elevated/index.js";
  import { Link } from "#lib/components/ui/link/index.js";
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
    <div class="flex min-w-0 flex-col gap-space-4 in-data-held:opacity-55">
      <div class="flex min-w-0 flex-col gap-space-3">
        <!-- The head: what it wants and how long it has waited share the
             headline's first baseline; its project under them. -->
        <div class="flex min-w-0 flex-col items-start gap-space-2">
          <div
            class="grid w-full min-w-0 grid-cols-fluid-auto items-baseline gap-x-space-3"
            data-slot="head"
          >
            <h3 class="m-0 type-label text-tx text-pretty" id={headline}>
              <Link href={hrefOf(need)}>{need.want}</Link>
            </h3>
            <span class="type-meta num text-tx-2" data-slot="age"
              >{need.wait}</span
            >
          </div>
          <ReferenceFace
            as="a"
            data-slot="project"
            href={projectHref(need.project)}
            onclick={(event: MouseEvent) =>
              openProjectPress(event, need.project.id, false)}
            words={need.project.name}
          />
        </div>
        <p
          class="m-0 type-body text-tx-2 text-pretty wrap-break-word"
          data-slot="context"
        >
          {need.context}
          {need.reason}
          {#if need.meanwhile}{need.meanwhile}{/if}
        </p>
      </div>
      <div class="flex min-w-0 flex-col gap-space-3" data-slot="body">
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
  </Elevated>
</div>
