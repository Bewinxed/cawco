<script lang="ts">
  /**
   * A session's plan as its graph, drawn down a list: each open task by its
   * name, what waits on the person first (plan-graph.ts `inOrder`), and for
   * each task that waits a line in its own colour, down from every task it
   * waits on into it, in a gutter before the names (PlanLines). A task that
   * is scrolled away while a line of it runs on is named under the card's
   * title (PlanPins); a screen reader hears what a task waits on in its row.
   * Where nothing waits on anything there is no gutter, and the plan is a
   * plain list. Finished tasks stand at the foot.
   *
   * Under a task lies what is in it: the question it waits on the person
   * for, its sessions, each the way into it (PlanSession), and its to-dos.
   * Each thing is said once, by the row it is of: the task's row has its
   * name, the question's the "!", a session's its agent and what it is doing.
   * Of the lines, only the stretches into and out of the task under the
   * pointer or the focus keep their colour.
   */
  import { planWords } from "@cawco/core/words/plan";
  import { unbroken } from "@cawco/core/words/unbroken";
  import type { Attachment } from "svelte/attachments";
  import { frameObserver } from "#lib/platform/frame-observer.js";
  import { reflow } from "#lib/platform/motion/rows.svelte.js";
  import { track } from "#lib/platform/track.js";
  import type { WaitingRow } from "../waiting/rows";
  import PlanAgents from "./PlanAgents.svelte";
  import PlanAsk from "./PlanAsk.svelte";
  import PlanFinished from "./PlanFinished.svelte";
  import PlanLines from "./PlanLines.svelte";
  import PlanProgress from "./PlanProgress.svelte";
  import PlanSession from "./PlanSession.svelte";
  import PlanTaskMark from "./PlanTaskMark.svelte";
  import PlanTodos from "./PlanTodos.svelte";
  import { inOrder, linesOf } from "./plan-graph";
  import type { PlanTask } from "./plan-line";
  import { gutterOf, portsOf, strandsOf } from "./plan-lines";
  import { getPlanLinked } from "./plan-linked.svelte";
  import {
    getPlanPinned,
    hasPlanPinned,
    PIN_ROW,
    PIN_TOP,
  } from "./plan-pins.svelte";
  import { placeOf, todoMoves } from "./standing";

  let {
    bare = false,
    onopenask,
    onopentask,
    tasks,
  }: {
    /** The tasks' names, lines and, in a narrow card, questions: who is on them stands elsewhere (PlanMap). */
    bare?: boolean;
    onopenask: (row: WaitingRow) => void;
    /** A task or a to-do pressed, by its step's handle. */
    onopentask: (step: string) => void;
    tasks: PlanTask[];
  } = $props();

  const finished = $derived(tasks.filter((task) => task.state === "done"));
  const rows = $derived(
    inOrder(
      tasks.filter((task) => task.state !== "done"),
      placeOf
    )
  );
  const lines = $derived(linesOf(rows));
  const byId = $derived(new Map(rows.map((row) => [row.id, row])));

  /** A plan of one task has its count on the button that opens it (core plan.ts `planProgress`). */
  const counted = $derived(tasks.length > 1);

  /** The task the pointer or the focus is on: a finger's no pointer to point with, and what it touched to scroll stayed lit after it. */
  let held = $state<string | null>(null);
  const linked = getPlanLinked();
  /** That one, else the one a chip brought the person to. */
  const on = $derived(held ?? linked.step);

  /** Each line's strand, kept while the line stands. */
  let wore: ReadonlyMap<string, number> = new Map();
  const strands = $derived.by(() => {
    wore = strandsOf(lines.lines, wore);
    return wore;
  });

  /** The tasks scrolled away that one still to come waits on, and last the one the rows in view start in: pinned under the card's title (PlanPins), in the list's order. */
  let out = $state.raw<readonly string[]>([]);
  /** The pinned task whose rows come next under them; null where a title does. */
  let heads = $state<string | null>(null);
  const pinned = hasPlanPinned() ? getPlanPinned() : null;
  const points = $derived(
    lines.lines.some((line) => line.of === on || line.from.includes(on ?? ""))
  );
  $effect(() => {
    if (!pinned) {
      return;
    }
    const ports = portsOf(lines.lines);
    pinned.gutter = gutterOf(lines.lanes);
    pinned.pins = out.flatMap((id) => {
      const task = byId.get(id);
      return task
        ? [
            {
              heads: id === heads,
              lines: lines.lines
                .filter((line) => line.from.includes(id))
                .map((line) => ({
                  at: ports.get(line.of)?.out.get(id) ?? 0,
                  lane: line.lane,
                  lit: !points || line.of === on || id === on,
                  of: line.of,
                  strand: strands.get(line.of) ?? 0,
                })),
              task,
            },
          ]
        : [];
    });
    return () => {
      pinned.pins = [];
    };
  });
  /** Reads which those are as the list scrolls and as its rows change; the rows' places only as they change. */
  const reach: Attachment<HTMLElement> = (box) => {
    const scroller = box.closest<HTMLElement>('[data-floor="scroller"]');
    const list = box.querySelector("ul");
    if (!(scroller && list)) {
      return;
    }
    let titles: {
      /** Where the last of its rows ends. */
      end: number;
      from: number;
      id: string;
      to: number;
      waits: string[];
    }[] = [];
    const measure = () => {
      const top =
        list.getBoundingClientRect().top -
        scroller.getBoundingClientRect().top +
        scroller.scrollTop;
      const at = new Map(
        [...list.querySelectorAll<HTMLElement>("[data-line-at]")].map(
          (mark) => [mark.dataset.lineAt, mark.closest("li")] as const
        )
      );
      titles = rows.flatMap((task) => {
        const row = at.get(task.id);
        const title = row?.querySelector<HTMLElement>("[data-plan-row]");
        if (!(row && title)) {
          return [];
        }
        const from = top + row.offsetTop;
        const to = from + title.offsetHeight;
        const end = top + row.offsetTop + row.offsetHeight;
        return [{ end, from, id: task.id, to, waits: task.waits }];
      });
    };
    const take = () => {
      const from = scroller.scrollTop;
      /** Where the list comes out from under `pins` names. */
      const foot = (pins: number) => from + PIN_TOP + pins * PIN_ROW;
      // Gone is a title the next name would stand on: the name takes its
      // place. At the list's top every title stands.
      const gone = (one: (typeof titles)[number], pins: number) =>
        from > 0 && (one.from + one.to) / 2 < foot(pins + 1);
      // A line runs down past here from each its task still to come waits on.
      const wanted = new Set(
        titles.flatMap((one) => (gone(one, 0) ? [] : one.waits))
      );
      const next: string[] = [];
      for (const one of titles) {
        if (wanted.has(one.id) && gone(one, next.length)) {
          next.push(one.id);
        }
      }
      // The rows that come out under the names belong to the last title gone:
      // it stands with them, or they read as the last name's, or no one's.
      const last = titles.findLast((one) => gone(one, next.length));
      const headed =
        last && last.end > last.to && last.end > foot(next.length)
          ? last.id
          : null;
      if (headed && !next.includes(headed)) {
        next.push(headed);
      }
      if (next.join() !== out.join()) {
        out = next;
      }
      heads = headed;
    };
    const both = () => {
      measure();
      take();
    };
    const sizes = frameObserver(both, { first: () => both });
    sizes.observe(box);
    sizes.observe(scroller);
    scroller.addEventListener("scroll", take, { passive: true });
    $effect(() => {
      track(rows);
      sizes.request();
    });
    return () => {
      sizes.disconnect();
      scroller.removeEventListener("scroll", take);
    };
  };
  const AND = new Intl.ListFormat("en", { type: "conjunction" });
  /** What a task waits on as a sentence's parts, each name apart from the words between. */
  const waitsOf = (task: PlanTask) =>
    AND.formatToParts(task.waits.flatMap((id) => byId.get(id)?.name ?? []));

  const under = (task: PlanTask): boolean =>
    task.state !== "ahead" && task.state !== "held";
</script>

<!-- One level: the card is the surface, and nothing in it is raised. A task
     is its name, in the titles' weight and ink, with a group's space over it;
     what is in it lies under it, quieter, its marks on the names' edge. The
     only fill is the row pointed at, and the lines end on its edge. -->
<div
  class="@container/plan flex flex-col"
  onpointermove={(event) => {
    // Pointing is an act too, so never two rows stand lit; a list that scrolls under a pointer at rest moves it by nothing.
    if (event.movementX || event.movementY) {
      linked.step = null;
    }
  }}
  role="presentation"
  style:--lines={gutterOf(lines.lanes)}
  {...reflow()}
>
  <div class="relative" {@attach reach}>
    <ul
      class={["flex flex-col", !bare && "gap-groups"]}
      data-slot="plan-graph"
      {...reflow()}
    >
      {#each rows as task (task.id)}
        <li
          class="relative flex flex-col row-lines motion-safe:transition-[padding-inline-start] motion-safe:duration-(--duration-slow) motion-safe:ease-in-out"
          data-flip
          data-status={task.state}
          onfocusin={() => {
            held = task.id;
          }}
          onfocusout={() => {
            held = null;
          }}
          onpointerenter={(event) => {
            if (event.pointerType !== "touch") {
              held = task.id;
            }
          }}
          onpointerleave={() => {
            held = null;
          }}
        >
          <button
            class={[
              "plan-row relative type-label text-tx transition-opacity",
              // Its name stands under the card's title: what is left of it here would say it twice.
              pinned && out.includes(task.id) && "opacity-0",
            ]}
            data-plan-row={task.id}
            data-row-lit={task.id === linked.step || undefined}
            onclick={() => onopentask(task.id)}
            type="button"
          >
            <!-- Where its lines meet it: its name's first line. -->
            <span
              aria-hidden="true"
              class="absolute start-items h-lh w-px"
              data-line-at={task.id}
            ></span>
            <span
              class="flex min-w-0 flex-wrap items-baseline gap-x-items"
              data-slot="text"
            >
              <span class="min-w-0 wrap-anywhere">{unbroken(task.name)}</span>
              <PlanTaskMark {task} />
              {#if bare}
                <span class="flex basis-full items-center gap-items">
                  <PlanAgents {task} />
                </span>
              {/if}
              {#if under(task) && counted}
                <PlanProgress {task} />
              {/if}
              {#if task.waits.length > 0}
                <span class="sr-only" data-after
                  >{planWords.after}
                  {#each waitsOf(task) as part, n (n)}<span
                      class={part.type === "element"
                        ? "font-medium"
                        : undefined}>{unbroken(part.value)}</span
                    >{/each}</span
                >
              {/if}
            </span>
          </button>
          {#if task.ask}
            <!-- On the map the sessions stand beside it, and its question with them once there is room (PlanMap). -->
            <div
              class={["flex flex-col", bare && "@phone/map:hidden"]}
              data-slot="plan-on"
            >
              <PlanAsk ask={task.ask} {onopenask} />
            </div>
          {/if}
          {#if !bare && task.workers.length > 0}
            <div class="flex flex-col" data-slot="plan-on">
              {#each task.workers as worker (worker.id)}
                <PlanSession
                  still={todoMoves(task)}
                  task={task.name}
                  {worker}
                />
              {/each}
            </div>
          {/if}
          {#if !bare && under(task) && task.todos.length > 0}
            <PlanTodos brief={rows.length > 1} {onopentask} {task} />
          {/if}
        </li>
      {/each}
    </ul>
    <PlanLines lines={lines.lines} {on} {strands} />
  </div>
  {#if finished.length > 0}
    <div class={["flex flex-col row-lines", rows.length > 0 && "pbs-groups"]}>
      <PlanFinished folds={rows.length > 0} {onopentask} tasks={finished} />
    </div>
  {/if}
</div>
