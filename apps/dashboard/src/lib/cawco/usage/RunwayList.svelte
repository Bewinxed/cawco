<script lang="ts">
  /**
   * The sidebar meter opened (Runway): who new sessions start on over the
   * next five hours, each Claude account over its own lane in the order
   * they take it, then each other plan with what it has left: the forecast
   * says nothing of a plan's hours, so it has no lane. Where Claude has no
   * limits to show, why, with the sign-in that fixes it; then each provider
   * whose reading failed, and why.
   */
  import type { CarrySpan } from "@cawco/core/accounts";
  import { usageMeterWords } from "@cawco/core/words/usage-meter";
  import { DotLanes } from "#lib/components/ui/dot-chart/index.js";
  import RunwayOthers from "./RunwayOthers.svelte";
  import {
    type AccountFact,
    laneOf,
    type RunwayAccount,
    turnFact,
  } from "./runway";

  let {
    accounts,
    spans,
    now,
  }: {
    accounts: RunwayAccount[];
    /** Who carries new sessions, by the hub's forecast. */
    spans: CarrySpan[];
    now: number;
  } = $props();
</script>

{#snippet line(name: string, fact: AccountFact)}
  <span class="min-w-0 self-baseline type-label wrap-anywhere">{name}</span>
  <span
    class="num self-baseline text-end type-meta whitespace-nowrap text-tx data-out:text-danger"
    data-out={fact.out || undefined}>{fact.text}</span
  >
{/snippet}

<div class="flex flex-col gap-groups">
  {#if accounts.length > 0}
    <section class="flex flex-col gap-items">
      <h3 class="type-meta text-tx-2">{usageMeterWords.turns}</h3>
      <ul
        class="rows-grid gap-x-items gap-y-items"
        style:--row-cols="minmax(0, 1fr) auto"
      >
        {#each accounts as one (one.ring.id)}
          <li class="row-cells gap-y-inside" data-account={one.ring.id}>
            {@render line(one.name, turnFact(one, spans, now))}
            <span class="col-span-2"
              ><DotLanes
                lanes={[
                  {
                    id: one.ring.id,
                    color: one.ring.color,
                    stretches: laneOf(one, spans, now),
                  },
                ]}
                rows={2}
              /></span
            >
          </li>
        {/each}
      </ul>
      <p class="flex justify-between type-meta text-tx-2">
        <span>{usageMeterWords.now}</span>
        <span>{usageMeterWords.horizon}</span>
      </p>
    </section>
  {/if}
  <RunwayOthers {now} />
</div>
