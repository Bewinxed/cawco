<script lang="ts">
  /**
   * Home, shape "Board" (tsk-652): every kind of his work on the first
   * screen, each with how much is in it, so nothing waits below the fold to
   * be discovered (his pin, 2026-12-06: "if i have to scroll down to
   * discover there are categories of things i need to look at, the layout
   * has failed"). What needs him leads and is the loud one: its first
   * things as raised cells, each the room its decision needs and decided in
   * its cell (NeedDecide). What is moving and what came back stand beside
   * it on a desk and under it on a phone, quiet, a line a piece of work.
   * Each category shows what the first screen holds and keeps the rest one
   * press away inside it (Show more), never below the fold.
   */
  import { Button } from "#lib/components/ui/button/index.js";
  import { RowList } from "#lib/components/ui/row/index.js";
  import { IconPlus } from "#lib/icons.js";
  import CategoryHead from "./CategoryHead.svelte";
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

  /** The categories he opened past what the first screen holds. */
  let opened = $state<Set<string>>(new Set());
  const open = (category: string): void => {
    opened = new Set([...opened, category]);
  };

  const moving = $derived(fleet.work.filter((one) => one.state !== "done"));
  const back = $derived(fleet.work.filter((one) => one.state === "done"));

  /**
   * What needs him: every one laid out, the grid filled to the screen's
   * room and the rest standing past its foot (fit-cells) until he opens
   * the category, when the page runs on and scrolls.
   */
  const needsOpen = $derived(opened.has("needs"));
  /** How many needs stand past the first screen's room. */
  let needsPast = $state(0);
  const movingShown = $derived(
    opened.has("moving") ? moving : moving.slice(0, wide ? 3 : 0)
  );
  const backShown = $derived(
    opened.has("back") ? back : back.slice(0, wide ? 3 : 0)
  );

  const hrefOf = (need: ShapeNeed): string =>
    need.sessionId ? `/session/${need.sessionId}` : "/project/p-cockpit";
</script>

<!-- What a category holds past the first screen, one press away on its
     head's line, so no category spends a row of its own on it. -->
{#snippet more(category: string, left: number, all = false)}
  {#if left > 0}
    <Button onclick={() => open(category)} size="sm" variant="ghost">
      {all ? "Show" : `Show ${left} more`}
    </Button>
  {/if}
{/snippet}

<!-- The page is the screen's height while a category is shut, so what needs
     him fills the room left and the rest stand past its foot; opened, it
     runs on and the shell's page scrolls. On a desk what needs him takes
     the main area as a grid, Moving and Came back a narrow column beside
     it; on a phone they stand under it, a row each. -->
<section
  aria-label="Home"
  class={[
    "flex min-w-0 flex-auto flex-col bg-(--ground)",
    needsOpen ? "min-h-full" : "h-full",
    wide ? "px-space-6 pt-page-top pb-space-6" : "px-space-4 pt-space-4",
  ]}
  data-shape="board"
>
  <div
    class="flex min-h-0 w-full flex-auto flex-col gap-space-6 pb-space-4 desk:flex-row desk:items-stretch"
  >
    <section
      aria-labelledby="board-needs"
      class="flex min-h-0 min-w-0 flex-auto flex-col gap-space-3"
    >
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
      {#if fleet.needs.length > 0}
        <div
          class={[
            "@container relative min-h-0 gap-x-space-3 data-packed:[&>*]:absolute data-packed:[&>*]:start-0 data-packed:[&>*]:top-0 data-packed:[&>*]:w-(--pack-lane)",
            needsOpen
              ? "h-(--pack-height)"
              : "flex-auto overflow-clip [&>[data-past]]:invisible",
          ]}
          data-slot="bento"
          style:--pack-cell="var(--spacing-board-column)"
          {@attach fitCells(
            (count) => {
              needsPast = count;
            },
            () => needsOpen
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
      {/if}
    </section>

    <!-- On a phone, while both stand folded, their heads share one line. -->
    <div
      class={[
        "flex min-w-0 flex-none flex-col gap-space-6 desk:w-(--spacing-board-column)",
        movingShown.length + backShown.length === 0 &&
          "max-desk:flex-row max-desk:gap-space-4 max-desk:[&>*]:flex-1",
      ]}
    >
      <section aria-labelledby="board-moving" class="flex flex-col gap-space-2">
        <CategoryHead count={moving.length} id="board-moving" label="Moving">
          {#snippet end()}
            {@render more(
              "moving",
              moving.length - movingShown.length,
              movingShown.length === 0
            )}
          {/snippet}
        </CategoryHead>
        {#if movingShown.length > 0}
          <RowList>
            {#each movingShown as one (one.id)}
              <HomeRow
                doing={one.said}
                held={one.state === "held"}
                href="/session/{one.id}"
                state={one.state}
                title={one.asked}
                where={one.detail}
              />
            {/each}
          </RowList>
        {/if}
      </section>

      <section aria-labelledby="board-back" class="flex flex-col gap-space-2">
        <CategoryHead count={back.length} id="board-back" label="Came back">
          {#snippet end()}
            {@render more(
              "back",
              back.length - backShown.length,
              backShown.length === 0
            )}
          {/snippet}
        </CategoryHead>
        {#if backShown.length > 0}
          <RowList>
            {#each backShown as one (one.id)}
              <HomeRow
                age={one.age}
                doing={one.said}
                href="/session/{one.id}"
                state="done"
                title={one.asked}
                where={[one.detail, ...one.outcome].join(" · ")}
              />
            {/each}
          </RowList>
        {/if}
      </section>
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
