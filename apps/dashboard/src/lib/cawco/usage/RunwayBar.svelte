<script lang="ts">
  /**
   * One account's bar in the sidebar meter's row (RunwayBars), in the kit's
   * dot-matrix language (tokens/dot-matrix.css `dm-meter-bar`): its squares
   * lit from its foot in its harness's ink as far as it has left, a column
   * wider while new sessions go to it, faint while none can, its lit squares a level down while its reading is out
   * of date. While sessions
   * run on it its top lit row flickers on the thinking sparks' steps, in
   * step with every other live mark (motion/in-step), at its own phase so
   * two never flicker as one; held lit under reduced motion.
   */
  import { inStep } from "#lib/platform/motion/in-step.svelte.js";
  import type { Charge } from "./runway";

  let {
    charge,
    lit,
    phase,
  }: {
    charge: Charge;
    /** How many of its rows are lit. */
    lit: number;
    /** Where in the flicker's loop it starts, as a share of it. */
    phase: number;
  } = $props();

  const step = inStep();
  const spending = $derived(charge.running && lit > 0);
</script>

<span
  class="dm-meter-bar text-tx"
  data-carrying={charge.carrying || undefined}
  data-held={charge.blocked !== null || undefined}
  data-stale={charge.estimate !== null || undefined}
  style:--account-ink={charge.color}
  style:--dm-lit={spending ? lit - 1 : lit}
>
  {#if spending}
    <span
      class="dm-meter-use loops"
      style:--dm-phase={phase}
      style:--dm-top={lit}
      style:--loop-at={step.delay}
      {@attach step.keep}
    ></span>
  {/if}
</span>
