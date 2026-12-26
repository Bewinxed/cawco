<script lang="ts">
  /**
   * A session's plan as its graph, drawn down a list: each open task a row,
   * what waits on the person first (plan-graph.ts `inOrder`), and for each
   * task that waits a line in its own colour, down from every task it waits
   * on into it, in a gutter before the marks (PlanLines). While a task it
   * waits on is scrolled away, that one's name is pinned under the card's
   * title (PlanPins); a screen reader hears it in the row. A
   * held task's name is quiet, a free one's is not; where nothing waits on
   * anything there is no gutter, and the plan is a plain list. Finished tasks
   * stand at the foot.
   *
   * Under a task stand the question it waits on the person for, its
   * sessions, each the raised way into it (PlanSession), and its to-dos.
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
  import PlanOpens from "./PlanOpens.svelte";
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
  import { onManyMachines } from "./session-on-task.svelte";
  import { placeOf } from "./standing";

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

  /** Whether the sessions on what is open run on several machines: each row then names its own, else none does. */
  const placed = $derived(
    onManyMachines(
      rows.flatMap((task) => [
        ...task.workers.map((one) => one.id),
        ...task.todos.flatMap((todo) =>
          todo.session && todo.state !== "done" ? [todo.session] : []
        ),
      ])
    )
  );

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

  /** What a task in view waits on whose own row is not, and last the task the rows in view start in: pinned under the card's title (PlanPins), in the list's order. */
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
    let head = 0;
    let room = 0;
    const measure = () => {
      const top =
        list.getBoundingClientRect().top -
        scroller.getBoundingClientRect().top +
        scroller.scrollTop;
      // The title's band, which the body's first row clears by a gap.
      head = Number.parseFloat(getComputedStyle(scroller).paddingTop) - 8;
      room = scroller.clientHeight;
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
      const from = scroller.scrollTop + head;
      const seen = titles.filter(
        (one) => one.to > from && one.from < scroller.scrollTop + room - PIN_ROW
      );
      const wanted = new Set(seen.flatMap((one) => one.waits));
      // A pinned row covers those under it, which then are out of view too.
      const next: string[] = [];
      /** Where the list comes out from under `rows` pinned ones. */
      const foot = (pins: number) =>
        pins === 0 ? from : scroller.scrollTop + PIN_TOP + pins * PIN_ROW;
      const gone = (one: (typeof titles)[number], pins: number) =>
        (one.from + one.to) / 2 < foot(pins);
      for (const one of titles) {
        if (wanted.has(one.id) && gone(one, next.length)) {
          next.push(one.id);
        }
      }
      // The rows that come out under the names belong to the last title gone:
      // it stands with them, or they read as the last name's.
      const last =
        next.length > 0
          ? titles.findLast((one) => gone(one, next.length + 1))
          : undefined;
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

  /** Whether a task has anything to say beside its name. */
  const factsOf = (task: PlanTask): boolean =>
    (bare && task.workers.some((one) => !one.ended)) ||
    (under(task) && counted && task.todos.length > 0);
  const under = (task: PlanTask): boolean =>
    task.state !== "ahead" && task.state !== "held";
</script>

<!-- Two edges for all of it: the marks, with the lines before them, and the
     words. Finished tasks, titles, questions, a session's mark, a to-do's and
     what a task waits on all start on those; only the words behind a mark
     stand one mark further in. -->
<div
  class="@container/plan flex flex-col"
  style:--lines={gutterOf(lines.lanes)}
  {...reflow()}
>
  <div class="relative" {@attach reach}>
    <ul
      class={["flex flex-col", !bare && "gap-items"]}
      data-slot="plan-graph"
      {...reflow()}
    >
      {#each rows as task (task.id)}
        <li
          class="relative flex flex-col gap-inside row-lines motion-safe:transition-[padding-inline-start] motion-safe:duration-(--duration-slow) motion-safe:ease-in-out"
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
          <div class="row-inset row-under flex flex-col ps-0">
            <button
              class="group/row focus-inset relative flex items-start gap-items rounded-sm px-items row-tap text-start"
              data-plan-row={task.id}
              onclick={() => onopentask(task.id)}
              type="button"
            >
              <span
                class={[
                  "flex min-w-0 flex-auto items-start gap-items type-label",
                  task.state === "held" ? "text-tx-2" : "text-tx",
                ]}
              >
                <!-- On the rail, before the row's words. -->
                <span class="absolute -start-4 row-tap-mark">
                  <PlanTaskMark {task} />
                </span>
                <span
                  class="flex min-w-0 flex-wrap items-baseline gap-x-items"
                  data-slot="text"
                >
                  <span
                    class={[
                      "min-w-0 wrap-anywhere underline-offset-3 can-hover:group-hover/row:text-tx can-hover:group-hover/row:underline",
                      task.id === linked.step && "text-tx underline",
                    ]}>{unbroken(task.name)}</span
                  >
                  {#if factsOf(task)}
                    <!-- One place for all: under the name on the map and in a narrow card, beside it in a wide one. -->
                    <span
                      class={[
                        "flex items-center gap-items @max-sm/plan:basis-full",
                        bare && "basis-full",
                      ]}
                    >
                      {#if bare}
                        <PlanAgents {task} />
                      {/if}
                      {#if under(task) && counted}
                        <PlanProgress {task} />
                      {/if}
                    </span>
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
              </span>
              <PlanOpens linked={task.id === linked.step} />
            </button>
          </div>
          {#if bare && task.ask}
            <!-- Where the sessions stand under the map, its question would be a screen down: it stands at its task until they stand beside it (PlanMap). -->
            <div
              class="row-inset row-under ps-0 pbe-inside @phone/map:hidden"
              data-slot="plan-on"
            >
              <PlanAsk ask={task.ask} {onopenask} />
            </div>
          {/if}
          {#if !bare && (task.workers.length > 0 || task.ask)}
            <div
              class="row-inset row-under flex flex-col gap-inside ps-0"
              data-slot="plan-on"
            >
              {#if task.ask}
                <PlanAsk ask={task.ask} {onopenask} />
              {/if}
              {#each task.workers as worker (worker.id)}
                <PlanSession {placed} task={task.name} {worker} />
              {/each}
            </div>
          {/if}
          {#if !bare && under(task) && task.todos.length > 0}
            <div class="row-inset row-under ps-0">
              <PlanTodos brief={rows.length > 1} {onopentask} {placed} {task} />
            </div>
          {/if}
        </li>
      {/each}
    </ul>
    <PlanLines lines={lines.lines} {on} {strands} />
  </div>
  {#if finished.length > 0}
    <div class={["flex flex-col row-lines", rows.length > 0 && "pbs-items"]}>
      <div class="row-inset row-under flex flex-col ps-0">
        <PlanFinished folds={rows.length > 0} {onopentask} tasks={finished} />
      </div>
    </div>
  {/if}
</div>
