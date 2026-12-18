<script lang="ts" module>
  import type { SessionPlan } from "@cawco/core/plan";
  import { planWords } from "@cawco/core/words/plan";
  import { stepsTree, todosTree } from "../plan";
  import { boardStore } from "../stores/board.svelte";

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
  import { commonWords } from "@cawco/core/words/common";
  /**
   * A session's plan (PRD §5.2, "Every session's plan, in a panel"): its
   * steps, the tasks and to-dos it works on, as a tree (PlanTree); and on a
   * task attempt the task's to-dos the same way, with the
   * way to the project's canvas. Live: the client's copy follows the hub's
   * snapshots and deltas (plan.ts).
   *
   * It grows out of the composer's pill as a card on its stack
   * (composer-stack.svelte.ts `StackLayer`), in front of what waits on the
   * conversation, which waits in the pill meanwhile; the tray row with its
   * ring rides on its top. The stack's card is its ground; it draws none of
   * its own. Nothing it does moves the transcript (owner: "WHY WOULD
   * ANYTHING THAT COMES OUT OF THE COMPOSER EVEN MOVE THE TRANSCRIPT"). It
   * holds nothing (DESIGN.md, The Open Page Rule): the conversation under it
   * stays live, and it goes by its Close, Esc (the stack's) or its ring.
   * Shut, it is kept built in the pill, so opening it builds nothing.
   *
   * One column under its title that scrolls, as tall as what it holds up
   * to all the room the stack has over the pill, or as tall as the person
   * sized it by its top edge (StackCard), never under its title and three
   * rows.
   */
  import { BarGlass, BarItem } from "#lib/components/ui/bar-glass/index.js";
  import { Button } from "#lib/components/ui/button/index.js";
  import HeadFade from "#lib/components/ui/scroll-edge/head-fade.svelte";
  import { IconClose } from "#lib/icons.js";
  import { frameObserver } from "#lib/platform/frame-observer.js";
  import { dur, motionOk } from "#lib/platform/motion/curves.svelte.js";
  import { scrollMotion } from "#lib/platform/motion/keyed.svelte.js";
  import { planAsked, takePlan } from "../reference-things.svelte";
  import { plansStore } from "../stores/plans.svelte";
  import {
    scrollerFloor,
    stackHold,
  } from "../transcript/composer-stack.svelte";
  import PlanTree from "./PlanTree.svelte";

  let {
    instanceId,
    onclose,
    shown = true,
  }: {
    /** The session whose plan this is. */
    instanceId: string;
    onclose: () => void;
    /** Its parts are up: the card stands whole in front. */
    shown?: boolean;
  } = $props();

  const plan = $derived(plansStore.planOf(instanceId));
  const steps = $derived(stepsTree(plan));
  const todos = $derived(todosTree(plan));
  const todosOnly = $derived(onlyTodos(plan));
  const cardTitle = $derived(planTitle(plan));
  const projectId = $derived(
    boardStore.instanceIndex.byId.get(instanceId)?.projectId ?? null
  );
  const showsTodos = $derived(todos.length > 0 && !!plan?.taskId);
  /** The steps are named once another part stands beside them. */
  const stepsHeaded = $derived(showsTodos);
  const titleId = $props.id();

  /** Shuts it, and the focus goes back to its ring on the tray row. */
  function shut(): void {
    const ring = section
      ?.closest('[data-slot="dock"]')
      ?.querySelector<HTMLElement>('[data-slot="plan-ring"]');
    onclose();
    ring?.focus();
  }

  let section = $state<HTMLElement>();
  let body = $state<HTMLElement>();

  /** The rows of the plan that always show. */
  const ROWS = 3;
  /** Its card on the composer's stack: the height the person gave it, and its least, told back. */
  const hold = stackHold();
  // Its least: its title and its first rows, measured as it or the plan changes.
  $effect(() => {
    const [held, node, parts] = [hold, section, body];
    if (!(held && node && parts)) {
      return;
    }
    const measure = () => {
      const rows = [...parts.querySelectorAll<HTMLElement>("[data-plan-row]")];
      const last = rows[Math.min(ROWS, rows.length) - 1];
      const keep = last
        ? last.getBoundingClientRect().bottom -
          parts.getBoundingClientRect().top +
          parts.scrollTop
        : parts.scrollHeight;
      held.floor = scrollerFloor(node, parts, keep);
    };
    measure();
    const sizes = frameObserver(measure);
    sizes.observe(node);
    sizes.observe(parts);
    return () => sizes.disconnect();
  });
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
    "relative flex stack-held-stack-room flex-col overflow-clip fold-flat head-fade-scope transition-fade-slide",
    !shown && "opacity-0 motion-safe:translate-y-2",
  ]}
  style:--stack-h={hold?.height}
  bind:this={section}
>
  <!-- One row with no ground (DESIGN.md, The Title Bars Follow Liquid Glass
       Rule): the card's name, then Close, a bare symbol in its glass group.
       A task attempt's id is a fact in the body, never in the bar. It
       floats over the parts, which run to the card's top beneath it and
       blur and fade under it as they scroll (HeadFade), clearing it at
       rest by the body's top padding. -->
  <HeadFade band="var(--spacing-control-lg)" tint="ground-here" />
  <header
    data-slot="plan-head"
    class="absolute inset-x-0 top-0 z-2 flex h-control-lg items-center gap-items pe-items ps-inset"
  >
    <h2 class="flex-auto min-w-0 m-0 truncate type-label text-tx" id={titleId}>
      {cardTitle}
    </h2>
    <BarGlass form="group">
      <BarItem icon={IconClose} label={commonWords.close} onclick={shut} />
    </BarGlass>
  </header>
  <!-- The parts, flat on the surface: a heading, then what it names. -->
  <div
    data-slot="body"
    bind:this={body}
    class="kit-edge-fade-block flex-auto min-h-0 overflow-y-auto overscroll-contain touch-pan-y head-fade-scroller pbs-body-top fold-room-inset px-inset flex flex-col gap-items"
    style:--more-px="0"
  >
    {#if todosOnly && plan?.taskId}
      <p data-slot="plan-task" class="m-0 min-w-0 truncate type-code text-tx-2">
        {plan.taskId}
      </p>
    {/if}
    {#if steps.length > 0}
      {#if stepsHeaded}
        <h3
          class="m-0 type-body font-medium text-tx not-first:mbs-items not-first:pbs-groups not-first:border-bs not-first:border-bs-ui"
        >
          {planWords.steps}
        </h3>
      {/if}
      <PlanTree nodes={steps} />
    {/if}

    {#if showsTodos && plan?.taskId}
      {#if !todosOnly}
        <h3
          class="m-0 type-body font-medium text-tx not-first:mbs-items not-first:pbs-groups not-first:border-bs not-first:border-bs-ui"
        >
          {planWords.todos}
          <span class="type-code text-tx-2">{plan.taskId}</span>
        </h3>
      {/if}
      <PlanTree nodes={todos} />
      {#if projectId}
        <Button
          data-more
          class="self-start"
          pad="more"
          href="/project/{encodeURIComponent(
            projectId
          )}?view=canvas&task={encodeURIComponent(plan.taskId)}"
          label={planWords.openInCanvas}
          size="sm"
          variant="link"
        />
      {/if}
    {/if}
  </div>
</section>
