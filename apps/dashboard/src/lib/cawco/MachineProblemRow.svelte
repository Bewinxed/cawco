<script lang="ts">
  /**
   * One problem of the machines' (MachineProblems): what is wrong beside its
   * one action, where it is beside Show details. A retry that fails says why
   * under it, and stays until the next.
   */
  import { machineProblemWords } from "@cawco/core/words/machine-problems";
  import { mcpWords } from "@cawco/core/words/mcp";
  import { shellWords } from "@cawco/core/words/shell";
  import { workspaceNeedsWords } from "@cawco/core/words/workspace-needs";
  import { Button } from "#lib/components/ui/button/index.js";
  import CopyButton from "#lib/components/ui/copy-button/copy-button.svelte";
  import { Facts } from "#lib/components/ui/facts/index.js";
  import { failureWords } from "#lib/platform/hub-read.js";
  import { unfold } from "#lib/platform/motion/fold.svelte.js";
  import type { MachineProblem } from "./machine-problems.svelte";

  let { problem }: { problem: MachineProblem } = $props();

  const detailsId = $props.id();
  let shown = $state(false);
  let retrying = $state(false);
  let refused = $state<string | null>(null);

  async function retry(run: () => Promise<void>): Promise<void> {
    retrying = true;
    refused = null;
    try {
      await run();
    } catch (error) {
      refused = failureWords(error);
    } finally {
      retrying = false;
    }
  }
</script>

{#snippet disclosure()}
  <Button
    aria-controls={detailsId}
    aria-expanded={shown}
    aria-label="{shown
      ? shellWords.hideDetails
      : shellWords.showDetails}: {problem.title}"
    expanded="unfilled"
    label={shown ? shellWords.hideDetails : shellWords.showDetails}
    margin="hang-end"
    onclick={() => {
      shown = !shown;
    }}
    size="xs"
    tone="muted"
    variant="ghost"
  />
{/snippet}

<div class="flex min-w-0 flex-col gap-inside">
  <div class="flex min-w-0 items-start gap-items">
    <p class="m-0 min-w-0 flex-1 type-label text-tx wrap-anywhere">
      {problem.title}
    </p>
    {#if problem.act?.kind === "sign-in"}
      <Button
        aria-label="{mcpWords.signIn}: {problem.title}"
        href={problem.act.href}
        label={mcpWords.signIn}
        size="xs"
      />
    {:else if problem.act?.kind === "retry"}
      {@const { run } = problem.act}
      <Button
        aria-label="{machineProblemWords.retry}: {problem.title}"
        label={machineProblemWords.retry}
        onclick={() => retry(run)}
        pending={retrying}
        size="xs"
      />
    {:else if problem.act?.kind === "copy"}
      <CopyButton
        aria-label="{workspaceNeedsWords.copyCommand}: {problem.title}"
        size="xs"
        text={problem.act.text}
        variant="neutral">{machineProblemWords.copy}</CopyButton
      >
    {:else if problem.details}
      {@render disclosure()}
    {/if}
  </div>
  <div class="flex min-w-0 items-center gap-items">
    <Facts
      class="flex-1"
      facts={[
        problem.on.length === 0
          ? machineProblemWords.everyMachine
          : machineProblemWords.machines(problem.on.map((one) => one.name)),
        problem.offline > 0 && machineProblemWords.offline(problem.offline),
        problem.note,
      ]}
    />
    {#if problem.act && problem.details}
      {@render disclosure()}
    {/if}
  </div>
  {#if refused}
    <p
      class="m-0 type-meta text-danger wrap-anywhere"
      role="alert"
      transition:unfold
    >
      {refused}
    </p>
  {/if}
  {#if problem.details && shown}
    <p
      id={detailsId}
      class="m-0 type-code text-tx-2 whitespace-pre-wrap wrap-anywhere"
      transition:unfold
    >
      {problem.details}
    </p>
  {/if}
</div>
