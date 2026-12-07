<script lang="ts">
  /**
   * Home on a desk (tsk-652, the owner's pick of 2026-12-06: Board on a
   * big screen, Tabs on a phone): every kind of his work on the first
   * screen, each with how much is in it, so nothing waits below the fold
   * to be discovered (his pin, 2026-12-06: "if i have to scroll down to
   * discover there are categories of things i need to look at, the layout
   * has failed"). What needs him leads and is the loud one: every thing
   * waiting as its card, each its own anatomy and the room it needs
   * (NeedGrid). What is moving and what came back stand at the grid's top
   * end, a row a piece of work, a quiet cell of the same grid, so the cards
   * take the room under it; the heads of what needs him and of what is
   * moving share the grid's first row, each over its own columns. A category
   * shows what the first screen holds and keeps the rest one press away on
   * its head's line (Show more), never below the fold.
   */
  import type { ParkedDirection, ParkedPick } from "@cawco/core/parked";
  import type { Snippet } from "svelte";
  import { Elevated } from "#lib/components/ui/elevated/index.js";
  import { RowList } from "#lib/components/ui/row/index.js";
  import { IconFolder } from "#lib/icons.js";
  import { markColour } from "../../mark";
  import CategoryHead from "./CategoryHead.svelte";
  import HomeRow from "./HomeRow.svelte";
  import {
    projectHref,
    type ShapeFleet,
    type ShapeProject,
    type ShapeVerdict,
    type ShapeWork,
  } from "./home-shape";
  import NeedGrid from "./NeedGrid.svelte";

  let {
    fleet,
    drawing,
    onanswer,
  }: {
    fleet: ShapeFleet;
    drawing: Snippet<[ParkedPick, ParkedDirection]>;
    onanswer: (key: string, verdict: ShapeVerdict) => void;
  } = $props();

  /** Everything is laid out, every need and every row (the owner, 2026-12-07: "why do we have to show x more ? everything should be there"). */
  const moving = $derived(fleet.work.filter((one) => one.state !== "done"));
  const back = $derived(fleet.work.filter((one) => one.state === "done"));

  /** Work by project, each group where its first piece stands. */
  function groupsOf(
    works: ShapeWork[]
  ): { project: ShapeProject; works: ShapeWork[] }[] {
    const byProject = new Map<
      string,
      { project: ShapeProject; works: ShapeWork[] }
    >();
    for (const one of works) {
      const group = byProject.get(one.project.id);
      if (group) {
        group.works.push(one);
      } else {
        byProject.set(one.project.id, { project: one.project, works: [one] });
      }
    }
    return [...byProject.values()];
  }
</script>

<!-- Moving and Came back by project, as Needs you is (his pin 23 on Home:
     "these should have grouping as well"): the project's mark and name over
     its rows, the rows no longer saying it. -->
{#snippet rows(works: ShapeWork[], key: string)}
  <div class="flex min-w-0 flex-col gap-space-4">
  {#each groupsOf(works) as group (group.project.id)}
    <Elevated
      aria-labelledby="{key}-{group.project.id}"
      as="section"
      class="flex min-w-0 flex-col gap-space-3 desk:px-space-2"
      look="panel"
    >
      <CategoryHead
        count={group.works.length}
        href={projectHref(group.project)}
        id="{key}-{group.project.id}"
        label={group.project.name}
      >
        {#snippet mark()}
          <IconFolder
            aria-hidden="true"
            class="size-icon-md"
            style="color: {markColour(group.project.hue)}"
          />
        {/snippet}
      </CategoryHead>
      <!-- The project's rows on a raised panel, as its needs stand on cards
           (his pin 24: "the content should be on a card too"). -->
      <Elevated look="panel">
      <RowList>
        {#each group.works as one (one.id)}
          <HomeRow
            age={one.age}
            brief
            doing={one.said}
            held={one.state === "held"}
            href="/session/{one.id}"
            state={one.state}
            title={one.asked}
            facts={one.outcome}
          />
        {/each}
      </RowList>
      </Elevated>
    </Elevated>
  {/each}
  </div>
{/snippet}

<!-- The page is the screen's height while a category is shut, so what needs
     him fills the room left and the rest stand past its foot; opened, it
     runs on and the shell's page scrolls. It takes no foot pad: each
     card's own (NeedCard) stands its last card clear of the screen's foot. -->
<section
  aria-label="Home"
  class={[
    "flex min-w-0 flex-auto flex-col gap-space-3 bg-(--ground) px-space-6 pt-space-6",
    "min-h-full",
  ]}
  data-shape="board"
>
  <NeedGrid
    {drawing}
    needs={fleet.needs}
    {onanswer}
    open
  >
    {#snippet head()}
      <CategoryHead
        count={fleet.needs.length}
        id="board-needs"
        label={fleet.needs.length > 0 ? "Needs you" : "Nothing needs you"}
        loud
      >
      </CategoryHead>
    {/snippet}
    {#snippet asideHead()}
      <CategoryHead count={moving.length} id="board-moving" label="Moving">
      </CategoryHead>
    {/snippet}
    {#snippet aside()}
      <div class="flex min-w-0 flex-col gap-space-6">
        <section aria-labelledby="board-moving">
          {@render rows(moving, "moving")}
        </section>
        <section aria-labelledby="board-back" class="flex flex-col gap-space-3">
          <CategoryHead count={back.length} id="board-back" label="Came back">
          </CategoryHead>
          {@render rows(back, "back")}
        </section>
      </div>
    {/snippet}
  </NeedGrid>
</section>
