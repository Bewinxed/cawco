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
   * pointer or the focus keep their colour; and while either is in the list,
   * its rows hold their places (plan-place.svelte.ts).
   */
  import { planWords } from "@cawco/core/words/plan";
  import { unbroken } from "@cawco/core/words/unbroken";
  import type { Attachment } from "svelte/attachments";
  import { frameObserver } from "#lib/platform/frame-observer.js";
  import { reflow } from "#lib/platform/motion/rows.svelte.js";
  import { track } from "#lib/platform/track.js";
  import PlanAsk from "./PlanAsk.svelte";
  import PlanFinished from "./PlanFinished.svelte";
  import PlanHold from "./PlanHold.svelte";
  import PlanLines from "./PlanLines.svelte";
  import PlanName, { foldsRest } from "./PlanName.svelte";
  import PlanProgress from "./PlanProgress.svelte";
  import PlanSession from "./PlanSession.svelte";
  import PlanTaskMark from "./PlanTaskMark.svelte";
  import PlanTodos from "./PlanTodos.svelte";
  import { inOrder, linesOf } from "./plan-graph";
  import type { PlanTask } from "./plan-line";
  import { gutterOf, portsOf, strandsOf } from "./plan-lines";
  import { getPlanLinked } from "./plan-linked.svelte";
  import { getPlanPinned, namesAt, type TitlePlace } from "./plan-pins.svelte";
  import { inPlace, PlanPlace, setPlanPlace } from "./plan-place.svelte";
  import { getPlanWays } from "./plan-ways";
  import { placeOf, todoMoves } from "./standing";

  let { tasks }: { tasks: PlanTask[] } = $props();

  const ways = getPlanWays();
  const place = new PlanPlace();
  setPlanPlace(place);
  let points = $state(false);
  let types = $state(false);
  $effect(() => {
    place.held = points || types;
  });

  /** The open tasks in the order they are read, and the finished ones, as last laid out: held there while the person is in the list. */
  let laid: { finished: PlanTask[]; rows: PlanTask[] } | null = null;
  const lists = $derived.by(() => {
    laid =
      place.held && laid
        ? {
            finished: inPlace(laid.finished, tasks),
            rows: inPlace(laid.rows, tasks),
          }
        : {
            finished: tasks.filter((task) => task.stands === "done"),
            rows: inOrder(
              tasks.filter((task) => task.stands !== "done"),
              placeOf
            ),
          };
    return laid;
  });
  const finished = $derived(lists.finished);
  const rows = $derived(lists.rows);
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
  const pinned = getPlanPinned();
  const leads = $derived(
    lines.lines.some((line) => line.of === on || line.from.includes(on ?? ""))
  );
  $effect(() => {
    const ports = portsOf(lines.lines);
    pinned.gutter = gutterOf(lines.lanes);
    pinned.points = leads;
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
                  lit: !leads || line.of === on || id === on,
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
    let titles: TitlePlace[] = [];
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
        const words =
          from + Number.parseFloat(getComputedStyle(title).paddingTop);
        return [{ end, id: task.id, to, waits: task.waits, words }];
      });
    };
    const take = () => {
      const next = namesAt(titles, scroller.scrollTop);
      if (next.names.join() !== out.join()) {
        out = next.names;
      }
      ({ heads } = next);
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

  /** Something of it stands under its name: what waits, who is on it, or its to-dos once it has begun, a plan's only task has them or they can be read nowhere else. */
  const listed = (task: PlanTask): boolean =>
    task.todos.length > 0 &&
    (rows.length === 1 ||
      !(task.stands === "ahead" || task.stands === "held") ||
      task.todos.some((todo) => todo.record === "note"));
  const bare = (task: PlanTask): boolean =>
    task.asks.length + task.holds.length + task.workers.length === 0 &&
    (!task.rest || foldsRest(task)) &&
    !listed(task);
  /** The keyboard's focus: a finger's tap focuses too, and left the other lines grey behind it. */
  const byKey = (event: FocusEvent): boolean =>
    event.target instanceof Element && event.target.matches(":focus-visible");
</script>

<!-- One level: the card is the surface, and nothing in it is raised. A task
     is its name, in the titles' weight and ink, with a group's space over it;
     what is in it lies under it, quieter, its marks on the names' edge. The
     only fill is the row pointed at, and the lines end on its edge. -->
<div
  class="@container/plan flex flex-col"
  onfocusin={(event) => {
    types = byKey(event);
  }}
  onfocusout={() => {
    types = false;
  }}
  onpointerenter={() => {
    points = true;
  }}
  onpointerleave={() => {
    points = false;
  }}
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
    <ul class="flex flex-col" data-slot="plan-graph" {...reflow()}>
      {#each rows as task, n (task.id)}
        <li
          class={[
            // Each with something in it is a group; those that are a name alone are one, a list.
            n > 0 &&
              !(bare(task) && bare(rows[n - 1])) &&
              "mbs-groups pointer-coarse:mbs-sections",
            "relative flex flex-col row-lines motion-safe:transition-[padding-inline-start] motion-safe:duration-(--duration-slow) motion-safe:ease-in-out",
          ]}
          data-flip
          data-status={task.stands}
          onfocusin={(event) => {
            if (byKey(event)) {
              held = task.id;
            }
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
          <PlanName
            class={[
              "relative type-label transition-opacity",
              // What needs the person, failed or moves leads; what stands still or lies ahead steps back.
              ["needs", "failed", "moving"].includes(task.stands)
                ? "text-tx"
                : "text-tx-2",
              // Its name stands under the card's title: what is left of it here would say it twice.
              out.includes(task.id) && "opacity-0",
            ]}
            piece={task}
          >
            {#snippet end()}
              <PlanTaskMark {task} />
            {/snippet}
            {#snippet after()}
              <!-- Where its lines meet it: its name's first line. -->
              <span
                aria-hidden="true"
                class="absolute start-items h-lh w-px"
                data-line-at={task.id}
              ></span>
              {#if listed(task) && counted}
                <PlanProgress {task} />
              {/if}
              {#if task.waits.length > 0}
                <span class="sr-only" data-after
                  >{planWords.after}
                  {#each waitsOf(task) as part, at (at)}<span
                      class={part.type === "element"
                        ? "font-medium"
                        : undefined}>{unbroken(part.value)}</span
                    >{/each}</span
                >
              {/if}
            {/snippet}
          </PlanName>
          <div class="flex flex-col" data-slot="plan-on">
            {#each task.asks as ask (ask.key)}
              <PlanAsk {ask} onopenask={ways.ask} />
            {/each}
            {#each task.workers as worker (worker.id)}
              <PlanSession step={task.name} still={todoMoves(task)} {worker} />
            {/each}
            {#each task.holds as hold (hold.key)}
              <PlanHold {hold} />
            {/each}
          </div>
          {#if listed(task)}
            <PlanTodos brief={rows.length > 1} {task} />
          {/if}
        </li>
      {/each}
    </ul>
    <PlanLines
      lines={lines.lines}
      {on}
      onplace={(rail) => {
        const was = pinned.rail;
        if (was.left !== rail.left || was.names !== rail.names) {
          pinned.rail = rail;
        }
      }}
      {strands}
    />
  </div>
  {#if finished.length > 0}
    <div class={["flex flex-col row-lines", rows.length > 0 && "pbs-groups"]}>
      <PlanFinished folds={rows.length > 0} tasks={finished} />
    </div>
  {/if}
</div>
