<script lang="ts">
  /** How many of a task's to-dos are done, beside its name while any is open. */
  import { planWords } from "@cawco/core/words/plan";
  import type { PlanTask } from "./plan-line";

  let { task }: { task: PlanTask } = $props();

  const done = $derived(
    task.todos.filter((todo) => todo.state === "done").length
  );
</script>

{#if task.todos.length > 0}
  <span class="flex-none type-meta font-normal text-tx-2 num"
    >{planWords.doneOf(done, task.todos.length)}</span
  >
{/if}
