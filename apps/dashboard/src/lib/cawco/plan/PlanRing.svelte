<script lang="ts">
  /**
   * How far a conversation's plan has got — the progress ring and its figure
   * — as the control that opens the plan on the composer's stack
   * (PlanPane), and shuts it again. A chip on
   * the tray row (ui/chip, `variant: "tray"`), the delegate chips' own
   * recipe, so the row is one height on one line. Open, the card over it
   * says "Plan": the word is unseen here and keeps its room, so neither the
   * button nor what stands beside it moves, and the ring and the figure
   * stand together in its middle (theme.css `word-let-go`).
   */
  import { planWords } from "@cawco/core/words/plan";
  import { chipVariants } from "#lib/components/ui/chip/index.js";
  import { IconToolTodo } from "#lib/icons.js";
  import { frameSize } from "#lib/platform/frame-observer.js";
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

  /** Its word's width, in px, which it keeps while the word is let go. */
  let word = $state(0);
</script>

<button
  data-slot="plan-ring"
  aria-label={planWords.ringLabel(done, total)}
  aria-pressed={open}
  class={chipVariants({
    variant: "tray",
    class:
      "text-tx-2 aria-pressed:text-tx aria-pressed:ring-track-nest aria-pressed:word-let-go",
  })}
  style:--word="{word}px"
  data-tray-chip
  onclick={onopen}
  type="button"
>
  {#if total > 0}
    <TaskRing {done} size="md" {total} />
    <span
      data-slot="word"
      {@attach frameSize(
        (node: HTMLElement) => node.offsetWidth,
        (wide) => {
          word = wide;
        }
      )}>{planWords.plan}</span
    >
    <span data-slot="num" class="num">{planWords.figure(done, total)}</span>
  {:else}
    <IconToolTodo aria-hidden="true" class="size-icon-16" />
    <span>{planWords.plan}</span>
  {/if}
</button>
