<script lang="ts" module>
  import type { SessionPlan } from "@cawco/core/plan";
  import { planWords } from "@cawco/core/words/plan";
  import { stepsTree, todosTree } from "../plan";
  import PlanGraph from "./PlanGraph.svelte";
  import PlanLine from "./PlanLine.svelte";
  import PlanMap from "./PlanMap.svelte";
  import PlanPins from "./PlanPins.svelte";
  import {
    PIN_FADE,
    PIN_ROW,
    PIN_TOP,
    PlanPinned,
    setPlanPinned,
  } from "./plan-pins.svelte";

  /** The ways a plan's tasks are laid out, each handed the same tasks. */
  const SHAPES = {
    line: PlanLine,
    graph: PlanGraph,
    map: PlanMap,
  };

  /**
   * A task's to-dos and nothing else (an attempt that has written no
   * steps): the card is titled by them, not "Plan" over a "To-dos" head.
   */
  const onlyTodos = (plan: SessionPlan | undefined): boolean =>
    stepsTree(plan).length === 0 && todosTree(plan).length > 0;

  /** The plan's card title. */
  const planTitle = (plan: SessionPlan | undefined): string =>
    onlyTodos(plan) ? planWords.todos : planWords.plan;
</script>

<script lang="ts">
  import { bringIntoView } from "@cawco/core/bring-into-view";
  import type { TaskSummary } from "@cawco/core/task-views";
  import { commonWords } from "@cawco/core/words/common";
  /**
   * The plan's card with its tasks down one line (PlanLine): PlanPane's own
   * card on the composer's stack, title, Close, height rule, fold and
   * scroll alike, its steps drawn as tasks with who is on them. Who is on a
   * task is its live attempt's session, read with the project's tasks and
   * read again as they change; what waits on the person is the pane's own
   * list of it (`waiting`).
   */
  import { BarGlass, BarItem } from "#lib/components/ui/bar-glass/index.js";
  import HeadFade from "#lib/components/ui/scroll-edge/head-fade.svelte";
  import { IconClose } from "#lib/icons.js";
  import { dur, motionOk } from "#lib/platform/motion/curves.svelte.js";
  import { scrollMotion } from "#lib/platform/motion/keyed.svelte.js";
  import { track } from "#lib/platform/track.js";
  import { listTasks } from "../project-tasks";
  import { planAsked, takePlan } from "../reference-things.svelte";
  import { boardStore } from "../stores/board.svelte";
  import { plansStore } from "../stores/plans.svelte";
  import { tickersStore } from "../stores/tickers.svelte";
  import { keepScroller, stackHold } from "../transcript/composer-stack.svelte";
  import type { WaitingRow } from "../waiting/rows";
  import PlanTree from "./PlanTree.svelte";
  import { planTasks } from "./plan-line";

  let {
    given = {},
    instanceId,
    onclose,
    onopenask,
    onopentask,
    shape = "line",
    shown = true,
    waiting,
  }: {
    /** The session each to-do was given to, by its step's handle. */
    given?: Readonly<Record<string, string>>;
    /** The session whose plan this is. */
    instanceId: string;
    onclose: () => void;
    /** What waits on the person pressed: where the list of it sends it. */
    onopenask: (row: WaitingRow) => void;
    /** A task pressed, by its step's handle: it stands beside the conversation. */
    onopentask: (step: string) => void;
    /** How its tasks are laid out. */
    shape?: keyof typeof SHAPES;
    /** Its parts are up: the card stands whole in front. */
    shown?: boolean;
    /** What waits on the person here (waiting/session-waiting.svelte.ts). */
    waiting: WaitingRow[];
  } = $props();

  const plan = $derived(plansStore.planOf(instanceId));
  const steps = $derived(stepsTree(plan));
  const todos = $derived(todosTree(plan));
  const cardTitle = $derived(planTitle(plan));
  const projectId = $derived(
    boardStore.instanceIndex.byId.get(instanceId)?.projectId ?? null
  );
  /** The project's tasks as last read; a read that fails leaves the line with no one named on it. */
  let projectTasks = $state.raw<TaskSummary[]>([]);
  $effect(() => {
    if (!projectId) {
      return;
    }
    track(tickersStore.tasksChangedOf(projectId));
    let stands = true;
    listTasks(projectId)
      .then((read) => {
        if (stands) {
          projectTasks = read.tasks;
        }
      })
      .catch((error: unknown) => {
        console.error("[cawco] the plan's tasks could not be read:", error);
      });
    return () => {
      stands = false;
    };
  });
  const tasks = $derived(planTasks(plan, projectTasks, waiting, given));
  const titleId = $props.id();

  /** Shuts it, and the focus goes back to its ring on the tray row. */
  function shut(): void {
    const ring = section
      ?.closest('[data-slot="dock"]')
      ?.querySelector<HTMLElement>('[data-slot="plan-ring"]');
    onclose();
    ring?.focus();
  }

  /** What the tasks in view wait on, pinned under the title: the list stays out from under them as from under it. */
  const pinned = new PlanPinned();
  setPlanPinned(pinned);
  const pinsFoot = $derived(PIN_TOP + pinned.pins.length * PIN_ROW);
  const head = $derived(
    pinned.pins.length > 0 ? `${pinsFoot}px` : "var(--spacing-control-lg)"
  );

  let section = $state<HTMLElement>();
  let body = $state<HTMLElement>();

  /** Its card on the composer's stack: the height the person gave it, and its least, told back. */
  const hold = stackHold();
  // Its least, its title and its first rows (stack-floors.ts `FLOORS.plan`),
  // and where it folds.
  $effect(() =>
    hold && section ? keepScroller(hold, section, "plan") : undefined
  );
  /*
   * A plan's or a step's chip asked for this plan (reference-things.svelte.ts
   * `askPlan`; the pane opened it): once it stands open with its parts up,
   * the step is brought into view in its column and marked for a moment;
   * then the ask is taken. Kept built while shut, it leaves the ask to the
   * pane until then, which opens it on that ask.
   */
  $effect(() => {
    const asked = planAsked(instanceId);
    const drawn = steps.length;
    if (!(asked && body && shown)) {
      return;
    }
    const { step } = asked;
    if (!step) {
      takePlan(instanceId);
      return;
    }
    const row = drawn
      ? body.querySelector<HTMLElement>(`[data-plan-row="${CSS.escape(step)}"]`)
      : null;
    if (!row) {
      return;
    }
    takePlan(instanceId);
    bringIntoView(row, {
      behavior: scrollMotion(motionOk.current),
    });
    row.setAttribute("data-linked", "");
    setTimeout(
      () => row.removeAttribute("data-linked"),
      dur("--duration-base") * 4
    );
  });
</script>

<!-- Its parts come up as the stack's card rises (`shown`) and fade as it
     folds, as every card's on the stack do. -->
<section
  data-slot="plan"
  aria-labelledby={titleId}
  class={[
    "relative flex stack-held-stack-room flex-col overflow-clip rounded-t-lg fold-flat head-fade-scope transition-fade-slide",
    !shown && "opacity-0 motion-safe:translate-y-2",
  ]}
  style:--stack-h={hold?.height}
  style:--stack-floor={hold?.floorLength}
  style:--stack-fold={hold?.foldLength}
  data-floor-of="plan"
  bind:this={section}
>
  <!-- As tall as its room, which its fold is read against (stack-floors.ts `foldOf`). -->
  <div
    data-fold-room
    aria-hidden="true"
    class="pointer-events-none invisible absolute top-0 h-stack-room"
  ></div>
  <!-- One row with no ground (DESIGN.md, The Title Bars Follow Liquid Glass
       Rule): the card's name, then Close, a bare symbol in its glass group.
       A task attempt's id is a fact in the body, never in the bar. It
       floats over the parts, which run to the card's top beneath it and
       blur and fade under it as they scroll (HeadFade), clearing it at
       rest by the body's top padding. -->
  <!-- Whole under the title: the graph's lines run at the card's edge, and would pass through its first letter. -->
  <HeadFade
    band="calc({head} + {pinned.pins.length > 0
      ? `${PIN_FADE}px`
      : 'var(--spacing-fade-run)'})"
    solid={head}
    tint="ground-here"
  />
  <PlanPins {pinned} />
  <header
    data-slot="plan-head"
    data-sheet-grip
    class="absolute inset-x-0 top-0 z-2 flex h-control-lg items-center gap-items pe-items ps-inset"
  >
    <h2 class="flex-auto min-w-0 m-0 truncate type-label text-tx" id={titleId}>
      {cardTitle}
    </h2>
    <BarGlass form="group">
      <BarItem icon={IconClose} label={commonWords.close} onclick={shut} />
    </BarGlass>
  </header>
  <!-- The line: its rows run to the card's edges, each making its own padding there.
       A row the keyboard or a chip brings into view lands clear of the title and the names pinned under it, one more among them: its own task's. -->
  <div
    data-slot="body"
    bind:this={body}
    data-floor="scroller"
    class="kit-edge-fade-block flex-auto min-h-0 overflow-y-auto touch-pan-y head-fade-scroller pbs-body-top scroll-head-cover fold-room-items"
    style:--more-px="0"
    style:--head-cover={pinned.pins.length > 0
      ? `${pinsFoot + PIN_ROW}px`
      : "var(--spacing-body-top)"}
  >
    {#if steps.length > 0}
      {const Shape = $derived(SHAPES[shape])}
      <Shape {onopenask} {onopentask} {tasks} />
    {:else}
      <div class="px-inset"><PlanTree nodes={todos} /></div>
    {/if}
  </div>
</section>
