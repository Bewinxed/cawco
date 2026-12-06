<script lang="ts">
  /**
   * A finished task in review on Home: what came of it in one or two
   * sentences, then its change itself at a glance (ChangeGlimpse: the file
   * it changed most, its first changed lines, opening the full diff), how
   * many files it touched standing in the card's head; then Send back and
   * Approve at
   * opposite ends (NeedActs), each naming the stage it moves the task to.
   */
  import { Button } from "#lib/components/ui/button/index.js";
  import { IconReset, IconTick } from "#lib/icons.js";
  import ChangeGlimpse from "./ChangeGlimpse.svelte";
  import type { ShapeNeed, ShapeVerdict } from "./home-shape";
  import NeedActs from "./NeedActs.svelte";

  let {
    need,
    onsettled,
  }: {
    need: Extract<ShapeNeed, { kind: "review" }>;
    onsettled: (verdict: ShapeVerdict) => void;
  } = $props();

  const first = $derived(need.changes[0]);
</script>

<p class="m-0 line-clamp-2 type-body text-tx text-pretty">{need.want}</p>
{#if first}
  <ChangeGlimpse change={first} />
{/if}
<NeedActs>
  {#snippet back()}
    <Button
      aria-label="Send {need.title} back to {need.review.backTo}"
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
      aria-label="Approve {need.title}, to {need.review.approveTo}"
      icon={IconTick}
      label="Approve"
      onclick={() => onsettled("approve")}
      size="sm"
      title="On to {need.review.approveTo}"
      variant="neutral"
    />
  {/snippet}
</NeedActs>
