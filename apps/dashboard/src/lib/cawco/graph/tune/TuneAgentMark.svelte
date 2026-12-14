<script lang="ts">
  /**
   * The agent's mark on a value whose edit goes to the agent (the `mark`
   * look, tune-offers.ts), beside the value's name: the agent's ghost
   * before the press, then its run as the live marks play it (sending,
   * working, done, failed). Its words are its tip.
   */
  import LiveDot from "#lib/components/ui/live-dot/live-dot.svelte";
  import Tip from "#lib/components/ui/tooltip/tip.svelte";
  import { IconAgent } from "#lib/icons.js";
  import { AGENT_GLYPH, agentSaid, type TuneAgentRun } from "./tune-offers";

  let { run }: { run: TuneAgentRun | null } = $props();

  const said = $derived(agentSaid(run));
</script>

<Tip label={said}>
  {#snippet children(tip)}
    <span
      {...tip}
      aria-label={said}
      class="flex size-icon-16 flex-none items-center justify-center text-tx-2"
      data-slot="tune-agent-mark"
      role="img"
    >
      {#if run}
        <LiveDot status={AGENT_GLYPH[run.kind]} />
      {:else}
        <IconAgent class="size-icon-16" />
      {/if}
    </span>
  {/snippet}
</Tip>
