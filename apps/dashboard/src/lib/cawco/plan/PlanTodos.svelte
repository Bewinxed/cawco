<script lang="ts">
  /**
   * What stands under a plan's task, each a level in for each it stands
   * under, its words whole: its to-dos, its notes and the tasks in it, with
   * the sessions and what each waits on. Those finished before the card stood
   * are counted on the task's row (PlanProgress) and not listed; one that
   * finishes in front of the person keeps its place with its tick.
   */
  import { planWords } from "@cawco/core/words/plan";
  import { unbroken } from "@cawco/core/words/unbroken";
  import { untrack } from "svelte";
  import {
    TaskMark,
    type TaskMarkState,
    TodoMark,
    type TodoMarkState,
  } from "#lib/components/ui/agent-mark/index.js";
  import { IconChevronDown } from "#lib/icons.js";
  import { reflow } from "#lib/platform/motion/rows.svelte.js";
  import PlanHold from "./PlanHold.svelte";
  import PlanName from "./PlanName.svelte";
  import PlanRow from "./PlanRow.svelte";
  import PlanSession from "./PlanSession.svelte";
  import type { PlanTask, PlanTodo } from "./plan-line";
  import { getPlanLinked } from "./plan-linked.svelte";
  import { getPlanPlace, planClock } from "./plan-place.svelte";
  import { movesWithin } from "./standing";

  let {
    brief = false,
    task,
  }: {
    /** Only those at work or on the person stand, and how many more are open, which a press shows; else those the plan names do. */
    brief?: boolean;
    task: PlanTask;
  } = $props();

  const place = getPlanPlace();
  const linked = getPlanLinked();
  const before = new Set(
    untrack(() => task.todos)
      .filter((todo) => todo.standing === "done")
      .map((todo) => todo.id)
  );
  const open = $derived(task.todos.filter((todo) => !before.has(todo.id)));
  let whole = $state(false);
  // One a chip brought the person to is shown, and stays.
  $effect(() => {
    if (open.some((todo) => todo.id === linked.step)) {
      whole = true;
    }
  });
  /** It stands while the rest are folded: something happens on it, or it is on the plan where the rest of its task's are not. */
  const stands = (todo: PlanTodo): boolean =>
    todo.standing === "moving" ||
    todo.standing === "needs" ||
    todo.standing === "failed" ||
    todo.workers.length > 0 ||
    (!brief && todo.planned);
  /** Those, each under what it is part of, so none stands at another level once the rest are shown. */
  const now = $derived(
    open.filter((todo, at) => {
      if (stands(todo)) {
        return true;
      }
      const end = open.findIndex((one, n) => n > at && one.depth <= todo.depth);
      return open.slice(at + 1, end === -1 ? undefined : end).some(stands);
    })
  );
  /** Those laid out, whether whole, and whether a row says how many more there are, as last worked out: they stay while the list holds its rows. */
  interface Laid {
    folds: boolean;
    ids: ReadonlySet<string>;
    whole: boolean;
  }
  let last: Laid | null = null;
  const laid = $derived.by((): Laid => {
    if (!(place.held && last?.whole === whole)) {
      // One more takes the row that would say so.
      const folds = open.length - now.length > 1;
      last = {
        folds,
        ids: new Set((folds && !whole ? now : open).map((todo) => todo.id)),
        whole,
      };
    }
    return last;
  });
  const list = $derived({
    folds: laid.folds,
    todos: open.filter((todo) => laid.ids.has(todo.id)),
  });
  const more = $derived(open.length - now.length);

  /** A to-do at work through one under it: that one moves, and this stands still in the same mark. */
  const still = (todo: PlanTodo): boolean =>
    !(todo.standing === "moving" || todo.standing === "needs") ||
    movesWithin(open, open.indexOf(todo));

  const boxOf = (todo: PlanTodo): TodoMarkState => {
    if (todo.standing === "done" || todo.standing === "needs") {
      return todo.standing;
    }
    return todo.begun || todo.standing === "moving" ? "working" : "open";
  };
  const TASK: Record<PlanTodo["standing"], TaskMarkState> = {
    ahead: "idle",
    done: "done",
    failed: "failed",
    held: "idle",
    moving: "working",
    needs: "needs",
    still: "idle",
  };
</script>

{#snippet mark(todo: PlanTodo)}
  <span class="sr-only"
    >{todo.record === "task"
      ? planWords.state[todo.standing]
      : planWords.todoState[boxOf(todo)]}</span
  >
  <span class="grid h-lh w-icon-16 flex-none place-items-center">
    {#if todo.record === "task"}
      <TaskMark holds state={TASK[todo.standing]} still={still(todo)} />
    {:else}
      <TodoMark state={boxOf(todo)} still={still(todo)} />
    {/if}
  </span>
{/snippet}

<ul
  class="isolate flex min-w-0 flex-col"
  data-flip
  data-slot="plan-todos"
  {...reflow({ clock: planClock })}
>
  {#each list.todos as one (one.id)}
    <!-- A to-do with a session of its own is one row with it, and leads into it; a task in a task opens itself, its sessions under it. -->
    {const own = $derived(one.record !== "task" && !one.rest)}
    {const [first, ...others] = $derived(one.workers)}
    <li
      class="flex flex-col row-nested"
      data-flip
      data-plan-row={own && first ? one.id : undefined}
      data-slot="plan-todo"
      style:--depth={one.depth}
    >
      {#if own && first}
        <PlanSession
          lit={one.id === linked.step}
          stands={planWords.todoState[boxOf(one)]}
          step={one.name}
          still
          worker={first}
        >
          {#snippet todo()}
            {@render mark(one)}
            <span class="min-w-0 wrap-anywhere">{unbroken(one.name)}</span>
          {/snippet}
        </PlanSession>
      {:else}
        <PlanName class="type-meta text-tx-2" piece={one}>
          {#snippet before()}
            {@render mark(one)}
          {/snippet}
        </PlanName>
      {/if}
      <div class="flex flex-col row-nested" style:--depth="1">
        {#each own ? others : one.workers as worker (worker.id)}
          <PlanSession step={one.name} still {worker} />
        {/each}
        {#each one.holds as hold (hold.key)}
          <PlanHold {hold} />
        {/each}
      </div>
    </li>
  {/each}
  {#if list.folds}
    <li class="flex flex-col" data-flip>
      <PlanRow
        aria-expanded={whole}
        class="type-meta text-tx-2"
        onpress={() => {
          whole = !whole;
        }}
      >
        <span class="grid h-lh w-icon-16 flex-none place-items-center">
          <IconChevronDown
            aria-hidden="true"
            class={["size-icon-16", whole && "rotate-180"]}
          />
        </span>
        <span class="num"
          >{whole ? planWords.fewerTodos : planWords.moreTodos(more)}</span
        >
      </PlanRow>
    </li>
  {/if}
</ul>
