<script lang="ts">
  /**
   * The sidebar meter's opened list under Claude's accounts: where Claude has
   * no limits to show, why, with the sign-in that fixes it; each other plan
   * with what it has left; then each provider whose reading failed, and why.
   */
  import { usageMeterWords } from "@cawco/core/words/usage-meter";
  import { Button } from "#lib/components/ui/button/index.js";
  import { IconKey } from "#lib/icons.js";
  import { limits } from "./limits.svelte";
  import { leftFact } from "./runway";

  let { now }: { now: number } = $props();
</script>

{#if limits.gap}
  <div class="flex flex-col items-start gap-items">
    <p class="type-body">{limits.gap.reason}</p>
    {#if limits.gap.signIn}
      <Button
        href="/config/accounts"
        icon={IconKey}
        label={usageMeterWords.signIn}
        size="sm"
        variant="neutral"
      />
    {/if}
  </div>
{/if}
{#if limits.plans.length > 0}
  <ul
    class="rows-grid gap-x-items gap-y-items"
    style:--row-cols="minmax(0, 1fr) auto"
  >
    {#each limits.plans as plan (plan.ring.id)}
      {@const fact = leftFact(plan.ring, now)}
      <li class="row-cells" data-account={plan.ring.id}>
        <span class="min-w-0 self-baseline type-label wrap-anywhere"
          >{plan.name}</span
        >
        <span
          class="num self-baseline text-end type-meta whitespace-nowrap text-tx data-out:text-danger"
          data-out={fact.out || undefined}>{fact.text}</span
        >
      </li>
    {/each}
  </ul>
{/if}
{#each limits.notes.filter((note) => note.failed) as note (note.id)}
  <p class="type-meta text-tx-2">{note.text}</p>
{/each}
