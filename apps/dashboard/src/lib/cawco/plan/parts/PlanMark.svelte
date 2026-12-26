<script lang="ts" module>
  import type { planWords } from "@cawco/core/words/plan";
  import type {
    TaskMarkState,
    TodoMarkState,
  } from "#lib/components/ui/agent-mark/index.js";

  /**
   * How a step of a plan stands: finished, waiting on the person, failed,
   * stopped, being worked on, given to sessions that have all gone quiet,
   * waiting on something else, or not started and free to.
   */
  export type PlanStands = keyof typeof planWords.stands;

  const TASK: Record<PlanStands, TaskMarkState> = {
    done: "done",
    needs: "needs",
    failed: "failed",
    stopped: "stopped",
    moving: "working",
    quiet: "idle",
    held: "idle",
    ahead: "idle",
  };
  /** A box is ticked or it is not: a session on it that failed or was stopped says so in its own row, and leaves it open. */
  const TODO: Record<PlanStands, TodoMarkState> = {
    done: "done",
    needs: "needs",
    failed: "open",
    stopped: "open",
    moving: "working",
    quiet: "working",
    held: "open",
    ahead: "open",
  };
</script>

<script lang="ts">
  /**
   * The mark that leads a line of a plan, by how its step stands. A step
   * with a task behind it (core plan.ts `isTaskStep`) wears the task's list,
   * which fills as its to-dos are done; a to-do, and a note, which has no
   * task, wear the box that ends as a check. It stands in a cell a line
   * tall, so it sits on its words' first line, and says its state in words
   * to a screen reader.
   */
  import { isTaskStep } from "@cawco/core/plan";
  import { planWords as words } from "@cawco/core/words/plan";
  import { TaskMark, TodoMark } from "#lib/components/ui/agent-mark/index.js";

  let {
    done = 0,
    stands,
    step,
    still = false,
    total = 0,
  }: {
    /** Its to-dos done, of `total`: how far a task's list is filled. */
    done?: number;
    stands: PlanStands;
    /** The step's handle, which says what is behind it. */
    step: string;
    /** Something under it moves already, so it holds still: one thing moves for one piece of work. */
    still?: boolean;
    total?: number;
  } = $props();
</script>

<span
  class="grid h-lh w-icon-16 flex-none place-items-center"
  data-slot="plan-mark"
>
  {#if isTaskStep(step)}
    <TaskMark {done} state={TASK[stands]} {still} {total} />
  {:else}
    <TodoMark state={TODO[stands]} still={still || stands === "quiet"} />
  {/if}
  <span class="sr-only">{words.stands[stands]}</span>
</span>
