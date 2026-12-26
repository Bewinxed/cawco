<script lang="ts">
  /**
   * The design on show is being worked on, or waits (core changing.ts): the
   * mark and its words, in a glass among the tools over the drawing's foot, where
   * what changed stands once it is (ChangesTag). Where a question asked of
   * it waits for that, a press brings the question up, to be answered as the
   * design stands.
   */
  import type { ChangingQuestion } from "@cawco/core/changing";
  import { changingWords } from "@cawco/core/words/changing";
  import { BarGlass, BarItem } from "#lib/components/ui/bar-glass/index.js";
  import WorkMark from "../waiting/WorkMark.svelte";

  let {
    of,
    onquestion,
  }: {
    of: Pick<ChangingQuestion, "state" | "until">;
    onquestion?: () => void;
  } = $props();
</script>

{#snippet said()}
  <span class="mark-line inline-flex items-center mark-inside" data-box>
    <WorkMark state={of.state} />
    <span class="whitespace-nowrap">{changingWords.stateOf(of)}</span>
  </span>
{/snippet}

<div data-slot="changing-tag" class="max-w-full min-w-0" role="status">
  <BarGlass form="group">
    {#if onquestion}
      <BarItem
        form="words"
        label={changingWords.showQuestion}
        onclick={onquestion}
      >
        {@render said()}
      </BarItem>
    {:else}
      <p class="m-0 flex h-control-md items-center px-items type-label text-tx">
        {@render said()}
      </p>
    {/if}
  </BarGlass>
</div>
