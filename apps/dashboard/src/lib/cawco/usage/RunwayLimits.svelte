<script lang="ts">
  /**
   * The sidebar meter opened, where its row shows what each account has left:
   * when new sessions stop and come back, then each Claude account with its
   * two limits, what is left of each and when it starts again. Only an
   * account no new session starts on says so, naming the limit; then the
   * other plans (RunwayOthers).
   */
  import { usageMeterWords } from "@cawco/core/words/usage-meter";
  import { DotLane } from "#lib/components/ui/dot-chart/index.js";
  import RunwayOthers from "./RunwayOthers.svelte";
  import type { Charge } from "./runway";

  let {
    charges,
    phrase,
    back,
    now,
  }: {
    charges: Charge[];
    /** The row's own words, leading what is under them. */
    phrase: string;
    /** Which account is back after a stop, and when. */
    back: string | null;
    now: number;
  } = $props();
</script>

<div class="flex flex-col gap-groups">
  <section class="flex flex-col gap-groups">
    <div class="flex flex-col">
      <h3 class="num type-label">{phrase}</h3>
      {#if back}
        <p class="num type-meta text-tx-2">{back}</p>
      {/if}
    </div>
    <ul
      class="rows-grid gap-x-items gap-y-items"
      style:--row-cols="auto minmax(0, 1fr) auto auto"
    >
      <li aria-hidden="true" class="row-cells type-meta text-tx-2">
        <span class="col-start-3 text-end">{usageMeterWords.leftColumn}</span>
        <span class="text-end">{usageMeterWords.resetsColumn}</span>
      </li>
      {#each charges as charge (charge.id)}
        <li class="row-cells items-center" data-account={charge.id}>
          <span
            class="col-span-full flex items-baseline justify-between gap-items"
          >
            <span class="min-w-0 type-label wrap-anywhere">{charge.name}</span>
            {#if charge.blocked}
              <span class="type-meta whitespace-nowrap text-tx-2"
                >{charge.blocked}</span
              >
            {/if}
          </span>
          {#each charge.limits as limit (limit.name)}
            <span class="type-meta text-tx-2">{limit.name}</span>
            <DotLane
              rows={2}
              runs={[
                {
                  color: charge.color,
                  dim: charge.blocked !== null,
                  from: 0,
                  to: limit.left / 100,
                },
              ]}
            />
            <span class="num text-end type-meta"
              >{Math.round(limit.left)}%<span class="sr-only"
                >&nbsp;{usageMeterWords.leftColumn}</span
              ></span
            >
            <span class="num text-end type-meta text-tx-2"
              ><span class="sr-only">{usageMeterWords.resetsColumn}&nbsp;</span
              >{limit.resets ?? ""}</span
            >
          {/each}
        </li>
      {/each}
    </ul>
  </section>
  <RunwayOthers {now} />
</div>
