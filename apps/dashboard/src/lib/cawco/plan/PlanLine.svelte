<script lang="ts">
  /**
   * A session's plan as its tasks, the finished ones first: each led by the
   * kit's mark for it, which says what the thing is and how it stands, and
   * only under a task that is open what a glance needs: each session on it
   * and what it is doing (PlanWorker), its to-dos, the question it waits on
   * the person for, or the task it waits on. A task is a list in dots
   * (TaskMark), a to-do a box in dots (TodoMark), a session its agent's own.
   *
   * One thing moves per piece of work: the to-do under way, else the task's
   * own mark, and neither while every session on it has gone quiet. A
   * finished task rests on its check.
   *
   * Every row opens what it names: a task, its session, its to-do in the
   * task (`onopentask`), the question where it is answered (`onopenask`).
   * Rows run to the card's edges and make their own padding there (theme.css
   * `row-inset`), what is of a task a step in under its name; a row's height
   * parts it from the next.
   */
  import { planWords } from "@cawco/core/words/plan";
  import { SvelteSet } from "svelte/reactivity";
  import {
    TaskMark,
    type TaskMarkState,
    TodoMark,
    type TodoMarkState,
  } from "#lib/components/ui/agent-mark/index.js";
  import { IconChevronDown } from "#lib/icons.js";
  import { reflow } from "#lib/platform/motion/rows.svelte.js";
  import type { WaitingRow } from "../waiting/rows";
  import PlanWorker from "./PlanWorker.svelte";
  import {
    NAMED_RUN,
    type PlanTask,
    type PlanTaskState,
    type PlanTodo,
    planStretches,
  } from "./plan-line";
  import { isQuiet } from "./standing";

  let {
    tasks,
    onopentask,
    onopenask,
  }: {
    tasks: PlanTask[];
    /** A task pressed, by its step's handle. */
    onopentask: (step: string) => void;
    onopenask: (row: WaitingRow) => void;
  } = $props();

  /** The runs of finished tasks the person unfolded, by key. */
  const unfolded = new SvelteSet<string>();
  /** The list's rows: a run unfolded stands as its count, then its tasks. */
  const rows = $derived(
    planStretches(tasks).flatMap((stretch) =>
      stretch.kind === "finished" && unfolded.has(stretch.key)
        ? [
            stretch,
            ...stretch.tasks.map((task) => ({
              key: task.id,
              kind: "task" as const,
              task,
            })),
          ]
        : [stretch]
    )
  );
  /** Whether a task holds rows of its own under its name, which part it from its neighbours. */
  const isOpen = (row: (typeof rows)[number] | undefined): boolean =>
    row?.kind === "task" &&
    (row.task.state === "moving" ||
      row.task.state === "needs" ||
      row.task.state === "failed" ||
      row.task.state === "stopped" ||
      row.task.state === "held");
  const finished = (task: PlanTask): number =>
    task.todos.filter((todo) => todo.state === "done").length;
  /** Whether a task's to-dos stand under it: it is under way, or one of them is what waits on the person. */
  const showsTodos = (task: PlanTask): boolean =>
    task.todos.length > 0 &&
    (task.state === "moving" ||
      task.state === "failed" ||
      task.state === "stopped" ||
      task.todos.some((todo) => todo.state === "needs"));
  /** Its to-dos as they stand under it: many finished ones fold to how many, as a run of tasks does. */
  const todoRows = (task: PlanTask): { folded: number; todos: PlanTodo[] } => {
    const folded = finished(task);
    return folded > NAMED_RUN
      ? { folded, todos: task.todos.filter((todo) => todo.state !== "done") }
      : { folded: 0, todos: task.todos };
  };
  /** Each state's name: at work or waiting on the person at the label's weight, what is ahead at the body's, what is finished quieter and on one line. */
  const NAME: Record<PlanTaskState, string> = {
    done: "truncate type-body text-tx-2",
    needs: "type-label wrap-anywhere text-tx",
    failed: "type-label wrap-anywhere text-tx",
    stopped: "type-label wrap-anywhere text-tx",
    moving: "type-label wrap-anywhere text-tx",
    held: "type-body wrap-anywhere text-tx",
    ahead: "type-body wrap-anywhere text-tx",
  };
  const MARK: Record<PlanTaskState, TaskMarkState> = {
    done: "done",
    needs: "needs",
    failed: "failed",
    stopped: "stopped",
    moving: "working",
    held: "idle",
    ahead: "idle",
  };
</script>

<!-- A mark in a cell a line tall, so it stands on its words' first line. -->
{#snippet taskMark(state: PlanTaskState, task?: PlanTask)}
  <span class="grid h-lh w-icon-16 flex-none place-items-center">
    <TaskMark
      done={task ? finished(task) : 0}
      state={MARK[state]}
      still={task &&
        (isQuiet(task) ||
          task.todos.some(
            (todo) => todo.state === "working" || todo.state === "needs"
          ))}
      total={task?.todos.length ?? 0}
    />
    <span class="sr-only">{planWords.state[state]}</span>
  </span>
{/snippet}

{#snippet todoWords(state: TodoMarkState, text: string, still = false)}
  <span class="grid h-lh w-icon-16 flex-none place-items-center">
    <TodoMark {state} {still} />
    <span class="sr-only">{planWords.todoState[state]}</span>
  </span>
  <span
    class={[
      "min-w-0 truncate",
      state === "working" || state === "needs" ? "text-tx" : "text-tx-2",
    ]}
    title={text}>{text}</span
  >
{/snippet}

<ul class="flex flex-col" data-slot="plan-line" {...reflow()}>
  {#each rows as row, at (row.key)}
    {const last = $derived(at === rows.length - 1)}
    {const parted = $derived(!last && (isOpen(row) || isOpen(rows[at + 1])))}
    <li
      class={["flex flex-col", parted && "pbe-items"]}
      data-flip
      data-status={row.kind === "task" ? row.task.state : "done"}
    >
      {#if row.kind === "finished"}
        {const open = $derived(unfolded.has(row.key))}
        <button
          aria-expanded={open}
          class="focus-inset row-fill press-tint row-inset flex items-start gap-items rounded-sm py-inside text-start type-body text-tx-2"
          data-plan-row={row.key}
          onclick={() =>
            open ? unfolded.delete(row.key) : unfolded.add(row.key)}
          type="button"
        >
          {@render taskMark("done")}
          <span class="flex min-w-0 items-center gap-inside">
            <span class="num">{planWords.finished(row.tasks.length)}</span>
            <IconChevronDown
              aria-hidden="true"
              class={["size-icon-16", open && "rotate-180"]}
            />
          </span>
        </button>
      {:else}
        {const task = $derived(row.task)}
        <button
          class={[
            "focus-inset row-fill press-tint row-inset flex items-start gap-items rounded-sm py-inside text-start",
            NAME[task.state],
          ]}
          data-plan-row={task.id}
          onclick={() => onopentask(task.id)}
          type="button"
        >
          {@render taskMark(task.state, task)}
          <span
            class={["min-w-0", task.state === "done" && "truncate"]}
            data-slot="text"
            title={task.state === "done" ? task.name : undefined}
            >{task.name}</span
          >
        </button>

        {#each task.workers as worker (worker.id)}
          <PlanWorker
            apart={task.workers.length > 1}
            task={task.name}
            {worker}
          />
        {/each}

        {#if task.state === "needs" && task.ask}
          {const ask = $derived(task.ask)}
          <button
            class="focus-inset row-fill press-tint row-inset rounded-sm py-inside text-start type-body text-needs row-under"
            data-slot="plan-ask"
            onclick={() => onopenask(ask)}
            type="button">{ask.words}</button
          >
        {:else if task.state === "held" && task.heldBy}
          <p
            class="row-inset my-0 truncate pbe-inside type-meta text-tx-2 row-under"
            data-slot="plan-held"
          >
            {planWords.waitsOn}
            <span class="text-tx">{task.heldBy}</span>
          </p>
        {/if}

        {#if showsTodos(task)}
          {const under = $derived(todoRows(task))}
          {const still = $derived(isQuiet(task))}
          <ul class="flex min-w-0 flex-col" data-slot="plan-todos">
            {#if under.folded > 0}
              <li
                class="row-inset flex min-h-row-compact items-center gap-items type-body row-under"
              >
                {@render todoWords("done", planWords.finished(under.folded))}
              </li>
            {/if}
            {#each under.todos as todo (todo.id)}
              <li class="flex flex-col" data-slot="plan-todo">
                <button
                  class="focus-inset row-fill press-tint row-inset flex min-h-row-compact items-center gap-items rounded-sm text-start type-body row-under"
                  data-plan-row={todo.id}
                  onclick={() => onopentask(todo.id)}
                  type="button"
                >
                  {@render todoWords(todo.state, todo.text, still)}
                </button>
              </li>
            {/each}
          </ul>
        {/if}
      {/if}
    </li>
  {/each}
</ul>
