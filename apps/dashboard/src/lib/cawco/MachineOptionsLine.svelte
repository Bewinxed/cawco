<script lang="ts">
  /** A decision's drawing: what is wrong across the machines, one line over the usage meter, opening the machines card. */
  import { IconChevronRight, IconStatusAlert } from "#lib/icons.js";
  import { barGlass } from "./bar-glass.svelte";
  import { machineProblems } from "./machine-problems.svelte";
</script>

{#if machineProblems.count > 0}
  <button
    aria-haspopup="dialog"
    class="mark-line row-inset press-tint focus-inset flex h-runway-row items-center gap-inside rounded-sm text-start type-meta text-danger"
    data-problems-open
    onclick={(event) => barGlass.show("machines", event.currentTarget)}
    type="button"
  >
    <IconStatusAlert class="mark-room" />
    <span class="flex-1"
      >{machineProblems.count === 1
        ? "1 machine problem"
        : `${machineProblems.count} machine problems`}</span
    >
    <IconChevronRight aria-hidden="true" class="size-icon-16" />
  </button>
{/if}
