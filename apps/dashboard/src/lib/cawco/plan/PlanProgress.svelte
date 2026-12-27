<script lang="ts">
  /** How many of a task's to-dos are done, beside its name. */
  import { planWords } from "@cawco/core/words/plan";
  import type { PlanTask } from "./plan-line";
  import { doneIn } from "./standing";

  let { task }: { task: PlanTask } = $props();
</script>

{#if task.todos.length > 0}
  <span class="flex-none type-meta font-normal text-tx-2 num"
    >{planWords.doneOf(doneIn(task), task.todos.length)}</span
  >
{/if}
