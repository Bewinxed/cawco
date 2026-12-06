<script lang="ts">
  /**
   * What decides a thing waiting on you, where it stands on Home (his
   * answer to the pitch, ask_6be83f1f: decide at a glance, without going
   * from session to session), drawn by the product's own part for its
   * kind: a permission or a question by the composer's card (Prompt), a
   * decision page's card by the composer's parked card (ParkedPrompt), a
   * task in review by Send back and Approve as peers, work that failed by
   * its reason and Try again. Every shape of Home
   * puts it under the thing's row.
   */
  import type { ChoiceEntry } from "@cawco/core/choices";
  import { Button } from "#lib/components/ui/button/index.js";
  import { IconRefresh, IconReset, IconTick } from "#lib/icons.js";
  import ParkedPrompt from "../../transcript/ParkedPrompt.svelte";
  import Prompt from "../../transcript/Prompt.svelte";
  import type { ShapeNeed, ShapeVerdict } from "./home-shape";

  let {
    need,
    onsettled,
  }: {
    need: ShapeNeed;
    /** It was decided here: how. */
    onsettled: (verdict: ShapeVerdict) => void;
  } = $props();

  /** A question answered, or a permission's Approve or Deny. */
  const verdictOf = (behavior: "allow" | "deny"): ShapeVerdict => {
    if (need.kind === "question") {
      return "answer";
    }
    return behavior === "allow" ? "approve" : "deny";
  };

  /** Who asks, as a session's card names its agent. */
  const ASKER = "Claude";

  /**
   * Each card's pick as its page keeps it, by its artifact: drawn chosen
   * at once, while its page's doc takes the write.
   */
  let picked = $state<Record<string, Record<string, ChoiceEntry>>>({});
  const entry = (
    change: { options: string[] } | { note: string },
    ownWords = false
  ): ChoiceEntry => ({
    options: [],
    note: null,
    value: null,
    pageHash: "home",
    at: new Date().toISOString(),
    ...change,
    ...(ownWords ? { ownWords: true } : {}),
  });
</script>

<!-- A card carries no directions here: a design's directions are judged on its graph. -->
{#snippet noDrawing()}{/snippet}

<div class="relative min-w-0" data-slot="decide">
  {#if need.kind === "permission" && need.request}
    <!-- A yes or no stands small, as its decision is: what it wants in a
         line or two, then Deny and Allow as peers. Its whole call (the
         command, the diff) is one press away in its conversation. -->
    <div class="flex min-w-0 flex-col gap-space-2">
      <p class="m-0 line-clamp-2 type-body text-tx text-pretty">{need.want}</p>
      <div class="flex items-center justify-end gap-space-2">
        <Button
          aria-label="Deny {need.title}"
          onclick={() => onsettled("deny")}
          size="sm"
          variant="neutral"
        >
          <span>Deny</span>
        </Button>
        <Button
          aria-label="Allow {need.title}"
          onclick={() => onsettled("approve")}
          size="sm"
          variant="neutral"
        >
          <IconTick />
          <span>Allow</span>
        </Button>
      </div>
    </div>
  {:else if need.request}
    <!-- A permission or a question: the composer's own card. -->
    <Prompt
      asker={ASKER}
      onanswer={(result) => {
        onsettled(verdictOf(result.behavior));
        return null;
      }}
      request={need.request}
      seated="thread"
      shown
    />
  {:else if need.card}
    <!-- A decision page's card: the composer's parked card. -->
    {@const card = need.card}
    <ParkedPrompt
      asker={ASKER}
      choices={picked[card.artifact.id] ?? {}}
      drawing={noDrawing}
      item={card}
      onanswered={() => onsettled("pick")}
      onchoose={(id, change) => {
        picked[card.artifact.id] = {
          ...picked[card.artifact.id],
          [id]: entry(change),
        };
        return null;
      }}
      onpick={() => null}
      onwords={(words) => {
        picked[card.artifact.id] = {
          ...picked[card.artifact.id],
          [card.card.id]: entry({ note: words }, true),
        };
        return null;
      }}
      shown
    />
  {:else if need.review}
    <!-- A task in review: Send back and Approve as peers,
         each naming the stage it moves the task to. -->
    <div class="flex items-center justify-between gap-space-2">
      <Button
        aria-label="Send {need.title} back to {need.review.backTo}"
        onclick={() => onsettled("send-back")}
        size="sm"
        title="Back to {need.review.backTo}"
        variant="neutral"
      >
        <IconReset />
        <span>Send back</span>
      </Button>
      <Button
        aria-label="Approve {need.title}, to {need.review.approveTo}"
        onclick={() => onsettled("approve")}
        size="sm"
        title="On to {need.review.approveTo}"
        variant="neutral"
      >
        <IconTick />
        <span>Approve</span>
      </Button>
    </div>
  {:else if need.kind === "failed"}
    <!-- Work that failed: its reason, and the one act that settles it. -->
    <p class="m-0 type-body text-tx text-pretty">{need.want}</p>
    <div class="mt-space-3 flex">
      <Button
        aria-label="Try {need.title} again"
        onclick={() => onsettled("retry")}
        size="sm"
        variant="neutral"
      >
        <IconRefresh />
        <span>Try again</span>
      </Button>
    </div>
  {/if}
</div>
