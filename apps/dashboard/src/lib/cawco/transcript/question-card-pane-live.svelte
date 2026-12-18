<script lang="ts">
  /**
   * The frame of QuestionCardPane.stories.ts: one conversation's pane on a
   * desk, `pane` px wide, its composer grown into a question
   * (parked-prompt-live), as a pane stands beside others in a split.
   */
  import type { UserQuestion } from "@cawco/core/session-messages";
  import ParkedPromptLive from "./parked-prompt-live.svelte";

  let {
    pane,
    questions,
    again = 0,
  }: {
    /** The conversation's pane, px. */
    pane: number;
    questions: UserQuestion[];
    again?: number;
  } = $props();
</script>

<div class="flex justify-center ground-here">
  <div class="fixture-pane-w flex-none" style:--pane-w="{pane}px">
    <ParkedPromptLive {again} height={860} items={[]} {questions} />
  </div>
</div>
