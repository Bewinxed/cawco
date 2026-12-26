<script lang="ts">
  /** The task ledger holding the label cases (TaskTable.stories.ts). */
  import type { Stage, TaskSummary } from "../project-tasks";
  import TaskTable from "./TaskTable.svelte";

  let { tasks }: { tasks: TaskSummary[] } = $props();
  const stages: Stage[] = [{ name: "ready", kind: "todo", hooks: {} }];
  /** The mock server's: which rows are ticked. */
  let ticked = $state<string[]>([]);
</script>

<div class="p-inset">
  <TaskTable
    hrefOf={(id) => `?task=${id}`}
    onopen={() => undefined}
    onpick={(id, on) => {
      ticked = on ? [...ticked, id] : ticked.filter((one) => one !== id);
    }}
    onpickall={(ids, on) => {
      ticked = on ? ids : [];
    }}
    picked={(id) => ticked.includes(id)}
    {stages}
    {tasks}
  />
</div>
