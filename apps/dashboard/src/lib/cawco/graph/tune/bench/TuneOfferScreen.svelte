<script lang="ts">
  /**
   * The agent offer's looks (TuneOfferGhost, TuneOfferSaid and TuneOfferButton .stories.ts, one per look): one state of the rail's
   * session row tuned (TuneOfferStage), drawn anew for each look, each
   * state and each press of Play again.
   */
  import type { TuneOfferLook } from "../tune-offers";
  import TuneOfferStage, { type OfferOpens } from "./TuneOfferStage.svelte";

  let {
    look = "mark",
    opens = "chosen",
    again = 0,
  }: {
    /** How a value whose edit goes to the agent differs from a write. */
    look?: TuneOfferLook;
    opens?: OfferOpens;
    /** Play again: the state starts over. */
    again?: number;
  } = $props();
</script>

{#key `${look}:${opens}:${again}`}
  <TuneOfferStage {look} {opens} />
{/key}
