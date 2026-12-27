<script lang="ts">
  import { changingWords } from "@cawco/core/words/changing";
  import { unbroken } from "@cawco/core/words/unbroken";
  /**
   * A question on a task, as the way to where it is answered: the one row in
   * the needs ink, with the "!" that says whose turn it is. One whose subject
   * is being worked on is not the person's yet: it is quiet, under the mark
   * the list of what waits has for it (waiting/WorkMark).
   */
  import { TaskMark } from "#lib/components/ui/agent-mark/index.js";
  import type { WaitingRow } from "../waiting/rows";
  import WorkMark from "../waiting/WorkMark.svelte";
  import PlanRow from "./PlanRow.svelte";

  let {
    ask,
    onopenask,
  }: {
    ask: WaitingRow;
    onopenask: (row: WaitingRow) => void;
  } = $props();
</script>

<PlanRow
  class={["type-label", ask.workedOn ? "text-tx-2" : "text-needs"]}
  data-slot="plan-ask"
  onpress={() => onopenask(ask)}
>
  <span class="grid h-lh w-icon-16 flex-none place-items-center">
    {#if ask.workedOn}
      <WorkMark state={ask.workedOn.state} />
    {:else}
      <TaskMark holds state="needs" />
    {/if}
  </span>
  {#if ask.workedOn}
    <span class="sr-only">{changingWords.stateOf(ask.workedOn)}</span>
  {/if}
  <span class="min-w-0 flex-auto wrap-anywhere">{unbroken(ask.words)}</span>
</PlanRow>
