<script lang="ts">
  /**
   * What is wrong across the machines (machine-problems.svelte.ts), over
   * their list: how many, then each once with where it is, its one action
   * and, under Show details, what was said word for word. Its words stand on
   * the list's inset and its actions end on the rows' trailing edge.
   */
  import { machineProblemWords } from "@cawco/core/words/machine-problems";
  import { reflow } from "#lib/platform/motion/rows.svelte.js";
  import MachineProblemRow from "./MachineProblemRow.svelte";
  import { machineProblems } from "./machine-problems.svelte";

  let {
    edges,
  }: {
    /** Its rows run to its surface's edges, as the machines' do (MachinesList). */
    edges: boolean;
  } = $props();

  const id = $props.id();
  const pad = $derived(edges ? "row-inset" : "w-full px-items");
</script>

{#if machineProblems.count > 0}
  <section
    aria-labelledby={id}
    class="mb-groups flex flex-col gap-inside pt-inside"
    data-machine-problems
  >
    <h3 {id} class={["my-0 type-meta text-danger", pad]}>
      {machineProblemWords.count(machineProblems.count)}
    </h3>
    <ul class="m-0 flex list-none flex-col gap-items p-0" {@attach reflow()}>
      {#each machineProblems.list as problem (problem.key)}
        <li class={pad} data-problem={problem.key}>
          <MachineProblemRow {problem} />
        </li>
      {/each}
    </ul>
  </section>
{/if}
