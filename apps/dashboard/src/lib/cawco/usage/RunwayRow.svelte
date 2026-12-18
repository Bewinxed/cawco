<script lang="ts">
  /**
   * The sidebar meter's one row (Runway): a dot-matrix bar for each account
   * and plan, lit by what it has left (RunwayBars), the details on pointing.
   * With nothing to draw (no account or plan read yet, or none signed in),
   * the words that say why.
   */
  import RunwayBars from "./RunwayBars.svelte";
  import type { Charge } from "./runway";

  let {
    charges,
    phrase,
    quiet = false,
  }: {
    /** What is left on each account and plan; none, nothing to draw. */
    charges: Charge[] | null;
    /** When new sessions stop, or come back; with nothing to draw, why. */
    phrase: string;
    /** Its list stands open, with every name in it. */
    quiet?: boolean;
  } = $props();
</script>

<span class="flex min-h-row-compact w-full min-w-0 items-center gap-items">
  {#if charges}
    <RunwayBars {charges} {phrase} {quiet} />
  {:else}
    <span class="min-w-0 type-meta text-tx-2">{phrase}</span>
  {/if}
</span>
