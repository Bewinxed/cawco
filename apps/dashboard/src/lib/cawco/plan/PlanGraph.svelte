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
  import { devicePixelRatio } from "svelte/reactivity/window";
  import { frameObserver } from "#lib/platform/frame-observer.js";
  import { dur } from "#lib/platform/motion/curves.svelte.js";
  import { reflow } from "#lib/platform/motion/rows.svelte.js";
  import { track } from "#lib/platform/track.js";
  import PlanAsk from "./PlanAsk.svelte";
  import PlanFinished from "./PlanFinished.svelte";
  import PlanHold from "./PlanHold.svelte";
  import PlanLines from "./PlanLines.svelte";
  import PlanName, { foldsRest } from "./PlanName.svelte";
  import PlanProgress from "./PlanProgress.svelte";
  import PlanSession from "./PlanSession.svelte";
  import PlanStandIns from "./PlanStandIns.svelte";
  import PlanTaskMark from "./PlanTaskMark.svelte";
  import PlanTodos from "./PlanTodos.svelte";
  import { inOrder, linesOf } from "./plan-graph";
  import type { PlanTask } from "./plan-line";
  import { gutterOf, portsOf, sharesOf, strandsOf } from "./plan-lines";
  import { getPlanLinked } from "./plan-linked.svelte";
  import {
    getPlanPinned,
    namesAt,
    placesOf,
    type StandIn,
    standInsOf,
    type TitlePlace,
  } from "./plan-pins.svelte";
  import {
    inPlace,
    PlanPlace,
    planClock,
    setPlanPlace,
  } from "./plan-place.svelte";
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
  const order = $derived(rows.map((row) => row.id));
  const shares = $derived(sharesOf(order, lines.lines));
  const ratio = $derived(devicePixelRatio.current ?? 1);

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
  /** The names the browser holds there by itself, while a scroll it runs is ahead of those. */
  let standIns = $state.raw<readonly StandIn[]>([]);
  let places = $state.raw<ReadonlyMap<string, number>>(new Map());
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
        const from = top + row.offsetTop + title.offsetTop;
        const to = from + title.offsetHeight;
        const end = top + row.offsetTop + row.offsetHeight;
        const words =
          from + Number.parseFloat(getComputedStyle(title).paddingTop);
        const named =
          words +
          (title.querySelector<HTMLElement>('[data-slot="text"] > span')
            ?.offsetHeight ?? 0);
        return [{ end, id: task.id, named, to, waits: task.waits, words }];
      });
      standIns = standInsOf(
        titles.map((one) => ({
          ...one,
          end: one.end - top,
          named: one.named - top,
          to: one.to - top,
          words: one.words - top,
        }))
      );
      const row = list.querySelector("li");
      const first = row?.querySelector("[data-line-at]");
      if (row && first) {
        const { left } = list.getBoundingClientRect();
        // The gutter's own room glides to its new width (`plan-step`): the edge is read at where it goes.
        const glides =
          gutterOf(lines.lanes) -
          Number.parseFloat(getComputedStyle(row).paddingInlineStart);
        const names = first.getBoundingClientRect().left - left + glides;
        const was = pinned.rail;
        if (was.left !== left || was.names !== names) {
          pinned.rail = { left, names };
        }
      }
    };
    const take = () => {
      const next = namesAt(titles, scroller.scrollTop);
      if (next.names.join() !== out.join()) {
        out = next.names;
      }
      const now = placesOf(titles, next.names);
      if (JSON.stringify([...now]) !== JSON.stringify([...places])) {
        places = now;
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
  /**
   * A row that gives up room leaves a gap to the next one, which slides up
   * to it from where it was drawn: its lanes reach over that gap until it has
   * (PlanLines).
   */
  const spills: Attachment<HTMLElement> = (list) => {
    let was = new Map<Element, { foot: number; top: number }>();
    let over: ReturnType<typeof setTimeout> | undefined;
    const sizes = frameObserver(null, {
      inside: () => {
        const steps = [...list.querySelectorAll<HTMLElement>(":scope > li")];
        const now = new Map(
          steps.map((step) => [
            step,
            {
              foot: step.offsetTop + step.offsetHeight,
              top: step.offsetTop,
            },
          ])
        );
        const gaps = steps.flatMap((step, n) => {
          const before = was.get(step);
          const after = was.get(steps[n + 1]);
          const gap =
            before && after ? after.top - before.top - step.offsetHeight : 0;
          return gap > 0 ? [{ gap, step }] : [];
        });
        was = now;
        return () => {
          for (const { gap, step } of gaps) {
            step.style.setProperty("--spill", `${gap}px`);
          }
          if (gaps.length > 0) {
            clearTimeout(over);
            over = setTimeout(() => {
              for (const step of list.children) {
                if (step instanceof HTMLElement) {
                  step.style.removeProperty("--spill");
                }
              }
            }, dur("--duration-slow"));
          }
        };
      },
    });
    const stop = sizes.observeChildren(list);
    return () => {
      clearTimeout(over);
      stop();
      sizes.disconnect();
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
  style:--lines="{gutterOf(lines.lanes)}px"
  {...reflow({ clock: planClock })}
>
  <div class="relative" {@attach reach}>
    <ul
      class="isolate flex flex-col"
      data-slot="plan-graph"
      {@attach spills}
      {...reflow({ clock: planClock })}
    >
      {#each rows as task, n (task.id)}
        <li
          class="plan-step relative z-1 flex flex-col"
          data-apart={(n > 0 && !(bare(task) && bare(rows[n - 1]))) ||
            undefined}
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
          <PlanLines
            edge={pinned.rail.left + pinned.rail.names}
            lines={lines.lines}
            {on}
            {ratio}
            row={task.id}
            rows={order}
            shares={shares.get(task.id) ?? []}
            {strands}
          />
          <PlanName
            class={[
              "relative type-label",
              // What needs the person, failed or moves leads; what stands still or lies ahead steps back.
              ["needs", "failed", "moving"].includes(task.stands)
                ? "text-tx"
                : "text-tx-2",
              // Its name stands under the card's title: what is left of it here would say it twice. Both change in one frame, with no fade: faded, neither was there for a moment.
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
    <PlanStandIns
      nameOf={(id) => byId.get(id)?.name ?? ""}
      {places}
      {standIns}
    />
  </div>
  {#if finished.length > 0}
    <div
      class={["flex flex-col row-lines", rows.length > 0 && "pbs-groups"]}
      data-flip
    >
      <PlanFinished folds={rows.length > 0} tasks={finished} />
    </div>
  {/if}
</div>
