<script lang="ts">
  /**
   * Home, shape "Tabs" (tsk-652): his work's categories as one segmented
   * control at the top, each with how much is in it, so every kind of thing
   * is named on the first screen however long any one is (his pin,
   * 2026-12-06: "if i have to scroll down to discover there are categories
   * of things i need to look at, the layout has failed"). Needs you is open
   * first and is the loud one: its first things as raised cells, each the
   * room its decision needs and decided in its cell (NeedDecide), the rest
   * one press away (Show more). Moving and Came back open in its place,
   * a line a piece of work.
   */
  import { Button } from "#lib/components/ui/button/index.js";
  import { LiveDot } from "#lib/components/ui/live-dot/index.js";
  import { RowList } from "#lib/components/ui/row/index.js";
  import * as Tabs from "#lib/components/ui/tabs/index.js";
  import { IconPlus } from "#lib/icons.js";
  import { fitCells } from "./fit-cells";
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

  /** The category open: what needs him, until he picks another. */
  let tab = $state<"needs" | "moving" | "back">("needs");
  /** He opened every thing waiting, past what the first screen holds. */
  let allNeeds = $state(false);

  const moving = $derived(fleet.work.filter((one) => one.state !== "done"));
  const back = $derived(fleet.work.filter((one) => one.state === "done"));
  /** How many needs stand past the first screen's room (fit-cells). */
  let needsPast = $state(0);

  const hrefOf = (need: ShapeNeed): string =>
    need.sessionId ? `/session/${need.sessionId}` : "/project/p-cockpit";
</script>

<section
  aria-label="Home"
  class={[
    "flex min-w-0 flex-auto flex-col bg-(--ground)",
    allNeeds ? "min-h-full" : "h-full",
    wide ? "px-space-6 pt-page-top pb-space-6" : "px-space-4 pt-space-4",
  ]}
  data-shape="tabs"
>
  <div
    class="flex min-h-0 w-full max-w-desk flex-auto flex-col gap-space-4 pb-space-4"
  >
    <Tabs.Root bind:value={tab}>
      <Tabs.List aria-label="Your work" fill={!wide}>
        <Tabs.Trigger value="needs">
          {#if fleet.needs.length > 0}
            <LiveDot status="needs" />
          {/if}
          <span>Needs you</span>
          {#if fleet.needs.length > 0}
            <span class="num">{fleet.needs.length}</span>
          {/if}
        </Tabs.Trigger>
        <Tabs.Trigger value="moving">
          <span>Moving</span>
          {#if moving.length > 0}
            <span class="num">{moving.length}</span>
          {/if}
        </Tabs.Trigger>
        <Tabs.Trigger value="back">
          <span>Came back</span>
          {#if back.length > 0}
            <span class="num">{back.length}</span>
          {/if}
        </Tabs.Trigger>
      </Tabs.List>
    </Tabs.Root>

    <div
      class="flex min-h-0 min-w-0 flex-auto flex-col gap-space-3"
      role="tabpanel"
    >
      {#if tab === "needs"}
        {#if fleet.needs.length === 0}
          <p class="m-0 type-title text-tx">Nothing needs you</p>
        {:else}
          <div
            class={[
              "@container relative min-h-0 gap-x-space-3 data-packed:[&>*]:absolute data-packed:[&>*]:start-0 data-packed:[&>*]:top-0 data-packed:[&>*]:w-(--pack-lane)",
              allNeeds
                ? "h-(--pack-height)"
                : "flex-auto overflow-clip [&>[data-past]]:invisible",
            ]}
            data-slot="bento"
            style:--pack-cell="var(--spacing-board-column)"
            {@attach fitCells(
              (count) => {
                needsPast = count;
              },
              () => allNeeds
            )}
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
                  <p class="m-0 line-clamp-2 type-body text-tx text-pretty">
                    {need.want}
                  </p>
                {/if}
                <NeedDecide
                  href={hrefOf(need)}
                  {need}
                  onsettled={(verdict) => onanswer(need.key, verdict)}
                />
              </WorkCard>
            {/each}
          </div>
          {#if needsPast > 0 && !allNeeds}
            <div class="flex">
              <Button
                onclick={() => {
                  allNeeds = true;
                }}
                size="sm"
                variant="ghost"
              >
                Show {needsPast} more
              </Button>
            </div>
          {/if}
        {/if}
      {:else}
        <RowList>
          {#each tab === "moving" ? moving : back as one (one.id)}
            <HomeRow
              age={one.state === "done" ? one.age : ""}
              doing={one.said}
              held={one.state === "held"}
              href="/session/{one.id}"
              state={one.state}
              title={one.asked}
              where={[one.detail, ...one.outcome].join(" · ")}
            />
          {/each}
        </RowList>
      {/if}
    </div>
  </div>

  {#if !wide}
    <div
      data-slot="dock"
      class="sticky bottom-0 mt-auto -mx-space-4 bg-(image:--dock-fade) px-space-4 pt-space-3 pb-(--dock-foot)"
      data-safe-bottom
      style:--dock-fade={"linear-gradient(transparent, var(--ground) var(--spacing-space-4))"}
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
