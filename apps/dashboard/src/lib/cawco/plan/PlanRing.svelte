<script lang="ts">
  /**
   * How far a conversation's plan has got — the progress ring and its figure
   * — as the control that opens the plan on the composer's stack
   * (PlanPane), and shuts it again. A chip on
   * the tray row (ui/chip, `variant: "tray"`), the delegate chips' own
   * recipe, so the row is one height on one line.
   */
  import { planWords } from "@cawco/core/words/plan";
  import { chipVariants } from "#lib/components/ui/chip/index.js";
  import { IconToolTodo } from "#lib/icons.js";
  import TaskRing from "../TaskRing.svelte";

  let {
    done,
    total,
    open,
    onopen,
  }: {
    done: number;
    total: number;
    /** The plan is open over the composer's row. */
    open: boolean;
    onopen: () => void;
  } = $props();
</script>

<button
  data-slot="plan-ring"
  aria-label={planWords.ringLabel(done, total)}
  aria-pressed={open}
  class={chipVariants({
    variant: "tray",
    class: "text-tx-2 aria-pressed:text-tx aria-pressed:ring-track-nest",
  })}
  data-tray-chip
  onclick={onopen}
  type="button"
>
  {#if total > 0}
    <TaskRing {done} size="md" {total} />
    <!-- Open, the card over it says the word. -->
    {#if !open}<span>{planWords.plan}</span>{/if}
    <span data-slot="num" class="num">{planWords.figure(done, total)}</span>
  {:else}
    <IconToolTodo aria-hidden="true" class="size-icon-16" />
    <span>{planWords.plan}</span>
  {/if}
</button>
