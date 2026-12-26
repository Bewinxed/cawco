<script lang="ts">
  /**
   * A session's plan as a map beside the sessions that work through it. The
   * map is the plan's graph by name alone (PlanGraph `bare`), and beside it,
   * or under it in a narrow card, stands everyone who has a part in it now,
   * each naming its task and in the map's own order: the question that waits
   * on the person, and the sessions. Under it, the question stands at its
   * task on the map instead, in the first view. A task's to-dos are counted
   * on the map and opened with it. A plan of one task is that task with its
   * to-dos.
   */
  import { reflow } from "#lib/platform/motion/rows.svelte.js";
  import type { WaitingRow } from "../waiting/rows";
  import PlanAsk from "./PlanAsk.svelte";
  import PlanGraph from "./PlanGraph.svelte";
  import PlanSession from "./PlanSession.svelte";
  import { inOrder, linesOf } from "./plan-graph";
  import type { PlanTask, PlanWorker } from "./plan-line";
  import { gutterOf } from "./plan-lines";
  import { placeOf } from "./standing";

  let {
    onopenask,
    onopentask,
    tasks,
  }: {
    onopenask: (row: WaitingRow) => void;
    /** A task or a to-do pressed, by its step's handle. */
    onopentask: (step: string) => void;
    tasks: PlanTask[];
  } = $props();

  /** The open tasks in the order the map has them, which the sessions beside it keep. */
  const open = $derived(
    inOrder(
      tasks.filter((task) => task.state !== "done"),
      placeOf
    )
  );

  interface Part {
    ask: WaitingRow | null;
    key: string;
    /** What it is on: the task's name, or its to-do's. */
    name: string;
    worker: PlanWorker | null;
  }
  /** Everyone with a part in it, task by task: its question, then its sessions, then each its to-dos were given to. */
  const parts = $derived(
    open.flatMap((task): Part[] => [
      ...(task.ask
        ? [{ ask: task.ask, key: task.ask.key, name: task.name, worker: null }]
        : []),
      ...task.workers.map((worker) => ({
        ask: null,
        key: worker.id,
        name: task.name,
        worker,
      })),
      ...task.todos.flatMap((todo) =>
        todo.session && todo.state !== "done"
          ? [
              {
                ask: null,
                key: todo.session,
                name: todo.text,
                worker: { id: todo.session, since: 0, ended: null },
              },
            ]
          : []
      ),
    ])
  );
</script>

<div class="@container/map">
  {#if open.length < 2}
    <PlanGraph {onopenask} {onopentask} {tasks} />
  {:else}
    <div
      class={[
        "grid items-start gap-y-groups",
        parts.length > 0 && "@phone/map:grid-cols-2",
      ]}
    >
      <PlanGraph bare {onopenask} {onopentask} {tasks} />
      {#if parts.length > 0}
        <!-- Under the map, they stand on the map's own edges, as they do under a task (PlanGraph). -->
        <div
          class="flex min-w-0 flex-col @max-phone/map:row-lines"
          style:--lines={gutterOf(linesOf(open).lanes)}
        >
          <ul
            class={[
              "row-inset @container/plan flex-col gap-inside @max-phone/map:row-under @max-phone/map:ps-0",
              parts.some((part) => part.worker)
                ? "flex"
                : "hidden @phone/map:flex",
            ]}
            data-slot="plan-crew"
            {...reflow()}
          >
            {#each parts as part (part.key)}
              <li class={part.ask && "hidden @phone/map:block"} data-flip>
                {#if part.worker}
                  <PlanSession ontask task={part.name} worker={part.worker} />
                {:else if part.ask}
                  <PlanAsk ask={part.ask} {onopenask} task={part.name} />
                {/if}
              </li>
            {/each}
          </ul>
        </div>
      {/if}
    </div>
  {/if}
</div>
