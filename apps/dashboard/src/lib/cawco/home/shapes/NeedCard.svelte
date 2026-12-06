<script lang="ts">
  /**
   * One thing waiting on him, as a cell of Home's grid (tsk-652): a raised
   * panel (Elevated) whose head says what kind of thing it is (its tile,
   * its word, its project, how long it has waited) over what was asked,
   * the work's own name, which opens the work. Under the head, the kind's
   * own anatomy, decided right there:
   * - a permission: what it will do, its command in the code well, Deny
   *   and Approve at opposite ends (NeedPermission);
   * - a question: what it asks, its options as option chips (NeedQuestion);
   * - a preview: what it asks, each direction drawn side by side, each
   *   opening large (NeedPreview);
   * - a decision: its question, its options in words (NeedDecision);
   * - a review: what came of it, its change as a diff, Send back and
   *   Approve (NeedReview);
   * - work that failed: why, its last lines, Try again (NeedFailed).
   *
   * Every line of the card starts on one edge, the panel's padding: the
   * tile, what was asked, and the body and its acts under it (his pin on
   * the earlier cards: the title stood past the glyph while the body fell
   * back under it). The head's words and its age share one baseline. A
   * card that shows a picture takes two of the grid's columns (`roomOf`).
   */
  import type { ParkedDirection, ParkedPick } from "@cawco/core/parked";
  import type { Snippet } from "svelte";
  import { Elevated } from "#lib/components/ui/elevated/index.js";
  import { IconTile } from "#lib/components/ui/icon-tile/index.js";
  import {
    hrefOf,
    roomOf,
    type ShapeNeed,
    type ShapeVerdict,
  } from "./home-shape";
  import NeedDecision from "./NeedDecision.svelte";
  import NeedFailed from "./NeedFailed.svelte";
  import NeedPermission from "./NeedPermission.svelte";
  import NeedPreview from "./NeedPreview.svelte";
  import NeedQuestion from "./NeedQuestion.svelte";
  import NeedReview from "./NeedReview.svelte";
  import { NEED_KIND } from "./need-kind";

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
  const kind = $derived(NEED_KIND[need.kind]);
  /** The head's facts after its kind: its project, and how much a review changed. */
  const facts = $derived(
    [
      need.detail,
      need.kind === "review"
        ? `${need.changes.length} ${need.changes.length === 1 ? "file" : "files"}`
        : null,
    ].filter((fact): fact is string => fact !== null)
  );
</script>

<!-- The grid places the cell (fit-cells); the panel inside it is the kit's,
     its foot pad the room to the cell under it. -->
<div
  class="min-w-0 pb-space-3"
  data-held={need.stale || undefined}
  data-kind={need.kind}
  data-room={roomOf(need)}
>
  <Elevated aria-labelledby="{uid}-title" as="article" look="panel">
    <div class="flex min-w-0 flex-col gap-space-3 in-data-held:opacity-55">
      <header class="flex min-w-0 flex-col gap-space-2">
        <!-- Its kind: the tile on the card's edge, its word and project on
             the tile's axis, its age ending the line on the same baseline. -->
        <!-- The row's ink is the kind's hue, a label's, keyed on the cell's
             kind: the tile's glyph takes it; its words keep their own. -->
        <div
          class="flex min-w-0 lead-axis gap-space-2 in-data-[kind=decision]:text-label-magenta in-data-[kind=permission]:text-label-orange in-data-[kind=preview]:text-label-purple in-data-[kind=question]:text-label-blue in-data-[kind=review]:text-label-cyan"
          data-slot="kind"
        >
          <IconTile icon={kind.icon} tone={kind.tone} />
          <span
            class="min-w-0 flex-auto truncate type-meta text-tx-2"
            data-slot="kind-words"
            >{#each [kind.word, ...facts] as fact, at (at)}{#if at > 0}{" · "}{/if}<span
                class={at === 0 ? "text-tx" : undefined}>{fact}</span
              >{/each}</span
          >
          <span class="flex-none type-meta num text-tx-2" data-slot="age"
            >{need.wait}</span
          >
        </div>
        <h3 class="m-0 min-w-0 type-label text-tx" id="{uid}-title">
          <a
            class="line-clamp-2 rounded-xs text-pretty focus-inset hover:underline"
            href={hrefOf(need)}>{need.title}</a
          >
        </h3>
      </header>
      <div class="flex min-w-0 flex-col gap-space-2" data-slot="body">
        {#if need.kind === "permission"}
          <NeedPermission {need} {onsettled} />
        {:else if need.kind === "question"}
          <NeedQuestion {need} {onsettled} />
        {:else if need.kind === "preview"}
          <NeedPreview {drawing} {need} {onsettled} />
        {:else if need.kind === "decision"}
          <NeedDecision {need} {onsettled} />
        {:else if need.kind === "review"}
          <NeedReview {need} {onsettled} />
        {:else}
          <NeedFailed {need} {onsettled} />
        {/if}
      </div>
    </div>
  </Elevated>
</div>
