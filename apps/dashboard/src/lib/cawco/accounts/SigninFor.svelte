<script lang="ts">
  /**
   * What a sign-in on a machine is for, under the machine's name: each
   * harness's mark, its name in the mark's tooltip. A ChatGPT account's rows
   * say it, where a machine holds two of its sign-ins (AccountMachines,
   * AccountSetup). The second of them has no machine's name to lead it, so
   * it leads with its harness's.
   */
  import { type HarnessKind, harnessName } from "@cawco/core/harness/kinds";
  import Tip from "#lib/components/ui/tooltip/tip.svelte";
  import HarnessLogo from "../HarnessLogo.svelte";

  let {
    harnesses,
    leads = false,
  }: {
    harnesses: HarnessKind[];
    /** It leads its row, the machine named in the row above: what the row is about is written, not only drawn. */
    leads?: boolean;
  } = $props();
</script>

<!-- One line of the fact size tall, the marks on its middle. A mark alone is
     named by its label; its tooltip says the same, so it describes nothing. -->
<span
  data-slot="for"
  class="mark-line inline-flex h-lh flex-none items-center gap-inside type-meta text-tx-2"
>
  {#each harnesses as harness (harness)}
    {#if leads}
      <HarnessLogo data-box {harness} />
      <span>{harnessName(harness)}</span>
    {:else}
      <Tip label={harnessName(harness)} tap>
        {#snippet children(tip)}
          <span
            {...tip}
            aria-describedby={undefined}
            data-box
            aria-label={harnessName(harness)}
            class="inline-flex"
            role="img"><HarnessLogo {harness} /></span
          >
        {/snippet}
      </Tip>
    {/if}
  {/each}
</span>
