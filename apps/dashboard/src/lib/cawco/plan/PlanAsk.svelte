<script lang="ts">
  import { unbroken } from "@cawco/core/words/unbroken";
  /** The question a task waits on the person for, as the way to where it is answered: raised as a session is, in the needs ink. */
  import { IconChevronRight } from "#lib/icons.js";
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
  class="control press-tint focus-inset flex w-full items-start gap-items rounded-sm row-raised row-tap text-start type-body text-needs"
  data-slot="plan-ask"
  onclick={() => onopenask(ask)}
  type="button"
>
  <span class="flex min-w-0 flex-auto flex-col wrap-anywhere">
    {#if task}
      <span class="text-tx-2">{unbroken(task)}</span>
    {/if}
    <span>{unbroken(ask.words)}</span>
  </span>
  <span class="grid h-lh flex-none place-items-center">
    <IconChevronRight aria-hidden="true" class="size-icon-16 text-tx-2" />
  </span>
</button>
