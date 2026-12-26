<script lang="ts">
  /**
   * A plan's task's mark in a cell a line tall, so it stands on its words'
   * first line, with its state in words for a screen reader. It holds still
   * while a to-do of it moves; with every session on it silent it stands
   * still, and one whose session waits on the person or failed is
   * theirs to see to: it wears that.
   */
  import { planWords } from "@cawco/core/words/plan";
  import {
    TaskMark,
    type TaskMarkState,
  } from "#lib/components/ui/agent-mark/index.js";
  import type { PlanTask, PlanTaskState } from "./plan-line";
  import { isQuiet, standingOf } from "./standing";

  let {
    pinned = false,
    task,
  }: {
    /** Its row is elsewhere: no line finds it here. */
    pinned?: boolean;
    task: PlanTask;
  } = $props();

  const MARK: Record<PlanTaskState, TaskMarkState> = {
    done: "done",
    needs: "needs",
    failed: "failed",
    stopped: "stopped",
    moving: "working",
    held: "idle",
    ahead: "idle",
  };
  const done = $derived(
    task.todos.filter((todo) => todo.state === "done").length
  );
  const still = $derived(
    task.todos.some(
      (todo) => todo.state === "working" || todo.state === "needs"
    )
  );
  const standing = $derived(standingOf(task));
  /** Where it stands, its sessions' word for it over the plan's: begun, with none of them moving or reachable, it stands still, and wears the struck list of what doesn't go on. */
  const stands = $derived.by((): PlanTaskState | "still" => {
    if (standing === "needs" || standing === "failed") {
      return standing;
    }
    return task.state === "moving" && isQuiet(task) ? "still" : task.state;
  });
  const state = $derived(stands === "still" ? "stopped" : MARK[stands]);
</script>

<span
  class="grid h-lh w-icon-16 flex-none place-items-center"
  data-line-at={pinned ? undefined : task.id}
>
  <TaskMark {done} holds {state} {still} total={task.todos.length} />
  <span class="sr-only">{planWords.state[stands]}</span>
</span>
