<script lang="ts">
  /**
   * The session's plan, its own view: how far it has got, as a bar and its
   * figure, over its steps' tree (PlanTree), and on a task attempt the
   * task's to-dos the same way. Live: the plan's store follows the hub's
   * snapshots and deltas (plan.ts).
   */
  import type { SessionPlan } from "@cawco/core/plan";
  import { planWords } from "@cawco/core/words/plan";
  import { Progress } from "#lib/components/ui/progress/index.js";
  import { planProgress, stepsTree, todosTree } from "../plan";
  import PlanTree from "../plan/PlanTree.svelte";

  let { plan }: { plan: SessionPlan } = $props();

  const steps = $derived(stepsTree(plan));
  const todos = $derived(plan.taskId ? todosTree(plan) : []);
  const progress = $derived(planProgress(plan));
</script>

<div class="flex flex-col gap-space-3" data-slot="plan-view">
  <div class="flex items-center gap-space-3">
    <Progress
      aria-label={planWords.plan}
      class="flex-auto"
      max={progress.total}
      value={progress.done}
    />
    <span class="flex-none num type-meta text-tx-2"
      >{planWords.figure(progress.done, progress.total)}</span
    >
  </div>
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
