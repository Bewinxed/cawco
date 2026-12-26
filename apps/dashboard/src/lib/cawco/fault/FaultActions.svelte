<script lang="ts">
  /**
   * The ways on under a fault's words (RegionFault, the decision card's
   * DecisionFault): one action leads, Try again, or Reload page once the
   * rebuild threw again at once, with Show details quiet under it, and the
   * error word for word under both once it is open (design/references/
   * fault-references.md, BitePal and Vocabulary).
   */
  import { regionFaultWords } from "@cawco/core/words/region-fault";
  import { untrack } from "svelte";
  import { Button, claimPrimary } from "#lib/components/ui/button/index.js";
  import { TryAgain } from "#lib/components/ui/try-again/index.js";
  import FaultDetails from "./FaultDetails.svelte";
  import ShowDetails from "./ShowDetails.svelte";

  // The lead takes the coral where the fault face is the whole of its
  // part's view (RegionFault's panel and page rooms: a pane, a side panel,
  // the page, each a surface of its own), and its outline on a decision
  // card, whose page's coral stays on Send (`outline`, decided by
  // RegionFault from its room).
  const primary = claimPrimary();

  let {
    again = false,
    details,
    open = false,
    outline = false,
    onretry,
    onreload,
  }: {
    again?: boolean;
    /** The error word for word, under Show details. */
    details: string;
    /** Show details starts open. */
    open?: boolean;
    /** The lead in an outline: where the view's coral is another action's (a decision page's Send). */
    outline?: boolean;
    onretry: () => void;
    onreload: () => void;
  } = $props();

  // `open` only says how it starts.
  let shown = $state(untrack(() => open));
  const detailsId = $props.id();
</script>

<div class="flex w-full min-w-0 flex-col items-center">
  <div class="flex flex-col items-center gap-items">
    {#if again}
      <Button
        data-lead
        label={regionFaultWords.reloadPage}
        onclick={onreload}
        primary={outline ? undefined : primary}
      />
    {:else}
      <TryAgain
        said={details}
        data-lead
        onclick={onretry}
        primary={outline ? undefined : primary}
      />
    {/if}
    <ShowDetails controls={detailsId} bind:shown />
  </div>
  {#if shown}
    <div class="mt-items w-full min-w-0">
      <FaultDetails {details} id={detailsId} />
    </div>
  {/if}
</div>
