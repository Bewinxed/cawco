<script lang="ts">
  /** A stage's column of the board holding the label cases (TaskCard.stories.ts), its width the board's. */
  import type { TaskSummary } from "../project-tasks";
  import TaskColumn from "./TaskColumn.svelte";

  let {
    cards,
    pickable = false,
  }: { cards: TaskSummary[]; pickable?: boolean } = $props();
  /** The mock server's: which cards are ticked. */
  let ticked = $state<string[]>(["tsk-805"]);
</script>

<div class="flex w-task-board-w flex-col p-inset max-phone:w-full">
  <TaskColumn
    {cards}
    hrefOf={(id) => `?task=${id}`}
    kind="todo"
    label="Ready"
    onopen={() => undefined}
    onpick={pickable
      ? (id, on) => {
          ticked = on ? [...ticked, id] : ticked.filter((one) => one !== id);
        }
      : undefined}
    picked={pickable ? (id) => ticked.includes(id) : undefined}
    picking={pickable}
  />
</div>
