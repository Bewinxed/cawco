<script lang="ts">
  /**
   * A plan's finished tasks, after what is open: by name while they are few,
   * else folded to how many, which a press names and folds again. At the
   * foot, what they unfold to pushes nothing the person waits on away.
   */
  import { bringIntoView } from "@cawco/core/bring-into-view";
  import { planWords } from "@cawco/core/words/plan";
  import { tick } from "svelte";
  import { TaskMark } from "#lib/components/ui/agent-mark/index.js";
  import { IconChevronDown } from "#lib/icons.js";
  import { motionOk } from "#lib/platform/motion/curves.svelte.js";
  import { scrollMotion } from "#lib/platform/motion/keyed.svelte.js";
  import { reflow } from "#lib/platform/motion/rows.svelte.js";
  import PlanName from "./PlanName.svelte";
  import PlanRow from "./PlanRow.svelte";
  import { NAMED_RUN, type PlanTask } from "./plan-line";
  import { getPlanLinked } from "./plan-linked.svelte";
  import { planClock } from "./plan-place.svelte";

  let {
    folds,
    tasks,
  }: {
    /** Something is open beside them. */
    folds: boolean;
    tasks: PlanTask[];
  } = $props();

  let open = $state(false);
  const linked = getPlanLinked();
  // One a chip brought the person to is shown, and stays.
  $effect(() => {
    if (tasks.some((task) => task.id === linked.step)) {
      open = true;
    }
  });
  const many = $derived(folds && tasks.length > NAMED_RUN);
  let foot = $state<HTMLElement>();
  /** Shows them, or folds them; at the card's foot the first few come into view, so a press is seen to do something. */
  async function unfold(): Promise<void> {
    open = !open;
    await tick();
    const seen = foot?.children[NAMED_RUN];
    if (open && seen) {
      bringIntoView(seen, { behavior: scrollMotion(motionOk.current) });
    }
  }
</script>

<div
  class="isolate flex flex-col"
  bind:this={foot}
  {...reflow({ clock: planClock })}
>
  {#if many}
    <PlanRow aria-expanded={open} class="type-meta text-tx-2" onpress={unfold}>
      <span class="grid h-lh w-icon-16 flex-none place-items-center">
        <IconChevronDown
          aria-hidden="true"
          class={["size-icon-16", open && "rotate-180"]}
        />
      </span>
      <span class="num">{planWords.finished(tasks.length)}</span>
    </PlanRow>
  {/if}
  {#if open || !many}
    {#each tasks as task (task.id)}
      <PlanName class="type-meta text-tx-2" piece={task}>
        {#snippet before()}
          <span class="grid h-lh w-icon-16 flex-none place-items-center">
            <!-- Under "4 finished" each is, and says so no more. -->
            {#if !many}
              <TaskMark state="done" />
            {/if}
          </span>
          <span class="sr-only">{planWords.state.done}</span>
        {/snippet}
      </PlanName>
    {/each}
  {/if}
</div>
