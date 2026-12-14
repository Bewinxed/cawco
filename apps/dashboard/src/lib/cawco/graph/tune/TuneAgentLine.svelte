<script lang="ts">
  /**
   * One line under a value whose edit goes to the agent (tune-offers.ts):
   * before the press, who makes the change (the `named` look); after it,
   * the agent's run, its live mark and its words, and Ask again where the
   * page read the element at another value. `name` leads it where the line
   * stands apart from its control (a handle's value, under the face).
   */
  import { tuneFaceWords } from "@cawco/core/words/tune";
  import { Button } from "#lib/components/ui/button/index.js";
  import LiveDot from "#lib/components/ui/live-dot/live-dot.svelte";
  import { AGENT_GLYPH, agentSaid, type TuneAgentRun } from "./tune-offers";

  let {
    run,
    name = null,
    onagain,
  }: {
    /** The agent's run; null before the press, which says who makes it. */
    run: TuneAgentRun | null;
    /** The value's name, where the line stands apart from its control. */
    name?: string | null;
    onagain: () => void;
  } = $props();

  const said = $derived(agentSaid(run));
</script>

<p
  class={[
    "mark-line m-0 flex min-w-0 items-start gap-space-1 type-meta",
    run?.kind === "missed" ? "text-danger" : "text-tx-2",
  ]}
  data-slot="tune-agent-line"
  role={run ? "status" : undefined}
>
  {#if run}
    <LiveDot status={AGENT_GLYPH[run.kind]} />
  {/if}
  {#if name}
    <span class="flex-none font-medium text-tx">{name}</span>
  {/if}
  <span class="min-w-0 flex-1 text-pretty">{said}</span>
  {#if run?.kind === "missed"}
    <Button
      label={tuneFaceWords.agent.again}
      onclick={onagain}
      pad="none"
      size="xs"
      variant="link"
    />
  {/if}
</p>
