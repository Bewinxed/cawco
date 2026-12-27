<script lang="ts">
  /**
   * A task's to-dos, each a level in for each it stands under, its words
   * whole, and the session it was given to under it where it has one of its
   * own. Those finished before the card stood are counted on the task's row
   * (PlanProgress) and not listed; one that finishes in front of the person
   * keeps its place with its tick. A press opens the task at it.
   */
  import { planWords } from "@cawco/core/words/plan";
  import { unbroken } from "@cawco/core/words/unbroken";
  import { untrack } from "svelte";
  import {
    TodoMark,
    type TodoMarkState,
  } from "#lib/components/ui/agent-mark/index.js";
  import { IconChevronDown } from "#lib/icons.js";
  import { reflow } from "#lib/platform/motion/rows.svelte.js";
  import PlanSession from "./PlanSession.svelte";
  import type { PlanTask } from "./plan-line";
  import { getPlanLinked } from "./plan-linked.svelte";
  import { isQuiet, movesWithin } from "./standing";

  let {
    brief = false,
    task,
    onopentask,
  }: {
    /** Only those at work or on the person stand, and how many more are open, which a press shows. */
    brief?: boolean;
    task: PlanTask;
    onopentask: (step: string) => void;
  } = $props();

  const still = $derived(isQuiet(task));
  const before = new Set(
    untrack(() => task.todos)
      .filter((todo) => todo.state === "done")
      .map((todo) => todo.id)
  );
  const open = $derived(task.todos.filter((todo) => !before.has(todo.id)));
  let whole = $state(false);
  const linked = getPlanLinked();
  // One a chip brought the person to is shown, and stays.
  $effect(() => {
    if (open.some((todo) => todo.id === linked.step)) {
      whole = true;
    }
  });
  const moves = (todo: PlanTask["todos"][number]): boolean =>
    todo.state === "working" || todo.state === "needs";
  /** Those at work, each under the to-do it is part of, so none stands at another level once the rest are shown. */
  const now = $derived(
    open.filter((todo, at) => moves(todo) || movesWithin(open, at))
  );
  /** A to-do at work through one under it: that one moves, and this stands still in the same mark. */
  const leads = (todo: PlanTask["todos"][number]): boolean =>
    todo.state === "working" && movesWithin(open, open.indexOf(todo));
  // One more takes the row that would say so.
  const folds = $derived(brief && open.length - now.length > 1);
  const todos = $derived(folds && !whole ? now : open);
</script>

{#snippet words(state: TodoMarkState, text: string, stands: boolean)}
  <span class="grid h-lh w-icon-16 flex-none place-items-center">
    <TodoMark {state} still={still || stands} />
  </span>
  <span class="min-w-0 wrap-anywhere">{unbroken(text)}</span>
{/snippet}

<ul class="flex min-w-0 flex-col" data-slot="plan-todos" {...reflow()}>
  {#each todos as one (one.id)}
    <li
      class="flex flex-col row-nested"
      data-flip
      data-plan-row={one.session ? one.id : undefined}
      data-slot="plan-todo"
      style:--depth={one.depth}
    >
      {#if one.session}
        <PlanSession
          lit={one.id === linked.step}
          stands={planWords.todoState[one.state]}
          still
          task={one.text}
          worker={{ id: one.session, since: 0, ended: null }}
        >
          {#snippet todo()}
            {@render words(one.state, one.text, leads(one))}
          {/snippet}
        </PlanSession>
      {:else}
        <button
          class="plan-row type-meta text-tx-2"
          data-plan-row={one.id}
          data-row-lit={one.id === linked.step || undefined}
          onclick={() => onopentask(one.id)}
          type="button"
        >
          <span class="sr-only">{planWords.todoState[one.state]}</span>
          {@render words(one.state, one.text, leads(one))}
        </button>
      {/if}
    </li>
  {/each}
  {#if folds}
    <li class="flex flex-col" data-flip>
      <button
        class="plan-row type-meta text-tx-2"
        aria-expanded={whole}
        onclick={() => {
          whole = !whole;
        }}
        type="button"
      >
        <span class="grid h-lh w-icon-16 flex-none place-items-center">
          <IconChevronDown
            aria-hidden="true"
            class={["size-icon-16", whole && "rotate-180"]}
          />
        </span>
        <span class="num"
          >{whole
            ? planWords.fewerTodos
            : planWords.moreTodos(open.length - now.length)}</span
        >
      </button>
    </li>
  {/if}
</ul>
