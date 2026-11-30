<script lang="ts">
  /**
   * A decided page's record: its cards as they were settled (RecordCard), on
   * the page's own grid, two across on a desk and one under; the cards
   * stretch to their row, their content at its top.
   */
  import type { RecordCard as Card } from "@cawco/core/decisions";
  import type { StageKind } from "@cawco/core/views";
  import RecordCard from "../RecordCard.svelte";

  let {
    cards,
    taskOf,
    hrefOf,
    onopentask,
  }: {
    cards: Card[];
    /** A task a card made, as the board has it; undefined until the list holds it. */
    taskOf: (
      id: string
    ) => { kind: StageKind | null; title: string } | undefined;
    hrefOf: (taskId: string) => string;
    onopentask: (taskId: string) => void;
  } = $props();
</script>

<div class="grid grid-cols-1 gap-space-3 desk:grid-cols-2">
  {#each cards as each (each.id)}
    <RecordCard card={each} {hrefOf} {onopentask} {taskOf} />
  {/each}
</div>
