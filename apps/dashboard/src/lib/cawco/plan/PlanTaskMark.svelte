<script lang="ts">
  /**
   * How a plan's task stands, in words for a screen reader, and as a mark
   * beside its name only where nothing under it says so: its question, its
   * session or its to-do at work each say it themselves. One the plan's own
   * session has in hand, with nothing under it, says it here.
   */
  import { planWords } from "@cawco/core/words/plan";
  import {
    TaskMark,
    type TaskMarkState,
  } from "#lib/components/ui/agent-mark/index.js";
  import type { PlanTask } from "./plan-line";
  import { doneIn } from "./standing";

  let { task }: { task: PlanTask } = $props();

  /** The standings a mark says. */
  const MARKS: Partial<Record<PlanTask["stands"], TaskMarkState>> = {
    done: "done",
    failed: "failed",
    moving: "working",
    needs: "needs",
  };
  const mark = $derived.by((): TaskMarkState | null => {
    const said =
      task.stands !== task.standing ||
      task.asks.length > 0 ||
      task.workers.length > 0;
    if (said && task.stands !== "done") {
      return null;
    }
    return MARKS[task.stands] ?? null;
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
