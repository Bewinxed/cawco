<script lang="ts">
  /**
   * Home, shape "Now, then since you looked" (tsk-652): two parts set
   * apart. Now leads, as in every shape: everything waiting on him as a
   * grid of raised cells, each the room its decision needs, each decided in
   * its cell (NeedDecide). Under it, the rest of his work as one quiet feed,
   * newest first, one line a piece of work: what is moving says what it is
   * doing, what came back says what came of it, a failure says why. Only
   * what needs him is raised; everything else reads as a log. Machines,
   * sessions and harnesses are the small print inside a piece of work.
   *
   * On a desk Home is where he decides, so Caw's column beside it holds
   * Caw and the notices while Home is in front, not a second list of what
   * waits (the design line's CawColumn; named in the report).
   */
  import { Button } from "#lib/components/ui/button/index.js";
  import { RowList } from "#lib/components/ui/row/index.js";
  import { IconPlus } from "#lib/icons.js";
  import HomeRow from "./HomeRow.svelte";
  import {
    roomOf,
    type ShapeFleet,
    type ShapeNeed,
    type ShapeVerdict,
  } from "./home-shape";
  import NeedDecide from "./NeedDecide.svelte";
  import WorkCard from "./WorkCard.svelte";

  let {
    fleet,
    wide = false,
    onanswer,
    onstart,
  }: {
    fleet: ShapeFleet;
    /** A desk's page, beside the rail and Caw's column. */
    wide?: boolean;
    onanswer: (key: string, verdict: ShapeVerdict) => void;
    onstart: () => void;
  } = $props();

  const hrefOf = (need: ShapeNeed): string =>
    need.sessionId ? `/session/${need.sessionId}` : "/project/p-cockpit";
  const moving = $derived(
    fleet.work.filter((one) => one.state === "moving" || one.state === "held")
  );
</script>

<section
  aria-label="Home"
  class={[
    "flex min-h-full min-w-0 flex-auto flex-col bg-bg-2",
    wide ? "px-space-6 pt-page-top pb-space-8" : "px-space-4 pt-space-4",
  ]}
  data-shape="since"
>
  <div class="flex w-full max-w-desk flex-col gap-space-8 pb-space-6">
    <section aria-labelledby="since-now" class="flex flex-col gap-space-3">
      {#if fleet.needs.length > 0}
        <h2 class="m-0 type-title text-tx" id="since-now">
          {fleet.needs.length === 1
            ? "1 thing needs you"
            : `${fleet.needs.length} things need you`}
        </h2>
        <div
          class="@container grid grid-flow-row-dense auto-rows-(--spacing-space-1) grid-cols-fit-60 gap-x-space-3"
          data-slot="bento"
        >
          {#each fleet.needs as need (need.key)}
            <WorkCard
              age={need.wait}
              detail={need.detail}
              held={need.stale}
              href={hrefOf(need)}
              mark="needs"
              room={roomOf(need)}
              title={need.title}
              word="Needs you"
            >
              {#if need.review}
                <p class="m-0 type-body text-tx text-pretty">{need.want}</p>
              {/if}
              <NeedDecide
                {need}
                onsettled={(verdict) => onanswer(need.key, verdict)}
              />
            </WorkCard>
          {/each}
        </div>
      {:else}
        <h2 class="m-0 type-title text-tx" id="since-now">Nothing needs you</h2>
        <p class="m-0 type-body text-tx-2">
          {moving.length === 1
            ? "1 piece of work is moving."
            : `${moving.length} pieces of work are moving.`}
        </p>
      {/if}
    </section>

    {#if fleet.work.length > 0}
      <section aria-labelledby="since-head" class="flex flex-col gap-space-2">
        <h2 class="m-0 type-label text-tx-2" id="since-head">
          Since you looked
        </h2>
        <RowList>
          {#each fleet.work as one (one.id)}
            <HomeRow
              age={one.age}
              doing={one.said}
              held={one.state === "held"}
              href="/session/{one.id}"
              state={one.state}
              title={one.asked}
              where={[...one.outcome, one.detail].join(" · ")}
            />
          {/each}
        </RowList>
      </section>
    {/if}
  </div>

  {#if !wide}
    <div
      data-slot="dock"
      class="sticky bottom-0 mt-auto -mx-space-4 bg-(image:--dock-fade) px-space-4 pt-space-3 pb-(--dock-foot)"
      data-safe-bottom
      style:--dock-fade={"linear-gradient(transparent, var(--color-bg-2) var(--spacing-space-4))"}
      style:--dock-foot="calc(var(--spacing-space-3) + var(--safe-bottom))"
    >
      <Button
        class="w-full"
        onclick={onstart}
        size="lg"
        variant={fleet.needs.length > 0 ? "neutral" : "primary"}
      >
        <IconPlus />
        <span>Start session</span>
      </Button>
    </div>
  {/if}
</section>
