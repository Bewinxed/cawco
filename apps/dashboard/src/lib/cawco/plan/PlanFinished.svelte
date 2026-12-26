<script lang="ts">
  /**
   * A plan's finished tasks, after what is open: by name while they are few,
   * else folded to how many, which a press names and folds again. At the
   * foot, what they unfold to pushes nothing the person waits on away.
   */
  import { bringIntoView } from "@cawco/core/bring-into-view";
  import { planWords } from "@cawco/core/words/plan";
  import { unbroken } from "@cawco/core/words/unbroken";
  import { tick } from "svelte";
  import { TaskMark } from "#lib/components/ui/agent-mark/index.js";
  import { IconChevronDown } from "#lib/icons.js";
  import { motionOk } from "#lib/platform/motion/curves.svelte.js";
  import { scrollMotion } from "#lib/platform/motion/keyed.svelte.js";
  import PlanOpens from "./PlanOpens.svelte";
  import { NAMED_RUN, type PlanTask } from "./plan-line";
  import { getPlanLinked } from "./plan-linked.svelte";

  let {
    folds,
    onopentask,
    tasks,
  }: {
    /** Something is open beside them. */
    folds: boolean;
    onopentask: (step: string) => void;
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
  let first = $state<HTMLElement>();
  /** Shows them, or folds them; at the card's foot the first few come into view, so a press is seen to do something. */
  async function unfold(): Promise<void> {
    open = !open;
    await tick();
    const seen = first?.parentElement?.children[NAMED_RUN];
    if (open && seen) {
      bringIntoView(seen, { behavior: scrollMotion(motionOk.current) });
    }
  }
</script>

{#snippet mark()}
  <span
    class="absolute -start-4 row-tap-mark grid h-lh w-icon-16 flex-none place-items-center"
  >
    <TaskMark state="done" />
    <span class="sr-only">{planWords.state.done}</span>
  </span>
{/snippet}

{#if many}
  <button
    aria-expanded={open}
    class="group/row focus-inset relative flex items-start rounded-sm px-items row-tap text-start type-body text-tx-2"
    bind:this={first}
    data-flip
    onclick={unfold}
    type="button"
  >
    <span
      class="absolute -start-4 row-tap-mark grid h-lh w-icon-16 flex-none place-items-center"
    >
      <IconChevronDown
        aria-hidden="true"
        class={["size-icon-16", open && "rotate-180"]}
      />
    </span>
    <span class="can-hover:group-hover/row:text-tx num"
      >{planWords.finished(tasks.length)}</span
    >
  </button>
{/if}
{#if open || !many}
  {#each tasks as task (task.id)}
    <button
      class="group/row focus-inset relative flex items-start gap-items rounded-sm px-items row-tap text-start type-body text-tx-2"
      data-flip
      data-plan-row={task.id}
      onclick={() => onopentask(task.id)}
      type="button"
    >
      {@render mark()}
      <span
        class={[
          "min-w-0 wrap-anywhere underline-offset-3 can-hover:group-hover/row:text-tx can-hover:group-hover/row:underline",
          task.id === linked.step && "text-tx underline",
        ]}>{unbroken(task.name)}</span
      >
      <PlanOpens linked={task.id === linked.step} />
    </button>
  {/each}
{/if}
