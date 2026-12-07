<script lang="ts">
  /**
   * A finished task in review on Home, under its card's headline (what it
   * asks him to check) and what came of it: its change itself at a glance
   * (ChangeGlimpse: the file it changed most, its first changed lines,
   * opening the full diff), then Send back and Approve at opposite ends
   * (ui/act-row ActRow), each naming the stage it moves the task to.
   */
  import { ActRow } from "#lib/components/ui/act-row/index.js";
  import { Button } from "#lib/components/ui/button/index.js";
  import { IconReset, IconTick } from "#lib/icons.js";
  import ChangeGlimpse from "./ChangeGlimpse.svelte";
  import type { ShapeNeed, ShapeVerdict } from "./home-shape";

  let {
    need,
    onsettled,
  }: {
    need: Extract<ShapeNeed, { kind: "review" }>;
    onsettled: (verdict: ShapeVerdict) => void;
  } = $props();

  const first = $derived(need.changes[0]);
</script>

{#if first}
  <ChangeGlimpse change={first} />
{/if}
<ActRow>
  {#snippet back()}
    <Button
      aria-label="Send back to {need.review.backTo}: {need.want}"
      icon={IconReset}
      label="Send back"
      onclick={() => onsettled("send-back")}
      size="sm"
      title="Back to {need.review.backTo}"
      variant="neutral"
    />
  {/snippet}
  {#snippet on()}
    <Button
      aria-label="Approve, on to {need.review.approveTo}: {need.want}"
      icon={IconTick}
      label="Approve"
      onclick={() => onsettled("approve")}
      size="sm"
      title="On to {need.review.approveTo}"
      variant="neutral"
    />
  {/snippet}
</ActRow>
