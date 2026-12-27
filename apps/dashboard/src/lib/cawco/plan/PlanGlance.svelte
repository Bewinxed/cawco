<script lang="ts">
  /**
   * A session's plan in passing, for the board's peek (PeekPane): its open
   * tasks in the order the card reads them (plan-graph.ts `inOrder`), each by
   * its name and one mark that says how it stands with what is under it. What
   * is under it, the lines and the ways in are the card's.
   */
  import { planWords } from "@cawco/core/words/plan";
  import { unbroken } from "@cawco/core/words/unbroken";
  import { TaskMark } from "#lib/components/ui/agent-mark/index.js";
  import { reflow } from "#lib/platform/motion/rows.svelte.js";
  import { inOrder } from "./plan-graph";
  import type { PlanTask } from "./plan-line";
  import { doneIn, placeOf, TASK_MARK } from "./standing";

  let { tasks }: { tasks: readonly PlanTask[] } = $props();

  const open = $derived(
    inOrder(
      tasks.filter((task) => task.stands !== "done"),
      placeOf
    )
  );
</script>

<ul class="flex flex-col gap-inside" data-slot="rows" {...reflow()}>
  {#each open as task (task.id)}
    {const mark = $derived(TASK_MARK[task.stands])}
    <li
      class={[
        "flex items-start gap-items type-label",
        mark === "idle" ? "text-tx-2" : "text-tx",
      ]}
      data-flip
      data-status={task.stands}
    >
      <span class="grid h-lh w-icon-16 flex-none place-items-center">
        <TaskMark
          done={doneIn(task)}
          holds
          state={mark}
          total={task.todos.length}
        />
      </span>
      <span class="sr-only">{planWords.state[task.stands]}</span>
      <span class="line-clamp-2 min-w-0 wrap-anywhere"
        >{unbroken(task.name)}</span
      >
    </li>
  {/each}
</ul>
