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
  import { Button } from "#lib/components/ui/button/index.js";
  import { RowList } from "#lib/components/ui/row/index.js";
  import CategoryHead from "./CategoryHead.svelte";
  import HomeRow from "./HomeRow.svelte";
  import type { ShapeFleet, ShapeVerdict, ShapeWork } from "./home-shape";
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

  /** How many rows each quiet category shows before Show more. */
  const SHOWN = 3;

  /** The categories he opened past what the first screen holds. */
  let opened = $state<Set<string>>(new Set());
  const open = (category: string): void => {
    opened = new Set([...opened, category]);
  };

  const moving = $derived(fleet.work.filter((one) => one.state !== "done"));
  const back = $derived(fleet.work.filter((one) => one.state === "done"));
  const needsOpen = $derived(opened.has("needs"));
  /** How many needs stand past the first screen's room. */
  let needsPast = $state(0);
  const movingShown = $derived(
    opened.has("moving") ? moving : moving.slice(0, SHOWN)
  );
  const backShown = $derived(opened.has("back") ? back : back.slice(0, SHOWN));
</script>

<!-- What a category holds past the first screen, one press away on its
     head's line, so no category spends a row of its own on it. -->
{#snippet more(category: string, left: number)}
  {#if left > 0}
    <Button
      label="Show {left} more"
      onclick={() => open(category)}
      size="xs"
      variant="ghost"
    />
  {/if}
{/snippet}

{#snippet rows(works: ShapeWork[])}
  <RowList>
    {#each works as one (one.id)}
      <HomeRow
        age={one.age}
        brief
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
{/snippet}

<!-- The page is the screen's height while a category is shut, so what needs
     him fills the room left and the rest stand past its foot; opened, it
     runs on and the shell's page scrolls. It takes no foot pad: each
     card's own (NeedCard) stands its last card clear of the screen's foot. -->
<section
  aria-label="Home"
  class={[
    "flex min-w-0 flex-auto flex-col gap-space-3 bg-(--ground) px-space-6 pt-space-6",
    needsOpen ? "min-h-full" : "h-full",
  ]}
  data-shape="board"
>
  <NeedGrid
    {drawing}
    needs={fleet.needs}
    {onanswer}
    onpast={(count) => {
      needsPast = count;
    }}
    open={needsOpen}
  >
    {#snippet head()}
      <CategoryHead
        count={fleet.needs.length}
        id="board-needs"
        label={fleet.needs.length > 0 ? "Needs you" : "Nothing needs you"}
        loud
      >
        {#snippet end()}
          {#if !needsOpen}
            {@render more("needs", needsPast)}
          {/if}
        {/snippet}
      </CategoryHead>
    {/snippet}
    {#snippet asideHead()}
      <CategoryHead count={moving.length} id="board-moving" label="Moving">
        {#snippet end()}
          {@render more("moving", moving.length - movingShown.length)}
        {/snippet}
      </CategoryHead>
    {/snippet}
    {#snippet aside()}
      <div class="flex min-w-0 flex-col gap-space-6">
        <section aria-labelledby="board-moving">
          {@render rows(movingShown)}
        </section>
        <section aria-labelledby="board-back" class="flex flex-col gap-space-3">
          <CategoryHead count={back.length} id="board-back" label="Came back">
            {#snippet end()}
              {@render more("back", back.length - backShown.length)}
            {/snippet}
          </CategoryHead>
          {@render rows(backShown)}
        </section>
      </div>
    {/snippet}
  </NeedGrid>
</section>
