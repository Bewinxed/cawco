<script lang="ts">
  /**
   * How a plan's task stands, in words for a screen reader, and as a mark
   * beside its name only where nothing under it says so: its question, its
   * session or its to-do at work each say it themselves. One the plan's own
   * session has in hand, with nothing under it, says it here.
   */
  import { planWords } from "@cawco/core/words/plan";
  import { TaskMark } from "#lib/components/ui/agent-mark/index.js";
  import type { PlanTask } from "./plan-line";
  import { doneIn, TASK_MARK } from "./standing";

  let { task }: { task: PlanTask } = $props();

  const mark = $derived.by(() => {
    const said =
      task.stands !== task.standing ||
      task.asks.length > 0 ||
      task.workers.length > 0;
    const state = TASK_MARK[task.stands];
    return state === "idle" || (said && state !== "done") ? null : state;
  });
</script>

<span class="sr-only">{planWords.state[task.stands]}</span>
{#if mark}
  <span class="ms-items inline-flex h-lh items-center align-top"
    ><TaskMark
      done={doneIn(task)}
      holds
      state={mark}
      total={task.todos.length}
    /></span
  >
{/if}
