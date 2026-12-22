<script lang="ts">
  import type { WaitingOffer } from "@cawco/core/project-conversation";
  import { workPlaceWords as words } from "@cawco/core/words/work-place";
  import { Button } from "#lib/components/ui/button/index.js";
  /**
   * What stands under a place question's row in Needs you (NeedsCard): the
   * work that waits for the answer, then Choose a folder, which unfolds the
   * question's form in the row (project/PlaceQuestion.svelte). Where the
   * work is held by what a model read it needs, Run on <machine> anyway goes
   * past that. A copy already on its way shows its progress unfolded.
   */
  import { Unfold } from "#lib/components/ui/collapsible/index.js";
  import { failureWords } from "#lib/platform/hub-read.js";
  import PlaceQuestion from "../project/PlaceQuestion.svelte";
  import RowFault from "../RowFault.svelte";
  import { movesStore } from "../stores/moves.svelte";
  import { projectsStore, runAnyway } from "../stores/projects.svelte";
  import { machineName } from "./home-state.svelte";

  let {
    offer,
    held,
  }: {
    offer: Extract<WaitingOffer, { kind: "place" }>;
    /** The hub is not live: nothing is sent until it is. */
    held: boolean;
  } = $props();

  const project = $derived(
    projectsStore.projects.find((one) => one.id === offer.projectId)
  );
  const copying = $derived(
    movesStore.moves.some(
      (job) =>
        job.projectId === offer.projectId &&
        job.stage !== "started" &&
        job.stage !== "cancelled"
    )
  );
  let choosing = $state(false);
  const open = $derived(choosing || copying);

  let going = $state(false);
  let refused = $state<string | null>(null);
  async function anyway(machineId: string) {
    going = true;
    refused = null;
    try {
      await runAnyway(offer.projectId, machineId);
    } catch (error) {
      refused = failureWords(error);
    } finally {
      going = false;
    }
  }
</script>

<div
  class="relative col-start-2 col-end-4 row-4 mt-inside flex min-w-0 flex-col gap-items"
  data-slot="place-needs"
>
  <p class="m-0 min-w-0 type-meta wrap-anywhere text-tx-2">
    {words.waits(offer.waiting.map((one) => one.title))}
  </p>
  {#if open && project}
    <Unfold
      ><div>
        <PlaceQuestion disabled={held} fits={offer.fits} {project} />
      </div></Unfold
    >
  {/if}
  <RowFault reason={refused} />
  {#if !open}
    <div class="flex flex-wrap justify-end gap-items coarse:gap-groups">
      {#if offer.anyway}
        {const machineId = $derived(offer.anyway)}
        <Button
          disabled={held}
          label={words.anyway(machineName(machineId))}
          onclick={() => anyway(machineId)}
          pending={going}
          size="sm"
          variant="neutral"
        />
      {/if}
      <Button
        disabled={held || going || !project}
        label={words.choose}
        onclick={() => {
          choosing = true;
        }}
        size="sm"
        variant="neutral"
      />
    </div>
  {/if}
</div>
