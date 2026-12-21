<script lang="ts">
  /** A decision's drawing: the count of what is wrong, at the end of the Machines heading, opening the machines card. */
  import { machineProblemWords } from "@cawco/core/words/machine-problems";
  import { barGlass } from "./bar-glass.svelte";
  import { machineProblems } from "./machine-problems.svelte";
</script>

{#if machineProblems.count > 0}
  <button
    aria-haspopup="dialog"
    class="press-tint focus-inset rounded-xs type-meta text-danger"
    data-problems-open
    onclick={(event) => barGlass.show("machines", event.currentTarget)}
    type="button"
  >
    {machineProblemWords.count(machineProblems.count)}
  </button>
{/if}
