<script lang="ts">
  import { bringIntoView } from "@cawco/core/bring-into-view";
  import { detach } from "@cawco/core/detach";
  import { stepRecord } from "@cawco/core/plan";
  import { commonWords } from "@cawco/core/words/common";
  import { planWords } from "@cawco/core/words/plan";
  import { tick } from "svelte";
  /**
   * A session's plan (PRD §5.2, "Every session's plan, in a panel"): its
   * steps as the tasks they are, each with who is on it, what it waits on
   * and what it asks (PlanGraph), and on a task attempt the task's own
   * to-dos with them. Live: the client's copy follows the hub's snapshots
   * and deltas (plan.ts), and what is known of each step its own store
   * (plan-read.svelte.ts).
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
   * to all the room the stack has over the pill, folded there under its last
   * whole row (stack-floors.ts `foldOf`), or as tall as the person
   * sized it by its top edge (StackCard), never under its title and three
   * rows.
   */
  import { BarGlass, BarItem } from "#lib/components/ui/bar-glass/index.js";
  import HeadFade from "#lib/components/ui/scroll-edge/head-fade.svelte";
  import { IconClose } from "#lib/icons.js";
  import { motionOk } from "#lib/platform/motion/curves.svelte.js";
  import { scrollMotion } from "#lib/platform/motion/keyed.svelte.js";
  import { track } from "#lib/platform/track.js";
  import { untilNextAct } from "#lib/platform/until-next-act.js";
  import { goto } from "$app/navigation";
  import { taskHref } from "../links";
  import RowFault from "../RowFault.svelte";
  import { openArtifactIn } from "../reference-open.svelte";
  import { planAsked, takePlan } from "../reference-things.svelte";
  import { standBeside } from "../tasks/beside.svelte";
  import { besideHere } from "../tasks/beside-here";
  import { keepScroller, stackHold } from "../transcript/composer-stack.svelte";
  import type { WaitingRow } from "../waiting/rows";
  import PlanGraph from "./PlanGraph.svelte";
  import PlanPins from "./PlanPins.svelte";
  import { PlanLinked, setPlanLinked } from "./plan-linked.svelte";
  import {
    PIN_FADE,
    PIN_ROW,
    PIN_TOP,
    PlanPinned,
    setPlanPinned,
  } from "./plan-pins.svelte";
  import type { PlanRead } from "./plan-read.svelte";
  import { scrollsBack } from "./plan-scroll";
  import { setPlanWays } from "./plan-ways";

  let {
    instanceId,
    onclose,
    onopenask,
    read,
    shown = true,
  }: {
    /** The session whose plan this is. */
    instanceId: string;
    onclose: () => void;
    /** A question on a step pressed: where the list of what waits sends it. */
    onopenask: (row: WaitingRow) => void;
    /** The plan and what is known of its steps. */
    read: PlanRead;
    /** Its parts are up: the card stands whole in front. */
    shown?: boolean;
  } = $props();

  const tasks = $derived(read.tasks);

  const beside = besideHere();
  setPlanWays({
    artifact: (id, at) => {
      detach(openArtifactIn(instanceId, id, at), "openArtifactIn");
    },
    ask: (row) => onopenask(row),
    // Beside the conversation, at the to-do; one that stands in a project's panel has no room beside it, and its task's page opens.
    step: (step) => {
      const { projectId } = read;
      if (!projectId) {
        return;
      }
      const { task: taskId, todo } = stepRecord(step);
      const here = beside?.();
      if (here) {
        standBeside(here, { projectId, taskId, ...(todo ? { todo } : {}) });
      } else {
        detach(goto(taskHref(projectId, taskId, todo)), "open the task");
      }
    },
  });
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
  // and where it folds: anew each time it opens.
  $effect(() => {
    track(shown);
    return hold && section ? keepScroller(hold, section, "plan") : undefined;
  });
  /*
   * A plan's or a step's chip asked for this plan (reference-things.svelte.ts
   * `askPlan`; the pane opened it): once it stands open with its parts up,
   * the step is unfolded, brought into view in its column and marked until
   * the person's next act (`linked`); then the ask is taken. A to-do the card
   * doesn't list, one finished before it stood, is found at its task. Kept
   * built while shut, it leaves the ask to the pane until then, which opens
   * it on that ask.
   */
  const linked = new PlanLinked();
  setPlanLinked(linked);
  $effect(() => {
    const asked = planAsked(instanceId);
    if (!(asked && body && shown)) {
      return;
    }
    const { step } = asked;
    if (!step) {
      takePlan(instanceId);
      return;
    }
    const task = tasks.find(
      (one) => one.id === step || one.todos.some((todo) => todo.id === step)
    );
    if (!task) {
      return;
    }
    takePlan(instanceId);
    detach(bringTo([step, task.id]), "bring a plan's step into view");
  });
  /** Marks the first of `ids` that the card draws, unfolding to it, and brings it into view. */
  async function bringTo(ids: readonly string[]): Promise<void> {
    for (const step of ids) {
      linked.step = step;
      // Each unfolds what holds it, so whether it is drawn is known only then.
      await tick();
      const row = body?.querySelector(`[data-plan-row="${CSS.escape(step)}"]`);
      if (row) {
        bringIntoView(row, {
          at: "third",
          behavior: scrollMotion(motionOk.current),
        });
        return;
      }
    }
    linked.step = null;
  }
  $effect(() =>
    linked.step === null
      ? undefined
      : untilNextAct(() => {
          linked.step = null;
        })
  );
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
    stands
    tint="ground-here"
  />
  <PlanPins {pinned} />
  <header
    data-slot="plan-head"
    data-sheet-grip
    class="absolute inset-x-0 top-0 z-2 flex h-control-lg items-center gap-items pe-items ps-inset"
  >
    <h2 class="flex-auto min-w-0 m-0 truncate type-label text-tx" id={titleId}>
      {planWords.plan}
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
    {@attach scrollsBack}
    class="kit-edge-fade-block flex-auto min-h-0 overflow-x-hidden overflow-y-auto touch-pan-y head-fade-scroller-body-top fold-room-items"
    style:--more-px="0"
    style:--head-cover={pinned.pins.length > 0
      ? `${pinsFoot + PIN_ROW}px`
      : undefined}
  >
    <PlanGraph {tasks} />
    {#if read.failure}
      <RowFault
        again={read.again}
        end="var(--inset)"
        indent="var(--inset)"
        reads
        reason={planWords.tasksUnread(read.failure)}
      />
    {/if}
  </div>
</section>
