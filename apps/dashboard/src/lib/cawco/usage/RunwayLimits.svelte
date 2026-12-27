<script lang="ts">
  /**
   * The sidebar meter opened, where its row shows what each account has left:
   * when new sessions stop and come back, then each Claude account with its
   * two limits, what is left of each and when it starts again. The one
   * new sessions start on says so, and one none starts on, naming the
   * limit; one whose week runs out at its pace before it resets says when,
   * first; how many unused resets it has; one
   * whose reading is out of date says how old it is; then the
   * sign-in Claude needs where it has no limits to show, and each
   * provider whose reading failed. Each other plan is an account here, as
   * its bar is in the row.
   */
  import { usageMeterWords } from "@cawco/core/words/usage-meter";
  import { Button } from "#lib/components/ui/button/index.js";
  import { DotLane } from "#lib/components/ui/dot-chart/index.js";
  import { Facts } from "#lib/components/ui/facts/index.js";
  import { IconKey } from "#lib/icons.js";
  import LimitTimes from "./LimitTimes.svelte";
  import { limits } from "./limits.svelte";
  import Notices from "./Notices.svelte";
  import type { ShownNotice } from "./offers";
  import type { Charge } from "./runway";

  let {
    charges,
    phrase,
    back,
    notices,
  }: {
    charges: Charge[];
    /** What the provider says of the limits, once over them all. */
    notices: ShownNotice[];
    /** The row's own words, leading what is under them. */
    phrase: string;
    /** Which account is back after a stop, and when. */
    back: string | null;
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
    <Notices {notices} />
    {#if charges.length > 0}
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
              <span class="min-w-0 type-label wrap-anywhere">{charge.name}</span
              >
              {#if charge.blocked}
                <span class="type-meta whitespace-nowrap text-tx-2"
                  >{charge.blocked}</span
                >
              {:else if charge.carrying}
                <span class="type-meta whitespace-nowrap text-tx-2"
                  >{usageMeterWords.startsHere}</span
                >
              {/if}
            </span>
            {#if charge.runsOut || charge.resets}
              <Facts class="col-span-full" figures="tabular">
                {#if charge.runsOut}
                  <span class="text-tx">{charge.runsOut}</span>
                {/if}
                {#if charge.resets}
                  <span>{charge.resets}</span>
                {/if}
              </Facts>
            {/if}
            {#if charge.estimate}
              <span class="col-span-full type-meta text-tx-2"
                >{charge.estimate}</span
              >
            {/if}
            {#each charge.limits as limit (limit.name)}
              <span class="flex items-center gap-inside type-meta text-tx-2"
                >{limit.name}
                {#if charge.claude}
                  <LimitTimes group={limit.group} {notices} />
                {/if}</span
              >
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
                ><span class="sr-only"
                  >{usageMeterWords.resetsColumn}&nbsp;</span
                >{limit.resets ?? ""}</span
              >
            {/each}
          </li>
        {/each}
      </ul>
    {/if}
  </section>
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
  {#each limits.notes.filter((note) => note.failed) as note (note.id)}
    <p class="type-meta text-tx-2">{note.text}</p>
  {/each}
</div>
