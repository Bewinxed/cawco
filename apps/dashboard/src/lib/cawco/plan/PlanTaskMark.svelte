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
  import type { PlanTask, PlanTaskState } from "./plan-line";
  import { isQuiet, standingOf } from "./standing";

  let { task }: { task: PlanTask } = $props();

  const done = $derived(
    task.todos.filter((todo) => todo.state === "done").length
  );
  const standing = $derived(standingOf(task));
  /** Where it stands, its sessions' word for it over the plan's: begun, with none of them moving or reachable, it stands still. */
  const stands = $derived.by((): PlanTaskState | "still" => {
    if (standing === "needs" || standing === "failed") {
      return standing;
    }
    return task.state === "moving" && isQuiet(task) ? "still" : task.state;
  });
  const said = $derived(
    task.ask !== null ||
      task.workers.length > 0 ||
      task.todos.some(
        (todo) =>
          todo.state === "working" || todo.state === "needs" || todo.session
      )
  );
  const mark = $derived.by((): TaskMarkState | null => {
    if (said) {
      return null;
    }
    if (stands === "moving") {
      return "working";
    }
    return stands === "needs" || stands === "failed" ? stands : null;
  });
</script>

<span class="sr-only">{planWords.state[stands]}</span>
{#if mark}
  <!-- The word joiner gives it a word's own baseline, so it stands on its name's line as a mark that leads a row does. -->
  <span class="flex h-lh flex-none items-center"
    >&NoBreak;
    <TaskMark {done} holds state={mark} total={task.todos.length} /></span
  >
{/if}
