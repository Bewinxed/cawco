<script lang="ts">
  /**
   * The session's plan, its own view: its steps' tree (PlanTree), and on a
   * task attempt the task's to-dos the same way. How far it has got stands
   * on the view's head, after its name (SessionViews). Live: the plan's store follows the hub's
   * snapshots and deltas (plan.ts).
   */
  import type { SessionPlan } from "@cawco/core/plan";
  import { planWords } from "@cawco/core/words/plan";
  import { stepsTree, todosTree } from "../plan";
  import PlanTree from "../plan/PlanTree.svelte";

  let { plan }: { plan: SessionPlan } = $props();

  const steps = $derived(stepsTree(plan));
  const todos = $derived(plan.taskId ? todosTree(plan) : []);
</script>

<div class="flex flex-col gap-space-3" data-slot="plan-view">
  {#if steps.length > 0}
    <PlanTree nodes={steps} />
  {/if}
  {#if todos.length > 0}
    <h3 class="m-0 type-label font-medium text-tx">
      {planWords.todos}
      <span class="type-code text-tx-2">{plan.taskId}</span>
    </h3>
    <PlanTree nodes={todos} />
  {/if}
</div>
