<script lang="ts">
  import { unbroken } from "@cawco/core/words/unbroken";
  /** The question a task waits on the person for, as the way to where it is answered: the one row in the needs ink, with the "!" that says whose turn it is. */
  import { TaskMark } from "#lib/components/ui/agent-mark/index.js";
  import type { WaitingRow } from "../waiting/rows";

  let {
    ask,
    onopenask,
    task,
  }: {
    ask: WaitingRow;
    onopenask: (row: WaitingRow) => void;
    /** The task it is of, named where the question stands apart from it. */
    task?: string;
  } = $props();
</script>

<button
  class="plan-row type-label text-needs"
  data-slot="plan-ask"
  onclick={() => onopenask(ask)}
  type="button"
>
  <span class="grid h-lh w-icon-16 flex-none place-items-center">
    <TaskMark holds state="needs" />
  </span>
  <span class="flex min-w-0 flex-auto flex-col wrap-anywhere">
    {#if task}
      <span class="text-tx-2">{unbroken(task)}</span>
    {/if}
    <span>{unbroken(ask.words)}</span>
  </span>
</button>
