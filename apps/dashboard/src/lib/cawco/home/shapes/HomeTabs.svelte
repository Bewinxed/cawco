<script lang="ts">
  /**
   * Home on a phone (tsk-652, the owner's pick of 2026-12-06: Board on a
   * big screen, Tabs on a phone): his work's categories as one segmented
   * control at the top, each with how much is in it, so every kind of
   * thing is named on the first screen however long any one is (his pin,
   * 2026-12-06: "if i have to scroll down to discover there are categories
   * of things i need to look at, the layout has failed"). Needs you is open
   * first and is the loud one: every thing waiting as its card, each its
   * own anatomy (NeedGrid), one under another as the page scrolls: the
   * tabs already name every category, so nothing waits behind a Show more.
   * Moving and Came back open in its place, a row a piece of work. Start
   * session stands on the screen's foot, in reach of the thumb.
   */
  import type { ParkedDirection, ParkedPick } from "@cawco/core/parked";
  import type { Snippet } from "svelte";
  import { Button } from "#lib/components/ui/button/index.js";
  import { LiveDot } from "#lib/components/ui/live-dot/index.js";
  import { RowList } from "#lib/components/ui/row/index.js";
  import * as Tabs from "#lib/components/ui/tabs/index.js";
  import { IconPlus } from "#lib/icons.js";
  import HomeRow from "./HomeRow.svelte";
  import type { ShapeFleet, ShapeVerdict } from "./home-shape";
  import NeedGrid from "./NeedGrid.svelte";

  let {
    fleet,
    drawing,
    onanswer,
    onstart,
  }: {
    fleet: ShapeFleet;
    drawing: Snippet<[ParkedPick, ParkedDirection]>;
    onanswer: (key: string, verdict: ShapeVerdict) => void;
    onstart: () => void;
  } = $props();

  /** The category open: what needs him, until he picks another. */
  let tab = $state<"needs" | "moving" | "back">("needs");

  const moving = $derived(fleet.work.filter((one) => one.state !== "done"));
  const back = $derived(fleet.work.filter((one) => one.state === "done"));
</script>

<section
  aria-label="Home"
  class="flex min-h-full min-w-0 flex-auto flex-col bg-(--ground) px-space-4 pt-space-4"
  data-shape="tabs"
>
  <div class="flex min-h-0 w-full flex-auto flex-col gap-space-4 pb-space-4">
    <Tabs.Root bind:value={tab}>
      <Tabs.List aria-label="Your work" fill>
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
          <NeedGrid {drawing} needs={fleet.needs} {onanswer} open />
        {/if}
      {:else}
        <RowList>
          {#each tab === "moving" ? moving : back as one (one.id)}
            <HomeRow
              age={one.age}
              doing={one.said}
              held={one.state === "held"}
              href="/session/{one.id}"
              state={one.state}
              title={one.asked}
              facts={one.outcome}
              project={one.project}
            />
          {/each}
        </RowList>
      {/if}
    </div>
  </div>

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
</section>
