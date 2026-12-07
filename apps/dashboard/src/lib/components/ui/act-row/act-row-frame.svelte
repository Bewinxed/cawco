<script lang="ts">
  /**
   * The kit's ActRow in a frame of its own (its states file's): an ask's
   * acts across a card's width, the back act at the start and the on act at
   * the end, or the on act alone at the end.
   */
  import { Button } from "#lib/components/ui/button/index.js";
  import { IconClose, IconSend, IconTick } from "#lib/icons.js";
  import ActRow from "./act-row.svelte";

  let {
    acts = "both",
  }: {
    /** Which acts stand: a back act and an on act, or the on act alone. */
    acts?: "both" | "on";
  } = $props();
</script>

<div class="w-ask-card max-w-full">
  {#if acts === "both"}
    <ActRow>
      {#snippet back()}
        <Button icon={IconClose} label="Deny" size="sm" variant="neutral" />
      {/snippet}
      {#snippet on()}
        <Button icon={IconTick} label="Approve" size="sm" variant="neutral" />
      {/snippet}
    </ActRow>
  {:else}
    <ActRow>
      {#snippet on()}
        <Button icon={IconSend} label="Send" size="sm" variant="neutral" />
      {/snippet}
    </ActRow>
  {/if}
</div>
